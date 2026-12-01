// =====================================================================
// reunions.js — transcription et compte rendu des réunions enregistrées (v0.9.2, 30/11, Apo)
//
// L'enregistrement (voice.js) range chaque réunion dans son dossier : Documents → « Salon <nom> » → « Réunions » →
// « 2026-11-30 14h05 », avec le son mélangé et UNE PISTE PAR PERSONNE (folders.meeting, migration 055).
// Dans ce dossier, Documents affiche une barre (B.renderMeetingBar) :
//   - « Transcrire » (app Windows seulement) : Whisper large-v3-turbo tourne SUR LE PC (whisper.js, processus principal).
//     Chaque piste est décodée ici (16 kHz, mono), transcrite à part, puis les phrases sont remises dans l'ordre avec le
//     nom de la personne : document « Transcription.md » dans le dossier + message dans le salon. Le son ne sort pas du PC.
//   - « Résumer » : l'IA de la personne (clé API : tout de suite ; abonnement : son application s'ouvre avec la demande,
//     connecteur) écrit « Compte rendu.md » : résumé, points clés, décisions et tâches PROPOSÉES (rien n'est créé tout seul).
// Le modèle (≈ 550 Mo) se télécharge en arrière-plan au premier lancement de l'app Windows : bandeau #whisper-dl.
// Les sons sont supprimés au bout de 90 jours (tâche de nuit, migration 055) ; transcription et compte rendu restent.
// =====================================================================

