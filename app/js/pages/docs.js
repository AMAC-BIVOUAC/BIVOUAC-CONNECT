// =====================================================================
// Documents — tous les fichiers du projet (joints aux messages ou déposés ici), rangés en dossiers
// (migration 022 : create_folder / rename_folder / move_folder / delete_folder / move_file).
// 02/12 (Apo, v0.9.8, migration 056) : supprimer un dossier supprime aussi son contenu (documents à la corbeille), voir deleteFolder.
// Un clic ouvre le document dans le logiciel du PC ; quand on l'enregistre, la nouvelle
// version part toute seule dans le projet (core.js). Les anciennes restent dans « Versions ».
// 22/11 (Amaury) : affichage en liste ou en icônes (réglage de ce poste), filtre par type et recherche par nom
// (la recherche et le filtre regardent TOUS les dossiers ; le dossier de chaque résultat est indiqué).
// 23/11 (Apo, v0.8.57) : miniature des images dans la liste et les icônes (file_thumbs, migration 041 : quelques Ko,
// jamais la photo entière) et visionneuse en grand au clic (l'image entière n'est téléchargée qu'à ce moment-là).
// 25/11 (Apo) : icône « Télécharger » sur chaque document (dernière version, B.downloadFile) et sur chaque dossier
// (un .zip de tout son contenu, sous-dossiers compris, fabriqué dans l'appareil par B.makeZip ; 500 Mo au plus).
// 25/11 (Apo, v0.8.80, migration 047) : « Journal » (Créateur et Administrateurs seulement) = qui a ajouté, modifié,
// renommé, déplacé ou supprimé quel document ou dossier, où et quand. Écrit par la base seule (doc_journal) : B.openDocJournal.
// 26/11 (Apo, v0.8.87, migration 052) : les fichiers partagés dans un salon (files.channel_id, posé par la base) ne sont
// plus dans Documents. Ils s'ouvrent depuis l'icône de l'en-tête du salon (B.openChannelFiles), avec la MÊME vue :
// B.pages.docs(el, p, { channel }) = recherche, type, tri, liste / icônes, aperçu des images, sans dossiers ni dépôt.
// Tri (« Plus récents », « Plus anciens », « Nom », « Taille ») : le même dans les deux, retenu sur l'appareil.
// « Ranger dans Documents » (file_to_documents) : le fichier va dans le dossier du salon (« Salon <nom> »), créé au 1er rangement.
// 20/12 (Apo, v0.9.28, migration 064) « faire drive » : sélection multiple (cases, Maj-clic pour une plage, barre
// .bulk-bar : Télécharger en zip, Déplacer, Corbeille) ; téléverser un DOSSIER entier (bouton ou glisser-déposer,
// arborescence recréée) ; même nom → fichier : Remplacer (= nouvelle version), Garder les deux (« nom (2) »), Ignorer ;
// dossier : Fusionner ou Remplacer (l'ancien part à la corbeille) — askConflict, uploadItems ; renommer un document
// (rename_file) ; corbeille : les dossiers supprimés y sont en dossiers, contenu dépliable, restaurés d'un bloc
// (list_trash_folders, restore_folder, purge_folder) + « Vider la corbeille » (empty_trash).
// =====================================================================

/** Types de documents pour le filtre : [clé, libellé] */
const DOC_KINDS = [['all', 'Tous les types'], ['image', 'Images'], ['pdf', 'PDF'], ['text', 'Textes et Word'],
  ['sheet', 'Tableurs'], ['slides', 'Présentations'], ['media', 'Vidéos et sons'], ['archive', 'Archives'], ['other', 'Autres']];
