// Histoire 4 : le mémoire de groupe de Yanis, Clara et Mehdi. Personnes inventées.
(() => {
  const { icon, av, cheminHtml, cheminBeat, climb } = window.Histoires;
  const Y = { n: 'Yanis', c: 'c2' }, C = { n: 'Clara', c: 'c1' }, M = { n: 'Mehdi', c: 'c4' };
  const A = '../../app/assets/';
  const CH = { steps: ['Plan validé', 'Premier jet', 'Relecture', 'Rendu du PDF'], date: 'LE SOMMET · 12 JUIN', summit: 'La soutenance', team: [Y, C, M] };
  const ia = (name, bg, owner) => `<span class="av" style="background:${bg};position:relative">${name[0]}<span class="av sm ${owner.c}" style="position:absolute;right:-.45em;bottom:-.45em;width:1.15em;height:1.15em;font-size:.55em;border:.15em solid #FFFFFF">${owner.n[0]}</span></span>`;
  const task = (t, labs = '') => `<div class="card">${t}<span>${labs}</span></div>`;

  window.Histoires.mount(document.getElementById('video'), {
    label: 'Vidéo : trois étudiants mènent leur mémoire de groupe jusqu\'à la soutenance avec Bivouac',
    people: [Y, C, M],
    intro: { kicker: 'Des étudiants', title: 'Le mémoire de groupe de Yanis, Clara et Mehdi', summit: 'la soutenance du 12 juin', dur: 3500 },
    tools: [['chemin', 'Le chemin'], ['perso', 'Tâches par personne'], ['prio', 'Priorités et labels'], ['etape', 'Tâche reliée à une étape'], ['cal', 'Calendrier'],
      ['agenda', 'Ajouter à mon agenda'], ['jour', 'Aujourd\'hui'], ['avis', '2e avis d\'une IA'], ['corb', 'Corbeille'], ['voix', 'Parler à son IA'], ['connecteur', 'Son IA agit dans Bivouac'], ['visio', 'Visio'], ['ecran', 'Partage d\'écran'], ['veillee', 'La veillée']],
    beats: [
      cheminBeat(CH, A),
      { // 2. Qui fait quoi
        cap: 'Qui fait quoi ? <em>On le voit d\'un coup d\'œil.</em>', dur: 7000,
        html: `
          <div class="w" style="flex:1">
            <div class="w-h">${icon('check')} Tâches · Par personne</div>
            <div class="w-b"><div class="grid3">
              <div class="col pop" id="a"><span class="ch">${av(Y, 'sm')} Yanis <span class="muted" style="margin-left:auto">2</span></span>${task('Partie 1 : contexte', '<span class="lab step">Premier jet</span>')}${task('Bibliographie', '<span class="lab">sources</span>')}</div>
              <div class="col pop" id="b"><span class="ch">${av(C, 'sm')} Clara <span class="muted" style="margin-left:auto">2</span></span>${task('Partie 2 : enquête', '<span class="lab hi">Priorité haute</span><span class="lab step">Premier jet</span>')}${task('Questionnaire en ligne', '<span class="lab">enquête</span>')}</div>
              <div class="col pop" id="c"><span class="ch">${av(M, 'sm')} Mehdi <span class="muted" style="margin-left:auto">2</span></span>${task('Partie 3 : analyse', '<span class="lab step">Premier jet</span>')}${task('Diaporama', '<span class="lab">soutenance</span>')}</div>
            </div></div>
          </div>`,
        steps: [[300, (S) => { S.on('#a'); S.tool('perso'); }], [800, (S) => S.on('#b')], [1300, (S) => S.on('#c')], [2600, (S) => S.tool('prio')]]
      },
      { // 3. Une tâche reliée à une étape, les échéances dans l'agenda
        cap: 'Chaque partie <em>fait avancer une étape.</em>', dur: 8800,
        html: `
          <div class="w" style="flex:1">
            <div class="w-h">${icon('flag')} Étape : Premier jet <small>15 avril</small></div>
            <div class="w-b" style="gap:.45em">
              <span class="muted" id="cnt">1 tâche faite sur 3</span>
              <div class="row">${icon('check')} <span class="done-t">Partie 1 : contexte</span><span class="r">${av(Y, 'sm')}</span></div>
              <div class="row hl" id="t2">${icon('check')} Partie 2 : enquête<span class="r">${av(C, 'sm')}</span></div>
              <div class="row">${icon('check')} Partie 3 : analyse<span class="r">${av(M, 'sm')}</span></div>
              <span class="btn o pop" id="ag" style="align-self:flex-start">${icon('cal')} Ajouter à mon agenda</span>
            </div>
          </div>
          <div class="w pop" id="cw" style="flex:1">
            <div class="w-h">${icon('cal')} Calendrier · avril</div>
            <div class="w-b"><div class="cal">
              ${[7, 8, 9, 10, 11, 12, 13].map((d) => `<span>${d}${d === 9 ? '<i class="ev">Réunion</i>' : ''}${d === 12 ? '<i class="ev t">Questionnaire</i>' : ''}</span>`).join('')}
              ${[14, 15, 16, 17, 18, 19, 20].map((d) => `<span>${d}${d === 15 ? '<i class="ev" style="background:#B4560A">Premier jet</i><i class="ev t">Partie 2</i>' : ''}</span>`).join('')}
            </div>
            <div class="row pop" id="ics" style="margin-top:.6em;background:#F2F8F9">${icon('file')} partie-2-enquete.ics <span class="r ok">ajouté à l'agenda de Clara</span></div></div>
          </div>`,
        steps: [[400, (S) => { S.on('#t2'); S.tool('etape'); }], [1700, (S) => { S.on('#cw'); S.tool('cal'); }], [2800, (S) => S.on('#ag')],
          [3300, (S) => S.move('#ag')], [3800, (S) => { S.click(); S.on('#ics'); S.hideCur(); S.tool('agenda'); S.cap('Les échéances <em>arrivent dans l\'agenda.</em>'); }]]
      },
      { // 4. Aujourd'hui : un seul prochain pas
        cap: 'Chaque matin, <em>un seul prochain pas.</em>', dur: 7400,
        html: `
          <div class="w" style="flex:1">
            <div class="w-h">Bonjour Clara ☀️ <small>Aujourd'hui</small></div>
            <div class="w-b" style="gap:.55em">
              <span class="muted">Les prochains pas</span>
              <div class="row" id="n1" style="transition:opacity .4s">${icon('flag')} <span><b>Mémoire</b> · Écrire la conclusion de la partie 2</span><span class="r"><span class="btn o" id="fin" style="font-size:.85em;padding:.25em .6em">Terminer</span></span></div>
              <div class="row pop" id="n2" style="background:#F2F8F9">${icon('flag')} <span><b>Mémoire</b> · Relire la partie 1 de Yanis</span><span class="r">ensuite</span></div>
              <div class="row">${icon('flag')} <span><b>Asso photo</b> · Choisir les photos de l'expo</span></div>
              <span class="muted" style="margin-top:.3em">On vous attend</span>
              <div class="row">${av(M, 'sm')} Mehdi vous a cité : « tu valides le plan du diapo ? »</div>
            </div>
          </div>`,
        steps: [[300, (S) => S.tool('jour')], [1600, (S) => S.move('#fin')], [2100, (S) => { S.click(); S.html('#fin', '✓'); S.$('#n1').style.opacity = .45; }],
          [2700, (S) => { S.hideCur(); S.on('#n2'); }]]
      },
      { // 5. Le 2e avis d'une IA, et la corbeille
        cap: 'L\'introduction ? <em>Une IA la relit.</em>', dur: 8400,
        html: `
          <div class="w" style="flex:1.2">
            <div class="w-h">${icon('flag')} Atelier IA</div>
            <div class="w-b" style="gap:.6em;justify-content:flex-end">
              <div class="msg">${av(Y)}<div><div class="n">Yanis<span>21:40</span></div><p>Voici l'introduction, qui peut la relire ?</p></div></div>
              <div class="msg pop" id="m2" style="background:#F1FAF6;border-left:.25em solid #10A37F;padding:.5em .6em;border-radius:.6em">${ia('ChatGPT', '#10A37F', C)}<div><div class="n">ChatGPT de Clara <span class="tag">IA</span><span>21:44</span></div>
                <p>3 remarques : la problématique arrive trop tard, une source manque page 2, et la dernière phrase annonce le plan.</p></div></div>
            </div>
          </div>
          <div class="w pop" id="cb" style="flex:.85">
            <div class="w-h">${icon('folder')} Corbeille <small>30 jours</small></div>
            <div class="w-b" style="gap:.5em">
              <div class="row" id="ch3">${icon('file')} Chapitre 3.docx <span class="r">supprimé par erreur</span></div>
              <span class="btn o" id="rs" style="align-self:flex-start">Restaurer</span>
              <span class="ok pop" id="ok">Restauré dans Documents ✓</span>
            </div>
          </div>`,
        steps: [[600, (S) => { S.on('#m2'); S.tool('avis'); }], [3300, (S) => { S.on('#cb'); S.cap('Mehdi efface un chapitre ? <em>La corbeille le garde.</em>'); }],
          [4100, (S) => S.move('#rs')], [4600, (S) => { S.click(); S.on('#ok'); S.$('#ch3').style.opacity = .45; S.hideCur(); S.tool('corb'); }]]
      },
      window.Histoires.voiceBeat({ // 6. Mehdi parle à son IA en rentrant (appli Claude, connecteur)
        cap: 'En rentrant à pied, <em>Mehdi parle à son IA.</em>', cap2: 'Son Claude <em>range et prévient.</em>',
        app: 'Claude', color: '#D97757', owner: M,
        ask: '« Qu\'est-ce qu\'il me reste avant la relecture ? Range mes sources dans un dossier Bibliographie, et préviens Yanis et Clara. »',
        acts: ['Lit ses tâches et le chemin', 'Crée le dossier « Bibliographie »', 'Dépose « Sources chapitre 3.md »', 'Écrit à @Yanis et @Clara dans l\'Atelier IA'],
        reply: '« Il te reste 2 tâches : le chapitre 3 pour jeudi, et les graphiques. Tes sources sont rangées. »',
        side: `
          <div class="w pop" id="dd"><div class="w-h">${icon('folder')} Documents › Bibliographie</div>
            <div class="w-b"><div class="row">${icon('file')} Sources chapitre 3.md <span class="r">${ia('Claude', '#D97757', M)} via connecteur</span></div></div></div>
          <div class="w pop" id="at" style="flex:1"><div class="w-h">${icon('flag')} Atelier IA <small>Mémoire</small></div>
            <div class="w-b" style="justify-content:flex-end">
              <div class="msg" style="background:#FFF8F1;border-left:.25em solid #F28C28;padding:.5em .6em;border-radius:.6em">${ia('Claude', '#D97757', M)}<div><div class="n">Claude de Mehdi <span class="tag">IA</span><span>18:40</span></div>
                <p><b style="color:#0B5E72">@Yanis</b> <b style="color:#0B5E72">@Clara</b> Les 18 sources du chapitre 3 sont dans Documents › Bibliographie.</p></div></div>
            </div></div>`,
        onAct: { 2: (S) => S.on('#dd'), 3: (S) => S.on('#at') }
      }),
      { // 7. La répétition en visio
        cap: 'La veille, <em>on répète la soutenance en visio.</em>', dur: 7200,
        html: `
          <div class="share pop" id="sh" style="flex:1">
            <span class="sh">Clara partage son écran : Soutenance.pdf</span>
            <div class="slide"><span class="muted">Diapo 4 sur 12</span><h4>L'enquête : 312 réponses</h4>
              <div style="display:flex;align-items:flex-end;gap:.6em;height:5.5em">${[55, 80, 42, 68, 30].map((h) => `<span style="flex:1;height:${h}%;background:#12809A;border-radius:.3em .3em 0 0"></span>`).join('')}</div></div>
          </div>
          <div style="flex:0 0 24%;display:flex;flex-direction:column;gap:.5em">
            <div class="tile pop" id="v1" style="flex:1">${av(Y)}<span class="nm">Yanis</span></div>
            <div class="tile pop" id="v2" style="flex:1">${av(M)}<span class="nm">Mehdi</span></div>
          </div>`,
        steps: [[300, (S) => { S.on('#v1'); S.on('#v2'); S.tool('visio'); }], [1000, (S) => { S.on('#sh'); S.tool('ecran'); }], [2800, (S) => S.on('#v2', 'talk')]]
      },
      { // 7. Le sommet, puis la veillée
        cap: '12 juin : <em>la soutenance.</em>', dur: 11000,
        html: cheminHtml(CH, A, `
          <div class="toast" id="ts">🎓 Sommet atteint : soutenance réussie, 16/20 !</div>
          <div class="w pop" id="vl" style="position:absolute;left:2%;bottom:5%;width:48%">
            <div class="w-h">${icon('moon')} La veillée <small>la semaine du projet</small></div>
            <div class="w-b" style="gap:.4em">
              <div class="row">${icon('flag')} 2 étapes franchies, dont le sommet</div>
              <div class="row">${icon('check')} 14 tâches terminées</div>
              <div class="row">${av(C, 'sm')} Clara a débloqué l'enquête</div>
            </div>
          </div>`),
        steps: [[300, (S) => climb(S)], [5700, (S) => { S.on('#ts'); S.confetti(); }],
          [7800, (S) => { S.off('#ts'); S.on('#vl'); S.tool('veillee'); S.cap('Dimanche, <em>la veillée fait le bilan.</em>'); }]]
      }
    ]
  });
})();
