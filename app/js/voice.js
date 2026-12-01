// =====================================================================
// voice.js — le vocal façon Discord, en pair-à-pair (WebRTC)
//
// Chaque salon de Discussion a son vocal. Le SON va directement d'un PC à
// l'autre, chiffré : il ne passe ni par Supabase ni par nous, et ne coûte rien.
// Supabase Realtime sert seulement à :
//   - savoir qui est dans le vocal (présence) ;
//   - échanger les infos de connexion entre PC (signalisation).
// Canal privé par salon : « voice:<project_id>:<channel_id> », réservé aux
// membres du projet par les règles de supabase/migrations/003_vocal.sql.
//
// Limite du pair-à-pair : chacun envoie sa voix à chacun. Au-delà de
// VOICE_MAX personnes, la connexion et le processeur saturent.
// Sans serveur relais (TURN), certains réseaux très fermés (entreprise,
// certains partages de connexion) peuvent empêcher la connexion.
// =====================================================================

const VOICE_MAX = 6;
// Visio : caméra facultative, 6 au plus. Chacun envoie sa vidéo à chacun (pair-à-pair) :
// plus il y a de caméras, plus on baisse un peu la qualité pour ne pas saturer les connexions.
const VIDEO_MAX = 6;
const VIDEO_TIERS = [
  { upTo: 2, maxBitrate: 1500000, scale: 1, fps: 30 },    // 2 caméras : 720p
  { upTo: 4, maxBitrate: 600000, scale: 1.5, fps: 24 },   // 3-4 : environ 480p
  { upTo: 6, maxBitrate: 350000, scale: 2, fps: 20 }      // 5-6 : environ 360p
];
// Partage d'écran (09/11) : il passe par le MÊME canal vidéo que la caméra (il la remplace le temps du
// partage, sans renégocier) ; image nette plutôt que fluide. Son de l'écran (case « Partager aussi le
// son ») : mélangé à mon micro (Web Audio), donc il passe par le canal du son déjà ouvert.
const SCREEN_FPS = 15;
/** Ce que j'envoie dans le canal vidéo : mon écran s'il est partagé, sinon ma caméra */
const sentVideo = (v) => v.screen || v.cam || null;
/** Une personne occupe une place vidéo si sa caméra est allumée ou si elle partage son écran */
const hasVideo = (i) => Boolean(i && (i.cam || i.screen));
B.VOICE_MAX = VOICE_MAX;
B.VIDEO_MAX = VIDEO_MAX;
const VOICE_ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
const VOICE_SPEAKING_LEVEL = 0.035; // seuil de volume pour l'anneau « parle »

B.voice = null; // le vocal où je suis : { project, channel, ch, stream, peers, people, muted, deafened, noMic, … }

// ---------------------------------------------------------------------
// Appareils audio (Paramètres → Vocal) : réglage de CE poste. '' = celui par défaut de Windows.
// ---------------------------------------------------------------------

B.voiceDevices = () => ({ mic: store.get('voice:mic', ''), speaker: store.get('voice:speaker', ''), cam: store.get('voice:cam', '') });

/** Liste des caméras (les noms n'apparaissent qu'après une première autorisation) */
B.listVideoDevices = async () => {
  let devices = await navigator.mediaDevices.enumerateDevices();
  if (devices.some((d) => d.kind === 'videoinput' && !d.label)) {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      s.getTracks().forEach((t) => t.stop());
      devices = await navigator.mediaDevices.enumerateDevices();
    } catch { /* pas de caméra, ou refusée */ }
  }
  return devices.filter((d) => d.kind === 'videoinput' && d.deviceId);
};

/** Ouvre la caméra choisie (à défaut celle par défaut) en 720p ; null si aucune */
B.openCamera = async (id = store.get('voice:cam', '')) => {
  const base = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 } };
  for (const video of id ? [{ ...base, deviceId: { exact: id } }, base] : [base]) {
    try { return await navigator.mediaDevices.getUserMedia({ video, audio: false }); } catch { /* essai suivant */ }
  }
  return null;
};
B.voiceSetCam = (id) => store.set('voice:cam', id || '');

/** Liste des micros et haut-parleurs. Les noms n'apparaissent qu'après une première autorisation du micro. */
B.listAudioDevices = async () => {
  let devices = await navigator.mediaDevices.enumerateDevices();
  if (devices.some((d) => d.kind === 'audioinput' && !d.label)) {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      s.getTracks().forEach((t) => t.stop());
      devices = await navigator.mediaDevices.enumerateDevices();
    } catch { /* pas de micro, ou refusé : on garde la liste sans noms */ }
  }
  const keep = (kind) => devices.filter((d) => d.kind === kind && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications');
  return { mics: keep('audioinput'), speakers: keep('audiooutput') };
};

/** Ouvre le micro choisi ; à défaut celui de Windows ; à défaut aucun (écoute seule) */
B.openMic = () => openMic(); // aussi pour les messages vocaux (media.js)
async function openMic() {
  const base = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  const { mic } = B.voiceDevices();
  const tries = mic ? [{ ...base, deviceId: { exact: mic } }, base] : [base];
  for (const audio of tries) {
    try { return await navigator.mediaDevices.getUserMedia({ audio, video: false }); } catch { /* essai suivant */ }
  }
  return null;
}

/** Envoie le son des autres vers le haut-parleur / casque choisi */
async function applySpeaker(audio) {
  const { speaker } = B.voiceDevices();
  if (!audio.setSinkId) return;
  try { await audio.setSinkId(speaker || ''); } catch { await audio.setSinkId('').catch(() => {}); }
}

/** Changement de haut-parleur (Paramètres ou clic droit sur le casque) : appliqué tout de suite */
B.voiceSetSpeaker = (id) => {
  store.set('voice:speaker', id || '');
  if (B.voice?.out) applySpeaker(B.voice.out);
};
B.voiceSetMic = (id) => store.set('voice:mic', id || '');

// ---------------------------------------------------------------------
// Volumes (réglages de CE poste) : volume général de sortie (0 à 100 %) et
// volume de chaque personne (0 à 200 %), mémorisé pour elle.
// Le son des autres passe par un petit mélangeur Web Audio :
//   voix de chacun → volume de la personne → volume général → haut-parleur choisi
// ---------------------------------------------------------------------

B.voiceOutVolume = () => Math.max(0, Math.min(1, Number(store.get('voice:volume', 1))));
B.voicePersonVolume = (uid) => Math.max(0, Math.min(2, Number(store.get(`voice:vol:${uid}`, 1))));

B.voiceSetOutVolume = (x) => {
  store.set('voice:volume', Math.max(0, Math.min(1, x)));
  if (B.voice?.master) B.voice.master.gain.value = B.voiceOutVolume();
};
B.voiceSetPersonVolume = (uid, x) => {
  store.set(`voice:vol:${uid}`, Math.max(0, Math.min(2, x)));
  const g = B.voice?.peers.get(uid)?.gain;
  if (g) g.gain.value = B.voicePersonVolume(uid);
};

/** Le mélangeur du vocal (créé à la première voix reçue) */
function voiceMixer(v) {
  if (v.master) return v;
  v.ctx ||= new AudioContext();
  v.master = v.ctx.createGain();
  v.master.gain.value = B.voiceOutVolume();
  v.dest = v.ctx.createMediaStreamDestination();
  v.master.connect(v.dest);
  v.out = new Audio();
  v.out.autoplay = true;
  v.out.muted = v.deafened;
  v.out.srcObject = v.dest.stream;
  applySpeaker(v.out);
  v.out.play().catch(() => {});
  return v;
}

/** Nombre de caméras allumées dans le vocal (moi compris) */
const camCount = (v) => (sentVideo(v) ? 1 : 0) + [...v.people.entries()].filter(([uid, i]) => uid !== B.me.id && hasVideo(i)).length;

/** Qualité de MA vidéo selon le nombre de caméras : 2 = HD, 3-4 = un peu moins, 5-6 = encore un peu moins */
function applyVideoQuality(v) {
  if (!sentVideo(v)) return;
  const n = Math.max(1, camCount(v));
  let tier = VIDEO_TIERS.find((t) => n <= t.upTo) || VIDEO_TIERS[VIDEO_TIERS.length - 1];
  // Écran partagé : pleine résolution (le texte reste lisible), moins d'images par seconde
  if (v.screen) tier = { key: `screen${tier.upTo}`, maxBitrate: Math.max(tier.maxBitrate * 1.5, 900000), scale: 1, fps: SCREEN_FPS };
  const key = tier.key || `cam${tier.upTo}`;
  if (v.tier === key) return;
  v.tier = key;
  for (const p of v.peers.values()) {
    const sender = p.video?.sender;
    if (!sender) continue;
    const params = sender.getParameters();
    if (!params.encodings?.length) params.encodings = [{}];
    Object.assign(params.encodings[0], { maxBitrate: tier.maxBitrate, scaleResolutionDownBy: tier.scale, maxFramerate: tier.fps });
    sender.setParameters(params).catch(() => {});
  }
}

