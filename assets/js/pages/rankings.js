import { API } from '../api.js';
import { Charts } from '../charts.js';
import { meta, find } from '../universe.js';
import { $, $$, esc, icon, money, number, price, pct, deltaHTML, compact, skeleton, sourceHTML, empty, colorForKey, initials, pageHead, toast } from '../ui.js';

const WINDOWS = [
  ['7D', 5], ['1M', 21], ['3M', 63], ['6M', 126], ['12M', 9999],
];
const STATUS = {
  'COMPRA ATRATIVA': 'green',
  'NO PREÇO': 'cyan',
  'ESTICADO': 'gold',
};

const fnum = v => {
  if (v === undefined || v === null) return 0;
  if (typeof v === 'number') return v;
  const s = String(v).replace('%', '').replace(/\./g, '').replace(',', '.').trim();
  const n = parseFloat(s);
  return isFinite(n) ? n : 0;
};
const rate = (a, b) => b ? (a / b - 1) * 100 : 0;
const avg = arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;

const HEAD_TIPS = {
  bazin: 'Preço-teto Bazin: (DY% × cotação) ÷ 6% estima o preço justo pelo dividend yield.\nSaudável: cotação abaixo do teto, com DY de pelo menos 6% a.a.',
  graham: 'Preço-teto Graham: √(22,5 × LPA × VPA) é um limite conservador pelo lucro e pelo patrimônio.\nSaudável: cotação abaixo do teto.',
  mos: 'Margem de segurança: o quanto a cotação ficou abaixo do preço-teto (Bazin ou Graham).\nSaudável: acima de 10% nas ações e 5% nos FIIs.',
  pl: 'P/L (preço sobre lucro): quanto o mercado paga por cada R$ 1 de lucro da empresa.\nSaudável: abaixo de 15x; acima de 30x exige crescimento forte.',
  pvp: 'P/VP (preço sobre valor patrimonial): compara a cotação ao valor contábil por ação ou cota.\nSaudável: abaixo de 1x (desconto); acima de 2x exige justificativa.',
  roe: 'ROE / ROIC: retorno sobre o patrimônio dos acionistas e sobre o capital investido.\nSaudável: ROE acima de 15% e ROIC acima de 12%.',
  margin: 'Margem líquida: parcela da receita que vira lucro após todas as despesas.\nSaudável: acima de 15%; abaixo de 5% acende alerta.',
  debt: 'Dívida líquida / EBITDA: anos de EBITDA necessários para quitar a dívida líquida.\nSaudável: até 3x; acima de 3,5x indica risco de alavancagem.',
  vacancy: 'Vacância média: percentual de área ou unidades desocupadas dos imóveis do FII.\nSaudável: até 5%; acima de 15% acende alerta.',
  liquidity: 'Liquidez: volume médio negociado, indicando a facilidade de entrar e sair da posição.\nSaudável: acima de R$ 1 milhão por dia.',
  dy12: 'DY 12M: proventos dos últimos 12 meses divididos pela cotação atual.\nSaudável: acima de 6% a.a. em FIIs.',
};
const RANK_TIP_CSS = `<style>
.rank-tip{display:inline-flex;align-items:center;margin-left:5px;cursor:help;vertical-align:middle;outline:none}
.rank-tip .ic{width:13px;height:13px;opacity:.7;transition:opacity .15s}
.rank-tip:hover .ic,.rank-tip:focus .ic{opacity:1}
.rank-tip .sr-tip{display:none}
.rank-tip-box{position:fixed;z-index:9999;display:none;max-width:280px;padding:9px 11px;border:1px solid #334155;border-radius:8px;background:#0f172a;color:#f8fafc;box-shadow:0 10px 30px rgba(0,0,0,.45);font-size:12px;font-weight:400;line-height:1.5;white-space:pre-line;text-align:left;pointer-events:none}
.rank-tip-box.on{display:block}
</style>`;

function headTip(text) {
  return `<span class="rank-tip" tabindex="0" role="note"><svg class="ic" aria-hidden="true"><use href="#i-info"/></svg><span class="sr-tip">${esc(text)}</span></span>`;
}

