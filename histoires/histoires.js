/* Moteur des vidéos d'histoires de la vitrine (pages-publiques/histoires/).
   Une histoire = une intro, des moments (beats) joués à la suite, et une ceinture d'outils qui se remplit.
   Chaque moment : { cap: phrase en grand, dur: durée (ms), html: ce qui est à l'écran, steps: [[ms, (S) => …], …] }.
   Aucune ressource externe ; tout le texte est écrit ici (pas de contenu venu d'ailleurs). */
(() => {
  const ICON = {
    hash: '<path d="M5 9h14M5 15h14M10 4 8 20M16 4l-2 16"/>',
    head: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    cal: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
    clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
    note: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>',
    belloff: '<path d="M6 16V11a6 6 0 0 1 9.5-4.9M18 11v5l2 2H8M10 20a2 2 0 0 0 4 0M4 4l16 16"/>',
    check: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    file: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
    link: '<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    moon: '<path d="M20 14A8 8 0 1 1 10 4a7 7 0 0 0 10 10z"/>',
    flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    play: '<path d="M7 5v14l12-7z" fill="currentColor" stroke="none"/>',
    pause: '<path d="M7 5h3v14H7zM14 5h3v14h-3z" fill="currentColor" stroke="none"/>',
    replay: '<path d="M4 12a8 8 0 1 0 2.5-5.8M4 4v5h5"/>'
  };
  const icon = (n) => `<span class="ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON[n] || ''}</svg></span>`;
  const av = (p, cls = '') => `<span class="av ${p.c} ${cls}" title="${p.n}">${p.n[0]}</span>`;
  const CURSOR = '<svg viewBox="0 0 24 24"><path d="M4 2.5 19 12l-6.6 1.4L16.2 21l-2.9 1.3-3.7-7.6L4 19.6Z" fill="#FFFFFF" stroke="#12283A" stroke-width="1.4" stroke-linejoin="round"/></svg>';
  const calme = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  function mount(root, story) {
    const beats = [{ cap: '', dur: story.intro.dur || 3200, html: introHtml(story),
      steps: [[100, (S) => S.on('#ik')], [300, (S) => S.on('#ih')], ...story.people.map((_, k) => [800 + k * 220, (S) => S.on('#ip' + k)]),
        [900 + story.people.length * 220, (S) => S.on('#in')], [1500 + story.people.length * 220, (S) => S.on('#is')]] }, ...story.beats];
    const total = beats.reduce((a, b) => a + b.dur, 0);
    root.classList.add('hv');
    root.setAttribute('role', 'region');
    root.setAttribute('aria-label', story.label);
    root.innerHTML = `
      <div class="hv-in">
        <div class="hv-cap" aria-live="polite">${beats.map((b, i) => `<p data-i="${i}">${b.cap}</p>`).join('')}</div>
        <div class="hv-screen">${beats.map((b, i) => `<div class="hv-beat" data-i="${i}"></div>`).join('')}</div>
        <div class="hv-belt" aria-hidden="true"><b>Leurs outils</b><span class="hv-chips">${story.tools.map(([id, label]) => `<span class="hv-chip" data-t="${id}">${label}</span>`).join('')}</span></div>
      </div>
      <div class="hv-cur" aria-hidden="true">${CURSOR}</div>
      <div class="hv-bar" aria-hidden="true"><i></i></div>
      <button class="hv-play" type="button" aria-label="Mettre en pause">${svg('pause')}</button>`;
    const $ = (s) => root.querySelector(s), $$ = (s) => [...root.querySelectorAll(s)];
    const cur = $('.hv-cur'), bar = $('.hv-bar i'), btn = $('.hv-play');
    let timers = [], at = 0, beatI = 0, startAt = 0, playing = false, raf = 0;

    // La ceinture garde les derniers outils visibles : les plus anciens s'effacent s'il n'y a plus la place
    const fitBelt = () => {
      const box = $('.hv-chips');
      if (getComputedStyle(box).flexWrap === 'wrap') { const shown = $$('.hv-chip.on:not(.gone)'); if (shown.length > 4) shown[0].classList.add('gone'); return; }
      for (const c of $$('.hv-chip.on:not(.gone)')) { if (box.scrollWidth <= box.clientWidth) break; c.classList.add('gone'); }
    };
    const clear = () => { timers.forEach(clearTimeout); timers = []; cancelAnimationFrame(raf); };
    const later = (ms, fn) => timers.push(setTimeout(fn, ms));

    // Ce que chaque moment peut faire
    const api = (el, instant) => {
      const q = (s) => (typeof s === 'string' ? el.querySelector(s) : s);
      const S = {
        $: q,
        on: (s, c = 'on') => q(s)?.classList.add(c),
        off: (s, c = 'on') => q(s)?.classList.remove(c),
        all: (s, c = 'on') => el.querySelectorAll(s).forEach((n) => n.classList.add(c)),
        txt: (s, t) => { const n = q(s); if (n) n.textContent = t; },
        html: (s, h) => { const n = q(s); if (n) n.innerHTML = h; },
        width: (s, w) => { const n = q(s); if (n) n.style.width = w; },
        tool: (id) => { const c = root.querySelector(`.hv-chip[data-t="${id}"]`); if (c && !c.classList.contains('on')) { c.classList.add('on'); fitBelt(); if (!instant) { c.classList.add('new'); setTimeout(() => c.classList.remove('new'), 1300); } } },
        type: (s, text, ms = 1600) => {
          const n = q(s); if (!n) return;
          if (instant) { n.textContent = text; return; }
          const chars = [...text], step = Math.max(18, ms / chars.length);
          chars.forEach((ch, i) => later(i * step, () => { n.textContent = chars.slice(0, i + 1).join(''); }));
        },
        move: (s) => {
          if (instant) return;
          const n = q(s); if (!n) return;
          const r = root.getBoundingClientRect(), b = n.getBoundingClientRect();
          cur.classList.add('on');
          cur.style.transform = `translate(${b.left - r.left + b.width * 0.35}px, ${b.top - r.top + b.height * 0.45}px)`;
        },
        click: () => { if (instant) return; cur.classList.add('click'); later(140, () => cur.classList.remove('click')); },
        hideCur: () => cur.classList.remove('on'),
        // Change la phrase du haut en cours de moment
        cap: (h) => {
          const pEl = root.querySelector(`.hv-cap p[data-i="${el.dataset.i}"]`); if (!pEl) return;
          if (instant) { pEl.innerHTML = h; return; }
          pEl.classList.remove('on'); later(260, () => { if (beatI !== Number(el.dataset.i)) return; pEl.innerHTML = h; pEl.classList.add('on'); });
        },
        // Animation libre : fn(t) avec t de 0 à 1 sur ms
        anim: (ms, fn) => {
          if (instant) { fn(1); return; }
          const t0 = performance.now();
          const go = () => { const t = Math.min(1, (performance.now() - t0) / ms); fn(t); if (t < 1 && playing) requestAnimationFrame(go); };
          requestAnimationFrame(go);
        },
        confetti: () => {
          if (instant) return;
          const box = el.querySelector('.confetti'); if (!box) return;
          const colors = ['#F28C28', '#5ECDB5', '#F7E1C0', '#12809A', '#FFFFFF', '#B4560A'];
          box.innerHTML = Array.from({ length: 46 }, (_, i) => `<i style="left:${(i * 37) % 100}%;background:${colors[i % 6]};animation-delay:${(i % 9) * 0.07}s"></i>`).join('');
        }
      };
      return S;
    };

    function showBeat(i, instant) {
      $$('.hv-cap p').forEach((p) => { const k = Number(p.dataset.i); if (k === i) p.innerHTML = beats[i].cap; p.classList.toggle('on', k === i && !!beats[i].cap); });
      $$('.hv-beat').forEach((b) => {
        const on = Number(b.dataset.i) === i;
        if (on) b.innerHTML = beats[i].html;
        b.classList.toggle('on', on);
        if (!on) b.innerHTML = '';
      });
      cur.classList.remove('on');
      const el = root.querySelector(`.hv-beat[data-i="${i}"]`);
      const S = api(el, instant);
      if (instant) beats[i].steps.forEach(([, fn]) => fn(S));
      else beats[i].steps.forEach(([ms, fn]) => later(ms, () => fn(S)));
    }

    function tick() {
      const t = at + (performance.now() - startAt);
      bar.style.width = Math.min(100, (t / total) * 100) + '%';
      raf = requestAnimationFrame(tick);
    }

    function playFrom(i) {
      clear(); playing = true; beatI = i;
      at = beats.slice(0, i).reduce((a, b) => a + b.dur, 0);
      if (i === 0) $$('.hv-chip').forEach((c) => c.classList.remove('on', 'gone'));
      startAt = performance.now(); raf = requestAnimationFrame(tick);
      btn.innerHTML = svg('pause'); btn.setAttribute('aria-label', 'Mettre en pause');
      showBeat(i, false);
      later(beats[i].dur, () => {
        if (i + 1 < beats.length) playFrom(i + 1);
        else { clear(); playing = false; bar.style.width = '100%'; btn.innerHTML = svg('replay'); btn.setAttribute('aria-label', 'Revoir'); root.dispatchEvent(new Event('fin')); later(4000, () => { if (!manual) playFrom(0); }); }
      });
    }
    function pause() {
      clear(); playing = false;
      btn.innerHTML = svg('play'); btn.setAttribute('aria-label', 'Lire');
    }
    let manual = false;
    btn.addEventListener('click', () => {
      manual = true;
      if (playing) pause(); else playFrom(beatI >= beats.length - 1 && !playing && bar.style.width === '100%' ? 0 : beatI);
    });

    // État final, pour « réduire les animations » : le dernier moment, tous les outils
    function still() {
      clear(); playing = false;
      story.tools.forEach(([id]) => root.querySelector(`.hv-chip[data-t="${id}"]`)?.classList.add('on')); fitBelt();
      showBeat(beats.length - 1, true); bar.style.width = '100%';
      btn.innerHTML = svg('play'); btn.setAttribute('aria-label', 'Lire l\'histoire'); beatI = 0;
    }

    if (calme()) { still(); return; }
    if (root.hasAttribute('data-now')) { playFrom(0); return; }
    // Lecture quand la vidéo est à l'écran, pause sinon
    let started = false;
    new IntersectionObserver((es) => es.forEach((e) => {
      if (e.isIntersecting && e.intersectionRatio > 0.45) { if (!playing && !manual) playFrom(started ? beatI : 0); started = true; }
      else if (playing && !manual) pause();
    }), { threshold: [0, 0.45, 1] }).observe(root);
  }


  // ---- Le chemin (dessin d'Apo, 1000 × 424) : commun à toutes les histoires ----
  const PTS = [[10,414],[38,408],[66,404],[94,399],[123,397],[148,385],[172,371],[198,363],[224,354],[251,345],[278,338],[305,332],[333,327],[361,323],[390,322],[418,325],[446,331],[474,336],[501,341],[530,344],[559,343],[588,341],[616,336],[634,330],[642,320],[637,309],[625,303],[604,298],[576,294],[547,290],[526,286],[517,278],[524,271],[544,266],[571,260],[599,256],[627,251],[655,245],[682,239],[709,230],[723,222],[726,214],[719,209],[701,204],[673,200],[644,196],[623,192],[616,185],[620,178],[644,172],[673,169],[702,166],[730,164],[758,161],[775,156],[783,150],[778,145],[760,141],[731,137],[703,133],[691,128],[696,121],[723,116],[745,111],[752,104],[752,97],[759,91],[771,86],[774,80],[765,75],[760,70],[763,63],[773,56],[780,51]];
  const LEN = [0]; for (let i = 1; i < PTS.length; i++) LEN.push(LEN[i - 1] + Math.hypot(PTS[i][0] - PTS[i - 1][0], PTS[i][1] - PTS[i - 1][1]));
  const pointAt = (f) => { const d = f * LEN.at(-1); const i = LEN.findIndex((l) => l >= d); if (i <= 0) return PTS[0]; const k = (d - LEN[i - 1]) / (LEN[i] - LEN[i - 1]); return [PTS[i - 1][0] + k * (PTS[i][0] - PTS[i - 1][0]), PTS[i - 1][1] + k * (PTS[i][1] - PTS[i - 1][1])]; };
  const STEP_AT = [10, 20, 33, 44]; const SIDE = [1, 1, -1, -1];
  const frac = (i) => LEN[i] / LEN.at(-1);

  // c.steps = 4 noms d'étapes ; c.date, c.summit = le sommet. extra = ce qu'on pose par-dessus (toast, carte…)
  function cheminHtml(c, assets, extra = '') {
    const label = (x, y, t, side, k) => { const w = t.length * 8.6 + 18; const lx = side > 0 ? x + 16 : x - 16 - w; return `<g id="l${k}" class="pop"><rect x="${lx}" y="${y - 13}" width="${w}" height="24" rx="6" fill="#FFFFFF" opacity=".93"/><text x="${lx + 9}" y="${y + 4}">${t}</text></g>`; };
    const sw = Math.max(c.summit.length * 8.8, c.date.length * 7.6) + 26;
    return `
    <div class="peak"><div style="position:absolute;left:0;right:0;bottom:0;aspect-ratio:1000/424">
      <img class="bg" src="${assets}scenes/chemin-jour-1000.webp" alt="">
      <svg viewBox="0 0 1000 424" preserveAspectRatio="none">
        <polyline points="${PTS.join(' ')}" fill="none" stroke="#FFFFFF" stroke-width="4" stroke-dasharray="2 9" stroke-linecap="round" opacity=".85"/>
        <polyline id="walk" points="${PTS.join(' ')}" fill="none" stroke="#F28C28" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1"/>
        ${STEP_AT.map((i, k) => `<image id="t${k}" href="${assets}scenes/tente-jour.webp" x="${PTS[i][0] - 24}" y="${PTS[i][1] - 31}" width="48" height="33" style="opacity:0;transition:opacity .45s"/>`).join('')}
        ${STEP_AT.map((i, k) => `<circle id="c${k}" class="zoom" style="transform-box:fill-box;transform-origin:center" cx="${PTS[i][0]}" cy="${PTS[i][1]}" r="8" fill="#FFFFFF" stroke="#B4560A" stroke-width="4"/>`).join('')}
        <g font-family="Montserrat" font-weight="800" font-size="15" fill="#12283A">
          ${STEP_AT.map((i, k) => label(PTS[i][0], PTS[i][1], c.steps[k], SIDE[k], k)).join('')}
          <g id="sum" class="pop"><rect x="${Math.min(796, 992 - sw)}" y="38" width="${sw}" height="46" rx="8" fill="#FFFFFF" opacity=".96"/><text x="${Math.min(796, 992 - sw) + 12}" y="57" font-size="12" fill="#8A4A12">${c.date}</text><text x="${Math.min(796, 992 - sw) + 12}" y="76">${c.summit}</text></g>
        </g>
        <circle id="dot" cx="10" cy="414" r="11" fill="#B4560A" stroke="#FFFFFF" stroke-width="4"/>
      </svg>
      <div class="confetti"></div>
      ${extra}
    </div></div>`;
  }
  // Le premier moment : quelqu'un fixe le sommet, puis les étapes apparaissent (c.team[0] = qui le fixe)
  function cheminBeat(c, assets) {
    const who = c.team || [];
    const card = `<div class="w sumcard pop" id="sc">
      <div class="w-h">${icon('flag')} Fixer le sommet</div>
      <div class="w-b"><span class="muted">Votre objectif final</span><div class="field"><span id="sf"></span><i></i></div>
        <span class="row">${icon('cal')} ${c.date.split('· ')[1].toLowerCase()}</span><span class="btn" id="sb">Fixer le sommet</span></div></div>`;
    const first = who[0] ? who[0].n : 'L\'équipe';
    return { cap: `${first} fixe <em>le sommet.</em>`, dur: 6600, html: cheminHtml(c, assets, card),
      steps: [[200, (S) => S.on('#sc')], [600, (S) => S.type('#sf', c.summit, 1100)], [1900, (S) => S.move('#sb')],
        [2300, (S) => { S.click(); S.off('#sc'); S.hideCur(); S.on('#sum'); S.cap('Puis l\'équipe <em>trace les étapes.</em>'); }],
        ...STEP_AT.map((_, k) => [2900 + k * 600, (S) => { S.on('#c' + k); S.on('#l' + k); if (k === 3) S.tool('chemin'); }])] };
  }
  // Une IA (de l'appli Claude, ChatGPT…) en mode vocal, qui agit dans Bivouac par le connecteur.
  // o = { cap, cap2, app, color, owner, place, ask, acts: [...], reply, side (html), onAct: { k: fn(S) } }
  function voiceBeat(o) {
    const tAsk = Math.min(3800, o.ask.length * 27), t1 = 1000 + tAsk, tRep = t1 + o.acts.length * 850 + 500;
    const me = ia(o.app, o.color, o.owner);
    return { cap: o.cap, dur: tRep + 2600,
      html: `
        <div class="w" style="flex:1;background:#0F1720;color:#E8EEF2">
          <div class="w-h" style="border-color:rgba(255,255,255,.1)">${me} L'app ${o.app} de ${o.owner.n} <small style="color:#8FA5B6">mode vocal</small></div>
          <div class="w-b" style="gap:.6em">
            <div class="vp pop" id="vo" style="background:rgba(255,255,255,.08)"><span class="pl" style="background:${o.color}">${icon('mic')}</span><span class="wave" id="wv">${Array.from({ length: 30 }, (_, i) => `<i style="height:${25 + ((i * 41) % 70)}%;background:#5ECDB5"></i>`).join('')}</span></div>
            <p style="margin:0;font-size:1em;line-height:1.45;font-weight:600"><span id="said"></span></p>
            <div style="display:flex;flex-direction:column;gap:.35em;font-size:.9em">
              ${o.acts.map((t, k) => `<span class="pop" id="k${k}" style="display:flex;align-items:center;gap:.5em;color:#C9D6E0"><span style="color:#5ECDB5">${icon('check')}</span>${t}</span>`).join('')}
            </div>
            <p class="pop" id="rep" style="margin:0;font-size:.95em;line-height:1.4;color:#5ECDB5;font-weight:600">${icon('mic')} ${o.reply}</p>
          </div>
        </div>
        <div class="vside" style="flex:1.05;display:flex;flex-direction:column;gap:.7em;min-width:0">${o.side}</div>`,
      steps: [[300, (S) => { S.on('#vo'); const bars = [...S.$('#wv').children]; S.anim(tAsk + 500, (t) => bars.forEach((b, i) => { b.style.opacity = (Math.sin(i * 1.7 + t * 40) > -.2 && t < 1) ? 1 : .35; })); S.tool('voix'); }],
        [600, (S) => S.type('#said', o.ask, tAsk)],
        ...o.acts.map((_, k) => [t1 + k * 850, (S) => { if (k === 0) { S.cap(o.cap2); S.tool('connecteur'); } S.on('#k' + k); o.onAct?.[k]?.(S); }]),
        [tRep, (S) => S.on('#rep')]] };
  }
  // Une IA s'affiche toujours avec son propriétaire, comme dans l'application
  function ia(name, bg, owner) {
    return `<span class="av" style="background:${bg};position:relative">${name[0]}<span class="av sm ${owner.c}" style="position:absolute;right:-.45em;bottom:-.45em;width:1.15em;height:1.15em;font-size:.55em;border:.15em solid #FFFFFF">${owner.n[0]}</span></span>`;
  }
  // La montée jusqu'au sommet (à placer dans les steps du dernier moment)
  function climb(S, ms = 5200) {
    S.all('.zoom'); S.all('#sum,#l0,#l1,#l2,#l3');
    S.anim(ms, (t) => {
      const e = t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const [x, y] = pointAt(e); const d = S.$('#dot'); d.setAttribute('cx', x); d.setAttribute('cy', y);
      S.$('#walk').style.strokeDashoffset = 1 - e;
      STEP_AT.forEach((i, k) => { if (e >= frac(i)) { S.$(`#t${k}`).style.opacity = 1; S.$(`#c${k}`).style.opacity = 0; } });
    });
  }

  function svg(n) { return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${ICON[n]}</svg>`; }

  function introHtml(s) {
    const a = s.assets || '../../app/assets/';
    return `<div class="intro">
      <img class="ibg" src="${a}scenes/camp-jour-1000.webp" alt="">
      <div class="itx">
        <span class="k pop" id="ik">${s.intro.kicker}</span>
        <h3 class="pop" id="ih">${s.intro.title}</h3>
        <span class="team">${s.people.map((p, k) => `<span class="pin2" id="ip${k}">${av(p)}</span>`).join('')} <span class="pop" id="in">${s.people.map((p) => p.n).join(', ')}</span></span>
        <span class="sum pop" id="is">${icon('flag')} Leur sommet : ${s.intro.summit}</span>
      </div>
    </div>`;
  }

  window.Histoires = { mount, icon, av, ia, cheminHtml, cheminBeat, climb, voiceBeat };
})();