/** Allume / coupe ma caméra (sans couper le son ni renégocier) */
B.voiceToggleCamera = async () => {
  const v = B.voice;
  if (!v) return;
  if (v.cam) {
    v.cam.stop();
    v.cam = null;
    if (!v.screen) for (const p of v.peers.values()) p.video?.sender.replaceTrack(null).catch(() => {});
    v.tier = null;
  } else {
    const others = [...v.people.entries()].filter(([uid, i]) => uid !== B.me.id && hasVideo(i)).length;
    if (!v.screen && others >= VIDEO_MAX) return B.toast(tr('{n} caméras maximum : attendez qu\'une se coupe.', { n: VIDEO_MAX }), { type: 'error' });
    const s = await B.openCamera();
    if (!s) return B.toast(tr('Aucune caméra détectée ou caméra refusée. Vérifiez-la dans Paramètres → Vocal et vidéo.'), { type: 'error', timeout: 8000 });
    if (B.voice !== v) { s.getTracks().forEach((t) => t.stop()); return; }
    v.cam = s.getVideoTracks()[0];
    v.cam.addEventListener('ended', () => { if (B.voice === v && v.cam) B.voiceToggleCamera(); }); // caméra débranchée
    // pendant un partage d'écran, c'est l'écran qui part : la caméra reprendra à la fin du partage
    if (!v.screen) for (const p of v.peers.values()) p.video?.sender.replaceTrack(v.cam).catch(console.error);
    v.tier = null;
  }
  v.ch?.track(voiceMyState(v)).catch(() => {});
  applyVideoQuality(v);
  B.emit('voice');
};

/** Change de caméra en pleine visio */
B.voiceSwitchCamera = async (id) => {
  B.voiceSetCam(id);
  const v = B.voice;
  if (!v?.cam) return;
  const s = await B.openCamera(id);
  if (!s) return B.toast(tr('Cette caméra ne répond pas : on garde la précédente.'), { type: 'error' });
  const old = v.cam;
  v.cam = s.getVideoTracks()[0];
  if (!v.screen) for (const p of v.peers.values()) await p.video?.sender.replaceTrack(v.cam).catch(console.error);
  old.stop();
  v.tier = null;
  applyVideoQuality(v);
  B.emit('voice');
};

/** Change de micro en plein vocal, sans raccrocher */
B.voiceSwitchMic = async (id) => {
  B.voiceSetMic(id);
  const v = B.voice;
  if (!v) return;
  // Sans micro au départ : il faut renégocier, on rejoint simplement à nouveau
  if (v.noMic) return B.voiceJoin({ ...v.project }, { ...v.channel }, { rejoin: true });
  const fresh = await openMic();
  if (!fresh || !fresh.getAudioTracks().length) {
    return B.toast(tr('Ce micro ne répond pas : on garde le précédent.'), { type: 'error' });
  }
  const track = fresh.getAudioTracks()[0];
  track.enabled = !(v.muted || v.deafened);
  // Son de l'écran en cours : on garde le mélange envoyé, on y change seulement le micro
  if (!v.mix) await replaceAudio(v, track);
  v.stream.getAudioTracks().forEach((t) => { v.stream.removeTrack(t); t.stop(); });
  v.stream.addTrack(track);
  if (v.mix) {
    v.mix.mic.disconnect();
    v.mix.mic = v.ctx.createMediaStreamSource(new MediaStream([track]));
    v.mix.mic.connect(v.mix.dest);
  }
  recWireMic(v);
  voiceMeter(v, B.me.id, v.stream);
  B.toast(tr('Micro changé.'), { type: 'success', timeout: 2500 });
};

// ---------------------------------------------------------------------
// Partage d'écran (09/11) — prérequis : être dans le vocal.
// Windows : notre fenêtre de choix (écran entier ou une fenêtre, avec ou sans le son du PC).
// Navigateur : sa propre fenêtre de choix (écran, fenêtre, onglet, case « son »).
// Téléphone : impossible (les navigateurs mobiles ne savent pas partager l'écran).
// ---------------------------------------------------------------------

B.canShareScreen = () => Boolean(navigator.mediaDevices?.getDisplayMedia) && !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

/** Remplace le son que j'envoie à chacun (micro seul, ou micro + son de l'écran) */
async function replaceAudio(v, track) {
  for (const p of v.peers.values()) {
    const sender = p.pc.getSenders().find((s) => s.track && s.track.kind === 'audio');
    if (sender) await sender.replaceTrack(track).catch(console.error);
  }
}

/** Mélange le son de l'écran à mon micro ; false si impossible (pas de micro = pas de canal son en envoi) */
async function startScreenAudio(v, screenTrack) {
  if (v.noMic || !v.stream.getAudioTracks().length) return false;
  try {
    v.ctx ||= new AudioContext();
    if (v.ctx.state === 'suspended') await v.ctx.resume().catch(() => {});
    const dest = v.ctx.createMediaStreamDestination();
    const mic = v.ctx.createMediaStreamSource(new MediaStream([v.stream.getAudioTracks()[0]]));
    const scr = v.ctx.createMediaStreamSource(new MediaStream([screenTrack]));
    mic.connect(dest);
    scr.connect(dest);
    v.mix = { dest, mic, scr, track: dest.stream.getAudioTracks()[0] };
    await replaceAudio(v, v.mix.track);
    return true;
  } catch (err) {
    console.warn('son de l\'écran impossible', err);
    return false;
  }
}

function stopScreenAudio(v) {
  if (!v.mix) return;
  const mix = v.mix;
  v.mix = null;
  replaceAudio(v, v.stream.getAudioTracks()[0] || null);
  mix.mic.disconnect();
  mix.scr.disconnect();
  mix.track.stop();
}

/** Fenêtre de choix (Windows) : onglets « Écran entier » / « Une fenêtre », case « Partager aussi le son » */
function pickScreen(sources, audioOk) {
  return new Promise((resolve) => {
    let tab = 'screen';
    const m = B.modal(`
      <h2>${icon('screen', 20)} ${tr('Partager votre écran')}</h2>
      <div class="screen-tabs">
        <button class="btn small primary" data-tab="screen">${tr('Écran entier')}</button>
        <button class="btn small" data-tab="window">${tr('Une fenêtre')}</button>
      </div>
      <div class="screen-grid"></div>
      ${audioOk ? `<label class="screen-audio"><input type="checkbox" id="screen-audio" /> ${tr('Partager aussi le son')}</label>
        <p class="muted small">${tr('Le son de tout le PC est envoyé (vidéo, musique…), y compris les voix du vocal : les autres peuvent s\'entendre en écho. À cocher surtout pour montrer une vidéo.')}</p>` : ''}
      <div class="actions"><button class="btn" data-cancel>${tr('Annuler')}</button></div>`, { wide: true });
    const grid = $('.screen-grid', m);
    const paint = () => {
      const list = sources.filter((x) => x.screen === (tab === 'screen'));
      $$('[data-tab]', m).forEach((b) => b.classList.toggle('primary', b.dataset.tab === tab));
      grid.innerHTML = list.length
        ? list.map((x, i) => `<button class="screen-tile" data-src="${esc(x.id)}" title="${esc(x.name)}">
            ${x.thumb ? `<img src="${esc(x.thumb)}" alt="" />` : `<span class="screen-thumb">${icon('screen', 32)}</span>`}
            <span translate="no">${esc(x.screen && sources.filter((y) => y.screen).length > 1 ? `${tr('Écran')} ${i + 1}` : x.name)}</span></button>`).join('')
        : `<p class="muted">${tab === 'screen' ? tr('Aucun écran trouvé.') : tr('Aucune fenêtre ouverte à partager.')}</p>`;
    };
    paint();
    m.addEventListener('click', (e) => {
      const t = e.target.closest('[data-tab]');
      if (t) { tab = t.dataset.tab; paint(); return; }
      const src = e.target.closest('[data-src]');
      if (src) { const audio = Boolean($('#screen-audio', m)?.checked); B.closeModal(); resolve({ id: src.dataset.src, audio }); return; }
      if (e.target.closest('[data-cancel]')) { B.closeModal(); resolve(null); }
    });
  });
}

