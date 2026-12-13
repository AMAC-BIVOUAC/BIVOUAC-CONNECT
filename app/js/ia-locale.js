// =====================================================================
// ia-locale.js (fenêtre) — IA installées sur le PC (v0.9.19, Apo) : app Windows seulement.
//  • Texte (LM Studio, Ollama, Jan, llama.cpp…) = fournisseur `local` : carte dans Paramètres → Mes IA → Avancé,
//    avec « Chercher sur mon PC ». Ensuite elle marche comme une IA à clé API (« @locale … » dans l'Atelier, résumés,
//    compte rendu de réunion), gratuitement et sans que rien ne quitte le PC.
//  • Images (ComfyUI) : réglages ici (adresse, modèle d'image, workflow personnel facultatif), bouton
//    « Créer une image » dans l'Atelier IA (mode avancé) : l'image rejoint les pièces jointes du message.
// Réglages ComfyUI dans store 'comfy' (adresse, modèle, workflow) : rien de secret, rien sur le serveur.
// =====================================================================

B.localAiAvailable = () => !window.BIVOUAC_WEB && typeof window.bivouac?.localScan === 'function';

B.comfySettings = () => ({ url: '', ckpt: '', workflow: '', size: 1024, ...(store.get('comfy') || {}) });
B.comfyReady = () => {
  const c = B.comfySettings();
  return B.localAiAvailable() && Boolean(c.url && (c.ckpt || c.workflow));
};

/** Carte « IA sur mon PC » (fournisseur local) dans la liste des IA à clé de Paramètres */
B.localProviderCardHtml = (p) => {
  const url = store.get('local:url') || '';
  return `
    <div class="provider local-ai" data-p="${p.id}">
      <div class="provider-head">${aiAvatar(p.id, 30)}<strong>${tr('IA sur mon PC')}</strong>
        <span class="muted small">LM Studio, Ollama, Jan, llama.cpp…</span>
        <span class="state ${p.hasKey ? 'ok' : ''}">${p.hasKey ? tr('Branchée') : tr('Non branchée')}</span></div>
      ${p.hasKey ? `<div class="form-row"><div><label>${tr('Modèle utilisé')}</label><select class="model"><option>${tr('Chargement…')}</option></select>
        <p class="muted small model-hint">${tr('Gratuit, et rien ne quitte votre PC. Il doit être allumé, avec le logiciel lancé, pour que votre IA réponde (aussi aux demandes de vos coéquipiers).')}</p></div></div>` : ''}
      <div class="row">
        <input type="text" class="key" inputmode="url" spellcheck="false" value="${esc(url)}" placeholder="http://localhost:1234" aria-label="${tr('Adresse du serveur local')}" />
        <button class="btn small primary save">${tr('Enregistrer')}</button>
        ${p.hasKey ? `<button class="btn small danger-ghost del">${tr('Retirer')}</button>` : ''}
      </div>
      <div class="row"><button type="button" class="btn small local-scan">${icon('search', 14)} ${tr('Chercher sur mon PC')}</button></div>
      <div class="local-found"></div>
      <button class="link small help" data-url="${esc(p.keyHelp)}">${tr('Activer le serveur de LM Studio ou d’Ollama')}</button>
    </div>`;
};

/** Carte « Images sur mon PC (ComfyUI) » */
B.comfyCardHtml = () => {
  if (!B.localAiAvailable()) return '';
  const c = B.comfySettings();
  return `
    <div class="provider comfy-card" data-comfy>
      <div class="provider-head"><span class="avatar ai comfy-tile" role="img" aria-label="ComfyUI">${icon('image', 17)}</span>
        <strong>${tr('Images sur mon PC')}</strong><span class="muted small">ComfyUI</span>
        <span class="state ${B.comfyReady() ? 'ok' : ''}">${B.comfyReady() ? tr('Branchée') : tr('Non branchée')}</span></div>
      <div class="row">
        <input type="text" class="comfy-url" inputmode="url" spellcheck="false" value="${esc(c.url)}" placeholder="http://localhost:8188" aria-label="${tr('Adresse de ComfyUI')}" />
        <button class="btn small primary comfy-save">${tr('Enregistrer')}</button>
        ${c.url ? `<button class="btn small danger-ghost comfy-del">${tr('Retirer')}</button>` : ''}
      </div>
      ${c.url ? `
        <div class="form-row"><div><label for="comfy-ckpt">${tr('Modèle d’image')}</label>
          <select id="comfy-ckpt" class="comfy-ckpt"><option>${tr('Chargement…')}</option></select></div></div>
        <details class="comfy-wf-box" ${c.workflow ? 'open' : ''}>
          <summary>${tr('Workflow personnel (facultatif)')}</summary>
          <label for="comfy-wf">${tr('Collez le JSON exporté par ComfyUI avec « Export (API) », avec %prompt% à la place du texte à dessiner.')}</label>
          <textarea id="comfy-wf" class="comfy-wf" rows="5" spellcheck="false">${esc(c.workflow)}</textarea>
          <div class="row"><button type="button" class="btn small comfy-wf-save">${tr('Enregistrer le workflow')}</button></div>
        </details>` : ''}
      <p class="msg comfy-msg"></p>
    </div>`;
};

