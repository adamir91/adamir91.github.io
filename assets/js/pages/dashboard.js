import { API } from '../api.js';
import { Store } from '../state.js';
import { Charts } from '../charts.js';
import { meta, STOCKS } from '../universe.js';
import { $, esc, icon, money, number, price, pct, deltaHTML, compact, skeleton, sourceHTML, timeAgo, dateBR, empty, colorForKey, initials, pageHead, toast } from '../ui.js';

const MOVERS = ['PETR4.SA', 'VALE3.SA', 'ITUB4.SA', 'BBAS3.SA', 'BBDC4.SA', 'WEGE3.SA', 'ABEV3.SA', 'B3SA3.SA', 'CMIG4.SA', 'LREN3.SA', 'PRIO3.SA', 'JBSS3.SA'];

// Nome exibido na saudação: primeiro nome da pessoa do perfil ativo.
// Sem perfil selecionado (carteira padrão), mantém o fallback "investidor".
function greetingName() {
  const p = Store.activeProfile();
  const name = String(p?.personName || p?.walletName || '').trim().split(/\s+/)[0];
  return name || 'investidor';
}

function greetingText() {
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
  return `${greet}, `;
}

export function greetingHTML() {
  return `${greetingText()}<em id="greetingName">${esc(greetingName())}</em>`;
}

// Atualiza a saudação já presente na tela ao trocar/criar/limpar perfil.
export function updateGreeting() {
  const el = document.getElementById('greetingName');
  if (el) el.textContent = greetingName();
}

document.addEventListener('profilechange', updateGreeting);

function kpi(label, value, delta, sparkData, iconName, color, source) {
  return `<article class="card kpi">
    <div class="kpi-top"><span class="kpi-label">${esc(label)}</span><span class="kpi-icon" style="color:${color};background:${color}1f">${icon(iconName)}</span></div>
    <div class="kpi-val">${value}</div>
    <div class="kpi-foot"><div>${delta || ''}<div style="margin-top:4px">${source || ''}</div></div>
      ${Charts.sparkline(sparkData, { w: 92, h: 34, color })}</div>
  </article>`;
}

function quoteRow(q, withStar = true) {
  const m = meta(q.symbol);
  const color = colorForKey(q.symbol);
  return `<tr class="row-link" data-symbol="${esc(q.symbol)}">
    ${withStar ? `<td style="width:28px"><button class="star-btn ${Store.isWatched(q.symbol) ? 'on' : ''}" data-star="${esc(q.symbol)}" title="Favoritar">${icon('star')}</button></td>` : ''}
    <td><div class="ticker-cell"><span class="logo-sq" style="background:linear-gradient(135deg,${color},${color}99)">${initials(m.name)}</span>
      <div><b>${esc(q.symbol.replace('.SA', ''))}</b><small>${esc(m.name)}</small></div></div></td>
    <td class="num"><b>${price(q.price)}</b></td>
    <td class="num">${deltaHTML(q.changePct)}</td>
  </tr>`;
}

