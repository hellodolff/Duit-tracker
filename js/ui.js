import { escapeHtml, formatIDR, icon, refreshIcons } from './utils.js';
import { TX_TYPES } from './constants.js';

export const appCtx = {
  state: null,
  refresh: async () => {},
  navigate: () => {}
};

export function header(title, subtitle = '', right = '') {
  return `
    <header class="topbar">
      <div><div class="topbar-title">${escapeHtml(title)}</div>${subtitle ? `<div class="topbar-sub">${escapeHtml(subtitle)}</div>` : ''}</div>
      ${right}
    </header>`;
}

export function sectionHead(title, action = '') {
  return `<div class="section-head"><h2 class="section-title">${escapeHtml(title)}</h2>${action}</div>`;
}

export function iconBox(name, tone = '') {
  return `<div class="icon-box ${tone}">${icon(name)}</div>`;
}

export function emptyState(name, title, description, action = '') {
  return `
    <div class="empty">
      <div class="icon-box">${icon(name)}</div>
      <h3>${escapeHtml(title)}</h3>
      <p>${escapeHtml(description)}</p>
      ${action}
    </div>`;
}

export function signedAmount(tx) {
  const meta = TX_TYPES[tx.type] || { label: tx.type, sign: 0 };
  const amount = formatIDR(tx.amount);
  if (tx.type === 'transfer' || tx.type === 'card_charge' || tx.type === 'card_refund') {
    return { text: amount, cls: 'neutral', sign: '' };
  }
  if (meta.sign > 0) return { text: `+${amount}`, cls: 'in', sign: '+' };
  return { text: `-${amount}`, cls: 'out', sign: '-' };
}

export function pocketDot(color) {
  return `<span style="width:10px;height:10px;border-radius:50%;background:${escapeHtml(color || '#2563EB')};display:inline-block;flex:0 0 auto"></span>`;
}

const charts = new Map();

export function drawChart(id, config) {
  if (!globalThis.Chart) return;
  charts.get(id)?.destroy();
  charts.set(id, new globalThis.Chart(document.getElementById(id), config));
}

export function destroyCharts() {
  for (const chart of charts.values()) chart.destroy();
  charts.clear();
}

export function refreshAfterRender(root = document) {
  refreshIcons(root);
}

export function avatar(name) {
  const initials = String(name || '?').trim().split(/\s+/).slice(0, 2).map((s) => s[0]?.toUpperCase() || '').join('');
  return `<div class="avatar">${escapeHtml(initials)}</div>`;
}

export function statusPill(text, tone = 'primary') {
  return `<span class="chip ${tone}" style="min-height:24px;padding:0 10px;font-size:10px">${escapeHtml(text)}</span>`;
}