/** Branche les deux cartes (appelé par Paramètres après l'affichage) */
B.bindLocalAiCards = (view, rerender) => {
  const card = $('.provider.local-ai', view);
  if (card) {
    const found = $('.local-found', card);
    $('.local-scan', card).onclick = async () => {
      found.textContent = tr('Recherche sur ce PC…');
      try {
        const r = await window.bivouac.localScan();
        if (r.comfy && !B.comfySettings().url) found.dataset.comfy = r.comfy;
        if (!r.text.length) {
          found.innerHTML = `<p class="muted small">${tr('Aucune IA trouvée. Lancez LM Studio (onglet Developer → Start Server) ou Ollama, puis réessayez. Autre logiciel : tapez son adresse ci-dessus.')}</p>`;
        } else {
          found.innerHTML = r.text.map((s) => `
            <div class="local-hit"><span><strong>${esc(s.name)}</strong> · ${esc(s.url)}
              <span class="muted small">${s.models.length ? esc(tr(s.models.length > 1 ? '{n} modèles' : '{n} modèle', { n: s.models.length })) : esc(tr('aucun modèle chargé'))}</span></span>
              <button type="button" class="btn tiny" data-use="${esc(s.url)}">${tr('Utiliser')}</button></div>`).join('');
          $$('[data-use]', found).forEach((b) => { b.onclick = () => { $('.key', card).value = b.dataset.use; $('.save', card).click(); }; });
        }
        if (found.dataset.comfy) {
          const hint = h(`<p class="muted small">${tr('ComfyUI répond aussi sur {url}.', { url: esc(found.dataset.comfy) })} <button type="button" class="link small">${tr('L’utiliser pour les images')}</button></p>`);
          $('button', hint).onclick = () => { store.set('comfy', { ...B.comfySettings(), url: found.dataset.comfy }); rerender(); };
          found.appendChild(hint);
        }
      } catch (err) { found.textContent = errText(err); }
    };
  }

  const cc = $('[data-comfy]', view);
  if (!cc) return;
  const msg = $('.comfy-msg', cc);
  const save = (patch) => store.set('comfy', { ...B.comfySettings(), ...patch });
  $('.comfy-save', cc).onclick = async () => {
    const url = $('.comfy-url', cc).value.trim();
    if (!url) return;
    msg.textContent = tr('Vérification…');
    try {
      const list = await window.bivouac.comfyModels(url);
      save({ url, ckpt: list.includes(B.comfySettings().ckpt) ? B.comfySettings().ckpt : (list[0] || '') });
      rerender();
    } catch (err) { msg.textContent = tr('ComfyUI ne répond pas : {err}', { err: errText(err) }); }
  };
  $('.comfy-del', cc)?.addEventListener('click', () => { store.set('comfy', null); rerender(); });
  const sel = $('.comfy-ckpt', cc);
  if (sel) {
    window.bivouac.comfyModels(B.comfySettings().url).then((list) => {
      const cur = B.comfySettings().ckpt;
      sel.innerHTML = list.length
        ? list.map((m) => `<option value="${esc(m)}" ${m === cur ? 'selected' : ''}>${esc(m)}</option>`).join('')
        : `<option value="">${esc(tr('Aucun modèle dans ComfyUI'))}</option>`;
      if (list.length && !list.includes(cur)) save({ ckpt: list[0] });
      sel.onchange = () => save({ ckpt: sel.value });
    }).catch((err) => { sel.innerHTML = `<option value="">${esc(errText(err))}</option>`; });
  }
  $('.comfy-wf-save', cc)?.addEventListener('click', () => {
    const wf = $('.comfy-wf', cc).value.trim();
    if (wf) {
      try {
        const o = JSON.parse(wf);
        if (!o || typeof o !== 'object' || Array.isArray(o) || o.nodes) throw new Error(tr('Ce workflow n’est pas au format API : dans ComfyUI, utilisez « Export (API) ».'));
        if (!wf.includes('%prompt%')) throw new Error(tr('Le workflow doit contenir %prompt% à l’endroit du texte à dessiner.'));
      } catch (err) { msg.textContent = errText(err); return; }
    }
    save({ workflow: wf });
    msg.textContent = wf ? tr('Workflow enregistré.') : tr('Workflow retiré : le workflow standard sera utilisé.');
  });
};

