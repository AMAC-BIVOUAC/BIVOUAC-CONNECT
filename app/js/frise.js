// =====================================================================
// Le temps des tâches (v0.9.32, 28/12, Apo) : barres de dates de la Liste et vue Frise de « Dates ».
//   Une tâche a une échéance (due_date) et, si on veut, un début (start_date) et une tâche à attendre (after_task), migration 067.
//   Début + échéance = une barre ; une seule des deux dates = un point ; aucune date = rien.
// La Frise (ordinateur seulement) : une ligne par tâche, rangées par étape du chemin ; glisser une barre la déplace, tirer un bord
// change sa date. Les tâches qui attendent celle qu'on déplace sont décalées d'autant qu'il faut, avec « Annuler ».
// =====================================================================

B.Temps = (() => {
  const MS = 864e5;
  const num = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / MS); };
  const iso = (n) => new Date(n * MS).toISOString().slice(0, 10);
  const monday = (n) => n - ((n + 3) % 7); // 1970-01-01 = un jeudi
  const today = () => num(isoDay());

  /** Dates d'une tâche en numéros de jour : { s, e, point } ; null si elle n'a aucune date */
  const planOf = (t) => {
    if (!t.start_date && !t.due_date) return null;
    const s = num(t.start_date || t.due_date), e = num(t.due_date || t.start_date);
    return { s: Math.min(s, e), e, point: !t.start_date || !t.due_date };
  };
  const isLate = (t) => t.status !== 'done' && !!t.due_date && t.due_date < isoDay();
  const stateOf = (t) => (t.status === 'done' ? 'done' : isLate(t) ? 'late' : t.status === 'doing' ? 'doing' : 'todo');
  /** Les dates d'une tâche en toutes lettres (infobulle et lecteurs d'écran) */
  const planText = (t) => {
    const state = tr({ done: 'Terminé', doing: 'En cours', todo: 'À faire', late: 'Date dépassée' }[stateOf(t)]);
    const dates = t.start_date && t.due_date ? tr('du {a} au {b}', { a: fmtDate(t.start_date), b: fmtDate(t.due_date) })
      : t.due_date ? tr('pour le {date}', { date: fmtDate(t.due_date) }) : t.start_date ? tr('à partir du {date}', { date: fmtDate(t.start_date) }) : tr('sans date');
    return `${state}, ${dates}`;
  };

  /** Échelle commune aux barres d'une liste (semaines entières). Une vieille tâche ou une date très lointaine ne l'écrase pas :
   *  6 semaines en arrière et 6 mois en avant au plus, ce qui dépasse est coupé au bord. null si aucune tâche n'a de date. */
  const scale = (tasks, steps = []) => {
    const plans = tasks.map(planOf).filter(Boolean);
    if (!plans.length) return null;
    const T = today();
    const ends = steps.filter((s) => s.due_date && !s.archived_at).map((s) => num(s.due_date));
    const from = monday(Math.max(T - 42, Math.min(T - 7, ...plans.map((p) => p.s))));
    const to = Math.min(T + 182, Math.max(T + 27, ...plans.map((p) => p.e), ...ends));
    return { from, days: Math.ceil((to + 1 - from) / 7) * 7 };
  };
  /** Petite barre de dates d'une tâche, à l'échelle `sc` */
  const mini = (t, sc) => {
    const p = planOf(t);
    const T = today();
    const pc = (n) => Math.max(0, Math.min(100, ((n - sc.from) / sc.days) * 100));
    let bar = '';
    if (p) {
      const st = stateOf(t);
      const end = st === 'late' ? T : p.e + 1;
      const a = pc(p.s), b = pc(end);
      const off = b <= 0 ? 'before' : a >= 100 ? 'after' : '';
      const done = st === 'doing' && !p.point ? Math.max(0, Math.min(100, ((T + 1 - p.s) / (p.e + 1 - p.s)) * 100)) : 0;
      bar = off ? `<i class="m-off ${off}">${icon('chevron', 12)}</i>`
        : `<i class="m-b ${st} ${p.point && st !== 'late' ? 'point' : ''}" style="left:${a}%;width:${b - a}%">${done ? `<u style="width:${done}%"></u>` : ''}</i>`;
    }
    const text = planText(t);
    return `<span class="m" role="img" aria-label="${esc(text)}" title="${esc(text)}"><i class="m-t" style="left:${pc(T + .5)}%"></i>${bar}</span>`;
  };
  /** Dates au-dessus des barres : une graduation toutes les n semaines, et « Aujourd'hui » */
  const axis = (sc, max) => {
    const weeks = sc.days / 7;
    const step = Math.ceil(weeks / max) * 7;
    const ticks = [];
    for (let i = 0; i <= sc.days - Math.max(7, step * .6); i += step) ticks.push(`<small style="left:${(i / sc.days) * 100}%">${esc(fmtDate(iso(sc.from + i)))}</small>`);
    return `<span class="m ax" aria-hidden="true">${ticks.join('')}<b style="left:${((today() + .5 - sc.from) / sc.days) * 100}%">${tr("Aujourd'hui")}</b></span>`;
  };

  /** Tâches à décaler quand `changed` finit plus tard : Map id → { s, e } (celles qui attendent, de proche en proche) */
  const followers = (tasks, id, end) => {
    const out = new Map();
    const push = (from, e, seen) => tasks.filter((t) => t.after_task === from && t.status !== 'done' && !seen.has(t.id)).forEach((t) => {
      const p = out.get(t.id) || planOf(t);
      if (!p) return;
      const by = e + 1 - p.s;
      if (by <= 0) return;
      const moved = { s: p.s + by, e: p.e + by };
      out.set(t.id, moved);
      push(t.id, moved.e, new Set([...seen, t.id]));
    });
    push(id, end, new Set([id]));
    return out;
  };
  /** Dates à enregistrer : seulement celles que la tâche a déjà (un point reste un point) */
  const patchOf = (t, p, both = false) => ({
    ...(t.start_date || both ? { start_date: iso(p.s) } : {}), ...(t.due_date || both ? { due_date: iso(p.e) } : {})
  });

  const LABEL = 178, ROW = 36, TOP = 58;
  /**
   * Dessine la Frise dans `box`. o = { tasks (filtrées), all (toutes, pour les tâches qui attendent), steps, from (jour ISO, un lundi),
   * days, open(t), reload() }. Renvoie { busy() } : vrai pendant qu'on glisse (ne pas redessiner).
   */
  const frise = (box, o) => {
    const W = box.clientWidth, px = (W - LABEL) / o.days, F = num(o.from), T = today();
    const X = (n) => LABEL + (n - F) * px;
    const clampX = (x) => Math.max(LABEL + 2, Math.min(W - 2, x));
    const vis = (t) => { const p = planOf(t); return p && p.s < F + o.days && Math.max(p.e, stateOf(t) === 'late' ? T : 0) >= F; };
    const chrono = (a, b) => { const x = planOf(a), y = planOf(b); return x.s - y.s || x.e - y.e || a.title.localeCompare(b.title); };
    const shown = o.tasks.filter(vis);
    const known = new Set(o.steps.map((s) => s.id));
    const groups = [...o.steps.map((s) => ({ step: s, list: shown.filter((t) => t.step_id === s.id) })),
      { step: null, list: shown.filter((t) => !known.has(t.step_id)) }].filter((g) => g.list.length);
    if (!groups.length) {
      box.innerHTML = `<div class="empty">${icon('calendar', 30)}<p>${tr('Aucune tâche datée sur cette période. Donnez un début ou une échéance à une tâche pour la voir ici.')}</p></div>`;
      return { busy: () => false };
    }
    const ctx = document.createElement('canvas').getContext('2d');
    const cs = getComputedStyle(box);
    ctx.font = `500 13px ${cs.fontFamily}`;
    const byId = new Map(o.all.map((t) => [t.id, t]));
    /** Place d'une barre : { l, w } en pixels ; un point garde de quoi montrer la personne */
    const placeOf = (p, point) => {
      const r = clampX(X(p.e + 1));
      const l = clampX(X(p.s));
      return point && r - l < 26 ? { l: Math.max(LABEL + 2, Math.min(l, W - 28)), w: 26 } : { l, w: Math.max(8, r - l) };
    };
    const pos = new Map();
    let y = TOP, rows = '', bands = '';
    for (const g of groups) {
      const y0 = y;
      y += 10;
      for (const t of g.list.sort(chrono)) {
        const p = planOf(t), st = stateOf(t), { l, w } = placeOf(p, p.point);
        const title = B.taskTitleText(t.title);
        const late = st === 'late' ? Math.max(0, clampX(X(T)) - (l + w)) : 0;
        const tw = ctx.measureText(title).width;
        const inside = !p.point && w > tw + 50;
        const flip = !inside && l + w + late + tw + 24 > W;
        const wait = t.after_task && byId.get(t.after_task);
        const waitP = wait && planOf(wait);
        const clash = !!waitP && t.status !== 'done' && wait.status !== 'done' && p.s <= waitP.e;
        const who = t.assignee_id ? avatar(B.person(t.assignee_id), 20) : t.ai_provider && t.ai_owner && PROVIDERS[t.ai_provider] ? aiAvatar(t.ai_provider, 20, B.person(t.ai_owner)) : '';
        const tip = [title, planText(t), wait ? tr('après « {title} »', { title: B.taskTitleText(wait.title) }) : ''].filter(Boolean).join(' · ');
        const el = st === 'doing' && !p.point ? Math.max(0, Math.min(100, ((T + 1 - p.s) / (p.e + 1 - p.s)) * 100)) : 0;
        pos.set(t.id, { l, r: l + w, y: y + ROW / 2, clash });
        if (late) rows += `<i class="f-late" data-of="${t.id}" style="left:${l + w - 6}px;width:${late + 6}px;top:${y + 4}px"></i>`;
        rows += `<button type="button" class="f-bar ${st} ${p.point ? 'point' : ''}" data-task="${t.id}" title="${esc(tip)}" aria-label="${esc(tip)}" style="left:${l}px;width:${w}px;top:${y + 4}px">
          ${el ? `<b class="f-el" style="width:${el}%"></b>` : ''}<i class="f-grip a" data-edge="s"></i>${who && w >= 26 ? `<span class="f-av">${who}</span>` : ''}
          ${inside ? `<span class="f-t" translate="no">${esc(title)}</span>` : ''}<i class="f-grip b" data-edge="e"></i></button>
          ${inside ? '' : `<span class="f-out" data-of="${t.id}" aria-hidden="true" style="${flip ? `right:${W - l + 6}px;max-width:${l - LABEL - 8}px` : `left:${l + w + late + 6}px;max-width:${W - l - w - late - 8}px`};top:${y + 4}px"><span translate="no">${esc(title)}</span>${st === 'late' ? ` <em>${esc(B.plannedText(t.due_date))}</em>` : ''}</span>`}`;
        y += ROW;
      }
      y += 8;
      const h = Math.max(y - y0, 56); // la place du nom de l'étape sur deux lignes et de sa date
      y = y0 + h;
      const s = g.step, sum = s?.type === 'objective';
      const due = s?.due_date ? num(s.due_date) + 1 : null;
      bands += `<div class="f-band" style="top:${y0}px"></div>
        <div class="f-g ${sum ? 'summit' : ''}" style="top:${y0 + 12}px;width:${LABEL - 26}px"><i class="${s?.done ? 'ok' : ''} ${s ? '' : 'none'}">${s?.done ? icon('check', 12) : sum ? icon('flag', 16) : ''}</i>
          <div><strong ${s ? `translate="no" title="${esc(s.title)}"` : ''}>${s ? esc(s.title) : tr('Sans étape')}</strong>${s?.due_date ? `<small>${sum ? `${tr('Sommet')}, ` : ''}${esc(fmtDate(s.due_date))}</small>` : ''}</div></div>
        ${due && due > F && due <= F + o.days ? `<i class="f-due ${sum ? 'summit' : ''}" style="left:${Math.min(X(due), W - 2)}px;top:${y0}px;height:${h}px"></i>` : ''}`;
    }
    let links = '';
    for (const t of shown) {
      const a = t.after_task && pos.get(t.after_task), b = pos.get(t.id);
      if (!a || !b) continue;
      // Du bas (ou du haut) de la barre attendue, dans l'interligne, jusqu'au début de celle qui suit : jamais sur un titre voisin
      const d = b.y > a.y ? 1 : -1, x0 = a.r - Math.min(8, (a.r - a.l) / 2), bx = Math.min(b.l + 12, (b.l + b.r) / 2), ty = b.y - d * 16;
      links += `<g class="${b.clash ? 'clash' : ''}"><path d="M${x0} ${a.y + d * 14}V${a.y + d * ROW / 2}H${bx}V${ty}"/><path d="M${bx - 3.5} ${ty - d * 4}L${bx} ${ty}L${bx + 3.5} ${ty - d * 4}"/></g>`;
    }
    let head = '';
    for (let i = 0; i < o.days; i++) {
      head += `<i class="f-day ${i % 7 > 4 ? 'weekend' : ''}" data-day="${iso(F + i)}" style="left:${X(F + i)}px;width:${px}px;top:${TOP}px;height:${y - TOP}px"></i>`;
      if (i % 7 === 0 && (T < F + i || T > F + i + 2)) head += `<span class="f-w" style="left:${X(F + i)}px">${esc(fmtDate(iso(F + i)))}</span>`;
    }
    const now = T >= F && T < F + o.days ? `<div class="f-line" style="left:${X(T) + px / 2}px;height:${y - 30}px"><span>${tr("Aujourd'hui")}</span></div>` : '';
    box.innerHTML = `<div class="f-card" style="height:${y + 2}px">${head}${bands}<svg class="f-links" width="${W}" height="${y}" aria-hidden="true">${links}</svg>${rows}${now}<div class="f-tip" role="status" hidden></div></div>
      <div class="f-leg">${[['done', 'Terminé'], ['doing', 'En cours'], ['todo', 'À faire'], ['late', 'Date dépassée']].map(([c, l]) => `<span><i class="${c}"></i>${tr(l)}</span>`).join('')}</div>`;

    // ----- Glisser une barre, tirer un bord (souris et doigt ; au doigt, un geste vertical fait défiler la page) -----
    const card = $('.f-card', box), tip = $('.f-tip', box);
    const bars = new Map($$('.f-bar', card).map((b) => [b.dataset.task, b]));
    let drag = null, swallow = false;
    const preview = () => {
      const { t, edge, p0 } = drag;
      const n = Math.round((drag.x - drag.x0) / px);
      let { s, e } = p0;
      if (edge === 's') s = Math.min(p0.e, p0.s + n);
      else if (edge === 'e') e = Math.max(p0.s, p0.e + n);
      else { s += n; e += n; }
      drag.plan = { s, e };
      drag.push = e > p0.e ? followers(o.all, t.id, e) : new Map();
      const moved = new Map([[t.id, drag.plan], ...drag.push]);
      for (const [id, b] of bars) {
        const p = moved.get(id) || planOf(byId.get(id));
        const pt = planOf(byId.get(id)).point && !(id === t.id && edge && s !== e);
        const r = placeOf(p, pt);
        b.style.left = `${r.l}px`; b.style.width = `${r.w}px`;
        b.classList.toggle('pushed', drag.push.has(id));
        $$(`[data-of="${id}"]`, card).forEach((x) => x.classList.toggle('away', moved.has(id)));
      }
      tip.hidden = false;
      tip.textContent = (s === e ? fmtDate(iso(e)) : tr('du {a} au {b}', { a: fmtDate(iso(s)), b: fmtDate(iso(e)) }))
        + (drag.push.size ? ` · ${tr(drag.push.size > 1 ? '{n} tâches décalées' : '{n} tâche décalée', { n: drag.push.size })}` : '');
      const at = pos.get(t.id);
      tip.style.top = `${Math.max(4, at.y - 48)}px`;
      tip.style.left = `${Math.max(0, Math.min(W - tip.offsetWidth - 4, clampX(X(e + 1)) - tip.offsetWidth / 2))}px`;
    };
    const stop = () => { drag = null; card.classList.remove('dragging'); };
    card.addEventListener('pointerdown', (e) => {
      const b = e.target.closest('.f-bar');
      if (!b || e.button !== 0) return;
      const t = byId.get(b.dataset.task);
      drag = { t, bar: b, id: e.pointerId, edge: e.target.closest('[data-edge]')?.dataset.edge || '', p0: planOf(t), x0: e.clientX, x: e.clientX, on: false };
    });
    card.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (!e.buttons) return stop();
      drag.x = e.clientX;
      if (!drag.on) {
        if (Math.abs(drag.x - drag.x0) < 5) return;
        drag.on = true;
        drag.bar.setPointerCapture(drag.id);
        card.classList.add('dragging');
        drag.bar.classList.add('pull');
      }
      preview();
    });
    card.addEventListener('pointercancel', () => { const was = drag?.on; stop(); if (was) o.reload(); });
    card.addEventListener('pointerup', async () => {
      const d = drag;
      stop();
      if (!d?.on) return;
      swallow = true; setTimeout(() => (swallow = false), 50);
      if (!d.plan || (d.plan.s === d.p0.s && d.plan.e === d.p0.e)) return o.reload();
      const changes = [[d.t, patchOf(d.t, d.plan, !!d.edge && d.plan.s !== d.plan.e)], ...[...d.push].map(([id, p]) => [byId.get(id), patchOf(byId.get(id), p)])];
      const back = changes.map(([t]) => [t, { start_date: t.start_date || null, due_date: t.due_date || null }]);
      const save = async (list) => {
        const res = await Promise.all(list.map(([t, patch]) => B.sb.from('tasks').update(patch).eq('id', t.id)));
        const bad = res.find((x) => x.error);
        if (bad) B.error(bad.error);
        B.loadProjects();
        o.reload();
        return !bad;
      };
      if (!(await save(changes))) return;
      B.toast(d.push.size ? tr(d.push.size > 1 ? 'Dates enregistrées, {n} tâches suivantes décalées.' : 'Dates enregistrées, {n} tâche suivante décalée.', { n: d.push.size }) : tr('Dates enregistrées.'),
        { type: 'success', actions: [[tr('Annuler'), '', () => save(back)]] });
    });
    card.addEventListener('click', (e) => {
      const b = e.target.closest('.f-bar');
      if (b && !swallow) o.open(byId.get(b.dataset.task));
    });
    return { busy: () => !!drag?.on };
  };

  return { num, iso, planOf, planText, isLate, stateOf, scale, mini, axis, followers, frise };
})();