function mountRankTips(view) {
  let tip = document.getElementById('rankTipFloat');
  if (!tip) {
    tip = document.createElement('div');
    tip.id = 'rankTipFloat';
    tip.className = 'rank-tip-box';
    document.body.appendChild(tip);
  }
  const show = e => {
    const host = e.target.closest?.('.rank-tip');
    if (!host) return;
    const src = host.querySelector('.sr-tip');
    tip.textContent = src ? src.textContent : '';
    tip.classList.add('on');
    const r = host.getBoundingClientRect();
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let left = r.left + r.width / 2 - w / 2;
    left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
    let top = r.bottom + 8;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 8);
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  };
  const hide = e => {
    if (e.target.closest?.('.rank-tip')) return;
    tip.classList.remove('on');
  };
  view.onmouseover = show;
  view.onmouseout = hide;
  view.onfocusin = show;
  view.onfocusout = hide;
}

function badges(list) {
  return `<div class="chips">${list.map(([k, label]) => `<button class="chip ${k === currentWindow ? 'active' : ''}" data-w="${k}">${label}</button>`).join('')}</div>`;
}

let currentWindow = '12M';
let viewRef = null;

function ceilingRows(type, rows, fundData, divData, chartData) {
  const isFii = type === 'fii';
  const sectors = {};
  rows.forEach(r => {
    const sec = isFii ? (r.segment || 'FII') : meta(r.symbol + '.SA').sector;
    (sectors[sec] ||= []).push(r);
  });

  const prepared = fundData.map((f, i) => {
    const row = rows[i];
    const D = f?.data || {};
    const px = fnum(row?.price) || fnum(D['Cotação']);
    const dy = fnum(row?.dy ?? D['Div. Yield'] ?? D['FFO Yield']);
    const bazin = dy ? (dy * px) / 6 : 0;
    const lpa = fnum(D['LPA']), vpa = fnum(D['VPA']);
    const graham = !isFii && lpa > 0 && vpa > 0 ? Math.sqrt(22.5 * lpa * vpa) : 0;
    const mosBazin = rate(bazin, px);
    const mosGraham = graham ? rate(graham, px) : null;
    const mos = mosGraham === null ? mosBazin : Math.max(mosBazin, mosGraham);

    const sec = isFii ? (row?.segment || 'FII') : meta((row?.symbol || '') + '.SA').sector;
    const peers = sectors[sec] || [];
    const sectorRoe = avg(peers.map(p => fnum(p.roe)).filter(Boolean));
    const sectorRic = avg(peers.map(p => fnum(p.roic)).filter(Boolean));
    const sectorMargin = avg(peers.map(p => fnum(p.netMargin)).filter(Boolean));
    const sectorVac = avg(peers.map(p => fnum(p.vacancy)).filter(Boolean));

    const roe = fnum(D['ROE'] || row?.roe), roic = fnum(D['ROIC'] || row?.roic);
    const margin = fnum(D['Marg. Líquida'] || row?.netMargin);
    const debt = fnum(D['Dív. Líquida']);
    const ev = fnum(D['Valor da firma']);
    const evEbitda = fnum(D['EV / EBITDA']);
    const ebitda = evEbitda ? ev / evEbitda : 0;
    const debtEbitda = ebitda ? debt / ebitda : null;
    const vacancy = fnum(D['Vacância Média'] || row?.vacancy);

    let health = 0;
    if (isFii) {
      if (dy >= 6) health++;
      if (vacancy > 0 && vacancy <= (sectorVac || 10)) health++;
      if (fnum(row?.pvp) && fnum(row.pvp) <= 1) health++;
    } else {
      if (roe >= 10 && roe >= sectorRoe) health++;
      if (roic >= 8 && roic >= sectorRic) health++;
      if (margin >= 5 && margin >= sectorMargin) health++;
      if (debtEbitda !== null && debtEbitda <= 3) health++;
    }
    const dividendCount = (divData[i]?.dividends || []).length;
    const s = chartData[i]?.series || [];
    const points = WINDOWS.find(w => w[0] === currentWindow)[1];
    const slice = s.length > points ? s.slice(-points) : s;
    const trend = slice.length > 1 ? rate(slice[slice.length - 1].c, slice[0].c) : 0;
    const score = mos * 0.45 + health * 6 + dy * 0.35 + trend * 0.15 + (dividendCount ? 1 : 0);
    const status = (mos > (isFii ? 5 : 10) && health >= (isFii ? 1 : 2)) ? 'COMPRA ATRATIVA'
      : mos >= -5 ? 'NO PREÇO' : 'ESTICADO';
    return {
      symbol: row?.symbol || D.symbol || '—',
      name: meta((row?.symbol || '') + '.SA').name,
      sector: sec,
      price: px, dy, bazin, graham, mos, mosBazin, mosGraham,
      pl: fnum(D['P/L'] || row?.pl), pvp: fnum(D['P/VP'] || row?.pvp),
      roe, roic, margin, debtEbitda, vacancy,
      liquidity: fnum(row?.liquidity),
      dividendCount, trend, health, score, status,
      source: f?._source || row?._source,
    };
  });
  return prepared.sort((a, b) => b.score - a.score).slice(0, 10);
}

