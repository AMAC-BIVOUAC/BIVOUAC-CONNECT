// =====================================================================
// Tâches — vues Tableau (glisser-déposer), Liste, Calendrier et Par personne (vision globale de l'équipe + une carte par membre).
// Le Calendrier (calendar.js) est une vue de cet onglet depuis la refonte, livraison 3 : adresse …/taches/calendrier.
// =====================================================================

const STATUSES = [
  ['todo', 'À faire'],
  ['doing', 'En cours'],
  ['done', 'Terminé']
];

/** Jour local (AAAA-MM-JJ) d'une date et heure, pour afficher la date de création */
const localDay = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Colonnes triables de la Liste : valeur comparée (null = case vide, toujours en bas) */
const SORTS = {
  title: (t) => B.taskTitleText(t.title),
  status: (t) => STATUSES.findIndex((x) => x[0] === t.status),
  who: (t) => (t.assignee_id ? B.person(t.assignee_id)?.display_name || '' : null),
  due: (t) => t.due_date || null,
  created: (t) => t.created_at || null
};

/** « Trier par » du Tableau et de Par personne : choix du menu et texte de chaque sens (croissant, décroissant) */
const BOARD_SORTS = [
  ['title', 'Tâche', 'De A à Z', 'De Z à A'],
  ['priority', 'Priorité', 'Haute d\'abord', 'Basse d\'abord'],
  ['due', 'Échéance', 'La plus proche d\'abord', 'La plus lointaine d\'abord'],
  ['created', 'Date de création', 'La plus ancienne d\'abord', 'La plus récente d\'abord']
];

/** Priorité d'une tâche (migration 061) : « normale » par défaut, rien n'est affiché pour elle */
const PRIORITIES = [
  ['high', 'Haute'],
  ['normal', 'Normale'],
  ['low', 'Basse']
];
SORTS.priority = (t) => ({ high: 0, normal: 1, low: 2 })[t.priority || 'normal'];

/**
 * Étapes du chemin d'un projet (étapes + sommet), pour rattacher une tâche (migration 061).
 * Ordre du chemin : date prévue d'abord, puis création ; le sommet à la fin.
 */
B.loadSteps = async (pid) => {
  const { data, error } = await B.sb.from('items').select('id, project_id, type, title, done, archived_at, due_date, created_at, major')
    .eq('project_id', pid).in('type', ['milestone', 'objective']);
  if (error) { console.warn(error); return []; }
  const rank = (s) => (s.type === 'objective' ? 1 : 0);
  return (data || []).filter((s) => s.project_id === pid && ['milestone', 'objective'].includes(s.type))
    .sort((a, b) => rank(a) - rank(b) || (a.due_date || '9999').localeCompare(b.due_date || '9999') || (a.created_at || '').localeCompare(b.created_at || ''));
};
/** Labels d'une saisie « bug, zone:village » : sans espaces en trop ni doublons (la base nettoie aussi) */
const parseLabels = (text) => {
  const out = [];
  for (const raw of String(text || '').split(',')) {
    const l = raw.trim().replace(/\s+/g, ' ');
    if (l && !out.some((x) => x.toLowerCase() === l.toLowerCase())) out.push(l.slice(0, 30));
  }
  return out.slice(0, 8);
};
/** Petites étiquettes sous le titre : priorité (si pas normale), étape du chemin, labels. Vide si rien. */
B.taskTagsHtml = (t, steps = []) => {
  const prio = t.priority && t.priority !== 'normal' ? `<span class="t-prio ${t.priority}">${tr(t.priority === 'high' ? 'Priorité haute' : 'Priorité basse')}</span>` : '';
  const st = t.step_id ? steps.find((s) => s.id === t.step_id) : null;
  const step = st ? `<span class="t-step" title="${esc(tr('Fait avancer l’étape « {title} »', { title: st.title }))}">${icon('flag', 12)}<span translate="no">${esc(st.title)}</span></span>` : '';
  const labels = (t.labels || []).map((l) => `<button type="button" class="t-label" data-label="${esc(l)}" title="${esc(tr('Voir les tâches « {label} »', { label: l }))}" translate="no">${esc(l)}</button>`).join('');
  return prio || step || labels ? `<span class="t-tags">${prio}${step}${labels}</span>` : '';
};

/** IA qui s'occupe d'une tâche (« Confier à une IA », migration 058) : { provider, owner } ou null */
const taskAi = (t) => (t.ai_provider && t.ai_owner && PROVIDERS[t.ai_provider] ? { provider: t.ai_provider, owner: B.person(t.ai_owner) } : null);
/** Tâche « non attribuée » = ni responsable humain, ni IA (Camp de base, filtre « Sans responsable ») */
B.taskUnassigned = (t) => !t.assignee_id && !taskAi(t);
/** Qui s'occupe de la tâche, en petit : la personne, puis l'IA si la tâche lui est confiée */
const whoIcons = (t, size, { skipMe = false } = {}) => {
  const p = t.assignee_id && !(skipMe && t.assignee_id === B.me.id) ? B.person(t.assignee_id) : null;
  const ai = taskAi(t);
  return (p ? avatar(p, size) : '') + (ai ? `<span class="task-ai" title="${esc(tr('Confiée à {ai}', { ai: aiName(ai.provider, ai.owner) }))}">${aiAvatar(ai.provider, size, ai.owner)}</span>` : '');
};
/** Case de sélection (carrée : on choisit des tâches pour les déplacer ou les supprimer ; terminer = bouton à part) */
const selBox = (t, on) => `<label class="sel"><input type="checkbox" data-sel ${on ? 'checked' : ''} aria-label="${esc(tr('Sélectionner « {title} »', { title: B.taskTitleText(t.title) }))}" />${icon('check', 12)}</label>`;
/** Bouton « Terminer » explicite (pas sur une tâche déjà terminée) */
const finishBtn = (t) => t.status === 'done' ? '' : `<button type="button" class="t-finish" data-finish title="${tr('Terminer la tâche')}" aria-label="${esc(tr('Terminer « {title} »', { title: B.taskTitleText(t.title) }))}">${icon('check', 14)}<span class="t-finish-lbl">${tr('Terminer')}</span></button>`;

