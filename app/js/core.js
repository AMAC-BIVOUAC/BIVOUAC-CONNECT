// =====================================================================
// core.js — connexion au serveur (Supabase) et données partagées
//   B.sb          : client Supabase
//   B.me          : mon profil
//   B.projects    : mes projets (avec membres et avancement)
//   B.profiles    : Map id -> profil de toutes les personnes de mes projets
// =====================================================================

const cfg = window.BIVOUAC_CONFIG || {};
B.configured = Boolean(cfg.SUPABASE_URL && !cfg.SUPABASE_URL.includes('VOTRE-PROJET'));
// « Rester connecté » (25/11, Apo ; coché par défaut) : session gardée dans localStorage (survit à la fermeture),
// sinon dans sessionStorage (oubliée à la fermeture de l'onglet ou de l'app). Le choix est lu à chaque accès.
B.rememberMe = () => { try { return localStorage.getItem('bivouac:remember') !== 'false'; } catch { return true; } };
B.setRememberMe = (on) => { try { localStorage.setItem('bivouac:remember', on ? 'true' : 'false'); } catch { /* stockage refusé */ } };
const authStorage = {
  getItem(k) {
    try { return (B.rememberMe() ? localStorage : sessionStorage).getItem(k); } catch { return null; }
  },
  setItem(k, v) {
    try {
      const keep = B.rememberMe();
      (keep ? localStorage : sessionStorage).setItem(k, v);
      (keep ? sessionStorage : localStorage).removeItem(k);
    } catch { /* stockage refusé : session pour cette page seulement */ }
  },
  removeItem(k) {
    try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch { /* idem */ }
  }
};
B.sb = B.configured
  ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, storage: authStorage }
    })
  : null;

// ---------------------------------------------------------------------
// Stockage des fichiers (v0.9.29, 20/12, Apo ; migration 065) : Cloudflare R2.
// B.stockage.from(bucket) s'utilise comme B.stockage.from(bucket) (upload, createSignedUrl, createSignedUrls,
// remove) : TOUT accès aux fichiers passe par lui, jamais par B.sb.storage directement. Il demande à la fonction serveur
// « fichiers » une adresse signée (la base vérifie les droits et les limites), puis parle directement à R2.
// Tant que R2 n'est pas branché (réponse { mode: 'supabase' }) ou si la fonction n'existe pas encore, il fait comme avant
// (stockage Supabase). Un fichier pas encore copié sur R2 est servi depuis Supabase par la fonction elle-même.
// ---------------------------------------------------------------------
B.stockage = (() => {
  let mode = null, modeAt = 0;
  const KEEP_MS = 10 * 60 * 1000; // « R2 pas branché » est revérifié toutes les 10 minutes
  /** Appelle la fonction ; null = faire comme avant (stockage Supabase) */
  async function call(body) {
    if (mode === 'supabase' && Date.now() - modeAt < KEEP_MS) return null;
    if (!B.sb?.functions?.invoke) return null;
    let res;
    try { res = await B.sb.functions.invoke('fichiers', { body }); } catch { return null; }
    const { data, error } = res || {};
    if (error) {
      let msg = null;
      try { msg = (await error.context?.json?.())?.error; } catch { /* réponse sans JSON */ }
      if (msg) throw new Error(msg);
      // Fonction pas encore déployée, ou injoignable : le stockage Supabase marche toujours
      if (error.context?.status === 404 || /Fetch|Relay/.test(error.name || '')) return null;
      throw error;
    }
    if (!data || data.mode === 'supabase' || !(data.url || data.urls || 'removed' in data)) {
      mode = 'supabase'; modeAt = Date.now();
      return null;
    }
    mode = 'r2'; modeAt = Date.now();
    return data;
  }
  const wrap = async (fn) => { try { return await fn(); } catch (error) { return { data: null, error }; } };
  return {
    from(bucket) {
      const old = () => B.sb.storage.from(bucket);
      return {
        upload: (path, blob, opts = {}) => wrap(async () => {
          const r = await call({ action: 'upload', bucket, path, size: blob.size, type: opts.contentType || blob.type || '' });
          if (!r) return old().upload(path, blob, opts);
          const put = await fetch(r.url, { method: 'PUT', headers: r.headers || {}, body: blob });
          if (!put.ok) {
            await call({ action: 'remove', bucket, paths: [path] }).catch(() => {});
            throw new Error(tr('Envoi du fichier impossible (erreur {n}).', { n: put.status }));
          }
          return { data: { path }, error: null };
        }),
        createSignedUrls: (paths, expires = 300) => wrap(async () => {
          const r = await call({ action: 'sign', bucket, paths, expires });
          if (!r) return old().createSignedUrls(paths, expires);
          return { data: r.urls, error: null };
        }),
        createSignedUrl: (path, expires = 300, opts = {}) => wrap(async () => {
          const r = await call({ action: 'sign', bucket, paths: [path], expires, download: opts.download || null });
          if (!r) return old().createSignedUrl(path, expires, opts);
          const u = r.urls?.[0];
          if (!u?.signedUrl) return { data: null, error: new Error('Object not found') };
          return { data: { signedUrl: u.signedUrl }, error: null };
        }),
        remove: (paths) => wrap(async () => {
          const r = await call({ action: 'remove', bucket, paths });
          if (!r) return old().remove(paths);
          return { data: paths, error: null };
        })
      };
    },
    /** Mes notes vocales sur R2 (suppression de mon compte) ; celles encore sur Supabase sont effacées par account.js */
    removeMyNotes: () => wrap(() => call({ action: 'remove_my_notes' }))
  };
})();