function tableHTML(title, subtitle, rows, type) {
  if (!rows.length) return `<section class="card"><div class="card-h"><h3 class="card-title">${esc(title)}</h3></div>${empty('Sem dados', 'Não foi possível montar o ranking.', 'trophy')}</section>`;
  const isFii = type === 'fii';
  return `<section class="card"><div class="card-h"><div><h3 class="card-title">${icon('trophy')} ${esc(title)}</h3><div class="card-sub">${esc(subtitle)}</div></div>
    <span class="badge violet">Top 10</span></div>
    <div class="card-body tight"><div class="table-wrap"><table class="tbl matrix">
    <thead><tr>
      <th>#</th><th>Ativo</th><th class="num">Cotação</th>
      <th class="num">Teto Bazin ${headTip(HEAD_TIPS.bazin)}</th>${!isFii ? `<th class="num">Teto Graham ${headTip(HEAD_TIPS.graham)}</th>` : ''}
      <th class="num">Margem seg. ${headTip(HEAD_TIPS.mos)}</th><th class="num">P/L ${headTip(HEAD_TIPS.pl)}</th><th class="num">P/VP ${headTip(HEAD_TIPS.pvp)}</th>
      <th class="num">${isFii ? `Vacância ${headTip(HEAD_TIPS.vacancy)}` : `ROE / ROIC ${headTip(HEAD_TIPS.roe)}`}</th>
      <th class="num">${isFii ? `Liquidez ${headTip(HEAD_TIPS.liquidity)}` : `Marg. líq. ${headTip(HEAD_TIPS.margin)}`}</th>
      <th class="num">${isFii ? `DY 12M ${headTip(HEAD_TIPS.dy12)}` : `Dív.líq./EBITDA ${headTip(HEAD_TIPS.debt)}`}</th>
      <th class="num">Pagamentos</th><th class="num">Tendência</th><th>Sinal</th>
    </tr></thead><tbody>
    ${rows.map((r, i) => {
      const color = colorForKey(r.symbol);
      const medal = ['🥇', '🥈', '🥉'][i] || (i + 1);
      return `<tr class="row-link" data-symbol="${esc(r.symbol)}.SA"><td class="rank-num ${i < 3 ? 'top' : ''}">${medal}</td>
        <td><div class="ticker-cell"><span class="logo-sq" style="background:linear-gradient(135deg,${color},${color}99)">${initials(r.name || r.symbol)}</span>
          <div><b>${esc(r.symbol)}</b><small>${esc((isFii ? r.sector : meta(r.symbol + '.SA').sector) || '')}</small></div></div></td>
        <td class="num"><b>${price(r.price)}</b></td>
        <td class="num muted">${r.bazin ? price(r.bazin) : '—'}</td>
        ${!isFii ? `<td class="num muted">${r.graham ? price(r.graham) : '—'}</td>` : ''}
        <td class="num ${r.mos >= 0 ? 'up' : 'down'}"><b>${pct(r.mos, 1)}</b></td>
        <td class="num">${r.pl ? number(r.pl, 2) : '—'}</td>
        <td class="num">${r.pvp ? number(r.pvp, 2) : '—'}</td>
        <td class="num">${isFii ? (r.vacancy ? number(r.vacancy, 1) + '%' : '—') : `${r.roe ? number(r.roe, 1) + '%' : '—'} / ${r.roic ? number(r.roic, 1) + '%' : '—'}`}</td>
        <td class="num">${isFii ? (r.liquidity ? compact(r.liquidity) : '—') : (r.margin ? number(r.margin, 1) + '%' : '—')}</td>
        <td class="num">${isFii ? (r.dy ? number(r.dy, 2) + '%' : '—') : (r.debtEbitda !== null ? number(r.debtEbitda, 2) + 'x' : '—')}</td>
        <td class="num muted">${r.dividendCount || '—'}</td>
        <td class="num">${deltaHTML(r.trend, 1)}</td>
        <td><span class="badge ${STATUS[r.status]}">${esc(r.status)}</span></td></tr>`;
    }).join('')}</tbody></table></div></div></section>`;
}