/** Tris de la liste (Documents et fichiers d'un salon) : [clé, libellé, comparaison] */
const docStamp = (f) => f.updated_at || f.created_at || '';
const DOC_SORTS = [
  ['new', 'Plus récents', (a, b) => docStamp(b).localeCompare(docStamp(a))],
  ['old', 'Plus anciens', (a, b) => docStamp(a).localeCompare(docStamp(b))],
  ['name', 'Nom (A → Z)', (a, b) => String(a.name).localeCompare(String(b.name), B.locale(), { numeric: true, sensitivity: 'base' })],
  ['size', 'Taille (plus gros d’abord)', (a, b) => (b.size || 0) - (a.size || 0)]
];
const docExt = (f) => { const m = String(f.name || '').match(/\.([a-z0-9]{1,5})$/i); return m ? m[1].toUpperCase() : ''; };
/** Pour chercher sans tenir compte des majuscules ni des accents */
const fold = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Le type d'un document, d'après son type MIME et son extension */
function docKind(f) {
  const mime = (f.mime || '').toLowerCase(), ext = docExt(f).toLowerCase();
  if (mime.startsWith('image/') || /^(png|jpe?g|gif|webp|svg|heic|bmp)$/.test(ext)) return 'image';
  if (mime === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (/^(xlsx?|ods|csv|tsv|numbers)$/.test(ext) || /spreadsheet|excel|csv/.test(mime)) return 'sheet';
  if (/^(pptx?|odp|key)$/.test(ext) || /presentation|powerpoint/.test(mime)) return 'slides';
  if (/^(docx?|odt|rtf|txt|md|html?|json|pages|enex)$/.test(ext) || mime.startsWith('text/') || /word|opendocument\.text/.test(mime)) return 'text';
  if (mime.startsWith('video/') || mime.startsWith('audio/') || /^(mp4|mov|avi|mkv|webm|mp3|wav|ogg|m4a|flac)$/.test(ext)) return 'media';
  if (/^(zip|rar|7z|tar|gz)$/.test(ext) || /zip|compressed|x-tar/.test(mime)) return 'archive';
  return 'other';
}

/** Taille maximale d'un dossier téléchargé en zip (tout est assemblé dans la mémoire de l'appareil) */
const ZIP_MAX_MB = 500;
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
const crc32 = (buf) => { let c = 0xFFFFFFFF; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
/** Fabrique un .zip (sans compression : documents, images et vidéos sont déjà compressés) à partir de
 *  [{ name: 'sous-dossier/nom.ext', data: Uint8Array, date }]. Noms en UTF-8 ; un même nom reçoit « (2) », « (3)… ».
 *  Aucune bibliothèque : le format zip « stocké » tient en quelques lignes. */
B.makeZip = (entries) => {
  const enc = new TextEncoder(), parts = [], central = [], used = new Set();
  let offset = 0;
  for (const e of entries) {
    let name = String(e.name).replace(/\\/g, '/').replace(/^\/+/, '');
    if (used.has(name.toLowerCase())) {
      const m = name.match(/^(.*?)(\.[^./]*)?$/);
      for (let n = 2; ; n++) { const alt = `${m[1]} (${n})${m[2] || ''}`; if (!used.has(alt.toLowerCase())) { name = alt; break; } }
    }
    used.add(name.toLowerCase());
    const fname = enc.encode(name), data = e.data, crc = crc32(data);
    const d = e.date instanceof Date && !isNaN(e.date) ? e.date : new Date();
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const day = ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true); local.setUint16(10, time, true); local.setUint16(12, day, true);
    local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true);
    local.setUint16(26, fname.length, true); local.setUint16(28, 0, true);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true);
    cen.setUint16(10, 0, true); cen.setUint16(12, time, true); cen.setUint16(14, day, true);
    cen.setUint32(16, crc, true); cen.setUint32(20, data.length, true); cen.setUint32(24, data.length, true);
    cen.setUint16(28, fname.length, true); cen.setUint32(42, offset, true);
    parts.push(local, fname, data);
    central.push(cen, fname);
    offset += 30 + fname.length + data.length;
  }
  const size = central.reduce((n, x) => n + x.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
  end.setUint32(12, size, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
};

B.pages.docs = async (el, p, { channel = null } = {}) => {
  const inChan = Boolean(channel); // fichiers partagés dans un salon : même vue, sans dossiers ni dépôt
  const sortKey = inChan ? 'chan-files-sort' : 'docs-sort';
  el.innerHTML = `
    <div class="docs${inChan ? ' chan-files' : ''}">
      ${inChan ? '' : `<div class="drop-zone">
        ${icon('download', 26).replace('<svg', '<svg style="transform:rotate(180deg)"')}
        <p><strong>${tr('Déposez des fichiers ou des dossiers ici')}</strong> ${tr('ou')} <button class="link" id="pick">${tr('choisissez des fichiers')}</button>
          <span class="pick-dir-wrap">· <button class="link" id="pick-dir">${tr('un dossier')}</button></span></p>
        <p class="muted small">${tr('{max} Mo maximum par fichier.', { max: B.MAX_FILE_MB })}</p>
        <input type="file" id="doc-input" class="hidden" multiple />
        <input type="file" id="dir-input" class="hidden" webkitdirectory multiple />
      </div>
      <button class="btn primary docs-add" id="pick-phone">${icon('plus', 18)} ${tr('Ajouter un fichier')}</button>
      <p class="muted small docs-hint">${icon('edit', 14)} ${window.BIVOUAC_WEB
        // version web et téléphone : pas de modification sur place (web.js), le document s'ouvre ou se télécharge
        ? tr('Touchez un document pour le lire ici (PDF, Excel, Word, PowerPoint, textes) ; pour le modifier, téléchargez-le ou ouvrez-le dans l’app Windows. Les anciennes versions restent dans « Versions ».')
        : tr('Cliquez sur un document pour l\'ouvrir dans le logiciel de votre PC (Word, Excel…). Quand vous l\'enregistrez, la nouvelle version est envoyée toute seule au projet ; les précédentes restent dans « Versions ».')} ${tr('Les images s\'ouvrent d\'abord en aperçu.')}</p>
      <section class="notes-strip" aria-label="${tr('Notes du projet')}"></section>`}
      <div class="docs-tools">
        <label class="docs-search">${icon('search', 16)}<span class="sr-only">${tr('Rechercher un document')}</span>
          <input type="search" id="doc-q" placeholder="${tr('Rechercher un document…')}" autocomplete="off" /></label>
        <label class="sr-only" for="doc-type">${tr('Type de document')}</label>
        <select id="doc-type" class="pill-select">${DOC_KINDS.map(([k, label]) => `<option value="${k}">${tr(label)}</option>`).join('')}</select>
        <label class="sr-only" for="doc-sort">${tr('Trier par')}</label>
        <select id="doc-sort" class="pill-select" title="${tr('Trier par')}">${DOC_SORTS.map(([k, label]) => `<option value="${k}">${tr(label)}</option>`).join('')}</select>
        <div class="seg doc-views" role="group" aria-label="${tr('Affichage')}">
          <button data-view="list" title="${tr('Liste')}" aria-label="${tr('Liste')}">${icon('list', 16)}</button>
          <button data-view="grid" title="${tr('Icônes')}" aria-label="${tr('Icônes')}">${icon('kanban', 16)}</button>
        </div>
      </div>
      ${inChan ? '' : `<div class="docs-bar">
        <nav class="crumbs" aria-label="${tr('Dossiers')}"></nav>
        <span class="docs-bar-actions">
          <button class="link small docs-trash-btn" id="doc-trash" title="${tr('Documents supprimés depuis moins de 30 jours : on peut les récupérer')}">${icon('trash', 15)} ${tr('Corbeille')}</button>
          ${B.isManager(p.id) ? `<button class="link small docs-journal-btn lvl-adv" id="doc-journal" title="${tr('Qui a ajouté, modifié, déplacé ou supprimé quoi, et quand (visible du Créateur et des Administrateurs)')}">${icon('clock', 15)} ${tr('Journal')}</button>` : ''}
          <button class="btn small" id="new-folder">${icon('folder', 16)} ${tr('Nouveau dossier')}</button>
        </span>
      </div>`}
      ${inChan ? '' : '<div class="meeting-slot"></div>'}
      ${inChan ? '' : `<div class="doc-progress" role="status" aria-live="polite" hidden></div>
      <div class="bulk-bar docs-bulk" role="toolbar" aria-label="${tr('Éléments sélectionnés')}" hidden></div>`}
      <div class="card doc-view"></div>
    </div>`;

  let files = [];
  let folders = [];
  let query = '';
  let kind = 'all';
  let sort = DOC_SORTS.some(([k]) => k === store.get(sortKey, 'new')) ? store.get(sortKey, 'new') : 'new';
  let view = store.get('docs-view', 'list') === 'grid' ? 'grid' : 'list';
  let cur = inChan ? null : store.get('docs-folder:' + p.id, null); // dossier ouvert (null = racine)
  let here = []; // documents affichés (ordre de l'écran : la visionneuse passe de l'un à l'autre)
  let shownDirs = []; // dossiers affichés
  // Sélection multiple (v0.9.28) : 'f:<id>' (document) ou 'd:<id>' (dossier) ; lastKey = point de départ du Maj-clic
  const selected = new Set();
  let lastKey = null;
  let left = false;
  B.onLeave(() => { left = true; });
  // Miniatures : id → { v: version du document, data } ; demandées une fois par version
  const thumbs = new Map(), asked = new Set(), failed = new Set(), queue = [];
  const fresh = (f) => { const t = thumbs.get(f.id); return t && t.v === (f.version || 1) ? t.data : null; };
  const kids = (id) => folders.filter((d) => (d.parent_id || null) === id).sort((a, b) => a.name.localeCompare(b.name, B.locale()));
  const chain = (id) => { const out = []; let d = folders.find((x) => x.id === id); while (d) { out.unshift(d); d = folders.find((x) => x.id === d.parent_id); } return out; };
  /** Nombre de documents dans un dossier et ses sous-dossiers */
  const count = (id) => files.filter((f) => f.folder_id === id).length + kids(id).reduce((n, d) => n + count(d.id), 0);
  const setCur = (id) => { cur = id; store.set('docs-folder:' + p.id, id); selected.clear(); lastKey = null; paint(); };
  /** Case de sélection d'une ligne ou d'une carte (Documents seulement, pas les fichiers d'un salon) */
  const selBox = (key, name) => inChan ? '' : `<label class="sel doc-sel" title="${tr('Sélectionner')}"><input type="checkbox" data-sel="${key}"${selected.has(key) ? ' checked' : ''}
    aria-label="${esc(tr('Sélectionner « {name} »', { name }))}" />${icon('check', 12)}</label>`;

  if (!inChan) B.renderNotesStrip($('.notes-strip', el), p);
  /** Dossier d'une réunion enregistrée (migration 055) : sa barre « Transcrire / Résumer » (reunions.js) */
  const paintMeeting = () => {
    const slot = !inChan && $('.meeting-slot', el);
    if (!slot) return;
    const mf = !query && kind === 'all' && cur ? folders.find((d) => d.id === cur && d.meeting) : null;
    if (mf && B.renderMeetingBar) B.renderMeetingBar(slot, p, mf, files.filter((f) => f.folder_id === cur));
    else slot.innerHTML = '';
  };
  if (!inChan) {
    const offs = [B.on('whisper', paintMeeting), B.on('docs-changed', (pid) => { if (pid === p.id && !left) load(); })];
    B.onLeave(() => offs.forEach((off) => off()));
  }
  /** Documents = fichiers sans salon (migration 052) ; un salon = ses fichiers */
  const fileQuery = (withChannel = true) => {
    const q = B.sb.from('files').select('*').eq('project_id', p.id);
    if (!withChannel) return q.order('created_at', { ascending: false });
    return (inChan ? q.eq('channel_id', channel.id) : q.is('channel_id', null)).order('created_at', { ascending: false });
  };
  const load = async () => {
    const [fi0, fo] = await Promise.all([fileQuery(), inChan ? { data: [] } : B.sb.from('folders').select('*').eq('project_id', p.id)]);
    let fi = fi0;
    // Migration 052 pas encore passée (quelques instants pendant la mise en ligne) : l'ancienne liste
    if (fi.error && /channel_id/.test(fi.error.message || '')) fi = inChan ? { data: [] } : await fileQuery(false);
    if (fi.error) return B.error(fi.error);
    files = fi.data;
    folders = fo.error ? [] : fo.data; // dossiers absents (migration 022 pas encore passée) : tout à la racine
    if (!inChan) $('#new-folder', el).hidden = !!fo.error;
    paint();
  };

  const folderPath = (id) => chain(id).map((d) => d.name).join(' / ');
  const fileIcon = (f) => icon(docKind(f) === 'image' ? 'image' : 'file', view === 'grid' ? 34 : 18);
  /** Miniature si on l'a, sinon l'icône du type */
  const fileFace = (f) => { const t = fresh(f); return t ? `<img class="doc-thumb" src="${esc(t)}" alt="" />` : fileIcon(f); };
  const fileActions = (f) => inChan ? `
    <button class="icon-btn" data-dl title="${tr('Télécharger')}" aria-label="${tr('Télécharger')}">${icon('download', 16)}</button>
    ${f.message_id ? `<button class="icon-btn" data-jump title="${tr('Voir le message')}" aria-label="${tr('Voir le message')}">${icon('chat', 16)}</button>` : ''}
    ${B.isGuest?.(p.id) ? '' : `<button class="icon-btn" data-to-docs title="${tr('Ranger dans Documents')}" aria-label="${tr('Ranger dans Documents')}">${icon('folder', 16)}</button>`}` : `
    <button class="icon-btn" data-dl title="${tr('Télécharger')}" aria-label="${tr('Télécharger')}">${icon('download', 16)}</button>
    ${(f.version || 1) > 1 ? `<button class="link small" data-versions>${tr('Versions')}</button>` : ''}
    <button class="icon-btn" data-rename-file title="${tr('Renommer')}" aria-label="${tr('Renommer')}">${icon('edit', 16)}</button>
    ${folders.length ? `<button class="icon-btn" data-move title="${tr('Ranger dans un dossier')}" aria-label="${tr('Ranger dans un dossier')}">${icon('arrow', 16)}</button>` : ''}
    <button class="icon-btn" data-share title="${tr('Partager par un lien')}" aria-label="${tr('Partager par un lien')}">${icon('link', 16)}</button>
    ${B.canDelete(f.project_id, f.uploader_id) ? `<button class="icon-btn" data-del title="${tr('Mettre à la corbeille')}" aria-label="${tr('Mettre à la corbeille')}">${icon('trash', 16)}</button>` : ''}`;
  const folderActions = () => `
    <button class="icon-btn" data-dl-folder title="${tr('Télécharger le dossier (zip)')}" aria-label="${tr('Télécharger le dossier (zip)')}">${icon('download', 16)}</button>
    <button class="icon-btn" data-rename title="${tr('Renommer')}" aria-label="${tr('Renommer')}">${icon('edit', 16)}</button>
    <button class="icon-btn" data-move-folder title="${tr('Déplacer')}" aria-label="${tr('Déplacer')}">${icon('arrow', 16)}</button>
    <button class="icon-btn" data-del-folder title="${tr('Supprimer le dossier')}" aria-label="${tr('Supprimer le dossier')}">${icon('trash', 16)}</button>`;

  /** Pose la miniature d'un document déjà affiché, sans tout redessiner */
  const showThumb = (f) => $$(`[data-ico="${f.id}"]`, el).forEach((box) => {
    const t = fresh(f);
    if (!t || box.querySelector('img')) return;
    box.classList.add('has-thumb');
    const img = document.createElement('img');
    img.className = 'doc-thumb'; img.alt = ''; img.src = t;
    box.querySelector('svg')?.replaceWith(img);
  });

  /** Miniatures des images affichées : lues dans file_thumbs ; celles qui manquent sont fabriquées une fois pour tous */
  async function loadThumbs(list) {
    const want = list.filter((f) => B.canPreview(f) && !fresh(f) && !asked.has(f.id + ':' + (f.version || 1)));
    if (!want.length) return;
    want.forEach((f) => asked.add(f.id + ':' + (f.version || 1)));
    for (let i = 0; i < want.length; i += 100) {
      const part = want.slice(i, i + 100);
      const { data, error } = await B.sb.from('file_thumbs').select('file_id, version, data').in('file_id', part.map((f) => f.id));
      if (error || left) return; // migration 041 pas encore passée : on garde les icônes
      for (const r of data || []) {
        const f = files.find((x) => x.id === r.file_id);
        if (f && r.version === (f.version || 1)) { thumbs.set(f.id, { v: r.version, data: r.data }); showThumb(f); }
      }
      // Pas encore de miniature (image envoyée par une IA, ou avant la 0.8.57) : on la fabrique une fois pour toute
      // l'équipe, une image à la fois. Sur téléphone, seulement pour les images légères (téléchargées en entier).
      const max = (B.isPhone() ? 4 : 20) * 1024 * 1024;
      part.filter((f) => !fresh(f) && !failed.has(f.id) && (f.size || 0) <= max).forEach((f) => queue.push(f));
    }
    makeMissing();
  }
  let making = false;
  async function makeMissing() {
    if (making) return;
    making = true;
    try {
      while (queue.length && !left) {
        const f = queue.shift();
        if (fresh(f) || failed.has(f.id)) continue;
        try {
          const res = await fetch(await B.fileUrl(f.path));
          if (!res.ok) throw new Error(String(res.status));
          const data = await B.saveThumb(f, await res.blob());
          if (!data) throw new Error('miniature');
          thumbs.set(f.id, { v: f.version || 1, data });
          showThumb(f);
        } catch { failed.add(f.id); }
      }
    } finally { making = false; }
  }

  function paint() {
    if (cur && !folders.some((d) => d.id === cur)) cur = null; // dossier supprimé entre-temps
    $$('.doc-views [data-view]', el).forEach((b) => { b.classList.toggle('on', b.dataset.view === view); b.setAttribute('aria-pressed', b.dataset.view === view); });
    const searching = Boolean(query) || kind !== 'all';
    const path = chain(cur);
    if (!inChan) $('.crumbs', el).innerHTML = [`<button class="crumb" data-go="" data-drop="">${icon('folder', 15)} ${tr('Documents')}</button>`]
      .concat(path.map((d) => `<span class="crumb-sep">›</span><button class="crumb" data-go="${d.id}" data-drop="${d.id}" translate="no">${esc(d.name)}</button>`))
      .join('');
    // Recherche ou filtre : tous les dossiers, sans les dossiers eux-mêmes ; sinon le dossier ouvert
    const q = fold(query);
    const match = (f) => (kind === 'all' || docKind(f) === kind) && (!q || fold(f.name).includes(q));
    const dirs = searching ? [] : kids(cur);
    here = (searching || inChan ? files.filter(match) : files.filter((f) => (f.folder_id || null) === cur))
      .sort(DOC_SORTS.find(([k]) => k === sort)[2]);
    shownDirs = dirs;
    // la sélection ne garde que ce qui est à l'écran
    const visible = new Set([...dirs.map((d) => 'd:' + d.id), ...here.map((f) => 'f:' + f.id)]);
    [...selected].forEach((k) => { if (!visible.has(k)) selected.delete(k); });
    paintBulk();
    loadThumbs(here);
    paintMeeting();
    const hid = (f) => (f.hidden_at ? ` <span class="hidden-note">${icon('eyeoff', 12)} ${tr('Masqué par l’équipe Bivouac : vous seul le voyez.')}</span>` : '');
    const where = (f) => (searching && f.folder_id ? `<span class="doc-where" translate="no">${icon('folder', 12)} ${esc(folderPath(f.folder_id))}</span>` : '');
    const empty = searching ? tr('Aucun document ne correspond.')
      : inChan ? tr('Aucun fichier partagé dans ce salon pour l’instant.')
      : cur ? tr('Ce dossier est vide. Déposez des fichiers ici ou rangez-y des documents.') : tr("Aucun document pour l'instant.");
    const found = searching ? `<p class="muted small doc-found">${tr(here.length > 1 ? '{n} documents trouvés' : '{n} document trouvé', { n: here.length })}
      <button class="link small" data-clear>${tr('Tout afficher')}</button></p>` : '';
    const box = $('.doc-view', el);
    box.classList.toggle('grid', view === 'grid');
    box.classList.toggle('has-sel', selected.size > 0);
    if (view === 'grid') {
      box.innerHTML = found + (dirs.length + here.length ? `<div class="doc-grid">${dirs.map((d) => {
        const n = count(d.id);
        return `<div class="doc-card folder-card${selected.has('d:' + d.id) ? ' selected' : ''}" data-folder="${d.id}" data-drop="${d.id}">
          ${selBox('d:' + d.id, d.name)}<button class="doc-card-main" data-go="${d.id}"><span class="doc-card-ico">${icon('folder', 34)}</span>
            <b translate="no">${esc(d.name)}</b><span class="muted small">${tr(n > 1 ? '{n} documents' : '{n} document', { n })}</span></button>
          <div class="doc-card-actions">${folderActions()}</div></div>`;
      }).join('')}${here.map((f) => `<div class="doc-card${selected.has('f:' + f.id) ? ' selected' : ''}" data-id="${f.id}" draggable="${folders.length ? 'true' : 'false'}">
          ${selBox('f:' + f.id, f.name)}<button class="doc-card-main file-link"><span class="doc-card-ico k-${docKind(f)}${fresh(f) ? ' has-thumb' : ''}" data-ico="${f.id}">${fileFace(f)}<span class="doc-ext">${esc(docExt(f))}</span></span>
            <b translate="no">${esc(f.name)}</b><span class="muted small">${fmtSize(f.size)} · ${timeAgo(f.updated_at || f.created_at)}${(f.version || 1) > 1 ? ` · v${f.version}` : ''}</span>${where(f)}${hid(f)}</button>
          <div class="doc-card-actions">${fileActions(f)}</div></div>`).join('')}</div>`
        : `<p class="muted doc-empty">${empty}</p>`);
      return;
    }
    const dirRows = dirs.map((d) => {
      const n = count(d.id);
      return `
      <tr data-folder="${d.id}" data-drop="${d.id}" class="folder-row${selected.has('d:' + d.id) ? ' selected' : ''}">
        ${inChan ? '' : `<td class="sel-col">${selBox('d:' + d.id, d.name)}</td>`}<td><button class="file-link" data-go="${d.id}">${icon('folder', 18)} <span translate="no">${esc(d.name)}</span></button></td>
        <td class="muted small">${tr(n > 1 ? '{n} documents' : '{n} document', { n })}</td>
        <td></td><td></td>
        <td class="doc-actions">${folderActions()}</td>
      </tr>`;
    }).join('');
    const fileRows = here.map((f) => {
      const by = B.person(f.updated_by || f.uploader_id);
      return `
      <tr data-id="${f.id}" draggable="${folders.length ? 'true' : 'false'}"${selected.has('f:' + f.id) ? ' class="selected"' : ''}>
        ${inChan ? '' : `<td class="sel-col">${selBox('f:' + f.id, f.name)}</td>`}<td><button class="file-link"><span class="doc-ico${fresh(f) ? ' has-thumb' : ''}" data-ico="${f.id}">${fileFace(f)}</span> <span translate="no">${esc(f.name)}</span></button>
          ${(f.version || 1) > 1 ? `<span class="version-badge" title="${tr('Version {v}', { v: f.version })}">v${f.version}</span>` : ''}<span class="doc-when-tel">${timeAgo(f.updated_at || f.created_at)}</span>${where(f)}${hid(f)}</td>
        <td>${fmtSize(f.size)}</td>
        <td>${avatar(by, 22)} ${esc(by.display_name)}</td>
        <td>${timeAgo(f.updated_at || f.created_at)}</td>
        <td class="doc-actions">${fileActions(f)}</td>
      </tr>`;
    }).join('');
    const n = dirs.length + here.length, allOn = n > 0 && selected.size === n;
    const selHead = inChan ? '' : `<th class="sel-col">${n ? `<label class="sel doc-sel" title="${tr('Tout sélectionner')}"><input type="checkbox" data-sel-all aria-label="${tr('Tout sélectionner')}"${allOn ? ' checked' : ''} />${icon('check', 12)}</label>` : ''}</th>`;
    box.innerHTML = `${found}<table class="doc-table${inChan ? '' : ' with-sel'}"><thead><tr>${selHead}<th>${tr('Nom')}</th><th>${tr('Taille')}</th><th>${tr(inChan ? 'Partagé par' : 'Modifié par')}</th><th>${tr('Date')}</th><th></th></tr></thead>
      <tbody>${dirRows + fileRows || `<tr><td colspan="${inChan ? 5 : 6}" class="muted">${empty}</td></tr>`}</tbody></table>`;
  }

  // ---------- Sélection multiple (v0.9.28) ----------
  const order = () => [...shownDirs.map((d) => 'd:' + d.id), ...here.map((f) => 'f:' + f.id)];
  const pickedFiles = () => here.filter((f) => selected.has('f:' + f.id));
  const pickedDirs = () => shownDirs.filter((d) => selected.has('d:' + d.id));
  /** Barre « N éléments sélectionnés · Télécharger · Déplacer · Corbeille · ✕ » */
  function paintBulk() {
    const bar = !inChan && $('.docs-bulk', el);
    if (!bar) return;
    const n = selected.size, total = shownDirs.length + here.length;
    bar.hidden = !n;
    if (!n) { bar.innerHTML = ''; return; }
    const nd = pickedDirs().length, nf = n - nd;
    const what = nd && nf ? tr('{n} éléments sélectionnés', { n })
      : nd ? tr(nd > 1 ? '{n} dossiers sélectionnés' : '{n} dossier sélectionné', { n: nd })
      : tr(nf > 1 ? '{n} documents sélectionnés' : '{n} document sélectionné', { n: nf });
    bar.innerHTML = `<strong>${what}</strong>
      ${n < total ? `<button type="button" class="btn small" data-bulk-all>${tr('Tout sélectionner')}</button>` : ''}
      <span class="spacer"></span>
      <button type="button" class="btn small" data-bulk-dl>${icon('download', 14)} ${tr('Télécharger')}</button>
      ${folders.length ? `<button type="button" class="btn small" data-bulk-move>${icon('arrow', 14)} ${tr('Déplacer')}</button>` : ''}
      <button type="button" class="btn small danger-ghost" data-bulk-del>${icon('trash', 14)} ${tr('Corbeille')}</button>
      <button type="button" class="btn small" data-bulk-clear title="${tr('Annuler la sélection')}" aria-label="${tr('Annuler la sélection')}">${icon('x', 14)}</button>`;
  }
  const selectAll = () => { order().forEach((k) => selected.add(k)); paint(); };
  const clearSel = () => { selected.clear(); lastKey = null; paint(); };
  if (!inChan) {
    // Ctrl+A / Cmd+A sélectionne tout le dossier ouvert ; Échap annule la sélection (hors des champs et des fenêtres)
    const onKey = (e) => {
      if (left || !el.isConnected || $('#modal:not(:empty)') || e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && order().length) { e.preventDefault(); selectAll(); }
      else if (e.key === 'Escape' && selected.size) clearSel();
    };
    document.addEventListener('keydown', onKey);
    B.onLeave(() => document.removeEventListener('keydown', onKey));
    $('.docs-bulk', el).addEventListener('click', async (e) => {
      if (e.target.closest('[data-bulk-clear]')) return clearSel();
      if (e.target.closest('[data-bulk-all]')) return selectAll();
      const fs = pickedFiles(), ds = pickedDirs();
      if (e.target.closest('[data-bulk-dl]')) {
        if (fs.length === 1 && !ds.length) return B.downloadFile(fs[0]).catch(B.error);
        const list = fs.map((f) => ({ f, dir: '' }));
        ds.forEach((d) => list.push(...treeFiles(d.id, d.name + '/')));
        const name = ds.length === 1 && !fs.length ? ds[0].name : `${p.name} - ${tr('sélection')}`;
        return zipList(name, list).catch(B.error);
      }
      if (e.target.closest('[data-bulk-move]')) {
        const to = await pickFolder(tr(selected.size > 1 ? 'Déplacer {n} éléments dans…' : 'Déplacer 1 élément dans…', { n: selected.size }), ds.map((d) => d.id));
        if (to === undefined) return;
        return moveMany(fs, ds, to || null);
      }
      if (e.target.closest('[data-bulk-del]')) return trashMany(fs, ds).catch(B.error);
    });
  }
  /** Ranger plusieurs documents et dossiers dans un dossier ('' / null = racine) */
  async function moveMany(fs, ds, to) {
    const errs = [];
    for (const f of fs) {
      if ((f.folder_id || null) === to) continue;
      const { error } = await B.sb.rpc('move_file', { p_file: f.id, p_folder: to });
      if (error) errs.push(error);
    }
    for (const d of ds) {
      if ((d.parent_id || null) === to || d.id === to) continue;
      const { error } = await B.sb.rpc('move_folder', { p_folder: d.id, p_parent: to });
      if (error) errs.push(error);
    }
    selected.clear();
    await load();
    if (errs.length) return B.error(errs[0]);
    const dest = to ? folders.find((d) => d.id === to)?.name : tr('Documents');
    B.toast(tr(fs.length + ds.length > 1 ? '{n} éléments rangés dans « {to} ».' : '1 élément rangé dans « {to} ».', { n: fs.length + ds.length, to: esc(dest || '') }), { type: 'success', timeout: 4000 });
  }
  /** Mettre plusieurs documents et dossiers à la corbeille (une seule question) */
  async function trashMany(fs, ds) {
    const okFiles = fs.filter((f) => B.canDelete(f.project_id, f.uploader_id));
    const skipped = fs.length - okFiles.length;
    if (!okFiles.length && !ds.length) {
      return B.toast(tr('Vous ne pouvez pas supprimer ces documents : seuls la personne qui les a envoyés, le Créateur et les Administrateurs le peuvent.'), { type: 'error', timeout: 7000 });
    }
    const inside = ds.reduce((n, d) => n + count(d.id), 0);
    const parts = [];
    if (okFiles.length) parts.push(tr(okFiles.length > 1 ? '{n} documents' : '1 document', { n: okFiles.length }));
    if (ds.length) parts.push(tr(ds.length > 1 ? '{n} dossiers' : '1 dossier', { n: ds.length })
      + (inside ? ' ' + tr(inside > 1 ? '(avec les {n} documents qu’ils contiennent)' : '(avec le document qu’ils contiennent)', { n: inside }) : ''));
    const q = tr('Mettre à la corbeille {what} ?', { what: parts.join(tr(' et ')) }) + ' ' + tr('Vous pourrez tout récupérer pendant 30 jours.')
      + (skipped ? ' ' + tr(skipped > 1 ? '({n} autres documents ne sont pas à vous : ils restent.)' : '({n} autre document n’est pas à vous : il reste.)', { n: skipped }) : '');
    if (!(await B.confirm(q, tr('Mettre à la corbeille')))) return;
    const errs = [];
    for (const f of okFiles) await B.trashFile(f).catch((err) => errs.push(err));
    for (const d of ds) { const { error } = await B.sb.rpc('delete_folder', { p_folder: d.id }); if (error) errs.push(error); }
    selected.clear();
    await load();
    if (errs.length) B.error(errs[0]);
    const done = okFiles.length + ds.length - errs.length;
    if (done > 0) B.toast(tr(done > 1 ? '{n} éléments sont dans la corbeille.' : '1 élément est dans la corbeille.', { n: done }), { type: 'success', timeout: 8000,
      actions: [[tr('Ouvrir la corbeille'), '', () => B.openTrash(p, load).catch(B.error)]] });
  }
  // Cocher / décocher (Maj-clic : toute la plage depuis la dernière case touchée)
  $('.doc-view', el).addEventListener('change', (e) => {
    const all = e.target.closest('[data-sel-all]');
    if (all) { if (all.checked) selectAll(); else clearSel(); return; }
    const box = e.target.closest('[data-sel]');
    if (!box) return;
    const key = box.dataset.sel, on = box.checked, keys = order();
    if (shiftDown && lastKey && keys.includes(lastKey)) {
      const [a, b] = [keys.indexOf(lastKey), keys.indexOf(key)].sort((x, y) => x - y);
      keys.slice(a, b + 1).forEach((k) => (on ? selected.add(k) : selected.delete(k)));
    } else if (on) selected.add(key); else selected.delete(key);
    lastKey = key;
    paint();
  });
  let shiftDown = false;
  $('.doc-view', el).addEventListener('pointerdown', (e) => { shiftDown = e.shiftKey; }, true);
  $('.doc-view', el).addEventListener('keydown', (e) => { if (e.key === ' ') shiftDown = e.shiftKey; }, true);

  $('#doc-q', el).addEventListener('input', debounce((e) => { query = e.target.value.trim(); paint(); }, 150));
  $('#doc-type', el).onchange = (e) => { kind = e.target.value; paint(); };
  $('#doc-sort', el).value = sort;
  $('#doc-sort', el).onchange = (e) => { sort = e.target.value; store.set(sortKey, sort); paint(); };
  $('.doc-views', el).addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]');
    if (!b) return;
    view = b.dataset.view;
    store.set('docs-view', view);
    paint();
  });

  /** Fenêtre « nom du dossier » ; renvoie le nom saisi, ou null */
  function askName(title, value = '', { max = 60, placeholder = tr('Ex. Comptabilité'), selectBase = 0 } = {}) {
    return new Promise((resolve) => {
      const m = B.modal(`
        <h2>${title}</h2>
        <form id="folder-form">
          <input name="name" maxlength="${max}" required value="${esc(value)}" placeholder="${esc(placeholder)}" />
          <div class="actions"><button type="button" class="btn" data-close>${tr('Annuler')}</button>
            <button class="btn primary">${tr('Valider')}</button></div>
        </form>`);
      const input = $('input', m);
      input.focus();
      // un document : seul le nom est sélectionné, pas l'extension (comme l'explorateur de Windows)
      if (selectBase && value.length > selectBase) input.setSelectionRange(0, value.length - selectBase); else input.select();
      $('[data-close]', m).onclick = () => { B.closeModal(); resolve(null); };
      $('#folder-form', m).onsubmit = (e) => {
        e.preventDefault();
        const v = input.value.trim().replace(/[\/\\]+/g, '-');
        B.closeModal(); resolve(v || null);
      };
    });
  }

  /** Fenêtre « Ranger dans… » : arborescence des dossiers ; renvoie l'id choisi ('' = racine), ou undefined */
  function pickFolder(title, exclude = null) {
    const banned = new Set();
    const walk = (id) => { banned.add(id); kids(id).forEach((d) => walk(d.id)); };
    [].concat(exclude || []).forEach(walk);
    const tree = (id, depth) => kids(id).filter((d) => !banned.has(d.id)).map((d) =>
      `<button class="folder-pick" data-pick="${d.id}" style="padding-left:${12 + depth * 18}px">${icon('folder', 16)} <span translate="no">${esc(d.name)}</span></button>`
      + tree(d.id, depth + 1)).join('');
    return new Promise((resolve) => {
      const m = B.modal(`
        <h2>${title}</h2>
        <div class="folder-tree">
          <button class="folder-pick" data-pick="">${icon('folder', 16)} ${tr('Documents (racine)')}</button>
          ${tree(null, 1)}
        </div>
        <div class="actions"><button class="btn" data-close>${tr('Annuler')}</button></div>`);
      $('[data-close]', m).onclick = () => { B.closeModal(); resolve(undefined); };
      m.addEventListener('click', (e) => {
        const b = e.target.closest('[data-pick]');
        if (!b) return;
        B.closeModal(); resolve(b.dataset.pick);
      });
    });
  }

  const moveFile = async (f, folderId) => {
    const { error } = await B.sb.rpc('move_file', { p_file: f.id, p_folder: folderId || null });
    if (error) return B.error(error);
    f.folder_id = folderId || null;
    paint();
  };
  const moveFolder = async (d, parentId) => {
    const { error } = await B.sb.rpc('move_folder', { p_folder: d.id, p_parent: parentId || null });
    if (error) return B.error(error);
    load();
  };

  if ($('#doc-journal', el)) $('#doc-journal', el).onclick = () => B.openDocJournal(p).catch(B.error);
  if (!inChan) $('#doc-trash', el).onclick = () => B.openTrash(p, load).catch(B.error);
  if (!inChan) $('#new-folder', el).onclick = async () => {
    const name = await askName(tr('Nouveau dossier'));
    if (!name) return;
    const { error } = await B.sb.rpc('create_folder', { p_project: p.id, p_parent: cur, p_name: name });
    if (error) return B.error(error);
    load();
  };
  if (!inChan) $('.crumbs', el).addEventListener('click', (e) => {
    const b = e.target.closest('[data-go]');
    if (b) setCur(b.dataset.go || null);
  });

  // Glisser un document sur un dossier (ou sur le fil d'Ariane) pour l'y ranger
  el.addEventListener('dragstart', (e) => {
    const row = e.target.closest?.('[data-id][draggable="true"]');
    if (row) { e.dataTransfer.setData('text/bivouac-file', row.dataset.id); e.dataTransfer.effectAllowed = 'move'; }
  });
  // Fichiers ou dossiers venus de l'ordinateur (v0.9.28) : déposés sur la liste = dans le dossier ouvert,
  // sur un dossier = dans ce dossier
  const external = (e) => !inChan && e.dataTransfer?.types?.includes('Files') && !e.dataTransfer.types.includes('text/bivouac-file');
  const unmark = () => el.querySelectorAll('.drop-over').forEach((x) => x.classList.toggle('drop-over', false));
  el.addEventListener('dragover', (e) => {
    const t = e.target.closest?.('[data-drop]');
    if (t && e.dataTransfer.types.includes('text/bivouac-file')) { e.preventDefault(); t.classList.add('drop-over'); return; }
    if (external(e) && e.target.closest?.('.doc-view, .crumbs')) {
      e.preventDefault();
      (t || $('.doc-view', el)).classList.add('drop-over');
    }
  });
  el.addEventListener('dragleave', (e) => { (e.target.closest?.('[data-drop]') || e.target.closest?.('.doc-view'))?.classList.toggle('drop-over', false); });
  el.addEventListener('drop', (e) => {
    const t = e.target.closest?.('[data-drop]');
    unmark();
    if (external(e) && e.target.closest?.('.doc-view, .crumbs')) {
      e.preventDefault();
      return dropUpload(e.dataTransfer, t ? (t.dataset.drop || null) : cur);
    }
    const id = e.dataTransfer.getData('text/bivouac-file');
    if (!t || !id) return;
    e.preventDefault();
    const to = t.dataset.drop || null;
    // un document sélectionné entraîne toute la sélection avec lui
    if (selected.has('f:' + id) && selected.size > 1) return moveMany(pickedFiles(), pickedDirs().filter((d) => d.id !== to), to);
    const f = files.find((x) => x.id === id);
    if (f && (f.folder_id || null) !== to) moveFile(f, to);
  });

  // ---------- Envoyer des fichiers et des dossiers (v0.9.28) ----------
  const sameName = (a, b) => fold(String(a).trim()) === fold(String(b).trim());
  /** « Rapport.pdf » → « Rapport (2).pdf », premier nom libre parmi `taken` */
  const nextName = (name, taken) => {
    const m = String(name).match(/^(.*?)(\.[^.]{1,8})?$/), base = m[1] || name, ext = m[2] || '';
    for (let n = 2; ; n++) { const alt = `${base} (${n})${ext}`; if (!taken.some((t) => sameName(t, alt))) return alt; }
  };
  /**
   * Même nom à l'arrivée : la question, une fois (« Faire de même pour les N suivants » quand il en reste).
   * kind 'file' → replace | keep | skip ; kind 'folder' → merge | replace | skip. Renvoie { choice, all }.
   */
  function askConflict(kind, name, rest) {
    return new Promise((resolve) => {
      const file = kind === 'file';
      const opts = file
        ? [['replace', tr('Remplacer'), tr('Le document existant reçoit une nouvelle version ; l’ancienne reste dans « Versions ».')],
           ['keep', tr('Garder les deux'), tr('Le nouveau s’appelle « {name} ».', { name: nextName(name, [name]) })],
           ['skip', tr('Ignorer'), tr('Le document existant ne change pas ; celui-ci n’est pas envoyé.')]]
        : [['merge', tr('Fusionner'), tr('Le contenu va dans le dossier existant ; pour un document au même nom, on vous redemande.')],
           ['replace', tr('Remplacer'), tr('Le dossier existant part à la corbeille (récupérable 30 jours) et le nouveau prend sa place.')],
           ['skip', tr('Ignorer'), tr('Ce dossier n’est pas envoyé.')]];
      const m = B.modal(`<h2>${icon(file ? 'file' : 'folder', 20)} ${file ? tr('Un document porte déjà ce nom') : tr('Un dossier porte déjà ce nom')}</h2>
        <p>${tr(file ? '« {name} » existe déjà à cet endroit. Que faire ?' : 'Le dossier « {name} » existe déjà à cet endroit. Que faire ?', { name: `<strong translate="no">${esc(name)}</strong>` })}</p>
        <div class="conflict-opts">${opts.map(([v, l, d], i) => `<button type="button" class="conflict-opt${i === 0 ? ' primary' : ''}" data-choice="${v}"><b>${l}</b><span>${esc(d)}</span></button>`).join('')}</div>
        ${rest > 0 ? `<label class="check conflict-all"><input type="checkbox" id="conflict-all" /> ${tr(rest > 1 ? 'Faire de même pour les {n} suivants' : 'Faire de même pour le suivant', { n: rest })}</label>` : ''}
        <div class="actions"><button type="button" class="btn" data-close>${tr('Tout arrêter')}</button></div>`, { locked: true });
      $('[data-close]', m).onclick = () => { B.closeModal(); resolve({ choice: 'stop', all: true }); };
      m.addEventListener('click', (e) => {
        const b = e.target.closest('[data-choice]');
        if (!b) return;
        const all = Boolean($('#conflict-all', m)?.checked);
        B.closeModal(); resolve({ choice: b.dataset.choice, all });
      });
      $('[data-choice]', m).focus();
    });
  }
  /** Barre d'avancement de l'envoi (au-dessus de la liste) */
  const progress = (done, total, name) => {
    const bar = $('.doc-progress', el);
    if (!bar) return;
    bar.hidden = done >= total;
    bar.innerHTML = done >= total ? '' : `<span>${tr('Envoi {i} sur {n}', { i: done + 1, n: total })} · <span translate="no">${esc(name)}</span></span>
      <progress max="${total}" value="${done}"></progress>`;
  };
  let sending = false;
  /**
   * Envoie des fichiers, en recréant leurs dossiers : items = [{ file, dir: 'Dossier/Sous-dossier' ('' = ici) }],
   * dirs = dossiers (même vides) à créer, target = dossier d'arrivée (null = racine).
   * Même nom : askConflict (dossier de premier niveau : Fusionner / Remplacer ; document : Remplacer / Garder les deux / Ignorer).
   */
  async function uploadItems(items, dirs = [], target = cur) {
    if (sending) return B.toast(tr('Un envoi est déjà en cours : attendez qu’il se termine.'), { timeout: 4000 });
    const ok = new Set(B.acceptFiles(items.map((x) => x.file)));
    items = items.filter((x) => ok.has(x.file));
    const clean = (seg) => String(seg).trim().replace(/[\/\\]+/g, '-').slice(0, 60);
    const norm = (d) => String(d || '').split('/').map(clean).filter(Boolean).join('/');
    items = items.map((x) => ({ ...x, dir: norm(x.dir) }));
    dirs = [...new Set(dirs.map(norm).filter(Boolean))];
    if (!items.length && !dirs.length) return;
    sending = true;
    const map = new Map([['', target]]); // chemin relatif → id du dossier
    const stats = { sent: 0, replaced: 0, skipped: 0, failed: 0 };
    try {
      // 1. Dossiers de premier niveau qui existent déjà : Fusionner / Remplacer / Ignorer
      const tops = [...new Set([...items.map((x) => x.dir), ...dirs].filter(Boolean).map((d) => d.split('/')[0]))];
      const clashes = tops.filter((t) => kids(target).some((d) => sameName(d.name, t)));
      let folderAll = null;
      const dropped = new Set();
      for (let i = 0; i < clashes.length; i++) {
        const t = clashes[i], existing = kids(target).find((d) => sameName(d.name, t));
        const r = folderAll || await askConflict('folder', existing.name, clashes.length - i - 1);
        if (r.choice === 'stop') { items = []; dirs = []; break; }
        if (r.all) folderAll = r;
        if (r.choice === 'skip') dropped.add(t);
        else if (r.choice === 'merge') map.set(t, existing.id);
        else if (r.choice === 'replace') {
          const del = await B.sb.rpc('delete_folder', { p_folder: existing.id });
          if (del.error) { B.error(del.error); dropped.add(t); } else await load();
        }
      }
      const under = (d) => dropped.has(String(d).split('/')[0]);
      items = items.filter((x) => !under(x.dir));
      dirs = dirs.filter((d) => !under(d));
      // 2. Les dossiers (create_folder renvoie celui qui existe déjà : la fusion se fait toute seule)
      const ensure = async (path) => {
        if (map.has(path)) return map.get(path);
        const cut = path.lastIndexOf('/');
        const parent = await ensure(cut < 0 ? '' : path.slice(0, cut));
        const { data, error } = await B.sb.rpc('create_folder', { p_project: p.id, p_parent: parent, p_name: path.slice(cut + 1) });
        if (error) throw error;
        map.set(path, data);
        return data;
      };
      for (const d of dirs) await ensure(d);
      for (const x of items) await ensure(x.dir);
      if (dirs.length || items.some((x) => x.dir)) await load();
      // 3. Les documents, un par un ; même nom dans le même dossier = la question
      const clash = (x) => files.find((f) => (f.folder_id || null) === (map.get(x.dir) || null) && sameName(f.name, x.file.name));
      let fileAll = null, left2 = items.filter(clash).length;
      for (let i = 0; i < items.length; i++) {
        if (left) break;
        const x = items[i], folder = map.get(x.dir) || null, existing = clash(x);
        progress(i, items.length, x.file.name);
        try {
          if (existing) {
            left2--;
            const r = fileAll || await askConflict('file', existing.name, left2);
            if (r.choice === 'stop') break;
            if (r.all) fileAll = r;
            if (r.choice === 'skip') { stats.skipped++; continue; }
            if (r.choice === 'replace') {
              await B.saveFileVersion(existing, x.file);
              existing.version = (existing.version || 1) + 1;
              stats.replaced++; continue;
            }
            const taken = files.filter((f) => (f.folder_id || null) === folder).map((f) => f.name);
            const row = await B.uploadFile(p.id, x.file, null, folder, nextName(x.file.name, taken));
            if (row) files.push(row);
          } else {
            const row = await B.uploadFile(p.id, x.file, null, folder);
            if (row) files.push(row); // un 2e fichier au même nom dans le même envoi est vu comme un conflit
          }
          stats.sent++;
        } catch (err) { stats.failed++; B.error(err); }
      }
    } catch (err) { B.error(err); } finally {
      sending = false;
      progress(1, 1, '');
      await load();
    }
    const parts = [];
    if (stats.sent) parts.push(tr(stats.sent > 1 ? '{n} documents envoyés' : '1 document envoyé', { n: stats.sent }));
    if (stats.replaced) parts.push(tr(stats.replaced > 1 ? '{n} remplacés (nouvelle version)' : '1 remplacé (nouvelle version)', { n: stats.replaced }));
    if (stats.skipped) parts.push(tr(stats.skipped > 1 ? '{n} ignorés' : '1 ignoré', { n: stats.skipped }));
    if (parts.length) B.toast(parts.join(' · '), { type: stats.failed ? 'info' : 'success', timeout: 5000 });
  }
  /** Fichiers seuls (bouton, téléphone) */
  const upload = (list, target = cur) => uploadItems([...list].map((file) => ({ file, dir: '' })), [], target);
  /** Fichiers choisis avec « un dossier » : chaque fichier connaît son chemin (webkitRelativePath = « Dossier/sous/nom.ext ») */
  const fromPicker = (list) => [...list].map((file) => {
    const rel = file.webkitRelativePath || file.name;
    return { file, dir: rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '' };
  });
  /** Glisser-déposer depuis l'ordinateur : fichiers ET dossiers (lus récursivement, dossiers vides compris) */
  async function fromDrop(dt) {
    const entries = [...(dt.items || [])].map((it) => it.kind === 'file' && it.webkitGetAsEntry?.()).filter(Boolean);
    if (!entries.length) return { items: [...(dt.files || [])].map((file) => ({ file, dir: '' })), dirs: [] };
    const items = [], dirs = [];
    const readAll = (reader) => new Promise((resolve, reject) => {
      const out = [];
      const next = () => reader.readEntries((batch) => { if (!batch.length) resolve(out); else { out.push(...batch); next(); } }, reject);
      next();
    });
    const walk = async (entry, dir) => {
      if (entry.isFile) {
        const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
        items.push({ file, dir });
      } else if (entry.isDirectory) {
        const path = dir ? `${dir}/${entry.name}` : entry.name;
        dirs.push(path);
        for (const child of await readAll(entry.createReader())) await walk(child, path);
      }
    };
    for (const e of entries) await walk(e, '');
    return { items, dirs };
  }
  const dropUpload = (dt, target = cur) => {
    // les entrées se lisent pendant l'événement « drop » : on les prend tout de suite
    fromDrop(dt).then(({ items, dirs }) => uploadItems(items, dirs, target)).catch(B.error);
  };

  const input = $('#doc-input', el);
  if (input) {
    const dirInput = $('#dir-input', el);
    $('#pick', el).onclick = () => input.click();
    $('#pick-phone', el).onclick = () => input.click(); // téléphone : un vrai bouton (pas de glisser-déposer au doigt)
    // « un dossier » : seulement là où le navigateur sait choisir un dossier
    if (!('webkitdirectory' in dirInput)) $('.pick-dir-wrap', el).hidden = true;
    $('#pick-dir', el).onclick = () => dirInput.click();
    input.onchange = () => { upload([...input.files]); input.value = ''; };
    dirInput.onchange = () => { const list = fromPicker(dirInput.files); dirInput.value = ''; uploadItems(list); };
    const zone = $('.drop-zone', el);
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('over'));
    zone.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); zone.classList.remove('over'); dropUpload(e.dataTransfer); });
  }

  $('.doc-view', el).addEventListener('click', async (e) => {
    if (e.target.closest('[data-clear]')) {
      query = ''; kind = 'all'; $('#doc-q', el).value = ''; $('#doc-type', el).value = 'all';
      return paint();
    }
    if (e.target.closest('.sel')) return; // case de sélection : gérée par l'événement « change »
    const drow = e.target.closest('[data-folder]');
    if (drow) {
      const d = folders.find((x) => x.id === drow.dataset.folder);
      if (!d) return;
      if (e.target.closest('[data-dl-folder]')) return downloadFolder(d).catch(B.error);
      if (e.target.closest('[data-rename]')) {
        const name = await askName(tr('Renommer le dossier'), d.name);
        if (!name || name === d.name) return;
        const { error } = await B.sb.rpc('rename_folder', { p_folder: d.id, p_name: name });
        return error ? B.error(error) : load();
      }
      if (e.target.closest('[data-move-folder]')) {
        const to = await pickFolder(tr('Déplacer « {name} » dans…', { name: esc(d.name) }), d.id);
        if (to !== undefined && (to || null) !== (d.parent_id || null)) moveFolder(d, to);
        return;
      }
      if (e.target.closest('[data-del-folder]')) return deleteFolder(d).catch(B.error);
      return setCur(d.id);
    }
    const row = e.target.closest('[data-id]');
    if (!row) return;
    const f = files.find((x) => x.id === row.dataset.id);
    if (e.target.closest('.file-link')) {
      if (!B.canPreview(f)) return B.openFile(f).catch(B.error);
      const imgs = here.filter((x) => B.canPreview(x));
      return openViewer(imgs, Math.max(0, imgs.indexOf(f)), e.target.closest('.file-link'));
    }
    if (e.target.closest('[data-dl]')) return B.downloadFile(f).catch(B.error);
    if (e.target.closest('[data-to-docs]')) { // le fichier quitte le salon pour le dossier de ce salon dans Documents
      const { data, error } = await B.sb.rpc('file_to_documents', { p_file: f.id });
      if (error) return B.error(error);
      files = files.filter((x) => x.id !== f.id);
      paint();
      B.toast(tr('« {name} » est rangé dans Documents › {folder}.', { name: esc(f.name), folder: esc(data?.name || '') }), { type: 'success', timeout: 6000,
        actions: [[tr('Ouvrir Documents'), '', () => { B.closeModal(); if (data?.folder) store.set('docs-folder:' + p.id, data.folder); location.hash = `#/p/${p.id}/documents`; }]] });
      return;
    }
    if (e.target.closest('[data-jump]')) { // aller au message où le fichier a été partagé
      B.closeModal();
      B.pendingJump = f.message_id;
      const to = channel.kind === 'ai' ? `#/p/${p.id}/atelier` : `#/p/${p.id}/discussion/${channel.id}`;
      if (location.hash === to) B.route(); else location.hash = to;
      return;
    }
    if (e.target.closest('[data-versions]')) return showVersions(f).catch(B.error);
    if (e.target.closest('[data-rename-file]')) return renameFile(f).catch(B.error);
    if (e.target.closest('[data-move]')) {
      const to = await pickFolder(tr('Ranger « {name} » dans…', { name: esc(f.name) }));
      if (to !== undefined && (to || null) !== (f.folder_id || null)) moveFile(f, to);
      return;
    }
    if (e.target.closest('[data-share]')) return B.openShareFile(f).catch(B.error);
    if (e.target.closest('[data-del]')) {
      if (!(await B.confirm(tr('Mettre « {name} » à la corbeille ? Vous pourrez le récupérer pendant 30 jours.', { name: f.name }), tr('Mettre à la corbeille')))) return;
      try { await B.trashFile(f); } catch (err) { return B.error(err); }
      load();
      B.toast(tr('« {name} » est dans la corbeille.', { name: esc(f.name) }), { type: 'success', timeout: 8000,
        actions: [[tr('Annuler'), '', async () => { await B.restoreFile(f.id).catch(B.error); load(); }]] });
    }
  });

  /**
   * Visionneuse : l'image en grand, sur fond nuit. La miniature s'affiche tout de suite (floue), puis l'image entière
   * une fois téléchargée. ← → (ou glisser au doigt) pour passer d'une image à l'autre, Échap pour fermer.
   */
  function openViewer(list, start, from) {
    if (!list.length) return;
    let i = start, token = 0;
    const v = document.createElement('div');
    v.className = 'img-viewer';
    v.setAttribute('role', 'dialog');
    v.setAttribute('aria-modal', 'true');
    v.setAttribute('aria-label', tr('Aperçu de l\'image'));
    v.innerHTML = `
      <div class="iv-top">
        <span class="iv-name" translate="no"></span><span class="iv-count"></span>
        <button class="icon-btn iv-download" title="${tr('Télécharger')}" aria-label="${tr('Télécharger')}">${icon('download', 20)}</button>
        <button class="icon-btn iv-close" title="${tr('Fermer')}" aria-label="${tr('Fermer')}">${icon('x', 20)}</button>
      </div>
      <div class="iv-stage">
        <button class="icon-btn iv-prev" title="${tr('Image précédente')}" aria-label="${tr('Image précédente')}">${icon('back', 22)}</button>
        <img class="iv-img" alt="" />
        <p class="iv-msg" hidden></p>
        <button class="icon-btn iv-next" title="${tr('Image suivante')}" aria-label="${tr('Image suivante')}">${icon('chevron', 22)}</button>
      </div>
      <p class="iv-meta"></p>`;
    document.body.appendChild(v);
    const img = $('.iv-img', v), msg = $('.iv-msg', v);
    const show = async () => {
      const f = list[i], mine = ++token;
      const by = B.person(f.updated_by || f.uploader_id);
      $('.iv-name', v).textContent = f.name;
      $('.iv-count', v).textContent = list.length > 1 ? `${i + 1} / ${list.length}` : '';
      $('.iv-meta', v).textContent = `${fmtSize(f.size)} · ${by.display_name} · ${timeAgo(f.updated_at || f.created_at)}`;
      $('.iv-prev', v).hidden = $('.iv-next', v).hidden = list.length < 2;
      msg.hidden = true;
      img.alt = f.name;
      const t = fresh(f);
      img.classList.toggle('iv-blur', Boolean(t));
      if (t) img.src = t; else img.removeAttribute('src');
      img.hidden = !t;
      try {
        const url = await B.fileUrl(f.path);
        const full = new Image();
        full.referrerPolicy = 'no-referrer';
        full.src = url;
        await full.decode();
        if (mine !== token) return;
        img.src = url; img.hidden = false; img.classList.remove('iv-blur');
      } catch {
        if (mine !== token) return;
        msg.textContent = tr('Aperçu impossible. Ouvrez le fichier pour le voir.');
        msg.hidden = false;
      }
    };
    const go = (d) => { if (list.length > 1) { i = (i + d + list.length) % list.length; show(); } };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'ArrowRight') go(1);
    };
    function close() {
      if (!v.isConnected) return;
      token++;
      v.parentNode.removeChild(v);
      document.removeEventListener('keydown', onKey, true);
      if (from && from.isConnected) from.focus();
    }
    document.addEventListener('keydown', onKey, true);
    B.onLeave(close);
    $('.iv-close', v).onclick = close;
    $('.iv-prev', v).onclick = () => go(-1);
    $('.iv-next', v).onclick = () => go(1);
    $('.iv-download', v).onclick = () => B.downloadFile(list[i]).catch(B.error);
    $('.iv-stage', v).addEventListener('click', (e) => { if (e.target.classList.contains('iv-stage')) close(); });
    let x0 = null;
    v.addEventListener('touchstart', (e) => { x0 = e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive: true });
    v.addEventListener('touchend', (e) => {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0;
      x0 = null;
      if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
    });
    $('.iv-close', v).focus();
    show();
  }

  /** Télécharge un dossier entier en .zip (sous-dossiers compris, dernière version de chaque document).
   *  Les documents sont lus un par un depuis le stockage (adresses signées 5 min), puis assemblés par B.makeZip. */
  let zipping = false;
  /**
   * Supprimer un dossier AVEC son contenu (02/12, Apo, migration 056) : ses documents, sous-dossiers compris, vont à la
   * corbeille. Depuis la v0.9.28 (migration 064), le dossier y est visible EN DOSSIER et se restaure d'un bloc.
   * La fenêtre annonce le nombre exact de documents (compté par la base : folder_contents). Un membre ne supprime ainsi
   * que ses propres documents : s'il y a ceux des autres, seuls le Créateur et les Administrateurs peuvent.
   */
  async function deleteFolder(d) {
    const { data, error } = await B.sb.rpc('folder_contents', { p_folder: d.id });
    if (error) throw error;
    const c = (Array.isArray(data) ? data[0] : data) || {};
    const n = c.n_files || 0, sub = c.n_folders || 0;
    if (c.n_others > 0 && !B.isManager(p.id)) {
      return B.error(new Error(tr(c.n_others > 1
        ? 'Ce dossier contient {n} documents envoyés par d\'autres personnes : seuls le Créateur et les Administrateurs peuvent le supprimer avec son contenu.'
        : 'Ce dossier contient un document envoyé par une autre personne : seuls le Créateur et les Administrateurs peuvent le supprimer avec son contenu.', { n: c.n_others })));
    }
    const what = n === 0 ? tr(sub ? 'Il ne contient aucun document.' : 'Il est vide.')
      : tr(n > 1 ? '{n} documents seront supprimés' : '1 document sera supprimé', { n })
        + (sub ? ' ' + tr(sub > 1 ? '(dossier et {k} sous-dossiers compris).' : '(dossier et son sous-dossier compris).', { k: sub }) : '.')
        + ' ' + tr('Le dossier reste 30 jours dans la corbeille avec tout son contenu : vous pourrez le restaurer d’un bloc.');
    const ask = tr('Supprimer le dossier « {name} » et tout son contenu ?', { name: d.name }) + ' ' + what;
    if (!(await B.confirm(ask, n ? tr('Supprimer le dossier et son contenu') : tr('Supprimer le dossier')))) return;
    const del = await B.sb.rpc('delete_folder', { p_folder: d.id });
    if (del.error) throw del.error;
    if (cur && chain(cur).some((x) => x.id === d.id)) { cur = d.parent_id || null; store.set('docs-folder:' + p.id, cur); }
    await load();
    B.toast(n ? tr(n > 1 ? 'Dossier « {name} » mis à la corbeille avec ses {n} documents.' : 'Dossier « {name} » mis à la corbeille avec son document.', { name: esc(d.name), n })
      : tr('Dossier « {name} » mis à la corbeille.', { name: esc(d.name) }), { type: 'success', timeout: 8000,
      actions: [[tr('Ouvrir la corbeille'), '', () => B.openTrash(p, load).catch(B.error)]] });
  }

  /** Renommer un document (v0.9.28, rename_file) : l'extension est gardée si on l'oublie */
  async function renameFile(f) {
    const ext = (String(f.name).match(/\.[a-z0-9]{1,8}$/i) || [''])[0];
    let name = await askName(tr('Renommer le document'), f.name, { max: 200, placeholder: '', selectBase: ext.length });
    if (!name || name === f.name) return;
    if (ext && !/\.[a-z0-9]{1,8}$/i.test(name)) name += ext;
    const { error } = await B.sb.rpc('rename_file', { p_file: f.id, p_name: name });
    if (error) throw error;
    f.name = name;
    paint();
  }
  /** Les documents d'un dossier et de ses sous-dossiers : [{ f, dir: 'préfixe/sous-dossier/' }] */
  function treeFiles(id, prefix) {
    const out = [];
    const walk = (fid, pre) => {
      files.filter((f) => f.folder_id === fid).forEach((f) => out.push({ f, dir: pre }));
      kids(fid).forEach((k) => walk(k.id, pre + k.name + '/'));
    };
    walk(id, prefix);
    return out;
  }
  const downloadFolder = (d) => zipList(d.name, treeFiles(d.id, ''));
  /** Télécharge une liste de documents [{ f, dir }] dans un seul « <name>.zip » */
  async function zipList(zipName, list) {
    if (zipping) return B.toast(tr('Un dossier est déjà en cours de préparation.'), { timeout: 3000 });
    if (!list.length) return B.toast(tr('Ce dossier est vide : rien à télécharger.'), { timeout: 3500 });
    const total = list.reduce((n, x) => n + (x.f.size || 0), 0);
    if (total > ZIP_MAX_MB * 1024 * 1024) {
      return B.error(new Error(tr('Ce dossier pèse plus de {max} Mo : téléchargez plutôt ses sous-dossiers ou ses documents un par un.', { max: ZIP_MAX_MB })));
    }
    zipping = true;
    const note = B.toast(tr('Préparation de « {name}.zip » ({n} documents)…', { name: esc(zipName), n: list.length }), { timeout: 0 });
    try {
      const { data, error } = await B.sb.storage.from('project-files').createSignedUrls(list.map((x) => x.f.path), 300);
      if (error) throw error;
      const entries = [];
      for (let i = 0; i < list.length; i++) {
        const url = data?.[i]?.signedUrl;
        if (!url) throw new Error(tr('Téléchargement impossible.'));
        const res = await fetch(url);
        if (!res.ok) throw new Error(tr('Téléchargement impossible.'));
        entries.push({ name: list[i].dir + list[i].f.name, data: new Uint8Array(await res.arrayBuffer()),
          date: new Date(list[i].f.updated_at || list[i].f.created_at) });
      }
      const blob = B.makeZip(entries);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = zipName + '.zip';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      if (window.BIVOUAC_WEB) B.toast(tr('Téléchargement de « {name} »…', { name: esc(zipName + '.zip') }), { timeout: 2500 });
    } finally {
      zipping = false;
      note?.remove?.();
    }
  }

  /** Fenêtre « Versions » : ouvrir une ancienne version (lecture seule) ou la restaurer */
  async function showVersions(f) {
    const list = await B.fileVersions(f);
    const m = B.modal(`
      <h2>${tr('Versions de « {name} »', { name: esc(f.name) })}</h2>
      <p class="muted small">${tr('Une ancienne version s\'ouvre en lecture : ses modifications ne sont pas envoyées. « Restaurer » la remet en version actuelle, sans rien effacer.')}</p>
      <div class="version-list">
        ${list.map((v) => {
          const who = B.person(v.author_id);
          return `<div class="version-row" data-v="${v.version}">
            <strong>${tr('Version {v}', { v: v.version })}</strong>${v.current ? ` <span class="tag">${tr('actuelle')}</span>` : ''}
            <span class="muted small">${avatar(who, 18)} ${esc(who.display_name)} · ${timeAgo(v.created_at)} · ${fmtSize(v.size)}</span>
            <span class="version-actions">
              ${v.current ? '' : `<button class="link small" data-open>${tr('Ouvrir')}</button>
              <button class="btn small" data-restore>${tr('Restaurer')}</button>`}</span>
          </div>`;
        }).join('')}
      </div>
      <div class="actions"><button class="btn" data-close>${tr('Fermer')}</button></div>`);
    $('[data-close]', m).onclick = B.closeModal;
    m.onclick = async (e) => {
      const row = e.target.closest('[data-v]');
      const v = row && list.find((x) => String(x.version) === row.dataset.v);
      if (!v) return;
      if (e.target.closest('[data-open]')) return B.openFile(f, v).catch(B.error);
      if (e.target.closest('[data-restore]')) {
        e.target.disabled = true;
        try {
          const n = await B.restoreFileVersion(f, v);
          B.closeModal();
          B.toast(tr('Version {old} restaurée : elle devient la version {v}.', { old: v.version, v: n }), { type: 'success' });
          load();
        } catch (err) { e.target.disabled = false; B.error(err); }
      }
    };
  }

  await load();
  B.live(inChan ? 'chan-files' : 'docs', 'files', `project_id=eq.${p.id}`, debounce(() => { if (el.isConnected) load(); }, 300));
  if (!inChan) B.live('docs-folders', 'folders', `project_id=eq.${p.id}`, debounce(load, 300));
  B.onLeave(B.on('files', load));
};

