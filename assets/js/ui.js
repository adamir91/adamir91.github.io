// Utilitários de interface e formatação.
import { API } from './api.js';
import { searchLocal, CRYPTO } from './universe.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function icon(name, cls = 'ic') {
  return `<svg class="${cls}"><use href="#i-${name}"/></svg>`;
}

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const num2 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num4 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });

export function money(v, digits) {
  if (v === null || v === undefined || Number.isNaN(+v)) return '—';
  if (digits === undefined) return brl.format(+v);
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(+v);
}
export function number(v, digits = 2) {
  if (v === null || v === undefined || Number.isNaN(+v)) return '—';
  return new Intl.NumberFormat('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(+v);
}
export function price(v) {
  if (v === null || v === undefined || Number.isNaN(+v)) return '—';
  const n = +v;
  return n >= 1000 ? num2.format(n) : num4.format(n);
}
export function pct(v, digits = 2, sign = true) {
  if (v === null || v === undefined || Number.isNaN(+v)) return '—';
  const n = +v;
  return (sign && n > 0 ? '+' : '') + number(n, digits) + '%';
}
export function compact(v) {
  if (v === null || v === undefined || Number.isNaN(+v)) return '—';
  const n = Math.abs(+v);
  const s = +v < 0 ? '-' : '';
  if (n >= 1e12) return s + 'R$ ' + number(n / 1e12, 2) + ' tri';
  if (n >= 1e9) return s + 'R$ ' + number(n / 1e9, 2) + ' bi';
  if (n >= 1e6) return s + 'R$ ' + number(n / 1e6, 1) + ' mi';
  if (n >= 1e3) return s + number(n / 1e3, 1) + ' mil';
  return s + number(n, 0);
}
export function deltaHTML(v, digits = 2) {
  const n = +v;
  const cls = n > 0 ? 'up' : n < 0 ? 'down' : 'flat';
  const ic = n > 0 ? 'up' : n < 0 ? 'down' : 'minus';
  return `<span class="delta ${cls}">${n !== 0 ? icon(ic) : ''}${pct(n, digits)}</span>`;
}
export function timeAgo(iso) {
  if (!iso) return '—';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '—';
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (s < 60) return 'agora';
  if (s < 3600) return `há ${Math.floor(s / 60)} min`;
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
  return `há ${Math.floor(s / 86400)} d`;
}
export function dateBR(iso) {
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? iso + 'T12:00:00' : iso);
  return Number.isNaN(+d) ? '—' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
}
export function ageLabel(entry) {
  if (!entry) return '';
  if (entry._stale) return `cache · ${Math.round((entry._age || 0) / 60)} min (fonte lenta)`;
  if (entry._cache === 'hit') return `cache · ${Math.round(entry._age || 0)}s`;
  return 'ao vivo';
}
export function sourceHTML(entry, showAge = true) {
  if (!entry) return '';
  const warn = entry._stale ? ' warn' : '';
  const age = entry._cachedAt ? ' · ' + timeAgo(new Date(entry._cachedAt * 1000).toISOString()) : '';
  return `<span class="src${warn}">${entry._stale ? '⚠ ' : '<span class="dot-live"></span>'}${esc(entry._source || 'cache')}${showAge ? age : ''}</span>`;
}
export function colorForKey(str) {
  let h = 0;
  for (let i = 0; i < String(str).length; i++) h = (h * 31 + String(str).charCodeAt(i)) >>> 0;
  const palette = ['#7b6cff', '#4cc9f0', '#2ee6a8', '#ffc857', '#ff7a9c', '#a78bfa', '#38bdf8', '#f472b6', '#34d399', '#fb923c'];
  return palette[h % palette.length];
}
export function initials(str) {
  return String(str || '?').replace(/\.SA$/, '').replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase();
}
export function skeleton(rows = 4, height = 44) {
  return Array.from({ length: rows }, () => `<div class="skeleton" style="height:${height}px;margin:9px 0"></div>`).join('');
}
export function empty(title, text, iconName = 'search') {
  return `<div class="empty">${icon(iconName)}<h4>${esc(title)}</h4><div>${esc(text)}</div></div>`;
}
export function toast(message, type = 'ok') {
  const stack = $('#toasts');
  const node = document.createElement('div');
  node.className = 'toast' + (type === 'err' ? ' err' : '');
  node.innerHTML = icon(type === 'err' ? 'x' : 'check') + `<span>${esc(message)}</span>`;
  stack.appendChild(node);
  setTimeout(() => { node.style.opacity = '0'; node.style.transform = 'translateY(8px)'; setTimeout(() => node.remove(), 250); }, 3800);
}
export function openModal(title, bodyHTML, footerHTML = '') {
  const modal = $('#modal');
  modal.innerHTML = `<div class="modal-h"><h3>${esc(title)}</h3><button class="icon-btn" data-close>${icon('x')}</button></div>
    <div class="modal-b">${bodyHTML}</div>${footerHTML ? `<div class="modal-f">${footerHTML}</div>` : ''}`;
  modal.hidden = false;
  requestAnimationFrame(() => modal.classList.add('show'));
  $('#overlay').classList.add('show');
  modal.querySelector('[data-close]')?.addEventListener('click', closeModal);
  $('#overlay').onclick = closeModal;
}
export function closeModal() {
  const modal = $('#modal');
  modal.classList.remove('show');
  $('#overlay').classList.remove('show');
  setTimeout(() => { if (!modal.classList.contains('show')) { modal.hidden = true; modal.innerHTML = ''; } }, 200);
}
export function debounce(fn, ms = 250) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}
export function pageHead(eyebrow, title, sub, actions = '') {
  return `<div class="page-head"><div><div class="eyebrow">${esc(eyebrow)}</div>
    <h1 class="page-title">${title}</h1><div class="page-sub">${sub}</div></div>
    ${actions ? `<div class="head-actions">${actions}</div>` : ''}</div>`;
}

