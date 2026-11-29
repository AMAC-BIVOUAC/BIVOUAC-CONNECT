// =====================================================================
// Le petit robot de Bivouac, PARTOUT où l'on voit sa tête (Amaury, 29/11) : « Bonjour » d'Aujourd'hui (avec sa main qui
// fait coucou), bouton des demandes d'IA à côté de la cloche (#req-btn), ligne « On vous attend », fenêtre d'une demande.
// La tête reste l'image peinte (assets/robot-tete.webp) ; un calque SVG recouvre l'écran de son visage
// (même couleur que l'écran) et y dessine les expressions : sourire, clin d'œil, yeux en cœur, rire, surprise…
//   - il cligne des yeux de temps en temps et change parfois d'humeur tout seul ;
//   - il réagit quand on le survole (content), quand on le touche (une expression après l'autre),
//     quand on termine une tâche (événement 'task-done') ;
//   - le soir (après 22 h) il a parfois les yeux qui tombent de sommeil.
// Animations coupées (Paramètres → Animations, ou « réduire les animations » du système) : sourire fixe, aucune minuterie.
// Couleurs : jetons --robot-* de styles.css (classes, jamais de couleur dans les attributs).
// =====================================================================

// Coordonnées dans l'image de la tête (235 × 240) : yeux vers x 56 et 117, y 155 ; bouche vers x 84, y 173.
const EYE_L = 56, EYE_R = 117, EYE_Y = 155, MOUTH_X = 85, MOUTH_Y = 174;

const eye = {
  open: (x, dx = 0, dy = 0) => `<rect class="rf-glow" x="${x - 6.5 + dx}" y="${EYE_Y - 11 + dy}" width="13" height="22" rx="6.5"/>`,
  sad: (x, dx = 0, dy = 0, left = true) => `<rect class="rf-glow" x="${x - 6.5}" y="${EYE_Y - 6}" width="13" height="17" rx="6.5"/>`
    + `<path class="rf-line" d="M${x - 9} ${EYE_Y - (left ? 9 : 15)} L${x + 9} ${EYE_Y - (left ? 15 : 9)}"/>`,
  blink: (x) => `<path class="rf-line" d="M${x - 7} ${EYE_Y + 2} h14"/>`,
  happy: (x) => `<path class="rf-line" d="M${x - 8} ${EYE_Y + 4} q8 -12 16 0"/>`,
  sleepy: (x) => `<path class="rf-glow" d="M${x - 7} ${EYE_Y} h14 v3 a7 7 0 0 1 -14 0 z"/>`,
  round: (x) => `<circle class="rf-glow" cx="${x}" cy="${EYE_Y}" r="9"/>`,
  heart: (x) => `<path class="rf-heart" d="M${x} ${EYE_Y + 9} c-7 -5 -10 -8.5 -10 -12 c0 -3 2.3 -5 5 -5 c2.1 0 3.8 1.2 5 3 c1.2 -1.8 2.9 -3 5 -3 c2.7 0 5 2 5 5 c0 3.5 -3 7 -10 12 z"/>`,
  star: (x) => `<path class="rf-glow" d="M${x} ${EYE_Y - 10} l3 6.5 7 .8 -5.2 4.8 1.5 7 -6.3 -3.6 -6.3 3.6 1.5 -7 -5.2 -4.8 7 -.8 z"/>`
};
const mouth = {
  smile: `<path class="rf-line" d="M${MOUTH_X - 10} ${MOUTH_Y - 2} q10 9 20 0"/>`,
  big: `<path class="rf-line" d="M${MOUTH_X - 13} ${MOUTH_Y - 3} q13 13 26 0"/>`,
  open: `<path class="rf-glow" d="M${MOUTH_X - 11} ${MOUTH_Y - 4} h22 q0 13 -11 13 q-11 0 -11 -13 z"/>`,
  o: `<ellipse class="rf-glow" cx="${MOUTH_X}" cy="${MOUTH_Y + 1}" rx="5" ry="6"/>`,
  flat: `<path class="rf-line" d="M${MOUTH_X - 7} ${MOUTH_Y} h14"/>`,
  frown: `<path class="rf-line" d="M${MOUTH_X - 9} ${MOUTH_Y + 4} q9 -8 18 0"/>`,
  side: `<path class="rf-line" d="M${MOUTH_X - 2} ${MOUTH_Y + 1} q6 3 11 -2"/>`,
  tongue: `<path class="rf-line" d="M${MOUTH_X - 10} ${MOUTH_Y - 2} q10 9 20 0"/><path class="rf-heart" d="M${MOUTH_X + 1} ${MOUTH_Y + 2} h7 v3 a3.5 3.5 0 0 1 -7 0 z"/>`
};

