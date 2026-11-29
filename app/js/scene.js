// Façade de la scène d’Aujourd’hui, partagée entre Electron et la PWA.
// Depuis le 29/11 (Amaury) : le campement du projet Godot « Bivouac_Dialogue_Long_Godot », transposé en canvas dans
// src/assets/campement/campement.js (+ donnees.js, images .webp), et sa version téléphone (projet Godot « …_Mobile »,
// src/assets/campement/mobile/) quand la zone est plus haute que large. Moteur et images ne sont demandés qu’à la première
// visite de l’accueil, et seulement le décor du moment (jour ou nuit) de la version affichée.
(() => {
  const B = window.B = window.B || {};
  const base = new URL('../assets/campement/', document.currentScript.src);
  let pending;

  // Le moteur charge lui-même ses données (version ordinateur ou téléphone) et ses images, selon la forme de la zone.
  function loadEngine() {
    if (window.BivouacCampement) return Promise.resolve(window.BivouacCampement);
    pending ||= new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = new URL('campement.js', base).href;
      script.onload = () => (window.BivouacCampement?.mount ? resolve(window.BivouacCampement) : reject(new Error('Moteur du campement indisponible')));
      script.onerror = () => reject(new Error('Chargement du campement interrompu'));
      document.head.append(script);
    }).catch((error) => { pending = undefined; throw error; });
    return pending;
  }

  B.Scene = (container, opts = {}) => {
    const root = document.createElement('div');
    root.className = 'scn';
    root.setAttribute('aria-hidden', 'true');
    const modeName = (value) => (value === 'nuit' || value === 'night' ? 'nuit' : 'jour');
    const state = { mode: modeName(opts.mode), animated: opts.animated !== false, debug: !!opts.debug };
    root.dataset.mode = state.mode;
    container.append(root);
    let engine;
    let disposed = false;
    const ready = loadEngine().then(async (module) => {
      if (disposed) return false;
      engine = module.mount(root, state);
      await engine.ready;
      if (disposed) return false;
      root.dataset.scene = 'ready';
      return true;
    }).catch((error) => {
      if (!disposed) {
        engine?.destroy();
        engine = null;
        root.dataset.scene = 'poster';
        console.warn('Le campement affiche son illustration de secours.', error);
      }
      return false;
    });
    return {
      el: root,
      ready,
      get mode() { return state.mode; },
      /** Instant de la boucle, force du vent et du feu (pour accorder le son d'ambiance à l'image), ou null */
      now() { return engine?.now?.() || null; },
      setMode(mode) {
        state.mode = modeName(mode);
        root.dataset.mode = state.mode;
        engine?.setMode(state.mode);
      },
      setAnimated(on) {
        state.animated = !!on;
        engine?.setAnimated(state.animated);
      },
      setDebug(on) {
        state.debug = !!on;
        engine?.setDebug(state.debug);
      },
      destroy() {
        disposed = true;
        engine?.destroy();
        root.remove();
      }
    };
  };
})();
