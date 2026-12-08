import { API } from '../api.js';
import { Charts } from '../charts.js';
import { ALL } from '../universe.js';
import { $, $$, esc, icon, money, number, price, pct, compact, skeleton, sourceHTML, pageHead, toast } from '../ui.js';

function result(label, value, sub = '') {
  return `<div class="result-grid"><div><small>${esc(label)}</small><b>${value}</b></div>${sub ? `<div><small>Detalhe</small><b style="font-size:12px">${sub}</b></div>` : ''}</div>`;
}

async function render(view) {
  view.innerHTML = pageHead('Ferramentas', 'Ferramentas de <em>análise</em>', 'Calculadoras e estudos que usam dados públicos reais quando aplicável. Projeções são simulações, não previsões.')
    + `<section class="card"><div class="tabs" id="toolTabs">
      <button class="tab active" data-tool="compound">${icon('trend')} Juros compostos</button>
      <button class="tab" data-tool="dividends">${icon('coin')} Simulador de dividendos</button>
      <button class="tab" data-tool="macro">${icon('globe')} Câmbio & juros</button>
      <button class="tab" data-tool="valuation">${icon('calc')} Valuation</button>
      <button class="tab" data-tool="glossary">${icon('file')} Glossário</button>
    </div>
    <div class="tab-pane active" id="tool-compound"></div>
    <div class="tab-pane" id="tool-dividends"></div>
    <div class="tab-pane" id="tool-macro"></div>
    <div class="tab-pane" id="tool-valuation"></div>
    <div class="tab-pane" id="tool-glossary"></div></section>`;

  // --- Juros compostos
  const compound = $('#tool-compound');
  compound.innerHTML = `<div class="card-body"><div class="form-row">
    <div class="field"><label>Investimento inicial (R$)</label><input type="number" id="cInit" value="10000" min="0" step="any"></div>
    <div class="field"><label>Aporte mensal (R$)</label><input type="number" id="cMonth" value="500" min="0" step="any"></div>
    <div class="field"><label>Taxa anual (%)</label><input type="number" id="cRate" value="12" step="any"></div>
    <div class="field"><label>Período (anos)</label><input type="number" id="cYears" value="10" min="1" max="60" step="1"></div>
    </div><div class="result-box" id="cResult"></div><div id="cChart" style="margin-top:16px"></div>
    <div class="scope-note">${icon('info')}<span>Simulação com capitalização mensal e aportes no início de cada mês. Não considera impostos, inflação ou custos.</span></div></div>`;
  function calcCompound() {
    const p0 = +$('#cInit').value || 0, pm = +$('#cMonth').value || 0;
    const rate = (+$('#cRate').value || 0) / 100, years = Math.max(1, +$('#cYears').value || 1);
    const m = rate / 12, months = years * 12;
    let v = p0, invested = p0;
    const series = [{ t: 'hoje', c: v }];
    for (let i = 1; i <= months; i++) {
      v = v * (1 + m) + pm;
      invested += pm;
      if (i % Math.max(1, Math.round(months / 24)) === 0 || i === months) series.push({ t: `m${i}`, c: v });
    }
    $('#cResult').innerHTML = `<div class="rb-label">Patrimônio projetado</div>`
      + `<div class="rb-val">${money(v)}</div>${result('Total investido', money(invested), 'Rendimento: ' + money(v - invested))}`;
    Charts.line($('#cChart'), [{ name: 'Patrimônio projetado', color: '#2ee6a8', values: series }], { height: 220, fmtTip: x => money(x), fmtY: x => compact(x) });
  }
  ['cInit', 'cMonth', 'cRate', 'cYears'].forEach(id => $('#' + id).oninput = calcCompound);
  calcCompound();

  // --- Simulador de dividendos
  const divPane = $('#tool-dividends');
  divPane.innerHTML = `<div class="card-body"><div class="form-row">
    <div class="field"><label>Ativo</label><select id="dAsset">${ALL.filter(a => a.type === 'fii' || a.type === 'stock').slice(0, 90).map(a => `<option value="${esc(a.symbol)}">${esc(a.symbol.replace('.SA', ''))} · ${esc(a.name)}</option>`).join('')}</select></div>
    <div class="field"><label>Quantidade</label><input type="number" id="dQty" value="100" min="1" step="any"></div>
    <div class="field"><label>Preço de compra (R$)</label><input type="number" id="dPrice" value="0" min="0" step="any" placeholder="0 = cotação atual"></div>
    </div><div class="result-box" id="dResult" style="margin-top:16px">${skeleton(2, 50)}</div>
    <div class="scope-note">${icon('info')}<span>O dividend yield é obtido do Fundamentus (12 meses) e o preço atual do Yahoo Finance. O valor projetado é uma estimativa com base no yield histórico — dividendos futuros podem mudar.</span></div></div>`;
  let rankCache = null;
  async function calcDividends() {
    const sym = $('#dAsset').value.replace('.SA', '');
    const qty = +$('#dQty').value || 0;
    const box = $('#dResult');
    box.innerHTML = skeleton(2, 50);
    try {
      if (!rankCache) rankCache = await API.rankings($('#dAsset').value.endsWith('11.SA') ? 'fii' : 'stock');
      let row = (rankCache.rows || []).find(r => r.symbol === sym);
      if (!row) {
        const other = await API.rankings($('#dAsset').value.endsWith('11.SA') ? 'stock' : 'fii');
        row = (other.rows || []).find(r => r.symbol === sym);
      }
      const quote = await API.quote($('#dAsset').value);
      const px = +$('#dPrice').value || quote.price || row?.price || 0;
      const dy = row?.dy || 0;
      if (!dy || !px) { box.innerHTML = '<div class="muted">Sem dividend yield disponível para este ativo.</div>'; return; }
      const perShare = px * dy / 100;
      const annual = perShare * qty;
      box.innerHTML = `<div class="rb-label">Projeção anual de proventos</div><div class="rb-val">${money(annual)}</div>
        ${result('Por ação/cota', money(perShare), 'Yield: ' + number(dy, 2) + '%')}
        ${result('Por mês (média)', money(annual / 12), `${qty} unidades × ${money(px)}`)}
        <div class="scope-note">${icon('info')}<span>Fonte do yield: ${esc(rankCache._source || 'Fundamentus')} · cotação: ${esc(quote._source || 'Yahoo Finance')}. ${sourceHTML(quote)}</span></div>`;
    } catch (e) { box.innerHTML = `<div class="muted">Não foi possível calcular: ${esc(e.message)}</div>`; }
  }
  $('#dAsset').onchange = calcDividends;
  ['dQty', 'dPrice'].forEach(id => $('#' + id).oninput = calcDividends);
  calcDividends();

  // --- Câmbio & juros
  const macroPane = $('#tool-macro');
  macroPane.innerHTML = `<div class="card-body">${skeleton(3, 90)}</div>`;
  try {
    const [fx, macro] = await Promise.all([API.fx(), API.macro()]);
    const ind = id => (macro.indicators || []).find(i => i.id === id);
    const usd = ind('usd'), selic = ind('selic'), ipca = ind('ipca');
    macroPane.innerHTML = `<div class="card-body"><div class="metric-grid">
      <div class="metric"><label>Dólar comercial</label><strong>${money(fx.usdbrl)}</strong><small>Banco Central</small></div>
      <div class="metric"><label>Selic meta</label><strong>${number(selic?.value, 2)}%</strong><small>Banco Central</small></div>
      <div class="metric"><label>IPCA mensal</label><strong>${number(ipca?.value, 2)}%</strong><small>Banco Central</small></div>
      </div><div class="form-row" style="margin-top:18px">
        <div class="field"><label>Valor em R$</label><input type="number" id="fxBRL" value="1000" min="0" step="any"></div>
        <div class="field"><label>Resultado em US$</label><input type="text" id="fxUSD" readonly></div>
      </div><div class="result-box" id="fxResult"></div>
      <div class="scope-note">${icon('info')}<span>Câmbio: ${esc(fx._source)} · juros e inflação: ${esc(macro._source || 'Banco Central')}. ${sourceHTML(fx)}</span></div></div>`;
    function conv() {
      const brl = +$('#fxBRL').value || 0;
      $('#fxUSD').value = number(brl / fx.usdbrl, 2);
      $('#fxResult').innerHTML = `<div class="rb-label">Equivalência</div><div class="rb-val">US$ ${number(brl / fx.usdbrl, 2)}</div>
        ${result('Cotação usada', money(fx.usdbrl), '1 USD = ' + number(fx.usdbrl, 4) + ' BRL')}`;
    }
    $('#fxBRL').oninput = conv; conv();
  } catch (e) { macroPane.innerHTML = `<div class="card-body">${sourceHTML({ _source: 'indisponível' })}<div class="muted">${esc(e.message)}</div></div>`; }

  // --- Valuation
  const valPane = $('#tool-valuation');
  valPane.innerHTML = `<div class="card-body"><div class="form-row">
    <div class="field"><label>Ação</label><select id="vAsset">${ALL.filter(a => a.type === 'stock').map(a => `<option value="${esc(a.symbol.replace('.SA', ''))}">${esc(a.symbol.replace('.SA', ''))} · ${esc(a.name)}</option>`).join('')}</select></div>
    <div class="field"><label>Taxa de desconto (%)</label><input type="number" id="vRate" value="15" step="any"></div>
    <div class="field"><label>Crescimento perpétuo (%)</label><input type="number" id="vGrowth" value="5" step="any"></div>
    </div><div class="result-box" id="vResult" style="margin-top:16px">${skeleton(2, 50)}</div>
    <div class="scope-note">${icon('info')}<span>Modelos de Graham e Gordon (DDM) são exercícios simplistas. LPA e VPA vêm do Fundamentus; o dividendo por ação é estimado pelo Dividend Yield × preço. Não substituem análise fundamentalista completa.</span></div></div>`;
  async function calcVal() {
    const ticker = $('#vAsset').value;
    const r = +$('#vRate').value / 100, g = +$('#vGrowth').value / 100;
    const box = $('#vResult');
    box.innerHTML = skeleton(2, 50);
    try {
      const [f, q] = await Promise.all([API.fundamentals(ticker), API.quote(ticker + '.SA')]);
      const d = f.data || {};
      const lpa = Number(String(d['LPA'] || '0').replace('.', '').replace(',', '.')) || 0;
      const vpa = Number(String(d['VPA'] || '0').replace('.', '').replace(',', '.')) || 0;
      const dy = Number(String(d['Div. Yield'] || '0').replace('%', '').replace('.', '').replace(',', '.')) || 0;
      const div = (dy / 100) * (q.price || 0);
      const graham = Math.sqrt(Math.max(0, 22.5 * lpa * vpa));
      const ddm = r > g ? div * (1 + g) / (r - g) : 0;
      box.innerHTML = `<div class="rb-label">Preços teóricos (exercício)</div>
        ${result('Graham (√22,5 × LPA × VPA)', money(graham), `LPA ${number(lpa, 2)} · VPA ${number(vpa, 2)}`)}
        ${result('Gordon Growth (DDM)', ddm ? money(ddm) : '—', `Dividendo estimado ${money(div)} · cotação ${money(q.price)}`)}
        <div class="scope-note">${icon('info')}<span>Dados: ${esc(f._source || 'Fundamentus')} e ${esc(q._source || 'Yahoo Finance')}. Modelos sensíveis a premissas e não contemplam endividamento, crescimento futuro ou risco.</span></div>`;
    } catch (e) { box.innerHTML = `<div class="muted">${esc(e.message)}</div>`; }
  }
  $('#vAsset').onchange = calcVal;
  ['vRate', 'vGrowth'].forEach(id => $('#' + id).oninput = calcVal);
  calcVal();

  // --- Glossário
  $('#tool-glossary').innerHTML = `<div class="card-body"><div class="grid g-2" style="margin:0">
    ${[
      ['Dividend Yield', 'Proventos distribuídos nos últimos 12 meses divididos pelo preço atual. Indica o retorno em caixa, mas não garante pagamentos futuros.'],
      ['P/L (Preço/Lucro)', 'Preço da ação dividido pelo lucro por ação. Quanto menor, menor o prazo teórico de retorno do capital via lucros.'],
      ['P/VP (Preço/Valor Patrimonial)', ' Compara o preço de mercado ao valor contábil por ação/cota. Abaixo de 1 pode indicar desconto — ou expectativa de deterioração do patrimônio.'],
      ['ROE', 'Return on Equity: lucro líquido dividido pelo patrimônio líquido. Mede a eficiência da empresa com o capital dos acionistas.'],
      ['ROIC', 'Return on Invested Capital: retorno sobre o capital investido, incluindo dívida. Indica eficiência operacional.'],
      ['FFO Yield', 'Funds From Operations dividido pelo valor de mercado. É o indicador de resultado operacional mais usado para FIIs.'],
      ['Cap Rate', 'Taxa de capitalização implícita dos imóveis do FII: aluguel anual dividido pelo valor dos imóveis.'],
      ['Vacância', 'Percentual de área ou unidades desocupadas dos imóveis do fundo. Quanto menor, maior a estabilidade de receita.'],
      ['Volatilidade', 'Desvio-padrão dos retornos anualizado. Mede a intensidade das oscilações de preço.'],
      ['Drawdown', 'Maior queda percentual entre um máximo histórico e um mínimo subsequente na série analisada.'],
      ['Correlação', 'Mede o grau em que dois ativos se movem juntos. Valores próximos de zero ajudam na diversificação.'],
      ['Selic', 'Taxa básica de juros da economia brasileira, definida pelo Copom. Referência para renda fixa e custo de capital.'],
    ].map(([t, d]) => `<div style="padding:12px 0;border-bottom:1px solid var(--line)"><b style="font-size:12.5px">${esc(t)}</b><div class="muted" style="font-size:11.5px;margin-top:4px">${esc(d)}</div></div>`).join('')}</div></div>`;

  $('#toolTabs').onclick = e => {
    const b = e.target.closest('[data-tool]');
    if (!b) return;
    $$('#toolTabs .tab').forEach(t => t.classList.toggle('active', t === b));
    $$('.tab-pane').forEach(p => p.classList.toggle('active', p.id === 'tool-' + b.dataset.tool));
  };
}

export const ferramentas = { render, title: 'Ferramentas', route: 'ferramentas' };
