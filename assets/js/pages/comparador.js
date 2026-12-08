import { API } from '../api.js';
import { Store } from '../state.js';
import { Charts } from '../charts.js';
import { $, $$, esc, icon, money, number, price, pct, deltaHTML, compact, skeleton, sourceHTML, empty, colorForKey, pageHead, toast, createAssetAutocomplete } from '../ui.js';

const COLORS = ['#7b6cff', '#2ee6a8', '#4cc9f0', '#ffc857'];
const normSymbol = s => String(s || '').toUpperCase().replace(/\.SA$/, '');

function stats(values) {
  const v = values.filter(isFinite);
  if (v.length < 2) return { vol: null, dd: null, ret: null };
  const rets = v.slice(1).map((x, i) => x / v[i] - 1);
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const vol = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length) * Math.sqrt(252) * 100;
  let peak = v[0], dd = 0;
  for (const x of v) { if (x > peak) peak = x; dd = Math.min(dd, x / peak - 1); }
  return { vol, dd: dd * 100, ret: (v[v.length - 1] / v[0] - 1) * 100 };
}

function corr(a, b) {
  const n = Math.min(a.length, b.length) - 1;
  if (n < 3) return null;
  const x = a.slice(-n - 1), y = b.slice(-n - 1);
  const rx = x.slice(1).map((v, i) => v / x[i] - 1), ry = y.slice(1).map((v, i) => v / y[i] - 1);
  const mx = rx.reduce((s, v) => s + v, 0) / rx.length, my = ry.reduce((s, v) => s + v, 0) / ry.length;
  let num = 0, dx = 0, dy = 0;
  rx.forEach((v, i) => { num += (v - mx) * (ry[i] - my); dx += (v - mx) ** 2; dy += (ry[i] - my) ** 2; });
  return dx && dy ? num / Math.sqrt(dx * dy) : null;
}