async function loadGroup(type) {
  const data = await API.rankings(type);
  const rows = data.rows || [];
  const prelim = [...rows]
    .filter(r => fnum(r.dy) > 0 && fnum(r.dy) <= 30 && fnum(r.price) > 0 && find(r.symbol + '.SA'))
    .sort((a, b) => fnum(b.dy) - fnum(a.dy))
    .slice(0, 14);
  const funds = await Promise.all(prelim.map(r => API.fundamentals(r.symbol).catch(() => null)));
  const initial = ceilingRows(type, prelim, funds, [], []);
  const finalRows = initial.slice(0, 10);
  const symbols = finalRows.map(r => r.symbol + (type === 'stock' ? '.SA' : '.SA'));
  const [divs, charts] = await Promise.all([
    Promise.all(symbols.map(s => API.dividends(s).catch(() => ({ dividends: [] })))),
    Promise.all(symbols.map(s => API.chart(s, '1Y').catch(() => ({ series: [] })))),
  ]);
  // Recalcula com dados completos (dividendos e tendência da janela).
  const full = finalRows.map((r, i) => {
    const next = { ...r };
    next.dividendCount = (divs[i]?.dividends || []).length;
    const s = charts[i]?.series || [];
    const pts = WINDOWS.find(w => w[0] === currentWindow)[1];
    const slice = s.length > pts ? s.slice(-pts) : s;
    next.trend = slice.length > 1 ? rate(slice[slice.length - 1].c, slice[0].c) : 0;
    return next;
  }).sort((a, b) => b.score - a.score);
  return { rows: full, source: data };
}

async function render(view) {
  viewRef = view;
  const windows = WINDOWS.map(([k]) => `<button class="chip ${k === currentWindow ? 'active' : ''}" data-w="${k}">${k}</button>`).join('');
  view.innerHTML = RANK_TIP_CSS + pageHead('Rankings', 'Matriz de <em>decisão</em>', 'Top 10 de ações e FIIs com preço-teto, margem de segurança e saúde financeira. Indicadores reais do Fundamentus e histórico do Yahoo Finance.',
    `<div class="chips" id="rankWindows">${windows}</div>`)
    + `<div class="note" style="margin-bottom:16px">${icon('info')} <span><b>Selo quantitativo, não recomendação de investimento.</b> "COMPRA ATRATIVA" exige margem de segurança positiva e pelo menos dois indicadores de saúde acima da média do setor (um, para FIIs). Preço-Teto Bazin = (DY% × preço) ÷ 6%; Preço-Teto Graham = √(22,5 × LPA × VPA).</span></div>
    <div id="rankGroups"><section class="card"><div class="card-body">${skeleton(8, 42)}</div></section>
    <section class="card"><div class="card-body">${skeleton(8, 42)}</div></section></div>`;
  mountRankTips(view);

  async function loadAll() {
    const box = $('#rankGroups');
    box.innerHTML = `<section class="card"><div class="card-body">${skeleton(8, 42)}</div></section>
      <section class="card"><div class="card-body">${skeleton(8, 42)}</div></section>`;
    const [stocks, fiis] = await Promise.allSettled([loadGroup('stock'), loadGroup('fii')]);
    const sOk = stocks.status === 'fulfilled' ? stocks.value : null;
    const fOk = fiis.status === 'fulfilled' ? fiis.value : null;
    box.innerHTML = tableHTML('Top 10 Ações', 'Ordenado por combinação de margem de segurança, saúde setorial, DY e tendência', sOk?.rows || [], 'stock')
      + tableHTML('Top 10 Fundos Imobiliários', 'Mesma metodologia, com foco em vacância, liquidez e FFO/DY', fOk?.rows || [], 'fii')
      + `<div class="scope-note">${icon('info')}<span>Fonte dos indicadores: ${esc(sOk?.source?._source || fOk?.source?._source || 'Fundamentus')} · histórico e proventos: Yahoo Finance. Janela de tendência: ${esc(currentWindow)}.</span></div>`;
    box.onclick = e => {
      const row = e.target.closest('[data-symbol]');
      if (row) location.hash = '#/ativos/' + encodeURIComponent(row.dataset.symbol);
    };
  }

  $('#rankWindows').onclick = e => {
    const b = e.target.closest('[data-w]');
    if (!b) return;
    currentWindow = b.dataset.w;
    $$('#rankWindows .chip').forEach(c => c.classList.toggle('active', c === b));
    loadAll();
  };
  await loadAll();
}

export const rankings = { render, title: 'Rankings', route: 'rankings' };