B.me = null;
B.projects = [];
B.profiles = new Map();
B.members = new Map(); // projectId -> [{ user_id, role }]

// ---------------------------------------------------------------------
// Profil
// ---------------------------------------------------------------------

/**
 * Compte supprimé ou fermé pendant que l'app est ouverte : le jeton de connexion reste valable jusqu'à son expiration,
 * mais la base ne trouve plus le profil (PostgREST PGRST116, « Cannot coerce the result to a single JSON object »).
 * On vérifie auprès de Supabase Auth ; si le compte n'existe plus, on déconnecte proprement (visite guidée et fenêtre
 * fermées, message sur l'écran de connexion) au lieu de laisser la personne bloquée sur une erreur incompréhensible.
 */
B.accountGone = async () => {
  const { data, error } = await B.sb.auth.getUser();
  if (data?.user && !error) return false;
  B.stopTour?.();
  B.closeModal?.();
  store.set('account-gone', 1);
  await B.sb.auth.signOut({ scope: 'local' }).catch(() => {});
  return true;
};
const profileError = async (error) => {
  if (error?.code === 'PGRST116' && (await B.accountGone().catch(() => false))) return new Error('compte:introuvable');
  return error;
};

B.loadMe = async (userId) => {
  const { data, error } = await B.sb.from('profiles').select('*').eq('id', userId).single();
  if (error) throw await profileError(error);
  B.me = data;
  B.profiles.set(data.id, data);
  B.paintLevel();
  return data;
};

/** Mode « Je débute » (par défaut, décision d'équipe du 09/12, audit d'épuration) : les fonctions avancées sont masquées
 *  par la classe `lvl-debutant` sur <body> (bloc « Mode Je débute » en fin de styles.css). « J'ai l'habitude » (Paramètres)
 *  montre tout. Nouvelle fonction avancée = un sélecteur de plus dans ce bloc, jamais un test dans chaque page. */
B.isBeginner = () => B.me?.level !== 'habitue';
B.paintLevel = () => document.body.classList.toggle('lvl-debutant', B.isBeginner());

B.updateMe = async (patch) => {
  const { data, error } = await B.sb.from('profiles').update(patch).eq('id', B.me.id).select().single();
  if (error) throw await profileError(error);
  B.me = data;
  B.profiles.set(data.id, data);
  B.paintLevel();
  B.emit('me');
  return data;
};

B.person = (id) => B.profiles.get(id) || { id, display_name: tr('Ancien membre'), handle: 'inconnu', ai_providers: [], connector_providers: [] };

// ---------------------------------------------------------------------
// Projets, membres, avancement
// ---------------------------------------------------------------------

B.loadProjects = async () => {
  const [{ data: projects, error: e1 }, { data: members, error: e2 }, { data: tasks, error: e3 }] =
    await Promise.all([
      B.sb.from('projects').select('*').order('created_at'),
      B.sb.from('project_members').select('*, profiles(*)'), // guest_channel : invité limité à un salon (migration 050)
      B.sb.from('tasks').select('project_id, status')
    ]);
  if (e1 || e2 || e3) throw e1 || e2 || e3;

  B.members.clear();
  for (const m of members) {
    if (m.profiles) B.profiles.set(m.user_id, m.profiles);
    if (!B.members.has(m.project_id)) B.members.set(m.project_id, []);
    B.members.get(m.project_id).push({ user_id: m.user_id, role: m.role, joined_at: m.joined_at, guest_channel: m.guest_channel || null });
  }
  B.projects = projects.map((p) => {
    const t = tasks.filter((x) => x.project_id === p.id);
    const done = t.filter((x) => x.status === 'done').length;
    const ms = B.members.get(p.id) || [];
    const aiCount = ms.reduce((n, m) => n + aisOf(B.person(m.user_id)).length, 0);
    return {
      ...p,
      memberCount: ms.length,
      aiCount,
      taskCount: t.length,
      progress: t.length ? Math.round((done / t.length) * 100) : 0
    };
  });
  B.emit('projects');
  return B.projects;
};

B.project = (id) => B.projects.find((p) => p.id === id);
B.projectMembers = (id) => (B.members.get(id) || []).map((m) => ({ ...B.person(m.user_id), role: m.role }));

B.createProject = async (name, description, color) => {
  const { data, error } = await B.sb.rpc('create_project', { p_name: name, p_description: description, p_color: color });
  if (error) throw error;
  await B.loadProjects();
  return data;
};

/**
 * Où arrive quelqu'un qui vient de rejoindre un projet (07/12, Amaury) : le chemin, avec le sommet en haut
 * (`…/projet/sommet` ouvre « Fixer le sommet » s'il n'est pas encore fixé). Jamais la Discussion.
 */
