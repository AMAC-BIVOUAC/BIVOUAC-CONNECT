// =====================================================================
// connect.js — assistant « Brancher mon IA » (pas à pas, pour non-initiés)
// Choisir son IA (Claude ou ChatGPT, avec son abonnement) → ouvrir ses plug-ins → coller l'adresse
// et le nom → se connecter → l'app vérifie toute seule (le connecteur se signale, migration 012 ;
// l'IA est reconnue d'après le nom de l'app qui se connecte, voir bivouac-mcp/index.ts).
// Écrans de claude.ai et chatgpt.com relevés le 04/12/2026 (Amaury) : Claude demande l'adresse PUIS le nom
// (« Étape 1 sur 2 », « Étape 2 sur 2 »), puis « Connecter ». Chaque étape = une liste numérotée, mêmes numéros
// que les pastilles de la capture.
// =====================================================================

const CLAUDE_CONNECTORS = 'https://claude.ai/plugins/yours'; // l'ancienne page settings/connectors y redirige
const CHATGPT_HOME = 'https://chatgpt.com/plugins'; // Ajouter → Ajouter un serveur MCP personnalisé
const CONNECT_TEST_PHRASE = () => tr('Liste mes projets Bivouac');
const quote = (s) => tr('« {s} »', { s });

/** Le connecteur s'est-il déjà signalé pour cette IA ? */
B.connectorOk = (provider = 'anthropic') =>
  Boolean(B.me?.connector_seen_at) && (B.me.connector_providers || []).includes(provider);

/**
 * Ouvre l'assistant. `step` : 0 = choisir son IA, 4 = vérifier la connexion.
 * `onDone` est appelé quand on ferme l'assistant après un changement.
 */
