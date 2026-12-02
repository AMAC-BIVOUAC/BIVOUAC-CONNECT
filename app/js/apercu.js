// =====================================================================
// apercu.js — Aperçu des documents dans la VERSION WEB et au téléphone (30/11, Apo).
// Un clic sur un PDF, un tableur (Excel, LibreOffice, CSV), un Word (ou LibreOffice), une présentation (PowerPoint,
// LibreOffice) ou un texte l'affiche DANS l'app, en lecture seule. Rien n'est envoyé à un service extérieur : le fichier
// est lu dans l'appareil, depuis le stockage du projet (adresse signée 5 min).
// Dans l'app Windows, rien ne change : un clic ouvre le document dans le logiciel du PC (Word, Excel…) et chaque
// enregistrement part tout seul au projet (core.js, B.openFile). Modifier en direct dans le navigateur demanderait un
// serveur OnlyOffice / Collabora : écarté (coût), décision d'Apo du 30/11.
//
// Qui lit quoi :
//   - PDF : pdf.js (vendor/pdfjs/, copié depuis node_modules par scripts/build-web.mjs, chargé au premier PDF) ;
//   - Word .docx : mammoth (vendor/mammoth.browser.min.js, chargé au premier Word), HTML nettoyé ici (liste blanche) ;
//   - notes Evernote .enex (02/12, Apo) : lues ici (XML), une carte par note, images et pièces jointes comprises ;
//     aussi dans l'app Windows (aucun logiciel du PC ne lit un .enex, à part Evernote) ;
//   - tableurs .xlsx / .ods / .csv, présentations .pptx / .odp, textes LibreOffice .odt : lus ici, sans bibliothèque
//     (ces formats sont des .zip de XML : unzip() + DOMParser). Tout est construit en éléments DOM, jamais en HTML brut.
// Formats anciens (.doc, .xls, .ppt, .rtf…) : pas d'aperçu, le document se télécharge comme avant.
// Tout est dans une fonction : les scripts de l'app partagent l'espace global (util.js a déjà un h(), un $…).
// =====================================================================
(() => {

/** Taille maximale d'un document affiché en aperçu (il est lu entièrement dans l'appareil) */
const PREVIEW_MAX_MB = 30, PREVIEW_MAX_MB_PHONE = 15;
/** Garde-fou des .zip (xlsx, docx, pptx…) : contenu décompressé maximum, par fichier interne */
const UNZIP_MAX_MB = 120;
/** Tableurs : au-delà, on coupe (le reste se voit en téléchargeant) */
const SHEET_MAX_ROWS = 1000, SHEET_MAX_COLS = 60;
/** Textes : nombre de caractères affichés au plus */
const TEXT_MAX_CHARS = 1000000;

const extOf = (f) => (String(f.name || '').match(/\.([a-z0-9]{1,6})$/i) || [])[1]?.toLowerCase() || '';

/** Le genre d'aperçu possible pour un document : 'pdf' | 'sheet' | 'word' | 'slides' | 'notes' | 'text' | null */
B.previewKind = (f) => {
  if (!f) return null;
  const ext = extOf(f), mime = String(f.mime || '').toLowerCase();
  if (ext === 'enex') return 'notes'; // export Evernote (avant 'text' : c'est du XML)
  if (ext === 'pdf' || mime === 'application/pdf') return 'pdf';
  if (/^(xlsx|xlsm|ods|csv|tsv)$/.test(ext) || /spreadsheetml|opendocument\.spreadsheet|text\/csv|tab-separated/.test(mime)) return 'sheet';
  if (/^(docx|docm|odt)$/.test(ext) || /wordprocessingml|opendocument\.text/.test(mime)) return 'word';
  if (/^(pptx|pptm|ppsx|odp)$/.test(ext) || /presentationml|opendocument\.presentation/.test(mime)) return 'slides';
  if (/^(txt|md|markdown|json|log|xml|html?|ics|vcf|ya?ml|ini|srt)$/.test(ext) || (!ext && mime.startsWith('text/'))) return 'text';
  return null;
};

/** Adresse d'un fichier du dossier vendor/ de la version web */
const vendorUrl = (p) => new URL('vendor/' + p, document.baseURI).href;
const scriptLoads = new Map();
/** Charge un script classique une seule fois (même origine : la CSP l'autorise) */
function loadScript(src) {
  if (!scriptLoads.has(src)) {
    scriptLoads.set(src, new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.async = true;
      s.onload = resolve;
      s.onerror = () => { scriptLoads.delete(src); reject(new Error(tr('Le lecteur de ce type de document n\'a pas pu être chargé. Vérifiez la connexion.'))); };
      document.head.appendChild(s);
    }));
  }
  return scriptLoads.get(src);
}

// ---------------------------------------------------------------------
// Lire un .zip (xlsx, docx, pptx, ods, odt, odp) : répertoire central, puis chaque fichier à la demande,
// décompressé par le navigateur (DecompressionStream). Taille vérifiée pendant la décompression (pas de « bombe »).
// ---------------------------------------------------------------------
async function unzip(buf) {
  const u8 = new Uint8Array(buf), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let end = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error(tr('Ce document est abîmé ou n\'est pas dans le format annoncé.'));
  const count = dv.getUint16(end + 10, true), dec = new TextDecoder();
  let p = dv.getUint32(end + 16, true);
  const entries = new Map();
  for (let n = 0; n < count && p + 46 <= u8.length; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    entries.set(dec.decode(u8.subarray(p + 46, p + 46 + nlen)),
      { method: dv.getUint16(p + 10, true), csize: dv.getUint32(p + 20, true), off: dv.getUint32(p + 42, true) });
    p += 46 + nlen + elen + clen;
  }
  const read = async (name) => {
    const e = entries.get(name);
    if (!e || e.off + 30 > u8.length) return null;
    const start = e.off + 30 + dv.getUint16(e.off + 26, true) + dv.getUint16(e.off + 28, true);
    const data = u8.subarray(start, start + e.csize);
    if (e.method === 0) return data;
    if (e.method !== 8 || typeof DecompressionStream === 'undefined') throw new Error(tr('Ce navigateur ne sait pas lire ce document. Téléchargez-le.'));
    const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const parts = []; let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > UNZIP_MAX_MB * 1024 * 1024) { reader.cancel().catch(() => {}); throw new Error(tr('Ce document est trop gros pour l\'aperçu. Téléchargez-le.')); }
      parts.push(value);
    }
    const out = new Uint8Array(size); let o = 0;
    for (const x of parts) { out.set(x, o); o += x.length; }
    return out;
  };
  return {
    has: (n) => entries.has(n),
    read,
    text: async (n) => { const b = await read(n); return b ? dec.decode(b) : null; },
    xml: async (n) => { const t = await read(n).then((b) => (b ? dec.decode(b) : null)); return t ? parseXml(t) : null; }
  };
}