B.arrivalHash = (pid) => `#/p/${pid}/projet/sommet`;

/** Rejoindre avec un code d'invitation ou un lien d'invitation collé */
B.joinProject = async (codeOrLink) => {
  const { data, error } = await B.sb.rpc('join_project', { code: inviteCodeFrom(codeOrLink) });
  if (error) throw error;
  await B.loadProjects();
  return data;
};

/**
 * Utilise un code d'invitation, de projet OU « découvrir » (migration 051) : { project } ou { discover: { inviter, addInviter } }.
 * Un code inconnu des projets est essayé comme invitation « découvrir » ; sinon l'erreur du projet est gardée.
 */
B.useInviteCode = async (codeOrLink) => {
  try {
    return { project: await B.joinProject(codeOrLink) };
  } catch (err) {
    if (!/invite:invalide/.test(err?.message || '')) throw err;
    const { data, error } = await B.sb.rpc('take_discover_invite', { p_code: inviteCodeFrom(codeOrLink) });
    if (error) throw (/invite:invalide/.test(error.message) ? err : error);
    const row = Array.isArray(data) ? data[0] : data;
    const discover = { inviter: row?.inviter_name || '', addInviter: !!row?.add_inviter };
    store.set('discover-from', { ...discover, until: Date.now() + 30 * 864e5 });
    return { discover };
  }
};
/** Invitation « découvrir » reçue sur ce poste, pas encore suivie d'un premier projet (sinon null) */
B.discoverFrom = () => {
  const v = store.get('discover-from');
  return v && v.until > Date.now() ? v : null;
};

// ---------------------------------------------------------------------
// Statuts et invitations (Créateur / Administrateur / Membre)
// ---------------------------------------------------------------------

B.myRole = (projectId) => (B.members.get(projectId) || []).find((m) => m.user_id === B.me?.id)?.role || null;
B.canInvite = (projectId) => ['owner', 'admin'].includes(B.myRole(projectId));
/** Invité limité à un salon (migration 050) : le salon, sinon null */
B.guestChannel = (projectId) => (B.members.get(projectId) || []).find((m) => m.user_id === B.me?.id && m.role === 'guest')?.guest_channel || null;
B.isGuest = (projectId) => B.myRole(projectId) === 'guest';
B.createGuestInvite = async (projectId, channelId) => {
  const { data, error } = await B.sb.rpc('create_guest_invite', { p_project: projectId, p_channel: channelId });
  if (error) throw error;
  return Array.isArray(data) ? data[0] : data;
};
/** Puis-je retirer cette personne ? Créateur : tout le monde sauf lui ; Administrateur : les Membres */
B.canRemove = (projectId, member) => {
  const me = B.myRole(projectId);
  if (member.id === B.me.id || member.role === 'owner') return false;
  return me === 'owner' || (me === 'admin' && ['member', 'guest'].includes(member.role));
};

/** Lien de la page « Rejoindre » ; « /decouvrir » = invitation sans projet (la page publique adapte son texte) */
B.inviteLink = (code, discover = false) => INVITE_PAGE + '#' + code + (discover ? '/decouvrir' : '');

// ---------- « Faire découvrir Bivouac » : invitation sans projet (migration 051) ----------
/** Mon lien « découvrir » en attente (ou un nouveau si fresh) ; addMe = « M'ajouter à son premier projet » */
B.createDiscoverInvite = async (addMe = true, fresh = false) => {
  const { data, error } = await B.sb.rpc('create_discover_invite', { p_add_me: addMe, p_new: fresh });
  if (error) throw error;
  return Array.isArray(data) ? data[0] : data;
};
B.cancelDiscoverInvite = async (code) => {
  const { error } = await B.sb.rpc('cancel_discover_invite', { p_code: code });
  if (error) throw error;
};
B.pendingDiscoverInvites = async () => {
  const { data, error } = await B.sb.from('app_invites').select('code, expires_at, add_inviter')
    .eq('created_by', B.me.id).is('used_at', null).is('revoked_at', null)
    .gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
};
/** E-mail « découvrir » (fonction invite-email, mode discover). Code créé, ou null si l'envoi automatique n'est pas là */
B.sendDiscoverEmail = (email, { note = '', addMe = true } = {}) => inviteMail({ discover: true, addMe, email, note });

/** Mon invitation en attente pour ce projet (ou une nouvelle si fresh) : { code, expires_at } */
B.createInvite = async (projectId, fresh = false) => {
  const { data, error } = await B.sb.rpc('create_invite', { p_project: projectId, p_new: fresh });
  if (error) throw error;
  return Array.isArray(data) ? data[0] : data;
};

/**
 * Envoie l'e-mail d'invitation (fonction « invite-email », migration 036). Renvoie le code créé,
 * ou null si l'envoi automatique n'est pas disponible (fonction absente ou secret Brevo pas encore posé).
 */