/** Partager / arrêter de partager mon écran */
B.voiceToggleScreen = async () => {
  const v = B.voice;
  if (!v) return B.toast(tr('Rejoignez d\'abord le vocal pour partager votre écran.'));
  if (v.screen) return stopScreen(v);
  if (!B.canShareScreen()) return B.toast(tr('Le partage d\'écran n\'est pas possible sur cet appareil (téléphone ou navigateur trop ancien).'), { type: 'error', timeout: 7000 });
  const others = [...v.people.entries()].filter(([uid, i]) => uid !== B.me.id && hasVideo(i)).length;
  if (!v.cam && others >= VIDEO_MAX) return B.toast(tr('{n} vidéos maximum (caméras et écrans) : attendez qu\'une se coupe.', { n: VIDEO_MAX }), { type: 'error' });

  let audio = true; // navigateur : sa fenêtre de choix propose elle-même le son
  const sources = await window.bivouac.screenSources?.().catch(() => null);
  if (Array.isArray(sources)) {
    const pick = await pickScreen(sources, await window.bivouac.screenAudio().catch(() => false));
    if (!pick || B.voice !== v) return;
    audio = pick.audio;
    await window.bivouac.screenChoose(pick.id, audio);
  }
  let s;
  try {
    s = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: SCREEN_FPS, max: 30 } }, audio,
      systemAudio: 'include', selfBrowserSurface: 'exclude', surfaceSwitching: 'include'
    });
  } catch (err) {
    if (err?.name === 'NotAllowedError' || err?.name === 'AbortError') return; // choix annulé
    return B.toast(tr('Partage d\'écran impossible : {err}', { err: esc(err?.message || err) }), { type: 'error', timeout: 8000 });
  }
  if (B.voice !== v || v.screen) { s.getTracks().forEach((t) => t.stop()); return; }
  const track = s.getVideoTracks()[0];
  if ('contentHint' in track) track.contentHint = 'detail';
  v.screen = track;
  v.screenStream = s;
  // « Arrêter le partage » du navigateur, ou fenêtre partagée fermée
  track.addEventListener('ended', () => { if (B.voice === v && v.screen === track) stopScreen(v); });
  for (const p of v.peers.values()) p.video?.sender.replaceTrack(track).catch(console.error);
  const sound = s.getAudioTracks()[0];
  if (sound && !(await startScreenAudio(v, sound))) {
    B.toast(tr('Sans micro, le son de l\'écran ne peut pas être envoyé : seule l\'image est partagée.'), { type: 'error', timeout: 8000 });
  }
  v.tier = null;
  v.ch?.track(voiceMyState(v)).catch(() => {});
  applyVideoQuality(v);
  B.emit('voice');
};

function stopScreen(v) {
  stopScreenAudio(v);
  v.screenStream?.getTracks().forEach((t) => t.stop());
  v.screen = null;
  v.screenStream = null;
  // la caméra reprend si elle était allumée
  for (const p of v.peers.values()) p.video?.sender.replaceTrack(v.cam || null).catch(() => {});
  v.tier = null;
  v.ch?.track(voiceMyState(v)).catch(() => {});
  applyVideoQuality(v);
  B.emit('voice');
}

B.voiceTopic = (projectId, channelId) => `voice:${projectId}:${channelId}`;

/** Ouvre un canal Realtime privé sur un vocal (présence + signalisation) */
async function voiceChannel(project, channel) {
  try { await B.sb.realtime.setAuth(); } catch { /* jeton déjà transmis */ }
  return B.sb.channel(B.voiceTopic(project.id, channel.id), {
    config: { private: true, presence: { key: B.me.id }, broadcast: { self: false } }
  });
}

/** Personnes présentes, d'après la présence Realtime : Map userId -> { name, muted, deafened } */
function voicePeople(ch) {
  const state = ch.presenceState();
  return new Map(Object.entries(state).map(([uid, metas]) => [uid, metas[metas.length - 1] || {}]));
}

// ---------------------------------------------------------------------
// Rejoindre / quitter
// ---------------------------------------------------------------------

B.voiceJoin = async (project, channel, { rejoin = false } = {}) => {
  if (B.voice?.channel.id === channel.id && !rejoin) return;
  await B.voiceLeave();

  // Sans micro (absent, débranché ou refusé), on rejoint quand même : on entend les autres,
  // eux ne nous entendent pas, et un avertissement le dit clairement.
  const mic = await openMic();
  const noMic = !mic || !mic.getAudioTracks().length;
  const stream = mic || new MediaStream();

  const v = {
    project, channel, stream, noMic,
    peers: new Map(),     // userId -> { pc, audio, pending: [] }
    people: new Map(),    // userId -> { name, muted, deafened }
    earlyIce: new Map(),  // candidats reçus avant la connexion correspondante
    meters: new Map(),    // userId -> analyseur de volume
    muted: noMic,
    deafened: false,
    connecting: true
  };
  B.voice = v;
  B.emit('voice');

  const ch = await voiceChannel(project, channel);
  v.ch = ch;
  ch.on('presence', { event: 'sync' }, () => voiceSync(v));
  ch.on('broadcast', { event: 'signal' }, ({ payload }) => voiceSignal(v, payload).catch(console.error));
  ch.subscribe(async (status) => {
    if (B.voice !== v) return;
    if (status === 'SUBSCRIBED') {
      v.connecting = false;
      B.playSound('voiceIn');
      await ch.track(voiceMyState(v));
      B.emit('voice');
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
      B.error(new Error(tr('Connexion au vocal impossible. Vérifiez internet, ou que la migration 003_vocal.sql est installée sur Supabase.')));
      B.voiceLeave();
    }
  });
  if (!noMic) voiceMeter(v, B.me.id, stream);
  else B.toast(tr('Aucun micro détecté ou micro désactivé : vous entendez les autres, mais ils ne vous entendent pas.'), { type: 'error', timeout: 8000 });
};

B.voiceLeave = async () => {
  const v = B.voice;
  if (!v) return;
  B.voice = null;
  if (v.rec) await recStop(v).catch(console.error); // on garde l'enregistrement de la réunion en quittant
  if (!v.connecting) B.playSound('voiceOut');
  v.cam?.stop();
  v.cam = null;
  stopScreenAudio(v);
  v.screenStream?.getTracks().forEach((t) => t.stop());
  v.screen = null;
  clearInterval(v.timer);
  for (const uid of [...v.peers.keys()]) voiceClosePeer(v, uid);
  v.stream.getTracks().forEach((t) => t.stop());
  if (v.out) { v.out.pause(); v.out.srcObject = null; }
  v.ctx?.close().catch(() => {});
  if (v.ch) {
    await v.ch.untrack().catch(() => {});
    await B.sb.removeChannel(v.ch).catch(() => {});
  }
  B.emit('voice');
};

B.voiceToggleMute = () => {
  const v = B.voice;
  if (!v) return;
  if (v.noMic) {
    return B.toast(tr("Aucun micro détecté ou micro désactivé. Branchez-en un (ou autorisez-le dans Windows), choisissez-le dans Paramètres → Vocal, puis rejoignez à nouveau le vocal."), { type: 'error', timeout: 9000 });
  }
  v.muted = !v.muted;
  if (!v.muted && v.deafened) v.deafened = false; // réactiver le micro rend aussi le son
  voiceApply(v);
};

B.voiceToggleDeafen = () => {
  const v = B.voice;
  if (!v) return;
  v.deafened = !v.deafened;
  voiceApply(v);
};

function voiceMyState(v) {
  return { name: B.me.display_name, muted: v.muted || v.deafened || v.noMic, deafened: v.deafened, noMic: Boolean(v.noMic), cam: Boolean(v.cam), screen: Boolean(v.screen), rec: Boolean(v.rec) };
}

/** Applique micro coupé / son coupé, et prévient les autres */
function voiceApply(v) {
  v.stream.getAudioTracks().forEach((t) => (t.enabled = !(v.muted || v.deafened)));
  if (v.out) v.out.muted = v.deafened;
  v.ch?.track(voiceMyState(v)).catch(() => {});
  B.emit('voice');
}

// En quittant ou rechargeant l'application (changement de langue), on raccroche proprement
window.addEventListener('beforeunload', () => { B.voiceLeave(); });

