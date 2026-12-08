// =====================================================================
// planifier.js — rappels et messages programmés (v0.8.82, migration 049)
//   B.pickWhen({ title, person })  : fenêtre « Quand ? » (dans 1 h, ce soir, demain 9 h, lundi 9 h, à son réveil, une date)
//   B.wakeUpTime(person)           : prochain 8 h chez la personne (son fuseau), pour « Envoyer à son réveil »
//   B.addReminder({ text, link, projectId, when }) : « Me le rappeler » ; la base le livre dans la cloche à l'heure dite
//   B.dayChoices(due) : « La veille de l'échéance, Demain, Dans 3 jours, Dans 1 semaine… » (à 9 h)
//   B.remindTask(task, when) / B.taskReminders(task) : rappel d'une tâche, pour moi seulement (v0.9.16 ; cloche, pas de notification app fermée)
//   B.bindScheduler(form, ta, { channelId | recipientId, person, onSent }) : bouton horloge à côté d'Envoyer
//     + liste « Messages programmés » au-dessus de la zone d'écriture (Annuler).
// Les envois se font côté serveur (pg_cron, chaque minute), au nom de l'auteur, même app fermée.
// =====================================================================

/** Prochain 8 h (heure de la personne) ; null si elle n'a pas de fuseau */
B.wakeUpTime = (person, now = new Date()) => {
  const off = B.tzOffset?.(person?.timezone, now);
  if (off == null) return null;
  const local = new Date(now.getTime() + off * 60000); // champs UTC = heure chez elle
  let target = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), 8, 0) - off * 60000;
  if (target <= now.getTime() + 60000) target += 24 * 3600000;
  return new Date(target);
};

/** « mardi 26 novembre à 09:00 » */
B.whenText = (d) => new Date(d).toLocaleString(B.locale(), { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

const at = (days, h, m = 0) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, m, 0, 0); return d; };

/** Fenêtre « Quand ? » ; résout une Date (dans le futur) ou null */
/** Choix en jours, toujours à 9 h (rappel d'une tâche, v0.9.16, Amaury : « dans tant de jours, rappelle-moi ») ;
 *  due = échéance (AAAA-MM-JJ) → « La veille de l'échéance » en premier si elle est encore à venir. [[texte, Date, mis en avant]] */
B.dayChoices = (due = null, now = new Date()) => {
  const eve = due ? (() => { const d = new Date(`${due}T09:00:00`); d.setDate(d.getDate() - 1); return d; })() : null;
  return [
    ...(eve && eve > new Date(now.getTime() + 3600000) ? [[tr('La veille de l’échéance'), eve, true]] : []),
    [tr('Demain à 9 h'), at(1, 9)],
    [tr('Dans 2 jours'), at(2, 9)],
    [tr('Dans 3 jours'), at(3, 9)],
    [tr('Dans 1 semaine'), at(7, 9)],
    [tr('Dans 2 semaines'), at(14, 9)]
  ];
};

B.pickWhen = ({ title, person = null } = {}) => new Promise((resolve) => {
  const now = new Date();
  const choices = [
    [tr('Dans 1 heure'), new Date(now.getTime() + 3600000)],
    [tr('Dans 3 heures'), new Date(now.getTime() + 3 * 3600000)],
    ...(now.getHours() < 17 ? [[tr('Ce soir à 18 h'), at(0, 18)]] : []),
    [tr('Demain à 9 h'), at(1, 9)],
    [tr('Lundi à 9 h'), at(((8 - now.getDay()) % 7) || 7, 9)]
  ];
  const lt = person && B.localTime?.(person);
  const wake = person && lt?.night ? B.wakeUpTime(person) : null;
  if (wake) choices.unshift([tr('À son réveil (8 h chez {name})', { name: person.display_name }), wake, true]);
  const local = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const m = B.modal(`<h2>${esc(title || tr('Quand ?'))}</h2>
    <div class="when-list">${choices.map(([label, d, star], i) => `<button type="button" class="when-opt ${star ? 'star' : ''}" data-i="${i}">
      <strong>${star ? icon('moon', 14) + ' ' : ''}${esc(label)}</strong><small>${esc(B.whenText(d))}</small></button>`).join('')}</div>
    <form class="when-custom"><label for="when-at">${tr('Ou choisir une date et une heure')}</label>
      <div class="when-row"><input id="when-at" type="datetime-local" min="${local(new Date(now.getTime() + 120000))}" value="${local(at(1, 9))}" required />
      <button class="btn primary" type="submit">${tr('Valider')}</button></div></form>
    <div class="actions"><button type="button" class="btn" data-close>${tr('Annuler')}</button></div>`);
  $('[data-close]', m).onclick = () => { B.closeModal(); resolve(null); };
  $$('.when-opt', m).forEach((b) => (b.onclick = () => { B.closeModal(); resolve(choices[Number(b.dataset.i)][1]); }));
  $('.when-custom', m).onsubmit = (e) => {
    e.preventDefault();
    const d = new Date($('#when-at', m).value);
    if (!(d > new Date())) return B.toast(tr('Choisissez un moment dans le futur.'), { type: 'error' });
    B.closeModal(); resolve(d);
  };
});

