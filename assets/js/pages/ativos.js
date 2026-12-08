import { API } from '../api.js';
import { Store } from '../state.js';
import { Charts } from '../charts.js';
import { meta, byType, cryptoSymbol, CRYPTO, FEATURED, find, b3Meta } from '../universe.js';
import { $, $$, esc, icon, money, number, price, pct, deltaHTML, compact, skeleton, sourceHTML, timeAgo, dateBR, empty, colorForKey, initials, pageHead, toast, openModal, closeModal, createAssetAutocomplete, infoTip, debounce } from '../ui.js';

const TYPE_LABELS = { stock: 'Ações', fii: 'FIIs', fund: 'Fundos & ETFs', cripto: 'Cripto' };

function sma(values, period) {
  const out = [];
  for (let i = period - 1; i < values.length; i++) {
    const slice = values.slice(i - period + 1, i + 1).map(v => +v.c);
    out.push({ t: values[i].t, c: slice.reduce((a, b) => a + b, 0) / period });
  }
  return out;
}
function bands(values, period = 20, mult = 2) {
  const upper = [], lower = [];
  for (let i = period - 1; i < values.length; i++) {
    const slice = values.slice(i - period + 1, i + 1).map(v => +v.c);
    const mean = slice.reduce((a, b) => a + b, 0) / period;
    const sd = Math.sqrt(slice.reduce((a, b) => a + (b - mean) ** 2, 0) / period);
    upper.push({ t: values[i].t, c: mean + mult * sd });
    lower.push({ t: values[i].t, c: mean - mult * sd });
  }
  return { upper, lower };
}

function starButton(symbol) {
  return `<button class="star-btn ${Store.isWatched(symbol) ? 'on' : ''}" data-star="${esc(symbol)}" title="Adicionar à minha lista">${icon('star')}</button>`;
}

let b3CatalogCache = null;
async function b3Catalog() {
  if (b3CatalogCache) return b3CatalogCache;
  try {
    const r = await fetch('/api/b3-catalog', { cache: 'no-store' });
    if (!r.ok) throw new Error('catálogo indisponível');
    b3CatalogCache = await r.json();
  } catch {
    b3CatalogCache = { assets: [], _source: null };
  }
  return b3CatalogCache;
}