function parseXml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error(tr('Ce document est abîmé ou n\'est pas dans le format annoncé.'));
  return doc;
}
/** Éléments descendants par nom local, quel que soit l'espace de noms (w:, a:, text:…) */
const els = (node, name) => node ? [...node.getElementsByTagNameNS('*', name)] : [];
const el1 = (node, name) => (node ? node.getElementsByTagNameNS('*', name)[0] || null : null);
/** Enfants directs par nom local */
const kidsOf = (node, name) => node ? [...node.children].filter((c) => !name || c.localName === name) : [];
/** Attribut par nom local, quel que soit le préfixe (r:id, office:value…) */
const attr = (node, name) => {
  if (!node?.attributes) return null;
  for (const a of node.attributes) if (a.localName === name) return a.value;
  return null;
};
/** Identifiant de relation r:id (une diapositive a aussi un attribut id sans préfixe : ne pas les confondre) */
const rid = (node) => {
  if (!node?.attributes) return null;
  for (const a of node.attributes) if (a.localName === 'id' && /relationships/.test(a.namespaceURI || '')) return a.value;
  return null;
};
/** Chemin d'une cible de relation (« ../media/image1.png ») à partir du dossier de la partie */
function resolvePart(base, target) {
  if (!target) return '';
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop(); else if (seg && seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}
/** Relations d'une partie OOXML : { rId: chemin } */
async function relsOf(zip, part) {
  const dir = part.split('/').slice(0, -1).join('/');
  const doc = await zip.xml(`${dir ? dir + '/' : ''}_rels/${part.split('/').pop()}.rels`);
  const map = {};
  els(doc, 'Relationship').forEach((r) => { if (attr(r, 'TargetMode') !== 'External') map[attr(r, 'Id')] = resolvePart(part, attr(r, 'Target')); });
  return map;
}
const IMG_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml' };
/** Image interne d'un document → adresse blob: (null si le format ne s'affiche pas dans un navigateur, ex. EMF) */
async function zipImage(zip, path, urls) {
  const type = IMG_TYPES[(path.match(/\.([a-z]+)$/i) || [])[1]?.toLowerCase()];
  if (!type) return null;
  const data = await zip.read(path).catch(() => null);
  if (!data) return null;
  const url = URL.createObjectURL(new Blob([data], { type }));
  urls.push(url);
  return url;
}

/** Petit constructeur d'éléments : h('p', { class: 'x' }, 'texte', autreElement) */
function h(tag, props, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else e.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== '') e.append(c);
  return e;
}

// ---------------------------------------------------------------------
// Textes
// ---------------------------------------------------------------------
/** Décode un texte : UTF-8, sinon Windows-1252 (CSV enregistrés par Excel en français) */
function decodeText(u8) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(u8).replace(/^﻿/, ''); } catch { return new TextDecoder('windows-1252').decode(u8); }
}
function renderText(u8) {
  let t = decodeText(u8);
  const cut = t.length > TEXT_MAX_CHARS;
  if (cut) t = t.slice(0, TEXT_MAX_CHARS);
  return { body: h('div', { class: 'dv-paper dv-text' }, h('pre', { translate: 'no', text: t })), cut };
}