async function render(view) {
  const watched = Store.watchlist();
  const holdings = Store.holdings();
  view.innerHTML = pageHead(
    'Visão geral',
    greetingHTML(),
    `Panorama do mercado em ${dateBR(new Date().toISOString())} · cotações e indicadores de fontes públicas, atualizados automaticamente.`,
    `<button class="btn" id="dashRefresh">${icon('refresh')} Atualizar</button><a class="btn primary" href="#/carteira">${icon('wallet')} Minha carteira</a>`
  ) + `<div class="marquee" id="tickerStrip"><div class="marquee-track">${Array.from({ length: 2 }, () => Array.from({ length: 12 }, () => `<div class="skeleton" style="width:130px;height:18px;display:inline-block;margin:0 15px"></div>`).join('')).join('')}</div></div>
    <div class="grid g-4" id="kpis">${skeleton(1, 138).repeat(4).replace(/<div class="grid/g, '')}</div>
    <div class="grid g-32">
      <section class="card" id="ibovCard"><div class="card-h"><div><h3 class="card-title">${icon('trend')} Ibovespa</h3><div class="card-sub">Evolução do índice · dados reais</div></div><div class="chips" id="ibovRanges"></div></div>
        <div class="card-body" id="ibovChart">${skeleton(1, 260)}</div></section>
      <section class="card" id="portCard"><div class="card-h"><div><h3 class="card-title">${icon('wallet')} Sua carteira</h3><div class="card-sub">Posição consolidada</div></div><a class="card-link" href="#/carteira">Abrir ${icon('chev')}</a></div>
        <div class="card-body" id="portBody">${skeleton(1, 260)}</div></section>
    </div>
    <div class="grid g-2">
      <section class="card"><div class="card-h"><div><h3 class="card-title">${icon('star')} Minha lista</h3><div class="card-sub">${watched.length} ativos acompanhados</div></div><a class="card-link" href="#/ativos">Explorar ${icon('chev')}</a></div>
        <div class="card-body tight"><div class="table-wrap"><table class="tbl"><thead><tr><th></th><th>Ativo</th><th class="num">Preço</th><th class="num">Var. dia</th></tr></thead><tbody id="watchBody"><tr><td colspan="4">${skeleton(4, 34)}</td></tr></tbody></table></div></div></section>
      <section class="card"><div class="card-h"><div><h3 class="card-title">${icon('bolt')} Movimentos do mercado</h3><div class="card-sub">Maiores altas e baixas entre ativos líquidos</div></div></div>
        <div class="card-body" id="moversBody">${skeleton(4, 34)}</div></section>
    </div>
    <section class="card"><div class="card-h"><div><h3 class="card-title">${icon('coin')} Cripto em destaque</h3><div class="card-sub">Preços em reais · CoinGecko</div></div><a class="card-link" href="#/ativos?tab=cripto">Ver mais ${icon('chev')}</a></div>
      <div class="card-body" id="cryptoBody">${skeleton(4, 44)}</div></section>
    <div class="scope-note">${icon('info')}<span>Os dados são obtidos em tempo real de provedores públicos. Quando um provedor está lento ou indisponível, o sistema consulta fontes alternativas e, se necessário, exibe a última cotação válida em cache (sinalizada no rodapé de cada bloco). Este conteúdo é informativo e não constitui recomendação de investimento.</span></div>`;

  $('#dashRefresh').onclick = () => { API.clearCache(); toast('Atualizando dados…'); render(view); };

  let ibovRange = Store.prefs().ibovRange || '1M';
  async function loadIbov() {
    const box = $('#ibovChart');
    if (!box) return;
    try {
      const [chart, quote] = await Promise.all([API.chart('^BVSP', ibovRange), API.quote('^BVSP')]);
      Charts.line(box, [{ name: 'Ibovespa', color: '#7b6cff', values: chart.series.map(p => ({ t: p.t, c: p.c })) }],
        { height: 270, fmtY: v => number(v / 1000, 0) + 'k', fmtTip: v => number(v, 0) + ' pts' });
      const head = $('#ibovCard .card-sub');
      if (head) head.innerHTML = `${esc(quote.name)} · <b style="color:var(--txt)">${number(quote.price, 0)} pts</b> · ${pct(quote.changePct)} · ${sourceHTML(chart)}`;
    } catch (e) { box.innerHTML = empty('Não foi possível carregar o índice', e.message, 'trend'); }
  }
  const ranges = $('#ibovRanges');
  if (ranges) {
    ranges.innerHTML = [['1M', '1M'], ['6M', '6M'], ['1Y', '1A'], ['5Y', '5A']].map(([v, l]) => `<button class="chip ${v === ibovRange ? 'active' : ''}" data-r="${v}">${l}</button>`).join('');
    ranges.onclick = e => {
      const b = e.target.closest('[data-r]');
      if (!b) return;
      ibovRange = b.dataset.r;
      Store.setPrefs({ ibovRange });
      [...ranges.children].forEach(c => c.classList.toggle('active', c === b));
      loadIbov();
    };
  }

  const tasks = [
    API.macro().catch(e => ({ error: e.message })),
    API.chart('^BVSP', '1M').catch(() => ({ series: [] })),
    API.crypto(6).catch(e => ({ error: e.message, coins: [] })),
    watched.length ? API.quotes(watched).catch(() => ({ quotes: [] })) : Promise.resolve({ quotes: [] }),
    API.quotes(MOVERS).catch(() => ({ quotes: [] })),
  ];
  if (holdings.length) tasks.push(API.quotes([...new Set(holdings.map(h => h.symbol))]).catch(() => ({ quotes: [] })));
  const [macro, ibovChart, crypto, watch, movers, portQuotes] = await Promise.all(tasks);

  // KPIs
  const kbox = $('#kpis');
  if (kbox) {
    const ind = id => (macro.indicators || []).find(i => i.id === id) || {};
    const ib = ind('ibov'), usd = ind('usd'), selic = ind('selic');
    const btc = (crypto.coins || []).find(c => c.symbol === 'BTC') || {};
    kbox.style.display = '';
    kbox.innerHTML =
      kpi('Ibovespa', number(ib.value, 0) + ' <small style="font-size:12px;color:var(--muted)">pts</small>', deltaHTML(ib.changePct), ibovChart.series?.map(p => p.c) || [], 'trend', '#7b6cff', sourceHTML(macro)) +
      kpi('Dólar comercial', money(usd.value), deltaHTML(usd.changePct), macro.history?.usd?.map(p => p.value) || [], 'coin', '#4cc9f0', sourceHTML(macro)) +
      kpi('Bitcoin', btc.price ? money(btc.price) : '—', deltaHTML(btc.change24h), btc.sparkline || [], 'bolt', '#ffc857', sourceHTML(crypto)) +
      kpi('Selic meta', (selic.value ? number(selic.value, 2) + '%' : '—'), '<span class="delta flat">meta</span>', macro.history?.selic?.map(p => p.value) || [], 'shield', '#2ee6a8', sourceHTML(macro));
    kbox.className = 'grid g-4';
  }

  // Ticker strip
  const strip = $('#tickerStrip .marquee-track');
  if (strip) {
    const items = (watch.quotes || []).filter(q => !q.error).slice(0, 10);
    if (items.length) {
      const html = items.map(q => `<div class="mq-item"><b>${esc(q.symbol.replace('.SA', ''))}</b><span>${price(q.price)}</span><span class="${q.changePct >= 0 ? 'up' : 'down'}">${pct(q.changePct)}</span></div>`).join('');
      strip.innerHTML = html + html;
    } else strip.innerHTML = '<div class="mq-item muted">Cotações indisponíveis no momento</div>';
  }

  // Watchlist
  const wb = $('#watchBody');
  if (wb) {
    const rows = (watch.quotes || []).filter(q => !q.error);
    wb.innerHTML = rows.length ? rows.map(q => quoteRow(q)).join('') : `<tr><td colspan="4">${empty('Lista vazia', 'Adicione ativos na página Ativos.', 'star')}</td></tr>`;
    wb.onclick = e => {
      const star = e.target.closest('[data-star]');
      if (star) { e.stopPropagation(); Store.toggleWatch(star.dataset.star); toast('Lista atualizada'); render(view); return; }
      const row = e.target.closest('[data-symbol]');
      if (row) location.hash = '#/ativos/' + encodeURIComponent(row.dataset.symbol);
    };
  }

  // Movers
  const mb = $('#moversBody');
  if (mb) {
    const rows = (movers.quotes || []).filter(q => !q.error && isFinite(q.changePct)).sort((a, b) => b.changePct - a.changePct);
    const top = rows.slice(0, 4), bottom = rows.slice(-4).reverse();
    const col = (title, list, cls) => `<div><div style="font-size:10px;text-transform:uppercase;letter-spacing:.1em;color:var(--muted);font-weight:800;margin:2px 0 7px">${title}</div>
      ${list.map(q => `<div style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--line)">
        <b style="flex:1;font-size:11.5px">${esc(q.symbol.replace('.SA', ''))}</b><span class="muted" style="font-size:11px">${price(q.price)}</span>${deltaHTML(q.changePct)}</div>`).join('')}</div>`;
    mb.innerHTML = rows.length ? `<div class="grid g-2" style="gap:18px;margin:0">${col('Maiores altas', top, 'up')}${col('Maiores baixas', bottom, 'down')}</div>
      <div style="margin-top:12px">${sourceHTML(movers.quotes?.[0])}</div>` : empty('Sem dados', 'Tente novamente em instantes.', 'trend');
  }

  // Carteira
  const pb = $('#portBody');
  if (pb) {
    if (!holdings.length) {
      pb.innerHTML = empty('Sua carteira está vazia', 'Registre suas operações para acompanhar evolução e rentabilidade.', 'wallet') +
        `<a class="btn primary block" href="#/carteira">${icon('plus')} Adicionar primeira operação</a>`;
    } else {
      const qmap = Object.fromEntries((portQuotes?.quotes || []).filter(q => q.price).map(q => [q.symbol, q]));
      let total = 0, cost = 0;
      const segs = holdings.filter(h => h.qty > 0).map(h => {
        const q = qmap[h.symbol];
        const v = q ? h.qty * q.price : h.qty * h.avgCost;
        total += v; cost += h.qty * h.avgCost;
        return { name: h.symbol.replace('.SA', ''), value: v, color: colorForKey(h.symbol) };
      });
      const pl = total - cost;
      pb.innerHTML = `<div style="font-size:10px;text-transform:uppercase;letter-spacing:.1em;color:var(--muted);font-weight:700">Patrimônio estimado</div>
        <div style="font-family:var(--display);font-size:28px;font-weight:700;letter-spacing:-.03em;margin:3px 0">${money(total)}</div>
        <div style="display:flex;gap:8px;align-items:center;margin-bottom:14px">${deltaHTML(cost ? (pl / cost) * 100 : 0)}<span class="muted" style="font-size:11px">${money(pl)} de resultado</span></div>
        <div class="donut-wrap">${Charts.donut(segs, { center: String(segs.length), centerSub: 'ativos' })}
          <div class="legend">${segs.sort((a, b) => b.value - a.value).slice(0, 5).map(s => `<div class="legend-row"><i class="legend-dot" style="background:${s.color}"></i><span class="lg-name">${esc(s.name)}</span><span class="lg-val">${total ? number((s.value / total) * 100, 1) + '%' : '—'}</span></div>`).join('')}</div>
        </div>`;
    }
  }

  // Cripto
  const cb = $('#cryptoBody');
  if (cb) cb.innerHTML = (crypto.coins || []).filter(c => c.symbol !== 'USDT' && c.symbol !== 'USDC').slice(0, 5).map(c => `<div style="display:flex;align-items:center;gap:11px;padding:8px 0;border-bottom:1px solid var(--line)">
      ${c.image ? `<img src="${esc(c.image)}" width="26" height="26" alt="" style="border-radius:50%">` : `<span class="logo-sq" style="background:${colorForKey(c.id)}">${initials(c.symbol)}</span>`}
      <div style="flex:1;min-width:0"><b style="font-size:11.5px">${esc(c.name)}</b><div class="muted" style="font-size:10px">${esc(c.symbol)}</div></div>
      <div style="width:70px">${Charts.sparkline(c.sparkline || [], { w: 70, h: 26, color: c.change24h >= 0 ? '#2ee6a8' : '#ff5f7e' })}</div>
      <div style="text-align:right"><b style="font-size:11.5px">${money(c.price)}</b><div>${deltaHTML(c.change24h)}</div></div></div>`).join('') + `<div style="margin-top:10px">${sourceHTML(crypto)}</div>`;

  loadIbov();
}

export const dashboard = { render, title: 'Painel', route: 'dashboard' };
