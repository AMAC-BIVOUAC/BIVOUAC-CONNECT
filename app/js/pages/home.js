// =====================================================================
// Aujourd'hui (remplace l'accueil ; refonte, livraison 2, revue pour le téléphone le 16/11 — voir REFONTE.md)
//   bandeau discret (avec les tâches terminées de la semaine) → On vous attend (votes où je n'ai pas voté, mentions)
//   → Les prochains pas (UNE tâche par projet, sur un paysage animé ; 22/11) → Vos projets (une porte par projet).
// Règle de clarté : un écran = une question (« que dois-je faire ? »), tient sans défiler sur téléphone.
// Une seule carte teintée (« On vous attend »), une seule carte principale (« Les prochains pas »).
// Critique « impeccable » du 27/11 (AMELIORATIONS-DESIGN.md) : la veillée et « Autour du feu » sont des lignes du bandeau
// (plus des cartes), le bandeau n'est plus teinté, toute la ligne d'une tâche l'ouvre.
// 2e critique (29/11, Amaury) : bandeau = bonjour + UNE ligne de résumé + UNE ligne d'ambiance (le feu, sinon la veillée) ;
// « Les prochains pas » en premier (carte principale, avec la semaine en pied de carte) ; « On vous attend » et « Vos projets »
// à côté (dessous au téléphone) ; « Voter » ouvre « À décider » sur CE vote (B.pendingVote, camp.js).
// Les actions rapides sont dans le bouton « Créer » de la barre du haut (steps.js).
// =====================================================================