B.sendInviteEmail = (projectId, email, { note = '' } = {}) => inviteMail({ project: projectId, email, note });
async function inviteMail(body) {
  if (!B.sb.functions?.invoke) return null;
  const { data, error } = await B.sb.functions.invoke('invite-email', { body: { ...body, lang: B.lang } });
  if (!error) return data?.code || null;
  const status = error.context?.status;
  const res = await error.context?.json?.().catch(() => null);
  const code = res?.error || '';
  if (code === 'email:non_configure' || status === 404 || !status) return null;
  throw new Error(code || error.message);
}

/** Invitations en attente du projet (visibles par le Créateur et les Administrateurs) */
B.pendingInvites = async (projectId) => {
  const { data, error } = await B.sb.from('project_invites').select('code, created_by, expires_at')
    .eq('project_id', projectId).is('used_at', null).is('revoked_at', null)
    .gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
};

B.cancelInvite = async (code) => {
  const { error } = await B.sb.rpc('cancel_invite', { p_code: code });
  if (error) throw error;
};

B.setMemberRole = async (projectId, userId, role) => {
  const { error } = await B.sb.rpc('set_member_role', { p_project: projectId, p_user: userId, p_role: role });
  if (error) throw error;
  await B.loadProjects();
};

B.removeMember = async (projectId, userId) => {
  const { error } = await B.sb.rpc('remove_member', { p_project: projectId, p_user: userId });
  if (error) throw error;
  await B.loadProjects();
};

// ---------------------------------------------------------------------
// Notifications envoyées aux autres
// ---------------------------------------------------------------------

B.notify = async (userId, { projectId = null, type, text, link = null, refId = null }) => {
  if (!userId || userId === B.me.id) return;
  const id = crypto.randomUUID();
  const { error } = await B.sb.from('notifications').insert({
    id, user_id: userId, project_id: projectId, type, text: text.slice(0, 500), link, ref_id: refId
  });
  if (error) console.warn('notification non envoyée', error);
  else if (type !== 'mention') B.sendPush?.('notification', id); // les mentions partent avec le message lui-même
};

// ---------------------------------------------------------------------
// Fichiers (Supabase Storage, bucket privé "project-files")
// ---------------------------------------------------------------------

/** Taille max d'un fichier : limite du plan gratuit Supabase (à relever si vous passez au plan Pro) */
B.MAX_FILE_MB = 50;

/** Garde les fichiers acceptés et prévient clairement pour ceux qui sont trop gros */
B.acceptFiles = (files) => {
  const ok = [];
  for (const f of files) {
    if (f.size > B.MAX_FILE_MB * 1024 * 1024) {
      B.toast(esc(tr('« {name} » est trop gros ({size}). Taille maximum : {max} Mo par fichier.', { name: f.name, size: fmtSize(f.size), max: B.MAX_FILE_MB })), { type: 'error', timeout: 8000 });
    } else ok.push(f);
  }
  return ok;
};

/** name : nom donné au document (par défaut celui du fichier ; « Rapport (2).pdf » quand on garde les deux, docs.js) */
B.uploadFile = async (projectId, file, messageId = null, folderId = null, name = file.name) => {
  if (file.size > B.MAX_FILE_MB * 1024 * 1024) {
    throw new Error(tr('« {name} » est trop gros ({size}). Taille maximum : {max} Mo par fichier.', { name: file.name, size: fmtSize(file.size), max: B.MAX_FILE_MB }));
  }
  const path = await storeBlob(projectId, file, name);
  const { data, error } = await B.sb.from('files').insert({
    project_id: projectId, message_id: messageId, name, path, size: file.size, mime: file.type || null,
    ...(folderId ? { folder_id: folderId } : {})
  }).select().single();
  if (error) throw error;
  await B.saveThumb(data, file).catch(() => {}); // miniature de l'image (Documents), sans bloquer l'envoi
  return data;
};

// ---------------------------------------------------------------------
// Miniatures des images (migration 041, v0.8.57) : une petite image (THUMB_PX de côté, quelques Ko) fabriquée
// ici, dans l'app, et rangée dans file_thumbs. Documents l'affiche au lieu de télécharger la photo entière
// (important sur téléphone). Faite à l'envoi, à chaque nouvelle version, ou la première fois que quelqu'un
// ouvre Documents (docs.js). Le stockage gratuit de Supabase ne sait pas réduire les images lui-même.
// ---------------------------------------------------------------------
B.THUMB_PX = 320;
/** Images que le navigateur sait afficher (aperçu et miniature) ; HEIC, TIFF… s'ouvrent comme avant */
B.canPreview = (f) => /^image\/(png|jpeg|gif|webp|svg\+xml|bmp|avif)$/i.test(f.mime || '')
  || (!f.mime && /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(f.name || ''));
