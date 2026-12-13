import { auth } from '../auth.js';
import { db } from '../db.js';
import { AUTH_ENABLED, MODE, APP_VERSION, CURRENCY } from '../config.js';
import { appCtx, header, avatar, iconBox } from '../ui.js';
import { TX_TYPES } from '../constants.js';
import {
  formatIDR, formatDate, escapeHtml, icon, toast, confirmDialog, downloadCSV, openSheet, closeSheet, refreshIcons
} from '../utils.js';
import { debtRemaining, receivableRemaining, goalBalances, cardBalances, installmentSummary } from '../finance.js';

const S = () => appCtx.state;
const user = () => S().user;

function switchRow(action, name, desc, iconName, on) {
  return `<div class="switch-row">${iconBox(iconName)}
    <div class="row-main"><div class="row-title">${name}</div><div class="row-sub">${desc}</div></div>
    <button class="switch ${on ? 'on' : ''}" data-action="${action}" role="switch" aria-checked="${on}" aria-label="${name}"><span></span></button>
  </div>`;
}

export function renderProfile() {
  const u = user();
  return `
    ${header('Profil & pengaturan')}
    <div class="card card-pad" style="display:flex;align-items:center;gap:14px;margin-bottom:16px">
      ${avatar(u.full_name)}
      <div style="flex:1;min-width:0">
        <div style="font-weight:650;font-size:16px">${escapeHtml(u.full_name)}</div>
        <div class="row-sub">${escapeHtml(u.email)}</div>
      </div>
      <button class="icon-btn" data-action="edit-profile" aria-label="Ubah profil">${icon('pencil')}</button>
    </div>
    ${section('Preferensi')}
    <div class="card" style="padding:0 14px">
      <div class="switch-row" data-action="open-theme" style="cursor:pointer">
        ${iconBox(u.theme === 'dark' ? 'moon' : 'sun')}
        <div class="row-main"><div class="row-title">Tema</div><div class="row-sub">${u.theme === 'dark' ? 'Gelap' : 'Terang hangat'}</div></div>
        <span class="row-chevron">${icon('chevron-right')}</span>
      </div>
      ${switchRow('toggle-negative', 'Izinkan saldo negatif', 'Nonaktifkan pembatasan saldo wallet.', u.allow_negative ? 'circle-alert' : 'shield-check', !!u.allow_negative)}
      <div class="switch-row">${iconBox('calendar')}<div class="row-main"><div class="row-title">Format tanggal</div><div class="row-sub">Tampilan tanggal di aplikasi</div></div>
        <select class="select" data-action="date-format" style="width:150px;min-height:40px">
          <option value="DD/MM/YYYY" ${u.date_format === 'DD/MM/YYYY' ? 'selected' : ''}>DD/MM/YYYY</option>
          <option value="YYYY-MM-DD" ${u.date_format === 'YYYY-MM-DD' ? 'selected' : ''}>YYYY-MM-DD</option>
          <option value="MMM D, YYYY" ${u.date_format === 'MMM D, YYYY' ? 'selected' : ''}>MMM D, YYYY</option>
        </select>
      </div>
      <div class="switch-row">${iconBox('circle-dollar-sign')}<div class="row-main"><div class="row-title">Mata uang</div><div class="row-sub">Semua nominal menggunakan Rupiah</div></div><span class="chip">${CURRENCY}</span></div>
    </div>
    ${section('Data')}
    <div class="card">
      <div class="list-row clickable" data-action="export-data">${iconBox('download', 'primary')}<div class="row-main"><div class="row-title">Ekspor data ke CSV</div><div class="row-sub">Transaksi, wallet, kantong, kartu, cicilan, utang, piutang, investasi</div></div><span class="row-chevron">${icon('chevron-right')}</span></div>
      <div class="list-row clickable" data-action="app-info">${iconBox('info')}<div class="row-main"><div class="row-title">Tentang aplikasi</div><div class="row-sub">Versi ${APP_VERSION} · ${MODE === 'supabase' ? 'Supabase' : 'Mode lokal'}</div></div><span class="row-chevron">${icon('chevron-right')}</span></div>
    </div>
    ${AUTH_ENABLED ? `
      ${section('Akun')}
      <div class="card">
        <div class="list-row clickable" data-action="logout">${iconBox('log-out', 'danger')}<div class="row-main"><div class="row-title text-danger">Keluar</div><div class="row-sub">Akhiri sesi ini</div></div><span class="row-chevron">${icon('chevron-right')}</span></div>
      </div>` : ''}
    <div class="auth-note">${AUTH_ENABLED
      ? `Data tersimpan ${MODE === 'supabase' ? 'di Supabase dengan Row Level Security.' : 'di perangkat ini. Tambahkan kredensial Supabase di js/config.js untuk sinkronisasi.'}`
      : 'Mode pribadi: login disembunyikan dan data tersimpan di perangkat ini. Set AUTH_ENABLED = true di js/config.js untuk mengaktifkan login.'}</div>`;
}

function section(title) {
  return `<div class="section-head"><h2 class="section-title">${title}</h2></div>`;
}