B.pages.home = async (view) => {
  const now = new Date();
  const hello = now.getHours() < 5 || now.getHours() >= 18 ? tr('Bonsoir') : tr('Bonjour');
  const dateText = now.toLocaleDateString(B.locale(), { weekday: 'long', day: 'numeric', month: 'long' });
  view.innerHTML = `
    <div class="page today">
      <section class="today-hero">
        <div class="today-hello">
          <h1>${tr('{hello} {name} !', { hello, name: esc(B.me.display_name) })}<span class="hello-robot" aria-hidden="true" title="${esc(tr('Touchez le robot'))}"><img class="hello-hand" src="assets/robot-main.svg" alt="" width="30" height="34" />${B.robotHeadHtml('hello-head')}</span></h1>
          <p class="today-date">${esc(dateText.charAt(0).toUpperCase() + dateText.slice(1))}</p>
          <p class="today-sum" id="today-sum"></p>
          <div class="today-ambient" id="today-ambient" hidden></div>
          <button type="button" class="link today-day-btn" id="today-day-btn" aria-controls="today-body"></button>
        </div>
      </section>
      <div id="today-body"><div class="loading">${tr('Chargement…')}</div></div>
    </div>`;
  // Téléphone (lot 5, Apo 29/11) : on ne garde que le cadran « Bonjour » sur la scène ; « Voir ma journée » montre le reste
  // (prochains pas, ce qui vous attend, projets). Choix retenu sur l'appareil. Sur ordinateur, tout est toujours affiché.
  const dayBtn = $('#today-day-btn', view);
  const paintDay = () => {
    const open = store.get('today:day-open', false) === true;
    $('.page.today', view).classList.toggle('show-day', open);
    dayBtn.textContent = open ? tr('Masquer ma journée') : tr('Voir ma journée');
    dayBtn.setAttribute('aria-expanded', String(open));
  };
  dayBtn.onclick = () => { store.set('today:day-open', !(store.get('today:day-open', false) === true)); paintDay(); };
  paintDay();
  B.bindRobotHead?.($('.today-hello', view)); // visage du robot qui s'anime et réagit (robot.js)
  B.mountAmbiance?.(view); // fond animé (montagnes, chamois, feu de camp, marmotte) et son d'ambiance — ambiance.js

  let tasks = [], items = [], votes = [], mentions = [], wins = [], dueNotes = [];

  const load = async () => {
    if (!$('#today-body', view)) return;
    const ids = B.projects.map((p) => p.id);
    if (!ids.length) return render();
    try {
      const [t, it, nt, w, dn] = await Promise.all([
        B.loadMyTasks(),
        B.sb.from('items').select('*').in('project_id', ids),
        B.sb.from('notifications').select('*').eq('user_id', B.me.id).eq('type', 'mention').is('read_at', null).order('created_at', { ascending: false }).limit(10),
        B.loadWins(ids, { since: B.weekStart() }).catch(() => []),
        B.dueNotes?.().catch(() => []) || []
      ]);
      dueNotes = dn || [];
      if (it.error) throw it.error;
      tasks = B.orderMyTasks(t);
      items = (it.data || []).filter((i) => ids.includes(i.project_id));
      mentions = (nt.data || []).filter((n) => n.type === 'mention' && !n.read_at);
      wins = w;
      const open = items.filter((i) => i.vote_options && i.vote_until && new Date(i.vote_until) > new Date() && !i.archived_at);
      votes = open.length ? ((await B.sb.from('item_votes').select('*').in('item_id', open.map((i) => i.id))).data || []) : [];
    } catch (err) { return B.error(err); }
    render();
  };

  /** Votes ouverts où je n'ai pas encore voté */
  const waitingVotes = () => items
    .filter((i) => i.vote_options && i.vote_until && new Date(i.vote_until) > new Date() && !i.archived_at)
    .filter((i) => !votes.some((v) => v.item_id === i.id && v.user_id === B.me.id))
    .sort((a, b) => String(a.vote_until).localeCompare(String(b.vote_until)));

  const render = () => {
    const body = $('#today-body', view);
    if (!body) return;
    if (!B.projects.length) {
      $('#today-sum', view).textContent = tr('Bienvenue sur votre camp de base.');
      body.innerHTML = `<section class="card"><div class="empty">${icon('compass', 30)}<p>${tr("Pas encore de projet.<br>Créez votre premier espace ou rejoignez celui d'un ami avec son code.")}</p>
        <button class="btn primary" id="first-project">${icon('plus', 16)} ${tr('Créer un projet')}</button></div></section>`;
      $('#first-project', view).onclick = B.openNewProject;
      return;
    }
    const wv = waitingVotes();
    const reqs = (B.pendingReqs || []).filter((r) => B.project(r.project_id));
    const waiting = reqs.length + wv.length + mentions.length + dueNotes.length;

    // Bandeau : une phrase, et les tâches terminées par l'équipe cette semaine
    // Même nombre que la pastille « On vous attend » (audit 27/11) ; chaque morceau reste sur une ligne, jamais de « · » seul en début de ligne
    $('#today-sum', view).innerHTML = [
      waiting ? tr(waiting > 1 ? '{n} choses vous attendent' : '{n} chose vous attend', { n: waiting }) : tr('Rien ne vous attend'),
      tasks.length ? tr(tasks.length > 1 ? '{n} tâches pour vous' : '{n} tâche pour vous', { n: tasks.length }) : tr('aucune tâche pour vous')
    ].map((t, k, all) => `<span class="nowrap">${esc(t)}${k < all.length - 1 ? '&nbsp;·' : ''}</span>`).join(' ');
    // La semaine (tâches terminées par les équipes) : en pied de « Les prochains pas » (plus dans le bandeau, 29/11)
    let weekHtml = '';
    if (wins.length) {
      // Semaine du lundi au dimanche (Apo, 29/11) : une barre par jour, les jours à venir restent vides
      const monday = B.weekStart();
      const dayOf = (k) => new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + k);
      const perDay = [...Array(7)].map((_, k) => { const d = isoDay(dayOf(k)); return wins.filter((a) => isoDay(new Date(a.created_at)) === d).length; });
      const max = Math.max(...perDay, 1);
      // Chaque barre porte l'initiale de son jour (L M M J V S D) et le nombre est lu par les lecteurs d'écran
      weekHtml = `<div class="next-week" id="today-week"><span class="week-bars" role="img" aria-label="${esc(perDay.map((n, k) => `${dayOf(k).toLocaleDateString(B.locale(), { weekday: 'long' })} : ${n}`).join(', '))}">${perDay.map((n, k) => `<span class="week-day" title="${n}"><i class="${n ? '' : 'none'}"${n ? ` style="height:${Math.max(30, Math.round((n / max) * 100))}%"` : ''}></i><small aria-hidden="true">${esc(dayOf(k).toLocaleDateString(B.locale(), { weekday: 'narrow' }))}</small></span>`).join('')}</span>
        <span class="week-text"><b>${tr(wins.length > 1 ? '{n} tâches terminées' : '{n} tâche terminée', { n: wins.length })}</b><span>${tr('par vos équipes cette semaine')}</span></span></div>`;
    }

    const projDot = (p) => `<i class="dot" style="background:${esc(p?.color || '')}"></i><span translate="no">${esc(p?.name || '')}</span>`;
    const until = (i) => new Date(i.vote_until).toLocaleString(B.locale(), { weekday: 'long', hour: '2-digit', minute: '2-digit' });

    // On vous attend : la seule carte teintée (titres neutres). Un seul bouton plein : celui de la première ligne (la plus pressée)
    let firstBtn = true;
    const btn = () => { const c = firstBtn ? 'btn primary' : 'btn'; firstBtn = false; return c; };
    const waitHtml = waiting ? `
      <section class="card wait" id="today-wait">
        <div class="card-label wait-label"><span class="label-ico">${icon('bell', 15)}</span>${tr('On vous attend')}<span class="n">${waiting}</span></div>
        ${reqs.map((r) => `<div class="wait-row">
            <span class="wait-ico req-ico">${B.robotHeadHtml('wait-head')}</span>
            <div class="wait-text"><b>${tr(r.status === 'accepted' ? '{who} attend la réponse de votre {ai}' : '{who} veut utiliser votre {ai}', { who: `<span translate="no">${esc(B.person(r.requester_id).display_name)}</span>`, ai: esc(PROVIDERS[r.provider]?.label || r.provider) })}</b>
              <span class="meta">${projDot(B.project(r.project_id))}<span class="sep">·</span>${timeAgo(r.created_at)}</span></div>
            <button class="${btn()}" data-req="${r.id}">${tr('Voir')}</button>
          </div>`).join('')}
        ${wv.map((i) => {
          const voted = new Set(votes.filter((v) => v.item_id === i.id).map((v) => v.user_id)).size;
          return `<div class="wait-row">
            <span class="wait-ico">${icon('decision', 18)}</span>
            <div class="wait-text"><b>${tr('Vote : {title}', { title: `<span translate="no">${esc(i.title)}</span>` })}</b>
              <span class="meta">${projDot(B.project(i.project_id))}<span class="sep">·</span>${tr('se termine {when}', { when: esc(until(i)) })}${voted ? `<span class="sep">·</span>${tr(voted > 1 ? '{n} ont déjà voté' : '{n} a déjà voté', { n: voted })}` : ''}</span></div>
            <a class="${btn()}" href="#/p/${i.project_id}/projet/decider" data-vote-go="${i.id}">${tr('Voter')}</a>
          </div>`;
        }).join('')}
        ${mentions.map((n) => `<div class="wait-row">
            <span class="wait-ico">${icon('at', 18)}</span>
            <div class="wait-text"><b translate="no">${esc(n.text)}</b>
              <span class="meta">${n.project_id ? `${projDot(B.project(n.project_id))}<span class="sep">·</span>` : ''}${timeAgo(n.created_at)}</span></div>
            <button class="${btn()}" data-answer="${n.id}">${tr('Répondre')}</button>
          </div>`).join('')}
        ${dueNotes.map((n) => `<div class="wait-row">
            <span class="wait-ico">${icon('edit', 18)}</span>
            <div class="wait-text"><b translate="no">${esc((n.content || '').trim().split('\n')[0].slice(0, 140) || tr('Note vocale'))}</b>
              <span class="meta">${tr('Rappel de Mes notes')}<span class="sep">·</span>${timeAgo(n.remind_at)}</span></div>
            <a class="${btn()}" href="#/notes/${n.id}">${tr('Voir')}</a>
          </div>`).join('')}
      </section>` : '';

    // Les prochains pas (22/11, Amaury) : UNE tâche par projet (la plus pressée).
    // Une seule action par ligne (22/11, Apo) : « Mes tâches » = les tâches de ce projet filtrées sur moi (plus de « C'est fait » ni « Reporter »).
    const byProject = new Map();
    for (const t of tasks) if (B.project(t.project_id)) (byProject.get(t.project_id) || byProject.set(t.project_id, []).get(t.project_id)).push(t);
    const groups = [...byProject.entries()];
    const todoHtml = `
      <section class="card main-card next-card" id="today-todo">
        <div class="card-label mine"><span class="label-ico">${icon('route', 15)}</span>${tr('Les prochains pas')}</div>
        ${groups.length ? `<div class="next-list">${groups.map(([pid, list]) => {
          const t = list[0];
          return `<div class="next-row todo-row" data-id="${t.id}">
            <span class="meta next-proj">${projDot(B.project(pid))}</span>
            ${B.taskCodeHtml(t.title)}
            <button class="todo-title next-title" translate="no">${esc(B.taskTitleText(t.title))}</button>
            <div class="next-actions">${B.dueHtml(t.due_date)}
              ${list.length > 1 ? `<button class="btn link small" data-proj-tasks="${pid}">${tr(list.length - 1 > 1 ? '+ {n} autres dans ce projet' : '+ {n} autre dans ce projet', { n: list.length - 1 })}</button>`
                : `<button class="btn link small" data-proj-tasks="${pid}">${tr('Mes tâches')}</button>`}</div>
          </div>`;
        }).join('')}</div>
          ${tasks.length > groups.length ? `<button class="more-link" data-all>${tr('Toutes mes tâches ({n})', { n: tasks.length })}${icon('chevron', 16)}</button>` : ''}`
          : `<p class="muted calm">${tr("Rien à faire de votre côté pour l'instant. Dans un projet, prenez une tâche pour la retrouver ici.")}</p>`}
        ${weekHtml}
      </section>`; // plus de paysage sous la carte (22/11, Apo)

    // Vos projets : une porte par projet (où il en est, sa prochaine étape)
    const projHtml = `
      <section class="card" id="today-projects">
        <h2 class="card-label"><span class="label-ico">${icon('compass', 15)}</span>${tr('Vos projets')}</h2>
        <div class="doors door-rows">${B.projects.slice(0, 6).map((p) => {
          const path = B.pathOf(items.filter((i) => i.project_id === p.id));
          const line = path.next ? `${tr('Prochaine')} : <span translate="no">${esc(path.next.title)}</span>`
            : path.total ? tr('Toutes les étapes sont franchies') : tr("Pas encore d'étape sur le chemin");
          return `<a class="door tproj" href="#/p/${p.id}/projet">
            <span class="door-ico" style="background:${esc(p.color)}">${projectIcon(p, 20)}</span>
            <span class="door-text"><b translate="no">${esc(p.name)}</b><span>${line}</span></span>
            <span class="unread-badge hidden" data-unread="project:${p.id}"></span><span class="door-go">${icon('chevron', 16)}</span></a>`;
        }).join('')}</div>
        ${B.projects.length > 6 ? `<a href="#/projects" class="more-link">${tr('Voir tout')}${icon('chevron', 16)}</a>` : ''}
      </section>`;

    body.innerHTML = `<div class="today-grid"><div class="today-main">${todoHtml}</div><div class="today-side">${waitHtml}${projHtml}</div></div>`;
    // Les petites têtes de robot des demandes d'IA : vivantes, et contentes quand on survole « Voir » (robot.js)
    $$('.wait-row', body).forEach((row) => {
      if (!row.querySelector('[data-robot]')) return;
      const bot = B.bindRobotHead(row, { greet: false, small: true, tap: false });
      row.querySelector('[data-req]')?.addEventListener('pointerenter', () => bot.react('happy', 1200));
    });
    B.paintUnread(body);
    paintAmbient();
  };

  // UNE ligne d'ambiance sous le résumé (29/11) : « Autour du feu » si quelqu'un est en vocal (ensemble.js),
  // sinon la veillée (vendredi 15 h → dimanche) avec un seul lien « Lire le récap » (un menu s'il y a plusieurs projets)
  const paintAmbient = async () => {
    const box = $('#today-ambient', view);
    if (!box) return;
    if (await B.renderCampfire?.(box)) return;
    if (!(B.isVeillee?.() && B.projects.length)) { box.hidden = true; box.innerHTML = ''; return; }
    const ps = B.projects;
    box.innerHTML = `<div class="ambient-line"><span class="veillee-ico">${icon('flame', 14)}</span>
      <span class="ambient-text">${tr('C’est la veillée : le récap de la semaine est prêt')}</span>
      ${ps.length === 1 ? `<a class="btn small" href="#/p/${ps[0].id}/projet/veillee">${tr('Lire le récap')}</a>`
        : `<button class="btn small" data-veillee-pick aria-haspopup="menu">${tr('Lire le récap')}${icon('down', 14)}</button>`}</div>`;
    box.hidden = false;
    paintIcons(box);
    box.onclick = (e) => {
      const b = e.target.closest('[data-veillee-pick]');
      if (!b) return;
      const r = b.getBoundingClientRect();
      const m = B.popMenu(r.left, r.bottom + 6, ps.slice(0, 8).map((p) => `<a class="pop-item" href="#/p/${p.id}/projet/veillee">
        <i class="pop-dot" style="background:${esc(p.color || '')}"></i><span translate="no">${esc(p.name)}</span></a>`).join(''));
      m.onclick = () => B.closePopMenu();
      $('.pop-item', m)?.focus();
    };
  };

  // Clics : cocher, ouvrir, reporter, répondre, voir tout
  // (sur la page elle-même, recréée à chaque visite : #view, lui, reste en place)
  $('.today', view).addEventListener('click', async (e) => {
    const vote = e.target.closest('[data-vote-go]');
    if (vote) { B.pendingVote = vote.dataset.voteGo; return; } // « À décider » s'ouvre sur ce vote
    const see = e.target.closest('[data-req]');
    if (see) return B.openAiRequest(see.dataset.req);
    const answer = e.target.closest('[data-answer]');
    if (answer) {
      const n = mentions.find((x) => x.id === answer.dataset.answer);
      await B.sb.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', answer.dataset.answer);
      B.refreshBadge();
      if (n?.link) location.hash = n.link; else load();
      return;
    }
    if (e.target.closest('[data-all]')) return B.openMyTasks(load);
    const pt = e.target.closest('[data-proj-tasks]');
    if (pt) return B.myTasksInProject(pt.dataset.projTasks);
    const row = e.target.closest('.todo-row');
    if (!row) return;
    const t = tasks.find((x) => x.id === row.dataset.id);
    if (!t) return;
    // Toute la ligne ouvre la tâche (le titre reste un bouton pour le clavier) ; les liens et boutons gardent leur action
    if (e.target.closest('.todo-title') || !e.target.closest('a, button')) B.openTask(t, load);
  });

  await load();
  const soon = debounce(load, 400);
  B.live('today-tasks', 'tasks', `assignee_id=eq.${B.me.id}`, soon);
  B.onLeave(B.on('projects', soon));
  B.onLeave(B.on('notification', soon));
  B.onLeave(B.on('notification-read', soon));
  B.onLeave(B.on('requests', render)); // demandes d'IA : relues par B.refreshRequests (ui.js)
  B.onLeave(B.on('online', debounce(paintAmbient, 600))); // quelqu'un entre ou sort d'un vocal
};