// ---------------------------------------------------------------------
// Journal des Documents (migration 047). La base l'écrit seule (déclencheurs sur files et folders, connecteur compris) ;
// personne ne peut le modifier. Lisible par le Créateur et les Administrateurs du projet (règle doc_journal_select).
// ---------------------------------------------------------------------
/** [action, libellé, icône, groupe du filtre] */
const JOURNAL_ACTIONS = {
  ajout: ['a ajouté', 'plus', 'add'],
  nouvelle_version: ['a enregistré une nouvelle version de', 'edit', 'edit'],
  renommage: ['a renommé', 'edit', 'move'],
  deplacement: ['a déplacé', 'arrow', 'move'],
  suppression: ['a supprimé', 'trash', 'delete'],
  masquage: ['a masqué', 'eyeoff', 'delete'],
  reaffichage: ['a réaffiché', 'eye', 'add'],
  dossier_creation: ['a créé le dossier', 'folder', 'folder'],
  dossier_renommage: ['a renommé le dossier', 'folder', 'folder'],
  dossier_deplacement: ['a déplacé le dossier', 'folder', 'folder'],
  dossier_suppression: ['a supprimé le dossier', 'trash', 'folder']
};
const JOURNAL_GROUPS = [['all', 'Toutes les actions'], ['add', 'Ajouts'], ['edit', 'Nouvelles versions'],
  ['move', 'Déplacements et renommages'], ['delete', 'Suppressions'], ['folder', 'Dossiers']];