export function mountProfile() {
  const root = document.getElementById('root');
  root.querySelector('[data-action="edit-profile"]').onclick = openProfileForm;
  root.querySelector('[data-action="open-theme"]').onclick = openThemeSheet;
  root.querySelector('[data-action="toggle-negative"]').onclick = async () => {
    const next = !user().allow_negative;
    await auth.updateProfile({ allow_negative: next });
    toast(next ? 'Saldo negatif diizinkan.' : 'Saldo negatif diblokir.', 'success');
    await appCtx.refresh();
  };
  root.querySelector('[data-action="date-format"]').onchange = async (e) => {
    await auth.updateProfile({ date_format: e.target.value });
    toast('Format tanggal diperbarui.', 'success');
    await appCtx.refresh();
  };
  root.querySelector('[data-action="export-data"]').onclick = exportData;
  root.querySelector('[data-action="app-info"]').onclick = () => {
    openSheet(`
      <div class="sheet-head"><div><h2>Tentang Ruang Uang</h2><p>Versi ${APP_VERSION}</p></div></div>
      <div class="card">
        <div class="list-row"><div class="row-main"><div class="row-sub">Mode penyimpanan</div><div class="row-title">${MODE === 'supabase' ? 'Supabase PostgreSQL' : 'IndexedDB (lokal)'}</div></div></div>
        <div class="list-row"><div class="row-main"><div class="row-sub">Mata uang</div><div class="row-title">Rupiah (IDR), bilangan bulat</div></div></div>
        <div class="list-row"><div class="row-main"><div class="row-sub">Login</div><div class="row-title">${AUTH_ENABLED ? 'Aktif' : 'Dinonaktifkan (mode pribadi)'}</div></div></div>
        ${AUTH_ENABLED ? `<div class="list-row"><div class="row-main"><div class="row-sub">Keamanan kata sandi</div><div class="row-title">PBKDF2-SHA256, 120.000 iterasi</div></div></div>` : ''}
      </div>
      <p class="auth-note">Seluruh perhitungan saldo berasal dari ledger transaksi, bukan angka yang disimpan terpisah.</p>`);
  };
  const logout = root.querySelector('[data-action="logout"]');
  if (logout) {
    logout.onclick = async () => {
      const ok = await confirmDialog('Keluar dari akun ini?', { title: 'Keluar', confirmLabel: 'Keluar' });
      if (!ok) return;
      await auth.signOut();
      await appCtx.refresh();
    };
  }
}

export function applyTheme(theme) {
  document.documentElement.dataset.theme = theme === 'dark' ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#09090B' : '#F7F4F0');
}

function openThemeSheet() {
  const current = user().theme;
  const options = [
    { value: 'light', name: 'Terang hangat', desc: 'Latar krem, aksen oranye' },
    { value: 'dark', name: 'Gelap', desc: 'Latar hitam, aksen sky' }
  ];
  openSheet(`
    <div class="sheet-head"><div><h2>Pilih tema</h2><p>Tersimpan di profil dan ikut sinkron antar perangkat.</p></div></div>
    <div class="theme-list">
      ${options.map((o) => `
        <button type="button" class="theme-option ${current === o.value ? 'is-active' : ''}" data-theme-value="${o.value}">
          <span class="theme-swatch ${o.value}"><i></i><i></i></span>
          <span class="row-main"><span class="row-title">${o.name}</span><span class="row-sub">${o.desc}</span></span>
          <span class="theme-check">${icon('check')}</span>
        </button>`).join('')}
    </div>`, {
    onMount(content) {
      content.querySelectorAll('[data-theme-value]').forEach((btn) => {
        btn.onclick = async () => {
          const next = btn.dataset.themeValue;
          if (next !== user().theme) {
            await auth.updateProfile({ theme: next });
            applyTheme(next);
          }
          closeSheet();
          await appCtx.refresh();
        };
      });
    }
  });
}

function openProfileForm() {
  const html = `
    <div class="sheet-head"><div><h2>Ubah profil</h2><p>Nama yang ditampilkan di aplikasi.</p></div></div>
    <form>
      <div class="field"><label>Nama</label><input class="input" name="full_name" maxlength="50" required value="${escapeHtml(user().full_name)}"></div>
      <div class="field"><label>Email</label><input class="input" value="${escapeHtml(user().email)}" disabled></div>
      <div class="form-error" data-error></div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-action="close-sheet">Batal</button>
        <button type="submit" class="btn btn-primary">Simpan</button>
      </div>
    </form>`;
  openSheet(html, {
    onMount(content) {
      const form = content.querySelector('form');
      form.onsubmit = async (e) => {
        e.preventDefault();
        const name = form.full_name.value.trim();
        if (!name) {
          content.querySelector('[data-error]').textContent = 'Nama tidak boleh kosong.';
          return;
        }
        await auth.updateProfile({ full_name: name });
        await appCtx.refresh();
        document.getElementById('sheet-content').innerHTML = '';
        document.getElementById('sheet').classList.remove('is-open');
        document.body.classList.remove('sheet-open');
        toast('Profil diperbarui.', 'success');
      };
    }
  });
}