/** Fabrique la miniature d'une image (Blob) ; renvoie une adresse data: ou null */
B.makeThumb = async (blob) => {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, B.THUMB_PX / Math.max(img.naturalWidth || 0, img.naturalHeight || 0, 1));
    const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
    if (!img.naturalWidth || !img.naturalHeight) return null;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    let data = c.toDataURL('image/webp', 0.72);
    if (!data.startsWith('data:image/webp')) { // Safari ne sait pas écrire le WebP : JPEG sur fond de carte
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--card').trim() || 'white';
      ctx.fillRect(0, 0, w, h);
      data = c.toDataURL('image/jpeg', 0.75);
    }
    if (data.length > 60000) data = c.toDataURL('image/jpeg', 0.5);
    return data.length <= 60000 ? data : null;
  } catch {
    return null; // format que ce navigateur ne sait pas lire
  } finally {
    URL.revokeObjectURL(url);
  }
};
/** Fabrique et enregistre la miniature d'un document image ; renvoie l'adresse data: ou null (jamais d'erreur) */
B.saveThumb = async (f, blob) => {
  if (!f?.id || !B.canPreview({ mime: f.mime || blob.type, name: f.name }) || blob.size > 30 * 1024 * 1024) return null;
  const data = await B.makeThumb(blob);
  if (!data) return null;
  const { error } = await B.sb.rpc('set_file_thumb', { p_file: f.id, p_data: data });
  return error ? null : data;
};

/** Envoie un contenu dans le stockage du projet ; renvoie son chemin "<project_id>/<uuid>-<nom>" */
async function storeBlob(projectId, blob, name) {
  const safe = name.replace(/[^\w.\-]+/g, '_').slice(-80);
  const path = `${projectId}/${crypto.randomUUID()}-${safe}`;
  const up = await B.stockage.from('project-files').upload(path, blob, { contentType: blob.type || undefined });
  if (up.error) throw up.error;
  return path;
}

async function signedUrl(path) {
  const { data, error } = await B.stockage.from('project-files').createSignedUrl(path, 300);
  if (error) throw new Error(/not.?found|404/i.test(error.message || '') ? tr('Ce fichier n\'existe plus sur le serveur (il a peut-être été supprimé).') : error.message);
  return data.signedUrl;
}

/**
 * Ouvre un fichier du projet dans le logiciel du PC (Word, Excel, lecteur PDF…), sous son vrai nom.
 * Modifier sur place : quand le logiciel l'enregistre, la nouvelle version part toute seule dans le projet.
 * old : { version, path } pour ouvrir une ancienne version (lecture seule, jamais renvoyée).
 */
B.openFile = async (f, old = null) => {
  // Version web et téléphone : PDF, Excel, Word, PowerPoint, LibreOffice et textes s'affichent en aperçu dans l'app (apercu.js)
  // Notes Evernote (.enex) : aperçu partout, Windows compris (aucun logiciel du PC ne les lit, à part Evernote)
  if ((window.BIVOUAC_WEB || B.previewKind?.(f) === 'notes') && B.previewKind?.(f)) return void await B.previewFile(f, old);
  const url = await signedUrl(old ? old.path : f.path);
  if (!window.bivouac.openFile) return window.bivouac.openExternal(url); // ancienne version de l'app
  B.toast(tr('Ouverture de « {name} »…', { name: esc(f.name) }), { timeout: 2500 });
  try {
    const r = await window.bivouac.openFile({ url, name: f.name, id: f.id, version: old ? old.version : (f.version || 1), readonly: Boolean(old),
      mine: (old ? old.author_id : (f.updated_by || f.uploader_id)) === B.me?.id });
    if (r.blocked) B.fileBlocked(f.name, () => B.downloadFile(old ? { ...f, path: old.path } : f));
    else if (!r.ok) B.toast(tr('Aucun logiciel de ce PC ne sait ouvrir ce type de fichier : il est affiché dans son dossier.'), { timeout: 8000 });
    else if (!old) openedVersion.set(f.id, f.version || 1);
  } catch (err) {
    window.bivouac.openExternal(url); // en dernier recours : le navigateur
    throw err;
  }
};

/** Programme, script ou raccourci : l'app Windows refuse de l'ouvrir (fichiers-surs.js) ; on peut encore le télécharger */
B.fileBlocked = (name, download) => B.toast(tr('« {name} » peut lancer un programme : Bivouac ne l\'ouvre pas, pour protéger votre PC. Ne le téléchargez que si vous faites confiance à son auteur.', { name: esc(name) }), {
  type: 'error', timeout: 12000, actions: [[tr('Télécharger'), '', () => download().catch(B.error)]]
});

/** Version de chaque document au moment où JE l'ai ouvert (pour prévenir si quelqu'un l'a modifié entre-temps) */
const openedVersion = new Map();

/** Enregistre un nouveau contenu comme nouvelle version d'un document ; renvoie le numéro de version */
B.saveFileVersion = async (f, blob) => {
  if (blob.size > B.MAX_FILE_MB * 1024 * 1024) {
    throw new Error(tr('« {name} » est trop gros ({size}). Taille maximum : {max} Mo par fichier.', { name: f.name, size: fmtSize(blob.size), max: B.MAX_FILE_MB }));
  }
  const path = await storeBlob(f.project_id, blob, f.name);
  const { data, error } = await B.sb.rpc('add_file_version', { p_file: f.id, p_path: path, p_size: blob.size });
  if (error) {
    await B.stockage.from('project-files').remove([path]).catch(() => {});
    throw new Error(/add_file_version/.test(error.message || '') ? tr('Les versions de documents ne sont pas encore installées sur le serveur (migration 015).') : error.message);
  }
  await B.saveThumb(f, blob).catch(() => {}); // la miniature suit la nouvelle version
  return data;
};

