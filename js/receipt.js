import { RECEIPT_SCAN_URL, SUPABASE_ANON_KEY } from './config.js';
import { formatIDR, icon } from './utils.js';

const MAX_SIDE = 1600;
const JPEG_QUALITY = 0.85;
const SCAN_TIMEOUT_MS = 30000;

function receiptScanEnabled() {
  return Boolean(RECEIPT_SCAN_URL);
}

// Server bisa mengirim angka atau string; app butuh digit murni untuk parseRupiah.
export function normalizeReceipt(data) {
  const amount = String(data?.amount ?? '').replace(/\D/g, '');
  if (!amount || amount === '0') return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(data?.date || '') ? data.date : '';
  const note = String(data?.merchant || '').trim().slice(0, 80);
  const category = String(data?.category || '').trim();
  return { amount, date, note, category };
}

export function receiptScanMarkup() {
  if (!receiptScanEnabled()) return '';
  return `
    <button type="button" class="btn btn-outline btn-block receipt-scan-btn" data-scan-receipt>${icon('scan-line')} Scan struk</button>
    <div class="receipt-msg" data-scan-msg hidden></div>
    <div class="receipt-loading" data-scan-loading hidden>
      <div class="receipt-slip"></div>
      <div class="receipt-spinner"></div>
      <strong>Membaca struk...</strong>
      <span>Mengirim foto dan menunggu hasil baca.<br>Biasanya 2-3 detik.</span>
    </div>
    <input type="file" accept="image/*" data-scan-file hidden>`;
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Foto tidak bisa dibaca. Coba foto lain.'));
    img.src = url;
  });
}

async function compressReceipt(file) {
  if (!file || !file.type.startsWith('image/')) throw new Error('File harus berupa foto.');
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const width = img.naturalWidth || 1;
    const height = img.naturalHeight || 1;
    const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Foto tidak bisa diproses.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
    return dataUrl.slice(dataUrl.indexOf(',') + 1);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function readReceipt(file, categories = []) {
  if (!RECEIPT_SCAN_URL) throw new Error('Scan struk belum dikonfigurasi.');
  const image = await compressReceipt(file);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SCAN_TIMEOUT_MS);
  let res;
  try {
    res = await fetch(RECEIPT_SCAN_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(SUPABASE_ANON_KEY ? { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` } : {}),
      },
      body: JSON.stringify({ image, mimeType: 'image/jpeg', categories }),
      signal: controller.signal,
    });
  } catch (err) {
    throw new Error(err?.name === 'AbortError'
      ? 'Server terlalu lama merespons. Coba lagi atau isi manual.'
      : 'Tidak bisa menghubungi server. Cek koneksi lalu coba lagi.');
  } finally {
    clearTimeout(timer);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || 'Gagal membaca struk. Coba lagi atau isi manual.');
  const receipt = normalizeReceipt(data);
  if (!receipt) throw new Error('Nominal tidak terbaca. Foto terlalu buram atau bukan struk. Coba foto ulang, atau isi manual.');
  return receipt;
}

export function applyReceipt(form, receipt) {
  if (!form) return;
  const set = (name, value) => {
    const input = form.querySelector(`[name="${name}"]`);
    if (input && value) input.value = value;
  };
  set('amount', formatIDR(receipt.amount));
  set('date', receipt.date);
  set('note', receipt.note);
  if (!receipt.category) return;
  const select = form.querySelector('select[name="category_id"]');
  if (!select) return;
  const match = [...select.options].find((option) => (
    option.value && option.value !== '__new' && option.textContent.trim().toLowerCase() === receipt.category.toLowerCase()
  ));
  if (match) select.value = match.value;
}

export function mountReceiptScan(content, { onResult } = {}) {
  const button = content.querySelector('[data-scan-receipt]');
  const input = content.querySelector('[data-scan-file]');
  const loading = content.querySelector('[data-scan-loading]');
  const message = content.querySelector('[data-scan-msg]');
  if (!button || !input || !loading || !message) return;

  const title = content.querySelector('.sheet-head h2');
  const subtitle = content.querySelector('.sheet-head p');
  const originalTitle = title?.textContent || '';
  const originalSubtitle = subtitle?.textContent || '';
  let busy = false;

  const categories = () => [...content.querySelectorAll('select[name="category_id"] option')]
    .filter((option) => option.value && option.value !== '__new')
    .map((option) => option.textContent.trim());

  const showMessage = (text, tone) => {
    message.hidden = !text;
    message.className = `receipt-msg ${tone || ''}`.trim();
    message.textContent = text || '';
  };

  const setBusy = (value) => {
    busy = value;
    content.classList.toggle('is-scanning', value);
    loading.hidden = !value;
    button.disabled = value;
    if (title) title.textContent = value ? 'Membaca struk' : originalTitle;
    if (subtitle) subtitle.textContent = value ? 'Foto tidak disimpan, hanya dibaca sekali.' : originalSubtitle;
  };

  button.addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.value = '';
    if (!file || busy) return;
    showMessage('');
    setBusy(true);
    try {
      const receipt = await readReceipt(file, categories());
      if (onResult) onResult(receipt);
      showMessage('Dibaca dari struk. Periksa lagi sebelum simpan.', 'ok');
    } catch (err) {
      showMessage(err?.message || 'Gagal membaca struk.', 'bad');
    } finally {
      setBusy(false);
    }
  });
}
