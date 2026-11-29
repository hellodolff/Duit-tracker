import { appCtx, header, sectionHead, emptyState, iconBox, drawChart } from '../ui.js';
import { INVESTMENT_TYPES } from '../constants.js';
import { formatIDR, formatUnits, escapeHtml, icon, openSheet, rangeBounds } from '../utils.js';
import { replayInvestments, investmentMetrics, investmentValueSeries } from '../finance.js';
import { openInvestmentDetail, openInvestmentTxForm } from '../investment-forms.js';

const S = () => appCtx.state;

function holdings() {
  const positions = replayInvestments(S().investmentTx);
  return S().investments.map((inv) => {
    const position = positions.get(inv.id);
    const metrics = investmentMetrics(position, inv.current_price);
    const type = INVESTMENT_TYPES.find((t) => t.id === inv.type);
    return { ...inv, ...metrics, typeName: type?.name || 'Lainnya', typeIcon: type?.icon || 'circle-ellipsis' };
  });
}

export function renderInvestments() {
  const items = holdings();
  const value = items.reduce((s, i) => s + i.marketValue, 0n);
  const cost = items.reduce((s, i) => s + i.costBasis, 0n);
  const unrealized = value - cost;
  const realized = items.reduce((s, i) => s + i.realized, 0n);
  const colors = ['#2563EB', '#16A36A', '#E05252', '#F59E0B', '#8B5CF6', '#0EA5E9', '#EC4899', '#64748B'];
  const groups = new Map();
  for (const item of items) groups.set(item.typeName, (groups.get(item.typeName) || 0n) + item.marketValue);
  const allocation = [...groups.entries()].filter(([, v]) => v > 0n).sort((a, b) => (a[1] > b[1] ? -1 : 1));

  return `
    ${header('Investasi', `${items.length} aset tercatat`)}
    <div class="hero">
      <div class="hero-label">NILAI PORTOFOLIO</div>
      <div class="hero-amount">${formatIDR(value)}</div>
      <div class="hero-foot">
        <div><span>Modal</span><strong>${formatIDR(cost)}</strong></div>
        <div><span>Unrealized P/L</span><strong>${formatIDR(unrealized)}</strong></div>
        <div><span>Realized P/L</span><strong>${formatIDR(realized)}</strong></div>
      </div>
    </div>
    <div class="form-actions" style="margin-top:0">
      <button class="btn btn-primary" data-action="add-investment">${icon('plus')} Tambah aset</button>
      <button class="btn btn-outline" data-action="invest-price-all">${icon('refresh-cw')} Perbarui harga</button>
    </div>
    ${sectionHead('Perkembangan nilai portofolio')}
    ${items.length ? `<div class="card chart-card"><div class="chart-wrap"><canvas id="investment-growth-chart"></canvas></div>
      <div class="row-sub" style="margin-top:8px">Dihitung dari unit yang dimiliki dan harga terakhir yang kamu catat.</div></div>`
      : emptyState('chart-line', 'Belum ada riwayat nilai', 'Nilai portofolio akan tampil setelah pembelian aset dicatat.')}
    ${sectionHead('Alokasi portofolio')}
    ${allocation.length ? `<div class="card chart-card">
      <div class="chart-wrap" style="height:180px"><canvas id="allocation-chart"></canvas></div>
      <div class="legend" style="flex-wrap:wrap">${allocation.map(([name, v], i) => `<span><i style="background:${colors[i % colors.length]}"></i>${escapeHtml(name)} · ${formatIDR(v)}</span>`).join('')}</div>
    </div>` : emptyState('chart-pie', 'Belum ada alokasi', 'Tambahkan aset dan catat pembelian untuk melihat alokasi portofolio.')}
    ${sectionHead('Aset saya')}
    ${items.length ? `<div class="card">${items.map((item) => `
      <div class="list-row clickable" data-investment-id="${item.id}" role="button" tabindex="0">
        ${iconBox(item.typeIcon, 'primary')}
        <div class="row-main">
          <div class="row-title">${escapeHtml(item.name)}</div>
          <div class="row-sub">${escapeHtml(item.typeName)} · ${formatUnits(item.unitsScaled)} unit</div>
        </div>
        <div class="row-end">
          <div class="row-amount">${formatIDR(item.marketValue)}</div>
          <div class="row-sub ${item.unrealized >= 0n ? 'text-success' : 'text-danger'}">${formatIDR(item.unrealized)}</div>
        </div>
        <span class="row-chevron">${icon('chevron-right')}</span>
      </div>`).join('')}</div>` : emptyState('chart-no-axes-combined', 'Belum ada investasi', 'Tambahkan aset investasi, lalu catat pembelian pertama dengan harga yang kamu input sendiri.', `<button class="btn btn-primary" data-action="add-investment">${icon('plus')} Tambah aset</button>`)}`;
}