// Le logiciel du PC a enregistré un document ouvert depuis Bivouac : on l'envoie au projet
if (window.bivouac?.onFileChanged) {
  const saving = new Map(); // id -> promesse en cours (un seul envoi à la fois par document)
  window.bivouac.onFileChanged(({ id }) => {
    const run = async () => {
      const { data: f, error } = await B.sb.from('files').select('*').eq('id', id).maybeSingle();
      if (error) throw error;
      if (!f) throw new Error(tr('Ce document a été supprimé du projet : vos modifications restent seulement sur ce PC.'));
      const bytes = await window.bivouac.readOpenedFile(id);
      const mine = openedVersion.get(id);
      const v = await B.saveFileVersion(f, new Blob([bytes], { type: f.mime || '' }));
      openedVersion.set(id, v);
      await window.bivouac.fileSaved(id, v);
      B.toast(tr('« {name} » enregistré dans le projet (version {v}).', { name: esc(f.name), v }), { type: 'success' });
      if (mine && f.version > mine) {
        B.toast(tr('Attention : {who} avait aussi modifié « {name} » pendant ce temps. Sa version est gardée dans l\'historique (Documents → Versions).', { who: esc(B.person(f.updated_by).display_name), name: esc(f.name) }), { type: 'error', timeout: 12000 });
      }
      B.emit('files');
    };
    const p = (saving.get(id) || Promise.resolve()).then(run).catch((err) => B.toast(tr('Vos modifications n\'ont pas pu être envoyées au projet : {err}. Elles restent sur ce PC ; enregistrez à nouveau le fichier pour réessayer.', { err: esc(errText(err)) }), { type: 'error', timeout: 12000 }));
    saving.set(id, p);
  });
}

/** Historique d'un document : la version actuelle puis les anciennes, de la plus récente à la plus ancienne */
B.fileVersions = async (f) => {
  const { data, error } = await B.sb.from('file_versions').select('*').eq('file_id', f.id).order('version', { ascending: false });
  if (error) throw error;
  return [{ version: f.version || 1, path: f.path, size: f.size, author_id: f.updated_by || f.uploader_id, created_at: f.updated_at || f.created_at, current: true }, ...(data || [])];
};

/** Restaurer une ancienne version = la renvoyer comme nouvelle version (rien n'est perdu) */
B.restoreFileVersion = async (f, old) => {
  const res = await fetch(await signedUrl(old.path));
  if (!res.ok) throw new Error(tr('Téléchargement impossible (erreur {n}).', { n: res.status }));
  return B.saveFileVersion(f, await res.blob());
};

/** Adresse temporaire (5 min) d'un fichier du projet */
B.fileUrl = (path) => signedUrl(path);

/**
 * Télécharge un fichier du projet tel quel (24/11, Apo : bouton de la visionneuse). Le stockage le renvoie « en pièce
 * jointe » sous son vrai nom : le navigateur l'enregistre dans ses téléchargements, l'app Windows directement dans le
 * dossier Téléchargements (main.js, will-download). Rien ne s'ouvre.
 */
B.downloadFile = async (f, bucket = 'project-files') => {
  const { data, error } = await B.stockage.from(bucket).createSignedUrl(f.path, 300, { download: f.name });
  if (error || !data?.signedUrl) throw new Error(error?.message || tr('Téléchargement impossible.'));
  const a = document.createElement('a');
  a.href = data.signedUrl; a.download = f.name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  if (window.BIVOUAC_WEB) B.toast(tr('Téléchargement de « {name} »…', { name: esc(f.name) }), { timeout: 2500 });
};
window.bivouac?.onDownloadDone?.(({ name, ok }) => B.toast(ok
  ? tr('« {name} » enregistré dans Téléchargements.', { name: esc(name) })
  : tr('Le téléchargement de « {name} » n\'a pas abouti.', { name: esc(name) }), { type: ok ? 'success' : 'error', timeout: 5000 }));

B.deleteFile = async (f) => {
  await B.deleteRow('files', f.id);
  await B.stockage.from('project-files').remove([f.path]);
};

// Corbeille des documents (v0.8.82, migration 049) : « Supprimer » met à la corbeille 30 jours (restaurable).
// Base pas encore à jour : on supprime comme avant.
const noRpc = (error) => /trash_file|restore_file|purge_file|list_trash|PGRST202|does not exist/i.test(error?.message || error?.code || '');
B.trashFile = async (f) => {
  const { error } = await B.sb.rpc('trash_file', { p_file: f.id });
  if (error && noRpc(error)) return B.deleteFile(f);
  if (error) throw error;
};
B.restoreFile = async (id) => {
  const { error } = await B.sb.rpc('restore_file', { p_file: id });
  if (error) throw error;
};
/** Supprimer pour de bon : la ligne (purge_file) puis le fichier du stockage */
B.purgeFile = async (id) => {
  const { data: path, error } = await B.sb.rpc('purge_file', { p_file: id });
  if (error) throw error;
  if (path) await B.stockage.from('project-files').remove([path]).catch(() => {});
};