/** Fenêtre de création / modification d'une tâche */
B.openTask = (task, after) => {
  const isNew = !task.id;
  const members = B.projectMembers(task.project_id);
  const m = B.modal(`
    <h2>${isNew ? tr('Nouvelle tâche') : tr('Tâche')}</h2>
    <label for="tk-title">${tr('Titre')}</label><input id="tk-title" maxlength="200" value="${esc(task.title || '')}" placeholder="${tr('ex. Finaliser la maquette')}" />
    <label for="tk-desc">${tr('Description')}</label><textarea id="tk-desc" class="long-text" rows="${B.isPhone?.() ? 4 : 10}" maxlength="5000">${esc(task.description || '')}</textarea>
    <div class="form-row">
      <div><label for="tk-who">${tr('Responsable')}</label><select id="tk-who"><option value="">${tr('— Personne —')}</option>
        ${members.map((p) => `<option value="${p.id}" ${p.id === task.assignee_id ? 'selected' : ''}>${esc(p.display_name)}</option>`).join('')}</select></div>
      <div><label for="tk-due">${tr('Échéance')}</label><input id="tk-due" type="date" value="${task.due_date || ''}" /></div>
      <div><label for="tk-status">${tr('Statut')}</label><select id="tk-status">${STATUSES.map(([v, l]) => `<option value="${v}" ${v === (task.status || 'todo') ? 'selected' : ''}>${tr(l)}</option>`).join('')}</select></div>
    </div>
    <div class="form-row">
      <div><label for="tk-step">${tr('Étape du chemin')}</label><select id="tk-step"><option value="">${tr('— Aucune —')}</option></select></div>
      <div class="lvl-adv"><label for="tk-prio">${tr('Priorité')}</label><select id="tk-prio">${PRIORITIES.map(([v, l]) => `<option value="${v}" ${v === (task.priority || 'normal') ? 'selected' : ''}>${tr(l)}</option>`).join('')}</select></div>
    </div>
    <div class="lvl-adv tk-labels-field"><label for="tk-labels">${tr('Labels')}</label>
      <input id="tk-labels" maxlength="260" autocomplete="off" value="${esc((task.labels || []).join(', '))}" placeholder="${tr('ex. bug, zone:village, perf')}" />
      <div class="tk-label-picks" hidden></div></div>
    ${isNew ? '' : `<div class="tk-remind-row"><button type="button" class="btn small" id="tk-remind" aria-expanded="false" aria-controls="tk-remind-box">${icon('bell', 15)} ${tr('Me rappeler')}</button>
      <button type="button" class="btn small" id="tk-agenda" title="${tr('Une copie dans votre agenda (Google, Outlook, iPhone…) : elle ne suit pas les changements faits ici')}">${icon('calendar', 15)} ${tr('Ajouter à mon agenda')}</button></div>
    <div class="tk-remind-box" id="tk-remind-box" hidden>
      <p class="muted small">${tr('Un rappel pour vous seul, dans la cloche, au moment choisi.')}</p>
      <div class="tk-remind-opts" role="group" aria-label="${tr('Me rappeler')}"></div>
      <div class="when-row"><label class="sr-only" for="tk-remind-at">${tr('Ou choisir une date et une heure')}</label>
        <input id="tk-remind-at" type="datetime-local" /><button type="button" class="btn small" id="tk-remind-custom">${tr('Valider')}</button></div>
    </div>
    <div class="tk-reminders" id="tk-reminders" hidden></div>`}
    ${taskAi(task) ? `<div class="tk-ai-line"><span class="lbl">${tr('Confiée à')}</span>${aiAvatar(task.ai_provider, 22, taskAi(task).owner)}<span translate="no">${esc(aiName(task.ai_provider, taskAi(task).owner))}</span><button type="button" class="link" id="tk-ai-off">${tr('Retirer')}</button></div>` : ''}
    <div class="actions">
      ${isNew || !B.canDelete(task.project_id, task.created_by) ? '' : `<button class="btn danger-ghost" id="tk-del">${icon('trash', 15)} ${tr('Supprimer')}</button>`}
      ${isNew ? '' : `<button class="btn" id="tk-ai" title="${tr('Une IA de l’équipe propose un plan ou un premier livrable dans l’Atelier IA')}">${icon('spark', 15)} ${tr('Confier à une IA')}</button>`}
      <span class="spacer"></span>
      <button class="btn" data-close>${tr('Annuler')}</button><button class="btn primary" id="tk-save">${isNew ? tr('Créer') : tr('Enregistrer')}</button>
    </div>`, { wide: true });
  B.growTextarea($('#tk-desc', m));
  $('[data-close]', m).onclick = B.closeModal;
  // Étapes du chemin et labels déjà utilisés dans le projet (lus à l'ouverture : la fenêtre s'affiche sans attendre)
  (async () => {
    const [steps, { data: others }] = await Promise.all([B.loadSteps(task.project_id),
      B.sb.from('tasks').select('labels').eq('project_id', task.project_id)]);
    const sel = $('#tk-step', m);
    if (!sel?.isConnected) return;
    const keep = steps.filter((s) => !s.archived_at || s.id === task.step_id);
    sel.dataset.ready = '1';
    sel.insertAdjacentHTML('beforeend', keep.map((s) => `<option value="${s.id}" ${s.id === task.step_id ? 'selected' : ''}>${esc((s.type === 'objective' ? '⛳ ' : s.done ? '✓ ' : '') + s.title)}</option>`).join(''));
    // Labels déjà utilisés : un clic les ajoute (une seule façon de les écrire pour toute l'équipe)
    const used = [...new Set((others || []).flatMap((x) => x.labels || []))].sort((a, b) => a.localeCompare(b, B.locale()));
    const box = $('.tk-label-picks', m);
    const input = $('#tk-labels', m);
    const paint = () => {
      const mine = parseLabels(input.value).map((l) => l.toLowerCase());
      const rest = used.filter((l) => !mine.includes(l.toLowerCase())).slice(0, 12);
      box.hidden = !rest.length;
      box.innerHTML = rest.map((l) => `<button type="button" class="t-label" data-add="${esc(l)}" translate="no">+ ${esc(l)}</button>`).join('');
    };
    box.onclick = (e) => {
      const b = e.target.closest('[data-add]');
      if (!b) return;
      input.value = parseLabels(`${input.value},${b.dataset.add}`).join(', ');
      paint();
    };
    input.addEventListener('input', paint);
    paint();
  })();
  let dropAi = false;
  $('#tk-ai-off', m)?.addEventListener('click', (e) => { dropAi = true; e.currentTarget.closest('.tk-ai-line').remove(); });
  // Mes rappels de cette tâche (pour moi seulement, v0.9.16) : « Rappel prévu … · Annuler »
  const paintReminders = async () => {
    const box = $('#tk-reminders', m);
    if (!box) return;
    const list = await B.taskReminders(task);
    if (!box.isConnected) return;
    box.hidden = !list.length;
    box.innerHTML = list.map((r) => `<div class="tk-remind">${icon('bell', 15)}<span>${esc(tr('Rappel prévu {when}', { when: B.whenText(r.remind_at) }))}</span>
      <button type="button" class="link" data-unremind="${r.id}">${tr('Annuler')}</button></div>`).join('');
    paintIcons(box);
  };
  if (!isNew) paintReminders();
  // « Me rappeler » : les choix s'ouvrent DANS la fenêtre (une seule fenêtre à la fois : on ne perd pas ce qui est en cours d'écriture)
  const remindAt = async (when) => {
    if (!(when > new Date())) return B.toast(tr('Choisissez un moment dans le futur.'), { type: 'error' });
    if (!(await B.remindTask(task, when))) return;
    $('#tk-remind-box', m).hidden = true;
    $('#tk-remind', m).setAttribute('aria-expanded', 'false');
    paintReminders();
  };
  $('#tk-remind', m)?.addEventListener('click', (e) => {
    const box = $('#tk-remind-box', m);
    const open = box.hidden;
    box.hidden = !open;
    e.currentTarget.setAttribute('aria-expanded', String(open));
    if (!open) return;
    const due = $('#tk-due', m).value || null; // l'échéance affichée, même pas encore enregistrée
    const choices = B.dayChoices(due);
    const opts = $('.tk-remind-opts', box);
    opts.innerHTML = choices.map(([label, d, star], i) => `<button type="button" class="btn small ${star ? 'teal' : ''}" data-when="${i}" title="${esc(B.whenText(d))}">${esc(label)}</button>`).join('');
    opts.onclick = (ev) => { const b = ev.target.closest('[data-when]'); if (b) remindAt(choices[Number(b.dataset.when)][1]); };
    const local = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    const inp = $('#tk-remind-at', box);
    inp.min = local(new Date(Date.now() + 120000));
    if (!inp.value) inp.value = local(choices.find(([, , s2]) => !s2)[1]);
  });
  // « Ajouter à mon agenda » : avec le titre et l'échéance affichés (même pas encore enregistrés), journée entière
  $('#tk-agenda', m)?.addEventListener('click', () => {
    const day = $('#tk-due', m).value;
    if (!day) return B.toast(tr('Donnez d’abord une échéance à la tâche.'), { type: 'error' });
    B.addToAgenda({ uid: `tache-${task.id}`, title: $('#tk-title', m).value.trim() || task.title, description: $('#tk-desc', m).value.trim(), day, link: B.taskLink(task) });
  });
  $('#tk-remind-custom', m)?.addEventListener('click', () => { const v = $('#tk-remind-at', m).value; remindAt(v ? new Date(v) : null); });
  $('#tk-reminders', m)?.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-unremind]');
    if (!b) return;
    const { error } = await B.sb.from('reminders').delete().eq('id', b.dataset.unremind);
    if (error) return B.error(error);
    B.toast(tr('Rappel annulé.'));
    paintReminders();
  });
  $('#tk-ai', m)?.addEventListener('click', () => { const p = B.project(task.project_id); B.closeModal(); if (p) B.entrust(p, { task }); });
  $('#tk-save', m).onclick = async () => {
    const title = $('#tk-title', m).value.trim();
    if (!title) return;
    const assignee = $('#tk-who', m).value || null;
    const row = {
      project_id: task.project_id,
      title,
      description: $('#tk-desc', m).value.trim() || null,
      assignee_id: assignee,
      due_date: $('#tk-due', m).value || null,
      status: $('#tk-status', m).value,
      // étapes pas encore lues (enregistrement très rapide) : on garde celle de la tâche
      step_id: $('#tk-step', m).dataset.ready ? ($('#tk-step', m).value || null) : (task.step_id || null),
      priority: $('#tk-prio', m).value || 'normal',
      labels: parseLabels($('#tk-labels', m).value),
      ...(dropAi ? { ai_provider: null, ai_owner: null } : {})
    };
    const q = isNew ? B.sb.from('tasks').insert(row) : B.sb.from('tasks').update(row).eq('id', task.id);
    const { error } = await q;
    if (error) return B.error(error);
    if (assignee && (isNew || assignee !== task.assignee_id)) {
      B.notify(assignee, { projectId: task.project_id, type: 'task', text: tr("{who} t'a confié la tâche « {title} » ({project})", { who: B.me.display_name, title, project: B.project(task.project_id)?.name }), link: `#/p/${task.project_id}/taches` });
    }
    B.closeModal();
    B.loadProjects();
    after?.();
  };
  $('#tk-del', m)?.addEventListener('click', async () => {
    if (!(await B.confirm(tr('Supprimer la tâche « {title} » ?', { title: task.title }), tr('Supprimer')))) return;
    try { await B.deleteRow('tasks', task.id); } catch (err) { return B.error(err); }
    B.loadProjects();
    after?.();
  });
};

