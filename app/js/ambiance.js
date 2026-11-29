// =====================================================================
// Ambiance d'Aujourd'hui (22/11, Apo ; campement du 29/11, Amaury) : la scène peinte du bivouac en fond de page, de jour
//   ou de nuit selon l'heure (scène : scene.js + assets/campement ; jour ou nuit : B.ambianceMoment, ambiance-scene.js).
//   Son (facultatif, bouton en bas à droite, clic droit = volume), FABRIQUÉ ici par Web Audio (comme sounds.js) : aucun
//   fichier, aucun extrait d'un tiers (droits d'auteur), rien à télécharger. Il suit l'image : le vent souffle quand les
//   rameaux bougent (B.Scene().now().rafale), le feu respire avec ses flammes.
//     Jour : feu, vent dans les feuilles, clapotis du lac, oiseaux (merle, mésange), pic au loin.
//     Nuit : feu plus présent, vent plus doux, clapotis, grillons, hibou, crapaud au bord du lac. Jamais de hibou le jour.
// Règles : purement décoratif (aria-hidden, aucun clic sauf les boutons) ; « Animations » coupé (.no-anim) ou
//   « réduire les animations » : image fixe ; le son se tait en statut Occupé, pendant un vocal, quand l'onglet est
//   caché, sur téléphone et hors de la page Aujourd'hui.
// =====================================================================
(() => {
  // ---------- Le son : fabriqué par Web Audio ----------

  const S = { ctx: null, master: null, sources: [], timers: [], on: false, scene: null };
  /** Une note brève qui glisse de f0 à f1, enveloppe douce ; vib = petit trille (Hz) */
  const tone = (ctx, { f0, f1 = f0, dur, peak, type = 'sine', at = 0, vib = 0, out = S.master }) => {
    const t = ctx.currentTime + 0.01 + at;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    if (vib) {
      const l = ctx.createOscillator(); l.frequency.value = vib;
      const la = ctx.createGain(); la.gain.value = f0 * 0.04;
      l.connect(la).connect(o.frequency); l.start(t); l.stop(t + dur + 0.05);
    }
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + Math.min(0.03, dur / 3)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.05);
  };
  const VOLUME = 0.35; // 100 % du réglage
  /** Réglage du volume (clic droit sur le bouton du son) : 0 à 1, retenu sur ce poste ; 1 = volume prévu */
  const level = () => Math.min(1, Math.max(0, Number(store.get('ambiance:volume', 1)) || 0));
  const rnd = (a, b) => a + Math.random() * (b - a);

  const noise = (ctx, seconds) => {
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  };
  const loop = (ctx, buf, ...chain) => {
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    chain.reduce((a, b) => (a.connect(b), b), src).connect(S.master);
    src.start(); S.sources.push(src);
    return src;
  };
  const filter = (ctx, type, freq, q = 0.7) => {
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; return f;
  };
  const gainNode = (ctx, v) => { const g = ctx.createGain(); g.gain.value = v; return g; };
  const later = (fn, ms) => S.timers.push(setTimeout(fn, ms));
  /** Un oiseau ne chante pas toujours au même endroit : un peu à gauche ou à droite */
  const somewhere = (ctx) => {
    const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (!p) return S.master;
    p.pan.value = rnd(-0.8, 0.8); p.connect(S.master);
    setTimeout(() => p.disconnect(), 4000);
    return p;
  };

  function startSound(moment = 'day') {
    if (S.on) return;
    try { S.ctx ||= new AudioContext(); } catch { return; }
    const ctx = S.ctx;
    const night = moment === 'night';
    ctx.resume?.().catch(() => {});
    S.on = true;
    S.master = gainNode(ctx, 0);
    S.master.connect(ctx.destination);
    S.master.gain.setTargetAtTime(VOLUME * level(), ctx.currentTime, 1.2); // arrive doucement
    const buf = noise(ctx, 3);

    // Feu : un grondement grave qui respire avec les flammes (plus présent la nuit, quand tout se tait)
    const roar = gainNode(ctx, 0.3);
    loop(ctx, buf, filter(ctx, 'lowpass', 380), roar);
    // Vent : souffle large + feuilles (aigu), qui suivent la brise des rameaux de l'image
    const wind = gainNode(ctx, 0.03);
    const windF = filter(ctx, 'bandpass', 480, 0.5);
    loop(ctx, buf, windF, wind);
    const leaves = gainNode(ctx, 0);
    loop(ctx, buf, filter(ctx, 'highpass', 2600), filter(ctx, 'lowpass', 7000), leaves);
    // Lac : clapotis lent et grave, en vagues
    const lake = gainNode(ctx, 0);
    loop(ctx, buf, filter(ctx, 'lowpass', 650, 0.9), filter(ctx, 'highpass', 120), lake);
    const swell = () => {
      if (!S.on) return;
      const t = ctx.currentTime, up = rnd(0.8, 1.8);
      lake.gain.setTargetAtTime(rnd(0.02, 0.045), t, up / 3);
      lake.gain.setTargetAtTime(0.006, t + up, 0.7);
      later(swell, (up + rnd(0.6, 1.8)) * 1000);
    };
    later(swell, 600);
    // Accordé à l'image toutes les 150 ms (si la scène n'est pas prête : un mouvement lent qui lui ressemble)
    const follow = () => {
      if (!S.on) return;
      const t = ctx.currentTime;
      const st = S.scene?.now?.() || { rafale: 0.73 + 0.2 * Math.sin(t / 6), feu: 0.6 + 0.15 * Math.sin(t * 9) };
      const gust = Math.max(0, st.rafale - 0.55);                 // 0 (calme) → ~0.5 (rafale)
      wind.gain.setTargetAtTime((night ? 0.016 : 0.022) + gust * (night ? 0.05 : 0.08), t, 0.5);
      leaves.gain.setTargetAtTime(gust * (night ? 0.025 : 0.05), t, 0.4);
      windF.frequency.setTargetAtTime(360 + gust * 500, t, 0.8);
      roar.gain.setTargetAtTime((night ? 0.3 : 0.2) + (st.feu - 0.6) * 0.5 + rnd(-0.03, 0.03), t, 0.12);
      later(follow, 150);
    };
    follow();

    // Crépitements : petits craquements, parfois en grappe, parfois un « pop » plus fort
    const crack = gainNode(ctx, night ? 1.15 : 0.9); crack.connect(S.master);
    const burst = noise(ctx, 0.2);
    const one = (strong) => {
      const t = ctx.currentTime + 0.01;
      const src = ctx.createBufferSource(); src.buffer = burst;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = strong ? 1.2 : 2;
      f.frequency.value = strong ? rnd(600, 1300) : rnd(1400, 5600);
      const g = ctx.createGain(); const peak = strong ? 0.7 : rnd(0.08, 0.43); const dur = strong ? 0.14 : rnd(0.02, 0.08);
      g.gain.setValueAtTime(peak, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      src.connect(f).connect(g).connect(crack);
      src.start(t, Math.random() * 0.1, dur + 0.02);
    };
    const crackle = () => {
      if (!S.on) return;
      one(Math.random() < 0.06);
      if (Math.random() < 0.22) for (let i = 1; i <= 2 + Math.floor(Math.random() * 3); i++) later(() => S.on && one(false), i * rnd(15, 55));
      later(crackle, rnd(40, 320));
    };
    crackle();

    if (!night) {
      // Merle : phrase flûtée de 3 à 6 notes qui montent et descendent
      const blackbird = () => {
        if (!S.on) return;
        const out = somewhere(ctx), base = rnd(1500, 2300);
        let at = 0;
        for (let i = 0; i < 3 + Math.floor(Math.random() * 4); i++) {
          const f0 = base * rnd(0.85, 1.35), dur = rnd(0.09, 0.22);
          tone(ctx, { f0, f1: f0 * rnd(0.85, 1.2), dur, peak: 0.02, at, vib: Math.random() < 0.4 ? rnd(18, 30) : 0, out });
          at += dur + rnd(0.03, 0.09);
        }
        later(blackbird, rnd(6000, 14000));
      };
      later(blackbird, 1500);
      // Mésange : « ti-tu, ti-tu », deux notes sifflées répétées
      const tit = () => {
        if (!S.on) return;
        const out = somewhere(ctx), hi = rnd(4800, 5600), lo = hi * rnd(0.72, 0.8);
        for (let i = 0; i < 2 + Math.floor(Math.random() * 3); i++) {
          tone(ctx, { f0: hi, dur: 0.07, peak: 0.011, at: i * 0.32, out });
          tone(ctx, { f0: lo, dur: 0.1, peak: 0.011, at: i * 0.32 + 0.12, out });
        }
        later(tit, rnd(9000, 20000));
      };
      later(tit, 5000);
      // Pic au loin : un tambourinage rapide qui ralentit, rarement
      const woodpecker = () => {
        if (!S.on) return;
        const out = somewhere(ctx);
        for (let i = 0; i < 14; i++) tone(ctx, { f0: 900, f1: 500, dur: 0.025, peak: 0.012 * (1 - i / 20), type: 'triangle', at: i * (0.045 + i * 0.002), out });
        later(woodpecker, rnd(30000, 55000));
      };
      later(woodpecker, 18000);
    } else {
      // Grillons : un chœur doux et régulier, de deux côtés
      const cricket = () => {
        if (!S.on) return;
        const out = somewhere(ctx), fq = rnd(4200, 4800);
        for (let i = 0; i < 3; i++) tone(ctx, { f0: fq, dur: 0.035, peak: 0.006, type: 'triangle', at: i * 0.06, out });
        later(cricket, rnd(350, 900));
      };
      cricket(); later(cricket, 200);
      // Hibou (chouette hulotte) : « hou… hou-hou-hououou », de temps en temps
      const owl = () => {
        if (!S.on) return;
        const out = somewhere(ctx);
        tone(ctx, { f0: 420, f1: 380, dur: 0.6, peak: 0.032, out });
        tone(ctx, { f0: 400, f1: 360, dur: 0.25, peak: 0.022, at: 1.6, out });
        tone(ctx, { f0: 410, f1: 340, dur: 1.0, peak: 0.028, at: 2.0, vib: 9, out });
        later(owl, rnd(22000, 45000));
      };
      later(owl, 7000);
      // Crapaud au bord du lac : petites notes graves et rondes, en série
      const toad = () => {
        if (!S.on) return;
        const out = somewhere(ctx), f = rnd(180, 240);
        for (let i = 0; i < 3 + Math.floor(Math.random() * 3); i++) tone(ctx, { f0: f, f1: f * 0.92, dur: 0.12, peak: 0.02, type: 'triangle', at: i * 0.9, out });
        later(toad, rnd(15000, 30000));
      };
      later(toad, 12000);
    }
  }

  function stopSound() {
    if (!S.on) return;
    S.on = false;
    S.timers.forEach(clearTimeout); S.timers = [];
    const ctx = S.ctx, master = S.master, sources = S.sources;
    S.sources = []; S.master = null;
    master.gain.setTargetAtTime(0, ctx.currentTime, 0.2);
    setTimeout(() => { sources.forEach((s) => { try { s.stop(); } catch {} }); master.disconnect(); }, 900);
  }

  // ---------- Montage sur la page Aujourd'hui ----------

  const soundWanted = () => store.get('ambiance:sound', true) !== false;
  const soundAllowed = () => soundWanted() && !document.hidden && B.myStatus?.().state !== 'busy' && !B.voice;

  /**
   * Pose l'ambiance derrière la page (calque fixé sur la zone de la page, sous le contenu) et le bouton du son.
   * Tout est retiré quand on quitte la page (le contenu de la page est remplacé, B.onLeave coupe le son).
   */
  B.mountAmbiance = (view) => {
    const layer = document.createElement('div');
    let moment = B.ambianceMoment();
    layer.className = `amb ${moment}`;
    layer.setAttribute('aria-hidden', 'true');
    view.prepend(layer);
    // Le bouton du son flotte AU-DESSUS du contenu (le calque, lui, est dessous)
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'amb-sound icon-btn';
    view.append(btn);
    // À gauche du son : masquer les « bulles » (cartes et panneaux posés sur la scène) pour ne garder que le décor
    // (23/11, Apo). Retenu sur l'appareil (store 'ambiance:bare').
    const bare = document.createElement('button');
    bare.type = 'button'; bare.className = 'amb-bare-btn icon-btn';
    view.append(bare);
    view.classList.add('has-amb');
    // Le moteur adapte sa cadence sur téléphone et suit la préférence système en direct.
    const still = () => !B.animationsOn();
    // Scène articulée sur les deux formats.
    const fr = (m) => (m === 'night' ? 'nuit' : 'jour');
    const scene = B.Scene(layer, { mode: fr(moment), animated: !still() });
    S.scene = scene; // le son suit l'image (vent, feu)
    const syncMotion = () => scene.setAnimated(!still());

    // Le calque suit exactement la zone de la page (#view), même quand la fenêtre change de taille
    const place = () => {
      const r = view.getBoundingClientRect();
      Object.assign(layer.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${view.clientWidth}px`, height: `${r.height}px` });
      Object.assign(btn.style, { left: `${r.left + view.clientWidth - 60}px`, top: `${r.bottom - 60}px` });
      // Téléphone : pas de bouton du son, celui-ci prend sa place
      const shift = getComputedStyle(btn).display === 'none' ? 60 : 112;
      Object.assign(bare.style, { left: `${r.left + view.clientWidth - shift}px`, top: `${r.bottom - 60}px` });
    };
    place();
    const ro = new ResizeObserver(place); ro.observe(view);
    addEventListener('resize', place);

    const paintBtn = () => {
      const on = soundWanted();
      btn.setAttribute('aria-pressed', String(on));
      const label = (on ? tr("Couper le son d'ambiance") : tr("Activer le son d'ambiance (feu, vent, lac, animaux)")) + ` · ${tr('clic droit ou Maj+F10 : volume')}`;
      btn.title = label; btn.setAttribute('aria-label', label);
      btn.innerHTML = icon(on ? 'volume' : 'volumeoff', 18);
    };
    const sync = () => (soundAllowed() && !B.isPhone?.() ? startSound(moment) : stopSound()); // pas de son sur téléphone
    // Jour ↔ nuit : vérifié chaque minute ; les couleurs passent en fondu (transition CSS), le son change de compagnie
    const clock = setInterval(() => {
      const now = B.ambianceMoment();
      if (now === moment) return;
      moment = now;
      layer.className = `amb ${moment}`;
      scene.setMode(fr(moment)); // toute la scène passe en fondu
      if (S.on) { stopSound(); setTimeout(sync, 950); }
    }, 60000);
    btn.onclick = () => { store.set('ambiance:sound', !soundWanted()); paintBtn(); sync(); };
    // Clic droit : régler le volume (comme pour le vocal)
    btn.oncontextmenu = (e) => {
      e.preventDefault();
      // Au clavier (Maj+F10, touche Menu), l'événement n'a pas de position : le menu s'ouvre au-dessus du bouton
      const r = btn.getBoundingClientRect();
      const kb = !e.clientX && !e.clientY;
      const menu = B.popMenu(kb ? r.left : e.clientX, kb ? r.top : e.clientY, `
        <div class="pop-title">${icon('volume', 15)} ${tr("Son d'ambiance")}</div>
        <label class="pop-label" for="amb-vol">${tr('Volume')}</label>
        <div class="pop-range"><input id="amb-vol" type="range" min="0" max="100" step="5" value="${Math.round(level() * 100)}" /><span></span></div>
        <button class="pop-item" data-reset>${tr('Volume normal (100 %)')}</button>`);
      const range = $('input', menu);
      const show = () => { $('.pop-range span', menu).textContent = `${range.value} %`; };
      range.oninput = () => {
        const v = Number(range.value) / 100;
        store.set('ambiance:volume', v);
        if (v > 0 && !soundWanted()) { store.set('ambiance:sound', true); paintBtn(); sync(); }
        if (S.master) S.master.gain.setTargetAtTime(VOLUME * v, S.ctx.currentTime, 0.08);
        show();
      };
      $('[data-reset]', menu).onclick = () => { range.value = 100; range.oninput(); };
      show();
    };
    paintBtn();

    const paintBare = () => {
      const hidden = store.get('ambiance:bare', false) === true;
      view.classList.toggle('amb-bare', hidden);
      bare.setAttribute('aria-pressed', String(hidden));
      const label = hidden ? tr('Afficher les cartes') : tr('Masquer les cartes pour voir le décor');
      bare.title = label; bare.setAttribute('aria-label', label);
      bare.innerHTML = icon(hidden ? 'eye' : 'eyeoff', 18);
    };
    bare.onclick = () => { store.set('ambiance:bare', !(store.get('ambiance:bare', false) === true)); paintBare(); };
    paintBare();

    // Le navigateur n'autorise le son qu'après un geste : on (re)lance au premier clic ou touche si besoin
    const kick = () => { if (soundAllowed() && !B.isPhone?.()) { stopSound(); startSound(moment); } };
    const onGesture = () => { if (S.ctx?.state === 'running' && S.on) return; kick(); };
    addEventListener('pointerdown', onGesture, { capture: true });
    addEventListener('keydown', onGesture, { capture: true });
    document.addEventListener('visibilitychange', sync);
    const offs = [B.on('status', sync), B.on('voice', sync), B.on('animations', syncMotion)];
    sync();

    B.onLeave(() => {
      stopSound();
      clearInterval(clock);
      ro.disconnect();
      removeEventListener('resize', place);
      removeEventListener('pointerdown', onGesture, { capture: true });
      removeEventListener('keydown', onGesture, { capture: true });
      document.removeEventListener('visibilitychange', sync);
      offs.forEach((off) => off?.());
      view.classList.remove('has-amb', 'amb-bare');
      S.scene = null;
      scene.destroy();
      layer.remove();
      btn.remove();
      bare.remove();
    });
  };
})();
