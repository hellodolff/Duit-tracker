import { appCtx, header, sectionHead, emptyState } from '../ui.js';
import { computePocketBalances, totalCash } from '../finance.js';
import { formatIDR, escapeHtml, icon } from '../utils.js';
import { openPocketDetail } from '../forms.js';

const S = () => appCtx.state;

export function renderPockets() {
  const balances = computePocketBalances(S().pockets, S().transactions);
  const cash = totalCash(balances);
  return `
    ${header('Kantong', `${S().pockets.length} kantong aktif`)}
    <div class="stat-grid">
      <div class="stat-card"><div class="stat-label">${icon('wallet')} Total kas</div><div class="stat-value">${formatIDR(cash)}</div></div>
      <div class="stat-card"><div class="stat-label">${icon('layers-3')} Jumlah kantong</div><div class="stat-value">${S().pockets.length}</div></div>
    </div>
    ${sectionHead('Daftar kantong', `<button class="section-link" data-action="add-pocket">${icon('plus')} Buat</button>`)}
    ${S().pockets.length ? `<div class="card">${S().pockets.map((p) => {
      const balance = balances.get(p.id) || 0n;
      const target = BigInt(p.target_amount || 0);
      const pct = target > 0n ? Math.min(100, Math.round((Number(balance) / Number(target)) * 100)) : 0;
      return `<div class="list-row clickable" data-pocket-id="${p.id}" role="button" tabindex="0">
        <div class="icon-box" style="background:${escapeHtml(p.color)}1A;color:${escapeHtml(p.color)}">${icon(p.icon || 'wallet')}</div>
        <div class="row-main">
          <div class="row-title">${escapeHtml(p.name)}</div>
          <div class="row-sub">${target > 0n ? `Target ${formatIDR(target)} · ${pct}%` : 'Tanpa target'}</div>
          ${target > 0n ? `<div class="progress" style="margin-top:6px"><span style="width:${pct}%;background:${escapeHtml(p.color)}"></span></div>` : ''}
        </div>
        <div class="row-end"><div class="row-amount">${formatIDR(balance)}</div></div>
        <span class="row-chevron">${icon('chevron-right')}</span>
      </div>`;
    }).join('')}</div>` : emptyState('wallet', 'Belum ada kantong', 'Buat kantong untuk memisahkan dana harian, tabungan, dan tujuan lainnya.', `<button class="btn btn-primary" data-action="add-pocket">${icon('plus')} Buat kantong pertama</button>`)}
    <div class="form-actions" style="margin-top:16px">
      <button class="btn btn-primary" data-action="transfer">${icon('arrow-left-right')} Transfer saldo</button>
      <button class="btn btn-outline" data-action="add-pocket">${icon('plus')} Kantong baru</button>
    </div>`;
}

export function mountPockets() {
  document.querySelectorAll('[data-pocket-id]').forEach((el) => {
    el.onclick = () => openPocketDetail(el.dataset.pocketId);
  });
}