/* ------------------------------------------------------------------------- *
 * Autocomplete de ativos — mesmo padrão da busca global do cabeçalho.
 * Usa o universo local + API.search() e aceita tickers arbitrários.
 * ------------------------------------------------------------------------- */
export function createAssetAutocomplete(opts = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'ac-wrap' + (opts.className ? ' ' + opts.className : '');
  wrap.innerHTML = `<input type="text" class="ac-input" autocomplete="off" spellcheck="false"
      placeholder="${esc(opts.placeholder || 'Digite ticker, nome ou classe…')}" aria-label="${esc(opts.label || 'Selecionar ativo')}">
    <div class="ac-menu" role="listbox"></div>`;
  const input = wrap.querySelector('.ac-input');
  const menu = wrap.querySelector('.ac-menu');
  // Portal no body: o menu nunca é cortado por cards com overflow:hidden
  // (nem fica atrás dos cards seguintes, independentemente da ordem de pintura).
  document.body.appendChild(menu);
  let items = [], idx = -1, value = opts.value || '', opened = false, req = 0;

  const normalize = raw => {
    let s = String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
    if (!s) return '';
    if (s.startsWith('CRYPTO:')) return s;
    if (!s.includes('.') && /^[A-Z0-9]{3,8}$/.test(s)) s += '.SA';
    return s;
  };
  const localItems = term => searchLocal(term).slice(0, 9).map(a => ({
    symbol: a.symbol,
    name: a.name,
    type: a.type === 'fii' ? 'FII' : a.type === 'fund' ? 'ETF / FUNDO' : 'AÇÃO',
  }));
  const cryptoItems = term => CRYPTO.filter(c => (c.name + ' ' + c.symbol).toLowerCase().includes(term.toLowerCase()))
    .slice(0, 5).map(c => ({ symbol: 'CRYPTO:' + c.id, name: c.name, type: 'CRIPTO' }));

  function place() {
    if (!opened) return;
    const r = input.getBoundingClientRect();
    const gap = 6, edge = 8;
    const width = Math.max(r.width, 230);
    menu.style.width = width + 'px';
    const mw = menu.offsetWidth, mh = menu.offsetHeight;
    let left = Math.max(edge, Math.min(r.left, window.innerWidth - mw - edge));
    let top = r.bottom + gap;
    if (top + mh > window.innerHeight - edge) {
      const above = r.top - mh - gap;
      top = above >= edge ? above : Math.max(edge, window.innerHeight - mh - edge);
    }
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
  }
  const onScroll = () => { if (opened) place(); };
  window.addEventListener('scroll', onScroll, true);
  window.addEventListener('resize', onScroll);

  function build(term) {
    const list = [...localItems(term), ...cryptoItems(term)];
    const seen = new Set(list.map(i => i.symbol));
    const exact = list.some(i => i.symbol === normalize(term));
    if (term && !exact) list.push({ symbol: normalize(term), name: 'Usar como ticker personalizado', type: 'PERSONALIZADO', custom: true });
    items = list.slice(0, 14);
    idx = -1;
    render();
    if (term.length >= 2) {
      const myReq = ++req;
      API.search(term).then(r => {
        if (myReq !== req) return;
        const remote = (r.results || []).filter(x => x.symbol.endsWith('.SA') && !seen.has(x.symbol))
          .slice(0, 6).map(x => ({ symbol: x.symbol, name: x.name, type: 'B3' }));
        if (!remote.length) return;
        items = [...items.filter(i => !i.custom), ...remote].slice(0, 14);
        if (term && !items.some(i => i.symbol === normalize(term))) {
          items.push({ symbol: normalize(term), name: 'Usar como ticker personalizado', type: 'PERSONALIZADO', custom: true });
        }
        render();
      }).catch(() => {});
    }
  }

  function render() {
    menu.innerHTML = items.length ? items.map((it, i) => `<button type="button" class="ac-item ${i === idx ? 'sel' : ''}" data-i="${i}" role="option">
      <span class="ac-sym">${esc(it.symbol.replace('CRYPTO:', ''))}</span>
      <span class="ac-name">${esc(it.name)}</span>
      <span class="ac-badge ${it.custom ? 'gold' : ''}">${esc(it.type)}</span></button>`).join('')
      : '<div class="ac-empty">Nenhum ativo encontrado</div>';
    opened = true;
    menu.classList.add('show');
    place();
  }
  function close() { opened = false; idx = -1; menu.classList.remove('show'); }
  function select(i) {
    const it = items[i];
    if (!it) return;
    value = it.symbol;
    input.value = it.symbol;
    close();
    opts.onChange?.(value, it);
  }

  input.addEventListener('focus', () => build(input.value));
  input.addEventListener('input', () => {
    value = normalize(input.value);
    build(input.value.trim());
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!opened) build(input.value.trim());
      idx = Math.min(idx + 1, items.length - 1);
      render();
      menu.querySelector('.ac-item.sel')?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      idx = Math.max(idx - 1, 0);
      render();
      menu.querySelector('.ac-item.sel')?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (opened && idx >= 0) select(idx);
      else if (items.length) select(0);
      else if (value) { close(); opts.onChange?.(value, { symbol: value, name: value, type: 'PERSONALIZADO' }); }
    } else if (e.key === 'Escape') { close(); input.blur(); }
  });
  input.addEventListener('blur', () => setTimeout(close, 160));
  menu.addEventListener('mousedown', e => {
    const b = e.target.closest('[data-i]');
    if (!b) return;
    e.preventDefault();
    select(+b.dataset.i);
  });

  if (opts.value) input.value = opts.value;
  return {
    el: wrap,
    input,
    getValue: () => value || normalize(input.value),
    setValue(symbol) {
      value = normalize(symbol);
      input.value = value;
      close();
    },
    focus: () => input.focus(),
    destroy: () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
      menu.remove();
      wrap.remove();
    },
  };
}

