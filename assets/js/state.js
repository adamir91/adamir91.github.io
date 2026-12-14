// Estado persistido no navegador (carteira, watchlist, preferências) e no servidor.
// Cada perfil (pessoa + carteira) possui dados isolados no navegador e no backend.
const WATCH_KEY = 'oraculo.watchlist.v1';
const PORT_KEY = 'oraculo.portfolio.v1';
const PREF_KEY = 'oraculo.prefs.v1';
const PROFILE_KEY = 'oraculo.activeProfile.v1';
const PROFILES_KEY = 'oraculo.profiles.v1';
// Sessão: o desbloqueio só vale enquanto a aba estiver aberta.
const UNLOCK_KEY = 'unlockedProfileId';
const GUEST_KEY = 'oraculo.exploreGuest.v1';
const PENDING_KEY = 'oraculo.entryPending.v1';

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage cheio */ }
}
function sessionRead(key) {
  try { return sessionStorage.getItem(key); } catch { return null; }
}
function sessionWrite(key, value) {
  try {
    if (value == null || value === '') sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, String(value));
  } catch { /* sessão indisponível */ }
}

// SHA-256 em hex: usa WebCrypto e mantém um fallback para contextos sem crypto.subtle.
function sha256Fallback(text) {
  const rotate = (v, n) => (v >>> n) | (v << (32 - n));
  const MAX = Math.pow(2, 32);
  let hash = sha256Fallback.h = sha256Fallback.h || [];
  const k = sha256Fallback.k = sha256Fallback.k || [];
  const composite = {};
  let count = k.length;
  for (let candidate = 2; count < 64; candidate++) {
    if (!composite[candidate]) {
      for (let i = 0; i < 313; i += candidate) composite[i] = candidate;
      hash[count] = (Math.pow(candidate, 0.5) * MAX) | 0;
      k[count++] = (Math.pow(candidate, 1 / 3) * MAX) | 0;
    }
  }
  let msg = text + '\x80';
  while (msg.length % 64 !== 56) msg += '\x00';
  const words = [];
  for (let i = 0; i < msg.length; i++) {
    const code = msg.charCodeAt(i);
    if (code >> 8) return null;
    words[i >> 2] |= code << ((3 - i) % 4) * 8;
  }
  const bits = text.length * 8;
  words.push(Math.floor(bits / MAX) | 0);
  words.push(bits | 0);
  for (let j = 0; j < words.length;) {
    const w = words.slice(j, j += 16);
    const old = hash;
    let h = hash.slice(0, 8);
    for (let i = 0; i < 64; i++) {
      const w15 = w[i - 15], w2 = w[i - 2];
      const a = h[0], e = h[4];
      const t1 = h[7] + (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25))
        + ((e & h[5]) ^ (~e & h[6])) + k[i]
        + (w[i] = i < 16 ? w[i] : w[i - 16] + (rotate(w15, 7) ^ rotate(w15, 18) ^ (w15 >>> 3))
          + w[i - 7] + (rotate(w2, 17) ^ rotate(w2, 19) ^ (w2 >>> 10)));
      const t2 = (rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22))
        + ((a & h[1]) ^ (a & h[2]) ^ (h[1] & h[2]));
      h = [(t1 + t2) | 0].concat(h);
      h[4] = (h[4] + t1) | 0;
    }
    for (let i = 0; i < 8; i++) h[i] = (h[i] + old[i]) | 0;
    hash = h;
  }
  return hash.slice(0, 8).map(v => {
    let s = '';
    for (let b = 3; b >= 0; b--) s += ((v >>> (b * 8)) & 255).toString(16).padStart(2, '0');
    return s;
  }).join('');
}
async function hashPin(pin) {
  const value = String(pin ?? '');
  if (globalThis.crypto?.subtle && typeof TextEncoder !== 'undefined') {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
    return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  }
  return sha256Fallback(value);
}

let hydrated = false;