// ---------------------------------------------------------------------
// Tableurs : .xlsx (Office Open XML), .ods (LibreOffice), .csv / .tsv
// Une feuille = { name, rows: [[{ v, span? }]], merges } ; affichage en tableau avec lettres de colonnes et numéros de lignes.
// ---------------------------------------------------------------------
const colLetters = (i) => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
const colIndex = (ref) => { let n = 0; for (const ch of ref.replace(/[^A-Z]/gi, '').toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
/** Formats de nombre intégrés d'Excel (numFmtId) */
const XL_FORMATS = { 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?', 14: 'd/m/yyyy',
  15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'd/m/yyyy h:mm',
  37: '#,##0 ;(#,##0)', 38: '#,##0 ;[Red](#,##0)', 39: '#,##0.00;(#,##0.00)', 40: '#,##0.00;[Red](#,##0.00)', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mmss.0', 48: '##0.0E+0', 49: '@' };

/** Valeur d'une cellule Excel telle qu'on la lirait dans Excel (dates, pourcentages, décimales, €) */
function xlFormat(v, code, date1904) {
  const n = Number(v);
  if (!code || /^general$/i.test(code) || code === '@' || !isFinite(n)) {
    return isFinite(n) && String(v).trim() !== '' ? Number(n.toPrecision(12)).toLocaleString(B.locale(), { maximumFractionDigits: 10, useGrouping: false }) : String(v);
  }
  const first = code.split(';')[0];
  const plain = first.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
  if (/[dmyhs]/i.test(plain) && !/[0#?]/.test(plain.replace(/[dmyhs:.\/\- ]/gi, '').replace(/0+/, ''))) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round((n + (date1904 ? 1462 : 0)) * 86400000));
    if (isNaN(d)) return String(v);
    const hasTime = /[hs]/i.test(plain), hasDate = /[dy]/i.test(plain) || /m{3,}/i.test(plain) || (/m/i.test(plain) && !hasTime);
    const opts = { timeZone: 'UTC' };
    if (hasDate) Object.assign(opts, /m{4}/i.test(plain) ? { day: 'numeric', month: 'long', year: 'numeric' } : /m{3}/i.test(plain) ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: '2-digit', month: '2-digit', year: 'numeric' });
    if (hasTime) Object.assign(opts, { hour: '2-digit', minute: '2-digit' }, /s/i.test(plain) ? { second: '2-digit' } : {});
    return d.toLocaleString(B.locale(), opts);
  }
  const pct = plain.includes('%');
  const dec = (plain.match(/\.([0#?]+)/) || [, ''])[1].length;
  const num = (pct ? n * 100 : n).toLocaleString(B.locale(), { minimumFractionDigits: (plain.match(/\.(0+)/) || [, ''])[1].length, maximumFractionDigits: dec, useGrouping: /[#0],[#0]/.test(plain) });
  const euro = /€|EUR/.test(first), dollar = /\$/.test(first.replace(/\[\$[^\]]*\]/g, (m) => (m.includes('€') ? '€' : m.replace('[$', '$'))));
  return (dollar && !euro ? '$' : '') + num + (pct ? ' %' : '') + (euro ? ' €' : '');
}

async function readXlsx(zip) {
  const wb = await zip.xml('xl/workbook.xml');
  if (!wb) throw new Error(tr('Ce document est abîmé ou n\'est pas dans le format annoncé.'));
  const rels = await relsOf(zip, 'xl/workbook.xml');
  const date1904 = ['1', 'true'].includes(attr(el1(wb, 'workbookPr'), 'date1904'));
  const shared = els(await zip.xml('xl/sharedStrings.xml'), 'si').map((si) => els(si, 't').filter((t) => t.parentNode.localName !== 'rPh').map((t) => t.textContent).join(''));
  const styles = await zip.xml('xl/styles.xml');
  const custom = {};
  els(styles, 'numFmt').forEach((n) => { custom[attr(n, 'numFmtId')] = attr(n, 'formatCode'); });
  const xfs = kidsOf(el1(styles, 'cellXfs'), 'xf').map((x) => { const id = attr(x, 'numFmtId'); return custom[id] || XL_FORMATS[id] || ''; });
  const sheets = [];
  for (const s of els(wb, 'sheet')) {
    if (attr(s, 'state') === 'hidden' || attr(s, 'state') === 'veryHidden') continue;
    const path = rels[rid(s)];
    const doc = path && await zip.xml(path);
    if (!doc) continue;
    const rows = [];
    let maxCol = -1, more = false;
    for (const r of els(doc, 'row')) {
      const ri = Number(attr(r, 'r') || rows.length + 1) - 1;
      if (ri >= SHEET_MAX_ROWS) { more = true; break; }
      const row = rows[ri] = rows[ri] || [];
      let ci = -1;
      for (const c of kidsOf(r, 'c')) {
        ci = attr(c, 'r') ? colIndex(attr(c, 'r')) : ci + 1;
        if (ci >= SHEET_MAX_COLS) { more = true; continue; }
        const t = attr(c, 't'), raw = el1(c, 'v')?.textContent ?? '';
        let v;
        if (t === 's') v = shared[Number(raw)] ?? '';
        else if (t === 'inlineStr') v = els(c, 't').map((x) => x.textContent).join('');
        else if (t === 'str' || t === 'e') v = raw;
        else if (t === 'b') v = raw === '1' ? tr('VRAI') : tr('FAUX');
        else if (t === 'd') v = raw ? new Date(raw).toLocaleString(B.locale()) : '';
        else v = raw === '' ? '' : xlFormat(raw, xfs[Number(attr(c, 's') || 0)], date1904);
        if (v !== '') { row[ci] = { v, num: !t || t === 'n' }; maxCol = Math.max(maxCol, ci); }
      }
    }
    const merges = els(doc, 'mergeCell').map((m) => {
      const [a, b] = String(attr(m, 'ref') || '').split(':');
      const r1 = Number(a.replace(/\D/g, '')) - 1, c1 = colIndex(a), r2 = Number((b || a).replace(/\D/g, '')) - 1, c2 = colIndex(b || a);
      return { r1, c1, r2, c2 };
    }).filter((m) => m.r1 >= 0 && m.c1 >= 0);
    sheets.push({ name: attr(s, 'name') || '', rows, cols: maxCol + 1, merges, more });
  }
  return sheets;
}

async function readOds(zip) {
  const doc = await zip.xml('content.xml');
  if (!doc) throw new Error(tr('Ce document est abîmé ou n\'est pas dans le format annoncé.'));
  const cellText = (c) => kidsOf(c, 'p').map((p) => p.textContent).join('\n');
  return els(doc, 'table').filter((t) => t.parentNode.localName === 'spreadsheet').map((t) => {
    const rows = []; let maxCol = -1, more = false;
    const rowEls = els(t, 'table-row');
    for (const r of rowEls) {
      const rep = Math.max(1, Number(attr(r, 'number-rows-repeated') || 1));
      const row = []; let ci = 0;
      for (const c of kidsOf(r).filter((x) => /^(table-cell|covered-table-cell)$/.test(x.localName))) {
        const n = Math.max(1, Number(attr(c, 'number-columns-repeated') || 1));
        const v = c.localName === 'covered-table-cell' ? '' : cellText(c);
        for (let k = 0; k < n && ci < SHEET_MAX_COLS; k++, ci++) {
          if (v !== '') { row[ci] = { v, num: /^(float|percentage|currency)$/.test(attr(c, 'value-type') || '') }; maxCol = Math.max(maxCol, ci); }
        }
        if (ci >= SHEET_MAX_COLS && v !== '') more = true;
        if (ci >= SHEET_MAX_COLS) break;
      }
      const filled = row.some(Boolean);
      for (let k = 0; k < (filled ? rep : Math.min(rep, 1)); k++) {
        if (rows.length >= SHEET_MAX_ROWS) { more = more || filled; break; }
        rows.push(filled ? row : []);
      }
    }
    while (rows.length && !rows[rows.length - 1].some(Boolean)) rows.pop();
    return { name: attr(t, 'name') || '', rows, cols: maxCol + 1, merges: [], more };
  });
}

/** CSV / TSV : séparateur deviné sur la première ligne (; , ou tabulation), guillemets gérés */
function readCsv(u8, ext) {
  const text = decodeText(u8);
  const head = text.slice(0, text.search(/\r?\n/) >>> 0 || 2000);
  const sep = ext === 'tsv' ? '\t' : [';', ',', '\t'].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  const rows = []; let row = [], cell = '', q = false, maxCol = -1, more = false;
  const push = () => {
    if (row.length >= SHEET_MAX_COLS) { if (cell !== '') more = true; } else row.push(cell !== '' ? { v: cell, num: /^-?[\d\s.,]+$/.test(cell) } : undefined);
    cell = '';
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
    } else if (ch === '"' && cell === '') q = true;
    else if (ch === sep) push();
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      push();
      rows.push(row); row.forEach((c, k) => { if (c) maxCol = Math.max(maxCol, k); }); row = [];
      if (rows.length >= SHEET_MAX_ROWS) { more = i < text.length - 1; break; }
    } else cell += ch;
  }
  if (rows.length < SHEET_MAX_ROWS && (cell !== '' || row.length)) { push(); rows.push(row); row.forEach((c, k) => { if (c) maxCol = Math.max(maxCol, k); }); }
  return [{ name: '', rows, cols: maxCol + 1, merges: [], more }];
}

function renderSheets(sheets) {
  const body = h('div', { class: 'dv-sheet-wrap' });
  const tabs = sheets.length > 1 ? h('div', { class: 'dv-tabs', role: 'tablist', 'aria-label': tr('Feuilles') }) : null;
  const holder = h('div', { class: 'dv-sheet' });
  const note = h('p', { class: 'dv-note', hidden: '' });
  const show = (i) => {
    const s = sheets[i];
    tabs?.querySelectorAll('button').forEach((b, k) => b.setAttribute('aria-selected', String(k === i)));
    const rowsN = Math.max(s.rows.length, 1), colsN = Math.max(s.cols, 1);
    const skip = new Set(), span = new Map();
    for (const m of s.merges) {
      if (m.r1 >= rowsN || m.c1 >= colsN) continue;
      span.set(`${m.r1}:${m.c1}`, { rs: Math.min(m.r2, rowsN - 1) - m.r1 + 1, cs: Math.min(m.c2, colsN - 1) - m.c1 + 1 });
      for (let r = m.r1; r <= Math.min(m.r2, rowsN - 1); r++) for (let c = m.c1; c <= Math.min(m.c2, colsN - 1); c++) if (r !== m.r1 || c !== m.c1) skip.add(`${r}:${c}`);
    }
    const table = h('table', { class: 'dv-grid', translate: 'no' },
      h('thead', null, h('tr', null, h('th', { class: 'dv-corner' }), Array.from({ length: colsN }, (_, c) => h('th', { scope: 'col', text: colLetters(c) })))),
      h('tbody', null, Array.from({ length: rowsN }, (_, r) => h('tr', null, h('th', { scope: 'row', text: String(r + 1) }),
        Array.from({ length: colsN }, (_, c) => {
          if (skip.has(`${r}:${c}`)) return null;
          const cell = s.rows[r]?.[c], sp = span.get(`${r}:${c}`);
          return h('td', { class: cell?.num ? 'num' : null, rowspan: sp && sp.rs > 1 ? sp.rs : null, colspan: sp && sp.cs > 1 ? sp.cs : null, text: cell?.v ?? '' });
        })))));
    holder.replaceChildren(table);
    holder.scrollTo?.(0, 0);
    note.hidden = !s.more;
    note.textContent = s.more ? tr('Aperçu limité aux {r} premières lignes et {c} premières colonnes : téléchargez le fichier pour tout voir.', { r: SHEET_MAX_ROWS, c: SHEET_MAX_COLS }) : '';
    if (!s.rows.length) holder.replaceChildren(h('p', { class: 'dv-empty', text: tr('Cette feuille est vide.') }));
  };
  if (tabs) {
    sheets.forEach((s, i) => tabs.append(h('button', { role: 'tab', type: 'button', translate: 'no', text: s.name || tr('Feuille {n}', { n: i + 1 }) })));
    tabs.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) show([...tabs.children].indexOf(b)); });
  }
  body.append(...[tabs, note, holder].filter(Boolean));
  if (!sheets.length) body.replaceChildren(h('p', { class: 'dv-empty', text: tr('Ce classeur ne contient aucune feuille visible.') }));
  else show(0);
  return { body };
}

// ---------------------------------------------------------------------
// Word : .docx par mammoth (HTML nettoyé ci-dessous), .odt lu ici
// ---------------------------------------------------------------------
const SAFE_TAGS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'strong', 'b', 'em', 'i', 'u', 's', 'sup', 'sub', 'ul', 'ol', 'li',
  'table', 'thead', 'tbody', 'tr', 'td', 'th', 'br', 'a', 'img', 'blockquote', 'pre', 'code', 'span', 'div', 'hr']);
const DROP_TAGS = new Set(['script', 'style', 'iframe', 'object', 'embed', 'link', 'meta', 'form', 'input', 'button', 'svg', 'math', 'template']);
/** Nettoie un HTML venu d'un document : balises de la liste blanche, liens http(s) / mailto, images data:image seulement.
 *  special(n) : balises propres à un format (en-media d'Evernote…), renvoie l'élément à mettre à la place (déjà sûr),
 *  null pour l'ignorer, undefined pour le traitement normal. */
function cleanHtml(html, special = null) {
  // Attributs on…= retirés AVANT la lecture : jamais exécutés de toute façon (document inerte, CSP), mais Chrome signalait
  // quand même une violation de la CSP dans la console pour un <img onerror> d'un document piégé.
  const raw = String(html).replace(/<[a-z][^>]*>/gi, (t) => t.replace(/\son[a-z-]*\s*=\s*("[^"]*"|'[^']*'|[^\s>]*)/gi, ''));
  const src = new DOMParser().parseFromString(`<body>${raw}</body>`, 'text/html').body;
  const copy = (node, into) => {
    for (const n of [...node.childNodes]) {
      if (n.nodeType === 3) { into.append(n.nodeValue); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.localName;
      if (special) {
        const r = special(n, copy);
        if (r !== undefined) { if (r) into.append(r); continue; }
      }
      if (DROP_TAGS.has(tag)) continue;
      if (!SAFE_TAGS.has(tag)) { copy(n, into); continue; } // balise inconnue : on garde son texte
      // Lien vers autre chose que http(s) / mailto (javascript:, evernote://…) : on garde seulement son texte
      if (tag === 'a' && !/^(https?:|mailto:)/i.test(n.getAttribute('href') || '')) { copy(n, into); continue; }
      const e = document.createElement(tag);
      if (tag === 'a') { e.href = n.getAttribute('href'); e.target = '_blank'; e.rel = 'noopener noreferrer'; } else if (tag === 'img') {
        const s = n.getAttribute('src') || '';
        if (!/^data:image\/(png|jpe?g|gif|webp|bmp);base64,/i.test(s)) continue;
        e.src = s; e.alt = n.getAttribute('alt') || ''; e.loading = 'lazy';
      } else if (tag === 'td' || tag === 'th') {
        for (const a of ['colspan', 'rowspan']) { const v = Number(n.getAttribute(a)); if (v > 1 && v < 100) e.setAttribute(a, String(v)); }
      }
      copy(n, e);
      into.append(e);
    }
  };
  const out = document.createElement('div');
  copy(src, out);
  return out;
}

async function renderDocx(buf) {
  await loadScript(vendorUrl('mammoth.browser.min.js'));
  const r = await window.mammoth.convertToHtml({ arrayBuffer: buf }, { styleMap: [
    "p[style-name='Title'] => h1.dv-title:fresh", "p[style-name='Titre'] => h1.dv-title:fresh",
    "p[style-name='Subtitle'] => h2:fresh", "p[style-name='Sous-titre'] => h2:fresh"] });
  const page = h('div', { class: 'dv-paper dv-doc', translate: 'no' });
  page.append(...cleanHtml(r.value).childNodes);
  if (!page.textContent.trim() && !page.querySelector('img')) page.append(h('p', { class: 'dv-empty', text: tr('Ce document est vide.') }));
  return { body: page };
}

/** Texte en ligne d'un élément LibreOffice (espaces text:s, tabulations, retours à la ligne, gras / italique ignorés) */
function odfInline(node, into) {
  for (const n of node.childNodes) {
    if (n.nodeType === 3) { into.append(n.nodeValue); continue; }
    if (n.nodeType !== 1) continue;
    const t = n.localName;
    if (t === 's') into.append(' '.repeat(Math.min(50, Number(attr(n, 'c') || 1))));
    else if (t === 'tab') into.append('\t');
    else if (t === 'line-break') into.append(h('br'));
    else if (t === 'note' || t === 'annotation' || t === 'frame') continue;
    else if (t === 'a') { const href = attr(n, 'href') || ''; const a = /^(https?:|mailto:)/i.test(href) ? h('a', { href, target: '_blank', rel: 'noopener noreferrer' }) : h('span'); odfInline(n, a); into.append(a); }
    else odfInline(n, into);
  }
}
async function odfBlocks(node, zip, urls) {
  const out = [];
  for (const n of node.children) {
    const t = n.localName;
    if (t === 'h') { const e = h('h' + Math.min(6, Math.max(1, Number(attr(n, 'outline-level') || 2)))); odfInline(n, e); out.push(e); }
    else if (t === 'p') {
      const e = h('p'); odfInline(n, e);
      for (const img of els(n, 'image')) { const u = await zipImage(zip, resolvePart('content.xml', attr(img, 'href')), urls); if (u) e.append(h('img', { src: u, alt: '' })); }
      out.push(e);
    } else if (t === 'list') {
      const ul = h('ul');
      for (const li of kidsOf(n, 'list-item')) ul.append(h('li', null, await odfBlocks(li, zip, urls)));
      out.push(ul);
    } else if (t === 'table') {
      const tb = h('table');
      for (const r of els(n, 'table-row')) tb.append(h('tr', null, await Promise.all(kidsOf(r, 'table-cell').map(async (c) => h('td', null, await odfBlocks(c, zip, urls))))));
      out.push(tb);
    } else if (/^(section|text|index-body|table-of-content)$/.test(t)) out.push(...await odfBlocks(n, zip, urls));
  }
  return out;
}
async function renderOdt(zip, urls) {
  const doc = await zip.xml('content.xml');
  const text = el1(doc, 'text');
  if (!text) throw new Error(tr('Ce document est abîmé ou n\'est pas dans le format annoncé.'));
  const page = h('div', { class: 'dv-paper dv-doc', translate: 'no' }, await odfBlocks(text, zip, urls));
  if (!page.textContent.trim() && !page.querySelector('img')) page.append(h('p', { class: 'dv-empty', text: tr('Ce document est vide.') }));
  return { body: page };
}

// ---------------------------------------------------------------------
// Présentations : une carte par diapositive (titre, textes dans l'ordre de lecture, images).
// La mise en page exacte (positions, couleurs, animations) n'est pas reproduite : c'est un aperçu du contenu.
// ---------------------------------------------------------------------
function slideCard(n, total, title, blocks) {
  return h('section', { class: 'dv-slide', 'aria-label': tr('Diapositive {n} sur {total}', { n, total }) },
    h('p', { class: 'dv-slide-n', text: tr('Diapositive {n} sur {total}', { n, total }) }),
    title ? h('h3', { text: title }) : null,
    blocks.length ? blocks : h('p', { class: 'dv-empty', text: tr('Diapositive sans texte.') }));
}
async function renderPptx(zip, urls) {
  const pres = await zip.xml('ppt/presentation.xml');
  if (!pres) throw new Error(tr('Ce document est abîmé ou n\'est pas dans le format annoncé.'));
  const rels = await relsOf(zip, 'ppt/presentation.xml');
  const paths = els(pres, 'sldId').map((s) => rels[rid(s)]).filter(Boolean);
  const cards = [];
  for (let i = 0; i < paths.length; i++) {
    const doc = await zip.xml(paths[i]).catch(() => null);
    if (!doc) continue;
    const srels = await relsOf(zip, paths[i]);
    const pos = (shape) => { const off = el1(el1(shape, 'xfrm'), 'off'); return off ? [Number(attr(off, 'y')) || 0, Number(attr(off, 'x')) || 0] : [0, 0]; };
    const shapes = [...els(doc, 'sp'), ...els(doc, 'pic'), ...els(doc, 'graphicFrame')]
      .map((s, k) => ({ s, k, p: pos(s) })).sort((a, b) => a.p[0] - b.p[0] || a.p[1] - b.p[1] || a.k - b.k);
    let title = '';
    const blocks = [];
    for (const { s } of shapes) {
      if (s.localName === 'pic') {
        const u = await zipImage(zip, srels[attr(el1(s, 'blip'), 'embed')], urls);
        if (u) blocks.push(h('img', { src: u, alt: '' }));
        continue;
      }
      if (s.localName === 'graphicFrame') {
        const tbl = el1(s, 'tbl');
        if (tbl) blocks.push(h('table', null, els(tbl, 'tr').map((r) => h('tr', null, els(r, 'tc').map((c) => h('td', { text: els(c, 'p').map((p) => els(p, 't').map((t) => t.textContent).join('')).join('\n') }))))));
        continue;
      }
      const ph = attr(el1(s, 'ph'), 'type');
      const paras = els(el1(s, 'txBody'), 'p').map((p) => ({
        text: [...p.getElementsByTagNameNS('*', '*')].filter((x) => x.localName === 't' || x.localName === 'br').map((x) => (x.localName === 'br' ? '\n' : x.textContent)).join(''),
        lvl: Number(attr(el1(p, 'pPr'), 'lvl') || 0)
      })).filter((p) => p.text.trim());
      if (!paras.length) continue;
      if ((ph === 'title' || ph === 'ctrTitle') && !title) { title = paras.map((p) => p.text).join(' '); continue; }
      if (ph === 'sldNum' || ph === 'dt' || ph === 'ftr') continue;
      blocks.push(h('div', { class: 'dv-slide-box' }, paras.map((p) => h('p', { class: p.lvl ? `lvl lvl-${Math.min(p.lvl, 4)}` : null, text: p.text }))));
    }
    cards.push([title, blocks]);
  }
  const body = h('div', { class: 'dv-slides', translate: 'no' }, cards.map(([t, b], i) => slideCard(i + 1, cards.length, t, b)));
  if (!cards.length) body.append(h('p', { class: 'dv-empty', text: tr('Cette présentation ne contient aucune diapositive.') }));
  return { body };
}
async function renderOdp(zip, urls) {
  const doc = await zip.xml('content.xml');
  const pages = els(doc, 'page').filter((p) => p.parentNode.localName === 'presentation');
  if (!doc || !el1(doc, 'presentation')) throw new Error(tr('Ce document est abîmé ou n\'est pas dans le format annoncé.'));
  const cards = [];
  for (const pg of pages) {
    let title = '';
    const blocks = [];
    for (const fr of kidsOf(pg, 'frame')) {
      const cls = attr(fr, 'class');
      const img = el1(fr, 'image'), box = el1(fr, 'text-box');
      if (box) {
        const span = h('div'); span.append(...await odfBlocks(box, zip, urls));
        if (!span.textContent.trim()) continue;
        if (cls === 'title' && !title) { title = span.textContent.trim(); continue; }
        if (/^(page-number|date-time|footer)$/.test(cls || '')) continue;
        blocks.push(h('div', { class: 'dv-slide-box' }, [...span.childNodes]));
      } else if (img) {
        const u = await zipImage(zip, resolvePart('content.xml', attr(img, 'href')), urls);
        if (u) blocks.push(h('img', { src: u, alt: '' }));
      }
    }
    cards.push([title, blocks]);
  }
  const body = h('div', { class: 'dv-slides', translate: 'no' }, cards.map(([t, b], i) => slideCard(i + 1, cards.length, t, b)));
  if (!cards.length) body.append(h('p', { class: 'dv-empty', text: tr('Cette présentation ne contient aucune diapositive.') }));
  return { body };
}

// ---------------------------------------------------------------------
// Notes Evernote (.enex, 02/12, Apo) : un fichier XML qui contient une ou plusieurs notes. Chaque note = titre, dates,
// étiquettes, contenu ENML (du XHTML avec des balises en-*), et ses ressources (images, PDF, sons…) en base64.
// Une ressource est placée dans le texte par <en-media hash="…"> : l'empreinte MD5 de ses octets.
// Affichage : sommaire (s'il y a plusieurs notes), puis une carte par note. Images et sons sur place, autres fichiers
// à télécharger. Le contenu passe par cleanHtml (liste blanche) ; les styles d'Evernote sont ignorés.
// ---------------------------------------------------------------------
/** MD5 (RFC 1321) d'octets, en hexadécimal : seulement pour retrouver les ressources d'Evernote (pas de sécurité ici) */
function md5Hex(bytes) {
  const K = new Uint32Array(64), S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0;
  const n = bytes.length, total = (((n + 8) >>> 6) + 1) << 6;
  const m = new Uint8Array(total); m.set(bytes); m[n] = 0x80;
  const dv = new DataView(m.buffer);
  dv.setUint32(total - 8, (n * 8) >>> 0, true); dv.setUint32(total - 4, Math.floor(n / 0x20000000), true);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  const W = new Uint32Array(16);
  for (let off = 0; off < total; off += 64) {
    for (let j = 0; j < 16; j++) W[j] = dv.getUint32(off + j * 4, true);
    let A = a0, Bv = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (Bv & C) | (~Bv & D); g = i; }
      else if (i < 32) { F = (D & Bv) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = Bv ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (Bv | ~D); g = (7 * i) % 16; }
      F = (F + A + K[i] + W[g]) >>> 0;
      A = D; D = C; C = Bv;
      const s = S[(i >> 4) * 4 + (i % 4)];
      Bv = (Bv + ((F << s) | (F >>> (32 - s)))) >>> 0;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + Bv) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }
  let hex = '';
  for (const x of [a0, b0, c0, d0]) for (let k = 0; k < 4; k++) hex += ((x >>> (k * 8)) & 0xff).toString(16).padStart(2, '0');
  return hex;
}
/** Date d'Evernote « 20241231T235959Z » → Date (null si absente ou illisible) */
function enexDate(s) {
  const m = String(s || '').trim().match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
  return m ? new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6])) : null;
}
const fmtEnexDate = (d) => d.toLocaleString(B.locale(), { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const b64Bytes = (s) => {
  const bin = atob(String(s || '').replace(/[^A-Za-z0-9+/=]/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const SAFE_IMG = /^image\/(png|jpe?g|gif|webp|bmp)$/i, SAFE_AUDIO = /^audio\/(mpeg|mp3|mp4|m4a|x-m4a|aac|ogg|wav|x-wav|webm|amr)$/i;
/** Une pièce jointe d'Evernote : image ou son sur place, sinon un lien qui l'enregistre sur l'appareil */
function enexMedia(res, urls) {
  const type = res.mime || 'application/octet-stream';
  if (!res.url) { res.url = URL.createObjectURL(new Blob([res.bytes], { type: SAFE_IMG.test(type) || SAFE_AUDIO.test(type) ? type : 'application/octet-stream' })); urls.push(res.url); }
  res.used = true;
  if (SAFE_IMG.test(type)) return h('img', { src: res.url, alt: res.name || '', loading: 'lazy' });
  const name = res.name || tr('Pièce jointe');
  const link = h('a', { class: 'dv-enote-file', href: res.url, download: name, title: tr('Télécharger') }, h('span', { class: 'dv-enote-clip', 'aria-hidden': 'true', text: '📎' }), `${name} (${fmtSize(res.bytes.length)})`);
  if (SAFE_AUDIO.test(type)) return h('div', { class: 'dv-enote-audio' }, h('audio', { controls: '', preload: 'metadata', src: res.url }), link);
  return h('p', null, link);
}
function renderEnex(u8, urls) {
  const xml = parseXml(decodeText(u8));
  const root = xml.documentElement;
  if (!root || root.localName !== 'en-export') throw new Error(tr('Ce document est abîmé ou n\'est pas dans le format annoncé.'));
  const notes = kidsOf(root, 'note');
  const kid = (node, name) => kidsOf(node, name)[0]?.textContent?.trim() || '';
  const cards = notes.map((note, i) => {
    const title = kid(note, 'title') || tr('Note sans titre');
    const created = enexDate(kid(note, 'created')), updated = enexDate(kid(note, 'updated'));
    const tags = kidsOf(note, 'tag').map((t) => t.textContent.trim()).filter(Boolean);
    const attrs = kidsOf(note, 'note-attributes')[0];
    const source = kid(attrs, 'source-url');
    // Ressources : octets, type, nom, empreinte MD5 (celle donnée par Evernote si elle existe, sinon calculée)
    const resources = kidsOf(note, 'resource').map((r) => {
      let bytes = new Uint8Array(0);
      try { bytes = b64Bytes(kidsOf(r, 'data')[0]?.textContent); } catch { /* ressource abîmée : ignorée */ }
      const ra = kidsOf(r, 'resource-attributes')[0];
      const hash = attr(kidsOf(r, 'data')[0], 'hash') || (bytes.length ? md5Hex(bytes) : '');
      return { bytes, hash: hash.toLowerCase(), mime: kid(r, 'mime'), name: kid(ra, 'file-name'), used: false, url: null };
    }).filter((r) => r.bytes.length);
    const byHash = new Map(resources.map((r) => [r.hash, r]));
    // ENML : du XHTML. On retire la déclaration XML et le DOCTYPE, et on ferme les balises en-* auto-fermantes
    // (le lecteur HTML ne connaît pas « <en-media/> » et mettrait la suite du texte dedans).
    const enml = String(kid(note, 'content')).replace(/<\?xml[^>]*\?>/gi, '').replace(/<!DOCTYPE[^>]*>/gi, '')
      .replace(/<(en-media|en-todo)\b([^>]*?)\/\s*>/gi, '<$1$2></$1>');
    const special = (n) => {
      const t = n.localName;
      if (t === 'en-media') { const r = byHash.get(String(n.getAttribute('hash') || '').toLowerCase()); return r ? enexMedia(r, urls) : null; }
      if (t === 'en-todo') return h('span', { class: 'dv-enote-todo', 'aria-hidden': 'true', text: n.getAttribute('checked') === 'true' ? '☑ ' : '☐ ' });
      if (t === 'en-crypt') return h('p', { class: 'dv-enote-crypt', text: tr('Passage chiffré dans Evernote : il ne peut pas être lu ici.') });
      return undefined;
    };
    const body = cleanHtml(enml, special); // en-note (inconnue de la liste blanche) : son contenu est gardé
    body.className = 'dv-enote-body dv-doc';
    const rest = resources.filter((r) => !r.used);
    const meta = [created ? tr('Créée le {date}', { date: fmtEnexDate(created) }) : '',
      updated && (!created || updated - created > 60000) ? tr('modifiée le {date}', { date: fmtEnexDate(updated) }) : ''].filter(Boolean).join(' · ');
    const src = /^https?:/i.test(source) ? h('a', { href: source, target: '_blank', rel: 'noopener noreferrer', text: source }) : null;
    return h('article', { class: 'dv-enote', id: `dv-enote-${i}`, translate: 'no' },
      h('h3', { text: title }),
      meta ? h('p', { class: 'dv-enote-meta', translate: 'yes', text: meta }) : null,
      tags.length ? h('p', { class: 'dv-enote-tags' }, tags.map((t) => h('span', { class: 'dv-enote-tag', text: t }))) : null,
      src ? h('p', { class: 'dv-enote-meta' }, h('span', { translate: 'yes', text: tr('Source : ') }), src) : null,
      body,
      !body.textContent.trim() && !body.querySelector('img, audio, a') ? h('p', { class: 'dv-empty', translate: 'yes', text: tr('Cette note est vide.') }) : null,
      rest.length ? h('div', { class: 'dv-enote-files' },
        h('p', { class: 'dv-slide-n', translate: 'yes', text: tr('Pièces jointes') }), rest.map((r) => enexMedia(r, urls))) : null);
  });
  const wrap = h('div', { class: 'dv-enotes' });
  if (!cards.length) wrap.append(h('p', { class: 'dv-empty', text: tr('Cet export Evernote ne contient aucune note.') }));
  else {
    wrap.append(h('p', { class: 'dv-enote-count', text: tr(cards.length > 1 ? '{n} notes Evernote' : '{n} note Evernote', { n: cards.length }) }));
    if (cards.length > 1) {
      const nav = h('nav', { class: 'dv-enote-toc', 'aria-label': tr('Sommaire des notes') },
        h('ol', null, cards.map((c, i) => h('li', null, h('button', { type: 'button', class: 'link', 'data-enote': String(i), translate: 'no', text: c.querySelector('h3').textContent })))));
      nav.addEventListener('click', (e) => {
        const b = e.target.closest('[data-enote]');
        if (b) wrap.querySelector(`#dv-enote-${b.dataset.enote}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      wrap.append(nav);
    }
    wrap.append(...cards);
  }
  return { body: wrap };
}

// ---------------------------------------------------------------------
// PDF : pdf.js, pages dessinées à la demande (quand elles approchent de l'écran), largeur de la fenêtre, zoom − / +
// ---------------------------------------------------------------------
let pdfLib = null;
async function loadPdfJs() {
  if (!pdfLib) {
    pdfLib = import(vendorUrl('pdfjs/pdf.min.mjs')).then((m) => {
      m.GlobalWorkerOptions.workerSrc = vendorUrl('pdfjs/pdf.worker.min.mjs');
      return m;
    }).catch((err) => { pdfLib = null; throw err; });
  }
  return pdfLib;
}
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
async function renderPdf(buf, scroller) {
  const lib = await loadPdfJs().catch(() => { throw new Error(tr('Le lecteur de ce type de document n\'a pas pu être chargé. Vérifiez la connexion.')); });
  const task = lib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, enableXfa: false,
    cMapUrl: vendorUrl('pdfjs/cmaps/'), cMapPacked: true, standardFontDataUrl: vendorUrl('pdfjs/standard_fonts/'), wasmUrl: vendorUrl('pdfjs/wasm/') });
  let pdf;
  try { pdf = await task.promise; } catch (err) {
    throw new Error(err?.name === 'PasswordException' ? tr('Ce PDF est protégé par un mot de passe : téléchargez-le pour l\'ouvrir.') : tr('Ce document est abîmé ou n\'est pas dans le format annoncé.'));
  }
  const first = await pdf.getPage(1);
  const base = first.getViewport({ scale: 1 });
  const body = h('div', { class: 'dv-pdf' });
  const pages = Array.from({ length: pdf.numPages }, (_, i) => {
    const holder = h('div', { class: 'dv-pdf-page', 'data-page': String(i + 1), 'aria-label': tr('Page {n} sur {total}', { n: i + 1, total: pdf.numPages }), role: 'img' });
    body.append(holder);
    return { holder, ratio: base.height / base.width, done: 0, task: null };
  });
  let zoom = 2; // index dans ZOOMS : 1 = largeur de la fenêtre
  const fitWidth = () => Math.min(scroller.clientWidth - 24, 1100);
  const layout = () => {
    const w = Math.round(fitWidth() * ZOOMS[zoom]);
    body.classList.toggle('wide', ZOOMS[zoom] > 1);
    for (const p of pages) { p.holder.style.width = w + 'px'; p.holder.style.height = Math.round(w * p.ratio) + 'px'; }
  };
  let gen = 0;
  const draw = async (p, i) => {
    const mine = gen;
    if (p.done === mine + 1) return;
    p.done = mine + 1;
    p.task?.cancel?.();
    try {
      const page = await pdf.getPage(i + 1);
      const vp1 = page.getViewport({ scale: 1 });
      p.ratio = vp1.height / vp1.width;
      const w = Math.round(fitWidth() * ZOOMS[zoom]);
      p.holder.style.height = Math.round(w * p.ratio) + 'px';
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const vp = page.getViewport({ scale: (w / vp1.width) * dpr });
      const canvas = h('canvas');
      canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
      p.task = page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport: vp });
      await p.task.promise;
      if (mine !== gen) return;
      p.holder.replaceChildren(canvas);
    } catch (err) {
      if (err?.name !== 'RenderingCancelledException' && mine === gen) p.holder.replaceChildren(h('p', { class: 'dv-empty', text: tr('Cette page n\'a pas pu être affichée.') }));
    }
  };
  const io = new IntersectionObserver((list) => {
    for (const e of list) if (e.isIntersecting) { const i = Number(e.target.dataset.page) - 1; draw(pages[i], i); }
  }, { root: scroller, rootMargin: '800px 0px' });
  const relayout = () => { gen++; pages.forEach((p) => { p.done = 0; }); layout(); pages.forEach((p) => { io.unobserve(p.holder); io.observe(p.holder); }); };
  requestAnimationFrame(() => { layout(); pages.forEach((p) => io.observe(p.holder)); });
  let rz;
  const onResize = () => { clearTimeout(rz); rz = setTimeout(relayout, 250); };
  window.addEventListener('resize', onResize);
  return {
    body,
    pages: pdf.numPages,
    zoom: (d) => { const z = Math.max(0, Math.min(ZOOMS.length - 1, zoom + d)); if (z === zoom) return ZOOMS[zoom]; zoom = z; relayout(); return ZOOMS[zoom]; },
    zoomLevel: () => ZOOMS[zoom],
    close: () => { io.disconnect(); window.removeEventListener('resize', onResize); pdf.destroy().catch(() => {}); }
  };
}

// ---------------------------------------------------------------------
// La fenêtre d'aperçu
// ---------------------------------------------------------------------
/**
 * Affiche un document en lecture seule dans l'app (version web et téléphone).
 * f : la ligne de `files` ; old : { version, path } pour une ancienne version (fenêtre « Versions »).
 */
B.previewFile = async (f, old = null) => {
  const kind = B.previewKind(f);
  if (!kind) return false;
  document.querySelector('.doc-viewer')?.closeViewer?.();
  const from = document.activeElement;
  const urls = []; // adresses blob: des images, libérées à la fermeture
  let doc = null, closed = false;
  const v = document.createElement('div');
  v.className = 'img-viewer doc-viewer';
  v.setAttribute('role', 'dialog');
  v.setAttribute('aria-modal', 'true');
  v.setAttribute('aria-label', tr('Aperçu de « {name} »', { name: f.name }));
  v.innerHTML = `
    <div class="iv-top">
      <span class="iv-name" translate="no"></span>
      <span class="dv-zoom" hidden>
        <button class="icon-btn dv-zoom-out" title="${tr('Réduire')}" aria-label="${tr('Réduire')}">${icon('minus', 20)}</button>
        <span class="dv-zoom-level" aria-live="polite"></span>
        <button class="icon-btn dv-zoom-in" title="${tr('Agrandir')}" aria-label="${tr('Agrandir')}">${icon('plus', 20)}</button>
      </span>
      <button class="icon-btn iv-download" title="${tr('Télécharger')}" aria-label="${tr('Télécharger')}">${icon('download', 20)}</button>
      <button class="icon-btn iv-close" title="${tr('Fermer')}" aria-label="${tr('Fermer')}">${icon('x', 20)}</button>
    </div>
    <div class="dv-stage" tabindex="0"><p class="dv-loading">${tr('Ouverture de l’aperçu…')}</p></div>
    <p class="iv-meta"></p>`;
  document.body.appendChild(v);
  const stage = $('.dv-stage', v);
  $('.iv-name', v).textContent = f.name;
  const by = B.person(f.updated_by || f.uploader_id);
  $('.iv-meta', v).textContent = [old ? tr('Version {v} (ancienne)', { v: old.version }) : '', tr('Lecture seule'),
    fmtSize(old?.size ?? f.size), by?.display_name, timeAgo(old?.created_at || f.updated_at || f.created_at)].filter(Boolean).join(' · ');

  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  function close() {
    if (closed) return;
    closed = true;
    doc?.close?.();
    urls.forEach((u) => URL.revokeObjectURL(u));
    v.remove();
    document.removeEventListener('keydown', onKey, true);
    if (from && from.isConnected) from.focus?.();
  }
  v.closeViewer = close;
  document.addEventListener('keydown', onKey, true);
  B.onLeave(close);
  $('.iv-close', v).onclick = close;
  $('.iv-download', v).onclick = () => B.downloadFile(old ? { ...f, path: old.path } : f).catch(B.error);
  $('.iv-close', v).focus();

  const fail = (msg) => {
    if (closed) return;
    stage.replaceChildren(h('div', { class: 'dv-fail' },
      h('p', { text: msg }),
      h('button', { class: 'btn primary', type: 'button', text: tr('Télécharger') })));
    stage.querySelector('button').onclick = () => B.downloadFile(old ? { ...f, path: old.path } : f).catch(B.error);
  };

  const size = old?.size ?? f.size ?? 0;
  // Un export Evernote porte ses images en base64 : il pèse vite plus lourd, on l'accepte jusqu'à la limite des fichiers
  const max = kind === 'notes' ? (B.isPhone?.() ? 25 : B.MAX_FILE_MB || 50) : (B.isPhone?.() ? PREVIEW_MAX_MB_PHONE : PREVIEW_MAX_MB);
  if (size > max * 1024 * 1024) {
    fail(tr('Ce document pèse plus de {max} Mo : il est trop lourd pour l’aperçu. Téléchargez-le pour l’ouvrir.', { max }));
    return true;
  }
  try {
    const res = await fetch(await B.fileUrl(old ? old.path : f.path));
    if (!res.ok) throw new Error(tr('Ce fichier n\'existe plus sur le serveur (il a peut-être été supprimé).'));
    const buf = await res.arrayBuffer();
    if (closed) return true;
    const ext = extOf(f);
    if (kind === 'text') doc = renderText(new Uint8Array(buf));
    else if (kind === 'notes') doc = renderEnex(new Uint8Array(buf), urls);
    else if (kind === 'pdf') doc = await renderPdf(buf, stage);
    else if (kind === 'sheet') {
      const sheets = /^(csv|tsv)$/.test(ext) || /csv|tab-separated/.test(f.mime || '') ? readCsv(new Uint8Array(buf), ext)
        : ext === 'ods' || /opendocument/.test(f.mime || '') ? await readOds(await unzip(buf)) : await readXlsx(await unzip(buf));
      doc = renderSheets(sheets);
    } else if (kind === 'word') doc = ext === 'odt' || /opendocument/.test(f.mime || '') ? await renderOdt(await unzip(buf), urls) : await renderDocx(buf);
    else if (kind === 'slides') doc = ext === 'odp' || /opendocument/.test(f.mime || '') ? await renderOdp(await unzip(buf), urls) : await renderPptx(await unzip(buf), urls);
    if (closed) { doc?.close?.(); return true; }
    stage.replaceChildren(doc.body);
    stage.classList.add('dv-kind-' + kind);
    if (doc.cut) doc.body.prepend(h('p', { class: 'dv-note', text: tr('Aperçu limité au début du texte : téléchargez le fichier pour tout voir.') }));
    if (doc.zoom) {
      const z = $('.dv-zoom', v), lvl = $('.dv-zoom-level', v);
      const paint = (x) => { lvl.textContent = Math.round(x * 100) + ' %'; $('.dv-zoom-out', v).disabled = x <= ZOOMS[0]; $('.dv-zoom-in', v).disabled = x >= ZOOMS[ZOOMS.length - 1]; };
      z.hidden = false; paint(doc.zoomLevel());
      $('.dv-zoom-out', v).onclick = () => paint(doc.zoom(-1));
      $('.dv-zoom-in', v).onclick = () => paint(doc.zoom(1));
    }
  } catch (err) {
    fail(err?.message && !/^(TypeError|Failed to fetch)/.test(err.message) ? err.message : tr('Aperçu impossible. Téléchargez le fichier pour l’ouvrir.'));
  }
  return true;
};
})();