/** « Me le rappeler » : choisit le moment, puis la base le livre dans la cloche */
B.addReminder = async ({ text, link = null, projectId = null, when = null }) => {
  when = when || await B.pickWhen({ title: tr('Me le rappeler…') });
  if (!when) return false;
  const { error } = await B.sb.from('reminders').insert({ text: String(text).slice(0, 500), link, project_id: projectId, remind_at: when.toISOString() });
  if (error) { B.error(error); return false; }
  B.toast(tr('Rappel prévu {when}.', { when: B.whenText(when) }), { type: 'success' });
  return true;
};

/** Adresse qui rouvre une tâche (onglet Tâches + sa fenêtre) : lien du rappel */
B.taskLink = (task) => `#/p/${task.project_id}/taches/t-${task.id}`;
/** Mes rappels pas encore arrivés pour cette tâche (personne d'autre ne les voit : règle reminders_select) */
B.taskReminders = async (task) => {
  const { data } = await B.sb.from('reminders').select('*').eq('link', B.taskLink(task)).is('sent_at', null).order('remind_at');
  return (data || []).filter((r) => r.link === B.taskLink(task) && !r.sent_at);
};
/** « Me rappeler » d'une tâche à un moment donné : pour moi seulement, dans la cloche (pas de notification app fermée, choix d'Amaury) */
B.remindTask = (task, when) => B.addReminder({
  when,
  text: tr('Rappel : « {title} » ({project})', { title: B.taskTitleText(task.title), project: B.project(task.project_id)?.name || '' }),
  link: B.taskLink(task), projectId: task.project_id
});

/**
 * Bouton « Programmer l'envoi » à côté d'Envoyer + la liste des messages programmés de cette conversation.
 * target = { channelId } (salon d'équipe) ou { recipientId, person } (message privé).
 */
B.bindScheduler = (form, ta, { channelId = null, recipientId = null, person = null, hasFiles = () => false, replyTo = () => null } = {}) => {
  const send = $('button[type=submit]', form);
  const btn = h(`<button type="button" class="icon-btn schedule-btn" title="${esc(tr('Programmer l’envoi'))}" aria-label="${esc(tr('Programmer l’envoi'))}">${icon('clock', 18)}</button>`);
  send.before(btn);
  const bar = h('<div class="scheduled-bar hidden"></div>');
  form.prepend(bar);
  let list = [];
  const load = async () => {
    let q = B.sb.from('scheduled_messages').select('*').is('sent_at', null).order('send_at');
    q = channelId ? q.eq('channel_id', channelId) : q.eq('recipient_id', recipientId);
    const { data, error } = await q;
    if (error) return; // migration 049 pas encore là : rien à montrer
    list = data || [];
    paint();
  };
  const paint = () => {
    if (!form.isConnected) return;
    bar.classList.toggle('hidden', !list.length);
    bar.innerHTML = list.length ? `<details><summary>${icon('clock', 14)} ${tr(list.length > 1 ? '{n} messages programmés' : '{n} message programmé', { n: list.length })}</summary>
      ${list.map((x) => `<div class="sched-row"><span class="sched-when">${esc(B.whenText(x.send_at))}</span>
        <span class="sched-text" translate="no">${esc(x.content.replace(/\s+/g, ' ').slice(0, 90))}</span>
        ${x.error ? `<span class="sched-err">${tr('Non envoyé')}</span>` : ''}
        <button type="button" class="link small" data-sched-cancel="${x.id}">${tr('Annuler')}</button></div>`).join('')}</details>` : '';
    paintIcons(bar);
  };
  bar.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-sched-cancel]');
    if (!b) return;
    const row = list.find((x) => x.id === b.dataset.schedCancel);
    const { error } = await B.sb.from('scheduled_messages').delete().eq('id', b.dataset.schedCancel);
    if (error) return B.error(error);
    list = list.filter((x) => x.id !== b.dataset.schedCancel);
    paint();
    // on rend le texte, pour le modifier ou l'envoyer tout de suite
    if (row && !ta.value.trim()) { ta.value = row.content; ta.dispatchEvent(new Event('input', { bubbles: true })); }
    B.toast(tr('Envoi programmé annulé.'), { timeout: 2500 });
  });
  btn.onclick = async () => {
    const content = ta.value.trim();
    if (!content) return B.toast(tr('Écrivez d’abord le message à programmer.'), { type: 'error' });
    if (hasFiles()) return B.toast(tr('Un message programmé ne peut pas encore contenir de fichier : envoyez les fichiers tout de suite.'), { type: 'error', timeout: 6000 });
    const when = await B.pickWhen({ title: tr('Programmer l’envoi'), person });
    if (!when) return;
    const row = { content: content.slice(0, 4000), send_at: when.toISOString(), ...(channelId ? { channel_id: channelId } : { recipient_id: recipientId }) };
    const r = replyTo();
    if (r && channelId) row.reply_to = r;
    const { data, error } = await B.sb.from('scheduled_messages').insert(row).select().single();
    if (error) return B.error(error);
    ta.value = '';
    B.grammarReset?.(ta);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    list.push(data); list.sort((a, b) => a.send_at.localeCompare(b.send_at)); paint();
    B.toast(tr('Message programmé {when}.', { when: B.whenText(when) }), { type: 'success' });
  };
  load();
  const timer = setInterval(load, 60000); // un message parti disparaît de la liste
  B.onLeave(() => clearInterval(timer));
  return { reload: load };
};