// Les expressions : [œil gauche, œil droit, bouche, joues roses ?, regard dx, regard dy]
const FACES = {
  smile: ['open', 'open', 'smile'],
  blink: ['blink', 'blink', 'smile'],
  happy: ['happy', 'happy', 'big', true],
  wink: ['open', 'happy', 'smile', true],
  love: ['heart', 'heart', 'smile', true],
  laugh: ['happy', 'happy', 'open', true],
  wow: ['round', 'round', 'o'],
  star: ['star', 'star', 'big', true],
  silly: ['open', 'happy', 'tongue', true],
  sleepy: ['sleepy', 'sleepy', 'flat'],
  sad: ['sad', 'sad', 'frown'],
  think: ['open', 'open', 'side', false, 6, -5],   // il réfléchit / travaille (regard en haut à droite)
  lookL: ['open', 'open', 'smile', false, -6, 0],  // regarde à gauche
  lookR: ['open', 'open', 'smile', false, 6, 0]    // regarde à droite
};
// Ce que fait un toucher : une expression après l'autre
const TAP_ORDER = ['love', 'laugh', 'wow', 'silly', 'star', 'wink'];
// Ce qu'il fait tout seul de temps en temps (les petites têtes des menus : surtout regarder autour)
const IDLE = ['happy', 'wink', 'smile', 'silly'];
const IDLE_SMALL = ['lookL', 'lookR', 'happy', 'wink'];

function faceSvg(name) {
  const [l, r, m, cheeks, dx = 0, dy = 0] = FACES[name] || FACES.smile;
  return `${eye[l](EYE_L, dx, dy, true)}${eye[r](EYE_R, dx, dy, false)}${mouth[m]}${cheeks ? `<ellipse class="rf-cheek" cx="${EYE_L - 6}" cy="${MOUTH_Y}" rx="7" ry="4"/><ellipse class="rf-cheek" cx="${EYE_R + 8}" cy="${MOUTH_Y}" rx="7" ry="4"/>` : ''}`;
}

/** Le dessin d'une expression (aussi pour les tests) */
B.robotFaceSvg = faceSvg;

/** La tête animable : l'image + le calque du visage (le reste est posé par B.bindRobotHead). Taille : par la classe. */
B.robotHeadHtml = (cls = '') => `<span class="robot-head ${cls}" data-robot>
  <img src="assets/robot-tete.webp" alt="" width="235" height="240" />
  <svg class="robot-face" viewBox="0 0 235 240" aria-hidden="true" focusable="false">
    <rect class="rf-screen" x="40" y="130" width="104" height="62" rx="20"/>
    <g class="rf-expr">${faceSvg('smile')}</g>
  </svg>
</span>`;

/**
 * Donne vie à une tête posée par B.robotHeadHtml. Options :
 *   greet  : clin d'œil à l'arrivée (vrai par défaut) ;
 *   small  : petite tête des menus (regarde autour d'elle plutôt que de faire des grimaces) ;
 *   tap    : enchaîner les expressions au toucher (vrai par défaut ; faux quand le toucher ouvre déjà quelque chose).
 * Renvoie { react(expression, ms), mood(expression), stop() } : les écrans font réagir le robot à ce qui se passe
 * (nouvelle demande, Accepter, Refuser, IA au travail, réussite, erreur…). Tout s'arrête seul quand la tête quitte la page.
 */
