import { UNITS_SCALE } from './config.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function uuid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[ch]);
}

export function groupDigits(value) {
  const s = BigInt(value).toString().replace('-', '');
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function formatIDR(value) {
  const n = BigInt(value ?? 0);
  return `${n < 0n ? '-' : ''}Rp${groupDigits(n)}`;
}

export function parseRupiah(input) {
  const digits = String(input ?? '').replace(/\D/g, '');
  if (!digits) return 0n;
  return BigInt(digits);
}

export function formatUnits(scaled) {
  const n = BigInt(scaled ?? 0);
  const negative = n < 0n;
  const abs = negative ? -n : n;
  const whole = abs / UNITS_SCALE;
  const frac = (abs % UNITS_SCALE).toString().padStart(6, '0').replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}${frac ? `.${frac}` : ''}`;
}

export function parseUnits(input) {
  const raw = String(input ?? '').trim().replace(',', '.');
  if (!/^\d*\.?\d{0,6}$/.test(raw) || !raw || raw === '.') return null;
  const [whole = '0', frac = ''] = raw.split('.');
  return BigInt(whole || '0') * UNITS_SCALE + BigInt(frac.padEnd(6, '0') || '0');
}

export function roundDiv(numerator, denominator) {
  const n = BigInt(numerator);
  const d = BigInt(denominator);
  if (d === 0n) return 0n;
  const neg = (n < 0n) !== (d < 0n);
  const a = neg ? -n : n;
  const b = d < 0n ? -d : d;
  const result = (a + b / 2n) / b;
  return neg ? -result : result;
}

export function isoDate(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function nowISO() {
  return new Date().toISOString();
}

export function dateKey(iso) {
  if (!iso) return '';
  return isoDate(new Date(iso));
}

export function formatDate(iso, style = 'DD/MM/YYYY') {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  if (style === 'YYYY-MM-DD') return `${yyyy}-${mm}-${dd}`;
  if (style === 'MMM D, YYYY') {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    return `${months[d.getMonth()]} ${d.getDate()}, ${yyyy}`;
  }
  return `${dd}/${mm}/${yyyy}`;
}

export function formatDateTime(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

export function monthLabel(iso) {
  const d = new Date(iso);
  const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  return `${months[d.getMonth()]} ${d.getFullYear()}`;
}

export function dayLabel(iso) {
  const key = dateKey(iso);
  const today = isoDate();
  const yesterday = isoDate(new Date(Date.now() - 86400000));
  if (key === today) return 'Hari ini';
  if (key === yesterday) return 'Kemarin';
  return formatDate(iso);
}

export function rangeBounds(range = 'month', custom = {}) {
  const today = new Date();
  let from, to, prevFrom, prevTo;
  if (range === 'custom' && custom.from && custom.to) {
    from = new Date(`${custom.from}T00:00:00`);
    to = new Date(`${custom.to}T23:59:59.999`);
    const days = Math.round((to - from) / 86400000) + 1;
    prevTo = new Date(from.getTime() - 1);
    prevFrom = new Date(prevTo.getTime() - (days * 86400000) + 1);
  } else if (range === 'week') {
    const day = (today.getDay() + 6) % 7;
    from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - day);
    to = new Date(from.getTime() + 7 * 86400000 - 1);
    prevTo = new Date(from.getTime() - 1);
    prevFrom = new Date(prevTo.getTime() - 7 * 86400000 + 1);
  } else if (range === 'year') {
    from = new Date(today.getFullYear(), 0, 1);
    to = new Date(today.getFullYear(), 11, 31, 23, 59, 59, 999);
    prevFrom = new Date(today.getFullYear() - 1, 0, 1);
    prevTo = new Date(today.getFullYear() - 1, 11, 31, 23, 59, 59, 999);
  } else {
    from = new Date(today.getFullYear(), today.getMonth(), 1);
    to = new Date(today.getFullYear(), today.getMonth() + 1, 0, 23, 59, 59, 999);
    prevFrom = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    prevTo = new Date(from.getTime() - 1);
  }
  return { from, to, prevFrom, prevTo };
}

export function inRange(iso, from, to) {
  const t = new Date(iso).getTime();
  return t >= from.getTime() && t <= to.getTime();
}

export function percentChange(current, previous) {
  const c = Number(current);
  const p = Number(previous);
  if (!p) return c ? 100 : 0;
  return Math.round(((c - p) / Math.abs(p)) * 1000) / 10;
}

export function icon(name, cls = '') {
  return `<i data-lucide="${escapeHtml(name)}"${cls ? ` class="${escapeHtml(cls)}"` : ''}></i>`;
}

export function refreshIcons(root = document) {
  if (globalThis.lucide?.createIcons) {
    globalThis.lucide.createIcons({ attrs: { 'stroke-width': 1.8 }, nameAttr: 'data-lucide' });
  }
  void root;
}

export function toast(message, tone = 'info') {
  const root = $('#toast-root');
  if (!root) return;
  const node = document.createElement('div');
  node.className = `toast toast-${tone}`;
  node.innerHTML = `${icon(tone === 'error' ? 'circle-alert' : tone === 'success' ? 'circle-check-big' : 'info')}<span>${escapeHtml(message)}</span>`;
  root.appendChild(node);
  refreshIcons(node);
  requestAnimationFrame(() => node.classList.add('is-visible'));
  setTimeout(() => {
    node.classList.remove('is-visible');
    setTimeout(() => node.remove(), 250);
  }, 3200);
}

export function openSheet(html, options = {}) {
  const sheet = $('#sheet');
  const content = $('#sheet-content');
  if (!sheet || !content) return;
  content.innerHTML = `<div class="sheet-grab"></div>${html}`;
  sheet.classList.add('is-open');
  sheet.setAttribute('aria-hidden', 'false');
  document.body.classList.add('sheet-open');
  $('#sheet-close')?.focus();
  if (options.onMount) options.onMount(content);
  refreshIcons(content);
}

export function closeSheet() {
  const sheet = $('#sheet');
  if (!sheet) return;
  sheet.classList.remove('is-open');
  sheet.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('sheet-open');
  $('#sheet-content').innerHTML = '';
}

export function confirmDialog(message, { title = 'Konfirmasi', confirmLabel = 'Ya, lanjutkan', danger = false } = {}) {
  return new Promise((resolve) => {
    const html = `
      <div class="sheet-head">
        <div><h2>${escapeHtml(title)}</h2><p>${escapeHtml(message)}</p></div>
        <button class="icon-btn" data-action="close-sheet" id="sheet-close" aria-label="Tutup">${icon('x')}</button>
      </div>
      <div class="confirm-actions">
        <button class="btn btn-ghost" data-action="confirm-no">Batal</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-action="confirm-yes">${escapeHtml(confirmLabel)}</button>
      </div>`;
    openSheet(html, {
      onMount(content) {
        const done = (value) => { closeSheet(); resolve(value); };
        content.querySelector('[data-action="confirm-yes"]').onclick = () => done(true);
        content.querySelector('[data-action="confirm-no"]').onclick = () => done(false);
        $('#sheet-close').onclick = () => done(false);
      }
    });
  });
}

export function downloadCSV(filename, rows) {
  const csv = rows.map((row) => row.map((cell) => {
    const s = String(cell ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',')).join('\r\n');
  const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function pageSlice(items, page, size = 10) {
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / size));
  const safe = Math.min(Math.max(1, Number(page) || 1), totalPages);
  const start = (safe - 1) * size;
  return { total, totalPages, page: safe, start, items: items.slice(start, start + size) };
}

export function pagerHtml(page, total, size = 10, action = 'page') {
  const totalPages = Math.max(1, Math.ceil(total / size));
  if (totalPages <= 1) return total > 0 ? `<div class="pagination-info pagination-info-alone">Menampilkan ${total} data</div>` : '';
  const safe = Math.min(Math.max(1, page), totalPages);
  const from = (safe - 1) * size + 1;
  const to = Math.min(safe * size, total);
  return `<div class="pagination">
    <button class="btn btn-outline btn-sm" data-action="${action}" data-page="${safe - 1}" ${safe <= 1 ? 'disabled' : ''}>${icon('chevron-left')} Sebelumnya</button>
    <div class="pagination-info"><b>${from}-${to}</b> dari ${total}</div>
    <button class="btn btn-outline btn-sm" data-action="${action}" data-page="${safe + 1}" ${safe >= totalPages ? 'disabled' : ''}>Berikutnya ${icon('chevron-right')}</button>
  </div>`;
}

export function debounce(fn, delay = 200) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

export function initials(name) {
  return String(name || '?').trim().split(/\s+/).slice(0, 2).map((s) => s[0]?.toUpperCase() || '').join('');
}