async function render(view) {
  const saved = Store.prefs().compare || [];
  const slots = [saved[0] || 'PETR4.SA', saved[1] || 'VALE3.SA', saved[2] || '', saved[3] || ''];
  view.innerHTML = pageHead('Comparador', 'Compare <em>ativos</em>', 'Normalize o desempenho de até quatro ativos a partir de 100 e contraste indicadores, volatilidade e correlação.')
    + `<section class="card" style="margin-bottom:16px"><div class="card-h"><div><h3 class="card-title">${icon('compare')} Selecione até 4 ativos</h3><div class="card-sub">Ações, FIIs, ETFs e cripto no mesmo gráfico</div></div></div>
      <div class="card-body"><div class="form-row" id="compareSlots">${slots.map((s, i) => `<div class="field slot"><div class="slot-head"><i class="slot-dot" style="background:${COLORS[i]}"></i><label>Ativo ${i + 1}</label></div>
        <div data-ac-slot="${i}"></div></div>`).join('')}</div></div></section>
      <section class="card" style="margin-bottom:16px"><div class="card-h"><div><h3 class="card-title">${icon('trend')} Desempenho normalizado</h3><div class="card-sub">Base 100 no início do período · 12 meses</div></div>
      <div class="chips" id="cmpRange"><button class="chip" data-r="6M">6M</button><button class="chip active" data-r="1Y">1A</button><button class="chip" data-r="5Y">5A</button></div></div>
      <div class="card-body" id="cmpChart">${skeleton(1, 290)}</div><div class="chart-legend" id="cmpLegend"></div></section>
      <div class="grid g-2"><section class="card"><div class="card-h"><div><h3 class="card-title">${icon('grid')} Indicadores lado a lado</h3><div class="card-sub">Métricas reais de cada ativo</div></div></div>
        <div class="card-body tight"><div class="table-wrap" id="cmpTable">${skeleton(6, 36)}</div></div></section>
      <section class="card"><div class="card-h"><div><h3 class="card-title">${icon('layers')} Correlação de retornos</h3><div class="card-sub">Matrix de Pearson (diária, 12 meses)</div></div></div>
        <div class="card-body" id="cmpCorr">${skeleton(4, 36)}</div></section></div>`;

  let range = '1Y';
  let current = slots.filter(Boolean);
  let load = async () => {};
  const acs = slots.map((s, i) => {
    const ac = createAssetAutocomplete({ value: s, placeholder: 'Ticker ou nome…', label: 'Ativo ' + (i + 1), onChange: () => load() });
    $(`[data-ac-slot="${i}"]`).appendChild(ac.el);
    ac.input.addEventListener('change', () => load());
    return ac;
  });

  load = async function () {
    current = [...new Set(acs.map(ac => ac.getValue()).filter(Boolean))].slice(0, 4);
    Store.setPrefs({ compare: current });
    // Fonte única de cotação: o mesmo /api/quotes usado por Rankings e Painel.
    // Uma única chamada evita centavos diferentes entre as telas.
    const stockSymbols = current.filter(s => !s.startsWith('CRYPTO:'));
    let quoteMap = {};
    if (stockSymbols.length) {
      try {
        const res = await API.quotes(stockSymbols);
        quoteMap = Object.fromEntries((res?.quotes || []).map(q => [normSymbol(q.symbol), q]));
      } catch { quoteMap = {}; }
    }
    const chartBox = $('#cmpChart');
    chartBox.innerHTML = skeleton(1, 290);
    if (!current.length) { chartBox.innerHTML = empty('Selecione ativos', 'Escolha pelo menos dois ativos para comparar.', 'compare'); return; }
    const results = await Promise.all(current.map(async (sym, i) => {
      const isCrypto = sym.startsWith('CRYPTO:');
      const key = isCrypto ? sym.slice(7) : sym;
      try {
        let series, quote, extra = {};
        if (isCrypto) {
          const [c, q] = await Promise.all([API.cryptoChart(key, range === '6M' ? 180 : range === '5Y' ? 365 : 365), API.crypto(50)]);
          series = c.series;
          extra = (q.coins || []).find(x => x.id === key) || {};
          quote = { price: extra.price, changePct: extra.change24h, _source: c._source };
        } else {
          const c = await API.chart(sym, range);
          series = c.series;
          quote = quoteMap[normSymbol(sym)] || {};
          if (!quote.price) {
            try { quote = await API.quote(sym); } catch { quote = {}; }
          }
          try { extra = await API.fundamentals(sym.replace('.SA', '')).then(f => f.data); } catch { extra = {}; }
        }
        return { sym, color: COLORS[i], series: series.map(p => ({ t: p.t, c: p.c })), quote, extra, isCrypto };
      } catch (e) { return { sym, error: e.message, color: COLORS[i], series: [] }; }
    }));

    const valid = results.filter(r => r.series.length > 2);
    if (!valid.length) { chartBox.innerHTML = empty('Dados indisponíveis', results[0]?.error || 'Tente outros ativos.', 'trend'); return; }
    const n = Math.min(...valid.map(r => r.series.length));
    valid.forEach(r => { r.series = r.series.slice(-n); });
    const normalized = Charts.normalize(valid.map(r => ({ name: r.sym.replace('CRYPTO:', ''), color: r.color, values: r.series })));
    Charts.line(chartBox, normalized, { height: 290, fmtY: v => number(v, 0), fmtTip: v => number(v, 2) });
    $('#cmpLegend').innerHTML = normalized.map(s => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')
      + `<span>${sourceHTML({ _source: 'Yahoo Finance / CoinGecko' })}</span>`;

    // Tabela de indicadores
    const rows = [
      ['Preço atual', r => r.quote?.price ? money(r.quote.price) : '—'],
      ['Var. dia', r => r.quote?.changePct !== undefined ? deltaHTML(r.quote.changePct) : '—'],
      ['Retorno no período', r => { const s = stats(r.series.map(p => p.c)); return s.ret !== null ? pct(s.ret) : '—'; }],
      ['Volatilidade anual.', r => { const s = stats(r.series.map(p => p.c)); return s.vol !== null ? number(s.vol, 1) + '%' : '—'; }],
      ['Máx. drawdown', r => { const s = stats(r.series.map(p => p.c)); return s.dd !== null ? pct(s.dd, 1) : '—'; }],
      ['Dividend yield', r => r.extra?.['Div. Yield'] || (r.extra?.dy !== undefined ? number(r.extra.dy, 2) + '%' : '—')],
      ['P/L', r => r.extra?.['P/L'] || (r.extra?.pl ? number(r.extra.pl, 2) : '—')],
      ['P/VP', r => r.extra?.['P/VP'] || (r.extra?.pvp ? number(r.extra.pvp, 2) : '—')],
      ['ROE', r => r.extra?.['ROE'] || (r.extra?.roe ? number(r.extra.roe, 2) + '%' : '—')],
      ['Fonte', r => esc(r.quote?._source || r.extra?._source || '—')],
    ];
    $('#cmpTable').innerHTML = `<table class="matrix tbl"><thead><tr><th>Indicador</th>${valid.map(r => `<th style="color:${r.color}">${esc(r.sym.replace('CRYPTO:', ''))}</th>`).join('')}</tr></thead><tbody>
      ${rows.map(([label, fn]) => `<tr><td class="muted">${esc(label)}</td>${valid.map(r => `<td>${fn(r)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

    // Correlação
    const series = valid.map(r => r.series.map(p => p.c));
    $('#cmpCorr').innerHTML = `<table class="matrix tbl"><thead><tr><th></th>${valid.map(r => `<th style="color:${r.color}">${esc(r.sym.replace('CRYPTO:', '').slice(0, 6))}</th>`).join('')}</tr></thead><tbody>
      ${valid.map((r, i) => `<tr><td class="muted"><b style="color:${r.color}">${esc(r.sym.replace('CRYPTO:', '').slice(0, 6))}</b></td>
        ${valid.map((rr, j) => { const c = i === j ? 1 : corr(series[i], series[j]); return `<td>${c === null ? '—' : number(c, 2)}</td>`; }).join('')}</tr>`).join('')}</tbody></table>
      <div class="scope-note">${icon('info')}<span>Correlação de 1 indica movimentos perfeitos na mesma direção; valores negativos indicam movimento inverso. Use como apoio à diversificação.</span></div>`;
  };

  $('#cmpRange').onclick = e => {
    const b = e.target.closest('[data-r]');
    if (!b) return;
    range = b.dataset.r;
    $$('#cmpRange .chip').forEach(c => c.classList.toggle('active', c === b));
    load();
  };
  await load();
}

export const comparador = { render, title: 'Comparador', route: 'comparador' };
