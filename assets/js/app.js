import { API } from './api.js';
import { Store } from './state.js';
import { maybeShowEntryScreen } from './entry.js';
import { $, $$, esc, icon, debounce, timeAgo, toast, openModal, closeModal, skeleton, pageHead, initTooltips } from './ui.js';
import { searchLocal, CRYPTO } from './universe.js';
import { dashboard } from './pages/dashboard.js';
import { ativos } from './pages/ativos.js';
import { rankings } from './pages/rankings.js';
import { comparador } from './pages/comparador.js';
import { carteira } from './pages/carteira.js';
import { relatorios } from './pages/relatorios.js';

const PAGES = { dashboard, ativos, rankings, comparador, carteira, relatorios };
const view = $('#view');
let currentRoute = '';

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [pathPart, queryPart] = raw.split('?');
  const parts = pathPart.split('/').filter(Boolean);
  const query = {};
  new URLSearchParams(queryPart || '').forEach((v, k) => { query[k] = v; });
  const key = PAGES[parts[0]] ? parts[0] : 'dashboard';
  return { key, args: parts.slice(1), query, raw };
}

async function route() {
  const { key, args, query, raw } = parseHash();
  if (raw === currentRoute) return;
  currentRoute = raw;
  $$('#mainNav .nav-item').forEach(a => a.classList.toggle('active', a.dataset.route === key));
  $('#pageTitle').textContent = PAGES[key].title;
  window.scrollTo({ top: 0, behavior: 'instant' });
  closeSearch();
  view.innerHTML = `<div class="page-head"><div><div class="skeleton" style="width:120px;height:12px"></div><div class="skeleton" style="width:280px;height:34px;margin-top:10px"></div><div class="skeleton" style="width:420px;height:14px;margin-top:10px"></div></div></div>${skeleton(6, 88)}`;
  try {
    await PAGES[key].render(view, args, query);
  } catch (e) {
    // Se o usuário navegou enquanto a página anterior carregava, ignore o erro obsoleto.
    if (parseHash().raw !== raw) return;
    console.error(e);
    view.innerHTML = pageHead('Erro', 'Não foi possível carregar esta página', esc(e.message))
      + `<div class="card"><div class="card-body"><button class="btn primary" onclick="location.reload()">Tentar novamente</button></div></div>`;
  }
}

async function health() {
  try {
    const h = await API.get('health');
    const ok = Object.values(h.providers || {}).filter(p => p.fail === 0).length;
    const total = Object.keys(h.providers || {}).length;
    $('#lastUpdate').textContent = `Checagem ${timeAgo(h.clock)} · ${ok}/${total} fontes`;
    $('#footerProviders').textContent = `${h.cachedEntries || 0} respostas em cache · ${ok}/${total} provedores saudáveis`;
    return h;
  } catch {
    $('#lastUpdate').textContent = 'Sem conexão com o servidor de dados';
    return null;
  }
}

// ---------------- busca global ----------------
const searchInput = $('#searchInput');
const searchResults = $('#searchResults');
let searchSel = -1;
let searchItems = [];

function closeSearch() { searchResults.classList.remove('show'); searchSel = -1; }
function showSearch(items) {
  searchItems = items;
  if (!items.length) { searchResults.innerHTML = '<div class="search-empty">Nenhum ativo encontrado</div>'; searchResults.classList.add('show'); return; }
  searchResults.innerHTML = items.map((it, i) => `<div class="search-result ${i === searchSel ? 'sel' : ''}" data-i="${i}">
    <span class="logo-sq" style="background:linear-gradient(135deg,#7b6cff,#4cc9f0)">${esc(it.symbol.replace('CRYPTO:', '').slice(0, 4))}</span>
    <div class="sr-name"><b>${esc(it.symbol.replace('CRYPTO:', ''))}</b><small>${esc(it.name)}</small></div>
    <span class="badge">${esc(it.type || 'ativo')}</span></div>`).join('');
  searchResults.classList.add('show');
}
async function doSearch(term) {
  if (!term.trim()) { closeSearch(); return; }
  const local = searchLocal(term).slice(0, 8).map(a => ({ ...a, type: a.type === 'fii' ? 'FII' : a.type === 'fund' ? 'ETF' : 'AÇÃO' }));
  const cryptos = CRYPTO.filter(c => (c.name + c.symbol).toLowerCase().includes(term.toLowerCase()))
    .slice(0, 4).map(c => ({ symbol: 'CRYPTO:' + c.id, name: c.name, type: 'CRIPTO' }));
  let remote = [];
  try {
    const r = await API.search(term);
    remote = (r.results || []).filter(x => x.symbol.endsWith('.SA')).slice(0, 6)
      .map(x => ({ symbol: x.symbol, name: x.name, type: 'B3' }));
  } catch { /* busca local já cobre o universo */ }
  const seen = new Set();
  const all = [...local, ...cryptos, ...remote].filter(x => { if (seen.has(x.symbol)) return false; seen.add(x.symbol); return true; });
  showSearch(all.slice(0, 12));
}
searchInput.addEventListener('input', debounce(e => doSearch(e.target.value), 220));
searchInput.addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { e.preventDefault(); searchSel = Math.min(searchSel + 1, searchItems.length - 1); showSearch(searchItems); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); searchSel = Math.max(searchSel - 1, 0); showSearch(searchItems); }
  else if (e.key === 'Enter') {
    const it = searchItems[searchSel >= 0 ? searchSel : 0];
    if (it) { location.hash = '#/ativos/' + encodeURIComponent(it.symbol); searchInput.value = ''; closeSearch(); }
  } else if (e.key === 'Escape') { closeSearch(); searchInput.blur(); }
});
searchResults.addEventListener('click', e => {
  const r = e.target.closest('[data-i]');
  if (!r) return;
  const it = searchItems[+r.dataset.i];
  if (it) { location.hash = '#/ativos/' + encodeURIComponent(it.symbol); searchInput.value = ''; closeSearch(); }
});
document.addEventListener('click', e => { if (!e.target.closest('#globalSearch')) closeSearch(); });
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); searchInput.focus(); }
  if (e.key === 'Escape') closeModal();
});