const JOURNAL_PAGE = 200;

/** Une ligne du journal en texte simple (fenêtre et fichier CSV) */
const journalWhere = (path) => path ? path.split('/').join(' / ') : tr('Racine');
/** La cause est écrite par la base en français (« dossier « X » supprimé ») : traduite à l'affichage */
const journalCause = (c) => { const x = /^dossier « (.*) » supprimé$/.exec(c || ''); return x ? tr('dossier « {name} » supprimé', { name: x[1] }) : c; };
function journalSentence(r) {
  const [label] = JOURNAL_ACTIONS[r.action] || [r.action];
  const d = r.details || {};
  let extra = '';
  if (d.ancien_nom) extra = ' ' + tr('(avant : « {name} »)', { name: d.ancien_nom });
  if (r.action === 'deplacement' || r.action === 'dossier_deplacement') extra = ' ' + tr('de {from} vers {to}', { from: journalWhere(d.depuis || ''), to: journalWhere(r.folder_path) });
  if (r.action === 'nouvelle_version' && d.version) extra = ' ' + tr('(version {v})', { v: d.version });
  return { label: tr(label), extra };
}

B.openDocJournal = async (p) => {
  let rows = [], done = false, group = 'all', who = '', q = '';
  const m = B.modal(`
    <h2>${icon('clock', 20)} ${tr('Journal des documents')}</h2>
    <p class="muted small">${tr('Tout ce qui a été ajouté, modifié, renommé, déplacé ou supprimé, par qui et quand (y compris par les IA). Écrit automatiquement, impossible à modifier ou à effacer. Visible seulement par le Créateur et les Administrateurs.')}</p>
    <div class="journal-tools">
      <label class="sr-only" for="jr-group">${tr('Action')}</label>
      <select id="jr-group" class="pill-select">${JOURNAL_GROUPS.map(([k, l]) => `<option value="${k}">${tr(l)}</option>`).join('')}</select>
      <label class="sr-only" for="jr-who">${tr('Personne')}</label>
      <select id="jr-who" class="pill-select"><option value="">${tr('Tout le monde')}</option></select>
      <label class="docs-search">${icon('search', 16)}<span class="sr-only">${tr('Rechercher un document ou un dossier')}</span>
        <input type="search" id="jr-q" placeholder="${tr('Document ou dossier…')}" autocomplete="off" /></label>
    </div>
    <div class="journal-list" aria-live="polite"></div>
    <div class="actions">
      <button class="btn" id="jr-csv">${icon('download', 16)} ${tr('Exporter (CSV)')}</button>
      <button class="btn primary" data-close>${tr('Fermer')}</button>
    </div>`, { wide: true });
  $('[data-close]', m).onclick = B.closeModal;
  const list = $('.journal-list', m);

  const fetchPage = async () => {
    let req = B.sb.from('doc_journal').select('*').eq('project_id', p.id)
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(JOURNAL_PAGE);
    const last = rows[rows.length - 1];
    if (last) req = req.lt('id', last.id);
    const { data, error } = await req;
    if (error) throw error;
    rows = rows.concat(data);
    done = data.length < JOURNAL_PAGE;
  };
  const shown = () => rows.filter((r) => (group === 'all' || (JOURNAL_ACTIONS[r.action] || [])[2] === group)
    && (!who || (r.actor_id || r.actor_name) === who)
    && (!q || fold(r.target_name + ' ' + r.folder_path + ' ' + (r.details?.ancien_nom || '')).includes(q)));
  const paintWho = () => {
    const sel = $('#jr-who', m), seen = new Map();
    for (const r of rows) seen.set(r.actor_id || r.actor_name, r.actor_name);
    sel.innerHTML = `<option value="">${tr('Tout le monde')}</option>` + [...seen].sort((a, b) => a[1].localeCompare(b[1], B.locale()))
      .map(([k, n]) => `<option value="${esc(k)}" ${k === who ? 'selected' : ''} translate="no">${esc(n)}</option>`).join('');
  };
  const paint = () => {
    const list2 = shown();
    let day = '';
    list.innerHTML = list2.length ? list2.map((r) => {
      const d = new Date(r.created_at);
      const dayText = d.toLocaleDateString(B.locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      const head = dayText !== day ? `<h3 class="journal-day">${esc(dayText)}</h3>` : '';
      day = dayText;
      const [, ic] = JOURNAL_ACTIONS[r.action] || ['', 'file'];
      const { label, extra } = journalSentence(r);
      const where = r.action.endsWith('deplacement') ? '' : ` <span class="muted">· ${icon('folder', 13)} <span translate="no">${esc(journalWhere(r.folder_path))}</span></span>`;
      const tags = [r.via_ia ? `<span class="tag ai">${tr('via son IA')}</span>` : '',
        r.details?.reprise ? `<span class="tag human" title="${tr('Repris de l’historique existant à l’ouverture du journal')}">${tr('repris')}</span>` : '',
        r.details?.cause ? `<span class="muted">· ${esc(journalCause(r.details.cause))}</span>` : ''].join(' ');
      return `${head}<div class="journal-row ${r.action === 'suppression' || r.action === 'dossier_suppression' ? 'is-del' : ''}">
        <span class="journal-ic">${icon(ic, 15)}</span>
        <span class="journal-text"><strong translate="no">${esc(r.actor_name)}</strong> ${esc(label)}
          « <span translate="no">${esc(r.target_name)}</span> »${esc(extra)}${where} ${tags}</span>
        <time class="muted small" datetime="${esc(r.created_at)}" title="${esc(d.toLocaleString(B.locale()))}">${d.toLocaleTimeString(B.locale(), { hour: '2-digit', minute: '2-digit' })}</time>
      </div>`;
    }).join('') : `<p class="muted">${rows.length ? tr('Aucune ligne ne correspond à ces filtres.') : tr('Rien pour l’instant : le journal se remplit à chaque action sur les documents.')}</p>`;
    if (!done) list.insertAdjacentHTML('beforeend', `<button class="btn small journal-more" id="jr-more">${tr('Afficher les plus anciennes')}</button>`);
    paintIcons(list);
  };
  list.innerHTML = `<p class="muted">${tr('Chargement…')}</p>`;
  await fetchPage();
  paintWho(); paint();

  $('#jr-group', m).onchange = (e) => { group = e.target.value; paint(); };
  $('#jr-who', m).onchange = (e) => { who = e.target.value; paint(); };
  $('#jr-q', m).oninput = debounce((e) => { q = fold(e.target.value.trim()); paint(); }, 150);
  list.onclick = async (e) => {
    if (!e.target.closest('#jr-more')) return;
    e.target.disabled = true;
    try { await fetchPage(); paintWho(); paint(); } catch (err) { e.target.disabled = false; B.error(err); }
  };
  // CSV : tout le journal (pas seulement ce qui est chargé), pour le garder ou le joindre en cas de litige
  $('#jr-csv', m).onclick = async (e) => {
    e.target.disabled = true;
    try {
      while (!done) await fetchPage();
      paintWho(); paint();
      const cell = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`;
      const lines = [[tr('Date'), tr('Heure'), tr('Qui'), tr('Via son IA'), tr('Action'), tr('Élément'), tr('Dossier'), tr('Détails')].map(cell).join(';')];
      for (const r of rows) {
        const d = new Date(r.created_at), { label, extra } = journalSentence(r);
        lines.push([d.toLocaleDateString(B.locale()), d.toLocaleTimeString(B.locale()), r.actor_name, r.via_ia ? tr('oui') : '',
          label, r.target_name, journalWhere(r.folder_path), (extra.trim() + (r.details?.cause ? ' ' + journalCause(r.details.cause) : '')).trim()].map(cell).join(';'));
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
      // nom de fichier sans accents ni espaces (certains navigateurs remplacent sinon le nom par « download »)
      const safe = (x) => String(x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
      a.download = `${safe(tr('journal-documents'))}-${safe(p.name) || 'projet'}-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    } catch (err) { B.error(err); } finally { e.target.disabled = false; }
  };
};

// ---------------------------------------------------------------------
// Corbeille (v0.8.82, migration 049) : documents supprimés depuis moins de 30 jours. Tout membre la voit ;
// restaurer = la personne qui l'a envoyé ou supprimé, ou un responsable ; supprimer définitivement = la personne qui
// l'a envoyé ou un responsable. Au-delà de 30 jours, ce qu'on a le droit d'effacer l'est à l'ouverture de la corbeille.
// v0.9.28 (Apo, migration 064) : les dossiers supprimés y sont EN DOSSIERS (list_trash_folders), avec leur contenu
// dépliable ; « Restaurer » recrée toute l'arborescence (restore_folder) ; « Vider la corbeille » (empty_trash) efface
// tout ce que j'ai le droit d'effacer (les documents des autres restent, sauf pour le Créateur et les Administrateurs).
// ---------------------------------------------------------------------
/** Efface du stockage les fichiers renvoyés par purge_folder / empty_trash (100 par appel ; une erreur ne bloque rien) */
const removeStored = async (paths) => {
  const list = (paths || []).filter(Boolean);
  for (let i = 0; i < list.length; i += 100) await B.sb.storage.from('project-files').remove(list.slice(i, i + 100)).catch(() => {});
};
B.openTrash = async (p, after = () => {}) => {
  const m = B.modal(`<h2>${icon('trash', 20)} ${tr('Corbeille')}</h2>
    <p class="muted small">${tr('Les documents et dossiers supprimés restent ici 30 jours, puis disparaissent pour de bon.')}</p>
    <div class="trash-list"><div class="loading">${tr('Chargement…')}</div></div>
    <div class="actions trash-actions"><button class="btn danger-ghost" data-empty hidden>${icon('trash', 15)} ${tr('Vider la corbeille')}</button>
      <button class="btn primary" data-close>${tr('Fermer')}</button></div>`, { wide: true });
  $('[data-close]', m).onclick = B.closeModal;
  const box = $('.trash-list', m), emptyBtn = $('[data-empty]', m);
  const mgr = B.isManager(p.id);
  const canPurge = (r) => r.uploader_id === B.me.id || mgr;
  const canRestore = (r) => canPurge(r) || r.deleted_by === B.me.id;
  const canPurgeDir = (t) => mgr || (!t.n_others && (t.n_files > 0 || t.deleted_by === B.me.id));
  const canRestoreDir = (t) => mgr || t.deleted_by === B.me.id || !t.n_others;
  let rows = [], dirs = [];
  const daysLeft = (at) => Math.max(0, 30 - Math.floor((Date.now() - new Date(at)) / 864e5));
  const byLine = (r) => `${tr('Supprimé par {who}, {when}', { who: esc(r.deleted_by_name || ''), when: esc(new Date(r.deleted_at).toLocaleDateString(B.locale(), { day: 'numeric', month: 'long' })) })} · ${tr(daysLeft(r.deleted_at) > 1 ? 'encore {n} jours' : 'encore {n} jour', { n: daysLeft(r.deleted_at) })}`;
  /** Contenu d'un dossier de la corbeille, en arbre (sous-dossiers d'abord, puis documents) */
  const treeHtml = (t) => {
    const paths = (t.folders || []).map(String), fl = t.files || [];
    const level = (dir) => {
      const subs = paths.filter((x) => (x.includes('/') ? x.slice(0, x.lastIndexOf('/')) : '') === dir).sort((a, b) => a.localeCompare(b, B.locale()));
      const here = fl.filter((f) => (f.dir || '') === dir);
      if (!subs.length && !here.length) return '';
      return `<ul>${subs.map((x) => `<li class="tt-dir">${icon('folder', 14)} <span translate="no">${esc(x.slice(x.lastIndexOf('/') + 1))}</span>${level(x)}</li>`).join('')}
        ${here.map((f) => `<li class="tt-file">${icon(String(f.mime || '').startsWith('image/') ? 'image' : 'file', 14)} <span translate="no">${esc(f.name)}</span> <small>${fmtSize(f.size)}</small></li>`).join('')}</ul>`;
    };
    return level('') || `<p class="muted small">${tr('Ce dossier était vide.')}</p>`;
  };
  const paint = async () => {
    const [a, b] = await Promise.all([B.sb.rpc('list_trash', { p_project: p.id }), B.sb.rpc('list_trash_folders', { p_project: p.id })]);
    if (a.error) { box.innerHTML = `<p class="muted">${esc(errText(a.error))}</p>`; return; }
    // Plus de 30 jours : effacés pour de bon par la première personne qui en a le droit
    const old = (a.data || []).filter((r) => r.expired && canPurge(r));
    for (const r of old) await B.purgeFile(r.id).catch(() => {});
    const oldDirs = (b.error ? [] : b.data || []).filter((t) => t.expired && canPurgeDir(t));
    for (const t of oldDirs) { const r = await B.sb.rpc('purge_folder', { p_trash: t.id }); if (!r.error) await removeStored(r.data); }
    rows = (a.data || []).filter((r) => !old.includes(r));
    dirs = (b.error ? [] : b.data || []).filter((t) => !oldDirs.includes(t)); // migration 064 pas encore passée : pas de dossiers
    const items = [...dirs.map((t) => ({ t, at: t.deleted_at })), ...rows.map((r) => ({ r, at: r.deleted_at }))]
      .sort((x, y) => String(y.at).localeCompare(String(x.at)));
    box.innerHTML = items.length ? items.map(({ t, r }) => t ? `<div class="trash-row trash-folder" data-tf="${t.id}">${icon('folder', 18)}
        <span class="trash-name"><strong translate="no">${esc(t.name)}</strong>
          <small>${tr(t.n_files > 1 ? 'Dossier · {n} documents' : t.n_files ? 'Dossier · 1 document' : 'Dossier vide', { n: t.n_files })}${t.n_files ? ' · ' + fmtSize(t.total_size) : ''}
            ${t.parent_path ? ` · ${tr('était dans {where}', { where: `<span translate="no">${esc(t.parent_path)}</span>` })}` : ''}</small>
          <small>${byLine(t)}</small></span>
        ${canRestoreDir(t) ? `<button class="btn small" data-restore-dir>${icon('restore', 14)} ${tr('Restaurer')}</button>` : ''}
        ${canPurgeDir(t) ? `<button class="icon-btn" data-purge-dir title="${tr('Supprimer définitivement')}" aria-label="${tr('Supprimer définitivement')}">${icon('x', 15)}</button>` : ''}
        <details class="trash-content"><summary>${tr('Voir le contenu')}</summary>${treeHtml(t)}</details></div>`
      : `<div class="trash-row" data-id="${r.id}">${icon('file', 18)}
        <span class="trash-name"><strong translate="no">${esc(r.name)}</strong><small>${byLine(r)}</small></span>
        ${canRestore(r) ? `<button class="btn small" data-restore>${icon('restore', 14)} ${tr('Restaurer')}</button>` : ''}
        ${canPurge(r) ? `<button class="icon-btn" data-purge title="${tr('Supprimer définitivement')}" aria-label="${tr('Supprimer définitivement')}">${icon('x', 15)}</button>` : ''}</div>`).join('')
      : `<p class="muted">${tr('La corbeille est vide.')}</p>`;
    emptyBtn.hidden = !(rows.some(canPurge) || dirs.some(canPurgeDir));
  };
  const busy = (on) => { m.classList.toggle('is-busy', on); $$('button', m).forEach((b) => { if (!b.matches('[data-close]')) b.disabled = on; }); };
  emptyBtn.onclick = async () => {
    const mine = rows.filter(canPurge).length + dirs.filter(canPurgeDir).length;
    const others = rows.length - rows.filter(canPurge).length + dirs.length - dirs.filter(canPurgeDir).length;
    const q = tr(mine > 1 ? 'Vider la corbeille ? {n} éléments seront supprimés définitivement : ils ne pourront plus être récupérés.' : 'Vider la corbeille ? 1 élément sera supprimé définitivement : il ne pourra plus être récupéré.', { n: mine })
      + (others ? ' ' + tr(others > 1 ? '{n} éléments envoyés par d’autres personnes restent : seuls le Créateur et les Administrateurs peuvent les supprimer définitivement.' : '1 élément envoyé par une autre personne reste : seuls le Créateur et les Administrateurs peuvent le supprimer définitivement.', { n: others }) : '');
    if (!(await B.confirm(q, tr('Vider la corbeille')))) return B.openTrash(p, after);
    const { data, error } = await B.sb.rpc('empty_trash', { p_project: p.id });
    if (error) { B.error(error); return B.openTrash(p, after); }
    await removeStored(data?.paths);
    B.toast(tr('La corbeille est vidée.'), { type: 'success', timeout: 3000 });
    B.openTrash(p, after);
  };
  box.addEventListener('click', async (e) => {
    const drow = e.target.closest('.trash-folder');
    if (drow) {
      const t = dirs.find((x) => x.id === drow.dataset.tf);
      if (!t) return;
      if (e.target.closest('[data-restore-dir]')) {
        busy(true);
        const { data, error } = await B.sb.rpc('restore_folder', { p_trash: t.id });
        busy(false);
        if (error) return B.error(error);
        after();
        paint();
        B.toast(tr('Dossier « {name} » restauré avec tout son contenu.', { name: esc(data?.name || t.name) }), { type: 'success', timeout: 6000,
          actions: data?.folder ? [[tr('Ouvrir'), '', () => { B.closeModal(); store.set('docs-folder:' + p.id, data.folder); B.route(); }]] : null });
      }
      if (e.target.closest('[data-purge-dir]')) {
        const q = t.n_files ? tr(t.n_files > 1 ? 'Supprimer définitivement le dossier « {name} » et ses {n} documents ? Ils ne pourront plus être récupérés.' : 'Supprimer définitivement le dossier « {name} » et son document ? Il ne pourra plus être récupéré.', { name: t.name, n: t.n_files })
          : tr('Supprimer définitivement le dossier « {name} » ?', { name: t.name });
        if (!(await B.confirm(q, tr('Supprimer définitivement')))) return B.openTrash(p, after);
        const { data, error } = await B.sb.rpc('purge_folder', { p_trash: t.id });
        if (error) B.error(error); else await removeStored(data);
        B.openTrash(p, after);
      }
      return;
    }
    const row = e.target.closest('.trash-row');
    if (!row) return;
    if (e.target.closest('[data-restore]')) {
      try { await B.restoreFile(row.dataset.id); } catch (err) { return B.error(err); }
      B.toast(tr('Document restauré.'), { type: 'success', timeout: 2500 });
      after(); paint();
    }
    if (e.target.closest('[data-purge]')) {
      if (!(await B.confirm(tr('Supprimer définitivement ce document ? Il ne pourra plus être récupéré.'), tr('Supprimer définitivement')))) return B.openTrash(p, after);
      try { await B.purgeFile(row.dataset.id); } catch (err) { B.error(err); }
      B.openTrash(p, after);
    }
  });
  await paint();
};

// ---------------------------------------------------------------------
// Partager un document par un lien (v0.8.82, migration 049) : quelqu'un qui n'a pas de compte télécharge le document
// depuis la page publique « Partage » pendant 1, 7 ou 30 jours. Le lien se coupe à tout moment. Tout est noté
// dans le journal des Documents. Le jeton n'est lisible que par la personne qui a créé le lien.
// ---------------------------------------------------------------------
B.openShareFile = async (f) => {
  const m = B.modal(`<h2>${icon('link', 20)} ${tr('Partager « {name} »', { name: esc(f.name) })}</h2>
    <p class="muted small">${tr('Toute personne qui a le lien peut télécharger ce document, sans compte, jusqu’à la date choisie. Vous pouvez couper le lien à tout moment.')}</p>
    <div class="share-list"></div>
    <form class="share-new"><label for="share-days">${tr('Nouveau lien valable')}</label>
      <div class="when-row"><select id="share-days"><option value="1">${tr('1 jour')}</option><option value="7" selected>${tr('7 jours')}</option><option value="30">${tr('30 jours')}</option></select>
      <button class="btn primary" type="submit">${icon('link', 15)} ${tr('Créer le lien')}</button></div></form>
    <div class="actions"><button class="btn" data-close>${tr('Fermer')}</button></div>`);
  $('[data-close]', m).onclick = B.closeModal;
  const box = $('.share-list', m);
  const copy = async (tok) => {
    const url = SHARE_PAGE + '#' + tok;
    try { await navigator.clipboard.writeText(url); B.toast(tr('Lien copié : collez-le dans un e-mail ou un message.'), { type: 'success' }); }
    catch { window.prompt(tr('Copiez ce lien'), url); }
  };
  const paint = async () => {
    const { data, error } = await B.sb.from('file_shares').select('id, created_by, expires_at, revoked_at, downloads, created_at')
      .eq('file_id', f.id).is('revoked_at', null).gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false });
    if (error) { box.innerHTML = `<p class="muted">${esc(errText(error))}</p>`; $('.share-new', m).hidden = true; return; }
    box.innerHTML = (data || []).map((s) => `<div class="share-row" data-id="${s.id}">
      <span><strong>${tr('Lien de {who}', { who: esc(B.person(s.created_by).display_name) })}</strong>
        <small>${tr('jusqu’au {date}', { date: esc(B.whenText(s.expires_at)) })} · ${tr(s.downloads > 1 ? '{n} téléchargements' : '{n} téléchargement', { n: s.downloads })}</small></span>
      ${s.created_by === B.me.id ? `<button class="btn small" data-copy>${icon('copy', 14)} ${tr('Copier')}</button>` : ''}
      ${s.created_by === B.me.id || B.isManager(f.project_id) ? `<button class="link small" data-revoke>${tr('Couper le lien')}</button>` : ''}</div>`).join('');
    paintIcons(box);
  };
  box.addEventListener('click', async (e) => {
    const row = e.target.closest('.share-row');
    if (!row) return;
    if (e.target.closest('[data-copy]')) {
      const { data: tok, error } = await B.sb.rpc('share_token', { p_share: row.dataset.id });
      if (error || !tok) return B.error(error || new Error(tr('Ce lien n’est plus valable.')));
      return copy(tok);
    }
    if (e.target.closest('[data-revoke]')) {
      const { error } = await B.sb.rpc('revoke_file_share', { p_share: row.dataset.id });
      if (error) return B.error(error);
      B.toast(tr('Lien coupé : il ne fonctionne plus.'), { type: 'success', timeout: 3000 });
      paint();
    }
  });
  $('.share-new', m).onsubmit = async (e) => {
    e.preventDefault();
    const { data: tok, error } = await B.sb.rpc('create_file_share', { p_file: f.id, p_days: Number($('#share-days', m).value) });
    if (error) return B.error(error);
    await copy(tok);
    paint();
  };
  await paint();
};