// ---------------------------------------------------------------------
// Droits (migration 026) : « responsables » = Créateur et Administrateurs.
// Supprimer : l'auteur ou un responsable ; une décision soumise au vote : le Créateur seul ;
// le message de quelqu'un d'autre : un responsable (modération, notée dans l'activité).
// ---------------------------------------------------------------------
B.isManager = (projectId) => ['owner', 'admin'].includes(B.myRole(projectId));
B.canDelete = (projectId, authorId, { voted = false } = {}) =>
  voted ? B.myRole(projectId) === 'owner' : authorId === B.me?.id || B.isManager(projectId);

/** Supprime une ligne ; la base ne dit rien quand une règle l'empêche (0 ligne) : on l'explique clairement */
B.deleteRow = async (table, id) => {
  const { data, error } = await B.sb.from(table).delete().eq('id', id).select('id');
  if (error) throw error;
  if (!data?.length) throw new Error(tr("Vous n'avez pas le droit de supprimer cet élément : seuls son auteur, le Créateur et les Administrateurs du projet le peuvent."));
};

// ---------------------------------------------------------------------
// Mini système d'événements + nettoyage des abonnements à chaque page
// ---------------------------------------------------------------------

const listeners = {};
B.on = (ev, fn) => ((listeners[ev] ||= new Set()).add(fn), () => listeners[ev].delete(fn));
B.emit = (ev, data) => (listeners[ev] || []).forEach((fn) => fn(data));

let pageCleanups = [];
B.onLeave = (fn) => pageCleanups.push(fn);
B.leavePage = () => {
  pageCleanups.forEach((fn) => { try { fn(); } catch { /* ignoré */ } });
  pageCleanups = [];
};

/** Abonnement temps réel, retiré automatiquement quand on quitte la page.
 * `rejoin` (facultatif) = rattrapage lancé à chaque reconnexion du direct (voir B.onRejoin). */
B.live = (name, table, filter, handler, events = '*', rejoin = null) => {
  const ch = B.sb
    .channel(`${name}-${Math.random().toString(36).slice(2)}`)
    .on('postgres_changes', { event: events, schema: 'public', table, ...(filter ? { filter } : {}) }, handler)
    .subscribe(rejoin ? B.onRejoin(rejoin) : undefined);
  B.onLeave(() => B.sb.removeChannel(ch));
  return ch;
};

/** Abonnements globaux (toute la session) */
// ---------------------------------------------------------------------
// Messages non lus (badges). Un salon est « lu » dès qu'on l'ouvre (migration 010).
// Les éléments d'interface portent data-unread="project:<id>" | "channel:<id>" | "tab:<projectId>:team|ai"
// ---------------------------------------------------------------------

B.unread = new Map();   // channelId -> { project_id, kind, unread }
B.openChannel = null;   // salon affiché à l'écran (ses messages sont lus tout de suite)

B.loadUnread = async () => {
  const { data, error } = await B.sb.rpc('unread_counts');
  if (error) return console.warn('Non lus', error.message); // ex. migration 010 pas encore appliquée
  B.unread = new Map((data || []).map((r) => [r.channel_id, r]));
  if (B.openChannel) B.unread.delete(B.openChannel);
  B.emit('unread');
};

B.unreadCount = ({ project, channel, kind } = {}) => {
  let n = 0;
  for (const [id, r] of B.unread) {
    if (channel && id !== channel) continue;
    if (project && r.project_id !== project) continue;
    if (kind && r.kind !== kind) continue;
    n += r.unread;
  }
  return n;
};

B.markRead = async (channelId) => {
  if (B.unread.delete(channelId)) B.emit('unread');
  const { error } = await B.sb.rpc('mark_read', { p_channel: channelId });
  if (error) console.warn('Lecture', error.message);
};

/** Met à jour tous les badges présents dans la page */
B.paintUnread = (root = document) => {
  $$('[data-unread]', root).forEach((el) => {
    const [type, a, b] = el.dataset.unread.split(':');
    const n = type === 'project' ? B.unreadCount({ project: a })
      : type === 'channel' ? B.unreadCount({ channel: a })
        : type === 'missed' ? (B.missedCount?.get(a) || 0)
          : B.unreadCount({ project: a, kind: b });
    el.textContent = n > 99 ? '99+' : String(n);
    el.classList.toggle('hidden', !n);
    el.title = !n ? '' : type === 'missed'
      ? tr(n > 1 ? '{n} nouveautés depuis votre dernière visite' : '{n} nouveauté depuis votre dernière visite', { n })
      : tr(n > 1 ? '{n} messages non lus' : '{n} message non lu', { n });
  });
};

/**
 * Rattrapage après une coupure du direct (veille du PC, réseau, fenêtre longtemps cachée) : Supabase se reconnecte
 * tout seul, mais ce qui est arrivé pendant la coupure n'est jamais renvoyé. `B.onRejoin(fn)` = rappel de
 * `.subscribe()` qui lance `fn` à chaque reconnexion (pas à la première). `B.catchUpSince()` = depuis quand relire
 * (heure du dernier élément vu, 2 min de marge pour l'horloge du PC ; les doublons sont écartés par identifiant).
 */
