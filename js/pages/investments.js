import { appCtx, header, sectionHead, emptyState, iconBox, drawChart } from '../ui.js';
import { INVESTMENT_TYPES, AUTO_PRICE_MARKETS } from '../constants.js';
import { formatIDR, formatUnits, escapeHtml, icon, openSheet, closeSheet, rangeBounds, toast, formatDateTime } from '../utils.js';
import { replayInvestments, investmentMetrics, investmentValueSeries } from '../finance.js';
import { openInvestmentDetail, openInvestmentTxForm } from '../investment-forms.js';
import { refreshInvestmentPrices, startAutoPriceRefresh, normalizeSymbol } from '../prices.js';

const S = () => appCtx.state;
let stopAutoRefresh = null;

function holdings() {
  const positions = replayInvestments(S().investmentTx);
  return S().investments.map((inv) => {
    const position = positions.get(inv.id);
    const metrics = investmentMetrics(position, inv.current_price);
    const type = INVESTMENT_TYPES.find((t) => t.id === inv.type);
    const market = AUTO_PRICE_MARKETS[inv.market] ? inv.market : 'manual';
    return { ...inv, ...metrics, typeName: type?.name || 'Lainnya', typeIcon: type?.icon || 'circle-ellipsis', market };
  });
}

function priceMeta(item) {
  if (item.auto_price && item.market !== 'manual') {
    const sym = normalizeSymbol(item.symbol);
    const src = item.market === 'crypto' ? 'Crypto' : 'Saham/ETF IDX';
    const when = item.last_price_at ? formatDateTime(item.last_price_at) : 'belum pernah dicek';
    return `${src}${sym ? ` · ${escapeHtml(sym)}` : ''} · auto · ${escapeHtml(when)}`;
  }
  return `${escapeHtml(item.typeName)} · ${formatUnits(item.unitsScaled)} unit`;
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
  const autoCount = items.filter((i) => i.auto_price && i.market !== 'manual').length;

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
    ${autoCount ? `<div class="row-sub" style="margin:-4px 0 14px">${autoCount} aset harga otomatis (crypto/saham/ETF). Dicek tiap 60 detik saat halaman ini dibuka.</div>` : ''}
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
          <div class="row-title">${escapeHtml(item.name)}${normalizeSymbol(item.symbol) ? ` <span class="row-sub">(${escapeHtml(normalizeSymbol(item.symbol))})</span>` : ''}</div>
          <div class="row-sub">${priceMeta(item)}</div>
        </div>
        <div class="row-end">
          <div class="row-amount">${formatIDR(item.marketValue)}</div>
          <div class="row-sub ${item.unrealized >= 0n ? 'text-success' : 'text-danger'}">${formatIDR(item.unrealized)}</div>
        </div>
        <span class="row-chevron">${icon('chevron-right')}</span>
      </div>`).join('')}</div>` : emptyState('chart-no-axes-combined', 'Belum ada investasi', 'Tambahkan aset investasi, lalu catat pembelian pertama dengan harga yang kamu input sendiri.', `<button class="btn btn-primary" data-action="add-investment">${icon('plus')} Tambah aset</button>`)}
    <div class="row-sub" style="margin-top:10px">Harga otomatis memakai CoinGecko (crypto, IDR) dan proxy saham/ETF IDX. Jika proxy belum dipasang, saham/ETF tetap bisa diisi manual.</div>`;
}

export function mountInvestments() {
  if (stopAutoRefresh) { stopAutoRefresh(); stopAutoRefresh = null; }
  const items = holdings();
  if (items.length) {
    const { from, to } = rangeBounds('year');
    const series = investmentValueSeries(S().investmentTx, S().investments, from, to, 'year');
    const grid = getComputedStyle(document.body).getPropertyValue('--border').trim() || '#ECEEF2';
    const text = getComputedStyle(document.body).getPropertyValue('--muted').trim() || '#8A9099';
    const accent = getComputedStyle(document.body).getPropertyValue('--primary').trim() || '#2563EB';
    const accentSoft = getComputedStyle(document.body).getPropertyValue('--primary-soft').trim() || 'rgba(37,99,235,.12)';
    drawChart('investment-growth-chart', {
      type: 'line',
      data: {
        labels: series.labels,
        datasets: [{ label: 'Nilai portofolio', data: series.values, borderColor: accent, backgroundColor: accentSoft, fill: true, tension: .3, pointRadius: 0, borderWidth: 2 }]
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

  // Auto-refresh hanya saat halaman investasi aktif.
  stopAutoRefresh = startAutoPriceRefresh(
    () => S().investments,
    async () => {
      await appCtx.refresh();
    }
  );
}

export function openAllPrices() {
  const items = S().investments || [];
  if (!items.length) {
    toast('Belum ada aset investasi.', 'info');
    return;
  }
  const html = `
    <div class="sheet-head"><div><h2>Perbarui harga</h2><p>Perbarui harga manual, atau ambil harga otomatis untuk aset crypto/saham/ETF yang punya simbol.</p></div></div>
    <div class="form-actions" style="margin-top:0">
      <button class="btn btn-primary" data-action="refresh-auto-prices">${icon('refresh-cw')} Ambil harga otomatis</button>
    </div>
    <div class="card">${items.map((i) => {
      const auto = i.auto_price && i.market !== 'manual';
      const sym = normalizeSymbol(i.symbol);
      return `
      <div class="list-row clickable" data-update-price="${i.id}">
        ${iconBox(auto ? 'refresh-cw' : 'pencil', auto ? 'primary' : 'warning')}
        <div class="row-main">
          <div class="row-title">${escapeHtml(i.name)}${sym ? ` <span class="row-sub">(${escapeHtml(sym)})</span>` : ''}</div>
          <div class="row-sub">${auto ? `Otomatis ${i.market === 'crypto' ? 'crypto' : 'saham/ETF IDX'}` : 'Manual'}${i.last_price_at ? ` · ${escapeHtml(formatDateTime(i.last_price_at))}` : ''}</div>
        </div>
        <div class="row-end"><div class="row-amount">${formatIDR(i.current_price)}</div></div>
        <span class="row-chevron">${icon('chevron-right')}</span>
      </div>`;
    }).join('')}</div>`;
  openSheet(html, {
    onMount(content) {
      content.querySelector('[data-action="refresh-auto-prices"]')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.textContent = 'Memperbarui...';
        try {
          const result = await refreshInvestmentPrices(S().investments, { silent: false });
          if ((result.updated || 0) > 0 || (result.errors || []).length > 0 || result.failed === 0) {
            closeSheet();
            await appCtx.refresh();
          }
        } catch (err) {
          toast(err.message || 'Gagal memperbarui harga.', 'error');
        } finally {
          btn.disabled = false;
        }
      });
      content.querySelectorAll('[data-update-price]').forEach((el) => {
        el.onclick = () => openInvestmentTxForm('price', el.dataset.updatePrice);
      });
    }
  });
}


export function unmountInvestments() {
  if (stopAutoRefresh) { stopAutoRefresh(); stopAutoRefresh = null; }
}
