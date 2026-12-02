// =====================================================================
// chargement.js — le logo se dessine pendant le démarrage (v0.9.6, Apo)
//
// Chargé juste après <div id="boot"> (index.html), AVANT le reste de l'app : rien d'autre n'existe encore
// (ni B, ni store, ni tr). On lit donc le stockage local à la main (mêmes clés « bivouac:… » que util.js).
//  - jour ou nuit : même calcul que B.ambianceMoment (ambiance-scene.js), et même réglage forcé 'ambiance:moment' ;
//  - Paramètres → Animations coupées ou « réduire les animations » du système : logo affiché d'un coup ;
//  - window.bivouacBootDone() (appelé par showScreen, app.js) : on laisse le dessin finir, puis fondu et retrait.
// =====================================================================
(function () {
  var boot = document.getElementById('boot');
  if (!boot) return;
  var get = function (k) {
    try { return JSON.parse(localStorage.getItem('bivouac:' + k)); } catch (e) { return null; }
  };

  // Jour ou nuit (lever / coucher approximatifs en France, comme ambiance-scene.js)
  var moment = get('ambiance:moment');
  if (moment !== 'day' && moment !== 'night') {
    var d = new Date();
    var doy = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5);
    var c = Math.cos((2 * Math.PI * (doy - 172)) / 365);
    var h = d.getHours() + d.getMinutes() / 60;
    moment = h >= 7.25 - 1.45 * c && h < 19.45 + 2.45 * c ? 'day' : 'night';
  }
  if (moment === 'night') boot.classList.add('night');

  var calm = get('animations') === false
    || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  if (calm) boot.classList.add('still');
  if (get('lang') === 'en') boot.setAttribute('aria-label', 'Loading BIVOUAC-TECH');

  var DRAW_MS = 1750; // durée du dessin (styles.css, bloc « Chargement ») : l'app attend au plus ce temps-là
  var start = Date.now();
  var done = false;
  var leave = function () {
    boot.classList.add('out');
    setTimeout(function () { if (boot.parentNode) boot.parentNode.removeChild(boot); }, 500);
  };
  window.bivouacBootDone = function () {
    if (done) return;
    done = true;
    boot.classList.add('ready'); // l'app est prête dessous : les clics passent déjà, le dessin finit par-dessus
    setTimeout(leave, calm ? 0 : Math.max(0, DRAW_MS - (Date.now() - start)));
  };
  // Filet de sécurité : jamais coincé derrière le logo si le démarrage échoue sans afficher d'écran
  setTimeout(window.bivouacBootDone, 20000);
})();