// ---------------------------------------------------------------------
// « Ajouter à mon agenda » (v0.9.16, Amaury) : un fichier .ics que l'agenda de la personne ouvre (Google, Outlook,
// iPhone, Android). Une COPIE : rien n'est relié, rien ne part chez Google ou Microsoft. Pas d'alerte dans le fichier
// (choix d'Amaury : pas de notification hors de l'app). Heures du calendrier = heure de l'appareil (« flottantes »).
// ---------------------------------------------------------------------
const APP_PAGE = 'https://www.bivouac-tech.com/app/';
/** Texte d'un champ .ics : \ ; , et retours à la ligne protégés */
const icsText = (v) => String(v || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
/** Lignes de plus de 75 octets repliées (norme iCalendar), sans couper un caractère */
const icsFold = (line) => {
  const out = [];
  let cur = '', bytes = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (bytes + n > 73) { out.push(cur); cur = ' '; bytes = 1; }
    cur += ch; bytes += n;
  }
  out.push(cur);
  return out.join('\r\n');
};
/**
 * Le contenu du fichier. day = 'AAAA-MM-JJ' ; start / end = 'HH:MM' (vides = toute la journée).
 * uid = identifiant stable (même tâche = même événement : l'agenda remplace l'ancienne copie si on l'ajoute à nouveau).
 */
B.icsFile = ({ uid, title, description = '', day, start = '', end = '', link = '' }) => {
  const d = String(day).replace(/-/g, '');
  const t = (h) => String(h).slice(0, 5).replace(':', '') + '00';
  let when;
  if (start) {
    const e = end && end > start ? end : `${String((Number(start.slice(0, 2)) + 1) % 24).padStart(2, '0')}${start.slice(2, 5)}`;
    const dayEnd = e > start ? d : (() => { const x = new Date(`${day}T12:00:00`); x.setDate(x.getDate() + 1); return x.toISOString().slice(0, 10).replace(/-/g, ''); })();
    when = [`DTSTART:${d}T${t(start)}`, `DTEND:${dayEnd}T${t(e)}`];
  } else {
    const x = new Date(`${day}T12:00:00`); x.setDate(x.getDate() + 1);
    when = [`DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${x.toISOString().slice(0, 10).replace(/-/g, '')}`];
  }
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const url = link ? APP_PAGE + link : '';
  const desc = [description, url].filter(Boolean).join('\n\n');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//BIVOUAC-TECH//Bivouac//FR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT', `UID:${uid}@bivouac-tech.com`, `DTSTAMP:${stamp}`, ...when, `SUMMARY:${icsText(title)}`,
    ...(desc ? [`DESCRIPTION:${icsText(desc)}`] : []), ...(url ? [`URL:${url}`] : []), 'END:VEVENT', 'END:VCALENDAR']
    .map(icsFold).join('\r\n') + '\r\n';
};
/** Télécharge le fichier : l'appareil propose de l'ouvrir dans son agenda */
B.addToAgenda = (ev) => {
  if (!ev.day) return B.toast(tr('Donnez d’abord une date.'), { type: 'error' });
  const blob = new Blob([B.icsFile(ev)], { type: 'text/calendar;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${(String(ev.title).replace(/[\\/:*?"<>|\n\r]+/g, ' ').trim() || 'bivouac').slice(0, 60)}.ics`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  B.toast(tr('Fichier prêt : ouvrez-le pour l’ajouter à votre agenda.'), { type: 'success' });
};