// ---------------------------------------------------------------- listagem
async function list(view, initialTab = 'stock') {
  let type = TYPE_LABELS[initialTab] ? initialTab : 'stock';
  let query = '';
  let sort = 'symbol';
  view.innerHTML = pageHead('Universo de ativos', 'Explore <em>ativos</em>', 'Ações, FIIs, fundos listados e criptomoedas com dados de provedores públicos. Clique em um ativo para análise completa.')
    + `<section class="card"><div class="card-h" style="flex-wrap:wrap;gap:12px">
      <div class="chips" id="typeChips">${Object.entries(TYPE_LABELS).map(([k, v]) => `<button class="chip ${k === type ? 'active' : ''}" data-type="${k}">${v}</button>`).join('')}</div>
      <div style="display:flex;gap:8px;margin-left:auto;flex-wrap:wrap">
        <div class="searchbox" style="width:220px;position:static"><svg class="ic"><use href="#i-search"/></svg><input id="assetQuery" type="search" placeholder="Filtrar ativos…"></div>
        <select id="assetSort" style="width:140px"><option value="symbol">Código</option><option value="name">Nome</option><option value="price">Preço</option><option value="change">Variação</option></select>
      </div></div>
      <div class="card-body tight"><div class="table-wrap" id="assetTable">${skeleton(8, 42)}</div>
      <div id="assetFoot" style="padding:8px 8px 4px"></div></div></section>`;

  let seq = 0;
  async function load() {
    const box = $('#assetTable');
    if (!box) return;
    const my = ++seq;
    if (type === 'cripto') {
      box.innerHTML = skeleton(8, 42);
      let data;
      try { data = await API.crypto(40); }
      catch (e) { box.innerHTML = empty('Cripto indisponível', e.message, 'coin'); return; }
      if (my !== seq) return;
      let coins = (data.coins || []).filter(c => !['USDT', 'USDC', 'DAI'].includes(c.symbol) && (c.price || 0) > 0);
      if (query) coins = coins.filter(c => (c.name + c.symbol).toLowerCase().includes(query.toLowerCase()));
      else coins = coins.slice(0, 12);
      if (sort === 'name') coins.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
      else if (sort === 'price') coins.sort((a, b) => (b.price || 0) - (a.price || 0));
      else if (sort === 'change') coins.sort((a, b) => (b.change24h || 0) - (a.change24h || 0));
      else coins.sort((a, b) => (a.rank || 99) - (b.rank || 99));
      box.innerHTML = `<table class="tbl"><thead><tr><th>#</th><th>Ativo</th><th class="num">Preço</th><th class="num">24h</th><th class="num">7d</th><th class="num">Cap. mercado</th><th style="width:80px">7 dias</th><th></th></tr></thead><tbody>
        ${coins.map((c, i) => `<tr class="row-link" data-coin="${esc(c.id)}"><td class="rank-num">${c.rank || i + 1}</td>
          <td><div class="ticker-cell">${c.image ? `<img src="${esc(c.image)}" width="30" height="30" style="border-radius:50%" alt="">` : `<span class="logo-sq" style="background:${colorForKey(c.id)}">${initials(c.symbol)}</span>`}
            <div><b>${esc(c.symbol)}</b><small>${esc(c.name)}</small></div></div></td>
          <td class="num"><b>${money(c.price)}</b></td><td class="num">${deltaHTML(c.change24h)}</td><td class="num">${deltaHTML(c.change7d)}</td>
          <td class="num muted">${c.marketCap ? compact(c.marketCap) : '—'}</td>
          <td>${Charts.sparkline(c.sparkline || [], { w: 74, h: 26 })}</td>
          <td>${starButton(c.id)}</td></tr>`).join('')}</tbody></table>`;
      const foot = $('#assetFoot');
      if (foot) foot.innerHTML = `${sourceHTML(data)} · ${coins.length} ${query ? 'resultados' : 'destaques'} · Preços em BRL. Ordem por capitalização de mercado.`;
      box.onclick = e => {
        const star = e.target.closest('[data-star]');
        if (star) { e.stopPropagation(); Store.toggleWatch('CRYPTO:' + star.dataset.star); toast('Lista atualizada'); load(); return; }
        const row = e.target.closest('[data-coin]');
        if (row) location.hash = '#/ativos/cripto/' + encodeURIComponent(row.dataset.coin);
      };
      return;
    }

    let assets = [];
    let onlineSource = null;
    let catalogSource = null;
    const term = query.trim();
    if (!term) {
      // Busca vazia: apenas destaques, que sempre têm cotação real.
      assets = (FEATURED[type] || []).map(s => find(s) || b3Meta(s));
      if (!assets.length) assets = byType(type).slice(0, 12);
    } else {
      const needle = term.toLowerCase();
      const seen = new Set();
      const merge = list => list.filter(a => {
        const key = a.symbol.toUpperCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

      // 1) catálogo local + 2) catálogo completo da B3 (Fundamentus, cache 24h),
      // incluindo todas as variações ON/PN/UNT de cada empresa.
      assets = merge(byType(type).filter(a => (a.symbol + a.name + a.sector).toLowerCase().includes(needle)));
      const cat = await b3Catalog();
      catalogSource = cat;
      const fromCatalog = (cat.assets || [])
        .filter(a => {
          if (type === 'fii') return a.type === 'fii';
          if (type === 'stock') return a.type !== 'fii';
          return true;
        })
        .filter(a => (a.symbol + ' ' + (a.name || '') + ' ' + (a.sector || '')).toLowerCase().includes(needle))
        .map(a => b3Meta(a.symbol));
      assets = [...assets, ...merge(fromCatalog)];

      // 3) busca online (Yahoo Finance) para nomes e papéis não indexados.
      if (term.length >= 2) {
        try {
          const r = await API.search(term);
          const remote = (r.results || [])
            .filter(x => x.symbol && /\.SA$/i.test(x.symbol))
            .map(x => ({ symbol: x.symbol.toUpperCase(), name: x.name || x.symbol, sector: 'B3 · busca online', type: 'stock' }));
          const cryptos = CRYPTO
            .filter(c => (c.name + ' ' + c.symbol).toLowerCase().includes(needle))
            .map(c => ({ symbol: 'CRYPTO:' + c.id, name: c.name, sector: 'Cripto', type: 'cripto' }));
          assets = [...assets, ...merge([...remote, ...cryptos])];
          onlineSource = r;
        } catch { /* mantém o catálogo obtido acima */ }
      }
      assets = assets.slice(0, 40);
    }
    if (my !== seq) return;
    if (sort === 'name') assets = [...assets].sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === 'symbol') assets = [...assets].sort((a, b) => a.symbol.localeCompare(b.symbol));
    box.innerHTML = skeleton(Math.min(assets.length || 4, 8), 42);

    const b3 = assets.filter(a => !a.symbol.startsWith('CRYPTO:'));
    const cryptoAssets = assets.filter(a => a.symbol.startsWith('CRYPTO:'));
    let quotesData = { quotes: [] }, cryptoData = { coins: [] };
    const jobs = [];
    if (b3.length) jobs.push(API.quotes(b3.map(a => a.symbol)).then(r => { quotesData = r; }));
    if (cryptoAssets.length) jobs.push(API.crypto(50).then(r => { cryptoData = r; }));
    await Promise.allSettled(jobs);
    if (my !== seq) return;

    let rows = assets.map(a => {
      if (a.symbol.startsWith('CRYPTO:')) {
        const id = a.symbol.slice(7);
        const c = (cryptoData.coins || []).find(x => x.id === id);
        return {
          symbol: a.symbol, name: c?.name || a.name,
          sector: 'Cripto · ' + (c?.symbol || id.toUpperCase()),
          price: c?.price, changePct: c?.change24h, volume: c?.volume, coin: id,
        };
      }
      const q = (quotesData.quotes || []).find(x => x.symbol === a.symbol) || {};
      const m = meta(a.symbol);
      return {
        symbol: a.symbol,
        name: m.name !== a.symbol ? m.name : a.name,
        sector: m.sector !== 'Ativo' ? m.sector : a.sector,
        price: q.price, changePct: q.changePct, volume: q.volume,
      };
    });
    // Descarta papéis sem cotação: nunca exibir linhas com preço "—".
    rows = rows.filter(r => (r.price || 0) > 0);
    if (sort === 'price') rows.sort((a, b) => (b.price || 0) - (a.price || 0));
    if (sort === 'change') rows.sort((a, b) => (b.changePct || 0) - (a.changePct || 0));
    if (!rows.length) {
      box.innerHTML = empty('Nenhum ativo com cotação', 'Tente outro ticker ou nome. Catálogo B3 e busca online foram consultados.', 'search');
      const footEmpty = $('#assetFoot');
      if (footEmpty) footEmpty.innerHTML = '';
      return;
    }
    box.innerHTML = `<table class="tbl"><thead><tr><th></th><th>Ativo</th><th>Setor / segmento</th><th class="num">Preço</th><th class="num">Var. dia</th><th class="num">Volume</th><th></th></tr></thead><tbody>
      ${rows.map(r => {
        const color = colorForKey(r.symbol);
        const watchKey = r.coin ? 'CRYPTO:' + r.coin : r.symbol;
        const ident = r.coin ? `data-coin="${esc(r.coin)}"` : `data-symbol="${esc(r.symbol)}"`;
        return `<tr class="row-link" ${ident}><td>${starButton(watchKey)}</td>
          <td><div class="ticker-cell"><span class="logo-sq" style="background:linear-gradient(135deg,${color},${color}99)">${initials(r.name)}</span>
          <div><b>${esc(r.symbol.replace('.SA', ''))}</b><small>${esc(r.name)}</small></div></div></td>
          <td class="muted">${esc(r.sector)}</td><td class="num"><b>${price(r.price)}</b></td>
          <td class="num">${deltaHTML(r.changePct)}</td><td class="num muted">${r.volume ? compact(r.volume) : '—'}</td>
          <td class="muted">${icon('chev')}</td></tr>`;
      }).join('')}</tbody></table>`;
    const foot = $('#assetFoot');
    if (foot) {
      const origin = onlineSource || catalogSource || (quotesData.quotes || [])[0] || quotesData || cryptoData;
      const prefix = onlineSource ? 'Busca online · ' : catalogSource ? 'Catálogo B3 · ' : '';
      foot.innerHTML = `${prefix}${sourceHTML(origin)} · ${rows.length} ${term ? 'resultados' : 'destaques'} · cotações em BRL`;
    }

    box.onclick = e => {
      const star = e.target.closest('[data-star]');
      if (star) { e.stopPropagation(); Store.toggleWatch(star.dataset.star); toast('Lista atualizada'); load(); return; }
      const coinRow = e.target.closest('[data-coin]');
      if (coinRow) { location.hash = '#/ativos/cripto/' + encodeURIComponent(coinRow.dataset.coin); return; }
      const row = e.target.closest('[data-symbol]');
      if (row) location.hash = '#/ativos/' + encodeURIComponent(row.dataset.symbol);
    };
  }

  $('#typeChips').onclick = e => {
    const b = e.target.closest('[data-type]');
    if (!b) return;
    type = b.dataset.type;
    $$('#typeChips .chip').forEach(c => c.classList.toggle('active', c === b));
    load();
  };
  $('#assetQuery').oninput = debounce(e => { query = e.target.value; load(); }, 280);
  $('#assetSort').onchange = e => { sort = e.target.value; load(); };
  await load();
}

// ---------------------------------------------------------------- detalhe
function metric(label, value, sub = '') {
  return `<div class="metric"><label>${esc(label)}</label><strong>${value}</strong>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;
}

async function detail(view, symbol) {
  const isCrypto = symbol.startsWith('CRYPTO:');
  if (isCrypto) return cryptoDetail(view, symbol.slice(7));

  const m = meta(symbol);
  const color = colorForKey(symbol);
  view.innerHTML = pageHead('Análise de ativo', esc(m.name), 'Indicadores, histórico, proventos e resumo automatizado a partir de fontes públicas.',
    `<button class="btn" id="backList">${icon('chev')} Voltar</button><button class="btn" id="detailStar">${icon('star')} ${Store.isWatched(symbol) ? 'Na minha lista' : 'Acompanhar'}</button><button class="btn primary" id="detailAdd">${icon('plus')} Adicionar à carteira</button>`)
    + `<section class="card" style="margin-bottom:16px"><div class="card-body" style="padding:20px">
      <div class="detail-hero"><div class="detail-mark" style="background:linear-gradient(135deg,${color},${color}88)">${initials(m.name)}</div>
        <div class="detail-info"><div class="chips"><span class="badge violet">${esc(m.type === 'fii' ? 'FII' : m.type === 'fund' ? 'ETF / FUNDO' : 'AÇÃO')}</span><span class="badge">${esc(m.sector)}</span><span class="badge cyan">${esc(symbol)}</span></div>
        <h1>${esc(m.name)}</h1><p>${esc(symbol)} · B3 · preços em reais</p></div>
        <div class="detail-price"><div class="big" id="detailPrice">—</div><div id="detailDelta">${skeleton(1, 22)}</div><div id="detailSrc" style="margin-top:6px"></div></div>
      </div>
      <div class="metric-grid" id="detailMetrics" style="margin-top:18px">${skeleton(1, 60).repeat(4)}</div>
    </div></section>
    <section class="card" style="margin-bottom:16px"><div class="card-h"><div><h3 class="card-title">${icon('trend')} Histórico e indicadores técnicos</h3><div class="card-sub" id="chartSub">Séries reais de preço · toggle de médias móveis</div></div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center"><div class="chips" id="detailRanges"></div><div class="chips" id="techChips">
        <button class="chip active" data-tech="mm20">MM20</button><button class="chip" data-tech="mm50">MM50</button><button class="chip" data-tech="bb">Bollinger</button></div></div></div>
      <div class="card-body" id="detailChart">${skeleton(1, 280)}</div>
      <div class="chart-legend" id="chartLegend"></div>
    </section>
    <section class="card"><div class="tabs" id="detailTabs">
      <button class="tab active" data-tab="overview">Visão geral</button><button class="tab" data-tab="fund">Indicadores</button>
      <button class="tab" data-tab="div">Proventos</button><button class="tab" data-tab="results">Demonstrativos</button>
      <button class="tab" data-tab="ai">${icon('spark')} Resumo IA</button>
    </div>
      <div class="tab-pane active" id="pane-overview">${skeleton(4, 40)}</div>
      <div class="tab-pane" id="pane-fund"></div><div class="tab-pane" id="pane-div"></div>
      <div class="tab-pane" id="pane-results"></div><div class="tab-pane" id="pane-ai"></div>
    </section>`;

  $('#backList').onclick = () => location.hash = '#/ativos';
  $('#detailStar').onclick = e => {
    const on = Store.toggleWatch(symbol);
    e.currentTarget.innerHTML = icon('star') + ' ' + (on ? 'Na minha lista' : 'Acompanhar');
    toast(on ? 'Adicionado à sua lista' : 'Removido da sua lista');
  };
  $('#detailAdd').onclick = () => openTradeModal(symbol, m.name);

  const [qRes, chartRes, fundRes, divRes] = await Promise.allSettled([
    API.quote(symbol), API.chart(symbol, '1Y'), API.fundamentals(symbol.replace('.SA', '')),
    API.dividends(symbol),
  ]);
  const q = qRes.status === 'fulfilled' ? qRes.value : {};
  const chart = chartRes.status === 'fulfilled' ? chartRes.value : { series: [] };
  const fund = fundRes.status === 'fulfilled' ? fundRes.value : { data: {} };
  const div = divRes.status === 'fulfilled' ? divRes.value : { dividends: [] };
  const F = fund.data || {};

  const dp = $('#detailPrice');
  if (dp) {
    dp.innerHTML = q.price ? price(q.price) : '—';
    $('#detailDelta').innerHTML = q.changePct !== undefined ? deltaHTML(q.changePct) : '';
    $('#detailSrc').innerHTML = sourceHTML(q);
  }
  const met = $('#detailMetrics');
  if (met) met.innerHTML = [
    metric('Preço', q.price ? money(q.price) : '—'),
    metric('Máx / mín dia', q.dayHigh ? `${price(q.dayLow)} – ${price(q.dayHigh)}` : '—'),
    metric('Volume', q.volume ? compact(q.volume) : '—'),
    metric('Máx 52 sem', q.week52High ? price(q.week52High) : '—'),
    metric('Mín 52 sem', q.week52Low ? price(q.week52Low) : '—'),
    metric('Moeda', esc(q.currency || 'BRL')),
    metric(F['Valor de mercado'] ? 'Valor de mercado' : 'Atualizado em', F['Valor de mercado'] ? 'R$ ' + esc(F['Valor de mercado']) : timeAgo(q.marketTime)),
    metric('Fonte', esc(q._source || '—'), q._stale ? 'dados em cache' : 'consulta direta'),
  ].join('');

  // Abas
  const overview = $('#pane-overview');
  if (overview) {
    const high = q.week52High || 1, low = q.week52Low || 0;
    const pos = high > low ? Math.max(0, Math.min(100, ((q.price || low) - low) / (high - low) * 100)) : 50;
    overview.innerHTML = `<div class="grid g-2" style="margin:0">
      <div><h4 style="font-family:var(--display);font-size:13px;margin:0 0 12px">Posição na faixa de 52 semanas</h4>
        <div class="bar-track" style="height:9px"><div class="bar-fill" style="width:${pos}%"></div></div>
        <div style="display:flex;justify-content:space-between;color:var(--muted);font-size:10px;margin-top:6px"><span>${price(low)}</span><span>${number(pos, 0)}% da faixa</span><span>${price(high)}</span></div>
        <div style="margin-top:20px">${metricGrid([
          ['Setor', esc(m.sector)], ['Tipo', m.type === 'fii' ? 'Fundo imobiliário' : m.type === 'fund' ? 'ETF / fundo listado' : 'Ação'],
          ['Cotação Fundamentus', F['Cotação'] ? 'R$ ' + esc(F['Cotação']) : '—'], ['Data da cotação', esc(F['Data út cot'] || F['Data última cot'] || '—')],
        ])}</div></div>
      <div><h4 style="font-family:var(--display);font-size:13px;margin:0 0 12px">Como ler estes dados</h4>
        <div class="note">Preços e volumes vêm do <b>Yahoo Finance</b>; os indicadores fundamentalistas do <b>Fundamentus</b>; os proventos do histórico de eventos do <b>Yahoo Finance</b>; as manchetes do <b>Google Notícias</b>. O resumo é gerado por regras extrativas sobre esses dados — não há números estimados ou inventados.</div>
        <div class="note warn" style="margin-top:10px">${icon('info')} Rentabilidade passada não garante resultados futuros. Consulte o formulário de referência e os relatórios oficiais antes de decidir.</div>
      </div></div>`;
  }

  const fundPane = $('#pane-fund');
  if (fundPane) {
    const groups = [
      ['Valuation', ['P/L', 'LPA', 'P/VP', 'VPA', 'VP/Cota', 'P/EBIT', 'PSR', 'P/Ativos', 'EV / EBITDA', 'EV / EBIT']],
      ['Rentabilidade & eficiência', ['ROE', 'ROIC', 'Marg. Bruta', 'Marg. EBIT', 'Marg. Líquida', 'Giro Ativos', 'Cres. Rec (5a)', 'Liquidez Corr']],
      ['Proventos', ['Div. Yield', 'FFO Yield', 'Dividendo/cota', 'FFO/Cota']],
      ['Estrutura', ['Valor de mercado', 'Valor da firma', 'Patrim. Líq', 'Patrim Líquido', 'Dív. Bruta', 'Dív. Líquida', 'Nro. Ações', 'Nro. Cotas']],
      ['FII — imóveis', ['Qtd imóveis', 'Vacância Média', 'Cap Rate', 'Aluguel/m2', 'Imóveis/PL do FII', 'Relatório']],
    ];
    fundPane.innerHTML = Object.keys(F).length ? groups.filter(g => g[1].some(k => F[k])).map(g => `<div style="margin-bottom:18px">
      <h4 style="font-family:var(--display);font-size:12px;color:var(--accent-2);letter-spacing:.06em;text-transform:uppercase;margin:0 0 8px">${g[0]}</h4>
      ${metricGrid(g[1].filter(k => F[k]).map(k => [k, esc(F[k])]))}</div>`).join('')
      + `<div class="scope-note">${icon('info')}<span>Fonte: Fundamentus · último balanço processado conforme informado pelo provedor. ${sourceHTML(fund)}</span></div>`
      : empty('Indicadores indisponíveis', 'O provedor não retornou dados fundamentalistas para este ativo.', 'info');
  }

  const divPane = $('#pane-div');
  if (divPane) {
    const ds = div.dividends || [];
    divPane.innerHTML = ds.length ? `<div style="display:flex;gap:20px;flex-wrap:wrap;margin-bottom:14px">
        <div><div class="card-sub">Proventos em 5 anos</div><div style="font-family:var(--display);font-size:20px;font-weight:700">${money(div.total5y)}</div></div>
        <div><div class="card-sub">Pagamentos</div><div style="font-family:var(--display);font-size:20px;font-weight:700">${div.count}</div></div>
        <div><div class="card-sub">Último</div><div style="font-family:var(--display);font-size:20px;font-weight:700">${money(ds[ds.length - 1].amount, 4)}</div></div>
      </div>
      ${Charts.bars(ds.slice(-18).map(d => ({ label: d.date, value: d.amount })), { height: 200 })}
      <div class="table-wrap" style="margin-top:12px;max-height:230px;overflow:auto"><table class="tbl"><thead><tr><th>Data de pagamento</th><th class="num">Valor por ativo</th></tr></thead><tbody>
        ${ds.slice().reverse().map(d => `<tr><td>${dateBR(d.date)}</td><td class="num"><b>${money(d.amount, 4)}</b></td></tr>`).join('')}</tbody></table></div>
      <div class="scope-note">${icon('info')}<span>Fonte: Yahoo Finance (eventos de dividendos). Valores brutos por ação/cota, sujeitos a imposto de renda conforme a legislação vigente. ${sourceHTML(div)}</span></div>`
      : empty('Sem proventos registrados', 'Não há eventos de dividendos disponíveis para este ativo no período.', 'coin');
  }

  const resPane = $('#pane-results');
  if (resPane) {
    const rows12 = [['Receita Líquida', F['Receita Líquida'] || F['Receita']], ['EBIT', F['EBIT']], ['Lucro Líquido', F['Lucro Líquido'] || F['FFO']], ['Margem líquida', F['Marg. Líquida']], ['ROE', F['ROE']], ['ROIC', F['ROIC']]];
    const r3 = F.recent3m || {};
    resPane.innerHTML = Object.values(F).some(v => v) ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Indicador</th><th class="num">Últimos 12 meses</th><th class="num">Últimos 3 meses</th></tr></thead><tbody>
      ${rows12.map(([label, v]) => `<tr><td>${esc(label)}</td><td class="num"><b>${esc(v || '—')}</b></td><td class="num muted">${esc(r3[label] || '—')}</td></tr>`).join('')}
      </tbody></table></div><div class="scope-note">${icon('info')}<span>Demonstrativos divulgados pela companhia e compilados pelo Fundamentus. Para os relatórios completos, acesse a área de relações com investidores da empresa ou o B3.</span></div>`
      : empty('Demonstrativos indisponíveis', 'Os resultados não foram retornados pelo provedor.', 'file');
  }

  const aiPane = $('#pane-ai');
  let aiLoaded = false;
  async function loadAI() {
    if (aiLoaded) return;
    aiLoaded = true;
    aiPane.innerHTML = `<div style="display:flex;align-items:center;gap:10px;color:var(--muted);padding:16px">${icon('spark')} Gerando resumo a partir de indicadores fundamentais… ${skeleton(1, 18)}</div>`;
    try {
      const s = await API.summary(symbol.replace('.SA', ''));
      const cls = x => x === 'PONTO POSITIVO' ? 'green' : x === 'ATENÇÃO' ? 'gold' : 'cyan';
      aiPane.innerHTML = `<div class="grid g-2" style="margin:0"><div>
        <div class="chips" style="margin-bottom:12px"><span class="badge violet">Resumo automático</span><span class="badge">${esc(s.type)}</span><span class="badge cyan">${esc(s.company)}</span></div>
        <ul class="summary-bullets">${(s.bullets || []).map(b => {
          const it = typeof b === 'string' ? { text: b, status: 'NEUTRO', metric: 'Indicador' } : b;
          return `<li><div class="sb-top"><b>${esc(it.metric || 'Indicador')}</b><span class="badge ${cls(it.status)}">${esc(it.status || 'NEUTRO')}</span></div><div>${it.text || ''}</div></li>`;
        }).join('')}</ul></div>
        <div><h4 style="font-family:var(--display);font-size:12px;margin:0 0 10px">Documentos e fontes oficiais</h4>
          <div class="link-list">${s.links.map(l => `<a class="link-row" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}${icon('external')}</a>`).join('')}</div>
          <div class="note warn" style="margin-top:14px">${esc(s.disclaimer)}</div>
          <div class="scope-note">${icon('info')}<span>${esc(s.sources.join(' · '))} · gerado em ${dateBR(s.generatedAt)}</span></div>
        </div></div>`;
    } catch (e) { aiPane.innerHTML = empty('Não foi possível gerar o resumo', e.message, 'spark'); aiLoaded = false; }
  }

  $('#detailTabs').onclick = e => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    $$('#detailTabs .tab').forEach(t => t.classList.toggle('active', t === b));
    $$('.tab-pane').forEach(p => p.classList.toggle('active', p.id === 'pane-' + b.dataset.tab));
    if (b.dataset.tab === 'ai') loadAI();
  };

  // Gráfico + indicadores técnicos
  const tech = { mm20: true, mm50: false, bb: false };
  let range = '1Y';
  const rangesBox = $('#detailRanges');
  if (rangesBox) rangesBox.innerHTML = [['1S', '1S'], ['1M', '1M'], ['6M', '6M'], ['1Y', '1A'], ['5Y', '5A']].map(([v, l]) => `<button class="chip ${v === range ? 'active' : ''}" data-r="${v}">${l}</button>`).join('');
  function drawChart() {
    const box = $('#detailChart');
    if (!box) return;
    const vals = chart.series || [];
    if (vals.length < 2) { box.innerHTML = empty('Sem histórico', 'Não foi possível carregar a série de preços.', 'trend'); return; }
    const series = [{ name: 'Preço', color: '#7b6cff', values: vals.map(p => ({ t: p.t, c: p.c })) }];
    if (tech.mm20 && vals.length >= 20) series.push({ name: 'MM20', color: '#ffc857', values: sma(vals, 20) });
    if (tech.mm50 && vals.length >= 50) series.push({ name: 'MM50', color: '#4cc9f0', values: sma(vals, 50) });
    if (tech.bb && vals.length >= 20) {
      const b = bands(vals);
      series.push({ name: 'BB superior', color: '#ff7a9c', values: b.upper });
      series.push({ name: 'BB inferior', color: '#2ee6a8', values: b.lower });
    }
    const len = Math.min(...series.map(s => s.values.length));
    series.forEach(s => { s.values = s.values.slice(-len); });
    Charts.line(box, series, { height: 290, fmtTip: v => money(v), fmtY: v => price(v), area: series.length === 1 });
    const lg = $('#chartLegend');
    if (lg) lg.innerHTML = series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('') + `<span>${sourceHTML(chart)}</span>`;
    const sub = $('#chartSub');
    if (sub) sub.textContent = `${vals.length} pontos · ${esc(range)} · preço de fechamento`;
  }
  async function reloadChart() {
    try {
      const c = await API.chart(symbol, range);
      chart.series = c.series;
      chart._source = c._source;
      drawChart();
    } catch (e) { toast('Falha ao carregar o período: ' + e.message, 'err'); }
  }
  rangesBox.onclick = e => {
    const b = e.target.closest('[data-r]');
    if (!b) return;
    range = b.dataset.r;
    [...rangesBox.children].forEach(c => c.classList.toggle('active', c === b));
    reloadChart();
  };
  $('#techChips').onclick = e => {
    const b = e.target.closest('[data-tech]');
    if (!b) return;
    const k = b.dataset.tech;
    tech[k] = !tech[k];
    b.classList.toggle('active', tech[k]);
    drawChart();
  };
  drawChart();
}