// ---------------------------------------------------------------------
// Notes du projet (v0.8.82, migration 049) : un petit wiki (compte rendu, mode d'emploi, liste…) écrit en Markdown,
// modifiable par tout membre. Chaque enregistrement fait avancer la version : si quelqu'un a enregistré entre-temps,
// on le dit au lieu d'écraser son travail. Lues (et écrites, à la demande) par les IA via le connecteur.
// ---------------------------------------------------------------------
B.renderNotesStrip = async (box, p) => {
  if (!box) return;
  const paint = async () => {
    const { data, error } = await B.sb.from('project_notes').select('id, title, updated_at, updated_by, created_by')
      .eq('project_id', p.id).order('updated_at', { ascending: false });
    if (!box.isConnected) return;
    if (error) { box.hidden = true; return; } // migration 049 pas encore passée
    box.innerHTML = `<div class="notes-head"><h2>${icon('edit', 16)} ${tr('Notes du projet')}</h2>
        <button class="btn small" data-note-new>${icon('plus', 14)} ${tr('Nouvelle note')}</button></div>
      ${data.length ? `<div class="notes-list">${data.map((n) => `<button class="note-card" data-note="${n.id}">
        <strong translate="no">${esc(n.title)}</strong>
        <small>${tr('Modifiée par {who}, {when}', { who: esc(B.person(n.updated_by || n.created_by).display_name), when: esc(new Date(n.updated_at || Date.now()).toLocaleDateString(B.locale(), { day: 'numeric', month: 'short' })) })}</small></button>`).join('')}</div>`
        : `<p class="muted small">${tr('Un compte rendu, un mode d’emploi, une liste à garder : écrivez-le ici, toute l’équipe (et ses IA) pourra le lire et le compléter.')}</p>`}`;
    paintIcons(box);
  };
  box.onclick = (e) => {
    if (e.target.closest('[data-note-new]')) return B.openNote(p, null, paint);
    const c = e.target.closest('[data-note]');
    if (c) B.openNote(p, c.dataset.note, paint);
  };
  B.live('notes', 'project_notes', `project_id=eq.${p.id}`, paint);
  await paint();
};