B.connectWizard = ({ step = 0, ai: aiStart = null, onDone = null } = {}) => {
  let current = step;
  // IA choisie : 'anthropic' (Claude) ou 'openai' (ChatGPT). « Vérifier » reprend celle déjà branchée.
  let ai = aiStart || ((B.me?.connector_providers || []).includes('openai') && !(B.me?.connector_providers || []).includes('anthropic') ? 'openai' : 'anthropic');
  const label = () => PROVIDERS[ai].label;
  const gpt = () => ai === 'openai';
  let changed = false;
  let timer = null;
  const openedAt = Date.now() - 60000; // une connexion pendant l'assistant compte (1 min de marge d'horloge)

  const dots = () => `<div class="cw-dots">${[1, 2, 3, 4].map((n) =>
    `<span class="${n < current ? 'done' : n === current ? 'on' : ''}">${n}</span>`).join('')}</div>`;

  // Petites « captures » dessinées (pas d'images : elles restent justes en français comme en anglais)
  const shot = (title, body) => `<div class="cw-shot" aria-hidden="true">
      <div class="cw-shot-bar"><i></i><i></i><i></i><span>${title}</span></div>
      <div class="cw-shot-body">${body}</div></div>`;

  // Vraies captures de Claude / ChatGPT (src/assets/tuto/, interface en français, novembre 2026),
  // recadrées sans rien de personnel. Chaque zone [x, y, largeur, hauteur, 'pill'?] (en % de l'image) = là où agir,
  // au contour exact du bouton ('pill' = bouton tout arrondi) :
  // encadré orange lumineux + pastille numérotée, dans l'ordre du texte. Clic sur l'image = agrandir.
  // En anglais : le schéma dessiné ci-dessus (les menus n'ont pas les mêmes mots).
  // Si Claude ou ChatGPT changent leurs menus : remplacer l'image et recaler les zones.
  // Image modifiée = NOUVEAU nom de fichier (-v2, -v3…) : sinon le navigateur garde l'ancienne jusqu'à 10 min
  // (cache de GitHub Pages) et les zones ne tombent plus au bon endroit.
  const TUTO = {
    // Claude : plus de vraie capture depuis que claude.ai a changé ses écrans (04/12) ; schéma dessiné en attendant.
    'chatgpt-1': { file: 'chatgpt-1-plugins-v2.webp', w: 713, h: 250,
      marks: [[0.6, 71.2, 44.3, 14.4], [84.85, 6, 13.32, 14.4, 'pill'], [58.5, 56, 38.3, 12.8]] },
    'chatgpt-2': { file: 'chatgpt-2-serveur-mcp.webp', w: 626, h: 771,
      marks: [[5.3, 14.3, 87.9, 4.7], [5.3, 35.8, 87.9, 4.7], [5.3, 73.8, 87.9, 15.6], [62.9, 91.05, 30.2, 4.67, 'pill']] }
  };
  const real = (key, alt) => {
    if (B.lang !== 'fr') return null;
    const t = TUTO[key];
    const width = Math.round(380 * t.w / t.h); // une capture haute ne dépasse pas 380 px de haut
    return `<figure class="cw-real">
      <figcaption class="cw-real-head">${aiAvatar(ai, 20)}<span>${tr('Dans {ai}', { ai: label() })}</span></figcaption>
      <button type="button" class="cw-real-frame" style="width: min(100%, ${width}px)" aria-label="${esc(tr('Agrandir la capture'))}">
        <img src="assets/tuto/${t.file}" width="${t.w}" height="${t.h}" alt="${esc(alt)}" />
        ${t.marks.map(([x, y, w, h, shape], i) => `<span class="cw-mark${shape === 'pill' ? ' pill' : ''}" style="left:${x}%;top:${y}%;width:${w}%;height:${h}%;--i:${i}" aria-hidden="true"><b>${i + 1}</b></span>`).join('')}
      </button>
      <p class="cw-real-foot">${tr('Suivez les numéros dans l\'ordre · cliquez sur l\'image pour l\'agrandir')}</p>
    </figure>`;
  };

  // Liste numérotée des gestes : mêmes numéros que les pastilles orange de la capture
  const todo = (items) => `<ol class="cr-steps cw-todo">${items.map((t) => `<li>${t}</li>`).join('')}</ol>`;

  const copyField = (label, value, id) => `<div class="cw-copy"><label>${label}</label>
      <div class="row"><code id="${id}">${esc(value)}</code>
      <button class="btn small" data-copy="${id}">${icon('copy', 14)} ${tr('Copier')}</button></div></div>`;

  const steps = {
    // 0. Quelle IA ?
    0: () => `
      <h2>${tr('Brancher mon IA')}</h2>
      <p class="muted">${tr('Votre IA pourra lire vos projets, répondre dans l\'Atelier et créer des tâches. Quelle IA utilisez-vous ?')}</p>
      <div class="cw-choices">
        <button class="cw-choice" data-ai="anthropic">${aiAvatar('anthropic', 34)}
          <span><strong>${tr('Claude, avec mon abonnement')}</strong>
          <span class="muted small">${tr('Gratuit, Pro ou Max. Rien à payer en plus, aucune clé à créer. Recommandé.')}</span></span>
          ${icon('chevron', 16)}</button>
        <button class="cw-choice" data-ai="openai">${aiAvatar('openai', 34)}
          <span><strong>${tr('ChatGPT, avec mon abonnement')}</strong>
          <span class="muted small">${tr('Avec votre compte ChatGPT. Rien à payer en plus, aucune clé à créer.')}</span></span>
          ${icon('chevron', 16)}</button>
${window.BIVOUAC_WEB ? '' : `        <button class="cw-choice" data-advanced>${aiAvatar('mistral', 34)}
          <span><strong>${tr('Une autre IA (Mistral, Gemini, Grok…)')}</strong>
          <span class="muted small">${tr('Avec une clé API, payée à l\'usage chez le fournisseur. Pour les habitués.')}</span></span>
          ${icon('chevron', 16)}</button>`}
      </div>
      <div class="actions"><span class="spacer"></span><button class="btn" data-close>${tr('Plus tard')}</button></div>`,

    // 1. Ouvrir les réglages de l'IA
    1: () => gpt() ? `${dots()}
      <h2>${tr('Ouvrez les plugins de ChatGPT')}</h2>
      <p>${tr('Cliquez d\'abord sur <strong>Ouvrir ChatGPT</strong> (en bas). Connectez-vous à votre compte ChatGPT si on vous le demande. Puis, dans ChatGPT :')}</p>
      ${todo([tr('<strong>Plugins</strong>, dans le menu de gauche (la page s\'ouvre souvent directement dessus).'),
        tr('<strong>Ajouter</strong>, en haut à droite.'),
        tr('<strong>Ajouter un serveur MCP personnalisé</strong>.')])}
      ${real('chatgpt-1', tr('Page Plugins de ChatGPT, menu Ajouter ouvert')) || shot('chatgpt.com', `
        <div class="cw-shot-side"><span>${tr('Nouvelle conversation')}</span><span class="on">${tr('Plugins')}</span></div>
        <div class="cw-shot-main"><b>${tr('Plugins')}</b><span class="cw-line"></span>
          <span class="cw-shot-btn pulse">+ ${tr('Ajouter')} → ${tr('Ajouter un serveur MCP personnalisé')}</span></div>`)}
      <p class="muted small">${tr('Vous ne voyez pas « Ajouter un serveur MCP personnalisé » ? Ce choix dépend de votre offre ChatGPT (et peut être bloqué sur un compte d\'entreprise). Revenez en arrière et choisissez « Une autre IA » : ChatGPT marche aussi avec une clé API (application Windows).')}</p>
      <div class="actions"><button class="btn" data-go="0">${tr('Retour')}</button><span class="spacer"></span>
        <button class="btn" data-go="2">${tr('Suivant')}</button>
        <button class="btn primary" id="cw-open">${icon('arrow', 14)} ${tr('Ouvrir ChatGPT')}</button></div>` : `${dots()}
      <h2>${tr('Ouvrez les plug-ins de Claude')}</h2>
      <p>${tr('Cliquez d\'abord sur <strong>Ouvrir Claude</strong> (en bas) : la page des plug-ins de Claude s\'ouvre. Connectez-vous à votre compte Claude si on vous le demande. Puis, dans Claude :')}</p>
      ${todo([tr('<strong>Ajouter</strong>, en haut à droite.'), tr('<strong>Ajouter un connecteur personnalisé</strong>.')])}
      ${shot('claude.ai', `
        <div class="cw-shot-side"><span>${tr('Projets')}</span><span class="on">${tr('Plug-ins')}</span></div>
        <div class="cw-shot-main"><b>${tr('Vos plug-ins')}</b>
          <span class="cw-shot-btn">1 · ${tr('Ajouter')} ▾</span>
          <span class="cw-shot-item pulse">2 · ${tr('Ajouter un connecteur personnalisé')}</span></div>`)}
      <p class="muted small">${tr('Le connecteur s\'ajoute une seule fois sur votre compte Claude et marche ensuite partout (site, application de bureau, téléphone) : le plus simple est de le faire sur le site.')}</p>
      <div class="actions"><button class="btn" data-go="0">${tr('Retour')}</button><span class="spacer"></span>
        <button class="btn" data-go="2">${tr('Suivant')}</button>
        <button class="btn primary" id="cw-open">${icon('arrow', 14)} ${tr('Ouvrir Claude')}</button></div>`,

    // 2. Nom + adresse à copier
    2: () => gpt() ? `${dots()}
      <h2>${tr('Ajoutez le serveur BIVOUAC-TECH')}</h2>
      <p>${tr('Dans la fenêtre « Ajouter un serveur MCP personnalisé » de ChatGPT :')}</p>
      ${todo([tr('Collez le nom dans <strong>Nom</strong> (bouton Copier ci-dessous).'),
        tr('Collez l\'adresse dans <strong>Connexion</strong> (onglet « URL du serveur »). Laissez <strong>OAuth</strong> en dessous.'),
        tr('Cochez <strong>Je comprends et souhaite continuer</strong>.'),
        tr('Cliquez sur <strong>Créer en tant que plugin</strong>.')])}
      ${copyField(tr('1. Nom'), 'BIVOUAC-TECH', 'cw-name')}
      ${copyField(tr('2. Adresse (URL du serveur)'), CONNECTOR_URL(), 'cw-url')}
      ${real('chatgpt-2', tr('Fenêtre « Ajouter un serveur MCP personnalisé » de ChatGPT')) || shot(tr('Ajouter un serveur MCP personnalisé'), `
        <div class="cw-shot-main"><span class="cw-field">BIVOUAC-TECH</span><span class="cw-field">${esc(CONNECTOR_URL().replace(/^https:\/\//, ''))}</span>
          <span class="cw-field">${tr('Authentification')} : OAuth</span>
          <span class="cw-shot-btn pulse">${tr('Créer en tant que plugin')}</span></div>`)}
      <div class="actions"><button class="btn" data-go="1">${tr('Retour')}</button><span class="spacer"></span>
        <button class="btn primary" data-go="3">${tr('Suivant')}</button></div>` : `${dots()}
      <h2>${tr('Collez l\'adresse, puis le nom')}</h2>
      <p>${tr('Claude pose deux questions, l\'une après l\'autre :')}</p>
      ${todo([tr('<strong>Étape 1 sur 2</strong> : collez l\'adresse dans « URL du serveur », puis cliquez sur <strong>Continuer</strong>.'),
        tr('<strong>Étape 2 sur 2</strong> : effacez le nom proposé, collez <strong>BIVOUAC-TECH</strong>, laissez le reste tel quel et cliquez sur <strong>Ajouter</strong>.')])}
      ${copyField(tr('1. Adresse (URL du serveur)'), CONNECTOR_URL(), 'cw-url')}
      ${copyField(tr('2. Nom'), 'BIVOUAC-TECH', 'cw-name')}
      ${shot(tr('Ajouter un connecteur personnalisé'), `
        <div class="cw-shot-main"><span class="muted small">${tr('Étape 1 sur 2')}</span>
          <span class="cw-field">${esc(CONNECTOR_URL().replace(/^https:\/\//, ''))}</span>
          <span class="cw-shot-btn">${tr('Continuer')}</span></div>
        <div class="cw-shot-main"><span class="muted small">${tr('Étape 2 sur 2')}</span>
          <span class="cw-field">BIVOUAC-TECH</span>
          <span class="cw-shot-btn pulse">${tr('Ajouter')}</span></div>`)}
      <div class="actions"><button class="btn" data-go="1">${tr('Retour')}</button><span class="spacer"></span>
        <button class="btn primary" data-go="3">${tr('Suivant')}</button></div>`,

    // 3. Se connecter et autoriser
    3: () => `${dots()}
      <h2>${tr('Connectez-vous à BIVOUAC-TECH')}</h2>
      ${todo([gpt()
        ? tr('ChatGPT vous envoie vers une page BIVOUAC-TECH (sinon, ouvrez le plugin BIVOUAC-TECH et cliquez sur <strong>Connecter</strong>).')
        : tr('Dans Claude, cliquez sur <strong>Connecter</strong> à côté de BIVOUAC-TECH : une page BIVOUAC-TECH s\'ouvre.'),
        tr('Entrez <strong>le même e-mail et le même mot de passe qu\'ici</strong>, puis cliquez sur <strong>Se connecter</strong>.'),
        tr('La première fois seulement, cliquez ensuite sur <strong>Autoriser</strong>. Vous revenez sur {ai}, qui affiche « Connecté ».', { ai: label() })])}
      ${shot('bivouac-tech.com', `
        <div class="cw-shot-main center"><b>${tr('Connectez-vous')}</b>
          <span class="cw-field">${tr('Adresse e-mail')}</span>
          <span class="cw-field">••••••••</span>
          <span class="cw-shot-btn pulse">${tr('Se connecter')}</span></div>`)}
      <p class="info small">${tr('Votre mot de passe reste chez BIVOUAC-TECH : {ai} ne le voit jamais. Vous pourrez retirer l\'accès à tout moment dans {ai}.', { ai: label() })}</p>
      <div class="actions"><button class="btn" data-go="2">${tr('Retour')}</button><span class="spacer"></span>
        <button class="btn primary" data-go="4">${tr('C\'est fait')}</button></div>`,

    // 4. Vérification automatique
    4: () => `${dots()}
      <h2>${tr('Vérification de la connexion')}</h2>
      <div class="cw-wait"><span class="spinner"></span><span>${tr('En attente de {ai}…', { ai: label() })}</span></div>
      <p>${tr('Pour terminer, dites à {ai} une première phrase, par exemple :', { ai: label() })} <strong>${quote(esc(CONNECT_TEST_PHRASE()))}</strong>.
        ${tr('Dès que {ai} se connecte, cette fenêtre le voit toute seule.', { ai: label() })}</p>
      ${gpt() ? `<p class="info small">${tr('Dans ChatGPT, tapez d\'abord <strong>@</strong> et choisissez BIVOUAC-TECH, puis écrivez la phrase.')}</p>` : ''}
      <div class="actions"><button class="btn" data-go="3">${tr('Retour')}</button><span class="spacer"></span>
        <button class="btn" id="cw-check">${tr('Vérifier maintenant')}</button>
        <button class="btn primary" id="cw-try">${icon('arrow', 14)} ${tr('Ouvrir {ai} avec cette phrase', { ai: label() })}</button></div>
      <p class="muted small cw-help">${gpt()
        ? tr('Rien ne se passe après quelques minutes ? Vérifiez que BIVOUAC-TECH apparaît dans les Plugins de ChatGPT et qu\'il est activé dans la conversation.')
        : tr('Rien ne se passe après quelques minutes ? Vérifiez que BIVOUAC-TECH apparaît bien comme « Connecté » dans les plug-ins de Claude.')}
        <button class="link small" id="cw-manual">${tr('Je l\'ai branché, continuer sans vérifier')}</button></p>`,

    // 5. C'est branché
    5: () => `
      <div class="cw-success">${icon('check', 28)}</div>
      <h2>${tr('C\'est branché !')}</h2>
      <p>${tr('Votre {ai} peut maintenant travailler dans vos projets, avec votre abonnement. Vos coéquipiers voient que vous avez {ai} et peuvent vous le demander.', { ai: label() })}</p>
      <p class="muted">${tr('À dire à {ai}, par exemple :', { ai: label() })}</p>
      <ul class="cw-examples">
        <li>${quote(tr('Qu\'est-ce que j\'ai raté sur Bivouac ?'))}</li>
        <li>${quote(tr('Dans Bivouac, lis l\'Atelier de mon projet et propose un plan en 5 étapes'))}</li>
        <li>${quote(tr('Traite mes demandes Bivouac'))}</li>
      </ul>
      <div class="actions"><span class="spacer"></span><button class="btn primary" data-close>${tr('Terminer')}</button></div>`
  };

  const close = () => { clearInterval(timer); B.closeModal(); }; // la suite : voir l'observateur en bas

  const check = async () => {
    if (!$('#cw-wait-mark')) return clearInterval(timer); // fenêtre fermée ou autre étape
    await B.loadMe(B.me.id).catch(() => {});
    if (!$('#cw-wait-mark')) return;
    const seenNow = B.me.connector_seen_at && new Date(B.me.connector_seen_at).getTime() >= openedAt;
    if (!B.connectorOk(ai) && !seenNow) return;
    // Connexion vue mais app non reconnue par le connecteur : c'est bien l'IA qu'on vient de brancher
    if (!B.connectorOk(ai)) await B.updateMe({ connector_providers: [...new Set([...(B.me.connector_providers || []), ai])] }).catch(B.error);
    changed = true;
    show(5);
  };

  const show = (n) => {
    current = n;
    clearInterval(timer);
    const m = B.modal(`<div id="cw">${steps[n]()}${n === 4 ? '<i id="cw-wait-mark" hidden></i>' : ''}</div>`, { wide: true });
    $$('[data-go]', m).forEach((b) => (b.onclick = () => show(Number(b.dataset.go))));
    $$('[data-close]', m).forEach((b) => (b.onclick = close));
    $$('.cw-real-frame', m).forEach((b) => (b.onclick = () => b.closest('.cw-real').classList.toggle('big')));
    $$('[data-copy]', m).forEach((b) => (b.onclick = async () => {
      const code = $(`#${b.dataset.copy}`, m);
      try {
        await navigator.clipboard.writeText(code.textContent);
        b.innerHTML = `${icon('check', 14)} ${tr('Copié !')}`;
        b.classList.add('ok');
      } catch {
        // Presse-papiers refusé : on sélectionne le texte, il reste Ctrl+C
        getSelection().selectAllChildren(code);
        b.textContent = tr('Faites Ctrl+C');
      }
    }));
    $('[data-advanced]', m)?.addEventListener('click', () => {
      close();
      location.hash = '#/settings/ia';
      setTimeout(() => {
        const adv = $('#ai-advanced');
        if (adv) { adv.open = true; adv.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      }, 300);
    });
    $$('[data-ai]', m).forEach((b) => (b.onclick = () => { ai = b.dataset.ai; show(1); }));
    $('#cw-open', m)?.addEventListener('click', () => window.bivouac.openExternal(gpt() ? CHATGPT_HOME : CLAUDE_CONNECTORS));
    $('#cw-try', m)?.addEventListener('click', () => window.bivouac.openAssistant(ai, CONNECT_TEST_PHRASE()).catch(B.error));
    $('#cw-check', m)?.addEventListener('click', check);
    $('#cw-manual', m)?.addEventListener('click', async () => {
      const ids = [...new Set([...(B.me.connector_providers || []), ai])];
      await B.updateMe({ connector_providers: ids }).catch(B.error);
      changed = true;
      show(5);
    });
    if (n === 4) {
      check();
      timer = setInterval(check, 4000);
    }
  };

  // Échap ou clic à côté : on arrête la vérification et on rafraîchit si besoin
  const obs = new MutationObserver(() => {
    if (!$('#cw')) { obs.disconnect(); clearInterval(timer); if (changed && onDone) onDone(); }
  });
  show(current);
  obs.observe($('#modal'), { childList: true });
};

// ---------------------------------------------------------------------
// « Actualiser le connecteur » : Claude et ChatGPT gardent la liste des outils vue au branchement.
// Quand le connecteur gagne des outils (TOOLS_VERSION), l'IA ne les voit qu'après une actualisation
// faite DANS son app (on ne peut pas la forcer d'ici). Le connecteur note la liste chargée par chaque IA
// (profiles.connector_tools, migration 023) : l'app sait quand c'est nécessaire et quand c'est fait.
// ---------------------------------------------------------------------

/** Cette IA a-t-elle chargé la dernière liste d'outils ? (réponse « faite à la main » retenue sur ce poste) */
B.connectorStale = (provider) =>
  (Number(B.me?.connector_tools?.[provider]) || 0) < CONNECTOR_TOOLS_VERSION
  && store.get(`connector-refreshed:${provider}`, 0) < CONNECTOR_TOOLS_VERSION;

B.connectorRefresh = (provider, onDone = null) => {
  const gpt = provider === 'openai';
  const claude = provider === 'anthropic';
  const label = PROVIDERS[provider]?.label || tr('votre IA');
  const steps = gpt ? [
    tr('Ouvrez ChatGPT (bouton ci-dessous), puis <strong>Plugins</strong> dans le menu de gauche.'),
    tr('Cliquez sur <strong>BIVOUAC-TECH</strong>, puis sur <strong>Actualiser</strong>.'),
    tr('Pas de bouton « Actualiser » ? <strong>Retirez</strong> BIVOUAC-TECH, puis ajoutez-le de nouveau : Ajouter → Ajouter un serveur MCP personnalisé, même nom, même adresse (ci-dessous), puis autorisez.'),
    tr('Ouvrez une <strong>nouvelle conversation</strong> : les nouveaux outils y sont.')
  ] : claude ? [
    tr('Ouvrez une <strong>nouvelle conversation</strong> dans Claude : le plus souvent, cela suffit.'),
    tr('Sinon : ouvrez les plug-ins de Claude (bouton ci-dessous), cliquez sur <strong>BIVOUAC-TECH</strong>, puis <strong>Déconnecter</strong> et <strong>Connecter</strong> (autorisez de nouveau).'),
    tr('Ouvrez une nouvelle conversation.')
  ] : [
    tr('Dans les réglages de {ai}, actualisez le connecteur BIVOUAC-TECH (ou retirez-le puis ajoutez-le de nouveau avec la même adresse).', { ai: label }),
    tr('Ouvrez une nouvelle conversation.')
  ];
  const stale = B.connectorStale(provider);
  const m = B.modal(`
    <h2>${tr('Actualiser le connecteur dans {ai}', { ai: esc(label) })}</h2>
    <p>${stale
      ? tr('BIVOUAC-TECH a de <strong>nouveaux outils</strong> (envoyer un document, ranger dans des dossiers…). {ai} garde en mémoire l\'ancienne liste : actualisez-la une fois pour qu\'il les voie.', { ai: esc(label) })
      : tr('{ai} voit déjà les derniers outils de BIVOUAC-TECH. Actualisez seulement s\'il dit qu\'un outil n\'existe pas.', { ai: esc(label) })}</p>
    <ol class="cr-steps">${steps.map((s) => `<li>${s}</li>`).join('')}</ol>
    <div class="cw-copy"><label>${tr('Adresse à coller (URL)')}</label>
      <div class="row"><code id="cr-url">${esc(CONNECTOR_URL())}</code>
      <button class="btn small" id="cr-copy">${icon('copy', 14)} ${tr('Copier')}</button></div></div>
    <p class="muted small">${tr('Une fois fait, cette page le voit toute seule dès que {ai} recharge les outils.', { ai: esc(label) })}</p>
    <div class="actions">
      ${gpt || claude ? `<button class="btn" id="cr-open">${icon('arrow', 14)} ${gpt ? tr('Ouvrir ChatGPT') : tr('Ouvrir les plug-ins de Claude')}</button>` : ''}
      <span class="spacer"></span>
      <button class="btn" data-close>${tr('Plus tard')}</button>
      <button class="btn primary" id="cr-done">${tr('C\'est fait')}</button></div>`);
  $('[data-close]', m).onclick = B.closeModal;
  $('#cr-open', m)?.addEventListener('click', () => window.bivouac.openExternal(gpt ? CHATGPT_HOME : CLAUDE_CONNECTORS));
  $('#cr-copy', m).onclick = async (e) => {
    const code = $('#cr-url', m);
    try { await navigator.clipboard.writeText(code.textContent); e.currentTarget.innerHTML = `${icon('check', 14)} ${tr('Copié !')}`; }
    catch { getSelection().selectAllChildren(code); e.currentTarget.textContent = tr('Faites Ctrl+C'); }
  };
  $('#cr-done', m).onclick = () => {
    // L'IA ne s'est peut-être pas fait reconnaître : on la croit sur parole, sur ce poste
    store.set(`connector-refreshed:${provider}`, CONNECTOR_TOOLS_VERSION);
    B.closeModal();
    B.toast(tr('Merci ! Dites par exemple à {ai} : « Liste les documents de mon projet Bivouac ».', { ai: esc(label) }), { type: 'success', timeout: 7000 });
    if (onDone) onDone();
  };
};

// ---------------------------------------------------------------------
// « Préparer pour mon IA » (23/11, Apo) : un texte d'instructions tout prêt pour un projet, à coller dans un projet
// Claude, un projet ChatGPT ou l'espace d'une autre IA reliée au connecteur. Ensuite, toutes les conversations de cet
// espace travaillent sur ce projet Bivouac sans qu'on ait à le redire. Même texte que les raccourcis du connecteur
// (supabase/functions/bivouac-mcp/tools.js → projectBrief) : garder les deux pareils. Le texte pour l'IA reste en
// français (l'IA répond dans la langue de la personne).
// ---------------------------------------------------------------------

B.aiBrief = (p) => `Pour cette conversation, nous travaillons sur le projet BIVOUAC-TECH « ${p.name} » (identifiant ${p.id}).
Utilise le connecteur BIVOUAC-TECH sans que je te le redise : au début, lis l'Atelier IA (read_atelier) et la vue d'ensemble (get_project_overview) de ce projet, puis dis-moi en quelques lignes où on en est et ce qui m'attend.
Ensuite, à chaque question, appuie-toi sur les données à jour du projet (tâches, chemin, décisions, documents, calendrier) en les relisant au besoin, et range ce qui est structurant au bon endroit (tâches, décisions, idées). Tu n'écris que dans l'Atelier IA (et dans les salons que l'équipe a ouverts aux IA).`;

/** Où coller le texte, selon l'IA */
const BRIEF_STEPS = (name) => ({
  anthropic: [
    tr('Dans Claude : « Projets » → « Créer un projet », avec le nom de ce projet.'),
    tr('Dans le projet Claude : « Instructions du projet » → collez le texte, puis enregistrez.'),
    tr("C'est tout : chaque conversation de ce projet Claude travaille sur ce projet Bivouac."),
    tr('Plus rapide, sans projet Claude : dans une conversation, bouton « + » de la zone de saisie → BIVOUAC-TECH → « Travailler sur « {name} » ».', { name })
  ],
  openai: [
    tr('Dans ChatGPT : « Projets » → « Nouveau projet », avec le nom de ce projet.'),
    tr('Dans le projet ChatGPT : « Instructions » → collez le texte, puis enregistrez.'),
    tr('Vérifiez que le connecteur BIVOUAC-TECH est activé dans les conversations du projet.')
  ],
  other: [
    tr('Votre IA doit être reliée au connecteur BIVOUAC-TECH (Paramètres → Mes IA).'),
    tr("Collez le texte dans les instructions de l'espace, du projet ou de l'agent de votre IA, ou tout simplement au début d'une conversation."),
    tr('Si votre IA propose les raccourcis du connecteur, choisissez « Travailler sur « {name} » ».', { name })
  ]
});

B.openAiBrief = (p) => {
  const mine = B.me?.connector_providers || [];
  let ai = mine.includes('anthropic') || !mine.includes('openai') ? 'anthropic' : 'openai';
  const text = B.aiBrief(p);
  const m = B.modal(`
    <h2>${icon('spark', 18)} ${tr('Préparer pour mon IA')}</h2>
    <p class="muted">${tr('Un texte tout prêt pour que votre IA travaille sur « {name} » sans que vous ayez à le redire. Il lui demande de relire le projet à jour à chaque conversation : rien à refaire quand le projet avance.', { name: `<span translate="no">${esc(p.name)}</span>` })}</p>
    <div class="brief-ais" role="radiogroup" aria-label="${esc(tr('Mon IA'))}">
      ${[['anthropic', 'Claude'], ['openai', 'ChatGPT'], ['other', tr('Autre IA')]].map(([v, l]) => `<label class="check brief-ai">
        <input type="radio" name="brief-ai" value="${v}" ${v === ai ? 'checked' : ''} />
        ${v === 'other' ? '' : aiAvatar(v, 22)} <span>${l}</span></label>`).join('')}
    </div>
    <textarea class="brief-text" readonly rows="6" translate="no">${esc(text)}</textarea>
    <div class="actions"><button type="button" class="btn primary" id="brief-copy">${icon('copy', 15)} ${tr('Copier le texte')}</button></div>
    <ol class="brief-steps"></ol>
    <p class="muted small">${tr('Pas encore relié ?')} <button type="button" class="link small" id="brief-connect">${tr('Brancher mon IA')}</button></p>
    <div class="actions"><span class="spacer"></span><button type="button" class="btn" data-close>${tr('Fermer')}</button></div>`, { wide: true });
  const paint = () => { $('.brief-steps', m).innerHTML = BRIEF_STEPS(p.name)[ai].map((s) => `<li>${esc(s)}</li>`).join(''); };
  $$('[name="brief-ai"]', m).forEach((r) => (r.onchange = () => { ai = r.value; paint(); }));
  $('#brief-copy', m).onclick = async (e) => {
    const btn = e.currentTarget;
    try { await navigator.clipboard.writeText(text); btn.innerHTML = `${icon('check', 15)} ${tr('Copié !')}`; } catch { $('.brief-text', m).select(); }
  };
  $('#brief-connect', m).onclick = () => { B.closeModal(); B.connectWizard(); };
  $('[data-close]', m).onclick = () => B.closeModal();
  paint();
};
