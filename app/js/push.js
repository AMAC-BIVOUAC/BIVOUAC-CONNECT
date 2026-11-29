// =====================================================================
// push.js — notifications « app fermée » et réglages de notifications (23/11, Apo ; migration 035)
//
//  • Mes réglages (partout où je suis connecté) : messages privés oui / non, son, vibreur → table notify_prefs.
//  • Mon niveau par projet (onglet Équipe) : 'all' (tous les messages, par défaut), 'mentions' (moi et @tous),
//    'me' (seulement quand on me cite), 'mute' (rien) → table project_notify. Vaut pour l'app ouverte ET fermée.
//  • Cet appareil (web, web app installée, app Android) : abonnement Web Push → save_push_subscription.
//    Windows (Electron) n'en a pas besoin : l'app reste près de l'horloge (Tray) et prévient elle-même.
//  • Après chaque envoi (message, message privé, notification de la cloche), l'app de l'auteur signale l'envoi à la
//    fonction Supabase « push » (B.sendPush), qui prévient les bonnes personnes selon leurs réglages.
// =====================================================================

B.NOTIFY_LEVELS = () => [
  ['all', tr('Tous les messages'), tr('chaque nouveau message des salons et de l\'Atelier')],
  ['mentions', tr('Mentions'), tr('quand on me cite ou qu\'on cite toute l\'équipe (@tous)')],
  ['me', tr('Seulement moi'), tr('seulement quand on me cite (@mon-pseudo)')],
  ['mute', tr('Muet'), tr('aucune notification pour ce projet')]
];

const NS = { prefs: { dm: true, sound: true, vibrate: true }, levels: new Map(), mutes: new Map(), channels: new Map() };
B.notifySettings = NS;

/** Lit mes réglages (au démarrage) ; si les tables n'existent pas encore, garde les valeurs par défaut */
B.loadNotifySettings = async () => {
  if (!B.me) return;
  const [p, l] = await Promise.all([
    B.sb.from('notify_prefs').select('dm, sound, vibrate').eq('user_id', B.me.id).maybeSingle(),
    B.sb.from('project_notify').select('*').eq('user_id', B.me.id)
  ]).catch(() => [{}, {}]);
  if (p?.data) NS.prefs = { ...NS.prefs, ...p.data };
  NS.levels = new Map((l?.data || []).map((r) => [r.project_id, r.level]));
  NS.mutes = new Map((l?.data || []).filter((r) => r.muted_until).map((r) => [r.project_id, r.muted_until]));
  // Réglages par salon (migration 054) : absents tant que la migration n'est pas passée, sans erreur
  const c = await B.sb.from('channel_notify').select('channel_id, level, muted_until').eq('user_id', B.me.id).then((r) => r, () => ({}));
  NS.channels = new Map((c?.data || []).map((r) => [r.channel_id, { level: r.level, muted_until: r.muted_until }]));
};