function metricGrid(rows) {
  return `<div class="metric-grid">${rows.map(([l, v]) => metric(l, v)).join('')}</div>`;
}

export function openTradeModal(symbol, name, tx = null) {
  const editing = !!tx;
  const currentSymbol = editing ? tx.symbol : symbol;
  const fieldValue = key => editing ? esc(tx[key] ?? '') : '';
  const symbolField = currentSymbol
    ? `<div class="field"><label>Ativo</label>${editing
        ? `<input type="text" id="txSymbol" value="${esc(currentSymbol)}">`
        : `<input type="text" id="txSymbol" value="${esc(currentSymbol)}" readonly>`}</div>`
    : `<div class="field"><label>Ativo</label><div id="txSymbolSlot"></div></div>`;
  const isBuy = !editing || tx.type !== 'sell';
  const dateValue = editing ? esc(tx.date || '') : new Date().toISOString().slice(0, 10);
  const feesValue = editing ? esc(tx.fees ?? 0) : '0';
  openModal(editing ? 'Editar operação' : 'Registrar operação', `<div class="form-row">
    ${symbolField}
    <div class="field"><label>Operação</label><select id="txType"><option value="buy" ${isBuy ? 'selected' : ''}>Compra</option><option value="sell" ${!isBuy ? 'selected' : ''}>Venda</option></select></div>
    <div class="field"><label>Quantidade</label><input type="number" id="txQty" min="0.0001" step="any" placeholder="100" value="${fieldValue('qty')}"></div>
    <div class="field"><label>Preço (R$)</label><input type="number" id="txPrice" min="0" step="any" placeholder="0,00" value="${fieldValue('price')}"></div>
    <div class="field"><label>Data</label><input type="date" id="txDate" value="${dateValue}"></div>
    <div class="field"><label>Taxas (R$)</label><input type="number" id="txFees" min="0" step="any" value="${feesValue}"></div>
  </div><div class="note" style="margin-top:14px">${esc(name || (editing ? tx.name : '') || 'Ativo selecionado')} · os dados são salvos neste navegador e no servidor (data/portfolio.json).</div>`,
  `<button class="btn" data-close>Cancelar</button><button class="btn primary" id="saveTx">${icon('check')} ${editing ? 'Salvar alterações' : 'Salvar operação'}</button>`);
  let txAC = null;
  if (!currentSymbol) {
    txAC = createAssetAutocomplete({ placeholder: 'Digite PETR4, ITSA, XPLG, bitcoin…', label: 'Ativo' });
    $('#txSymbolSlot').appendChild(txAC.el);
  }
  $('#saveTx').onclick = () => {
    const qty = +$('#txQty').value, pr = +$('#txPrice').value;
    const sym = txAC ? txAC.getValue() : $('#txSymbol').value;
    if (!sym) { toast('Selecione um ativo', 'err'); return; }
    if (!(qty > 0) || !(pr > 0)) { toast('Informe quantidade e preço válidos', 'err'); return; }
    const data = { symbol: sym, type: $('#txType').value, qty, price: pr, date: $('#txDate').value, fees: +$('#txFees').value || 0 };
    if (editing) {
      data.name = sym === tx.symbol ? (tx.name || meta(sym).name || sym) : (meta(sym).name || sym);
      Store.updateTransaction(tx.id, data);
      toast('Operação atualizada');
    } else {
      data.name = name || meta(sym).name || sym;
      Store.addTransaction(data);
      toast('Operação registrada na carteira');
    }
    closeModal();
    setTimeout(() => { if (location.hash.startsWith('#/carteira')) location.reload(); }, 100);
  };
  $$('#modal [data-close]').forEach(b => b.onclick = closeModal);
}