// ---------------------------------------------------------------------
// Connexions pair-à-pair
// Pour éviter que deux personnes s'appellent en même temps, c'est toujours
// celle dont l'identifiant est le plus petit qui lance l'appel.
// ---------------------------------------------------------------------

function voiceSync(v) {
  if (B.voice !== v) return;
  const before = v.people;
  v.people = voicePeople(v.ch);
  // Son quand quelqu'un d'autre entre ou sort du vocal où je suis
  const others = (m) => [...m.keys()].filter((u) => u !== B.me.id);
  if (others(v.people).some((u) => !before.has(u)) && before.size) B.playSound('voiceIn');
  else if (others(before).some((u) => !v.people.has(u))) B.playSound('voiceOut');
  // Quelqu'un lance l'enregistrement de la réunion : tout le monde est prévenu (bandeau + son)
  for (const u of others(v.people)) {
    if (v.people.get(u)?.rec && !before.get(u)?.rec) {
      B.playSound('notif');
      B.toast(tr('{name} enregistre la réunion. Un point rouge reste affiché tant que l’enregistrement dure.', { name: esc(v.people.get(u).name || B.person(u).display_name) }), { timeout: 8000 });
    }
  }
  for (const uid of v.people.keys()) {
    if (uid !== B.me.id && !v.peers.has(uid) && B.me.id < uid) voiceConnect(v, uid, true);
  }
  for (const uid of [...v.peers.keys()]) if (!v.people.has(uid)) voiceClosePeer(v, uid);
  applyVideoQuality(v);
  B.emit('voice');
}

function voiceSend(v, to, data) {
  return v.ch.send({ type: 'broadcast', event: 'signal', payload: { ...data, from: B.me.id, to } });
}

function voiceConnect(v, uid, offerer) {
  const pc = new RTCPeerConnection({ iceServers: VOICE_ICE });
  // L'élément audio, muet, garde le flux WebRTC actif ; le son sort par le mélangeur (volumes)
  const audio = new Audio();
  audio.autoplay = true;
  audio.muted = true;
  const peer = { pc, audio, offerer, pending: v.earlyIce.get(uid) || [] };
  v.earlyIce.delete(uid);
  v.peers.set(uid, peer);

  if (v.stream.getAudioTracks().length) pc.addTrack(v.mix?.track || v.stream.getAudioTracks()[0], v.stream);
  else pc.addTransceiver('audio', { direction: 'recvonly' }); // pas de micro : on reçoit seulement
  // Canal vidéo prévu d'avance (celui qui appelle le crée, l'autre l'accepte en envoi + réception)
  if (offerer) {
    peer.video = pc.addTransceiver('video', { direction: 'sendrecv' });
    if (sentVideo(v)) peer.video.sender.replaceTrack(sentVideo(v)).catch(() => {});
  }
  pc.onicecandidate = (e) => { if (e.candidate) voiceSend(v, uid, { type: 'ice', candidate: e.candidate.toJSON() }); };
  pc.ontrack = (e) => {
    if (e.track.kind === 'video') {
      peer.videoStream = new MediaStream([e.track]);
      B.emit('voice');
      return;
    }
    if (e.track.kind !== 'audio') return;
    audio.srcObject = e.streams[0];
    audio.play().catch(() => {});
    try {
      voiceMixer(v);
      peer.src?.disconnect();
      peer.src = v.ctx.createMediaStreamSource(e.streams[0]);
      peer.gain = v.ctx.createGain();
      peer.gain.gain.value = B.voicePersonVolume(uid);
      peer.src.connect(peer.gain).connect(v.master);
      if (v.rec) recConnect(v, v.rec, uid, peer.src); // enregistrement en cours : la nouvelle voix y entre aussi (mélange + sa piste)
    } catch (err) {
      console.warn('mélangeur indisponible : son direct', err);
      audio.muted = v.deafened;
    }
    voiceMeter(v, uid, e.streams[0]);
  };
  pc.onconnectionstatechange = () => {
    if (B.voice !== v) return;
    // connexion perdue : celui qui a appelé relance la négociation
    if (pc.connectionState === 'failed' && offerer) voiceOffer(v, uid, peer, true).catch(console.error);
    B.emit('voice');
  };
  if (offerer) voiceOffer(v, uid, peer).catch(console.error);
  return peer;
}

async function voiceOffer(v, uid, peer, iceRestart = false) {
  const offer = await peer.pc.createOffer({ iceRestart });
  await peer.pc.setLocalDescription(offer);
  await voiceSend(v, uid, { type: 'offer', sdp: peer.pc.localDescription.toJSON() });
}

async function voiceFlush(peer) {
  for (const c of peer.pending.splice(0)) await peer.pc.addIceCandidate(c).catch(() => {});
}

async function voiceSignal(v, msg) {
  if (B.voice !== v || msg.to !== B.me.id || !msg.from) return;
  let peer = v.peers.get(msg.from);
  if (msg.type === 'offer') {
    if (!peer) peer = voiceConnect(v, msg.from, false);
    await peer.pc.setRemoteDescription(msg.sdp);
    // Le canal vidéo proposé : je l'accepte en envoi + réception, et j'y mets ma caméra si elle est allumée
    const tv = peer.pc.getTransceivers().find((t) => t.receiver.track?.kind === 'video');
    if (tv && !peer.video) {
      tv.direction = 'sendrecv';
      peer.video = tv;
      if (sentVideo(v)) await tv.sender.replaceTrack(sentVideo(v)).catch(() => {});
      v.tier = null;
      applyVideoQuality(v);
    }
    await voiceFlush(peer);
    const answer = await peer.pc.createAnswer();
    await peer.pc.setLocalDescription(answer);
    await voiceSend(v, msg.from, { type: 'answer', sdp: peer.pc.localDescription.toJSON() });
  } else if (msg.type === 'answer' && peer) {
    await peer.pc.setRemoteDescription(msg.sdp);
    await voiceFlush(peer);
  } else if (msg.type === 'ice') {
    if (!peer) {
      if (!v.earlyIce.has(msg.from)) v.earlyIce.set(msg.from, []);
      v.earlyIce.get(msg.from).push(msg.candidate);
    } else if (peer.pc.remoteDescription) {
      await peer.pc.addIceCandidate(msg.candidate).catch(() => {});
    } else {
      peer.pending.push(msg.candidate);
    }
  }
}

function voiceClosePeer(v, uid) {
  const peer = v.peers.get(uid);
  if (!peer) return;
  peer.pc.close();
  peer.audio.srcObject = null;
  peer.src?.disconnect();
  peer.gain?.disconnect();
  v.peers.delete(uid);
  const m = v.meters.get(uid);
  if (m) { m.src.disconnect(); v.meters.delete(uid); }
}

// ---------------------------------------------------------------------
// Qui parle ? (anneau autour de l'avatar)
// ---------------------------------------------------------------------

function voiceMeter(v, uid, stream) {
  try {
    v.ctx ||= new AudioContext();
    const src = v.ctx.createMediaStreamSource(stream);
    const an = v.ctx.createAnalyser();
    an.fftSize = 512;
    src.connect(an);
    v.meters.get(uid)?.src.disconnect();
    v.meters.set(uid, { src, an, buf: new Uint8Array(an.fftSize), speaking: false });
    v.timer ||= setInterval(() => voiceTick(v), 150);
  } catch (err) { console.warn('mesure du volume impossible', err); }
}

function voiceTick(v) {
  for (const [uid, m] of v.meters) {
    m.an.getByteTimeDomainData(m.buf);
    let sum = 0;
    for (const x of m.buf) sum += ((x - 128) / 128) ** 2;
    const silent = uid === B.me.id ? v.muted || v.deafened : v.people.get(uid)?.muted;
    const speaking = !silent && Math.sqrt(sum / m.buf.length) > VOICE_SPEAKING_LEVEL;
    if (speaking !== m.speaking) {
      m.speaking = speaking;
      $$(`[data-voice-uid="${uid}"]`).forEach((el) => el.classList.toggle('speaking', speaking));
    }
  }
}

B.voiceSpeaking = (uid) => Boolean(B.voice?.meters.get(uid)?.speaking);