export function mountInvestments() {
  const items = holdings();
  if (items.length) {
    const { from, to } = rangeBounds('year');
    const series = investmentValueSeries(S().investmentTx, S().investments, from, to, 'year');
    const grid = getComputedStyle(document.body).getPropertyValue('--border').trim() || '#ECEEF2';
    const text = getComputedStyle(document.body).getPropertyValue('--muted').trim() || '#8A9099';
    drawChart('investment-growth-chart', {
      type: 'line',
      data: {
        labels: series.labels,
        datasets: [{ label: 'Nilai portofolio', data: series.values, borderColor: '#2563EB', backgroundColor: 'rgba(37,99,235,.12)', fill: true, tension: .3, pointRadius: 0, borderWidth: 2 }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => `Nilai: ${formatIDR(BigInt(Math.round(c.parsed.y)))}` } } },
        scales: {
          x: { grid: { display: false }, ticks: { color: text, font: { size: 10 } } },
          y: { beginAtZero: true, grid: { color: grid }, ticks: { color: text, font: { size: 10 }, callback: (v) => formatIDR(BigInt(Math.round(v))) } }
        }
      }
    });
  }
  const allocation = new Map();
  for (const item of items) allocation.set(item.typeName, (allocation.get(item.typeName) || 0n) + item.marketValue);
  const entries = [...allocation.entries()].filter(([, v]) => v > 0n);
  if (entries.length && globalThis.Chart) {
    const colors = ['#2563EB', '#16A36A', '#E05252', '#F59E0B', '#8B5CF6', '#0EA5E9', '#EC4899', '#64748B'];
    const text = getComputedStyle(document.body).getPropertyValue('--muted').trim() || '#8A9099';
    drawChart('allocation-chart', {
      type: 'doughnut',
      data: { labels: entries.map(([n]) => n), datasets: [{ data: entries.map(([, v]) => Number(v)), backgroundColor: colors.slice(0, entries.length), borderWidth: 0, hoverOffset: 4 }] },
      options: {
        responsive: true, maintainAspectRatio: false, cutout: '68%',
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: (c) => `${c.label}: ${formatIDR(BigInt(Math.round(c.parsed)))}` } }
        }
      }
    });
    void text;
  }
  document.querySelectorAll('[data-investment-id]').forEach((el) => {
    el.onclick = () => openInvestmentDetail(el.dataset.investmentId);
  });
}

export function openAllPrices() {
  if (!S().investments.length) return;
  const html = `
    <div class="sheet-head"><div><h2>Perbarui harga</h2><p>Harga aset diisi manual. Pilih aset untuk mengubah harga terakhir.</p></div></div>
    <div class="card">${S().investments.map((i) => `
      <div class="list-row clickable" data-update-price="${i.id}">
        ${iconBox('refresh-cw', 'primary')}
        <div class="row-main"><div class="row-title">${escapeHtml(i.name)}</div><div class="row-sub">Harga saat ini</div></div>
        <div class="row-end"><div class="row-amount">${formatIDR(i.current_price)}</div></div>
        <span class="row-chevron">${icon('chevron-right')}</span>
      </div>`).join('')}</div>`;
  openSheet(html, {
    onMount(content) {
      content.querySelectorAll('[data-update-price]').forEach((el) => {
        el.onclick = () => openInvestmentTxForm('price', el.dataset.updatePrice);
      });
    }
  });
}