async function cryptoDetail(view, id) {
  const cmeta = cryptoSymbol(id) || { id, name: id, symbol: id.toUpperCase() };
  let coinData = null, chartData = null, newsData = null;
  view.innerHTML = pageHead('Análise de cripto', esc(cmeta.name), 'Preço em reais, histórico e notícias do mercado de criptomoedas.',
    `<button class="btn" id="backList">${icon('chev')} Voltar</button><button class="btn primary" id="detailAdd">${icon('plus')} Adicionar à carteira</button>`)
    + `<section class="card" style="margin-bottom:16px"><div class="card-body" style="padding:20px"><div class="detail-hero">
      <div class="detail-mark" style="background:linear-gradient(135deg,#ffc857,#ff7a45)">${initials(cmeta.symbol)}</div>
      <div class="detail-info"><div class="chips"><span class="badge gold">CRIPTO</span><span class="badge cyan">${esc(cmeta.symbol)}</span></div>
      <h1>${esc(cmeta.name)}</h1><p>CoinGecko · preço em BRL</p></div>
      <div class="detail-price"><div class="big" id="detailPrice">—</div><div id="detailDelta"></div><div id="detailSrc"></div></div></div>
      <div class="metric-grid" id="detailMetrics" style="margin-top:18px">${skeleton(1, 60).repeat(4)}</div></div></section>
      <section class="card" style="margin-bottom:16px"><div class="card-h"><div><h3 class="card-title">${icon('trend')} Histórico de preço</h3><div class="card-sub">Série em reais</div></div>
      <div class="chips" id="detailRanges"></div></div><div class="card-body" id="detailChart">${skeleton(1, 280)}</div></section>
      <section class="card"><div class="card-h"><div><h3 class="card-title">${icon('news')} Notícias</h3><div class="card-sub">Manchetes relacionadas</div></div></div><div class="card-body" id="pane-news"></div></section>`;

  $('#backList').onclick = () => location.hash = '#/ativos?tab=cripto';
  $('#detailAdd').onclick = () => openTradeModal('CRYPTO:' + id, cmeta.name);

  const [coinsRes, newsRes] = await Promise.allSettled([API.crypto(50), API.news(cmeta.name + ' cripto', 8)]);
  if (coinsRes.status === 'fulfilled') coinData = (coinsRes.value.coins || []).find(c => c.id === id);
  newsData = newsRes.status === 'fulfilled' ? newsRes.value : { items: [] };
  let days = 30;
  async function loadChart() {
    try { chartData = await API.cryptoChart(id, days); draw(); }
    catch (e) { $('#detailChart').innerHTML = empty('Sem histórico', e.message, 'trend'); }
  }
  function draw() {
    const series = chartData?.series || [];
    if (series.length < 2) return;
    Charts.line($('#detailChart'), [{ name: cmeta.name, color: '#ffc857', values: series.map(p => ({ t: p.t, c: p.c })) }],
      { height: 290, fmtTip: v => money(v), fmtY: v => compact(v) });
  }
  const rb = $('#detailRanges');
  rb.innerHTML = [['7', '7D'], ['30', '30D'], ['90', '90D'], ['365', '1A']].map(([v, l]) => `<button class="chip ${+v === days ? 'active' : ''}" data-d="${v}">${l}</button>`).join('');
  rb.onclick = e => {
    const b = e.target.closest('[data-d]');
    if (!b) return;
    days = +b.dataset.d;
    [...rb.children].forEach(c => c.classList.toggle('active', c === b));
    loadChart();
  };
  if (coinData) {
    $('#detailPrice').innerHTML = money(coinData.price);
    $('#detailDelta').innerHTML = deltaHTML(coinData.change24h);
    $('#detailSrc').innerHTML = sourceHTML(coinData);
    $('#detailMetrics').innerHTML = [
      metric('Variação 7d', coinData.change7d !== null ? pct(coinData.change7d) : '—'),
      metric('Variação 30d', coinData.change30d !== null ? pct(coinData.change30d) : '—'),
      metric('Capitalização', coinData.marketCap ? compact(coinData.marketCap) : '—'),
      metric('Volume 24h', coinData.volume ? compact(coinData.volume) : '—'),
      metric('Máx / mín 24h', coinData.high24h ? `${money(coinData.low24h)} – ${money(coinData.high24h)}` : '—'),
      metric('Posição no ranking', coinData.rank ? '#' + coinData.rank : '—'),
    ].join('');
  }
  $('#pane-news').innerHTML = (newsData.items || []).length ? newsData.items.map(n => `<div class="news-item"><div class="news-accent"></div><div class="news-body">
    <div class="news-title"><a href="${esc(n.link)}" target="_blank" rel="noopener">${esc(n.title)}</a></div>
    <div class="news-meta"><span class="badge cyan">${esc(n.source)}</span><span class="dot"></span><span>${timeAgo(n.published)}</span></div></div></div>`).join('')
    : empty('Sem notícias', 'Nenhuma manchete encontrada.', 'news');
  loadChart();
}

async function render(view, args, query) {
  if (args.length && args[0]) {
    const first = decodeURIComponent(args[0]);
    if (first.toLowerCase() === 'cripto' && args[1]) {
      await cryptoDetail(view, decodeURIComponent(args[1]));
      return;
    }
    const symbol = first.startsWith('CRYPTO:') ? first : first.toUpperCase();
    if (symbol.startsWith('CRYPTO:')) await cryptoDetail(view, symbol.slice(7));
    else await detail(view, symbol);
  } else {
    await list(view, query.tab || 'stock');
  }
}

export const ativos = { render, title: 'Ativos', route: 'ativos' };