/**
 * Fenêtre « Créer une image » (Atelier IA) : décrire, choisir la taille, ComfyUI dessine sur le PC.
 * onFile(File) reçoit l'image (elle rejoint les pièces jointes du message, qu'on envoie ensuite comme d'habitude).
 */
B.openImageMaker = ({ onFile, initial = '' } = {}) => {
  const c = B.comfySettings();
  const m = B.modal(`
    <h2>${icon('image', 18)} ${tr('Créer une image')}</h2>
    <p class="muted small">${tr('ComfyUI la dessine sur votre PC ({model}) : gratuit, rien ne part sur Internet.', { model: esc(c.workflow ? tr('workflow personnel') : c.ckpt) })}</p>
    <label for="im-prompt">${tr('Décrivez l’image')}</label>
    <textarea id="im-prompt" rows="3" maxlength="2000" placeholder="${tr('ex. une tente au pied d’une montagne, au lever du soleil, style aquarelle')}">${esc(initial)}</textarea>
    <label for="im-neg">${tr('À éviter (facultatif)')}</label>
    <input id="im-neg" maxlength="1000" placeholder="${tr('ex. texte, flou')}" />
    ${c.workflow ? '' : `<label for="im-size">${tr('Taille')}</label>
    <select id="im-size">${[512, 768, 1024].map((s) => `<option value="${s}" ${Number(c.size) === s ? 'selected' : ''}>${s} × ${s}</option>`).join('')}</select>`}
    <div class="im-result"></div>
    <p class="msg" id="im-msg"></p>
    <div class="actions"><button class="btn" data-close>${tr('Fermer')}</button>
      <button class="btn primary" id="im-go">${tr('Créer')}</button></div>`);
  let file = null;
  let url = null;
  const free = () => { if (url) URL.revokeObjectURL(url); url = null; };
  $('[data-close]', m).onclick = () => { free(); B.closeModal(); };
  const go = $('#im-go', m);
  go.onclick = async () => {
    if (file) { onFile?.(file); free(); B.closeModal(); return; } // 2e clic : « Joindre au message »
    const prompt = $('#im-prompt', m).value.trim();
    if (!prompt) { $('#im-prompt', m).focus(); return; }
    const size = Number($('#im-size', m)?.value) || c.size;
    if (!c.workflow) store.set('comfy', { ...B.comfySettings(), size });
    go.disabled = true;
    $('#im-msg', m).textContent = tr('ComfyUI dessine… (de quelques secondes à quelques minutes selon votre PC)');
    try {
      const out = await window.bivouac.comfyGenerate({ url: c.url, ckpt: c.ckpt, workflow: c.workflow, prompt, negative: $('#im-neg', m).value, size });
      const ext = out.mime === 'image/webp' ? 'webp' : out.mime === 'image/jpeg' ? 'jpg' : 'png';
      const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
      file = new File([out.bytes], `image-comfyui-${stamp}.${ext}`, { type: out.mime });
      free(); url = URL.createObjectURL(file);
      $('.im-result', m).innerHTML = `<img class="im-preview" src="${url}" alt="${esc(prompt)}" />`;
      $('#im-msg', m).textContent = '';
      go.textContent = tr('Joindre au message');
      const again = h(`<button class="btn" id="im-again">${tr('Recommencer')}</button>`);
      again.onclick = () => { file = null; free(); $('.im-result', m).innerHTML = ''; go.textContent = tr('Créer'); again.remove(); go.click(); };
      go.before(again);
    } catch (err) {
      $('#im-msg', m).textContent = errText(err);
    } finally { go.disabled = false; }
  };
  return m;
};