// ---------------------------------------------------------------------
// Enregistrement de la réunion (v0.8.81, Amaury ; une piste par personne depuis la v0.9.2, Apo)
// Ce que J'entends (la voix des autres) + mon micro, mélangés dans l'appareil (Web Audio) puis enregistrés
// (MediaRecorder, son seulement). Tout le monde est prévenu : « rec » dans la présence du vocal = point rouge
// chez chacun, bandeau et son au démarrage. Rien ne passe par un serveur pendant l'enregistrement.
// v0.9.2 : en plus du son mélangé (pour réécouter), UNE PISTE PAR PERSONNE (le vocal reçoit déjà chaque voix à part) :
// la transcription (reunions.js, Whisper sur le PC) sait ainsi qui parle, sans rien deviner. À la fin, tout part dans
// Documents → « Salon <nom> » → « Réunions » → « 2026-11-30 14h05 » (migration 055), annoncé dans le salon.
// 2 h au plus : mélange ≈ 45 Mo, piste ≈ 30 Mo (sous la limite de 50 Mo par fichier). Sons gardés 90 jours.
// ---------------------------------------------------------------------
B.REC_MAX_S = 2 * 3600;
const REC_TRACK_BPS = 32000; // une voix seule : 32 kb/s suffisent (≈ 29 Mo pour 2 h)

/** La piste d'une personne : créée la première fois que sa voix arrive, gardée si elle repart et revient */
function recTrack(v, r, uid) {
  let t = r.tracks.get(uid);
  if (t) return t;
  const dest = v.ctx.createMediaStreamDestination();
  dest.channelCount = 1;
  const rec = new MediaRecorder(dest.stream, r.type.mime ? { mimeType: r.type.mime, audioBitsPerSecond: REC_TRACK_BPS } : {});
  t = { uid, dest, rec, chunks: [], offset: (Date.now() - r.start) / 1000, name: uid === B.me.id ? B.me.display_name : (v.people.get(uid)?.name || B.person(uid).display_name) };
  rec.ondataavailable = (e) => { if (e.data.size) t.chunks.push(e.data); };
  rec.start(5000);
  r.tracks.set(uid, t);
  return t;
}

/** Branche la voix d'une personne sur le mélange ET sur sa piste */
function recConnect(v, r, uid, node) {
  if (!node) return;
  node.connect(r.dest);
  try { node.connect(recTrack(v, r, uid).dest); } catch (err) { console.warn('piste de', uid, err); }
}

/** (Re)branche mon micro sur l'enregistrement (au démarrage et quand je change de micro) */
function recWireMic(v) {
  if (!v.rec) return;
  try { v.rec.mic?.disconnect(); } catch { /* déjà débranché */ }
  const t = v.mix?.track || v.stream.getAudioTracks()[0];
  v.rec.mic = t ? v.ctx.createMediaStreamSource(new MediaStream([t])) : null;
  recConnect(v, v.rec, B.me.id, v.rec.mic);
}

B.voiceToggleRecord = async () => {
  const v = B.voice;
  if (!v) return;
  if (v.rec) return recStop(v);
  if (!B.canRecordAudio?.()) return B.toast(tr('Cet appareil ne sait pas enregistrer le son.'), { type: 'error' });
  const ok = await B.confirm(tr('Enregistrer la réunion ? Tout le monde dans le vocal verra un point rouge « Enregistrement » et sera prévenu. Dites-le aussi à voix haute : enregistrer quelqu’un sans le lui dire est interdit. Les fichiers son (un par personne, pour la transcription) arriveront dans Documents, dans le dossier du salon → Réunions, et seront supprimés au bout de 90 jours ; la transcription et le compte rendu, eux, restent.'), tr('Démarrer l’enregistrement'), false);
  if (!ok || B.voice !== v || v.rec) return;
  try {
    v.ctx ||= new AudioContext();
    await v.ctx.resume().catch(() => {});
    const dest = v.ctx.createMediaStreamDestination();
    const type = B.audioRecordType();
    const rec = new MediaRecorder(dest.stream, type.mime ? { mimeType: type.mime, audioBitsPerSecond: 48000 } : {});
    const r = { rec, dest, type, chunks: [], start: Date.now(), by: B.me.id, tracks: new Map() };
    v.rec = r;
    recWireMic(v);
    for (const [uid, p] of v.peers) recConnect(v, r, uid, p.src);
    // Le dernier morceau arrive APRÈS l'arrêt : on le range dans r (pas v.rec, déjà vidé à ce moment-là)
    rec.ondataavailable = (e) => { if (e.data.size) r.chunks.push(e.data); };
    rec.start(5000);
    v.rec.timer = setInterval(() => {
      if (!v.rec) return;
      if ((Date.now() - v.rec.start) / 1000 >= B.REC_MAX_S) { B.toast(tr('Deux heures d’enregistrement : il s’arrête et le fichier est enregistré.'), { timeout: 8000 }); recStop(v); }
      $$('[data-rec-time]').forEach((el) => { el.textContent = B.fmtDuration((Date.now() - v.rec.start) / 1000); });
    }, 1000);
    B.playSound('notif');
    v.ch?.track(voiceMyState(v)).catch(() => {});
    B.emit('voice');
  } catch (err) {
    v.rec = null;
    B.error(err);
  }
};

/** Arrête un MediaRecorder ; la promesse se résout quand son dernier morceau est arrivé */
const recFinish = (rec) => new Promise((resolve) => {
  if (rec.state === 'inactive') return resolve();
  rec.addEventListener('stop', () => resolve(), { once: true });
  rec.stop();
});

/** Arrête l'enregistrement ; les fichiers partent ensuite dans Documents (même si on a quitté le vocal) */
function recStop(v) {
  const r = v.rec;
  if (!r) return Promise.resolve();
  v.rec = null;
  clearInterval(r.timer);
  r.end = Date.now();
  if (B.voice === v) { v.ch?.track(voiceMyState(v)).catch(() => {}); B.emit('voice'); }
  return Promise.all([r.rec, ...[...r.tracks.values()].map((t) => t.rec)].map(recFinish)).then(() => {
    try {
      r.mic?.disconnect();
      for (const p of v.peers.values()) { p.src?.disconnect(r.dest); for (const t of r.tracks.values()) p.src?.disconnect(t.dest); }
    } catch { /* déjà débranché */ }
    recSave(v, r).catch(B.error);
  });
}

const recSlug = (s, fallback) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 30) || fallback;

