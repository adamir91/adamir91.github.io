import { API } from '../api.js';
import { $, esc, icon, money, number, skeleton, sourceHTML, empty, dateBR, pageHead, createAssetAutocomplete, infoTip } from '../ui.js';

const TIPS = {
  'P/L': 'P/L (Preço sobre Lucro): quanto o mercado paga por cada unidade de lucro da empresa.\nReferência: abaixo de 15x costuma ser atrativo; acima de 30x exige crescimento forte.',
  'P/VP': 'P/VP (Preço sobre Valor Patrimonial): compara o preço de mercado ao valor contábil por ação ou cota.\nReferência: abaixo de 1,00x indica negociação com desconto patrimonial.',
  'Dívida Líquida/EBITDA': 'Dívida líquida dividida pelo EBITDA: anos de EBITDA necessários para quitar a dívida.\nReferência: até 3x é saudável; acima de 3x indica alavancagem elevada.',
  'Dividend Yield': 'Dividend Yield: proventos distribuídos nos últimos 12 meses divididos pelo preço atual.\nReferência: acima de 6% a.a. é considerado bom pagador.',
  'ROE': 'ROE (Retorno sobre Patrimônio Líquido): eficiência da empresa com o capital dos acionistas.\nReferência: acima de 15% costuma ser considerado bom.',
  'ROIC': 'ROIC (Retorno sobre Capital Investido): eficiência operacional incluindo dívida.\nReferência: acima de 12% indica criação de valor.',
  'Margem Líquida': 'Margem Líquida: parcela da receita que sobra como lucro após todas as despesas.\nReferência: acima de 15% costuma ser considerada saudável.',
  'Crescimento da Receita': 'Crescimento da receita em 5 anos: taxa média anual de expansão das vendas.\nReferência: acima de 5% a.a. indica empresa em expansão.',
  'FFO Yield': 'FFO Yield: resultados operacionais do FII (FFO) divididos pelo valor de mercado.\nReferência: acima de 6% a.a. costuma ser atrativo.',
  'Vacância': 'Vacância Média: percentual de área ou unidades desocupadas dos imóveis do FII.\nReferência: abaixo de 5% indica alta ocupação; acima de 15% acende alerta.',
  'Cap Rate': 'Cap Rate: aluguel anual dividido pelo valor dos imóveis.\nReferência: acima de 8% indica maior retorno imobiliário implícito.',
  'Proventos': 'Proventos: pagamentos de dividendos ou rendimentos realizados pelo ativo.\nReferência: consistência de pagamentos importa tanto quanto o valor isolado.',
  'Desempenho 12m': 'Variação da cotação em 12 meses, sem considerar reinvestimento de proventos.\nReferência: contexto de tendência, não previsão de retorno futuro.',
  'Receita e Lucro': 'Receita líquida e lucro líquido dos últimos 12 meses, conforme demonstrações divulgadas.\nReferência: avalie sempre em conjunto com margens e endividamento.',
  'Estrutura': 'Indicadores de valuation e estrutura de capital do ativo.\nReferência: compare com pares do mesmo setor.',
};
const TIP_KEYS = {
  'Dív. Líq./EBITDA': 'Dívida Líquida/EBITDA',
  'Cresc. Receita': 'Crescimento da Receita',
};
const tipFor = key => TIPS[TIP_KEYS[key] || key] || 'Indicador fundamentalista calculado a partir de dados públicos.\nReferência: compare sempre com empresas do mesmo setor.';
let activeAC = null;

