// =====================================================================
// util.js — petits outils utilisés partout
// =====================================================================

window.B = { pages: {}, state: {} };

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** Crée un élément à partir d'un morceau de HTML */
function h(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

/** Échappe le texte avant de l'insérer en HTML (anti-injection) */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Mise en forme minimale et sûre : blocs de code, `code`, **gras**, listes, liens, @mentions */
function md(text) {
  let s = esc(text);
  const blocks = [];
  s = s.replace(/```[\w-]*\n?([\s\S]*?)```/g, (_m, code) => {
    blocks.push(`<pre><code>${code}</code></pre>`);
    return `\u0000${blocks.length - 1}\u0000`;
  });
  s = s.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/^#{1,4} (.+)$\n?/gm, '<strong class="md-h">$1</strong>');
  s = s.replace(/^[ \t]*[-*•] (.+)$\n?/gm, '<span class="md-li">$1</span>');
  s = s.replace(/^[ \t]*(\d+)[.)] (.+)$\n?/gm, '<span class="md-li num" data-n="$1">$2</span>');
  s = s.replace(/(https:\/\/[^\s<]+)/g, '<a href="$1" class="ext">$1</a>');
  s = s.replace(/(^|\s)@([a-z0-9_]{3,30})/gi, '$1<span class="mention">@$2</span>');
  s = s.replace(/\u0000(\d+)\u0000/g, (_m, i) => blocks[i]);
  return s;
}

function initials(name) {
  return (name || '?').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
}

const PALETTE = ['#12809A', '#F28C28', '#5ECDB5', '#0E2A3B', '#7C6FE0', '#E0607E', '#3D9BE9', '#8BAE3F'];
function colorFor(id) {
  let n = 0;
  for (const c of String(id)) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[n % PALETTE.length];
}

/** Couleur du texte posé sur une couleur de PALETTE : nuit ou blanc, celui qui contraste le plus (audit du 27/11). */
function inkFor(hex) {
  const lum = (h) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const bg = lum(hex);
  const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  return ratio(bg, lum('#0E2A3B')) > ratio(bg, 1) ? 'var(--navy)' : 'var(--card)';
}

/** "de Paul" / "d'Amaury" */
function de(name) {
  return /^[aeiouyhàâéèêëîïôûù]/i.test(name || '') ? `d'${name}` : `de ${name}`;
}