B.openNote = async (p, id, after = () => {}) => {
  let note = null;
  if (id) {
    const { data, error } = await B.sb.from('project_notes').select('*').eq('id', id).maybeSingle();
    if (error) return B.error(error);
    if (!data) return B.toast(tr('Cette note a été supprimée.'), { type: 'error' });
    note = data;
  }
  let editing = !note;
  const canDel = note && (note.created_by === B.me.id || B.isManager(p.id));
  const m = B.modal(`<div class="note-panel">
    <div class="media-head"><h2>${icon('edit', 18)} <span class="note-title-view" translate="no"></span></h2>
      <button type="button" class="icon-btn" data-close aria-label="${tr('Fermer')}">×</button></div>
    <div class="note-alert hidden" role="status"></div>
    <div class="note-read"><div class="note-meta muted small"></div><div class="note-body msg-text" translate="no"></div></div>
    <form class="note-edit hidden">
      <label for="note-title">${tr('Titre')}</label><input id="note-title" maxlength="200" required />
      <label for="note-text">${tr('Texte')} <small class="muted">${tr('(Markdown : **gras**, - liste, # titre)')}</small></label>
      <textarea id="note-text" rows="16" maxlength="100000"></textarea>
    </form>
    <div class="actions">
      ${canDel ? `<button class="btn danger-ghost" data-note-del>${icon('trash', 15)} ${tr('Supprimer')}</button>` : ''}
      <span class="spacer"></span>
      <button class="btn" data-note-edit>${icon('edit', 15)} ${tr('Modifier')}</button>
      <button class="btn primary hidden" data-note-save>${tr('Enregistrer')}</button>
    </div></div>`, { wide: true });
  const paint = () => {
    $('.note-title-view', m).textContent = note ? note.title : tr('Nouvelle note');
    if (note) {
      $('.note-meta', m).textContent = tr('Version {v} · modifiée par {who}, le {when}', { v: note.version,
        who: B.person(note.updated_by || note.created_by).display_name, when: B.whenText(note.updated_at || note.created_at || Date.now()) });
      $('.note-body', m).innerHTML = note.content ? md(note.content) : `<p class="muted">${tr('Note vide.')}</p>`;
    }
    $('.note-read', m).classList.toggle('hidden', editing);
    $('.note-edit', m).classList.toggle('hidden', !editing);
    $('[data-note-edit]', m).classList.toggle('hidden', editing);
    $('[data-note-save]', m).classList.toggle('hidden', !editing);
  };
  const startEdit = () => {
    editing = true;
    $('#note-title', m).value = note?.title || '';
    $('#note-text', m).value = note?.content || '';
    paint();
    $(note ? '#note-text' : '#note-title', m).focus();
  };
  $('[data-close]', m).onclick = () => {
    if (editing && note && $('#note-text', m).value !== note.content && !confirm(tr('Fermer sans enregistrer vos changements ?'))) return;
    B.closeModal();
  };
  $('[data-note-edit]', m).onclick = startEdit;
  $('[data-note-save]', m).onclick = async () => {
    const title = $('#note-title', m).value.trim(), content = $('#note-text', m).value;
    if (!title) return B.toast(tr('Donnez un titre à la note.'), { type: 'error' });
    if (!note) {
      const { data, error } = await B.sb.from('project_notes').insert({ project_id: p.id, title, content, created_by: B.me.id }).select().single();
      if (error) return B.error(error);
      note = data;
    } else {
      // Seulement si personne n'a enregistré depuis que j'ai ouvert la note (même version)
      const { data, error } = await B.sb.from('project_notes').update({ title, content }).eq('id', note.id).eq('version', note.version).select();
      if (error) return B.error(error);
      if (!data?.length) {
        const { data: fresh } = await B.sb.from('project_notes').select('*').eq('id', note.id).maybeSingle();
        const a = $('.note-alert', m);
        a.classList.remove('hidden');
        a.innerHTML = fresh ? tr('{who} a enregistré cette note pendant que vous écriviez. Copiez vos changements, puis rechargez la note pour repartir de sa version.', { who: esc(B.person(fresh.updated_by).display_name) })
          + ` <button class="link small" data-note-reload>${tr('Recharger la note')}</button>` : tr('Cette note a été supprimée.');
        $('[data-note-reload]', a)?.addEventListener('click', () => { note = fresh; a.classList.add('hidden'); startEdit(); });
        return;
      }
      note = data[0];
    }
    editing = false;
    paint(); after();
    B.toast(tr('Note enregistrée.'), { type: 'success', timeout: 2000 });
  };
  $('[data-note-del]', m)?.addEventListener('click', async () => {
    if (!(await B.confirm(tr('Supprimer la note « {title} » ?', { title: note.title }), tr('Supprimer')))) return B.openNote(p, note.id, after);
    try { await B.deleteRow('project_notes', note.id); } catch (err) { return B.error(err); }
    after();
  });
  if (editing) startEdit(); else paint();
};

/**
 * « Fichiers du salon » (v0.8.87, Apo) : médias et documents partagés dans un salon (ou l'Atelier), ouverts par l'icône
 * de l'en-tête. Même vue que Documents (recherche, type, tri, liste / icônes, aperçu des images).
 */
B.openChannelFiles = (p, channel) => {
  const name = channel.kind === 'ai' ? tr('Atelier IA') : '#' + channel.name;
  const m = B.modal(`
    <div class="chan-files-head"><h2>${icon('clip', 18)} ${tr('Fichiers partagés')} <small translate="no">${esc(name)}</small></h2>
      <button class="icon-btn" data-close title="${tr('Fermer')}" aria-label="${tr('Fermer')}">${icon('x', 18)}</button></div>
    <div class="chan-files-body"></div>`, { wide: true });
  m.classList.add('chan-files-modal');
  $('[data-close]', m).onclick = B.closeModal;
  return B.pages.docs($('.chan-files-body', m), p, { channel });
};