async function recSave(v, r) {
  const seconds = Math.round(((r.end || Date.now()) - r.start) / 1000);
  if (!r.chunks.length || seconds < 2) return;
  const d = new Date(r.start), z = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`, hm = `${z(d.getHours())}h${z(d.getMinutes())}`;
  const file = new File(r.chunks, `reunion-${recSlug(v.channel.name, 'salon')}-${stamp}-${hm}.${r.type.ext}`, { type: r.type.base });
  // Les pistes : une par personne ; deux personnes au même nom = « -2 »
  const used = new Set();
  const tracks = [...r.tracks.values()].filter((t) => t.chunks.length).map((t) => {
    let base = `piste-${recSlug(t.name, 'personne')}`, name = base, n = 2;
    while (used.has(name)) name = `${base}-${n++}`;
    used.add(name);
    return { ...t, file: new File(t.chunks, `${name}.${r.type.ext}`, { type: r.type.base }) };
  });
  const keepLocal = (files) => { // dernier recours : les fichiers sont proposés au téléchargement, rien n'est perdu
    for (const f of files) {
      const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }
  };
  const tooBig = [file, ...tracks.map((t) => t.file)].filter((f) => f.size > B.MAX_FILE_MB * 1024 * 1024);
  if (file.size > B.MAX_FILE_MB * 1024 * 1024) {
    keepLocal([file, ...tracks.map((t) => t.file)]);
    return B.toast(tr('L’enregistrement dépasse {max} Mo : il a été téléchargé sur cet appareil au lieu d’aller dans Documents.', { max: B.MAX_FILE_MB }), { type: 'error', timeout: 10000 });
  }
  const pid = v.project.id;
  B.toast(tr('Enregistrement de la réunion en cours d’envoi dans Documents…'), { timeout: 4000 });
  let folderId = null;
  try {
    // Dossier de la réunion : « Salon <nom> » → « Réunions » → « 2026-11-30 14h05 » (migration 055)
    const { data: id, error } = await B.sb.rpc('create_meeting_folder', { p_channel: v.channel.id, p_started: new Date(r.start).toISOString(), p_meetings: tr('Réunions'), p_label: `${stamp} ${hm}` });
    if (!error) folderId = id;
    else { // migration 055 pas encore passée : l'ancien dossier « Réunions » à la racine
      const name = tr('Réunions');
      const { data: folder } = await B.sb.from('folders').select('id').eq('project_id', pid).is('parent_id', null).ilike('name', name).maybeSingle();
      folderId = folder?.id || null;
      if (!folderId) { const res = await B.sb.rpc('create_folder', { p_project: pid, p_parent: null, p_name: name }); if (!res.error) folderId = res.data; }
    }
    const { data: msg, error: e1 } = await B.sb.from('messages').insert({ channel_id: v.channel.id,
      content: `🎙️ ${tr('Enregistrement de la réunion du {date} ({d})', { date: d.toLocaleString(B.locale(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }), d: B.fmtDuration(seconds) })}` }).select().single();
    if (e1) throw e1;
    const mix = await B.uploadFile(pid, file, msg.id, folderId);
    // Les pistes : dans le dossier de la réunion seulement (pas dans le message, pour ne pas l'encombrer)
    const sent = [];
    for (const t of tracks) {
      if (tooBig.includes(t.file)) continue;
      try {
        const f = await B.uploadFile(pid, t.file, null, folderId);
        sent.push({ file: f.id, user: t.uid, name: t.name, offset: Math.round(t.offset * 10) / 10 });
      } catch (err) { console.warn('piste', t.name, err); }
    }
    if (folderId && !error) {
      await B.sb.rpc('set_meeting_info', { p_folder: folderId, p_info: { v: 1, started_at: new Date(r.start).toISOString(), seconds, mix: mix.id, message: msg.id, tracks: sent } });
    }
    B.sendPush('message', msg.id);
    B.toast(tr('Enregistrement rangé dans Documents (dossier du salon → Réunions) et partagé dans #{channel}.', { channel: esc(v.channel.name) }), {
      type: 'success', timeout: 8000,
      actions: folderId ? [[tr('Ouvrir le dossier'), '', () => B.openMeetingFolder?.(pid, folderId)]] : []
    });
  } catch (err) {
    keepLocal([file, ...tracks.map((t) => t.file)]);
    B.error(err);
    B.toast(tr('L’enregistrement n’a pas pu être envoyé : il a été téléchargé sur cet appareil.'), { type: 'error', timeout: 10000 });
  }
}

/** Quelqu'un enregistre-t-il ce vocal ? (moi compris) */
const voiceRecording = (people) => [...people.entries()].some(([uid, i]) => (uid === B.me.id && B.voice ? Boolean(B.voice.rec) : i.rec));
const voiceRecBadge = () => `<span class="rec-badge" role="status">${icon('rec', 13)} ${tr('Enregistrement')}${B.voice?.rec ? ` <span data-rec-time>${B.fmtDuration((Date.now() - B.voice.rec.start) / 1000)}</span>` : ''}</span>`;

// ---------------------------------------------------------------------
// Affichage
// ---------------------------------------------------------------------

/**
 * État d'une personne du vocal en petites pastilles (22/11, demande d'Amaury : mieux distinguer, orange de la charte) :
 * écran partagé (pastille orange pleine), caméra (contour orange), micro (orange ; coupé = rouge barré), son coupé.
 */
B.voiceStateIcons = (info = {}, size = 12, { onlyOff = false } = {}) => {
  const out = [];
  if (info.rec) out.push(`<span class="vs-badge vs-rec" title="${esc(tr('Enregistre la réunion'))}" aria-label="${esc(tr('Enregistre la réunion'))}">${icon('rec', size)}</span>`);
  if (onlyOff) { // bandeau du salon et barre « Vocal connecté » : seulement ce qui est coupé (22/11, Amaury)
    if (info.deafened) out.push(`<span class="vs-badge vs-off" title="${esc(tr('Son coupé'))}" aria-label="${esc(tr('Son coupé'))}">${icon('headoff', size)}</span>`);
    else if (info.muted || info.noMic) out.push(`<span class="vs-badge vs-off" title="${esc(tr('Micro coupé'))}" aria-label="${esc(tr('Micro coupé'))}">${icon('micoff', size)}</span>`);
    return out.length ? `<span class="vs-badges">${out.join('')}</span>` : '';
  }
  if (info.screen) out.push(`<span class="vs-badge vs-screen" title="${esc(tr('Partage son écran'))}" aria-label="${esc(tr('Partage son écran'))}">${icon('screen', size)}</span>`);
  if (info.cam) out.push(`<span class="vs-badge vs-cam" title="${esc(tr('Caméra allumée'))}" aria-label="${esc(tr('Caméra allumée'))}">${icon('video', size)}</span>`);
  if (info.deafened) out.push(`<span class="vs-badge vs-off" title="${esc(tr('Son coupé'))}" aria-label="${esc(tr('Son coupé'))}">${icon('headoff', size)}</span>`);
  else if (info.muted || info.noMic) out.push(`<span class="vs-badge vs-off" title="${esc(tr('Micro coupé'))}" aria-label="${esc(tr('Micro coupé'))}">${icon('micoff', size)}</span>`);
  else out.push(`<span class="vs-badge vs-mic" title="${esc(tr('Micro ouvert'))}" aria-label="${esc(tr('Micro ouvert'))}">${icon('mic', size)}</span>`);
  return `<span class="vs-badges">${out.join('')}</span>`;
};

// Qui est dans le vocal : seulement dans la liste des salons (avatar, anneau quand on parle, clic droit = volume).
// Plus d'avatars dans la barre « Vocal connecté » ni dans le bandeau du salon (22/11, Apo).

/** Barre « en vocal » dans la barre latérale : visible partout tant qu'on est connecté */
B.renderVoiceBar = () => {
  const bar = $('#voice-bar');
  const v = B.voice;
  if (!bar) return;
  if (!v) { bar.classList.add('hidden'); bar.innerHTML = ''; return; }
  const states = [...v.peers.values()].map((p) => p.pc.connectionState);
  const status = v.connecting ? tr('Connexion…')
    : states.some((s) => s === 'failed') ? tr('Connexion difficile avec certains membres')
      : tr('Vocal connecté');
  bar.classList.remove('hidden');
  bar.innerHTML = `
    <a class="voice-where" href="#/p/${v.project.id}/discussion/${v.channel.id}">
      <strong class="${v.connecting ? '' : 'ok'}">${icon('volume', 14)} ${status}</strong>
      <span>#${esc(v.channel.name)} · ${esc(v.project.name)}</span>
    </a>
    ${v.noMic ? `<div class="voice-warning">${icon('micoff', 14)} ${tr('Aucun micro : on ne vous entend pas.')}</div>` : ''}
    <div class="voice-controls">
      <button class="icon-btn ${v.muted || v.deafened ? 'off' : ''}" data-voice="mute" title="${v.muted ? tr('Réactiver le micro') : tr('Couper le micro')} · ${tr('clic droit : choisir le micro')}">${icon(v.muted || v.deafened ? 'micoff' : 'mic', 17)}</button>
      <button class="icon-btn ${v.deafened ? 'off' : ''}" data-voice="deafen" title="${v.deafened ? tr('Réactiver le son') : tr('Couper le son')} · ${tr('clic droit : sortie et volume')}">${icon(v.deafened ? 'headoff' : 'headphones', 17)}</button>
      <button class="icon-btn ${v.cam ? 'on' : ''}" data-voice="camera" title="${v.cam ? tr('Couper la caméra') : tr('Allumer la caméra')} · ${tr('clic droit : choisir la caméra')}">${icon(v.cam ? 'video' : 'videooff', 17)}</button>
      ${B.canShareScreen() ? `<button class="icon-btn ${v.screen ? 'on' : ''}" data-voice="screen" title="${v.screen ? tr('Arrêter le partage d\'écran') : tr('Partager l\'écran')}">${icon(v.screen ? 'screenoff' : 'screen', 17)}</button>` : ''}
      <button class="icon-btn ${v.rec ? 'rec-on' : ''}" data-voice="record" title="${v.rec ? tr('Arrêter l’enregistrement') : tr('Enregistrer la réunion')}" aria-label="${v.rec ? tr('Arrêter l’enregistrement') : tr('Enregistrer la réunion')}">${icon('rec', 17)}</button>
      <button class="icon-btn leave" data-voice="leave" title="${tr('Quitter le vocal')}">${icon('hangup', 17)}</button>
    </div>
    ${voiceRecording(v.people) ? voiceRecBadge() : ''}
    <div class="voice-quota">${quotaHtml(v.people)}</div>`;
};

/** « Vocal 3/6 · Caméras 2/6 » */
function quotaHtml(people) {
  const cams = [...people.entries()].filter(([uid, i]) => (uid === B.me.id && B.voice ? Boolean(sentVideo(B.voice)) : hasVideo(i))).length;
  return `<span title="${tr('Personnes dans le vocal')}">${icon('headphones', 12)} ${people.size}/${VOICE_MAX}</span>
    <span title="${tr('Vidéos (caméras et écrans partagés)')}">${icon('video', 12)} ${cams}/${VIDEO_MAX}</span>`;
}
B.voiceQuotaHtml = quotaHtml;

// Les éléments <video> sont gardés d'un affichage à l'autre (pas d'écran noir à chaque mise à jour)
const videoEls = new Map(); // uid -> <video>
function videoEl(uid, stream, mine) {
  let el = videoEls.get(uid);
  if (!el) {
    el = document.createElement('video');
    el.autoplay = true;
    el.muted = true;      // le son passe par le vocal, pas par la vidéo
    el.playsInline = true;
    videoEls.set(uid, el);
  }
  el.classList.toggle('mirror', Boolean(mine)); // ma caméra en miroir, jamais un écran
  if (el.srcObject !== stream) el.srcObject = stream;
  el.play().catch(() => {});
  return el;
}

/**
 * Colonne vidéo (22/11, demande d'Amaury) : caméras et écrans partagés de chacun, à droite de l'app,
 * visible depuis n'importe quelle page tant qu'on est dans un vocal avec au moins une vidéo.
 * Mon propre écran partagé y apparaît aussi (« ce que voient les autres »).
 * Deux tailles (réglage de ce poste, store 'video:dock') : « col » = colonne à droite, « mini » = petit lecteur
 * flottant (une seule vidéo : un écran partagé d'abord). Chaque vidéo a son bouton « Plein écran ».
 * Téléphone : toujours le petit lecteur (la place manque pour une colonne).
 */
function videoTiles(v) {
  const tiles = [];
  if (sentVideo(v)) tiles.push({ uid: B.me.id, mine: true, screen: Boolean(v.screen) });
  for (const [uid, info] of v.people) {
    const p = v.peers.get(uid);
    if (uid !== B.me.id && hasVideo(info) && p?.videoStream) tiles.push({ uid, stream: p.videoStream, screen: Boolean(info.screen) });
  }
  // Les écrans des autres d'abord, puis le mien, puis les caméras
  const rank = (t) => (t.screen ? (t.mine ? 1 : 0) : 2);
  return tiles.sort((a, b) => rank(a) - rank(b));
}
/** Fenêtre à part (image dans l'image du navigateur, Electron compris) : seulement si le navigateur sait le faire */
const pipOk = () => Boolean(document.pictureInPictureEnabled && HTMLVideoElement.prototype.requestPictureInPicture);
const dockNarrow = () => innerWidth < 1000; // téléphone, petite fenêtre : la colonne mangerait la page
const dockMode = () => (dockNarrow() ? 'mini' : store.get('video:dock', 'col') === 'mini' ? 'mini' : 'col');

B.renderVideoDock = () => {
  const v = B.voice;
  let dock = $('#video-dock');
  const tiles = v ? videoTiles(v) : [];
  for (const uid of [...videoEls.keys()]) if (!tiles.some((t) => t.uid === uid)) { videoEls.get(uid).srcObject = null; videoEls.delete(uid); }
  const app = $('#app');
  if (!tiles.length || !app) {
    dock?.remove();
    app?.classList.remove('has-dock');
    return;
  }
  if (!dock) {
    dock = document.createElement('aside');
    dock.id = 'video-dock';
    dock.setAttribute('aria-label', tr('Vidéos du vocal'));
    app.appendChild(dock);
  }
  const mode = dockMode();
  const shown = mode === 'mini' ? tiles.slice(0, 1) : tiles;
  dock.className = `video-dock ${mode}`;
  app.classList.toggle('has-dock', mode === 'col');
  const label = (t) => (t.screen
    ? (t.mine ? tr('Votre écran partagé') : tr('Écran de {name}', { name: B.person(t.uid).display_name }))
    : (t.mine ? tr('Vous') : B.person(t.uid).display_name));
  const key = shown.map((t) => `${t.uid}:${t.screen}`).join('|') + mode + tiles.length;
  if (dock.dataset.key !== key) {
    dock.dataset.key = key;
    dock.innerHTML = `
      <div class="dock-head">
        <span class="dock-title">${icon('video', 15)} ${tr('En vidéo')} <span class="dock-n">${tiles.length}</span></span>
        ${dockNarrow() ? '' : `<button class="icon-btn" data-dock="${mode === 'col' ? 'mini' : 'col'}" title="${mode === 'col' ? tr('Lecteur réduit') : tr('Agrandir en colonne')}" aria-label="${mode === 'col' ? tr('Lecteur réduit') : tr('Agrandir en colonne')}">${icon(mode === 'col' ? 'shrink' : 'dock', 17)}</button>`}
      </div>
      <div class="dock-tiles">${shown.map((t) => `<div class="video-tile ${t.screen ? 'screen' : ''} ${t.mine ? 'mine' : ''}" data-vid="${esc(t.uid)}" data-person="${esc(t.uid)}">
        <span class="video-name">${icon(t.screen ? 'screen' : 'video', 12)} <span translate="no">${esc(label(t))}</span></span>
        ${pipOk() ? `<button class="icon-btn video-pip" data-vpip title="${tr('Ouvrir dans une autre fenêtre')}" aria-label="${tr('Ouvrir dans une autre fenêtre')}">${icon('popout', 16)}</button>` : ''}
        <button class="icon-btn video-full" data-vfull title="${tr('Plein écran')}" aria-label="${tr('Plein écran')}">${icon('expand', 16)}</button></div>`).join('')}</div>
      ${mode === 'mini' && tiles.length > 1 && !dockNarrow() ? `<button class="link small dock-more" data-dock="col">${tr(tiles.length - 1 > 1 ? '+ {n} autres vidéos' : '+ {n} autre vidéo', { n: tiles.length - 1 })}</button>` : ''}`;
  }
  for (const t of shown) {
    const tile = $(`.video-tile[data-vid="${CSS.escape(t.uid)}"]`, dock);
    if (!tile) continue;
    const el = t.mine ? videoEl(t.uid, mineStream(v), !t.screen) : videoEl(t.uid, t.stream);
    if (el.parentNode !== tile) tile.prepend(el);
  }
};

/** Flux de mon aperçu, gardé tant que la caméra est la même */
function mineStream(v) {
  const track = sentVideo(v);
  if (v.previewFor !== track) { v.preview = new MediaStream([track]); v.previewFor = track; }
  return v.preview;
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-voice]');
  if (!b) return;
  const action = b.dataset.voice;
  if (action === 'mute') B.voiceToggleMute();
  if (action === 'deafen') B.voiceToggleDeafen();
  if (action === 'camera') B.voiceToggleCamera().catch(B.error);
  if (action === 'screen') B.voiceToggleScreen().catch(B.error);
  if (action === 'leave') B.voiceLeave();
  if (action === 'record') B.voiceToggleRecord().catch(B.error);
});
B.on('voice', () => { B.renderVoiceBar(); B.renderVideoDock(); });
addEventListener('resize', debounce(() => B.renderVideoDock(), 300));

// Colonne vidéo : agrandir / réduire, plein écran d'une vidéo
document.addEventListener('click', (e) => {
  const d = e.target.closest('[data-dock]');
  if (d) { store.set('video:dock', d.dataset.dock); return B.renderVideoDock(); }
  // Ouvrir une vidéo dans une autre fenêtre (à poser sur un 2e écran) ; recliquer = la ramener
  const pip = e.target.closest('[data-vpip]');
  if (pip) {
    const video = $('video', pip.closest('.video-tile'));
    if (!video) return;
    if (document.pictureInPictureElement === video) document.exitPictureInPicture().catch(() => {});
    else video.requestPictureInPicture().catch((err) => B.error(new Error(tr('Impossible d’ouvrir la vidéo dans une autre fenêtre.') + ` (${err.message})`)));
    return;
  }
  const f = e.target.closest('[data-vfull]');
  if (!f) return;
  const tile = f.closest('.video-tile');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else tile?.requestFullscreen?.().catch(() => {});
});

// Double-clic sur une vidéo : plein écran (Échap pour sortir)
document.addEventListener('dblclick', (e) => {
  const tile = e.target.closest('.video-tile');
  if (!tile) return;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else tile.requestFullscreen?.().catch(() => {});
});

// ---------------------------------------------------------------------
// Clic droit : micro / casque (choix de l'appareil, volume) et volume d'une personne
// ---------------------------------------------------------------------

document.addEventListener('contextmenu', async (e) => {
  const v = B.voice;
  const cam = e.target.closest('[data-voice="camera"]');
  if (v && cam) {
    e.preventDefault();
    const list = await B.listVideoDevices().catch(() => []);
    const cur = B.voiceDevices().cam;
    const item = (id, label) => `<button class="pop-item ${id === cur ? 'on' : ''}" data-dev="${esc(id)}">${id === cur ? icon('check', 14) : '<i class="pop-space"></i>'} <span>${esc(label)}</span></button>`;
    const menu = B.popMenu(e.clientX, e.clientY, `
      <div class="pop-title">${icon('video', 15)} ${tr('Caméra')}</div>
      ${item('', tr('Par défaut (Windows)'))}
      ${list.map((d, i) => item(d.deviceId, d.label || `${tr('Caméra')} ${i + 1}`)).join('')}
      ${list.length ? '' : `<p class="pop-note">${tr('Aucune caméra détectée')}</p>`}`);
    menu.addEventListener('click', async (ev) => {
      const b = ev.target.closest('[data-dev]');
      if (!b) return;
      B.closePopMenu();
      await B.voiceSwitchCamera(b.dataset.dev).catch(B.error);
    });
    return;
  }
  const btn = e.target.closest('[data-voice="mute"], [data-voice="deafen"]');
  const person = e.target.closest('.ch-voice-person[data-person], .video-tile[data-person]');
  if (!v || (!btn && !person)) return;
  e.preventDefault();

  if (person) {
    const uid = person.dataset.person;
    if (uid === B.me.id || !v.people.has(uid)) return;
    const name = B.person(uid).display_name;
    const menu = B.popMenu(e.clientX, e.clientY, `
      <div class="pop-title">${avatar(B.person(uid), 20)} <span translate="no">${esc(name)}</span></div>
      <label class="pop-label">${tr('Volume de {name}', { name: esc(name) })}</label>
      <div class="pop-range"><input type="range" min="0" max="200" step="5" value="${Math.round(B.voicePersonVolume(uid) * 100)}" /><span></span></div>
      <button class="pop-item" data-reset>${tr('Volume normal (100 %)')}</button>`);
    const range = $('input', menu);
    const show = () => { $('.pop-range span', menu).textContent = `${range.value} %`; };
    show();
    range.oninput = () => { B.voiceSetPersonVolume(uid, Number(range.value) / 100); show(); };
    $('[data-reset]', menu).onclick = () => { range.value = 100; range.oninput(); };
    return;
  }

  const isMic = btn.dataset.voice === 'mute';
  const { mics, speakers } = await B.listAudioDevices().catch(() => ({ mics: [], speakers: [] }));
  const list = isMic ? mics : speakers;
  const cur = isMic ? B.voiceDevices().mic : B.voiceDevices().speaker;
  const item = (id, label) => `<button class="pop-item ${id === cur ? 'on' : ''}" data-dev="${esc(id)}">${id === cur ? icon('check', 14) : '<i class="pop-space"></i>'} <span>${esc(label)}</span></button>`;
  const menu = B.popMenu(e.clientX, e.clientY, `
    <div class="pop-title">${icon(isMic ? 'mic' : 'headphones', 15)} ${isMic ? tr('Micro') : tr('Haut-parleur / casque')}</div>
    ${item('', tr('Par défaut (Windows)'))}
    ${list.map((d, i) => item(d.deviceId, d.label || `${isMic ? tr('Micro') : tr('Sortie')} ${i + 1}`)).join('')}
    ${isMic && !list.length ? `<p class="pop-note">${tr('Aucun micro détecté')}</p>` : ''}
    ${isMic ? '' : `<label class="pop-label">${tr('Volume du vocal')}</label>
      <div class="pop-range"><input type="range" min="0" max="100" step="5" value="${Math.round(B.voiceOutVolume() * 100)}" /><span></span></div>`}`);
  menu.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-dev]');
    if (!b) return;
    B.closePopMenu();
    if (isMic) await B.voiceSwitchMic(b.dataset.dev).catch(B.error);
    else B.voiceSetSpeaker(b.dataset.dev);
  });
  const range = $('input[type=range]', menu);
  if (range) {
    const show = () => { $('.pop-range span', menu).textContent = `${range.value} %`; };
    show();
    range.oninput = () => { B.voiceSetOutVolume(Number(range.value) / 100); show(); };
  }
});

/**
 * Bandeau vocal en haut d'un salon : qui est dedans + Rejoindre / Quitter.
 * Quand je n'y suis pas, on « regarde » le vocal sans y entrer (présence seule).
 */
B.voiceStrip = (el, project, channel) => {
  let peek = null;
  let peekPeople = new Map();
  let busy = false;
  let alive = true;

  const inRoom = () => B.voice?.channel.id === channel.id;

  const render = () => {
    if (!alive) return;
    el.classList.toggle('in-room', inRoom()); // téléphone : le bandeau reste ouvert quand on est dans le vocal
    const people = inRoom() ? B.voice.people : peekPeople;
    const full = !inRoom() && people.size >= VOICE_MAX;
    el.innerHTML = `
      <span class="voice-strip-title">${icon('headphones', 16)} ${tr('Vocal')}</span>
      ${people.size ? '' : `<span class="muted small">${tr('Personne pour le moment.')}</span>`}
      <span class="spacer"></span>
      ${full ? `<span class="muted small">${tr('Vocal complet ({n} personnes maximum).', { n: VOICE_MAX })}</span>` : ''}
      ${inRoom() && B.voice.noMic ? `<span class="voice-warning">${icon('micoff', 14)} ${tr('Aucun micro détecté ou micro désactivé : vous entendez les autres, mais ils ne vous entendent pas.')}</span>` : ''}
      ${people.size && voiceRecording(people) ? voiceRecBadge() : ''}
      ${people.size ? `<span class="voice-quota light">${quotaHtml(people)}</span>` : ''}
      ${inRoom()
        ? `<button class="btn small ${B.voice.cam ? 'primary' : ''}" data-voice="camera" title="${tr('clic droit : choisir la caméra')}">${icon(B.voice.cam ? 'video' : 'videooff', 15)} ${B.voice.cam ? tr('Couper la caméra') : tr('Caméra')}</button>
           ${B.canShareScreen() ? `<button class="btn small ${B.voice.screen ? 'primary' : ''}" data-voice="screen">${icon(B.voice.screen ? 'screenoff' : 'screen', 15)} ${B.voice.screen ? tr('Arrêter le partage') : tr('Partager l\'écran')}</button>` : ''}
           <button class="btn small ${B.voice.rec ? 'rec-on' : ''}" data-voice="record">${icon('rec', 15)} ${B.voice.rec ? tr('Arrêter l’enregistrement') : tr('Enregistrer')}</button>
           <button class="btn small danger-ghost" data-voice="leave">${icon('hangup', 15)} ${tr('Quitter le vocal')}</button>`
        : `<button class="btn small primary" id="voice-join" ${full || busy ? 'disabled' : ''}>${icon('mic', 15)} ${busy ? tr('Connexion…') : tr('Rejoindre le vocal')}</button>`}
`;
    $('#voice-join', el)?.addEventListener('click', join);
  };

  const startPeek = async () => {
    if (peek || inRoom() || !alive) return;
    const ch = await voiceChannel(project, channel);
    if (!alive || inRoom()) { B.sb.removeChannel(ch); return; }
    peek = ch;
    ch.on('presence', { event: 'sync' }, () => { peekPeople = voicePeople(ch); render(); });
    ch.subscribe();
  };
  const stopPeek = async () => {
    if (!peek) return;
    const ch = peek;
    peek = null;
    peekPeople = new Map();
    await B.sb.removeChannel(ch).catch(() => {});
  };

  async function join() {
    busy = true;
    render();
    try {
      await stopPeek(); // un seul abonnement par vocal
      await B.voiceJoin(project, channel);
    } catch (err) {
      B.error(err);
      startPeek();
    } finally {
      busy = false;
      render();
    }
  }

  const off = B.on('voice', () => {
    if (!inRoom() && !peek && !busy) startPeek();
    render();
  });
  B.onLeave(() => { alive = false; off(); stopPeek(); });

  render();
  startPeek();
};