B.bindRobotHead = (root, { greet = true, small = false, tap: tapOn = true } = {}) => {
  const head = root?.matches?.('[data-robot]') ? root : root?.querySelector('[data-robot]');
  const none = { react() {}, mood() {}, stop() {} };
  if (!head) return none;
  head._robot?.stop();
  const g = head.querySelector('.rf-expr');
  let mood = 'smile', back = null, tap = 0, stopped = false;
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); if (!stopped && head.isConnected) fn(); else stop(); }, ms); timers.add(t); return t; };
  const moving = () => B.animationsOn() && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const alive = () => !stopped && head.isConnected && moving();
  const seen = () => head.offsetParent !== null && !document.hidden; // pas de minuterie utile pour une tête cachée

  const show = (name) => {
    if (g.dataset.face === name) return;
    g.dataset.face = name;
    g.innerHTML = faceSvg(name);
    if (name !== 'blink' && alive()) { head.classList.remove('rf-pop'); void head.offsetWidth; head.classList.add('rf-pop'); }
  };
  // Une expression pendant un moment, puis retour à l'humeur du moment. Sans animations : seulement les humeurs durables.
  const react = (name, ms = 1600) => {
    if (stopped || !alive()) return;
    show(name);
    if (back) { clearTimeout(back); timers.delete(back); }
    back = later(() => { back = null; show(mood); }, ms);
  };
  // Humeur durable (ex. « il travaille », « content », « triste ») : visible même sans animations (c'est une information)
  const setMood = (name) => {
    mood = FACES[name] ? name : 'smile';
    if (back) { clearTimeout(back); timers.delete(back); back = null; }
    show(mood);
  };
  const night = () => { const h = new Date().getHours(); return h >= 22 || h < 5; };

  // Clignement : toutes les 2,5 à 6 s (deux fois de suite, parfois)
  const blink = () => {
    if (alive() && seen() && !back && g.dataset.face === mood && !['sleepy', 'sad', 'blink'].includes(mood)) {
      show('blink');
      later(() => { show(mood); if (Math.random() < 0.2) later(() => { show('blink'); later(() => show(mood), 120); }, 160); }, 130);
    }
    later(blink, 2500 + Math.random() * 3500);
  };
  // Humeur qui change toute seule : toutes les 9 à 18 s, seulement quand il est de bonne humeur
  const idle = () => {
    if (alive() && seen() && !back && mood === 'smile') {
      const list = small ? IDLE_SMALL : IDLE;
      react(night() && Math.random() < 0.5 ? 'sleepy' : list[Math.floor(Math.random() * list.length)], small ? 1300 : 1800);
    }
    later(idle, 9000 + Math.random() * 9000);
  };

  const onEnter = (e) => { if (e.pointerType === 'mouse' && mood === 'smile') react('happy', 1400); };
  const onDown = () => { if (tapOn) react(TAP_ORDER[tap++ % TAP_ORDER.length], 1800); else react('happy', 1200); };
  head.addEventListener('pointerenter', onEnter);
  head.addEventListener('pointerdown', onDown);
  // Celle du « Bonjour » : la main fait coucou, il fait un clin d'œil (et on peut toucher la main pour qu'elle recommence)
  const hand = head.parentElement?.querySelector('.hello-hand');
  const onHand = () => {
    if (!alive()) return;
    hand.classList.remove('waving'); void hand.offsetWidth; hand.classList.add('waving');
    react('wink', 1800);
  };
  hand?.addEventListener('pointerdown', onHand);
  // Une tâche terminée n'importe où : toutes les têtes visibles se réjouissent
  const offDone = B.on('task-done', () => { if (seen()) react(Math.random() < 0.5 ? 'love' : 'star', 2200); });
  const offAnim = B.on('animations', (on) => { if (!on && !back) show(mood); });

  function stop() {
    if (stopped) return;
    stopped = true;
    timers.forEach(clearTimeout); timers.clear();
    offDone(); offAnim();
    head.removeEventListener('pointerenter', onEnter);
    head.removeEventListener('pointerdown', onDown);
    hand?.removeEventListener('pointerdown', onHand);
  }
  if (moving()) {
    if (greet) later(() => react('wink', 2000), 700);
    later(blink, 2500 + Math.random() * 1500);
    later(idle, 8000 + Math.random() * 4000);
  }
  const api = { react, mood: setMood, stop };
  head._robot = api;
  return api;
};

// ---------------------------------------------------------------------
// La tête du bouton des demandes d'IA (#req-btn, barre du haut) : posée une fois au chargement.
// Une demande arrive → surprise puis content ; une demande traitée → étoiles ; il regarde autour de lui en attendant.
// (Le nombre de demandes est suivi par B.paintRequestBtn dans ui.js, qui appelle B.reqRobotCount.)
// ---------------------------------------------------------------------
{
  const btn = document.getElementById('req-btn');
  const img = btn?.querySelector('img');
  if (img) {
    img.insertAdjacentHTML('afterend', B.robotHeadHtml('req-head'));
    img.remove();
    B.reqRobot = B.bindRobotHead(btn, { greet: false, small: true, tap: false });
    let last = null;
    B.reqRobotCount = (n) => {
      if (last !== null && n > last) { B.reqRobot.react('wow', 1100); setTimeout(() => B.reqRobot.react('happy', 1500), 1100); }
      else if (last !== null && n < last && n > 0) B.reqRobot.react('star', 1800);
      last = n;
    };
  }
}
