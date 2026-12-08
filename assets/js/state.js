// Estado persistido no navegador (carteira, watchlist, preferências) e no servidor.
// Cada perfil (pessoa + carteira) possui dados isolados no navegador e no backend.
const WATCH_KEY = 'oraculo.watchlist.v1';
const PORT_KEY = 'oraculo.portfolio.v1';
const PREF_KEY = 'oraculo.prefs.v1';
const PROFILE_KEY = 'oraculo.activeProfile.v1';
const PROFILES_KEY = 'oraculo.profiles.v1';

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage cheio */ }
}

let hydrated = false;

function activeProfileId() { return read(PROFILE_KEY, null) || null; }
function scopedKey(base) {
  const id = activeProfileId();
  return id ? `${base}.${id}` : base;
}
function initialsOf(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'OI';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
function refreshAvatar() {
  const btn = document.getElementById('profileBtn');
  if (!btn) return;
  const id = activeProfileId();
  const p = id ? Store.profiles().find(x => x.id === id) : null;
  btn.textContent = id ? initialsOf(p?.personName || p?.walletName || '') : 'OI';
  btn.title = p ? `${p.personName} · ${p.walletName}` : 'Investidor padrão · escolher perfil';
}

// Avisa a interface (saudação, avatar e dados por perfil) que o perfil ativo mudou,
// sem exigir recarregamento da página.
function notifyProfileChange() {
  if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent('profilechange'));
}

export const Store = {
  // Perfis (pessoa + carteira) e isolamento das operações pelo profile_id ativo.
  profiles() { return read(PROFILES_KEY, []); },
  activeProfileId() { return activeProfileId(); },
  activeProfile() {
    const id = activeProfileId();
    return id ? this.profiles().find(p => p.id === id) || null : null;
  },
  profileInitials() {
    const p = this.activeProfile();
    return activeProfileId() ? initialsOf(p?.personName || p?.walletName || '') : 'OI';
  },
  switchProfile(id) {
    write(PROFILE_KEY, id || null);
    refreshAvatar();
    notifyProfileChange();
  },
  async createProfile(personName, walletName) {
    const id = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const profile = { id, personName, walletName, createdAt: new Date().toISOString() };
    write(PROFILES_KEY, [...this.profiles(), profile]);
    write(PROFILE_KEY, id);
    write(scopedKey(WATCH_KEY), []);
    write(scopedKey(PORT_KEY), []);
    hydrated = true;
    refreshAvatar();
    notifyProfileChange();
    await this.syncToBackend();
    return profile;
  },

  // Busca o estado salvo no backend (data/portfolio.json) e reconcilia com o navegador.
  async hydrate() {
    const pid = activeProfileId();
    try {
      const res = await fetch('/api/portfolio?profile_id=' + encodeURIComponent(pid || 'default'), { headers: { Accept: 'application/json' } });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.profiles)) {
          const byId = new Map(this.profiles().map(p => [p.id, p]));
          for (const p of data.profiles) if (p && p.id) byId.set(p.id, p);
          write(PROFILES_KEY, [...byId.values()]);
        }
        if (Array.isArray(data.transactions) && (pid || data.transactions.length)) write(scopedKey(PORT_KEY), data.transactions);
        if (Array.isArray(data.watchlist) && (pid || data.watchlist.length)) write(scopedKey(WATCH_KEY), data.watchlist);
      }
    } catch { /* servidor indisponível: continua com os dados locais */ }
    hydrated = true;
    refreshAvatar();
    notifyProfileChange();
    this.syncToBackend();
  },

  syncToBackend() {
    if (!hydrated) return Promise.resolve(false);
    const p = this.activeProfile();
    return fetch('/api/portfolio', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profile_id: activeProfileId() || 'default',
        activeProfileId: activeProfileId() || null,
        personName: p?.personName || null,
        walletName: p?.walletName || null,
        transactions: this.transactions(),
        watchlist: this.watchlist(),
      }),
    }).then(r => r.ok).catch(() => false);
  },

  watchlist() { return read(scopedKey(WATCH_KEY), ['PETR4.SA', 'VALE3.SA', 'ITUB4.SA', 'HGLG11.SA', 'BOVA11.SA']); },
  setWatchlist(list) { write(scopedKey(WATCH_KEY), [...new Set(list)]); this.syncToBackend(); },
  isWatched(symbol) { return this.watchlist().includes(symbol); },
  toggleWatch(symbol) {
    const list = this.watchlist();
    const i = list.indexOf(symbol);
    if (i >= 0) list.splice(i, 1); else list.push(symbol);
    this.setWatchlist(list);
    return i < 0;
  },

  transactions() { return read(scopedKey(PORT_KEY), []); },
  setTransactions(list) { write(scopedKey(PORT_KEY), list); this.syncToBackend(); },
  addTransaction(tx) {
    const list = this.transactions();
    list.push({ id: 'tx' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ...tx });
    this.setTransactions(list);
    return list;
  },
  updateTransaction(id, patch) {
    const list = this.transactions();
    const i = list.findIndex(t => t.id === id);
    if (i < 0) return false;
    list[i] = { ...list[i], ...patch, id: list[i].id };
    this.setTransactions(list);
    return true;
  },
  removeTransaction(id) { this.setTransactions(this.transactions().filter(t => t.id !== id)); },

  prefs() { return read(PREF_KEY, { theme: 'dark', compare: ['PETR4.SA', 'VALE3.SA'] }); },
  setPrefs(p) { write(PREF_KEY, { ...this.prefs(), ...p }); },

  // Posição consolidada por ativo a partir das operações informadas.
  holdings() {
    const map = new Map();
    for (const t of this.transactions()) {
      const key = t.symbol;
      if (!map.has(key)) map.set(key, { symbol: key, name: t.name || key, buys: 0, buyValue: 0, sells: 0, sellValue: 0, fees: 0 });
      const h = map.get(key);
      if (t.type === 'buy') { h.buys += +t.qty; h.buyValue += +t.qty * +t.price; }
      else { h.sells += +t.qty; h.sellValue += +t.qty * +t.price; }
      h.fees += +(t.fees || 0);
    }
    const out = [];
    for (const h of map.values()) {
      const qty = Math.max(0, h.buys - h.sells);
      const avgCost = h.buys > 0 ? (h.buyValue - h.sellValue) / Math.max(qty, 1) : 0;
      const realized = h.buys > 0 ? h.sellValue - (h.buyValue / h.buys) * h.sells - h.fees : -h.fees;
      out.push({ ...h, qty, avgCost: Math.max(0, avgCost), realized });
    }
    return out.filter(h => h.qty > 0 || h.sells > 0);
  },

  qtyAt(symbol, dateISO) {
    let qty = 0;
    for (const t of this.transactions()) {
      if (t.symbol !== symbol || (t.date || '') > dateISO) continue;
      qty += t.type === 'buy' ? +t.qty : -+t.qty;
    }
    return Math.max(0, qty);
  },

  exportJSON() {
    return JSON.stringify({ profile: this.activeProfile(), watchlist: this.watchlist(), transactions: this.transactions(), prefs: this.prefs(), exportedAt: new Date().toISOString() }, null, 2);
  },
  importJSON(text) {
    const data = JSON.parse(text);
    if (Array.isArray(data.watchlist)) this.setWatchlist(data.watchlist);
    if (Array.isArray(data.transactions)) this.setTransactions(data.transactions);
    if (data.prefs) this.setPrefs(data.prefs);
    this.syncToBackend();
  },
};