/**
 * Ouvre l'onglet Tâches d'un projet avec un filtre de personne (réglage de ce poste, comme le filtre par personne) :
 * who = mon id (« Mes tâches »), '' (toute l'équipe) ou 'none' (sans responsable). Options : hideDone = masquer les
 * terminées (« encore à faire », Camp de base, Apo 29/11) ; go = false pour seulement poser les réglages (lien déjà suivi).
 */
B.tasksInProject = (pid, who, { hideDone = null, go = true } = {}) => {
  store.set(`tasks-who:${pid}`, who);
  if (hideDone !== null) store.set(`tasks-hide-done:${pid}`, hideDone);
  const key = tasksViewKey(pid);
  if (['people', 'calendar'].includes(store.get(key, ''))) store.set(key, B.isPhone() ? 'list' : 'kanban'); // ces vues n'ont pas de filtre
  if (go) location.hash = `#/p/${pid}/taches`;
};
/** « Mes tâches » (Camp de base) : l'onglet Tâches, filtré sur moi */
B.myTasksInProject = (pid) => B.tasksInProject(pid, B.me.id);

/** Dernière vue de Tâches choisie (Tableau, Liste, Calendrier, Par personne), retenue PAR PROJET sur ce poste
 *  (téléphone à part : la Liste y est la vue par défaut). Avant le 25/11 : un seul réglage pour tous les projets,
 *  repris comme valeur de départ ; le Calendrier n'était pas retenu. */
const tasksViewKey = (pid) => `${B.isPhone() ? 'tasks-view-phone' : 'tasks-view'}:${pid}`;
const tasksViewOf = (pid) => {
  const v = store.get(tasksViewKey(pid), null) ?? store.get(B.isPhone() ? 'tasks-view-phone' : 'tasks-view', B.isPhone() ? 'list' : 'kanban');
  // Mode « Je débute » : Calendrier et Par personne sont des vues avancées (l'adresse …/taches/calendrier marche toujours)
  return B.isBeginner() && ['calendar', 'people'].includes(v) ? (B.isPhone() ? 'list' : 'kanban') : v;
};