// ---------------- controles do topo ----------------
$('#refreshBtn').onclick = async () => {
  API.clearCache();
  toast('Atualizando fontes de dados…');
  currentRoute = '';
  await route();
  await health();
};
$('#alertBtn').onclick = async () => {
  openModal('Fontes de dados', `<div class="card-sub" style="margin-bottom:12px">Status das consultas realizadas nesta sessão. O sistema tenta provedores alternativos automaticamente quando um falha.</div><div id="healthBox">${skeleton(5, 44)}</div>`,
    `<button class="btn" data-close>Fechar</button>`);
  $$('#modal [data-close]').forEach(b => b.onclick = closeModal);
  const h = await API.get('health').catch(() => null);
  const box = $('#healthBox');
  if (!box) return;
  if (!h) { box.innerHTML = '<div class="muted">Servidor de dados indisponível.</div>'; return; }
  box.innerHTML = `<div class="table-wrap"><table class="tbl"><thead><tr><th>Provedor</th><th class="num">OK</th><th class="num">Falhas</th><th>Última consulta</th></tr></thead><tbody>
    ${Object.entries(h.providers || {}).map(([name, s]) => `<tr><td><b>${esc(name)}</b></td><td class="num up">${s.ok}</td><td class="num ${s.fail ? 'down' : 'muted'}">${s.fail}</td><td class="muted">${s.last ? timeAgo(new Date(s.last * 1000).toISOString()) : '—'}</td></tr>`).join('')}
    </tbody></table></div><div class="scope-note">${icon('shield')}<span>${h.cachedEntries} respostas cacheadas em disco. Quando um provedor atrasa, o último dado válido é exibido com aviso de cache.</span></div>`;
};

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  Store.setPrefs({ theme });
}
applyTheme(Store.prefs().theme || 'dark');
$('#themeBtn').onclick = () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  toast('Tema ' + (next === 'dark' ? 'escuro' : 'claro') + ' ativado');
};

$('#openSidebar').onclick = () => $('#sidebar').classList.add('open');
$('#closeSidebar').onclick = () => $('#sidebar').classList.remove('open');
$('#overlay').addEventListener('click', () => $('#sidebar').classList.remove('open'));
$$('#mainNav .nav-item').forEach(a => a.addEventListener('click', () => $('#sidebar').classList.remove('open')));

window.addEventListener('hashchange', route);
// Perfil alterado no modal: redesenha a página com os dados do perfil ativo,
// sem recarregar o documento (a saudação é atualizada na hora pelo dashboard).
document.addEventListener('profilechange', () => { currentRoute = ''; route(); });
if (!location.hash) location.replace('#/dashboard');
initTooltips();
// A tela de entrada bloqueia o uso até que um perfil seja criado/desbloqueado
// nesta sessão (ou até o visitante escolher explorar sem carteira).
Store.hydrate().then(async () => {
  if (maybeShowEntryScreen()) currentRoute = ''; // redesenha o fundo sem perfil ativo
  await route();
}).then(health);
setInterval(health, 120000);
// Atualização automática do painel enquanto a aba estiver visível.
setInterval(async () => {
  if (document.hidden) return;
  if (parseHash().key !== 'dashboard') return;
  API.clearCache();
  currentRoute = '';
  await route();
}, 120000);
