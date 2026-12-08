import { API } from '../api.js';
import { $, $$, esc, icon, timeAgo, skeleton, sourceHTML, empty, pageHead, toast } from '../ui.js';

const CATEGORIES = {
  mercado: ['Mercado', 'mercado financeiro Brasil bolsa'],
  acoes: ['Ações', 'ações B3 bolsa de valores empresas'],
  fiis: ['FIIs', 'fundos imobiliários FII dividendos'],
  cripto: ['Cripto', 'bitcoin ethereum criptomoedas preço'],
  macro: ['Macro', 'Selic IPCA dólar economia Brasil juros'],
  resultados: ['Resultados', 'resultados trimestrais balanço empresas lucro'],
};

async function render(view) {
  let category = 'mercado';
  let query = '';
  view.innerHTML = pageHead('Notícias', 'Manchetes do <em>mercado</em>', 'Notícias de fontes públicas, agrupadas por tema. Os links abrem o site original do veículo.')
    + `<section class="card"><div class="card-h" style="flex-wrap:wrap;gap:12px">
      <div class="chips" id="newsCats">${Object.entries(CATEGORIES).map(([k, v], i) => `<button class="chip ${i === 0 ? 'active' : ''}" data-cat="${k}">${v[0]}</button>`).join('')}</div>
      <div style="display:flex;gap:8px;margin-left:auto;flex-wrap:wrap">
        <div class="searchbox" style="position:static;width:230px"><svg class="ic"><use href="#i-search"/></svg><input id="newsQuery" type="search" placeholder="Buscar assunto ou ticker…"></div>
        <button class="btn sm" id="newsRefresh">${icon('refresh')} Atualizar</button>
      </div></div>
      <div class="card-body" id="newsList">${skeleton(7, 78)}</div></section>`;

  async function load() {
    const box = $('#newsList');
    box.innerHTML = skeleton(7, 78);
    const term = query.trim() || CATEGORIES[category][1];
    try {
      const data = await API.news(term, 24);
      const items = data.items || [];
      box.innerHTML = items.length ? `<div class="news-list">${items.map((n, i) => `<div class="news-item">
        <div class="news-accent" style="background:${['#7b6cff', '#4cc9f0', '#2ee6a8', '#ffc857'][i % 4]}"></div>
        <div class="news-body"><div class="news-title" style="-webkit-line-clamp:3"><a href="${esc(n.link)}" target="_blank" rel="noopener">${esc(n.title)}</a></div>
          <div class="news-meta"><span class="badge cyan">${esc(n.source)}</span><span class="dot"></span><span>${timeAgo(n.published)}</span><span class="dot"></span><span>${esc(n.published ? new Date(n.published).toLocaleDateString('pt-BR') : '')}</span></div></div>
        <a class="icon-btn" style="width:32px;height:32px;align-self:center" href="${esc(n.link)}" target="_blank" rel="noopener" title="Abrir notícia">${icon('external')}</a>
      </div>`).join('')}</div><div class="scope-note">${icon('info')}<span>Fonte: ${esc(data._source || 'Google Notícias')} · ${sourceHTML(data)}. As manchetes são exibidas como publicadas e não representam a opinião desta plataforma.</span></div>`
        : empty('Nenhuma notícia encontrada', 'Tente outro termo ou categoria.', 'news');
    } catch (e) {
      box.innerHTML = empty('Falha na consulta', e.message, 'news');
    }
  }
  $('#newsCats').onclick = e => {
    const b = e.target.closest('[data-cat]');
    if (!b) return;
    category = b.dataset.cat;
    query = '';
    $('#newsQuery').value = '';
    $$('#newsCats .chip').forEach(c => c.classList.toggle('active', c === b));
    load();
  };
  let deb;
  $('#newsQuery').oninput = e => {
    clearTimeout(deb);
    deb = setTimeout(() => { query = e.target.value; load(); }, 500);
  };
  $('#newsRefresh').onclick = () => { API.clearCache(); toast('Buscando manchetes atualizadas…'); load(); };
  await load();
}

export const noticias = { render, title: 'Notícias', route: 'noticias' };