function fmtTime(iso) {
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  return sameDay
    ? d.toLocaleTimeString(B.locale(), { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleString(B.locale(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function timeAgo(iso) {
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return tr("à l'instant");
  if (s < 3600) return tr('il y a {n} min', { n: Math.round(s / 60) });
  if (s < 86400) return tr('il y a {n} h', { n: Math.round(s / 3600) });
  if (s < 86400 * 7) return tr('il y a {n} j', { n: Math.round(s / 86400) });
  return new Date(iso).toLocaleDateString(B.locale());
}

function fmtDate(d) {
  if (!d) return '';
  // Une date seule (« 2026-11-24 ») est lue à minuit local ; une date-heure complète (horodatage) est lue telle quelle.
  return new Date(String(d).length > 10 ? d : d + 'T00:00:00').toLocaleDateString(B.locale(), { day: 'numeric', month: 'short' });
}

function fmtSize(n) {
  const en = B.lang === 'en';
  if (n < 1024) return `${n} ${en ? 'B' : 'o'}`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} ${en ? 'KB' : 'Ko'}`;
  const mb = (n / 1024 / 1024).toFixed(1);
  return en ? `${mb} MB` : `${mb.replace('.', ',')} Mo`;
}

function debounce(fn, ms) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

/** Stockage local (préférences de CE poste uniquement) */
const store = {
  get(k, fallback = null) {
    try {
      const v = localStorage.getItem('bivouac:' + k);
      return v === null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(k, v) {
    try { localStorage.setItem('bivouac:' + k, JSON.stringify(v)); } catch { /* ignoré */ }
  }
};

/** Les IA connues. Les couleurs servent aux avatars (pas de logos de marque). */
const PROVIDERS = {
  anthropic: { label: 'Claude', word: 'claude', color: '#D97757' },
  openai: { label: 'ChatGPT', word: 'chatgpt', color: '#10A37F' },
  mistral: { label: 'Mistral', word: 'mistral', color: '#FA6A1E' },
  perplexity: { label: 'Perplexity', word: 'perplexity', color: '#1F8A9A' },
  gemini: { label: 'Gemini', word: 'gemini', color: '#4C7BE8' },
  xai: { label: 'Grok', word: 'grok', color: '#3A3F47' },
  deepseek: { label: 'DeepSeek', word: 'deepseek', color: '#6B5BD6' },
  // IA installée sur le PC de son propriétaire (LM Studio, Ollama…, v0.9.19) : « @locale … » dans l'Atelier
  local: { label: 'IA locale', word: 'locale', color: '#2F6B4F' }
};
/** Toutes les IA d'une personne : par clé API et/ou via son abonnement (connecteur) */
function aisOf(person) {
  const api = person?.ai_providers || [];
  const con = person?.connector_providers || [];
  return [...new Set([...api, ...con])].map((id) => ({ id, api: api.includes(id), connector: con.includes(id) }));
}
/** Surnom donné par son propriétaire à une de ses IA (Paramètres → Mes IA), sinon '' */
function aiNickname(owner, provider) {
  const n = owner?.ai_nicknames?.[provider];
  return typeof n === 'string' ? n.trim().slice(0, 24) : '';
}
/**
 * Nom d'une IA, toujours avec son propriétaire : « Claude d'Apo », « Nova · Claude d'Apo » ;
 * en anglais « Apo's Claude ». Sans propriétaire : « Claude ».
 */
function aiName(provider, owner, { nick = true } = {}) {
  const label = PROVIDERS[provider]?.label || tr('IA');
  const base = owner ? tr('{ai} {de}', { ai: label, de: de(owner.display_name), name: owner.display_name }) : label;
  const n = nick && owner ? aiNickname(owner, provider) : '';
  return n ? `${n} · ${base}` : base;
}
// Numéro de la liste d'outils du connecteur : même valeur que TOOLS_VERSION (supabase/functions/bivouac-mcp/tools.js).
// Une IA qui a chargé une liste plus ancienne (profiles.connector_tools, migration 023) doit actualiser le connecteur.
const CONNECTOR_TOOLS_VERSION = 9;
const CONNECTOR_URL = () => `${(window.BIVOUAC_CONFIG || {}).SUPABASE_URL}/functions/v1/bivouac-mcp`;

/** Statuts dans l'équipe d'un projet */
const ROLE_LABEL = () => ({ owner: tr('Créateur'), admin: tr('Administrateur'), member: tr('Membre'), guest: tr('Invité') });

/** Adresse de la page « Rejoindre » (site public www.bivouac-tech.com = GitHub Pages du dépôt BIVOUAC-CONNECT) : le code suit le # */
const INVITE_PAGE = 'https://www.bivouac-tech.com/rejoindre/';
/** Page publique « Nouveau mot de passe » (lien de l'e-mail « mot de passe oublié ») */
const RESET_PAGE = 'https://www.bivouac-tech.com/mot-de-passe/';
/** Page publique « Adresse confirmée » (lien de l'e-mail de confirmation, quand « Confirm email » est activé) */
const CONFIRM_PAGE = 'https://www.bivouac-tech.com/confirmation/';
/** Page publique « Vérification anti-robot » (19/12) : Cloudflare Turnstile, affichée dans un cadre de l'écran d'inscription */
const CAPTCHA_PAGE = 'https://www.bivouac-tech.com/verif/';
/** Page publique « Demander un accès à la bêta » (v0.9.25) : formulaire de la page Contact, quand l'inscription est sur invitation */
const ACCESS_PAGE = 'https://www.bivouac-tech.com/contact/#acces';
/** Page publique « Partage » (v0.8.82) : télécharge un document partagé par lien ; le jeton suit le # (jamais envoyé au site) */
const SHARE_PAGE = 'https://www.bivouac-tech.com/partage/';

/** Retrouve un code d'invitation (K7QM-4TPX) dans un code tapé à la main ou un lien collé */
function inviteCodeFrom(text) {
  const m = String(text || '').toUpperCase().match(/(?:^|[^A-Z0-9])([A-HJ-NP-Z2-9]{4})-?([A-HJ-NP-Z2-9]{4})(?:$|[^A-Z0-9])/);
  return m ? `${m[1]}-${m[2]}` : String(text || '').trim();
}

const PROVIDER_BY_WORD = Object.fromEntries(Object.entries(PROVIDERS).map(([id, p]) => [p.word, id]));

/** Message d'erreur lisible */
function errText(err) {
  const m = (err?.message || String(err)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  if (/rate limit|security purposes/i.test(m)) return tr('Trop de demandes. Patientez quelques minutes.');
  if (/invalid login credentials/i.test(m)) return tr('E-mail ou mot de passe incorrect.');
  if (/email not confirmed/i.test(m)) return tr('Adresse pas encore confirmée : cliquez sur le lien reçu par e-mail.');
  if (/already registered|already exists/i.test(m)) return tr('Un compte existe déjà avec cet e-mail : connectez-vous.');
  if (/password should be|weak password/i.test(m)) return tr('Mot de passe trop faible : 8 caractères minimum.');
  // Invitations et équipe (codes renvoyés par les fonctions de la base, migration 008)
  const team = {
    'invite:invalide': "Ce code d'invitation n'existe pas. Vérifiez-le, ou demandez une nouvelle invitation.",
    'invite:utilise': 'Cette invitation a déjà servi : elle ne vaut que pour une personne. Demandez-en une nouvelle.',
    'invite:soi': 'C’est votre propre lien : envoyez-le à la personne que vous voulez inviter.',
    'invite:expire': 'Cette invitation a expiré (15 jours). Demandez-en une nouvelle.',
    'invite:annule': 'Cette invitation a été annulée. Demandez-en une nouvelle.',
    'invite:interdit': 'Seuls le créateur et les administrateurs du projet peuvent inviter.',
    'invite:trop': "Trop d'invitations en attente (20). Annulez-en avant d'en créer d'autres.",
    'invite:email_invalide': 'Adresse e-mail invalide.',
    'invite:deja_envoye': 'Une invitation vient déjà de partir vers cette adresse. Patientez 10 minutes avant de la renvoyer.',
    'invite:quota_personne': "Vous avez envoyé 20 invitations par e-mail aujourd'hui. Copiez le lien pour inviter d'autres personnes.",
    'invite:quota_total': "Trop d'invitations par e-mail aujourd'hui sur BIVOUAC-TECH. Copiez le lien pour inviter cette personne.",
    'email:echec': "L'e-mail n'a pas pu partir. Réessayez, ou copiez le lien pour l'envoyer vous-même.",
    'equipe:interdit': "Vous n'avez pas le droit de faire ça dans cette équipe.",
    'reponse:salon': 'On ne peut répondre qu’à un message du même salon.',
    'etape:invalide': 'Cette étape n’existe plus dans le chemin de ce projet. Choisissez-en une autre.',
    'suite:invalide': 'La tâche à attendre n’existe plus dans ce projet. Choisissez-en une autre.',
    'suite:boucle': 'Ces deux tâches s’attendraient l’une l’autre. Choisissez une autre tâche à attendre.',
    'label:long': 'Un label fait 30 caractères au plus.',
    'label:trop': 'Une tâche a 8 labels au plus.',
    'equipe:introuvable': 'Cette personne ne fait plus partie du projet.',
    'dossier:droit': "Ce dossier contient des documents envoyés par d'autres personnes : seuls le Créateur et les Administrateurs peuvent le supprimer avec son contenu.",
    'mineur:referent': "Ce projet n'a pas encore de référent adulte : un membre de moins de 18 ans ne peut le rejoindre que si le Créateur ou un Administrateur est majeur. Demandez au Créateur de nommer un adulte Administrateur.",
    'inscription:conditions': "Acceptez les conditions d'utilisation et la politique de confidentialité.",
    'inscription:age': 'Cochez « Je certifie avoir 15 ans ou plus ».',
    'inscription:parent': "Moins de 15 ans : il faut l'accord de votre parent ou tuteur légal (case à cocher).",
    // Vérification anti-robot de l'inscription (fonction verif-inscription, 19/12)
    'captcha:manquant': "Cochez d'abord la case de vérification anti-robot, juste au-dessus du bouton.",
    'captcha:refuse': 'La vérification anti-robot a échoué ou a expiré. Cochez de nouveau la case, puis réessayez.',
    // Bêta sur invitation (verif-inscription + migration 062)
    'inscription:invitation': 'BIVOUAC-TECH est en bêta sur invitation : il faut un lien d’invitation pour créer un compte. Demandez votre accès sur la page Contact du site, ou demandez un lien à un ami déjà inscrit.',
    'inscription:indisponible': 'Inscription impossible pour l’instant. Réessayez dans quelques minutes.',
    'demande:introuvable': 'Cette demande d’accès n’existe plus.'
  };
  const key = Object.keys(team).find((k) => m.includes(k));
  if (key) return tr(team[key]);
  // Protections anti-abus (migration 030, seuils dans ANTI-ABUS.md) : « limite:<type> — explication »
  const limits = {
    'limite:messages': 'Trop de messages en peu de temps. Patientez une minute avant de réécrire.',
    'limite:notifications': 'Trop de notifications envoyées en peu de temps. Patientez quelques minutes.',
    'limite:demandes_ia': "Trop de demandes aux IA de l'équipe (30 par heure). Patientez un peu.",
    'limite:contenu': "Trop d'ajouts en peu de temps (200 par heure). Patientez un peu.",
    'limite:projets': 'Limite de projets atteinte (10 nouveaux par jour, 50 au total).',
    'limite:salons': 'Ce projet a déjà 50 salons. Supprimez-en un avant d\'en créer un autre.',
    'limite:invitations': "Trop d'invitations créées aujourd'hui (50 par jour). Réessayez demain.",
    'limite:fichiers': "Limite d'envoi de fichiers atteinte (100 par heure, 300 Mo par jour). Réessayez plus tard.",
    'limite:inscriptions': 'Trop d\'inscriptions en ce moment. Réessayez dans une heure.',
    'limite:signalements': "Trop de signalements aujourd'hui (20 par jour). Écrivez directement aux responsables du projet."
  };
  if (m.includes('compte:confirmation')) return tr('Écrivez SUPPRIMER pour confirmer.');
  // Administration et modération (migration 042) : le compte suspendu garde la date donnée par la base
  const susp = m.match(/compte:suspendu — Votre compte est suspendu jusqu'au (.+?) :/);
  if (susp) return tr('Votre compte est suspendu jusqu’au {date} par l’équipe Bivouac : vous pouvez lire, mais pas écrire. La raison est dans Messages.', { date: susp[1] });
  const admin = {
    'compte:banni': 'Ce compte a été fermé par l’équipe Bivouac.',
    'compte:introuvable': 'Ce compte n’existe plus : il a été fermé ou supprimé. Créez un nouveau compte, ou écrivez-nous à contact@bivouac-tech.com.',
    'admin:connecteur': 'Les outils d’administration ne sont pas accessibles par le connecteur des IA.',
    'admin:double-authentification': 'Confirmez votre code de double authentification (demandé tous les 30 jours sur chaque appareil).',
    'admin:raison': 'Écrivez la raison (5 caractères minimum).',
    'admin:dernier': 'Il faut toujours au moins un admin.',
    'admin:pas-membre': 'La personne doit d’abord être membre du projet.',
    'admin:introuvable': 'Introuvable : le contenu ou la personne n’existe plus.',
    'admin:interdit': 'Vous n’avez pas le droit de faire ça.',
    'moderation:interdit': 'Seule l’équipe Bivouac peut masquer ou réafficher un contenu.',
    'veille:trop-tot': 'Une vérification vient d’être lancée. Réessayez dans 2 minutes.'
  };
  const adm = Object.keys(admin).find((k) => m.includes(k));
  if (adm) return tr(admin[adm]);
  const lim = Object.keys(limits).find((k) => m.includes(k));
  if (lim) return tr(limits[lim]);
  if (/database error saving new user/i.test(m)) return tr('Impossible de créer le compte pour le moment. Réessayez dans une heure.');
  if (/expired|invalid.*(otp|token)/i.test(m)) return tr('Code invalide ou expiré. Redemandez un code.');
  if (/Failed to fetch|NetworkError/i.test(m)) return tr('Pas de connexion au serveur. Vérifiez internet et src/config.js.');
  if (/duplicate key.*handle/i.test(m)) return tr('Ce pseudo est déjà pris.');
  if (/violates check constraint.*handle/i.test(m)) return tr('Pseudo : 3 à 30 caractères, minuscules, chiffres ou _ uniquement.');
  return tr(m); // traduit aussi les erreurs connues du processus principal (main.js, ai.js)
}