function exportData() {
  const rows = [['jenis', 'id', 'tanggal', 'keterangan', 'kategori', 'wallet', 'jumlah_rupiah', 'catatan']];
  const pocketName = (id) => S().pockets.find((p) => p.id === id)?.name || '';
  const cardName = (id) => S().creditCards.find((c) => c.id === id)?.name || '';
  const sortByDate = (a, b) => String(a.date || '').localeCompare(String(b.date || ''));
  for (const t of [...S().transactions].sort(sortByDate)) {
    const wallet = t.credit_card_id
      ? `Kartu ${cardName(t.credit_card_id)}`
      : t.to_pocket_id ? `${pocketName(t.pocket_id)} → ${pocketName(t.to_pocket_id)}` : pocketName(t.pocket_id);
    rows.push([
      'transaksi', t.id, formatDate(t.date, 'YYYY-MM-DD'), TX_TYPES[t.type]?.label || t.type,
      t.category_id || '', wallet, t.amount.toString(), t.note || ''
    ]);
  }
  for (const p of S().pockets) rows.push(['wallet', p.id, '', p.name, '', '', p.balance?.toString() || '0', '']);
  const goals = goalBalances(S().goals, S().goalAllocations);
  for (const g of S().goals) {
    rows.push(['kantong', g.id, g.target_date ? formatDate(g.target_date, 'YYYY-MM-DD') : '', g.name, '', '', (goals.get(g.id) || 0n).toString(), `target:${g.target_amount || 0}${g.note ? ` · ${g.note}` : ''}`]);
  }
  for (const a of S().goalAllocations) {
    rows.push(['alokasi_kantong', a.id, formatDate(a.date, 'YYYY-MM-DD'), a.direction === 'withdraw' ? 'Tarik' : 'Isi', a.goal_id, pocketName(a.wallet_id), a.amount.toString(), a.note || '']);
  }
  const cardBills = cardBalances(S().creditCards, S().transactions);
  for (const c of S().creditCards) {
    rows.push([
      'kartu_kredit', c.id, '', c.name, c.issuer || '', c.last4 ? `···· ${c.last4}` : '',
      (cardBills.get(c.id) || 0n).toString(), `limit:${c.limit_amount || 0}${c.due_day ? ` · jatuh_tempo:${c.due_day}` : ''}`
    ]);
  }
  const installmentSummaryData = installmentSummary(S().cardInstallments, S().cardInstallmentEntries, S().transactions);
  const sortedInstallments = [...S().cardInstallments].sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
  for (const item of sortedInstallments) {
    const state = installmentSummaryData.byInstallment.get(item.id);
    const status = item.status === 'cancelled' ? 'Dihentikan' : state?.completed ? 'Lunas' : 'Berjalan';
    rows.push([
      'cicilan', item.id, formatDate(item.start_date, 'YYYY-MM-DD'), item.name,
      cardName(item.credit_card_id), item.principal_amount.toString(),
      `status:${status};tenor:${item.tenor};angsuran:${item.monthly_amount};total:${item.total_amount};fee:${item.fee_amount};fee_rate_bps:${item.fee_rate_bps ?? 0};sisa:${state?.remainingAmount || 0n}`
    ]);
  }
  const sortedInstallmentEntries = [...S().cardInstallmentEntries].sort((a, b) => {
    const due = String(a.due_date || '').localeCompare(String(b.due_date || ''));
    return due || Number(a.sequence || 0) - Number(b.sequence || 0);
  });
  for (const entry of sortedInstallmentEntries) {
    const installment = S().cardInstallments.find((item) => item.id === entry.installment_id);
    const state = installment ? installmentSummaryData.byInstallment.get(installment.id) : null;
    rows.push([
      'jadwal_cicilan', entry.id, formatDate(entry.due_date, 'YYYY-MM-DD'), `Angsuran ${entry.sequence} · ${installment?.name || ''}`,
      installment ? `cicilan:${installment.id}` : '', entry.amount.toString(),
      `sisa:${entry.remainingAmount};pembayaran:${entry.paidAmount}`
    ]);
  }
  for (const d of [...S().debts].sort(sortByDate)) rows.push(['utang', d.id, formatDate(d.date, 'YYYY-MM-DD'), d.lender_name, '', '', d.principal.toString(), `sisa:${debtRemaining(d, S().debtPayments.filter((p) => p.debt_id === d.id))}${d.note ? ` · ${d.note}` : ''}`]);
  for (const r of [...S().receivables].sort(sortByDate)) rows.push(['piutang', r.id, formatDate(r.date, 'YYYY-MM-DD'), r.borrower_name, '', '', r.principal.toString(), `sisa:${receivableRemaining(r, S().receivablePayments.filter((p) => p.receivable_id === r.id))}${r.note ? ` · ${r.note}` : ''}`]);
  for (const i of S().investments) rows.push(['investasi', i.id, '', i.name, i.type, '', i.current_price.toString(), i.note || '']);
  downloadCSV(`ruang-uang-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  toast('Data diekspor.', 'success');
}