B.saveNotifyPrefs = async (patch) => {
  NS.prefs = { ...NS.prefs, ...patch };
  const { error } = await B.sb.from('notify_prefs')
    .upsert({ user_id: B.me.id, ...NS.prefs, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) throw error;
};

B.projectNotifyLevel = (projectId) => NS.levels.get(projectId) || 'all';
B.setProjectNotifyLevel = async (projectId, level) => {
  const { error } = await B.sb.from('project_notify')
    .upsert({ user_id: B.me.id, project_id: projectId, level, updated_at: new Date().toISOString() }, { onConflict: 'user_id,project_id' });
  if (error) throw error;
  NS.levels.set(projectId, level);
};

// ---------- Sourdine façon Discord (lot 4 d'Apo, migration 054) ----------
// Clic droit (appui long au téléphone) sur un projet ou un salon : rendre muet (15 min, 1 h, 8 h, 24 h, jusqu'à
// réactivation) et choisir les notifications (tous les messages / @moi seulement / aucune ; « comme le projet » pour un
// salon). En sourdine, on reste prévenu quand on est cité (@moi) ou qu'on répond à son message (choix d'Amaury).
// Même règle dans la fonction push (supabase/functions/push/regles.js, wantsChannelMessage) : les garder identiques.
B.isMutedUntil = (until) => !!until && (until === 'infinity' || Date.parse(until) > Date.now());
B.projectMutedUntil = (pid) => (B.isMutedUntil(NS.mutes.get(pid)) ? NS.mutes.get(pid) : null);
B.channelPref = (chId) => NS.channels.get(chId) || { level: null, muted_until: null };
B.channelMutedUntil = (chId) => { const u = B.channelPref(chId).muted_until; return B.isMutedUntil(u) ? u : null; };
B.setProjectMute = async (pid, until) => {
  const { error } = await B.sb.from('project_notify').upsert({ user_id: B.me.id, project_id: pid, level: B.projectNotifyLevel(pid),
    muted_until: until, updated_at: new Date().toISOString() }, { onConflict: 'user_id,project_id' });
  if (error) throw error;
  if (until) NS.mutes.set(pid, until); else NS.mutes.delete(pid);
  B.emit('mutes');
};
B.setChannelPref = async (chId, patch) => {
  const row = { ...B.channelPref(chId), ...patch };
  const { error } = await B.sb.from('channel_notify').upsert({ user_id: B.me.id, channel_id: chId, level: row.level,
    muted_until: row.muted_until, updated_at: new Date().toISOString() }, { onConflict: 'user_id,channel_id' });
  if (error) throw error;
  NS.channels.set(chId, { level: row.level, muted_until: row.muted_until });
  B.emit('mutes');
};

/** Un message de salon me concerne-t-il ? Niveau du salon, sinon du projet ; sourdine = seulement si on me cite (app ouverte) */
B.levelWants = (projectId, text, repliedToMe = false, channelId = null) => {
  const t = String(text || '');
  const cites = (h) => h && new RegExp(`(^|[^\\w@])@${h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'iu').test(t);
  if (B.projectMutedUntil(projectId) || (channelId && B.channelMutedUntil(channelId))) return repliedToMe || cites(B.me?.handle);
  const level = (channelId && B.channelPref(channelId).level) || B.projectNotifyLevel(projectId);
  if (level === 'mute') return false;
  if (level === 'all' || repliedToMe) return true; // une réponse à mon message compte comme une mention
  if (cites(B.me?.handle)) return true;
  return level === 'mentions' && ['tous', 'all', 'everyone', 'equipe', 'équipe'].some(cites);
};

/** Petite icône « en sourdine » à côté d'un projet ou d'un salon (rien sinon) */
B.mutedMark = (kind, id) => {
  const until = kind === 'channel' ? B.channelMutedUntil(id) : B.projectMutedUntil(id);
  const none = kind === 'channel' ? B.channelPref(id).level === 'mute' : B.projectNotifyLevel(id) === 'mute';
  if (!until && !none) return '';
  const label = until ? tr('Muet {when}', { when: untilText(until) }) : tr('Aucune notification');
  return `<span class="muted-mark" title="${esc(label)}" aria-label="${esc(label)}">${icon('volumeoff', 13)}</span>`;
};

/** Remet à jour les icônes « muet » de tout ce qui est affiché (colonne, Mes projets, salons), sans tout redessiner */
B.paintMuteMarks = () => {
  const paint = (el, kind, id) => {
    el.querySelector('.muted-mark')?.remove();
    const anchor = el.querySelector('.space-name, .channel-name, .chan-top b, h3');
    const html = B.mutedMark(kind, id);
    if (anchor && html) anchor.insertAdjacentHTML('afterend', html);
  };
  $$('[data-space]').forEach((el) => paint(el, 'project', el.dataset.space));
  $$('[data-mute-proj]').forEach((el) => paint(el, 'project', el.dataset.muteProj));
  $$('[data-mute-ch]').forEach((el) => paint(el, 'channel', el.dataset.muteCh));
};
B.on('mutes', () => B.paintMuteMarks());

/** Durées proposées pour la sourdine */
const MUTE_FOR = () => [[15, tr('Pendant 15 minutes')], [60, tr('Pendant 1 heure')], [480, tr('Pendant 8 heures')],
  [1440, tr('Pendant 24 heures')], [0, tr('Jusqu’à ce que je le réactive')]];
const untilText = (u) => u === 'infinity' ? tr('jusqu’à réactivation')
  : tr('jusqu’à {h}', { h: new Date(u).toLocaleString(B.locale(), { weekday: 'short', hour: '2-digit', minute: '2-digit' }) });

/**
 * Le menu de sourdine d'un projet (kind 'project') ou d'un salon (kind 'channel'), ouvert au clic droit / appui long.
 * id = id du projet ou du salon ; name = nom affiché en titre.
 */
B.openMuteMenu = (kind, id, x, y, name = '') => {
  const isCh = kind === 'channel';
  const muted = isCh ? B.channelMutedUntil(id) : B.projectMutedUntil(id);
  const cur = isCh ? (B.channelPref(id).level || '') : B.projectNotifyLevel(id);
  const levels = [...(isCh ? [['', tr('Comme le projet')]] : []), ['all', tr('Tous les messages')], ['me', tr('@moi seulement')], ['mute', tr('Aucune notification')]];
  const shown = cur === 'mentions' ? 'me' : cur; // l'ancien niveau « Mentions » (onglet Équipe) s'affiche avec « @moi seulement »
  const m = B.popMenu(x, y, `
    <div class="pop-title" translate="no">${icon(isCh ? 'hash' : 'folder', 14)} ${esc(name)}</div>
    ${muted
      ? `<button class="pop-item" data-unmute>${icon('volume', 15)} <span>${tr('Réactiver les notifications')}</span><span class="pop-hint">${esc(tr('Muet {when}', { when: untilText(muted) }))}</span></button>`
      : `<div class="pop-label">${icon('volumeoff', 14)} ${isCh ? tr('Rendre ce salon muet') : tr('Rendre ce projet muet')}</div>
         ${MUTE_FOR().map(([min, label]) => `<button class="pop-item" data-mute="${min}"><span>${esc(label)}</span></button>`).join('')}`}
    <div class="pop-label">${icon('bell', 14)} ${tr('Notifications')}</div>
    ${levels.map(([v, label]) => `<button class="pop-item ${v === shown ? 'on' : ''}" data-level="${v}" role="menuitemradio" aria-checked="${v === shown}">
      <span>${esc(label)}</span>${v === shown ? icon('check', 14) : ''}</button>`).join('')}
    <p class="pop-hint pop-note">${tr('En sourdine, vous êtes quand même prévenu quand on vous cite.')}</p>`);
  m.classList.add('mute-menu');
  paintIcons(m);
  const done = (msg) => { B.closePopMenu(); B.toast(msg); B.paintMuteMarks(); };
  m.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-mute], [data-unmute], [data-level]');
    if (!b) return;
    try {
      if (b.hasAttribute('data-unmute')) {
        isCh ? await B.setChannelPref(id, { muted_until: null }) : await B.setProjectMute(id, null);
        return done(tr('Notifications réactivées.'));
      }
      if (b.dataset.mute !== undefined) {
        const min = Number(b.dataset.mute);
        const until = min ? new Date(Date.now() + min * 60000).toISOString() : 'infinity';
        isCh ? await B.setChannelPref(id, { muted_until: until }) : await B.setProjectMute(id, until);
        return done(isCh ? tr('Salon en sourdine {when}.', { when: untilText(until) }) : tr('Projet en sourdine {when}.', { when: untilText(until) }));
      }
      const v = b.dataset.level;
      if (isCh) await B.setChannelPref(id, { level: v || null }); else await B.setProjectNotifyLevel(id, v);
      done(tr('Réglage enregistré.'));
    } catch (err) { B.error(err); }
  });
};

/**
 * Ouvre le menu de sourdine au clic droit, et à l'appui long au doigt (0,5 s), sur tout élément de `root` qui correspond
 * à `selector`. get(el) renvoie { kind, id, name } (ou rien pour ne pas ouvrir de menu).
 */
B.bindMuteMenu = (root, selector, get) => {
  if (!root || root._muteBound) return;
  root._muteBound = true;
  root.addEventListener('contextmenu', (e) => {
    const el = e.target.closest(selector);
    const t = el && get(el);
    if (!t) return;
    e.preventDefault();
    B.openMuteMenu(t.kind, t.id, e.clientX, e.clientY, t.name);
  });
  let timer = null, sx = 0, sy = 0, fired = false;
  root.addEventListener('touchstart', (e) => {
    const el = e.target.closest(selector);
    const t = el && get(el);
    if (!t) return;
    fired = false;
    sx = e.touches[0].clientX; sy = e.touches[0].clientY;
    timer = setTimeout(() => { fired = true; navigator.vibrate?.(15); B.openMuteMenu(t.kind, t.id, sx, sy, t.name); }, 500);
  }, { passive: true });
  const cancel = (e) => {
    if (!timer) return;
    if (e.type === 'touchmove' && Math.hypot(e.touches[0].clientX - sx, e.touches[0].clientY - sy) < 10) return;
    clearTimeout(timer); timer = null;
  };
  root.addEventListener('touchmove', cancel, { passive: true });
  root.addEventListener('touchend', (e) => { cancel(e); if (fired) { e.preventDefault(); fired = false; } });
};

/** Signale un envoi à la fonction « push » (sans attendre, sans erreur visible) */
B.sendPush = (kind, id) => {
  if (!id || !B.me || !B.sb.functions?.invoke) return;
  B.sb.functions.invoke('push', { body: { kind, id } }).catch(() => {});
};

// ---------- Cet appareil (Web Push) ----------

const PUSH_URL = () => `${(window.BIVOUAC_CONFIG || {}).SUPABASE_URL}/functions/v1/push`;
const b64ToBytes = (b64) => {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};
/** Nom lisible de l'appareil, pour s'y retrouver (« Android · app », « Windows · Chrome »…) */
const deviceLabel = () => {
  const ua = navigator.userAgent;
  const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iPhone' : /Windows/i.test(ua) ? 'Windows' : /Mac/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : '';
  const how = B.isAndroidApp?.() ? 'app' : matchMedia('(display-mode: standalone)').matches ? 'web app' : /Edg\//.test(ua) ? 'Edge' : /Firefox/.test(ua) ? 'Firefox' : /Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'navigateur';
  return [os, how].filter(Boolean).join(' · ');
};

B.pushSupported = () => !!(window.BIVOUAC_WEB && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window);

async function currentSub() {
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

/** 'unsupported' | 'denied' | 'on' | 'off' */
B.pushStatus = async () => {
  if (!B.pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const sub = await currentSub().catch(() => null);
  B.pushActive = !!(sub && Notification.permission === 'granted');
  return B.pushActive ? 'on' : 'off';
};

async function saveSub(sub) {
  const j = sub.toJSON();
  const { error } = await B.sb.rpc('save_push_subscription', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_device: deviceLabel() });
  if (error) throw error;
}

/** Active les notifications app fermée sur cet appareil (demande l'autorisation du navigateur) */
B.enablePush = async ({ silent = false } = {}) => {
  if (!B.pushSupported()) throw new Error(tr("Ce navigateur ne sait pas recevoir de notifications quand l'app est fermée."));
  const perm = silent ? Notification.permission : await Notification.requestPermission();
  if (perm !== 'granted') throw new Error(tr('Notifications refusées : autorisez-les dans les réglages du navigateur (cadenas à gauche de l\'adresse), puis réessayez.'));
  const { publicKey } = await fetch(PUSH_URL()).then((r) => r.json()).catch(() => ({}));
  if (!publicKey) throw new Error(tr("Les notifications ne sont pas encore prêtes côté serveur. Réessayez un peu plus tard."));
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
  await saveSub(sub);
  B.pushActive = true;
};

/** Coupe les notifications app fermée sur cet appareil */
B.disablePush = async () => {
  const sub = await currentSub().catch(() => null);
  if (!sub) return;
  await B.sb.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
  await sub.unsubscribe().catch(() => {});
  B.pushActive = false;
};

/** Au démarrage : cet appareil reste rattaché à la personne connectée (changement de compte compris).
 *  Autorisation déjà donnée mais abonnement perdu (navigateur qui l'a renouvelé, données effacées, nouvelle APK) :
 *  on le refait sans rien demander, sinon l'appareil ne recevrait plus rien sans que personne ne le sache (v0.8.93). */
B.refreshPush = async () => {
  if (!B.pushSupported() || Notification.permission !== 'granted') return;
  let sub = await currentSub().catch(() => null);
  if (!sub) {
    try { await B.enablePush({ silent: true }); return; } catch { B.pushActive = false; return; }
  }
  B.pushActive = true;
  await saveSub(sub).catch(() => {});
};

/** Notification d'essai sur mes appareils : renvoie { devices, sent, failed } (fonction « push », kind 'test') */
B.testPush = async () => {
  const { data, error } = await B.sb.functions.invoke('push', { body: { kind: 'test' } });
  if (error) throw new Error(tr("Le serveur des notifications ne répond pas. Réessayez dans un moment."));
  return data || { devices: 0, sent: 0, failed: 0 };
};

/** Mes appareils qui reçoivent les notifications app fermée (le mien est signalé) */
B.listPushDevices = async () => {
  const [{ data }, sub] = await Promise.all([
    B.sb.from('push_subscriptions').select('id, device, endpoint, created_at, last_ok_at').order('created_at', { ascending: false }),
    B.pushSupported() ? currentSub().catch(() => null) : null
  ]);
  return (data || []).map((d) => ({ ...d, mine: !!(sub && sub.endpoint === d.endpoint) }));
};
B.removePushDevice = async (id) => {
  const { error } = await B.sb.from('push_subscriptions').delete().eq('id', id);
  if (error) throw error;
};

/** Avant de se déconnecter : cet appareil ne reçoit plus rien pour ce compte */
B.forgetPushDevice = async () => {
  const sub = B.pushSupported() ? await currentSub().catch(() => null) : null;
  if (sub) await B.sb.from('push_subscriptions').delete().eq('endpoint', sub.endpoint).then(() => {}, () => {});
};

/** Proposé sur téléphone / web app installée / app Android tant que ce n'est pas activé (v0.8.93) :
 *  avant, la question ne venait qu'une fois, 20 s, et disparaissait pour toujours : beaucoup ne l'avaient jamais vue.
 *  Maintenant : de nouveau tous les 3 jours, jusqu'à « Activer » ou « Ne plus proposer ». */
const OFFER_EVERY_MS = 3 * 24 * 3600 * 1000;
B.offerPush = async () => {
  if (store.get('push:never') || (await B.pushStatus()) !== 'off') return;
  if (!B.isPhone?.() && !matchMedia('(display-mode: standalone)').matches && !B.isAndroidApp?.()) return;
  const last = Number(store.get('push:offered-at')) || 0;
  if (Date.now() - last < OFFER_EVERY_MS) return;
  store.set('push:offered-at', Date.now());
  B.toast(tr("Être prévenu des messages même quand l'app est fermée ?"), {
    timeout: 30000,
    actions: [[tr('Activer'), 'primary', () => B.enablePush().then(() => B.toast(tr('Notifications activées sur cet appareil.'), { type: 'success' }), (e) => B.toast(esc(e.message), { type: 'error', timeout: 9000 }))],
      [tr('Plus tard'), '', () => {}],
      [tr('Ne plus proposer'), '', () => store.set('push:never', true)]]
  });
};

// Clic sur une notification alors que l'app est déjà ouverte : le service worker demande d'aller au bon endroit.
// Abonnement renouvelé par le navigateur (pushsubscriptionchange dans sw.js) : on enregistre le nouveau.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type === 'bivouac:push-renewed' && B.me) { B.refreshPush().catch(() => {}); return; }
    const link = e.data?.type === 'bivouac:open' && e.data.link;
    if (typeof link === 'string' && /^#\/[\w\-/]*$/.test(link)) location.hash = link;
  });
}