/* Tooltips escuros e posicionados dentro da viewport. */
let tooltipEl = null;
export function initTooltips() {
  if (tooltipEl) return;
  tooltipEl = document.createElement('div');
  tooltipEl.className = 'ui-tooltip';
  tooltipEl.setAttribute('role', 'tooltip');
  document.body.appendChild(tooltipEl);

  const show = target => {
    const text = target.dataset.tip || '';
    if (!text) return;
    tooltipEl.innerHTML = text.split('\n').map((line, i) => i === 0 ? `<b>${esc(line)}</b>` : `<span>${esc(line)}</span>`).join('');
    tooltipEl.style.opacity = '1';
    const r = target.getBoundingClientRect();
    const t = tooltipEl.getBoundingClientRect();
    const left = Math.max(10, Math.min(window.innerWidth - t.width - 10, r.left + r.width / 2 - t.width / 2));
    let top = r.top - t.height - 10;
    if (top < 8) top = r.bottom + 10;
    tooltipEl.style.left = left + 'px';
    tooltipEl.style.top = top + 'px';
  };
  const hide = () => { tooltipEl.style.opacity = '0'; };
  document.addEventListener('mouseover', e => {
    const t = e.target.closest('[data-tip]');
    if (t) show(t); else hide();
  });
  document.addEventListener('mouseout', e => {
    if (e.target.closest('[data-tip]')) hide();
  });
  document.addEventListener('focusin', e => {
    const t = e.target.closest('[data-tip]');
    if (t) show(t);
  });
  document.addEventListener('focusout', hide);
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-tip]');
    if (t) show(t); else hide();
  });
  window.addEventListener('scroll', hide, true);
}

export function infoTip(text) {
  return `<svg class="ic info-tip" data-tip="${esc(text)}" tabindex="0" role="img" aria-label="Informação"><use href="#i-info"/></svg>`;
}