// Enquanto a tela de entrada está pendente (ou no modo "explorar"), nenhum
// perfil fica ativo de fato — evita mostrar carteira alheia atrás do overlay.
function activeProfileId() {
  if (sessionRead(GUEST_KEY) === '1' || sessionRead(PENDING_KEY) === '1') return null;
  const id = read(PROFILE_KEY, null) || null;
  // Um perfil só é ativo se tiver sido desbloqueado nesta mesma sessão.
  return id && sessionRead(UNLOCK_KEY) === id ? id : null;
}
function storedProfileId() { return read(PROFILE_KEY, null) || null; }
function scopedKey(base, id = activeProfileId()) {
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
  // ---------- sessão / PIN ----------
  hashPin,
  sessionUnlockedId() { return sessionRead(UNLOCK_KEY); },
  isGuest() { return sessionRead(GUEST_KEY) === '1'; },
  isEntryPending() { return sessionRead(PENDING_KEY) === '1'; },
  isProfileUnlocked(id) { return !!id && sessionRead(UNLOCK_KEY) === id; },
  beginEntry() { sessionWrite(PENDING_KEY, '1'); },
  endEntry() { sessionWrite(PENDING_KEY, null); },
  async verifyPin(profile, pin) {
    if (!profile?.pinHash) return true;
    if (!/^\d{4}$/.test(String(pin ?? ''))) return false;
    return (await hashPin(pin)) === profile.pinHash;
  },
  async switchProfile(id) {
    if (id) {
      const profile = this.profiles().find(p => p.id === id);
      // Trocar para um perfil protegido exige PIN se ele não foi desbloqueado nesta sessão.
      if (profile?.pinHash && sessionRead(UNLOCK_KEY) !== id) {
        const pin = typeof window !== 'undefined' && window.prompt
          ? window.prompt('Carteira protegida. Informe o PIN de 4 dígitos:', '') : '';
        if (!await this.verifyPin(profile, pin || '')) return false;
        sessionWrite(UNLOCK_KEY, id);
      }
    }
    sessionWrite(GUEST_KEY, null);
    sessionWrite(PENDING_KEY, null);
    if (id) sessionWrite(UNLOCK_KEY, id);
    write(PROFILE_KEY, id || null);
    refreshAvatar();
    notifyProfileChange();
    return true;
  },
  async unlockProfile(id, pin) {
    const profile = this.profiles().find(p => p.id === id);
    if (!profile) return { ok: false, error: 'Carteira não encontrada.' };
    if (!await this.verifyPin(profile, pin)) return { ok: false, error: 'PIN inválido. Informe os 4 dígitos.' };
    sessionWrite(UNLOCK_KEY, id);
    sessionWrite(GUEST_KEY, null);
    sessionWrite(PENDING_KEY, null);
    await this.switchProfile(id);
    return { ok: true, profile };
  },
  enterGuest() {
    sessionWrite(GUEST_KEY, '1');
    sessionWrite(UNLOCK_KEY, null);
    sessionWrite(PENDING_KEY, null);
    write(PROFILE_KEY, null);
    refreshAvatar();
    notifyProfileChange();
  },
  async createProfile(personName, walletName, pin = '') {
    const id = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const pinHash = pin ? await hashPin(pin) : null;
    const profile = { id, personName, walletName, pinHash, createdAt: new Date().toISOString() };
    write(PROFILES_KEY, [...this.profiles(), profile]);
    sessionWrite(UNLOCK_KEY, id);
    sessionWrite(GUEST_KEY, null);
    sessionWrite(PENDING_KEY, null);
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
    const pid = storedProfileId();
    try {
      const res = await fetch('/api/portfolio?profile_id=' + encodeURIComponent(pid || 'default'), { headers: { Accept: 'application/json' } });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.profiles)) {
          const local = new Map(this.profiles().map(p => [p.id, p]));
          const byId = new Map(local);
          // O PIN e a data de criação pertencem ao navegador: nunca são perdidos
          // quando o backend devolve uma cópia mais antiga do perfil.
          for (const p of data.profiles) {
            if (!p || !p.id) continue;
            const saved = local.get(p.id);
            byId.set(p.id, saved ? {
              ...p,
              pinHash: 'pinHash' in saved ? saved.pinHash : p.pinHash ?? null,
              createdAt: saved.createdAt || p.createdAt,
            } : p);
          }
          write(PROFILES_KEY, [...byId.values()]);
        }
        if (Array.isArray(data.transactions) && (pid || data.transactions.length)) write(scopedKey(PORT_KEY, pid), data.transactions);
        if (Array.isArray(data.watchlist) && (pid || data.watchlist.length)) write(scopedKey(WATCH_KEY, pid), data.watchlist);
      }
    } catch { /* servidor indisponível: continua com os dados locais */ }
    hydrated = true;
    refreshAvatar();
    notifyProfileChange();
    // Sessão bloqueada: não sincroniza dados "default" sobre um perfil salvo.
    if (!storedProfileId() || activeProfileId()) this.syncToBackend();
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
        pinHash: p?.pinHash ?? null,
        createdAt: p?.createdAt || null,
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
    ? list.map(p => {
        const locked = !!p.pinHash && !Store.isProfileUnlocked(p.id);
        return `<button class="btn ${p.id === current ? 'primary' : ''}" data-profile="${esc(p.id)}" data-locked="${locked}" style="width:100%;justify-content:space-between;margin-bottom:8px">
        <span>${esc(p.personName)} <small class="muted">· ${esc(p.walletName)}</small></span>${locked ? icon('shield') : p.id === current ? icon('check') : ''}</button>`;
      }).join('')
    : `<div class="note">Nenhuma carteira cadastrada. Preencha os campos abaixo para criar a primeira.</div>`;

  openModal('Perfil e carteira', `<div class="card-sub" style="margin-bottom:8px">Carteiras salvas</div>
      ${rows}
      <button class="btn ghost block" id="profileDefault">${current ? 'Usar carteira padrão (sem perfil)' : 'Carteira padrão (atual)'}</button>
      <div class="note" style="margin:16px 0 10px">Cadastrar nova carteira</div>
      <div class="form-row">
        <div class="field"><label>Nome da pessoa</label><input type="text" id="profilePerson" placeholder="Ex.: Ana Souza"></div>
        <div class="field"><label>Nome da carteira de investimento</label><input type="text" id="profileWallet" placeholder="Ex.: Carteira de longo prazo"></div>
        <div class="field"><label>PIN (opcional)</label><input type="password" id="profilePin" maxlength="4" inputmode="numeric" placeholder="PIN de 4 dígitos (opcional)"></div>
      </div>`,
    `<button class="btn" data-close>Cancelar</button><button class="btn primary" id="profileCreate">${icon('plus')} Cadastrar carteira</button>`);

  document.querySelectorAll('#modal [data-profile]').forEach(b => b.onclick = async () => {
    const id = b.dataset.profile;
    if (id === activeProfileId()) { closeModal(); return; }
    const profile = Store.profiles().find(p => p.id === id);
    if (profile?.pinHash && !Store.isProfileUnlocked(id)) {
      // Perfil protegido ainda não desbloqueado nesta sessão: pede o PIN aqui mesmo.
      document.querySelectorAll('#modal .pin-unlock').forEach(el => el.remove());
      const box = document.createElement('div');
      box.className = 'note pin-unlock';
      box.innerHTML = `<label>PIN de 4 dígitos · ${esc(profile.walletName)}</label>
        <div class="pin-unlock-row"><input type="password" maxlength="4" inputmode="numeric" placeholder="0000" class="pin-input" aria-label="PIN de 4 dígitos">
        <button class="btn primary pin-ok" type="button">Desbloquear</button></div>
        <span class="pin-err" role="alert"></span>`;
      b.insertAdjacentElement('afterend', box);
      const input = box.querySelector('.pin-input');
      input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, '').slice(0, 4); });
      input.focus();
      const submit = async () => {
        const res = await Store.unlockProfile(id, input.value);
        if (!res.ok) { box.querySelector('.pin-err').textContent = res.error; input.select(); return; }
        closeModal();
      };
      box.querySelector('.pin-ok').onclick = submit;
      input.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } };
      return;
    }
    await Store.switchProfile(id);
    closeModal();
  });
  $('#profileDefault').onclick = async () => {
    if (!activeProfileId()) { closeModal(); return; }
    await Store.switchProfile(null);
    closeModal();
  };
  $('#profileCreate').onclick = async () => {
    const person = $('#profilePerson').value.trim();
    const wallet = $('#profileWallet').value.trim();
    const pin = $('#profilePin').value.replace(/\D/g, '').slice(0, 4);
    if (!person || !wallet) { toast('Informe o nome da pessoa e da carteira', 'err'); return; }
    if (pin && !/^\d{4}$/.test(pin)) { toast('O PIN deve ter 4 dígitos', 'err'); return; }
    await Store.createProfile(person, wallet, pin);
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