B.onRejoin = (fn) => {
  let joined = false;
  return (status) => {
    if (status !== 'SUBSCRIBED') return;
    if (!joined) { joined = true; return; }
    Promise.resolve().then(fn).catch(console.error);
  };
};
B.catchUpSince = () => {
  let last = new Date().toISOString();
  return {
    see: (iso) => { if (iso && iso > last) last = iso; },
    get: () => new Date(new Date(last).getTime() - 2 * 60 * 1000).toISOString()
  };
};

/**
 * Réveil (téléphone surtout, 01/12) : quand l'app passe en arrière-plan, le téléphone gèle la page et coupe le
 * direct ; au retour, rien n'est renvoyé et la reconnexion peut tarder. Au retour au premier plan, au retour du
 * réseau ou de la page gardée en mémoire : session rafraîchie, direct relancé s'il est coupé, puis événement
 * `wake` (au plus une fois par seconde). Toute liste affichée en direct se rattrape sur `wake`.
 */
let wakeBound = false;
B.bindWake = () => {
  if (wakeBound) return;
  wakeBound = true;
  let last = 0;
  const wake = async () => {
    if (document.hidden || !B.me) return;
    const now = Date.now();
    if (now - last < 1000) return;
    last = now;
    try { await B.sb.auth.getSession(); } catch { /* hors connexion : on réessaiera au prochain réveil */ }
    try { if (B.sb.realtime && !B.sb.realtime.isConnected?.()) B.sb.realtime.connect(); } catch { /* ignoré */ }
    B.emit('wake');
  };
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('focus', wake);
  window.addEventListener('online', wake);
  window.addEventListener('pageshow', (e) => { if (e.persisted) wake(); });
};

B.startGlobalLive = () => {
  B.bindWake();
  // Nouveau message dans un de mes projets (la RLS filtre) : badge à jour, ou lu tout de suite
  // si le salon est affiché et la fenêtre active
  const refresh = debounce(() => B.loadUnread(), 400);
  const readOpen = debounce(() => B.openChannel && B.markRead(B.openChannel), 400);
  const msgSince = B.catchUpSince();
  const seenMsgs = new Set();
  const onMessage = (m) => {
    if (seenMsgs.has(m.id)) return;
    seenMsgs.add(m.id);
    msgSince.see(m.created_at);
    if (m.author_id === B.me.id) return;
    if (m.channel_id === B.openChannel && document.hasFocus()) readOpen();
    else refresh();
    // Prévenu quand le message n'est pas sous mes yeux (salon fermé, fenêtre cachée ou en arrière-plan) :
    // dans l'app si elle est au premier plan, sinon notification Windows (B.notifyMessage)
    if (m.channel_id !== B.openChannel || !document.hasFocus() || document.hidden) B.notifyMessage?.(m).catch(console.error);
  };
  B.sb.channel('me-unread')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (p) => onMessage(p.new))
    .subscribe(B.onRejoin(() => catchUpMsgs()));
  // Rattrapage : badges + messages arrivés pendant la coupure (au plus une notification par salon, B.notifyMessage)
  const catchUpMsgs = async () => {
    B.loadUnread();
    const { data } = await B.sb.from('messages').select('*').gt('created_at', msgSince.get())
      .neq('author_id', B.me.id).order('created_at').limit(50);
    (data || []).forEach(onMessage);
  };
  B.on('wake', () => catchUpMsgs().catch(console.error));
  window.addEventListener('focus', () => { if (B.openChannel) B.markRead(B.openChannel); });

  const notifSince = B.catchUpSince();
  const seenNotifs = new Set();
  const onNotif = (n) => {
    if (seenNotifs.has(n.id)) return;
    seenNotifs.add(n.id);
    notifSince.see(n.created_at);
    B.emit('notification', n);
  };
  B.sb.channel('me-notifs')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${B.me.id}` },
      (p) => onNotif(p.new))
    .subscribe(B.onRejoin(async () => {
      const { data } = await B.sb.from('notifications').select('*').eq('user_id', B.me.id)
        .gt('created_at', notifSince.get()).is('read_at', null).order('created_at').limit(10);
      (data || []).forEach(onNotif);
      B.refreshBadge?.();
    }));
  B.sb.channel('me-requests')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'ai_requests', filter: `target_id=eq.${B.me.id}` },
      (p) => B.emit('ai_request', p.new))
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'ai_requests', filter: `target_id=eq.${B.me.id}` },
      () => B.emit('ai_request_update'))
    .subscribe();
  // Mon profil changé ailleurs (statut choisi sur un autre appareil, migration 049) ; profils des coéquipiers : statut à jour
  B.sb.channel('me-profiles')
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles' }, (p) => {
      const row = p.new;
      if (!row?.id) return;
      if (row.id === B.me.id) { B.me = { ...B.me, ...row }; B.profiles.set(row.id, B.me); B.syncStatusFromProfile?.(B.me); return; }
      if (B.profiles.has(row.id)) { B.profiles.set(row.id, { ...B.profiles.get(row.id), ...row }); B.paintPresence?.(); }
    })
    .subscribe();
  B.sb.channel('me-memberships')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'project_members' },
      debounce(() => B.loadProjects().catch(console.error), 500))
    .subscribe();
};
