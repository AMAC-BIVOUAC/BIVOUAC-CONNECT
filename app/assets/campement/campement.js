// =====================================================================
// Campement d'Aujourd'hui : moteur canvas (29/11, Amaury). Transposition fidèle des deux projets Godot :
//   - « large » (ordinateur, image 1536 × 857) : « Bivouac_Dialogue_Long_Godot », dialogue.gd ;
//   - « mobile » (écran en hauteur, image 1080 × 1920) : « Bivouac_Dialogue_Long_Godot_Mobile » (révision 4), dialogue.gd
//     + brise.gdshader (les rameaux ne sont pas des images à part : la brise déforme la peinture elle-même, ici en WebGL).
// Mêmes rythmes pour les deux : boucle de 54 s (3 échanges de 18 s), brise, lac (96 images en fondu), feu (144 poses),
//   halo et cœur du feu, braises, reflets, étoiles qui scintillent la nuit (2 334 points), conversation entre le randonneur
//   (yeux, bouche, respiration) et le robot (expressions, parole). Le mobile a en plus une petite lanterne animée.
// La version est choisie selon la forme de la zone (plus haute que large = mobile) et change si la fenêtre change.
// Jour et nuit ont le même cadrage : on ne charge que les images du moment (l'autre arrive au passage jour ↔ nuit).
// Utilisé par la façade B.Scene (src/js/scene.js) : window.BivouacCampement.mount(conteneur, { mode, animated, debug }).
// Ce fichier est lisible exprès : on peut le retoucher (rythmes en tête).
// =====================================================================
(() => {
  const DIR = new URL('./', document.currentScript.src).href;
  const DUREE = 54, ECHANGE = 18;     // la boucle, et un échange de la conversation
  const STILL_T = 1.0;                // l'instant montré quand les animations sont coupées
  const FPS = 30;                     // cadence visée (24 au téléphone et sur les petits appareils)

  // ---------- Conversation (dialogue.gd) : [début, fin, poses de bouche] ----------
  const TEXTE_H = [
    [0.55, 3.8, [1, 3, 2, 4, 7, 2, 0, 3, 1, 6, 7, 0, 2, 3, 5, 4, 7, 0]],
    [7.65, 10.12, [7, 2, 4, 3, 6, 7, 2, 0, 1, 4, 2, 7, 5, 0]],
    [13.5, 15.02, [1, 6, 3, 2, 4, 0, 7, 2, 5, 0]]
  ];
  const TEXTE_R = [
    [4.2, 7.20, [2, 1, 3, 0, 2, 4, 3, 0, 2, 0]],
    [10.45, 13.26, [2, 4, 1, 0, 3, 2, 4, 0, 2, 0]],
    [15.35, 16.67, [2, 1, 3, 0]]
  ];
  const CLIGNEMENTS = [0.27, 2.35, 4.53, 6.91, 8.84, 11.21, 13.76, 16.05, 17.45];
  const DECALAGES = [0.0, 1.36, -1.04];

  const TAU = Math.PI * 2;
  const fposmod = (a, b) => ((a % b) + b) % b;
  const hasard = (i, j) => fposmod(Math.sin((i + 1.23) * 78.233 + (j + 0.617) * 38.89) * 43758.5453, 1);
  const lerp = (a, b, u) => a + (b - a) * u;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const range = (n) => [...Array(n).keys()];
  const rgba = (r, g, b, a) => `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${clamp(a, 0, 1).toFixed(3)})`;

  // ---------- Chargement (scripts de données et images, une seule fois chacun) ----------
  const scripts = new Map();
  const loadScript = (file) => {
    if (!scripts.has(file)) {
      scripts.set(file, new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = DIR + file;
        s.onload = resolve;
        s.onerror = () => { scripts.delete(file); reject(new Error(`Données du campement introuvables : ${file}`)); };
        document.head.append(s);
      }));
    }
    return scripts.get(file);
  };
  const cache = new Map();
  const loadImg = (path) => {
    if (!cache.has(path)) {
      cache.set(path, new Promise((resolve, reject) => {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => resolve(img);
        img.onerror = () => { cache.delete(path); reject(new Error(`Image du campement introuvable : ${path}`)); };
        img.src = `${DIR}${path}.webp`;
      }));
    }
    return cache.get(path);
  };
  /** { nom: chemin } → { nom: image } */
  const loadAll = async (paths) => {
    const names = Object.keys(paths);
    const imgs = await Promise.all(names.map((n) => loadImg(paths[n])));
    return Object.fromEntries(names.map((n, i) => [n, imgs[i]]));
  };
  // Dessins partagés par les deux versions (copies identiques dans les deux projets Godot)
  const SHARED = ['halo', 'coeur', 'flammes_0', 'flammes_1', 'contact', 'pieds', 'humain_bas', 'humain_haut', 'robot',
    ...range(6).map((i) => `h_yeux_${i}`), ...range(8).map((i) => `h_bouche_${i}`),
    ...range(12).map((i) => `r_expression_${i}`), ...range(6).map((i) => `r_parole_${i}`)];

  // ---------- Les deux versions, décrites de la même façon ----------
  const LAYOUTS = {
    /** Ordinateur : positions écrites en dur dans le dialogue.gd d'origine */
    large: async () => {
      await loadScript('donnees.js');
      const D = window.BivouacCampementData;
      const rive = (y) => {
        let right = 950 - Math.max(y - 545, 0) * 1.76;
        if (y > 586) right = Math.min(right, 884 - (y - 586) * 2.8);
        return [602 + Math.max(y - 545, 0) * 1.37, right];
      };
      return {
        key: 'large', W: 1536, H: 857, focus: { x: 873, y: 600 },
        lac: D.lac, reflets: { haut: 528, bas: 603, rive },
        feu: [816, 572], halo: [705, 635], coeur: [820, 648], braises: [859, 678],
        humain: { ...D.humain, appui: [505, 649], echelle: 0.17, pivot: [961, 973], yeux: [638, 302], bouche: [658, 382], k: 2.5 },
        robot: { ...D.robot, appui: [1241, 642], echelle: 0.14, pivot: [932, 1209], visage: [598, 480], k: 2.5 },
        contacts: [
          { sprite: 'contact', position: [447, 641], echelle: [0.82, 0.59] }, { sprite: 'pieds', position: [529, 725], echelle: [0.78, 0.55] },
          { sprite: 'contact', position: [1183, 634], echelle: [0.82, 0.59] }, { sprite: 'pieds', position: [1146, 663], echelle: [0.78, 0.55] }
        ],
        etoiles: D.etoiles, rameaux: D.rameaux, sprites: true,
        modePaths: (m) => Object.fromEntries([[`fond`, `fond_${m}`], [`lac_0`, `lac_${m}_0`], [`lac_1`, `lac_${m}_1`],
          ...D.rameaux.flatMap((_, i) => [[`rf_${i}`, `branche_${i}_${m}_fond`], [`rp_${i}`, `branche_${i}_${m}_piece`]])])
      };
    },
    /** Téléphone : tout est dans mobile/donnees.js (sources.json du projet mobile) */
    mobile: async () => {
      await loadScript('mobile/donnees.js');
      const D = window.BivouacCampementMobile;
      const along = (pts, y) => { // rive = suite de points [y, x], comme _rive()
        for (let i = 0; i < pts.length - 1; i++) {
          if (y <= pts[i + 1][0]) return lerp(pts[i][1], pts[i + 1][1], clamp((y - pts[i][0]) / (pts[i + 1][0] - pts[i][0]), 0, 1));
        }
        return pts[pts.length - 1][1];
      };
      return {
        key: 'mobile', W: D.viewport[0], H: D.viewport[1], focus: { x: D.viewport[0] / 2, y: D.viewport[1] }, // le bas reste visible
        lac: D.lac, reflets: { haut: D.reflets.haut, bas: D.reflets.bas, rive: (y) => [along(D.reflets.gauche, y), along(D.reflets.droite, y)] },
        feu: D.feu, halo: D.halo, coeur: D.coeur, braises: D.braises,
        humain: { ...D.humain, k: D.humain.echelle_sprite }, robot: { ...D.robot, k: D.robot.echelle_sprite },
        contacts: D.contacts, etoiles: D.etoiles, rameaux: D.rameaux, brise: { zones: D.brise_zones, pivots: D.brise_pivots },
        lanterne: D.lanterne,
        modePaths: (m) => ({ fond: `mobile/fond_${m}`, lac_0: `mobile/lac_${m}_0`, lac_1: `mobile/lac_${m}_1`,
          lanterne: `mobile/lanterne_${m}`, lanterne_grille: `mobile/lanterne_grille_${m}` })
      };
    }
  };

  // ---------- Ce qui change avec le temps (positionner_animation) ----------
  function frameState(temps) {
    const phase = TAU * temps / DUREE;
    const horlogeLac = temps + 0.49 * Math.sin(phase * 2) + 0.25 * Math.sin(phase * 5);
    const lacLecture = fposmod(horlogeLac, 6) * 16;
    const horlogeFeu = temps + 0.16 * Math.sin(phase * 7) + 0.09 * Math.sin(phase * 11);
    const feuPose = Math.floor(horlogeFeu * 24 + 0.00001);
    const pulsation = 0.60 + 0.17 * Math.sin(TAU * temps * 2.5) + 0.16 * Math.cos(TAU * temps * 3.5 + 0.6);
    const tour = Math.floor(temps / ECHANGE) % 3;
    const etape = fposmod(temps, ECHANGE);
    const enveloppe = Math.sin(Math.PI * etape / ECHANGE) ** 2;
    return { temps, lac: Math.floor(lacLecture) % 96, lacMix: fposmod(lacLecture, 1), feu: fposmod(feuPose, 144),
      lanterneFeu: fposmod(feuPose + 48, 144), pulsation, tour, instant: etape + DECALAGES[tour] * enveloppe,
      rafale: 0.73 + 0.18 * Math.sin(9 * phase + 0.31) + 0.13 * Math.sin(4 * phase + 0.4) };
  }

  const lireParole = (timeline, instant) => {
    for (const [a, b, poses] of timeline) {
      if (instant < a || instant >= b) continue;
      return poses[clamp(Math.floor((instant - a) / (b - a) * poses.length), 0, poses.length - 1)];
    }
    return -1;
  };

  function conversation(f) {
    const { temps, instant, tour } = f;
    const repose = 0.55 + 0.45 * Math.sin(TAU * temps / 4.5 + 0.25);
    const air = repose + 0.10 * Math.sin(TAU * temps / 3) + 0.09 * Math.sin(TAU * 13 * temps / DUREE);
    let dit = lireParole(TEXTE_H, instant);
    let yeux = dit >= 0 ? 0 : 1;
    if (instant > 6.85 && instant < 7.57) { dit = fposmod(instant, 0.26) > 0.095 ? 5 : 7; yeux = 3; }
    if (instant > 12.54 && instant < 13.0) yeux = 4;
    if (instant > 16.82 && instant < 17.8) { dit = instant < 17.3 ? 5 : 0; yeux = 3; }
    if (CLIGNEMENTS.some((t) => Math.abs(instant - t) < 0.079)) yeux = 2;

    const robotDit = lireParole(TEXTE_R, instant);
    let expression = 0;
    if (instant >= 1.90 && instant < 4.20) expression = [8, 0, 11][tour];
    else if (instant >= 7.20 && instant < 8.68) expression = 2;
    else if (instant >= 8.68 && instant < 10.45) expression = [11, 8, 0][tour];
    else if (instant >= 13.26 && instant < 15.35) expression = [10, 2, 10][tour];
    else if (instant >= 16.67 && instant < 17.68) expression = 2;
    const cligne = [1.22, 8.41, 13.92, 17.80].some((t) => Math.abs(instant - t) < 0.065);
    const visage = robotDit >= 0 ? `r_parole_${robotDit}` : `r_expression_${cligne ? 1 : expression}`;
    return { torseY: -5.75 * air, torseRot: (0.42 * Math.PI / 180) * (2 * air - 1),
      bouche: `h_bouche_${Math.max(0, dit)}`, yeux: `h_yeux_${yeux}`, visage };
  }

  /** Angle d'un rameau à cet instant (_souffler) */
  function souffler(r, temps) {
    const t = TAU * (temps - r.delay) / DUREE;
    const rafale = 0.73 + 0.18 * Math.sin(9 * t + 0.31) + 0.13 * Math.sin(4 * t + 0.4);
    let osc = 0.78 * Math.sin(6 * t + r.phases[0] * 0.26);
    osc += 0.25 * Math.sin(12 * t + r.phases[1]);
    osc += 0.14 * Math.sin(18 * t + r.phases[0]);
    return (r.amplitude * Math.PI / 180) * osc * rafale;
  }

  // ---------- Brise du téléphone : brise.gdshader, en WebGL (la peinture elle-même se déforme) ----------
  const BRISE_FRAG = `
    precision highp float;
    varying vec2 vUv;
    uniform sampler2D tex;
    uniform vec2 size;
    uniform float limite;
    uniform vec4 zones[10];
    uniform vec4 attaches[10];
    float flexion(float angle, float direction) {
      float signed_bend = angle * direction;
      float gain = mix(0.16, 0.54, smoothstep(-0.025, 0.025, signed_bend));
      float bend = signed_bend * gain;
      return bend * inversesqrt(1.0 + bend * bend / (0.075 * 0.075));
    }
    void main() {
      vec2 point = vUv * size;
      vec2 offset = vec2(0.0);
      if (point.y < limite) {
        for (int i = 0; i < 10; i++) {
          vec2 delta = (point - zones[i].xy) / zones[i].zw;
          float d = length(delta);
          if (d >= 1.0) { continue; }
          float envelope = 1.0 - smoothstep(0.38, 1.0, d);
          vec2 arm = point - attaches[i].xy;
          float direction = attaches[i].w;
          float flex = smoothstep(24.0, 97.0, arm.x * direction);
          float angle = -flexion(attaches[i].z, direction) * direction * envelope * flex;
          float c = cos(angle);
          float s = sin(angle);
          offset += vec2(c * arm.x - s * arm.y, s * arm.x + c * arm.y) - arm;
        }
      }
      gl_FragColor = texture2D(tex, clamp((point + offset) / size, vec2(0.0), vec2(1.0)));
    }`;
  const BRISE_VERT = `
    attribute vec2 pos;
    varying vec2 vUv;
    void main() { vUv = vec2(pos.x * 0.5 + 0.5, 0.5 - pos.y * 0.5); gl_Position = vec4(pos, 0.0, 1.0); }`;

  /** Renvoie { draw(image, angles, largeur, hauteur) → canvas } ou null si WebGL manque (le décor reste alors fixe) */
  function makeBrise(L) {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl', { premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false });
    if (!gl) return null;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null; };
    const vs = sh(gl.VERTEX_SHADER, BRISE_VERT), fs = sh(gl.FRAGMENT_SHADER, BRISE_FRAG);
    if (!vs || !fs) return null;
    const prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'pos');
    gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const u = (n) => gl.getUniformLocation(prog, n);
    gl.uniform2f(u('size'), L.W, L.H);
    gl.uniform1f(u('limite'), 950);
    gl.uniform4fv(u('zones'), new Float32Array(L.brise.zones.flat()));
    const uAtt = u('attaches');
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    let current = null;
    return {
      draw(img, angles, w, h) {
        if (gl.isContextLost()) return null;
        if (img !== current) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img); current = img; }
        if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
        gl.viewport(0, 0, w, h);
        gl.uniform4fv(uAtt, new Float32Array(L.brise.pivots.flatMap((p, i) => [p[0], p[1], angles[i], p[2]])));
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        return c;
      }
    };
  }

  // ---------- Montage ----------
  function mount(root, opts = {}) {
    const canvas = document.createElement('canvas');
    root.append(canvas);
    const ctx = canvas.getContext('2d');
    const small = matchMedia(window.B?.PHONE_QUERY || '(max-width: 760px)').matches || (navigator.hardwareConcurrency || 8) <= 4;
    const fps = small ? 24 : FPS;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    const state = { mode: opts.mode === 'nuit' ? 'nuit' : 'jour', animated: opts.animated !== false, debug: !!opts.debug };
    let shared = null;            // dessins partagés
    let L = null;                 // la version affichée (large ou mobile), avec ses images par moment
    let current = null, previous = null, fadeStart = 0;   // fondu jour ↔ nuit
    let raf = 0, last = 0, visible = true, destroyed = false, switching = null;
    const t0 = performance.now();
    let stillAt = STILL_T;
    let fpsSeen = 0, frames = 0, fpsClock = performance.now();
    const layouts = {};           // versions déjà préparées

    // Étoiles : une couche à part, recalculée ~12 fois par seconde, dessinée par-dessus le lac
    function prepareStars(lay) {
      const list = [];
      for (let i = 0; i < lay.etoiles.length; i += 6) list.push(lay.etoiles.slice(i, i + 6));
      const h = Math.ceil(Math.max(...list.map((p) => p[1]))) + 8;
      const layer = document.createElement('canvas');
      layer.width = lay.W; layer.height = h;
      lay.stars = { list, layer, ctx: layer.getContext('2d'), h, phases: list.map((_, i) => [hasard(i, 2), hasard(i, 3), hasard(i, 4), hasard(i, 5)]), at: -1 };
    }
    function scintiller(temps) {
      const { list, ctx: sctx, h, phases } = L.stars;
      sctx.clearRect(0, 0, L.W, h);
      for (let i = 0; i < list.length; i++) {
        const p = list[i], r = phases[i];
        const etapes = 18 + Math.floor(r[0] * 81);
        const a = temps * etapes / DUREE + r[1] * etapes;
        const seq = Math.floor(a), u = fposmod(a, 1);
        const fluct = lerp(hasard(i, seq % etapes), hasard(i, (seq + 1) % etapes), u * u * (3 - 2 * u));
        const freq = 12 + Math.floor(r[3] * 45);
        const v = Math.sin(TAU * temps * freq / DUREE + r[2] * TAU);
        const intensite = clamp((fluct - 0.51) * 2.18 + v * (0.14 + r[1] * 0.31), -1, 1);
        const force = p[2], x = p[0] + 0.5, y = p[1] + 0.5, rayon = 0.60 + 0.90 * force;
        if (intensite < 0) {
          sctx.fillStyle = rgba(p[3], p[4], p[5], -intensite * (0.82 + 0.16 * force));
          sctx.fillRect(x - rayon, y - rayon, rayon * 2, rayon * 2);
          continue;
        }
        sctx.fillStyle = rgba(0.79 + r[0] * 0.20, 0.89 + r[2] * 0.10, 1, intensite * (0.60 + 0.40 * force));
        sctx.beginPath(); sctx.arc(x, y, rayon, 0, TAU); sctx.fill();
        if (force > 0.73) {
          sctx.fillStyle = rgba(0.51, 0.73, 1, intensite * intensite * 0.26);
          sctx.beginPath(); sctx.arc(x, y, rayon * 1.64, 0, TAU); sctx.fill();
        }
        if (force > 0.82 && intensite > 0.3) {
          const b = intensite - 0.3;
          sctx.lineWidth = 0.71; sctx.strokeStyle = rgba(0.79, 0.91, 1, b * 0.78);
          sctx.beginPath(); sctx.moveTo(x - 3.5, y); sctx.lineTo(x + 3.5, y); sctx.stroke();
          sctx.lineWidth = 0.61; sctx.strokeStyle = rgba(0.79, 0.91, 1, b * 0.68);
          sctx.beginPath(); sctx.moveTo(x, y - 2.7); sctx.lineTo(x, y + 2.7); sctx.stroke();
        }
      }
    }

    const line = (x1, y1, x2, y2, width, r, g, b, a) => {
      if (a <= 0.002) return;
      ctx.lineWidth = width; ctx.strokeStyle = rgba(r, g, b, a);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    };
    const dot = (x, y, r, cr, cg, cb, a) => {
      if (a <= 0.002) return;
      ctx.fillStyle = rgba(cr, cg, cb, a);
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    };

    function reflets(temps) {
      const { haut, bas, rive } = L.reflets;
      ctx.lineCap = 'round';
      for (let i = 0; i < 33; i++) {
        const y = haut + (i * 7) % Math.floor(bas - haut);
        const [left, right] = rive(y);
        const u = fposmod(temps + i * 0.798, 4.5) / 4.5;
        const a = Math.sin(Math.PI * u);
        const x = lerp(left, right - 50, ((i * 19) % 31) / 31) + (u - 0.5) * 14;
        const bout = Math.min(right, x + (17 + (i * 17) % 54) * (0.60 + 0.42 * a));
        line(x, y, bout, y, 0.55 + (i % 4) * 0.18, 0.37, 0.69, 0.88, a * (0.13 + (i % 4) * 0.033));
      }
    }

    function braises(temps) {
      const [bx, by] = L.braises;
      for (let i = 0; i < 30; i++) {
        const phase = hasard(i, 32);
        const duree = DUREE / (24 + i % 13);
        const u = fposmod(temps + phase * duree, duree) / duree;
        const x = bx + hasard(i, 31) * 53 + u * (9 + (i % 5) * 6) + Math.sin(u * 7 + i) * 7 * u;
        const y = by - u * (65 + (i % 5) * 11);
        const ombre = Math.sin(Math.PI * u) ** 1.7 * (0.58 + 0.35 * hasard(i, 17));
        dot(x, y, 0.54 + (i % 6) * 0.18, 1, 0.52 + 0.06 * (i % 5), 0.17, ombre);
        if (i % 5 === 0) line(x - 1, y + 2.9, x, y, 0.74, 1, 0.56, 0.12, ombre * 0.52);
      }
    }

    const scaled = (im, x, y, sx, sy) => ctx.drawImage(im, x, y, im.width * sx, im.height * sy);
    const feuCell = (k) => { const im = shared[`flammes_${Math.floor(k / 72)}`], i = k % 72; return [im, (i % 8) * 142, Math.floor(i / 8) * 132, 142, 132]; };

    /** La scène complète d'un moment (jour ou nuit), dans les coordonnées de l'illustration */
    function drawScene(pack, f, alpha) {
      const I = pack.images, m = pack.mode;
      ctx.globalAlpha = alpha;
      // Fond : au téléphone, la brise déforme la peinture (WebGL) ; sinon l'image telle quelle
      const warped = L.brise && L.briseGL && L.briseGL.draw(I.fond, L.rameaux.map((r) => souffler(r, f.temps)),
        Math.round(L.W * view.k), Math.round(L.H * view.k));
      ctx.drawImage(warped || I.fond, 0, 0, L.W, L.H);
      // Lac : deux images voisines en fondu (taille d'une case lue sur l'atlas : 6 colonnes, 8 lignes)
      const [lx, ly, lw, lh] = L.lac;
      const lacCell = (k) => { const im = I[`lac_${Math.floor(k / 48)}`], i = k % 48, cw = im.width / 6, ch = im.height / 8;
        return [im, (i % 6) * cw, Math.floor(i / 6) * ch, cw, ch]; };
      ctx.drawImage(...lacCell(f.lac), lx, ly, lw, lh);
      ctx.globalAlpha = alpha * f.lacMix;
      ctx.drawImage(...lacCell((f.lac + 1) % 96), lx, ly, lw, lh);
      ctx.globalAlpha = alpha;
      // Ordinateur : arrière-plan des rameaux (ce qu'il y a derrière la branche qui bouge)
      if (L.sprites) L.rameaux.forEach((r, i) => { const v = r[m]; ctx.drawImage(I[`rf_${i}`], v.origine[0], v.origine[1]); });
      if (m === 'nuit') ctx.drawImage(L.stars.layer, 0, 0);
      reflets(f.temps);
      if (L.sprites) L.rameaux.forEach((r, i) => {
        const v = r[m];
        ctx.save();
        ctx.translate(v.pivot[0], v.pivot[1]);
        ctx.rotate(souffler(r, f.temps));
        ctx.drawImage(I[`rp_${i}`], v.origine[0] - v.pivot[0], v.origine[1] - v.pivot[1]);
        ctx.restore();
      });
      const lan = L.lanterne, vib = f.pulsation;
      // Le feu (et la lueur de la lanterne, même calque)
      ctx.globalAlpha = alpha * (0.31 + vib * 0.32);
      ctx.drawImage(shared.halo, L.halo[0], L.halo[1]);
      if (lan) { ctx.globalAlpha = alpha * (0.15 + vib * 0.55) * (m === 'nuit' ? 1 : 0.35); scaled(shared.halo, lan.halo[0], lan.halo[1], ...lan.halo_echelle); }
      ctx.globalAlpha = alpha * (0.41 + vib * 0.48);
      ctx.drawImage(shared.coeur, L.coeur[0], L.coeur[1]);
      ctx.globalAlpha = alpha;
      ctx.drawImage(...feuCell(f.feu), L.feu[0], L.feu[1], 142, 132);
      braises(f.temps);
      ctx.globalAlpha = alpha;
      // La lanterne (téléphone) : ombre, corps, éclat, petite flamme, grille devant
      if (lan) {
        scaled(shared.contact, lan.ombre[0], lan.ombre[1], ...lan.ombre_echelle);
        scaled(I.lanterne, lan.position[0], lan.position[1], ...lan.echelle);
        ctx.globalAlpha = alpha * (0.15 + vib * 0.80);
        scaled(shared.coeur, lan.coeur[0], lan.coeur[1], ...lan.coeur_echelle);
        ctx.globalAlpha = alpha;
      }
      for (const c of L.contacts) scaled(shared[c.sprite], c.position[0], c.position[1], ...c.echelle);
      if (lan) {
        ctx.globalAlpha = alpha * (0.70 + vib * 0.30);
        const [fx, fy] = lan.flamme_echelle;
        ctx.drawImage(...feuCell(f.lanterneFeu), lan.flamme[0], lan.flamme[1], 142 * fx * (0.94 + vib * 0.10), 132 * fy * (0.88 + vib * 0.20));
        ctx.globalAlpha = alpha;
        scaled(I.lanterne_grille, lan.position[0], lan.position[1], ...lan.echelle);
      }
      drawPeople(f);
      ctx.globalAlpha = 1;
    }

    function drawPeople(f) {
      const c = conversation(f);
      const sprite = (name, x, y, k) => { const im = shared[name]; ctx.drawImage(im, x, y, im.width * k, im.height * k); };
      // Le randonneur (dessiné retourné, assis sur la bûche de gauche)
      const h = L.humain, oh = [h.x - h.pivot[0], h.y - h.pivot[1]];
      ctx.save();
      ctx.translate(h.appui[0], h.appui[1]); ctx.scale(-h.echelle, h.echelle);
      sprite('humain_bas', oh[0], oh[1], h.k);
      ctx.translate(0, c.torseY); ctx.rotate(c.torseRot);
      sprite('humain_haut', oh[0], oh[1], h.k);
      sprite(c.yeux, h.yeux[0] - h.pivot[0], h.yeux[1] - h.pivot[1], h.k);
      sprite(c.bouche, h.bouche[0] - h.pivot[0], h.bouche[1] - h.pivot[1], h.k);
      ctx.restore();
      // Le robot (bûche de droite)
      const r = L.robot;
      ctx.save();
      ctx.translate(r.appui[0], r.appui[1]); ctx.scale(r.echelle, r.echelle);
      sprite('robot', r.x - r.pivot[0], r.y - r.pivot[1], r.k);
      sprite(c.visage, r.visage[0] - r.pivot[0], r.visage[1] - r.pivot[1], r.k);
      ctx.restore();
    }

    // ---------- Mise à l'échelle : l'image couvre toute la zone ----------
    // Ordinateur : centrée sur le feu. Téléphone : le bas de l'image (personnages, feu) toujours visible.
    let view = { s: 1, x: 0, y: 0, dpr: 1, k: 1 };
    const wantedLayout = () => ((root.clientHeight || 1) > (root.clientWidth || 1) ? 'mobile' : 'large');
    function resize() {
      if (!L) return;
      if (wantedLayout() !== L.key) { useLayout(wantedLayout()); return; }
      const cw = root.clientWidth || 1, ch = root.clientHeight || 1;
      const dpr = Math.min(window.devicePixelRatio || 1, small ? 1.5 : 2);
      canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
      canvas.style.width = `${cw}px`; canvas.style.height = `${ch}px`;
      const s = Math.max(cw / L.W, ch / L.H);
      view = { s, dpr, k: Math.min(1, s * dpr),
        x: clamp(cw / 2 - L.focus.x * s, cw - L.W * s, 0),
        y: clamp(ch / 2 - L.focus.y * s, ch - L.H * s, 0) };
      render(performance.now());
    }

    function sceneTime(now) {
      return state.animatedNow ? fposmod((now - t0) / 1000, DUREE) : stillAt;
    }

    function render(now) {
      if (!current || !L || destroyed) return;
      const f = frameState(sceneTime(now));
      if (current.mode === 'nuit' || previous?.mode === 'nuit') {
        const st = L.stars;
        if (!state.animatedNow || Math.abs(f.temps - st.at) > 0.08 || f.temps < st.at) { scintiller(f.temps); st.at = f.temps; }
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(view.s * view.dpr, 0, 0, view.s * view.dpr, view.x * view.dpr, view.y * view.dpr);
      ctx.imageSmoothingQuality = 'high';
      drawScene(current, f, 1);
      if (previous) {
        const k = clamp((now - fadeStart) / 1200, 0, 1);
        if (k >= 1) previous = null;
        else drawScene(previous, f, 1 - k);
      }
      if (state.debug) {
        frames++;
        if (now - fpsClock > 1000) { fpsSeen = Math.round(frames * 1000 / (now - fpsClock)); frames = 0; fpsClock = now; }
        ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
        ctx.fillStyle = 'rgba(14,42,59,.78)'; ctx.fillRect(8, 8, 310, 62);
        ctx.fillStyle = '#fff'; ctx.font = '13px Montserrat, sans-serif';
        ctx.fillText(`${L.key} · ${current.mode} · ${fpsSeen} img/s · cible ${fps}`, 16, 28);
        ctx.fillText(`t ${f.temps.toFixed(2)} s · échange ${f.tour + 1}/3 · instant ${f.instant.toFixed(2)}`, 16, 46);
        ctx.fillText(`feu ${f.feu} · lac ${f.lac} · rafale ${f.rafale.toFixed(2)}${L.brise ? (L.briseGL ? ' · brise WebGL' : ' · brise fixe') : ''}`, 16, 64);
      }
    }

    function loop(now) {
      raf = 0;
      if (destroyed) return;
      if (now - last >= 1000 / fps - 2) { last = now; render(now); }
      schedule();
    }
    function schedule() {
      state.animatedNow = state.animated && !reduce.matches;
      const run = (state.animatedNow || previous) && visible && !document.hidden && current;
      if (run && !raf) raf = requestAnimationFrame(loop);
      if (!run && raf) { cancelAnimationFrame(raf); raf = 0; }
    }
    const refresh = () => { schedule(); render(performance.now()); };

    async function prepare(key) {
      layouts[key] ||= LAYOUTS[key]().then((lay) => {
        prepareStars(lay);
        if (lay.brise) lay.briseGL = makeBrise(lay);
        lay.packs = {};
        return lay;
      });
      return layouts[key];
    }
    async function useMode(mode, fade) {
      const lay = L;
      lay.packs[mode] ||= loadAll(lay.modePaths(mode));
      const images = await lay.packs[mode];
      if (destroyed || state.mode !== mode || L !== lay) return;
      if (fade && current && current.mode !== mode) { previous = current; fadeStart = performance.now(); }
      current = { mode, images };
      refresh();
    }
    function useLayout(key) {
      if (switching === key) return switching;
      switching = key;
      return (async () => {
        const lay = await prepare(key);
        lay.packs[state.mode] ||= loadAll(lay.modePaths(state.mode));
        const images = await lay.packs[state.mode];
        if (destroyed || switching !== key) return;
        L = lay; current = { mode: state.mode, images }; previous = null; switching = null;
        resize();
      })();
    }

    const ro = new ResizeObserver(() => resize());
    const io = new IntersectionObserver((entries) => { visible = entries.some((e) => e.isIntersecting); schedule(); });
    const onVis = () => schedule();
    state.animatedNow = state.animated && !reduce.matches;

    const ready = (async () => {
      shared = await loadAll(Object.fromEntries(SHARED.map((n) => [n, n])));
      await useLayout(wantedLayout());
      if (destroyed) return;
      ro.observe(root); io.observe(root);
      document.addEventListener('visibilitychange', onVis);
      reduce.addEventListener('change', refresh);
      resize();
    })();

    return {
      ready,
      setMode(mode) { state.mode = mode === 'nuit' ? 'nuit' : 'jour'; if (current) useMode(state.mode, true); },
      setAnimated(on) {
        if (!on && state.animatedNow) stillAt = sceneTime(performance.now()); // on fige l'instant affiché
        state.animated = !!on; refresh();
      },
      setDebug(on) { state.debug = !!on; render(performance.now()); },
      /** Pour le son d'ambiance : l'instant de la boucle, la force du vent, le feu */
      now() { const f = frameState(sceneTime(performance.now())); return { temps: f.temps, rafale: f.rafale, feu: f.pulsation, mode: state.mode }; },
      /** La version affichée : 'large' (ordinateur) ou 'mobile' (écran en hauteur) */
      get layout() { return L?.key || null; },
      destroy() {
        destroyed = true;
        if (raf) cancelAnimationFrame(raf);
        ro.disconnect(); io.disconnect();
        document.removeEventListener('visibilitychange', onVis);
        reduce.removeEventListener('change', refresh);
        canvas.remove();
      }
    };
  }

  window.BivouacCampement = { mount, DUREE };
})();
