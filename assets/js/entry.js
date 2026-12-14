// Tela de entrada: exibida no abrir do site enquanto não houver perfil
// desbloqueado nesta sessão. O desbloqueio vive apenas em sessionStorage.
import { Store } from './state.js';
import { $, $$, esc, icon, toast } from './ui.js';

const NOTICE = 'Ambiente de demonstração: Os dados cadastrados ficam salvos por 30 dias para testes e acompanhamento. Após esse período, carteiras de visitantes podem ser removidas. Evite inserir informações pessoais sensíveis.';

let screen = null;

function showError(message) {
  const box = $('#entryError');
  if (!box) return;
  box.textContent = message || '';
  box.hidden = !message;
}

function pinValue(input) {
  if (!input) return '';
  input.value = input.value.replace(/\D/g, '').slice(0, 4);
  return input.value;
}

function closeEntryScreen() {
  Store.endEntry();
  document.body.classList.remove('entry-open');
  if (!screen) return;
  screen.hidden = true;
  screen.innerHTML = '';
}

function render() {
  const profiles = Store.profiles();
  screen.innerHTML = `
    <div class="entry-panel" role="document">
      <header class="entry-head">
        <div class="entry-mark"><svg viewBox="0 0 24 24"><path d="M3 17l6-6 4 4 8-8"/></svg></div>
        <div>
          <h1 id="entryTitle">Oráculo Invest</h1>
          <p>Inteligência financeira · escolha como deseja entrar</p>
        </div>
      </header>

      <div class="entry-tabs" role="tablist" aria-label="Acesso às carteiras">
        <button type="button" class="entry-tab active" data-tab="create" role="tab" aria-selected="true">Criar nova carteira</button>
        <button type="button" class="entry-tab" data-tab="access" role="tab" aria-selected="false">Acessar carteira existente</button>
      </div>

      <div class="entry-error" id="entryError" role="alert" hidden></div>

      <section class="entry-section" data-panel="create">
        <label class="entry-field"><span>Nome da pessoa</span>
          <input type="text" id="entryPerson" placeholder="Ex.: Ana Souza" autocomplete="name"></label>
        <label class="entry-field"><span>Nome da carteira</span>
          <input type="text" id="entryWallet" placeholder="Ex.: Carteira de longo prazo"></label>
        <label class="entry-field"><span>PIN de 4 dígitos (opcional)</span>
          <input type="password" id="entryPin" maxlength="4" inputmode="numeric" placeholder="PIN de 4 dígitos (opcional)" autocomplete="off"></label>
        <button type="button" class="btn primary block entry-cta" id="entryCreate">Criar carteira</button>
      </section>

      <section class="entry-section" data-panel="access" hidden>
        ${profiles.length ? `<div class="entry-list">${profiles.map(p => {
          const secured = !!p.pinHash;
          const since = p.createdAt ? ` · desde ${new Date(p.createdAt).toLocaleDateString('pt-BR')}` : '';
          return `<div class="entry-wallet" data-wallet="${esc(p.id)}">
            <div class="entry-wallet-info"><strong>${esc(p.personName)}</strong><small>${esc(p.walletName)}${esc(since)}</small></div>
            ${secured
              ? `<div class="entry-unlock"><input type="password" maxlength="4" inputmode="numeric" placeholder="PIN" aria-label="PIN de ${esc(p.walletName)}" class="entry-pin-input" autocomplete="off"><button type="button" class="btn primary entry-access" data-access="${esc(p.id)}">Desbloquear</button></div>`
              : `<button type="button" class="btn entry-access" data-access="${esc(p.id)}">Acessar</button>`}
          </div>`;
        }).join('')}</div>` : `<div class="entry-empty">Nenhuma carteira salva neste navegador. Crie uma carteira ou explore o painel.</div>`}
      </section>

      <div class="entry-notice">${icon('info')}<p>${NOTICE}</p></div>

      <button type="button" class="entry-explore" id="entryExplore">Explorar painel sem carteira</button>
    </div>`;

  // Abas
  $$('#entryScreen .entry-tab').forEach(tab => tab.onclick = () => {
    $$('#entryScreen .entry-tab').forEach(t => {
      const on = t === tab;
      t.classList.toggle('active', on);
      t.setAttribute('aria-selected', String(on));
    });
    $$('#entryScreen .entry-section').forEach(s => { s.hidden = s.dataset.panel !== tab.dataset.tab; });
    showError('');
    if (tab.dataset.tab === 'create') $('#entryPerson')?.focus();
    else $('#entryScreen .entry-pin-input')?.focus();
  });

  // Digitação: somente dígitos nos campos de PIN
  $('#entryPin').addEventListener('input', e => pinValue(e.target));
  $$('#entryScreen .entry-pin-input').forEach(input => input.addEventListener('input', e => pinValue(e.target)));
  $$('#entryScreen .entry-section[data-panel="create"] input').forEach(input => {
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#entryCreate').click(); } });
  });
  $$('#entryScreen .entry-pin-input').forEach(input => {
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); input.closest('.entry-wallet')?.querySelector('[data-access]')?.click(); }
    });
  });

  // Criar carteira
  $('#entryCreate').onclick = async e => {
    const person = $('#entryPerson').value.trim();
    const wallet = $('#entryWallet').value.trim();
    const pin = pinValue($('#entryPin'));
    if (!person || !wallet) return showError('Informe o nome da pessoa e o nome da carteira.');
    if (pin && !/^\d{4}$/.test(pin)) return showError('O PIN deve conter exatamente 4 dígitos.');
    showError('');
    const button = e.currentTarget;
    button.disabled = true;
    try {
      await Store.createProfile(person, wallet, pin);
      closeEntryScreen(); // createProfile já dispara profilechange (saudação atualizada)
      toast(`Bem-vindo(a), ${person.split(/\s+/)[0]}!`);
    } catch {
      showError('Não foi possível criar a carteira. Tente novamente.');
      button.disabled = false;
    }
  };

  // Acessar carteira existente
  $$('#entryScreen [data-access]').forEach(button => button.onclick = async e => {
    const id = button.dataset.access;
    const row = button.closest('.entry-wallet');
    const pin = pinValue(row?.querySelector('.entry-pin-input'));
    showError('');
    const btn = e.currentTarget;
    btn.disabled = true;
    const result = await Store.unlockProfile(id, pin);
    if (!result.ok) {
      showError(result.error);
      btn.disabled = false;
      row?.querySelector('.entry-pin-input')?.focus();
      return;
    }
    closeEntryScreen(); // unlockProfile já dispara profilechange (saudação atualizada)
    toast(`Bem-vindo(a) de volta, ${result.profile.personName.split(/\s+/)[0]}!`);
  });

  // Modo somente leitura: sem perfil e sem salvar alterações de carteira.
  $('#entryExplore').onclick = () => {
    Store.enterGuest();
    closeEntryScreen();
  };
}

export function maybeShowEntryScreen() {
  const unlocked = Store.sessionUnlockedId();
  if (Store.isGuest() || (unlocked && Store.profiles().some(p => p.id === unlocked))) return false;

  Store.beginEntry();
  screen = $('#entryScreen');
  if (!screen) return false;
  render();
  screen.hidden = false;
  document.body.classList.add('entry-open');
  requestAnimationFrame(() => $('#entryPerson')?.focus());
  return true;
}