(() => {
  const TRANSCRIPT = () => `${tr('Transcription')}.md`;
  const MINUTES = () => `${tr('Compte rendu')}.md`;
  const jobs = new Map(); // dossier → { pct, step, total, id } : transcription en cours (survit aux changements de page)
  let whisper = { available: false, ready: false, phase: 'idle' };
  const isWin = () => !window.BIVOUAC_WEB && Boolean(window.bivouac?.whisperStatus);

  /** Ouvre Documents sur le dossier d'une réunion */
  B.openMeetingFolder = (pid, folderId) => {
    store.set('docs-folder:' + pid, folderId);
    location.hash = `#/p/${pid}/documents`;
  };

  const meetingDate = (m) => new Date(m.started_at || Date.now());
  const longWhen = (m) => meetingDate(m).toLocaleString(B.locale(), { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  const clock = (ms, m) => new Date(meetingDate(m).getTime() + ms).toLocaleTimeString(B.locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  // ---------------------------------------------------------------------
  // Le modèle : bandeau de téléchargement (app Windows)
  // ---------------------------------------------------------------------
  function paintBanner() {
    let el = document.getElementById('whisper-dl');
    const show = whisper.phase === 'downloading' || whisper.phase === 'nospace';
    if (!show) { el?.remove(); return; }
    if (!el) {
      el = h('<div id="whisper-dl" class="whisper-dl" role="status"></div>');
      document.body.appendChild(el);
      el.addEventListener('click', (e) => {
        if (e.target.closest('[data-wdl-later]')) window.bivouac.whisperPause();
      });
    }
    const pct = whisper.total ? Math.min(100, Math.floor((whisper.done / whisper.total) * 100)) : 0;
    el.innerHTML = whisper.phase === 'nospace'
      ? `${icon('mic', 16)}<span>${tr('Pas assez de place sur le disque pour la transcription des réunions ({size} nécessaires).', { size: fmtSize(whisper.total) })}</span>`
      : `${icon('mic', 16)}<span>${tr('Préparation de la transcription des réunions ({size}) : {pct} %', { size: fmtSize(whisper.total), pct })}</span>
         <span class="wdl-bar" aria-hidden="true"><i style="width:${pct}%"></i></span>
         <button type="button" class="link small" data-wdl-later>${tr('Plus tard')}</button>`;
  }

  if (isWin()) {
    window.bivouac.onWhisperState((s) => {
      const was = whisper.phase;
      whisper = s;
      paintBanner();
      if (was === 'downloading' && s.phase === 'ready') B.toast(tr('La transcription des réunions est prête sur ce PC.'), { type: 'success', timeout: 6000 });
      B.emit('whisper');
    });
    window.bivouac.onWhisperProgress(({ id, pct }) => {
      for (const j of jobs.values()) if (j.id === id) { j.pct = pct; B.emit('whisper'); }
    });
    window.bivouac.whisperStatus().then((s) => { whisper = s; paintBanner(); B.emit('whisper'); }).catch(() => {});
  }

  // ---------------------------------------------------------------------
  // Paramètres → Aide et application → « Transcription des réunions » (0.9.3, Apo) : où en est le modèle,
  // le (re)télécharger, le mettre en pause, chercher une nouvelle version, le supprimer pour libérer la place.
  // ---------------------------------------------------------------------
  B.renderWhisperSettings = (box) => {
    if (!box) return;
    if (!isWin()) {
      box.innerHTML = `<p class="muted">${tr('La transcription des réunions se fait dans l’app Windows, sur le PC : le son ne quitte pas l’ordinateur. Sur le web et au téléphone, les réunions s’enregistrent mais ne se transcrivent pas.')}</p>`;
      return;
    }
    const paint = () => {
      if (!box.isConnected) return;
      const w = whisper;
      const pct = w.total ? Math.min(100, Math.floor((w.done / w.total) * 100)) : 0;
      const busy = w.phase === 'downloading' || w.phase === 'checking';
      let line;
      if (!w.available) line = tr('Pas installée dans cette version de l’app : mettez l’app à jour.');
      else if (w.phase === 'downloading') line = tr('Téléchargement du modèle : {pct} % ({size}).', { pct, size: fmtSize(w.total) });
      else if (w.phase === 'checking') line = tr('Vérification du modèle…');
      else if (w.ready) line = tr('Prête sur ce PC : modèle {model}, {size}.', { model: w.model, size: fmtSize(w.bytes || 0) });
      else if (w.phase === 'nospace') line = tr('Pas assez de place sur le disque ({size} nécessaires).', { size: fmtSize(w.total) });
      else if (w.phase === 'paused') line = tr('Téléchargement en pause ({pct} %).', { pct });
      else if (w.phase === 'error') line = tr('Le téléchargement a échoué : {err}', { err: w.error || '' });
      else line = tr('Modèle pas téléchargé (environ 550 Mo).');
      box.innerHTML = `<p class="muted">${tr('Whisper transcrit les réunions enregistrées sur ce PC, sans rien envoyer sur Internet. Il lui faut un modèle d’environ 550 Mo, téléchargé une fois.')}</p>
        <p id="wh-state" role="status">${esc(line)}</p>
        ${w.phase === 'downloading' ? `<span class="wdl-bar" aria-hidden="true"><i style="width:${pct}%"></i></span>` : ''}
        ${w.available ? `<div class="actions">
          ${w.phase === 'downloading' ? `<button class="btn" id="wh-pause">${tr('Mettre en pause')}</button>`
            : !w.ready ? `<button class="btn primary" id="wh-get" ${busy ? 'disabled' : ''}>${icon('download', 15)} ${w.phase === 'paused' ? tr('Reprendre le téléchargement') : tr('Télécharger le modèle')}</button>`
            : `<button class="btn" id="wh-redo" ${busy ? 'disabled' : ''}>${icon('download', 15)} ${tr('Retélécharger le modèle')}</button>`}
          ${w.ready && !busy ? `<button class="btn" id="wh-check">${tr('Chercher une nouvelle version')}</button>` : ''}
          <span class="spacer"></span>
          ${(w.ready || w.phase === 'paused' || w.phase === 'error') && !busy ? `<button class="btn danger-ghost" id="wh-remove">${tr('Supprimer le modèle')}</button>` : ''}
        </div>` : ''}`;
      const act = async (fn) => { try { whisper = await fn(); paint(); paintBanner(); } catch (err) { B.toast(errText(err), { type: 'error', timeout: 8000 }); } };
      $('#wh-get', box)?.addEventListener('click', () => act(() => window.bivouac.whisperPrepare()));
      $('#wh-pause', box)?.addEventListener('click', () => act(() => window.bivouac.whisperPause()));
      $('#wh-check', box)?.addEventListener('click', () => act(() => window.bivouac.whisperCheck()));
      $('#wh-remove', box)?.addEventListener('click', async () => {
        if (!await B.confirm(tr('Supprimer le modèle de transcription de ce PC ? Il faudra le retélécharger (environ 550 Mo) pour transcrire une réunion.'), tr('Supprimer'))) return;
        act(() => window.bivouac.whisperRemove());
      });
      $('#wh-redo', box)?.addEventListener('click', async () => {
        if (!await B.confirm(tr('Effacer le modèle et le retélécharger (environ 550 Mo) ? Utile s’il semble abîmé.'), tr('Retélécharger'), false)) return;
        act(async () => { await window.bivouac.whisperRemove(); return window.bivouac.whisperPrepare(); });
      });
    };
    paint();
    const off = B.on('whisper', paint);
    B.onLeave(off);
    window.bivouac.whisperStatus().then((s) => { whisper = s; paint(); }).catch(() => {});
  };

  // ---------------------------------------------------------------------
  // La barre d'une réunion, en tête de son dossier dans Documents
  // ---------------------------------------------------------------------
  /** box : élément à remplir ; folder : la ligne de folders (avec meeting) ; files : les documents du dossier */
  B.renderMeetingBar = (box, p, folder, files) => {
    const m = folder.meeting || {};
    const tracks = (m.tracks || []).filter((t) => files.some((f) => f.id === t.file));
    const transcript = files.find((f) => f.id === m.transcript) || files.find((f) => f.name === TRANSCRIPT());
    const minutes = files.find((f) => f.id === m.summary) || files.find((f) => f.name === MINUTES());
    const job = jobs.get(folder.id);
    const people = [...new Set((m.tracks || []).map((t) => t.name))];
    const old = Date.now() - meetingDate(m).getTime();
    const left = Math.max(0, 90 - Math.floor(old / 86400000));
    const why = !tracks.length ? tr('Les fichiers son de cette réunion ne sont plus là (supprimés au bout de 90 jours, ou déplacés).')
      : !isWin() ? tr('La transcription se fait dans l’app Windows (le son reste sur le PC).') : '';
    box.innerHTML = `
      <div class="meeting-bar">
        <div class="mb-text">
          <strong>${icon('mic', 16)} ${tr('Réunion du {date}', { date: esc(longWhen(m)) })}</strong>
          <span class="muted small">${[m.seconds ? tr('Durée : {d}', { d: B.fmtDuration(m.seconds) }) : '',
            people.length ? tr('Participants : {names}', { names: `<span translate="no">${people.map(esc).join(', ')}</span>` }) : '',
            tracks.length ? (left > 0 ? tr('Sons gardés encore {n} jours', { n: left }) : tr('Sons supprimés cette nuit')) : ''].filter(Boolean).join(' · ')}</span>
          ${job ? `<span class="mb-progress" role="status"><span class="wdl-bar"><i style="width:${Math.round(((job.step + (job.pct || 0) / 100) / job.total) * 100)}%"></i></span>
            <span class="small">${esc(job.label)}</span></span>` : why ? `<span class="muted small">${why}</span>` : ''}
        </div>
        <div class="mb-actions">
          ${job ? `<button type="button" class="btn small" data-mb-stop>${tr('Arrêter')}</button>`
            : tracks.length && isWin() ? `<button type="button" class="btn small ${transcript ? '' : 'primary'}" data-mb-transcribe>${icon('file', 15)} ${transcript ? tr('Refaire la transcription') : tr('Transcrire')}</button>` : ''}
          ${transcript && !job ? `<button type="button" class="btn small ${minutes ? '' : 'primary'}" data-mb-sum>${icon('spark', 15)} ${minutes ? tr('Refaire le compte rendu') : tr('Résumer')}</button>` : ''}
        </div>
      </div>`;
    $('[data-mb-transcribe]', box)?.addEventListener('click', () => askTranscribe(p, folder, files, tracks, transcript));
    $('[data-mb-sum]', box)?.addEventListener('click', () => summarize(p, folder, transcript, minutes));
    $('[data-mb-stop]', box)?.addEventListener('click', () => { const j = jobs.get(folder.id); if (j) { j.stopped = true; window.bivouac.whisperCancel(j.id); } });
  };

  // ---------------------------------------------------------------------
  // Transcrire
  // ---------------------------------------------------------------------
  /** Estimation (très variable) du temps de calcul pour `seconds` de réunion sur ce PC, en minutes */
  const estimate = (seconds, cpus) => {
    const k = 8 / Math.max(2, Math.min(cpus || 4, 16)); // sur 8 cœurs : ≈ 0,2 à 0,6 fois la durée de la réunion
    return [Math.max(1, Math.round((seconds / 60) * 0.2 * k)), Math.max(2, Math.round((seconds / 60) * 0.6 * k))];
  };

  async function askTranscribe(p, folder, files, tracks, transcript) {
    whisper = await window.bivouac.whisperStatus().catch(() => whisper);
    if (!whisper.available) return B.toast(tr('La transcription n’est pas installée dans cette version de l’app. Mettez l’app à jour.'), { type: 'error', timeout: 8000 });
    if (!whisper.ready) {
      if (whisper.phase === 'downloading') return B.toast(tr('Le modèle de transcription se télécharge encore ({pct} %). Réessayez quand il sera prêt.', { pct: whisper.total ? Math.floor((whisper.done / whisper.total) * 100) : 0 }), { timeout: 7000 });
      const go = await B.confirm(tr('Le modèle de transcription (environ 550 Mo) n’est pas encore sur ce PC. Le télécharger maintenant, en arrière-plan ?'), tr('Télécharger'), false);
      if (go) window.bivouac.whisperPrepare();
      return;
    }
    const m = folder.meeting || {};
    const [lo, hi] = estimate(m.seconds || 0, whisper.cpus);
    const weak = (whisper.ramGb || 8) < 8;
    const md = B.modal(`<h2>${icon('mic', 18)} ${tr('Transcrire la réunion sur ce PC')}</h2>
      <p>${tr('Whisper va écouter les {n} pistes (une par personne) et écrire qui a dit quoi. Le son ne quitte pas ce PC : seul le texte part dans le dossier de la réunion.', { n: tracks.length })}</p>
      <ul class="mb-warn">
        <li>${tr('<strong>C’est long</strong> : pour {d} de réunion, comptez environ <strong>{lo} à {hi} min</strong> sur ce PC ({cpus} cœurs, {ram} Go de mémoire). C’est une estimation : ça dépend beaucoup du processeur.', { d: B.fmtDuration(m.seconds || 0), lo, hi, cpus: whisper.cpus, ram: whisper.ramGb })}</li>
        <li>${tr('Le processeur va tourner à fond (ventilateur, batterie). Branchez un PC portable et <strong>laissez-le allumé</strong> jusqu’à la fin.')}</li>
        <li>${tr('Vous pouvez continuer à utiliser Bivouac pendant ce temps ; l’avancement reste affiché dans ce dossier.')}</li>
        ${weak ? `<li><strong>${tr('Ce PC a peu de mémoire ({ram} Go) : la transcription risque d’être très lente.', { ram: whisper.ramGb })}</strong></li>` : ''}
        ${transcript ? `<li>${tr('La transcription actuelle sera remplacée (l’ancienne reste dans « Versions »).')}</li>` : ''}
      </ul>
      <div class="actions"><button class="btn" data-close>${tr('Annuler')}</button><button class="btn primary" data-go>${tr('Lancer la transcription')}</button></div>`);
    $('[data-close]', md).onclick = B.closeModal;
    $('[data-go]', md).onclick = () => { B.closeModal(); transcribe(p, folder, files, tracks, transcript).catch(B.error); };
  }

  /** Décode un son (webm, ogg, m4a…) en WAV 16 kHz mono 16 bits, ce que Whisper attend */
  async function toWav(blob) {
    const ctx = new AudioContext({ sampleRate: 16000 });
    try {
      const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
      const n = buf.length, chans = [];
      for (let c = 0; c < buf.numberOfChannels; c++) chans.push(buf.getChannelData(c));
      const out = new ArrayBuffer(44 + n * 2), v = new DataView(out);
      const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
      str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
      v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
      str(36, 'data'); v.setUint32(40, n * 2, true);
      for (let i = 0, o = 44; i < n; i++, o += 2) {
        let s = 0;
        for (const ch of chans) s += ch[i];
        s = Math.max(-1, Math.min(1, s / chans.length));
        v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      }
      return out;
    } finally { ctx.close().catch(() => {}); }
  }

  /** Les phrases de toutes les pistes, dans l'ordre, regroupées par personne → Markdown */
  B.meetingTranscriptMd = (m, channelName, perTrack) => {
    const all = perTrack.flatMap(({ track, segs }) => segs.map((s) => ({ who: track.name, at: Math.round((track.offset || 0) * 1000 + s.from), end: Math.round((track.offset || 0) * 1000 + s.to), text: s.text })))
      .sort((a, b) => a.at - b.at || a.who.localeCompare(b.who));
    const paras = [];
    for (const s of all) {
      const last = paras[paras.length - 1];
      if (last && last.who === s.who && s.at - last.end < 4000 && last.text.length < 900) { last.text += ' ' + s.text; last.end = s.end; }
      else paras.push({ ...s });
    }
    const people = [...new Set(perTrack.map((t) => t.track.name))];
    const head = [
      `# ${tr('Transcription · Réunion du {date}', { date: longWhen(m) })}`,
      '',
      [channelName ? tr('Salon : #{name}', { name: channelName }) : '', m.seconds ? tr('Durée : {d}', { d: B.fmtDuration(m.seconds) }) : '',
        tr('Participants : {names}', { names: people.join(', ') })].filter(Boolean).join(' · '),
      '',
      `_${tr('Transcription automatique faite sur le PC de {name} (Whisper large-v3-turbo), le {date}. Des erreurs sont possibles, surtout sur les noms.', { name: B.me.display_name, date: new Date().toLocaleDateString(B.locale()) })}_`,
      ''
    ];
    const body = paras.length ? paras.map((p) => `**${clock(p.at, m)} · ${p.who}** : ${p.text.replace(/\s+/g, ' ').trim()}`).join('\n\n')
      : `_${tr('Personne n’a été entendu sur les pistes de cette réunion.')}_`;
    return head.join('\n') + '\n' + body + '\n';
  };

  async function transcribe(p, folder, files, tracks, transcript) {
    if (jobs.has(folder.id)) return;
    const m = folder.meeting || {};
    const job = { id: `${folder.id}-${Date.now()}`, step: 0, total: tracks.length, pct: 0, label: '' };
    jobs.set(folder.id, job);
    const say = (label) => { job.label = label; B.emit('whisper'); };
    try {
      // Les mots à reconnaître : prénoms de l'équipe et nom du projet (évite « Amorie » ou « Bivouaque »)
      const words = [...new Set([...B.projectMembers(p.id).map((x) => x.display_name), ...tracks.map((t) => t.name), p.name, 'Bivouac'])].filter(Boolean).join(', ');
      const perTrack = [];
      for (const [i, t] of tracks.entries()) {
        if (job.stopped) throw new Error('cancelled');
        job.step = i; job.pct = 0;
        const f = files.find((x) => x.id === t.file);
        say(tr('Piste de {name} ({i}/{n}) : préparation du son…', { name: t.name, i: i + 1, n: tracks.length }));
        const res = await fetch(await B.fileUrl(f.path));
        if (!res.ok) throw new Error(tr('Piste de {name} introuvable.', { name: t.name }));
        const wav = await toWav(await res.blob());
        say(tr('Piste de {name} ({i}/{n}) : transcription…', { name: t.name, i: i + 1, n: tracks.length }));
        const segs = await window.bivouac.whisperTranscribe(job.id, { wav, lang: B.lang === 'en' ? 'en' : 'fr', prompt: words });
        perTrack.push({ track: t, segs });
      }
      job.step = tracks.length; job.pct = 0;
      say(tr('Envoi de la transcription…'));
      const channel = B.channels?.get?.(m.channel) || (await B.sb.from('channels').select('id, name, kind').eq('id', m.channel).maybeSingle()).data;
      const md = B.meetingTranscriptMd(m, channel?.kind === 'ai' ? tr('Atelier IA') : channel?.name, perTrack);
      const blob = new File([md], TRANSCRIPT(), { type: 'text/markdown' });
      const saved = transcript ? (await B.saveFileVersion(transcript, blob), transcript) : await B.uploadFile(p.id, blob, null, folder.id);
      await B.sb.rpc('set_meeting_info', { p_folder: folder.id, p_info: { transcript: saved.id } });
      if (channel) await announce(channel.id, `📝 ${tr('Transcription de la réunion du {date} prête : Documents → dossier du salon → Réunions.', { date: longWhen(m) })}`);
      B.toast(tr('Transcription terminée.'), { type: 'success', timeout: 8000, actions: [[tr('Ouvrir le dossier'), '', () => B.openMeetingFolder(p.id, folder.id)]] });
      B.pcNotify?.(tr('Transcription terminée'), tr('Réunion du {date}', { date: longWhen(m) }), false, `#/p/${p.id}/documents`, { group: B.notifyGroup?.(p.id), tag: 'transcription-' + folder.id });
    } catch (err) {
      if (String(err?.message || err).includes('cancelled')) B.toast(tr('Transcription arrêtée.'), { timeout: 5000 });
      else { B.error(err); }
    } finally {
      jobs.delete(folder.id);
      B.emit('whisper');
      B.emit('docs-changed', p.id);
    }
  }

  async function announce(channelId, content) {
    const { data, error } = await B.sb.from('messages').insert({ channel_id: channelId, content }).select().single();
    if (!error) B.sendPush('message', data.id);
  }

  // ---------------------------------------------------------------------
  // Résumer : le compte rendu, par l'IA de la personne
  // ---------------------------------------------------------------------
  async function summarize(p, folder, transcript, minutes) {
    const m = folder.meeting || {};
    const mine = B.teamAis(p.id).filter((a) => a.mine && ((a.api && B.hasProvider(a.provider)) || a.connector));
    if (!mine.length) return B.toast(tr('Branchez d’abord votre IA (Paramètres → Mes IA) : c’est elle qui écrit le compte rendu.'), { type: 'error', timeout: 8000 });
    const path = await folderPath(p.id, folder.id);
    const md = B.modal(`<h2>${icon('spark', 18)} ${tr('Compte rendu de la réunion')}</h2>
      <p class="muted small">${tr('Votre IA lit la transcription et écrit « Compte rendu » dans le dossier de la réunion : résumé, points clés, décisions et tâches proposées. Rien n’est créé tout seul : c’est à l’équipe de les valider.')}</p>
      <div class="ai-pick-list">${mine.map((a, i) => `<button type="button" class="ai-pick" data-i="${i}">
        ${aiAvatar(a.provider, 34, a.owner)}<span><strong translate="no">${esc(aiName(a.provider, a.owner))}</strong>
        <small>${a.api && B.hasProvider(a.provider) ? tr('votre clé : le compte rendu arrive tout de suite') : tr('votre abonnement : son application s’ouvre avec la demande')}</small></span></button>`).join('')}</div>
      ${minutes ? `<p class="muted small">${tr('Le compte rendu actuel sera remplacé (l’ancien reste dans « Versions »).')}</p>` : ''}
      <div class="actions"><button type="button" class="btn" data-close>${tr('Annuler')}</button></div>`);
    $('[data-close]', md).onclick = B.closeModal;
    $$('.ai-pick', md).forEach((b) => (b.onclick = () => {
      const a = mine[Number(b.dataset.i)];
      B.closeModal();
      if (!(a.api && B.hasProvider(a.provider))) {
        // Dans le clic (sinon le navigateur bloque l'ouverture) : l'IA de l'abonnement, avec la demande écrite
        const ask = tr('Avec le connecteur BIVOUAC-TECH, dans le projet « {project} » : lis le document {id} (read_document, c’est la transcription d’une réunion), puis rédige son compte rendu en Markdown avec « Résumé », « Points clés », « Décisions proposées », « Tâches proposées » (tâche — qui — pour quand) et « Questions ouvertes ». N’invente rien. Enregistre-le avec send_document : nom « {name} », folder « {folder} », where « documents ». Ne crée ni tâche ni décision : l’équipe validera.',
          { project: p.name, id: transcript.id, name: MINUTES(), folder: path });
        navigator.clipboard?.writeText(ask).catch(() => {});
        window.bivouac.openAssistant(a.provider, ask).catch(console.warn);
        return B.toast(tr('{ai} s’ouvre avec la demande (aussi copiée : collez-la si besoin). Le compte rendu arrivera dans le dossier de la réunion.', { ai: PROVIDERS[a.provider].label }), { timeout: 8000 });
      }
      (async () => {
        try {
          B.toast(tr('{ai} écrit le compte rendu…', { ai: PROVIDERS[a.provider].label }), { timeout: 5000 });
          const res = await fetch(await B.fileUrl(transcript.path));
          const text = await res.text();
          const people = [...new Set((m.tracks || []).map((t) => t.name))].join(', ');
          const out = await window.bivouac.minutes({ provider: a.provider, model: await B.modelFor(a.provider), lang: B.lang,
            meeting: `${longWhen(m)}, ${tr('participants : {names}', { names: people })}`, transcript: text });
          const doc = `# ${tr('Compte rendu · Réunion du {date}', { date: longWhen(m) })}\n\n_${tr('Rédigé par {ai} à partir de la transcription automatique. Décisions et tâches : des propositions, à valider par l’équipe.', { ai: aiName(a.provider, B.me) })}_\n\n${out.trim()}\n`;
          const blob = new File([doc], MINUTES(), { type: 'text/markdown' });
          const saved = minutes ? (await B.saveFileVersion(minutes, blob), minutes) : await B.uploadFile(p.id, blob, null, folder.id);
          await B.sb.rpc('set_meeting_info', { p_folder: folder.id, p_info: { summary: saved.id } });
          if (m.channel) await announce(m.channel, `🧾 ${tr('Compte rendu de la réunion du {date} prêt : Documents → dossier du salon → Réunions.', { date: longWhen(m) })}`);
          B.toast(tr('Compte rendu enregistré dans le dossier de la réunion.'), { type: 'success', timeout: 7000 });
          B.emit('docs-changed', p.id);
        } catch (err) { B.error(err); }
      })();
    }));
  }

  /** Chemin lisible d'un dossier, pour le connecteur : « Salon général/Réunions/2026-11-30 14h05 » */
  async function folderPath(pid, id) {
    const { data } = await B.sb.from('folders').select('id, parent_id, name').eq('project_id', pid);
    const out = [];
    let d = (data || []).find((x) => x.id === id);
    while (d) { out.unshift(d.name); d = (data || []).find((x) => x.id === d.parent_id); }
    return out.join('/');
  }
})();