// Popover de perfil: trocar entre pessoas/carteiras ou cadastrar uma nova.
async function openProfileModal() {
  const { $, esc, icon, openModal, closeModal, toast } = await import('./ui.js');
  const list = Store.profiles();
  const current = activeProfileId();
  const rows = list.length
    ? list.map(p => `<button class="btn ${p.id === current ? 'primary' : ''}" data-profile="${esc(p.id)}" style="width:100%;justify-content:space-between;margin-bottom:8px">
        <span>${esc(p.personName)} <small class="muted">· ${esc(p.walletName)}</small></span>${p.id === current ? icon('check') : ''}</button>`).join('')
    : `<div class="note">Nenhuma carteira cadastrada. Preencha os campos abaixo para criar a primeira.</div>`;

  openModal('Perfil e carteira', `<div class="card-sub" style="margin-bottom:8px">Carteiras salvas</div>
      ${rows}
      <button class="btn ghost block" id="profileDefault">${current ? 'Usar carteira padrão (sem perfil)' : 'Carteira padrão (atual)'}</button>
      <div class="note" style="margin:16px 0 10px">Cadastrar nova carteira</div>
      <div class="form-row">
        <div class="field"><label>Nome da pessoa</label><input type="text" id="profilePerson" placeholder="Ex.: Ana Souza"></div>
        <div class="field"><label>Nome da carteira de investimento</label><input type="text" id="profileWallet" placeholder="Ex.: Carteira de longo prazo"></div>
      </div>`,
    `<button class="btn" data-close>Cancelar</button><button class="btn primary" id="profileCreate">${icon('plus')} Cadastrar carteira</button>`);

  document.querySelectorAll('#modal [data-profile]').forEach(b => b.onclick = () => {
    const id = b.dataset.profile;
    if (id === activeProfileId()) { closeModal(); return; }
    Store.switchProfile(id);
    closeModal();
  });
  $('#profileDefault').onclick = () => {
    if (!activeProfileId()) { closeModal(); return; }
    Store.switchProfile(null);
    closeModal();
  };
  $('#profileCreate').onclick = async () => {
    const person = $('#profilePerson').value.trim();
    const wallet = $('#profileWallet').value.trim();
    if (!person || !wallet) { toast('Informe o nome da pessoa e da carteira', 'err'); return; }
    await Store.createProfile(person, wallet);
    closeModal();
    toast(`Carteira “${wallet}” criada`);
  };
  document.querySelectorAll('#modal [data-close]').forEach(b => b.onclick = closeModal);
}

function setupProfileButton() {
  const btn = document.getElementById('profileBtn');
  if (!btn || btn.dataset.bound) return;
  btn.dataset.bound = '1';
  refreshAvatar();
  btn.addEventListener('click', () => { openProfileModal(); });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setupProfileButton, { once: true });
  else setupProfileButton();
}