B.pages.tasks = async (el, p, sub) => {
  // Quatre vues : Tableau · Liste · Calendrier · Par personne. Le Calendrier a sa propre adresse
  // (…/taches/calendrier) : il vit dans calendar.js et s'abonne à d'autres tables.
  const onCalendar = sub === 'calendrier';
  // …/taches/t-<id> : ouvre cette tâche (lien d'un rappel, v0.9.16), puis l'adresse redevient …/taches
  const openId = sub?.startsWith('t-') ? sub.slice(2) : null;
  if (openId) history.replaceState(null, '', `#/p/${p.id}/taches`);
  // Téléphone : la Liste par défaut (les colonnes du Tableau s'empilent et deviennent très longues)
  const phone = B.isPhone();
  const viewKey = tasksViewKey(p.id);
  // Onglet Tâches ouvert sur la dernière vue de CE projet, Calendrier compris (il a sa propre adresse)
  if (!onCalendar && !openId && tasksViewOf(p.id) === 'calendar') return location.replace(`#/p/${p.id}/taches/calendrier`);
  if (onCalendar) store.set(viewKey, 'calendar');
  let view = onCalendar ? 'calendar' : tasksViewOf(p.id);
  if (openId && view === 'calendar') view = phone ? 'list' : 'kanban'; // la tâche s'ouvre sur une vue de la liste
  if (!['list', 'people', 'calendar'].includes(view)) view = 'kanban';
  let tasks = [];
  let steps = []; // étapes du chemin, pour afficher celle de chaque tâche (migration 061)
  // Filtre par label (clic sur un label d'une tâche), réglage de ce poste, par projet
  let label = store.get(`tasks-label:${p.id}`, '');
  // Tâches sélectionnées (cases carrées) : Déplacer vers… / Supprimer, en une fois. Gardées en changeant de vue.
  const selected = new Set();
  // Filtre par personne (réglage de ce poste, par projet) : '' = tout le monde, 'none' = sans responsable
  let who = store.get(`tasks-who:${p.id}`, '');
  if (who && who !== 'none' && !B.projectMembers(p.id).some((m) => m.id === who)) who = '';
  // « Masquer terminées » (Tableau, Liste, Par personne) et tri de la Liste : réglages de ce poste, par projet
  let hideDone = store.get(`tasks-hide-done:${p.id}`, true) !== false; // masquées par défaut (audit d'épuration, 09/12)
  let sort = store.get(`tasks-sort:${p.id}`, null);
  if (!sort || !SORTS[sort.col] || !['asc', 'desc'].includes(sort.dir)) sort = null;
  // « Trier par » du Tableau et de Par personne (un seul réglage pour les deux vues), à l'intérieur de chaque colonne / personne
  let boardSort = store.get(`tasks-board-sort:${p.id}`, null);
  if (!boardSort || !BOARD_SORTS.some(([c]) => c === boardSort.col) || !['asc', 'desc'].includes(boardSort.dir)) boardSort = null;

  el.innerHTML = `
    <div class="tasks">
      <div class="tasks-head">
        <h2 class="sr-only">${esc(p.name)}</h2>
        <button class="btn small sort-btn lvl-adv" id="sort-btn" aria-haspopup="menu" aria-expanded="false"></button>
        <button class="btn small hide-done-btn" id="hide-done" aria-pressed="false"></button>
        <div class="seg">
          <button data-v="kanban">${icon('kanban', 15)} ${tr('Tableau')}</button>
          <button data-v="list">${icon('list', 15)} ${tr('Liste')}</button>
          <button data-v="calendar" class="lvl-adv">${icon('calendar', 15)} ${tr('Calendrier')}</button>
          <button data-v="people" class="lvl-adv">${icon('users', 15)} ${tr('Par personne')}</button>
        </div>
        <button class="btn primary small" id="new-task">${icon('plus', 15)} ${tr('Tâche')}</button>
        <div class="tasks-phone-bar">
          <label class="sr-only" for="view-select">${tr('Vue')}</label>
          <select id="view-select" class="pill-select">
            <option value="list">${tr('Liste')}</option><option value="kanban">${tr('Tableau')}</option>
            ${B.isBeginner() ? '' : `<option value="calendar">${tr('Calendrier')}</option><option value="people">${tr('Par personne')}</option>`}
          </select>
          <button class="btn small pill" id="who-toggle" aria-expanded="false">${icon('filter', 15)} <span id="who-label">${tr('Tout le monde')}</span></button>
        </div>
      </div>
      <div class="who-filter" role="group" aria-label="${tr('Filtrer par personne')}"></div>
      <div class="label-filter" hidden></div>
      <div class="bulk-bar" role="toolbar" aria-label="${tr('Tâches sélectionnées')}" hidden></div>
      <div class="tasks-body"></div>
      <button class="fab" id="fab-task">${icon('plus', 20)} ${tr('Tâche')}</button>
    </div>`;
  const body = $('.tasks-body', el);

  const pickView = (v) => {
    if (v === 'calendar') return (location.hash = `#/p/${p.id}/taches/calendrier`);
    store.set(viewKey, v);
    if (onCalendar) return (location.hash = `#/p/${p.id}/taches`);
    view = v;
    render();
  };
  $$('.seg button', el).forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.v === view));
    b.onclick = () => pickView(b.dataset.v);
  });
  // Téléphone : la vue dans une liste déroulante, le filtre derrière un bouton
  $('#view-select', el).value = view;
  $('#view-select', el).onchange = (e) => pickView(e.target.value);
  $('#who-toggle', el).onclick = (e) => {
    const f = $('.who-filter', el);
    const open = !f.classList.contains('open');
    f.classList.toggle('open', open);
    e.currentTarget.setAttribute('aria-expanded', String(open));
  };
  $('#fab-task', el).onclick = () => $('#new-task', el).click();
  const paintHideDone = () => {
    const b = $('#hide-done', el);
    b.setAttribute('aria-pressed', String(hideDone));
    // Texte court sur téléphone (comme les boutons du chemin), texte complet pour les lecteurs d'écran
    const label = (long, short) => `<span class="lbl-long">${long}</span><span class="lbl-short" aria-hidden="true">${short}</span>`;
    b.innerHTML = `${icon(hideDone ? 'eye' : 'eyeoff', 15)} ${hideDone ? label(tr('Afficher terminées'), tr('Voir finies')) : label(tr('Masquer terminées'), tr('Masquer finies'))}`;
    b.title = hideDone ? tr('Les tâches terminées sont masquées') : tr('Ne montrer que les tâches à faire et en cours');
  };
  paintHideDone();
  $('#hide-done', el).onclick = () => { hideDone = !hideDone; store.set(`tasks-hide-done:${p.id}`, hideDone); paintHideDone(); render(); };
  /** Bouton « Trier par » : rappelle le choix en cours (« Trier par : Échéance ↑ ») */
  const paintSort = () => {
    const b = $('#sort-btn', el);
    const cur = boardSort && BOARD_SORTS.find(([c]) => c === boardSort.col);
    b.classList.toggle('on', !!cur);
    b.innerHTML = cur
      ? `<span class="lbl-long">${tr('Trier par')} :</span> ${tr(cur[1])} ${icon(boardSort.dir === 'asc' ? 'up' : 'down', 13)}`
      : `${icon('down', 13)} ${tr('Trier par')}`;
    b.title = cur ? tr(boardSort.dir === 'asc' ? cur[2] : cur[3]) : tr('Trier les tâches de chaque colonne');
  };
  const setBoardSort = (v) => { boardSort = v; store.set(`tasks-board-sort:${p.id}`, v); paintSort(); render(); };
  /** Menu « Trier par » : Tâche, Échéance, Date de création, puis le sens. Un clic = trié tout de suite (croissant) ;
   *  recliquer sur le choix en cours inverse le sens, comme les en-têtes de la Liste. */
  $('#sort-btn', el).onclick = (e) => {
    const btn = e.currentTarget;
    if ($('.pop-menu.sort-menu')) { B.closePopMenu(); btn.setAttribute('aria-expanded', 'false'); return; }
    const r = btn.getBoundingClientRect();
    const check = (on) => on ? icon('check', 14) : '<span class="pop-space"></span>';
    const cur = boardSort && BOARD_SORTS.find(([c]) => c === boardSort.col);
    const m = B.popMenu(r.left, r.bottom + 6, `
      <div class="pop-title">${tr('Trier par')}</div>
      <div role="menu" aria-label="${tr('Trier par')}">
        ${BOARD_SORTS.map(([c, label]) => `<button class="pop-item ${boardSort?.col === c ? 'on' : ''}" role="menuitemradio" aria-checked="${boardSort?.col === c}" data-col="${c}">${check(boardSort?.col === c)}<span>${tr(label)}</span></button>`).join('')}
        <button class="pop-item ${boardSort ? '' : 'on'}" role="menuitemradio" aria-checked="${!boardSort}" data-col="">${check(!boardSort)}<span>${tr('Ordre habituel')}</span></button>
        ${cur ? `<span class="pop-label">${tr('Sens')}</span>
          ${[['asc', cur[2], 'up'], ['desc', cur[3], 'down']].map(([d, label, ic]) => `<button class="pop-item ${boardSort.dir === d ? 'on' : ''}" role="menuitemradio" aria-checked="${boardSort.dir === d}" data-dir="${d}">${icon(ic, 14)}<span>${tr(label)}</span></button>`).join('')}` : ''}
      </div>`);
    m.classList.add('sort-menu');
    btn.setAttribute('aria-expanded', 'true');
    const close = () => { B.closePopMenu(); btn.setAttribute('aria-expanded', 'false'); };
    $$('[data-col]', m).forEach((b) => (b.onclick = () => {
      const col = b.dataset.col;
      close();
      setBoardSort(!col ? null : boardSort?.col === col ? { col, dir: boardSort.dir === 'asc' ? 'desc' : 'asc' } : { col, dir: 'asc' });
    }));
    $$('[data-dir]', m).forEach((b) => (b.onclick = () => { close(); setBoardSort({ col: boardSort.col, dir: b.dataset.dir }); }));
    (m.querySelector('.pop-item.on') || m.querySelector('.pop-item'))?.focus();
  };
  paintSort();
  if (onCalendar) {
    $('#sort-btn', el).hidden = true;
    $('#hide-done', el).hidden = true; // le calendrier a son filtre « État »
    $$('.seg button', el).forEach((b) => b.classList.toggle('on', b.dataset.v === 'calendar'));
    $('.who-filter', el).hidden = true;
    $('.tasks', el).classList.add('on-calendar'); // le calendrier a ses propres filtres (même réglage « personne »)
    $('#new-task', el).onclick = () => B.openTask({ project_id: p.id, status: 'todo' }, () => B.route());
    body.classList.add('in-calendar');
    return B.pages.calendar(body, p);
  }
  // Une nouvelle tâche créée pendant qu'on regarde les tâches de quelqu'un lui est confiée d'avance
  const draft = (status) => ({ project_id: p.id, status, ...(who && who !== 'none' ? { assignee_id: who } : {}) });
  $('#new-task', el).onclick = () => B.openTask(draft('todo'), load);
  $('.who-filter', el).addEventListener('click', (e) => {
    const b = e.target.closest('[data-who]');
    if (!b) return;
    who = b.dataset.who;
    store.set(`tasks-who:${p.id}`, who);
    $('.who-filter', el).classList.remove('open');
    $('#who-toggle', el).setAttribute('aria-expanded', 'false');
    render();
  });

  /** Puces « Tout le monde · Moi · chaque membre · Sans responsable », avec le nombre de tâches non terminées */
  function renderFilter() {
    const open = tasks.filter((x) => x.status !== 'done');
    const count = (fn) => open.filter(fn).length;
    const members = B.projectMembers(p.id).sort((a, b) => (a.id === B.me.id ? -1 : b.id === B.me.id ? 1 : a.display_name.localeCompare(b.display_name)));
    const chip = (id, label, n, extra = '') => `<button class="who-chip ${who === id ? 'on' : ''}" data-who="${id}">${extra}<span>${label}</span><small>${n}</small></button>`;
    const mine = members.find((m) => m.id === who);
    $('#who-label', el).innerHTML = !who ? tr('Tout le monde') : who === 'none' ? tr('Sans responsable')
      : who === B.me.id ? tr('Moi') : `<span translate="no">${esc(mine?.display_name || '')}</span>`;
    $('.who-filter', el).innerHTML = chip('', tr('Tout le monde'), open.length)
      + members.map((m) => chip(m.id, m.id === B.me.id ? tr('Moi') : `<span translate="no">${esc(m.display_name)}</span>`, count((x) => x.assignee_id === m.id), avatar(m, 20))).join('')
      + chip('none', tr('Sans responsable'), count(B.taskUnassigned));
  }
  const isLate = (t) => t.due_date && t.status !== 'done' && t.due_date < new Date().toISOString().slice(0, 10);
  const hasLabel = (x) => !label || (x.labels || []).some((l) => l.toLowerCase() === label.toLowerCase());
  const shown = () => tasks.filter((x) => (!hideDone || x.status !== 'done') && hasLabel(x) && (!who || (who === 'none' ? B.taskUnassigned(x) : x.assignee_id === who)));
  /** Bandeau du filtre par label : « Label : bug ✕ » (seulement quand un label est choisi) */
  const paintLabelFilter = () => {
    const box = $('.label-filter', el);
    box.hidden = !label || view === 'people';
    box.innerHTML = box.hidden ? '' : `<span>${tr('Label')} :</span> <b translate="no">${esc(label)}</b>
      <button type="button" class="btn small" data-label-off title="${tr('Voir toutes les tâches')}">${icon('x', 13)}<span class="lbl-long">${tr('Retirer le filtre')}</span></button>`;
  };
  const setLabel = (l) => { label = l; store.set(`tasks-label:${p.id}`, l); render(); };
  $('.label-filter', el).addEventListener('click', (e) => { if (e.target.closest('[data-label-off]')) setLabel(''); });

  async function load() {
    const [{ data, error }, st] = await Promise.all([B.sb.from('tasks').select('*').eq('project_id', p.id).order('position'), B.loadSteps(p.id)]);
    if (error) return B.error(error);
    tasks = data;
    steps = st;
    for (const id of [...selected]) if (!tasks.some((t) => t.id === id)) selected.delete(id);
    render();
  }

  function card(t) {
    const late = t.due_date && t.status !== 'done' && t.due_date < new Date().toISOString().slice(0, 10);
    const on = selected.has(t.id);
    return `<div class="task-card ${t.status}${on ? ' selected' : ''}" draggable="true" data-id="${t.id}">
      ${selBox(t, on)}
      <span class="task-title">${B.taskCodeHtml(t.title)}<span translate="no">${esc(B.taskTitleText(t.title))}</span></span>
      ${B.taskTagsHtml(t, steps)}
      <span class="task-meta">
        ${finishBtn(t)}
        ${t.due_date ? `<span class="due ${late ? 'late' : ''}">${icon('calendar', 12)} ${fmtDate(t.due_date)}</span>` : ''}
        ${whoIcons(t, 22)}
      </span>
    </div>`;
  }

  function render() {
    paintBulk();
    paintLabelFilter();
    $$('.seg button', el).forEach((b) => { b.classList.toggle('on', b.dataset.v === view); b.setAttribute('aria-pressed', String(b.dataset.v === view)); });
    $('.who-filter', el).hidden = view === 'people'; // la vue Par personne montre déjà tout le monde
    $('#sort-btn', el).hidden = !['kanban', 'people'].includes(view); // la Liste se trie par ses en-têtes
    if (view === 'people') return renderPeople();
    renderFilter();
    const tasks = shown();
    if (view === 'kanban') {
      body.innerHTML = `<div class="kanban ${hideDone ? 'no-done' : ''}">${STATUSES.filter(([s]) => !hideDone || s !== 'done').map(([s, label]) => {
        const col = sortedBy(tasks.filter((t) => t.status === s), boardSort);
        return `<div class="col col-${s}" data-status="${s}">
          <div class="col-head">${tr(label)} (${col.length})</div>
          <div class="col-cards">${col.map(card).join('')}</div>
          <button class="col-add" data-status="${s}">${icon('plus', 14)} ${tr('Ajouter')}</button>
        </div>`;
      }).join('')}</div>`;
      bindDnd();
    } else if (view === 'list' && phone) {
      body.innerHTML = tasks.length ? phoneList(tasks)
        : `<div class="empty">${icon('checksq', 30)}<p>${who || hideDone || label ? tr('Aucune tâche pour ce filtre.') : tr('Aucune tâche. Créez-en une, ou transformez une idée de « Camp de base ».')}</p></div>`;
    } else if (view === 'list') {
      const head = (col, label) => {
        const on = sort?.col === col;
        return `<th aria-sort="${on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}"><button class="th-sort ${on ? 'on' : ''}" data-sort="${col}"
          title="${tr('Trier par « {col} »', { col: label })}">${label}<span class="th-arrow" aria-hidden="true">${icon(on && sort.dir === 'asc' ? 'up' : 'down', 12)}</span></button></th>`;
      };
      body.innerHTML = tasks.length ? `<table class="task-table">
        <thead><tr><th class="sel-col"><label class="sel"><input type="checkbox" data-sel-all aria-label="${tr('Tout sélectionner')}" ${tasks.every((t) => selected.has(t.id)) ? 'checked' : ''} />${icon('check', 12)}</label></th>${head('title', tr('Tâche'))}${head('status', tr('Statut'))}${head('who', tr('Responsable'))}${head('due', tr('Échéance'))}${head('created', tr('Création'))}<th><span class="sr-only">${tr('Terminer')}</span></th></tr></thead>
        <tbody>${sorted(tasks).map((t) => {
          const who = t.assignee_id ? B.person(t.assignee_id) : null;
          const ai = taskAi(t);
          return `<tr data-id="${t.id}" class="${t.status}${selected.has(t.id) ? ' selected' : ''}">
            <td class="sel-col">${selBox(t, selected.has(t.id))}</td>
            <td class="task-title">${B.taskCodeHtml(t.title)}<span translate="no">${esc(B.taskTitleText(t.title))}</span>${B.taskTagsHtml(t, steps)}</td>
            <td><span class="status s-${t.status}">${tr(STATUSES.find((x) => x[0] === t.status)[1])}</span></td>
            <td class="t-who">${who ? `${avatar(who, 22)} <span translate="no">${esc(who.display_name)}</span>` : ''}${ai ? `<span class="task-ai-name">${aiAvatar(ai.provider, 22, ai.owner)} <span translate="no">${esc(aiName(ai.provider, ai.owner))}</span></span>` : ''}${who || ai ? '' : '<span class="muted">—</span>'}</td>
            <td>${t.due_date ? `<span class="due ${isLate(t) ? 'late' : ''}">${fmtDate(t.due_date)}</span>` : '<span class="muted">—</span>'}</td>
            <td class="t-created">${t.created_at ? `<span title="${esc(new Date(t.created_at).toLocaleString(B.locale()))}">${fmtDate(localDay(t.created_at))}</span>` : '<span class="muted">—</span>'}</td>
            <td class="t-end">${finishBtn(t)}</td></tr>`;
        }).join('')}</tbody></table>`
        : `<div class="empty">${icon('checksq', 30)}<p>${who || hideDone || label ? tr('Aucune tâche pour ce filtre.') : tr('Aucune tâche. Créez-en une, ou transformez une idée de « Camp de base ».')}</p></div>`;
    }
  }

  /** Tri de la Liste : clic sur un en-tête = croissant, puis décroissant, puis l'ordre habituel.
   *  Les cases vides (pas de responsable, pas d'échéance) restent toujours en bas. */
  function sorted(list) { return sortedBy(list, sort); }
  /** Même tri pour la Liste (en-têtes) et pour le « Trier par » du Tableau et de Par personne */
  function sortedBy(list, how) {
    if (!how) return list;
    const get = SORTS[how.col];
    const sign = how.dir === 'asc' ? 1 : -1;
    return list.map((t, i) => ({ t, i, v: get(t) })).sort((x, y) => {
      if (x.v === null || y.v === null) return ((x.v === null) - (y.v === null)) || x.i - y.i;
      const c = typeof x.v === 'number' ? x.v - y.v : x.v.localeCompare(y.v, B.locale(), { sensitivity: 'base', numeric: true });
      return c * sign || x.i - y.i;
    }).map((x) => x.t);
  }

  /** Téléphone : une liste groupée. « À vous » d'abord, puis À faire ; En cours et Terminé repliés.
   *  Une ligne par tâche : case de sélection, titre (code « P0-05 » mis en petite étiquette), date si besoin, responsable,
   *  bouton « Terminer ». */
  function phoneList(list) {
    const row = (t) => {
      const on = selected.has(t.id);
      return `<div class="t-row ${t.status}${on ? ' selected' : ''}" data-id="${t.id}">
        ${selBox(t, on)}
        <button class="t-title task-title">${B.taskCodeHtml(t.title)}<span translate="no">${esc(B.taskTitleText(t.title))}</span></button>
        ${B.taskTagsHtml(t, steps)}
        <span class="t-extra">${t.due_date && t.status !== 'done' ? B.dueHtml(t.due_date) : ''}${whoIcons(t, 24, { skipMe: true })}${finishBtn(t)}</span></div>`;
    };
    const mine = list.filter((t) => t.assignee_id === B.me.id && t.status !== 'done');
    const todo = list.filter((t) => t.status === 'todo' && t.assignee_id !== B.me.id);
    const doing = list.filter((t) => t.status === 'doing' && t.assignee_id !== B.me.id);
    const done = list.filter((t) => t.status === 'done');
    const block = (title, arr, cls = '') => arr.length ? `<section class="t-block ${cls}"><h3>${title} <small>${arr.length}</small></h3>${arr.map(row).join('')}</section>` : '';
    const fold = (title, arr) => arr.length ? `<details class="t-block fold"><summary>${title} <small>${arr.length}</small></summary>${arr.map(row).join('')}</details>` : '';
    return block(tr('À vous'), B.orderMyTasks(mine), 'mine') + block(tr('À faire'), todo) + fold(tr('En cours'), doing) + fold(tr('Terminé'), done);
  }

  /** Vue Par personne : vision globale de l'équipe, puis une carte par membre (moi d'abord) et « Sans responsable » */
  function renderPeople() {
    const members = B.projectMembers(p.id).sort((a, b) => (a.id === B.me.id ? -1 : b.id === B.me.id ? 1 : a.display_name.localeCompare(b.display_name)));
    // « Masquer terminées » : les barres et les compteurs ne parlent plus que des tâches à faire et en cours
    const pool = hideDone ? tasks.filter((t) => t.status !== 'done') : tasks;
    const groups = [
      ...members.map((m) => ({ person: m, list: pool.filter((t) => t.assignee_id === m.id) })),
      // Confiées à une IA sans responsable humain : leur carte à elles (elles ne sont plus « Sans responsable »)
      { ai: true, person: null, list: pool.filter((t) => !t.assignee_id && taskAi(t)) },
      // Tâches de personne ou d'un ancien membre : regroupées à la fin
      { person: null, list: pool.filter((t) => B.taskUnassigned(t) || (t.assignee_id && !members.some((m) => m.id === t.assignee_id))) }
    ].filter((g) => g.person || g.list.length);
    const count = (list, s) => list.filter((x) => x.status === s).length;
    const done = (n) => tr(n > 1 ? '{n} terminées' : '{n} terminée', { n });
    const pct = tasks.length ? Math.round((count(tasks, 'done') / tasks.length) * 100) : 0;
    const maxLoad = Math.max(1, ...groups.map((g) => g.list.length));
    const lateAll = tasks.filter(isLate).length;
    const order = (a, b) => (isLate(b) - isLate(a)) || ((b.status === 'doing') - (a.status === 'doing'))
      || (a.due_date || '9999').localeCompare(b.due_date || '9999');
    const name = (person, ai) => person
      ? `<span translate="no">${esc(person.display_name)}</span>${person.id === B.me.id ? ` <span class="muted">${tr('(vous)')}</span>` : ''}`
      : ai ? tr('Confiées à une IA') : tr('Sans responsable');
    const noneIco = (ai, size, cls = '') => `<span class="avatar none ${cls}">${icon(ai ? 'spark' : 'users', size)}</span>`;

    const overview = `<section class="team-overview">
      <div class="to-head">
        <strong>${tr('Toute l\'équipe')}</strong>
        <span class="counts">
          <span>${tr('{n} à faire', { n: count(tasks, 'todo') })}</span>
          <span class="c-doing">${tr('{n} en cours', { n: count(tasks, 'doing') })}</span>
          ${lateAll ? `<span class="c-late">${tr('{n} en retard', { n: lateAll })}</span>` : ''}
          ${hideDone ? '' : `<span class="c-done">${done(count(tasks, 'done'))}</span>`}
        </span>
        <span class="to-pct">${tr('{n} % terminé', { n: pct })}</span>
      </div>
      <div class="to-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></div>
      <div class="to-rows">${groups.map(({ person, list, ai }) => {
        const w = (s) => (count(list, s) / maxLoad) * 100;
        const late = list.filter(isLate).length;
        return `<button class="to-row" data-who="${person ? person.id : ai ? 'ai' : 'none'}" title="${tr('Voir ses tâches')}">
          <span class="to-name">${person ? avatar(person, 22) : noneIco(ai, 12, 'sm')}<span>${name(person, ai)}</span></span>
          <span class="to-bar"><span class="b-todo" style="width:${w('todo')}%"></span><span class="b-doing" style="width:${w('doing')}%"></span>${hideDone ? '' : `<span class="b-done" style="width:${w('done')}%"></span>`}</span>
          <span class="to-num">${count(list, 'todo') + count(list, 'doing')}${late ? ` <span class="c-late">· ${tr('{n} en retard', { n: late })}</span>` : ''}</span>
        </button>`;
      }).join('')}</div>
      <p class="muted small to-legend"><i class="b-todo"></i>${tr('À faire')} <i class="b-doing"></i>${tr('En cours')}${hideDone ? '' : ` <i class="b-done"></i>${tr('Terminé')}`}</p>
    </section>`;

    body.innerHTML = overview + `<div class="people-board">${groups.map(({ person, list, ai }) => {
      const open = boardSort ? sortedBy(list.filter((t) => t.status !== 'done'), boardSort) : list.filter((t) => t.status !== 'done').sort(order);
      const late = list.filter(isLate).length;
      return `<section class="person-tasks">
        <header>
          ${person ? avatar(person, 32) : noneIco(ai, 16)}
          <div class="who"><strong>${name(person, ai)}</strong>
            <span class="counts">
              <span>${tr('{n} à faire', { n: count(list, 'todo') })}</span>
              <span class="c-doing">${tr('{n} en cours', { n: count(list, 'doing') })}</span>
              ${late ? `<span class="c-late">${tr('{n} en retard', { n: late })}</span>` : ''}
              ${hideDone ? '' : `<span class="c-done">${done(count(list, 'done'))}</span>`}
            </span></div>
          ${ai ? '' : `<button class="icon-btn add-for" data-for="${person?.id || ''}" title="${tr('Nouvelle tâche')}">${icon('plus', 14)}</button>`}
        </header>
        ${open.length ? `<ul>${open.map((t) => `<li data-id="${t.id}" class="${t.status}${selected.has(t.id) ? ' selected' : ''}">
            ${selBox(t, selected.has(t.id))}
            <span class="task-title">${B.taskCodeHtml(t.title)}<span translate="no">${esc(B.taskTitleText(t.title))}</span></span>
            ${person ? (taskAi(t) ? whoIcons({ ai_provider: t.ai_provider, ai_owner: t.ai_owner }, 20) : '') : ai ? whoIcons(t, 20) : ''}
            ${t.status === 'doing' ? `<span class="status s-doing">${tr('En cours')}</span>` : ''}
            ${t.due_date ? `<span class="due ${isLate(t) ? 'late' : ''}">${icon('calendar', 12)} ${fmtDate(t.due_date)}</span>` : ''}
            ${finishBtn(t)}
          </li>`).join('')}</ul>`
          : `<p class="muted small">${tr('Rien en cours.')}</p>`}
      </section>`;
    }).join('')}</div>`;
  }

  // Clics : cocher, ouvrir, ajouter
  body.addEventListener('click', async (e) => {
    const th = e.target.closest('[data-sort]');
    if (th) {
      const col = th.dataset.sort;
      sort = sort?.col !== col ? { col, dir: 'asc' } : sort.dir === 'asc' ? { col, dir: 'desc' } : null;
      store.set(`tasks-sort:${p.id}`, sort);
      return render();
    }
    const lb = e.target.closest('[data-label]');
    if (lb) return setLabel(label.toLowerCase() === lb.dataset.label.toLowerCase() ? '' : lb.dataset.label);
    const add = e.target.closest('.col-add');
    if (add) return B.openTask(draft(add.dataset.status), load);
    // Vision globale : clic sur une personne = ses tâches en Kanban
    const row = e.target.closest('.to-row');
    if (row && row.dataset.who === 'ai') return; // pas de filtre « IA » : la carte est juste dessous
    if (row) { who = row.dataset.who; store.set(`tasks-who:${p.id}`, who); view = 'kanban'; store.set(viewKey, view); return render(); }
    const addFor = e.target.closest('.add-for');
    if (addFor) return B.openTask({ project_id: p.id, status: 'todo', ...(addFor.dataset.for ? { assignee_id: addFor.dataset.for } : {}) }, load);
    if (e.target.matches('[data-sel-all]')) {
      shown().forEach((t) => (e.target.checked ? selected.add(t.id) : selected.delete(t.id)));
      return render();
    }
    const holder = e.target.closest('[data-id]');
    if (!holder) return;
    const t = tasks.find((x) => x.id === holder.dataset.id);
    if (!t) return;
    if (e.target.matches('[data-sel]')) {
      if (e.target.checked) selected.add(t.id); else selected.delete(t.id);
      holder.classList.toggle('selected', e.target.checked);
      const all = $('[data-sel-all]', body);
      if (all) all.checked = shown().every((x) => selected.has(x.id));
      return paintBulk();
    }
    if (e.target.closest('.sel')) return; // clic sur le cadre de la case : le navigateur coche la case juste après
    if (e.target.closest('[data-finish]')) return B.completeTask(t, load);
    B.openTask(t, load);
  });

  /** Barre des tâches sélectionnées : « N sélectionnées · Déplacer vers… · Supprimer · Annuler » */
  function paintBulk() {
    const bar = $('.bulk-bar', el);
    const n = selected.size;
    bar.hidden = !n || view === 'calendar';
    if (bar.hidden) return (bar.innerHTML = '');
    bar.innerHTML = `<strong>${tr(n > 1 ? '{n} tâches sélectionnées' : '{n} tâche sélectionnée', { n })}</strong>
      <span class="spacer"></span>
      <button type="button" class="btn small" data-bulk-move aria-haspopup="menu">${icon('kanban', 14)} ${tr('Déplacer vers…')}</button>
      <button type="button" class="btn small danger-ghost" data-bulk-del>${icon('trash', 14)} ${tr('Supprimer')}</button>
      <button type="button" class="btn small" data-bulk-clear title="${tr('Annuler la sélection')}">${icon('x', 14)}<span class="lbl-long">${tr('Annuler la sélection')}</span></button>`;
  }
  $('.bulk-bar', el).addEventListener('click', async (e) => {
    const picked = () => tasks.filter((t) => selected.has(t.id));
    if (e.target.closest('[data-bulk-clear]')) { selected.clear(); return render(); }
    const move = e.target.closest('[data-bulk-move]');
    if (move) {
      const r = move.getBoundingClientRect();
      const m = B.popMenu(r.left, r.bottom + 6, `<div class="pop-title">${tr('Déplacer vers…')}</div>
        <div role="menu">${STATUSES.map(([v, l]) => `<button class="pop-item" role="menuitem" data-to="${v}"><span>${tr(l)}</span></button>`).join('')}</div>`);
      $$('[data-to]', m).forEach((b) => (b.onclick = async () => {
        B.closePopMenu();
        const status = b.dataset.to;
        const list = picked().filter((t) => t.status !== status);
        const res = await Promise.all(list.map((t) => B.sb.from('tasks').update({ status }).eq('id', t.id)));
        const err = res.find((x) => x.error);
        if (err) return B.error(err.error);
        selected.clear();
        B.toast(tr(list.length > 1 ? '{n} tâches déplacées vers « {to} »' : '{n} tâche déplacée vers « {to} »', { n: list.length, to: tr(STATUSES.find((x) => x[0] === status)[1]) }), { type: 'success' });
        B.loadProjects();
        load();
      }));
      m.querySelector('.pop-item')?.focus();
      return;
    }
    if (e.target.closest('[data-bulk-del]')) {
      const list = picked();
      const allowed = list.filter((t) => B.canDelete(p.id, t.created_by));
      if (!allowed.length) return B.toast(tr("Vous n'avez pas le droit de supprimer ces tâches : seuls leur auteur, le Créateur et les Administrateurs du projet le peuvent."), { type: 'error', timeout: 7000 });
      const skipped = list.length - allowed.length;
      const q = (allowed.length > 1 ? tr('Supprimer ces {n} tâches ?', { n: allowed.length }) : tr('Supprimer la tâche « {title} » ?', { title: allowed[0].title }))
        + (skipped ? ' ' + tr(skipped > 1 ? '({n} autres ne sont pas à vous : elles restent.)' : '({n} autre n’est pas à vous : elle reste.)', { n: skipped }) : '');
      if (!(await B.confirm(q, tr('Supprimer')))) return;
      try { for (const t of allowed) await B.deleteRow('tasks', t.id); } catch (err) { B.error(err); }
      allowed.forEach((t) => selected.delete(t.id));
      B.loadProjects();
      load();
    }
  });

  async function setStatus(t, status, position) {
    const patch = { status };
    if (position !== undefined) patch.position = position;
    const { error } = await B.sb.from('tasks').update(patch).eq('id', t.id);
    if (error) return B.error(error);
    B.loadProjects();
    load();
  }

  // Glisser-déposer entre colonnes
  function bindDnd() {
    let dragged = null;
    $$('.task-card', body).forEach((c) => {
      c.addEventListener('dragstart', (e) => { dragged = c.dataset.id; c.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; });
      c.addEventListener('dragend', () => c.classList.remove('dragging'));
    });
    $$('.col', body).forEach((col) => {
      col.addEventListener('dragover', (e) => { e.preventDefault(); col.classList.add('over'); });
      col.addEventListener('dragleave', () => col.classList.remove('over'));
      col.addEventListener('drop', (e) => {
        e.preventDefault();
        col.classList.remove('over');
        const t = tasks.find((x) => x.id === dragged);
        if (!t) return;
        // Colonnes triées : l'ordre affiché vient du tri, on ne change que le statut
        if (boardSort) return t.status === col.dataset.status ? undefined : setStatus(t, col.dataset.status);
        // position : on place la carte avant celle survolée, sinon en bas
        const cards = $$('.task-card', col).filter((c) => c.dataset.id !== dragged);
        const after = cards.find((c) => e.clientY < c.getBoundingClientRect().top + c.offsetHeight / 2);
        const pos = (id) => tasks.find((x) => x.id === id)?.position;
        let position;
        if (after) {
          const idx = cards.indexOf(after);
          const prev = idx > 0 ? pos(cards[idx - 1].dataset.id) : pos(after.dataset.id) - 1000;
          position = (prev + pos(after.dataset.id)) / 2;
        } else {
          position = cards.length ? pos(cards[cards.length - 1].dataset.id) + 1000 : Date.now() / 1000;
        }
        setStatus(t, col.dataset.status, position);
      });
    });
  }

  await load();
  if (openId) {
    const t = tasks.find((x) => x.id === openId);
    if (t) B.openTask(t, load); else B.toast(tr('Cette tâche n’existe plus.'));
  }
  B.onLeave(B.on('tasks-changed', (pid) => pid === p.id && load()));
  B.live('tasks', 'tasks', `project_id=eq.${p.id}`, debounce(load, 300));
};