const numBR = v => {
  if (v === undefined || v === null) return 0;
  if (typeof v === 'number') return v;
  const n = parseFloat(String(v).replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.'));
  return isFinite(n) ? n : 0;
};

const VERDICT_CSS = `<style>
.vd-badge{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:800;letter-spacing:.03em;white-space:nowrap;line-height:1.5}
.vd-badge.pos{background:#166534;color:#fff;border:1px solid #14532d}
.vd-badge.neg{background:#991b1b;color:#fff;border:1px solid #7f1d1d}
.vd-badge.neu{background:#4b5563;color:#fff;border:1px solid #374151}
.v-pos{color:#15803d}.v-neg{color:#dc2626}.v-neu{color:#6b7280}
.summary-bullets .sb-top{gap:8px}
.metric .vd-badge{margin-left:6px;vertical-align:middle}
</style>`;
const BADGE = {
  POSITIVO: { cls: 'pos', label: '✓ POSITIVO' },
  NEGATIVO: { cls: 'neg', label: '✕ NEGATIVO' },
  NEUTRO: { cls: 'neu', label: '• NEUTRO' },
};
const normalizeStatus = s => s === 'PONTO POSITIVO' || s === 'POSITIVO' ? 'POSITIVO'
  : s === 'ATENÇÃO' || s === 'NEGATIVO' ? 'NEGATIVO' : 'NEUTRO';
const statusBadge = s => {
  const b = BADGE[normalizeStatus(s)];
  return `<span class="vd-badge ${b.cls}">${b.label}</span>`;
};

function metricTile(label, value, status = 'NEUTRO', sub = '') {
  return `<div class="metric"><label>${esc(label)}${infoTip(tipFor(label))}${statusBadge(status)}</label><strong>${value}</strong>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;
}

async function render(view, args) {
  const preset = args[0] ? decodeURIComponent(args[0]).replace('.SA', '').toUpperCase() : 'PETR4';
  activeAC?.destroy();
  activeAC = null;
  view.innerHTML = VERDICT_CSS + pageHead('Relatórios & IA', 'Resumos <em>inteligentes</em>', 'Síntese automática e quantitativa de indicadores fundamentais, resultados e proventos. Nenhum número é inventado: tudo vem de fontes públicas.',
    `<a class="btn" href="#/ativos">${icon('trend')} Explorar ativos</a>`)
    + `<section class="card" id="repAssetCard" style="margin-bottom:16px;overflow:visible;position:relative;z-index:50"><div class="card-body" style="overflow:visible"><div class="form-row">
      <div class="field" id="repAsset" style="grid-column:span 2;position:relative;z-index:50"><label>Escolha o ativo</label><div id="repAssetSlot"></div></div>
      <button class="btn primary" id="repGenerate" style="align-self:end">${icon('spark')} Gerar resumo</button>
      </div></div></section>
    <div id="repResult">${skeleton(6, 70)}</div>`;

  const assetAC = createAssetAutocomplete({ value: preset, placeholder: 'Digite PETR4, ITSA, WEG, XPLG…', label: 'Escolha o ativo', onChange: () => generate() });
  activeAC = assetAC;
  $('#repAssetSlot').appendChild(assetAC.el);

  async function generate() {
    const symbol = assetAC.getValue().replace('.SA', '');
    if (!symbol) { $('#repResult').innerHTML = empty('Selecione um ativo', 'Digite um ticker para gerar o resumo.', 'search'); return; }
    const box = $('#repResult');
    box.innerHTML = `<section class="card"><div class="card-body">${skeleton(6, 70)}</div></section>`;
    try {
      const [s, fund] = await Promise.all([API.summary(symbol), API.fundamentals(symbol).catch(() => ({ data: {} }))]);
      const F = fund.data || {};
      const reportDate = F['Relatório'] || F['Data út cot'] || F['Data última cot'];
      const statusMap = Object.fromEntries((s.bullets || [])
        .filter(b => b && typeof b === 'object' && b.metric)
        .map(b => [b.metric, normalizeStatus(b.status)]));
      const bullets = (s.bullets || []).map(b => {
        const item = typeof b === 'string' ? { text: b, status: 'NEUTRO', metric: 'Indicador' } : b;
        return `<li><div class="sb-top"><b>${esc(item.metric || 'Indicador')}</b>
          ${statusBadge(item.status)}${infoTip(tipFor(item.metric))}</div>
          <div>${item.text || item.html || ''}</div></li>`;
      }).join('');

      const fiiData = !!(F['FFO Yield'] || F['Vacância Média'] || F['Cap Rate'] || F['Qtd imóveis'] || F['VP/Cota']);
      const isFii = (s.type === 'FII' || /11$/.test(symbol)) && fiiData;
      const ev = numBR(F['Valor da firma']), evEbitda = numBR(F['EV / EBITDA']);
      const ebitda = evEbitda ? ev / evEbitda : 0;
      const debtEbitda = ebitda ? numBR(F['Dív. Líquida']) / ebitda : null;
      const extraTiles = isFii
        ? [
            metricTile('Vacância', esc(F['Vacância Média'] || '—'), statusMap['Vacância']),
            metricTile('Cap Rate', esc(F['Cap Rate'] || '—'), statusMap['Cap Rate']),
          ]
        : [
            metricTile('Dív. Líq./EBITDA', debtEbitda !== null ? esc(debtEbitda.toFixed(2).replace('.', ',') + 'x') : '—', statusMap['Dívida Líquida/EBITDA']),
            metricTile('Cresc. Receita', esc(F['Cres. Rec (5a)'] || '—'), statusMap['Crescimento da Receita']),
          ];

      box.innerHTML = `<div class="grid g-32">
        <section class="card"><div class="card-h"><div><h3 class="card-title">${icon('spark')} Resumo de ${esc(symbol)}</h3>
          <div class="card-sub">${esc(s.company)} · ${esc(s.type)} · gerado em ${dateBR(s.generatedAt)}</div></div>
          <span class="badge violet">Automático</span></div>
          <div class="card-body"><ul class="summary-bullets">${bullets}</ul>
          <div class="note warn" style="margin-top:18px">${esc(s.disclaimer)}</div></div></section>
        <div class="grid" style="gap:16px;margin:0">
          <section class="card"><div class="card-h"><div><h3 class="card-title">${icon('grid')} Indicadores-chave</h3><div class="card-sub">Valores reais com referências de leitura</div></div></div>
            <div class="card-body"><div class="metric-grid">${
              [
                metricTile('P/L', esc(F['P/L'] || '—'), statusMap['P/L']),
                metricTile('P/VP', esc(F['P/VP'] || '—'), statusMap['P/VP']),
                metricTile('Dividend Yield', esc(F['Div. Yield'] || F['FFO Yield'] || '—'), statusMap['Div. Yield'] || statusMap['FFO Yield']),
                metricTile('ROE', esc(F['ROE'] || '—'), statusMap['ROE']),
                metricTile('ROIC', esc(F['ROIC'] || '—'), statusMap['ROIC']),
                metricTile('Margem Líquida', esc(F['Marg. Líquida'] || '—'), statusMap['Margem Líquida']),
                ...extraTiles,
              ].join('')
            }</div></div></section>
          <section class="card"><div class="card-h"><div><h3 class="card-title">${icon('file')} Documentos oficiais</h3><div class="card-sub">Relatório de gestão, demonstrações e formulários</div></div></div>
            <div class="card-body"><div class="link-list">${s.links.map(l => `<a class="link-row" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}${icon('external')}</a>`).join('')}</div>
            ${reportDate ? `<div class="note" style="margin-top:12px">Último relatório/informe processado pelo provedor: <b>${esc(reportDate)}</b>.</div>` : ''}
            <div class="scope-note">${icon('info')}<span>Fontes: ${esc(s.sources.join(' · '))} · ${sourceHTML(s)}</span></div>
            </div></section>
        </div></div>`;
    } catch (e) {
      box.innerHTML = empty('Não foi possível gerar', e.message, 'spark');
    }
  }
  $('#repGenerate').onclick = generate;
  await generate();
}

export const relatorios = { render, title: 'Relatórios & IA', route: 'relatorios' };
