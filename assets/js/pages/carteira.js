import { API } from '../api.js';
import { Store } from '../state.js';
import { Charts } from '../charts.js';
import { meta } from '../universe.js';
import { openTradeModal } from './ativos.js';
import { $, $$, esc, icon, money, number, price, pct, deltaHTML, compact, skeleton, sourceHTML, empty, dateBR, pageHead, toast, openModal, closeModal, colorForKey, initials } from '../ui.js';

function card(label, value, foot, color = '#7b6cff') {
  return `<article class="card kpi"><div class="kpi-top"><span class="kpi-label">${esc(label)}</span><span class="kpi-icon" style="color:${color};background:${color}1f">${icon('wallet')}</span></div>
    <div class="kpi-val">${value}</div><div class="kpi-foot"><div class="muted" style="font-size:11px">${foot || ''}</div></div></article>`;
}

async function render(view) {
  const profile = Store.activeProfile();
  const walletLabel = profile ? `${profile.personName} · ${profile.walletName}` : 'Carteira padrão';
  const holdings = Store.holdings();
  const txs = Store.transactions();
  view.innerHTML = pageHead('Carteira', 'Sua <em>carteira</em>', `Acompanhe posições e evolução patrimonial da carteira <b>${esc(walletLabel)}</b>. Suas operações ficam salvas neste navegador e no servidor (data/portfolio.json), isoladas por perfil.`,
    `<button class="btn primary" id="portAdd">${icon('plus')} Nova operação</button>`)
    + `<div class="grid g-4" id="portKpis">${skeleton(1, 138).repeat(4)}</div>
    <div class="grid g-32">
      <section class="card"><div class="card-h"><div><h3 class="card-title">${icon('trend')} Evolução patrimonial</h3><div class="card-sub">Valor das posições ao longo dos últimos 12 meses</div></div></div>
        <div class="card-body" id="portEvolution">${skeleton(1, 270)}</div></section>
      <section class="card"><div class="card-h"><div><h3 class="card-title">${icon('layers')} Alocação</h3><div class="card-sub">Distribuição por ativo</div></div></div>
        <div class="card-body" id="portAlloc">${skeleton(1, 270)}</div></section>
    </div>
    <section class="card" style="margin-bottom:16px"><div class="card-h"><div><h3 class="card-title">${icon('grid')} Posições consolidadas</h3><div class="card-sub">Quantidade e preço médio calculados a partir das operações</div></div></div>
      <div class="card-body tight"><div class="table-wrap" id="portHoldings">${skeleton(5, 42)}</div></div></section>
    <section class="card"><div class="card-h"><div><h3 class="card-title">${icon('clock')} Histórico de operações</h3><div class="card-sub">${txs.length} registros</div></div></div>
      <div class="card-body tight"><div class="table-wrap" style="max-height:330px;overflow:auto" id="portTx">${skeleton(4, 40)}</div></div></section>
    <div class="scope-note">${icon('info')}<span>Preços atuais: Yahoo Finance / CoinGecko. A evolução usa o preço histórico de fechamento multiplicado pela quantidade detida em cada data; não inclui custos, impostos ou reinvestimento.</span></div>`;

  if (!holdings.length) {
    $('#portKpis').innerHTML = card('Patrimônio', money(0), 'Nenhuma posição aberta') + card('Custo total', money(0), '—') + card('Resultado', money(0), '—') + card('Resultado realizado', money(0), '—', '#ffc857');
    $('#portEvolution').innerHTML = empty('Sem histórico', 'Registre operações para visualizar a evolução da carteira.', 'trend')
      + `<button class="btn primary block demo-btn">${icon('spark')} Carregar carteira de demonstração</button>`;
    $('#portAlloc').innerHTML = empty('Sem alocação', 'Adicione ativos para ver a distribuição.', 'layers');
    $('#portHoldings').innerHTML = empty('Carteira vazia', 'Use “Nova operação” para começar.', 'wallet');
    $('#portTx').innerHTML = empty('Sem operações', 'Suas compras e vendas aparecerão aqui.', 'clock');
  } else {
    const symbols = holdings.map(h => h.symbol);
    const [qRes, chartRes] = await Promise.all([
      API.quotes(symbols).catch(() => ({ quotes: [] })),
      Promise.all(symbols.map(s => {
        const req = s.startsWith('CRYPTO:')
          ? API.cryptoChart(s.slice(7), 365).then(c => ({ series: c.series.map(p => ({ t: p.t, c: p.c })) }))
          : API.chart(s, '1Y');
        return req.catch(() => ({ series: [] }));
      })),
    ]);
    const qmap = Object.fromEntries((qRes.quotes || []).filter(q => q.price).map(q => [q.symbol, q]));
    let total = 0, cost = 0;
    const realized = holdings.reduce((sum, h) => sum + (h.realized || 0), 0);
    const segs = holdings.filter(h => h.qty > 0).map(h => {
      const q = qmap[h.symbol];
      const v = q ? h.qty * q.price : h.qty * h.avgCost;
      total += v; cost += h.qty * h.avgCost;
      return { name: h.symbol.replace('CRYPTO:', '').replace('.SA', ''), value: v, color: colorForKey(h.symbol), qty: h.qty, price: q?.price || h.avgCost, avg: h.avgCost, h };
    });
    const pl = total - cost;

    $('#portKpis').innerHTML = card('Patrimônio', money(total), `${segs.length} ativos em carteira`, '#7b6cff')
      + card('Custo total', money(cost), 'Base de aquisição', '#4cc9f0')
      + card('Resultado', money(pl), deltaHTML(cost ? (pl / cost) * 100 : 0), pl >= 0 ? '#2ee6a8' : '#ff5f7e')
      + card('Resultado realizado', money(realized), 'Vendas − custo médio', '#ffc857');

    // Evolução
    const seriesBySymbol = chartRes.map((c, i) => ({ symbol: symbols[i], points: c.series || [] }));
    const base = seriesBySymbol.find(s => s.points.length)?.points || [];
    const dates = base.map(p => p.t);
    const evo = dates.map((date, i) => ({
      t: date,
      c: seriesBySymbol.reduce((sum, s) => {
        const point = s.points[i] || s.points.find(p => p.t === date);
        if (!point) return sum;
        return sum + Store.qtyAt(s.symbol, date) * point.c;
      }, 0),
    })).filter(p => p.c > 0);
    if (evo.length > 1) {
      Charts.line($('#portEvolution'), [{ name: 'Carteira', color: '#2ee6a8', values: evo }], { height: 270, fmtTip: v => money(v), fmtY: v => compact(v) });
    } else $('#portEvolution').innerHTML = empty('Sem histórico suficiente', 'Não foi possível montar a série de evolução.', 'trend');

    $('#portAlloc').innerHTML = `<div class="donut-wrap">${Charts.donut(segs.map(s => ({ name: s.name, value: s.value, color: s.color })), { center: money(total), centerSub: 'patrimônio' })}
      <div class="legend">${segs.slice().sort((a, b) => b.value - a.value).map(s => `<div class="legend-row"><i class="legend-dot" style="background:${s.color}"></i>
        <span class="lg-name">${esc(s.name)}</span><span class="lg-val">${total ? number((s.value / total) * 100, 1) + '%' : '—'}</span></div>`).join('')}</div></div>`;

    $('#portHoldings').innerHTML = `<table class="tbl"><thead><tr><th>Ativo</th><th class="num">Qtd.</th><th class="num">Preço médio</th><th class="num">Preço atual</th><th class="num">Valor</th><th class="num">Resultado</th><th class="num">Aloc.</th></tr></thead><tbody>
      ${segs.sort((a, b) => b.value - a.value).map(s => {
        const plS = (s.price - s.avg) * s.qty;
        return `<tr class="row-link" data-symbol="${esc(s.h.symbol)}"><td><div class="ticker-cell"><span class="logo-sq" style="background:linear-gradient(135deg,${s.color},${s.color}99)">${initials(s.name)}</span>
          <div><b>${esc(s.name)}</b><small>${esc(meta(s.h.symbol).name)}</small></div></div></td>
          <td class="num">${number(s.qty, 4)}</td><td class="num">${money(s.avg)}</td><td class="num">${money(s.price)}</td>
          <td class="num"><b>${money(s.value)}</b></td><td class="num ${plS >= 0 ? 'up' : 'down'}">${money(plS)}<div style="font-size:10px">${pct(s.avg ? (s.price / s.avg - 1) * 100 : 0)}</div></td>
          <td class="num muted">${number((s.value / total) * 100, 1)}%</td></tr>`;
      }).join('')}</tbody></table>`;
    $('#portHoldings').onclick = e => {
      const r = e.target.closest('[data-symbol]');
      if (r) location.hash = '#/ativos/' + encodeURIComponent(r.dataset.symbol);
    };

    $('#portTx').innerHTML = `<table class="tbl"><thead><tr><th>Data</th><th>Ativo</th><th>Tipo</th><th class="num">Qtd.</th><th class="num">Preço</th><th class="num">Ações</th></tr></thead><tbody>
      ${txs.slice().reverse().map(t => `<tr><td class="muted">${dateBR(t.date)}</td><td><b>${esc(t.symbol.replace('.SA', ''))}</b></td>
        <td><span class="badge ${t.type === 'buy' ? 'green' : 'red'}">${t.type === 'buy' ? 'Compra' : 'Venda'}</span></td>
        <td class="num">${number(t.qty, 4)}</td><td class="num">${money(t.price)}</td>
        <td class="num"><button class="btn ghost sm" data-edit="${esc(t.id)}" title="Editar operação">${icon('edit')}</button>
        <button class="btn ghost sm" data-del="${esc(t.id)}" title="Excluir">${icon('trash')}</button></td></tr>`).join('')}</tbody></table>`;
    $('#portTx').onclick = e => {
      const editBtn = e.target.closest('[data-edit]');
      if (editBtn) {
        const t = txs.find(x => x.id === editBtn.dataset.edit);
        if (t) openTradeModal(t.symbol, t.name, t);
        return;
      }
      const del = e.target.closest('[data-del]');
      if (!del) return;
      Store.removeTransaction(del.dataset.del);
      toast('Operação removida');
      render(view);
    };
  }

  $('#portAdd').onclick = () => openTradeModal('', '');
  document.querySelectorAll('.demo-btn').forEach(b => b.onclick = () => {
    openModal('Carteira de demonstração', `<div class="note warn">Esta ação preencherá seu navegador com <b>operações fictícias</b> apenas para demonstrar os recursos da plataforma. Você poderá excluí-las depois. Deseja continuar?</div>`,
      `<button class="btn" data-close>Cancelar</button><button class="btn primary" id="loadDemo">Carregar demonstração</button>`);
    $$('#modal [data-close]').forEach(x => x.onclick = closeModal);
    $('#loadDemo').onclick = () => {
      const demo = [
        { symbol: 'PETR4.SA', name: 'Petrobras PN', type: 'buy', qty: 300, price: 36.2, date: '2025-06-10', fees: 2.5 },
        { symbol: 'VALE3.SA', name: 'Vale ON', type: 'buy', qty: 150, price: 58.4, date: '2025-08-15', fees: 2.5 },
        { symbol: 'ITUB4.SA', name: 'Itaú Unibanco PN', type: 'buy', qty: 250, price: 33.8, date: '2025-10-02', fees: 2.5 },
        { symbol: 'HGLG11.SA', name: 'CSHG Logística', type: 'buy', qty: 100, price: 152.3, date: '2026-01-20', fees: 2.5 },
        { symbol: 'BOVA11.SA', name: 'iShares Ibovespa', type: 'buy', qty: 80, price: 135.6, date: '2026-03-05', fees: 2.5 },
      ];
      demo.forEach(t => Store.addTransaction(t));
      closeModal();
      toast('Carteira de demonstração carregada');
      render(view);
    };
  });
}

export const carteira = { render, title: 'Minha carteira', route: 'carteira' };
