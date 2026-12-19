// Histoire 2 : les 40 ans de Marc, en surprise. Personnes inventées.
(() => {
  const { icon, av, ia, cheminHtml, cheminBeat, climb, voiceBeat } = window.Histoires;
  const J = { n: 'Julie', c: 'c1' }, T = { n: 'Tom', c: 'c2' }, S_ = { n: 'Sarah', c: 'c6' };
  const A = '../../app/assets/';
  const CH = { steps: ['Date choisie', 'Gîte réservé', 'Cagnotte bouclée', 'Invités prévenus'], date: 'LE SOMMET · SAMEDI 14', summit: 'La fête surprise de Marc', team: [J, T, S_] };
  const wave = (n, id, seed = 3) => `<span class="wave" id="${id}">${Array.from({ length: n }, (_, i) => `<i style="height:${25 + ((i * seed * 37) % 70)}%"></i>`).join('')}</span>`;
  const PLAY = '<svg viewBox="0 0 24 24"><path d="M7 5v14l12-7z" fill="currentColor"/></svg>';
  const tick = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7"/></svg>';
  const lightWave = (S, id, ms) => { const bars = [...S.$(`#${id}`).children]; S.anim(ms, (t) => bars.forEach((b, i) => b.classList.toggle('on', i / bars.length <= t))); };

  window.Histoires.mount(document.getElementById('video'), {
    label: 'Vidéo : trois amis préparent les 40 ans de Marc en surprise avec Bivouac',
    people: [J, T, S_],
    intro: { kicker: 'Entre amis', title: 'Les 40 ans de Marc, en surprise', summit: 'Marc ne se doute de rien', dur: 3500 },
    tools: [['chemin', 'Le chemin'], ['notes', 'Mes notes'], ['vocal', 'Note vocale transcrite'], ['transf', 'Transformer une note'], ['vote', 'Vote à choix multiple'],
      ['secret', 'Un salon rien qu\'à vous'], ['msgvoc', 'Messages vocaux'], ['gif', 'GIF et réactions'], ['pin', 'Message épinglé'], ['voix', 'Parler à son IA'], ['connecteur', 'Son IA agit dans Bivouac'], ['taches', 'Tâches réparties'],
      ['tel', 'Sur le téléphone'], ['lu', 'Vu par…'], ['rappel', 'Me rappeler'], ['docs', 'Dossier commun'], ['lien', 'Lien de partage sans compte']],
    beats: [
      cheminBeat(CH, A),
      { // 2. L'idée dans le métro
        cap: 'L\'idée tombe <em>dans le métro.</em>', dur: 7000,
        html: `
          <div style="flex:1;display:flex;flex-direction:column;justify-content:center;gap:.8em;color:#FFFFFF;padding-right:1em">
            <span class="pop" id="q1" style="font-size:1.35em;font-weight:700;line-height:1.45;color:#C9D6E0">Julie n'a pas le temps d'écrire.<br>Elle appuie sur le micro et parle.</span>
            <span class="pop" id="q2" style="font-size:1.05em;font-weight:600;color:#8FA5B6">${icon('lock')} Mes notes sont privées : personne d'autre ne les voit.</span>
          </div>
          <div class="phone">
            <div class="ph-h">${icon('note')} Mes notes <span class="muted" style="margin-left:auto">${icon('lock')}</span></div>
            <div class="ph-b">
              <div class="vp"><span class="pl" style="background:#C0392B">${icon('mic')}</span>${wave(26, 'w1')}<small id="tm">0:00</small></div>
              <div class="row" style="min-height:7.5em;align-items:flex-start;font-weight:500;font-size:.92em;line-height:1.45"><span id="tx"></span></div>
              <span class="muted pop" id="q3">Le texte s'écrit pendant qu'elle parle.</span>
            </div>
          </div>`,
        steps: [[300, (S) => { S.on('#q1'); S.tool('notes'); }], [600, (S) => { lightWave(S, 'w1', 3400); S.anim(3400, (t) => S.txt('#tm', `0:${String(Math.round(t * 9)).padStart(2, '0')}`)); }],
          [800, (S) => { S.type('#tx', 'Et si on fêtait les 40 ans de Marc au gîte du lac ? En surprise, avec tout le monde…', 3000); S.tool('vocal'); }],
          [3600, (S) => S.on('#q3')], [4600, (S) => S.on('#q2')]]
      },
      { // 3. Transformer en vote
        cap: 'Le soir, la note <em>devient un vote.</em>', dur: 8200,
        html: `
          <div class="w" style="flex:.85;position:relative">
            <div class="w-h">${icon('note')} La note de Julie</div>
            <div class="w-b">
              <p style="margin:0;font-weight:500;line-height:1.45">Et si on fêtait les 40 ans de Marc au gîte du lac ? En surprise, avec tout le monde…</p>
              <span class="btn o" id="tf" style="align-self:flex-start">Transformer</span>
              <span class="ok pop" id="trd">Traitée · devenue un vote dans « Les 40 ans de Marc »</span>
            </div>
            <div class="menu pop" id="mn" style="left:1em;top:8.8em">
              <span>${icon('check')} Tâche</span><span>${icon('note')} Idée</span><span id="mv">${icon('check')} Décision au vote</span><span>${icon('cal')} Événement</span>
            </div>
          </div>
          <div class="w pop" id="vw" style="flex:1.15">
            <div class="w-h">${icon('check')} Quelle date ? <small>plusieurs choix possibles</small></div>
            <div class="w-b" style="gap:.5em">
              ${[['Samedi 7', 'd7'], ['Samedi 14', 'd14'], ['Samedi 21', 'd21']].map(([t, id]) => `<div class="opt" id="${id}"><i class="bar"></i><span class="box" id="b${id}">${tick}</span><span>${t}</span><span class="pc" id="p${id}"></span></div>`).join('')}
              <span class="muted" id="vs">Chacun coche les dates qui l'arrangent.</span>
            </div>
          </div>`,
        steps: [[500, (S) => S.move('#tf')], [1000, (S) => { S.click(); S.on('#mn'); }], [1500, (S) => S.move('#mv')], [1900, (S) => S.on('#mv')],
          [2300, (S) => { S.click(); S.off('#mn'); S.on('#trd'); S.on('#vw'); S.tool('transf'); }],
          [3200, (S) => S.move('#bd14')], [3600, (S) => { S.click(); S.on('#bd14'); }], [3900, (S) => S.move('#bd21')], [4300, (S) => { S.click(); S.on('#bd21'); S.hideCur(); S.tool('vote'); }],
          [4900, (S) => { S.width('#d14 .bar', '100%'); S.txt('#pd14', '3 sur 3'); S.width('#d21 .bar', '33%'); S.txt('#pd21', '1'); S.width('#d7 .bar', '33%'); S.txt('#pd7', '1'); }],
          [5900, (S) => { S.on('#d14', 'win'); S.html('#vs', '<span class="ok">Décidé : samedi 14, tout le monde est libre</span>'); }]]
      },
      { // 4. Le salon secret
        cap: 'Un salon <em>dont Marc ne sait rien.</em>', dur: 8800,
        html: `
          <div class="w" style="flex:1">
            <div class="w-h">${icon('hash')} surprise-marc <small>${icon('lock')} Marc n'est pas dans ce projet</small></div>
            <div class="w-b" style="gap:.55em">
              <div class="pinbar pop" id="pn">📌 Code secret : « opération 40 ». On ne dit rien à Marc !</div>
              <div class="msg pop" id="m1">${av(T)}<div style="flex:1"><div class="n">Tom<span>21:14</span></div>
                <div class="vp" style="max-width:20em;margin-top:.3em"><span class="pl">${PLAY}</span>${wave(24, 'w2', 5)}<small>0:12</small></div></div></div>
              <div class="msg pop" id="m2">${av(S_)}<div><div class="n">Sarah<span>21:16</span></div><div class="gif" style="margin-top:.3em">Il va être trop content</div>
                <span class="react zoom" id="rc">😂 2 · 🎉 3</span></div></div>
              <div class="msg pop" id="m3">${av(J)}<div><div class="n">Julie<span>21:18</span></div><p>Je réserve le gîte demain matin 🏡</p></div></div>
            </div>
          </div>`,
        steps: [[300, (S) => S.tool('secret')], [700, (S) => S.on('#m1')], [1300, (S) => { lightWave(S, 'w2', 2600); S.tool('msgvoc'); }],
          [3300, (S) => S.on('#m2')], [4300, (S) => { S.on('#rc'); S.tool('gif'); }], [5200, (S) => S.on('#m3')], [6200, (S) => { S.on('#pn'); S.tool('pin'); }]]
      },
      voiceBeat({ // 5. Tom demande à son IA ce qu'il a raté (appli ChatGPT, connecteur)
        cap: 'Sur le canapé, <em>Tom demande à son IA.</em>', cap2: 'Son ChatGPT <em>résume et agit.</em>',
        app: 'ChatGPT', color: '#10A37F', owner: T,
        ask: '« Qu\'est-ce que j\'ai raté sur l\'anniv de Marc ? Et ajoute-moi une tâche : récupérer le gâteau samedi matin. »',
        acts: ['Regarde ce qui a changé depuis jeudi', 'Lit le vote et le salon #surprise-marc', 'Crée la tâche « Récupérer le gâteau » pour Tom'],
        reply: '« Le samedi 14 a gagné et le gîte est réservé. Ta tâche est ajoutée pour samedi matin. »',
        side: `
          <div class="w pop" id="lu"><div class="w-h">${icon('note')} Ce que son IA a lu <small>depuis jeudi</small></div>
            <div class="w-b" style="gap:.4em">
              <div class="row">${icon('check')} Vote : samedi 14 l'emporte <span class="r">3 voix</span></div>
              <div class="row">${icon('hash')} surprise-marc <span class="r">23 messages</span></div>
              <div class="row">${icon('flag')} Gîte réservé <span class="r">étape franchie</span></div>
            </div></div>
          <div class="w pop" id="nt" style="flex:1"><div class="w-h">${icon('check')} Tâches <small>Les 40 ans de Marc</small></div>
            <div class="w-b"><div class="row hl">Récupérer le gâteau<span class="r">${av(T, 'sm')} sam. 9 h</span></div>
              <span class="muted">Créée par le ChatGPT de Tom · via connecteur</span></div></div>`,
        onAct: { 0: (S) => S.on('#lu'), 2: (S) => S.on('#nt') }
      }),
      { // 6. Qui apporte quoi, au téléphone
        cap: 'Qui apporte quoi ? <em>Chacun prend sa tâche.</em>', dur: 7600,
        html: `
          <div class="phone">
            <div class="ph-h">${icon('check')} Tâches <small class="muted" style="margin-left:auto">À faire</small></div>
            <div class="ph-b" style="gap:.45em">
              ${[['g', 'Le gâteau', S_], ['p', 'La playlist', T], ['d', 'La déco', J], ['c', 'La cagnotte', J]].map(([id, t, p]) => `<div class="row" id="r${id}" style="font-size:.86em;padding:.45em .6em">${av(p, 'sm')}<span id="x${id}">${t}</span><span class="r"><span class="btn o" id="k${id}" style="font-size:.85em;padding:.25em .55em">Terminer</span></span></div>`).join('')}
              <span class="ok pop" id="bj" style="text-align:center;margin-top:.3em">Tâche terminée · Annuler</span>
            </div>
          </div>
          <div style="flex:1;display:flex;flex-direction:column;justify-content:center;gap:.9em;padding-left:1em">
            <div class="w pop" id="ms">
              <div class="w-b"><div class="msg">${av(J)}<div><div class="n">Julie<span>mercredi</span></div><p>J'ai mis la liste dans Tâches, prenez ce que vous voulez 🙂</p>
                <span class="muted pop" id="vu" style="display:inline-flex;align-items:center;gap:.3em;margin-top:.3em">✓✓ Vu par Tom et Sarah</span></div></div></div>
            </div>
          </div>`,
        steps: [[300, (S) => S.tool('tel')], [600, (S) => { S.on('#ms'); }], [1500, (S) => { S.on('#vu'); S.tool('lu'); }], [2400, (S) => S.tool('taches')],
          [2900, (S) => S.move('#kp')], [3400, (S) => { S.click(); S.html('#kp', '✓'); S.on('#xp', 'done-t'); S.on('#bj'); }],
          [4400, (S) => S.move('#kg')], [4900, (S) => { S.click(); S.html('#kg', '✓'); S.on('#xg', 'done-t'); S.hideCur(); S.txt('#bj', '2 tâches terminées sur 4'); }]]
      },
      { // 6. Le rappel de la cagnotte
        cap: 'La veille, <em>le rappel pour la cagnotte.</em>', dur: 7000,
        html: `
          <div class="w" style="flex:1;position:relative">
            <div class="w-h">${icon('hash')} surprise-marc</div>
            <div class="w-b" style="justify-content:center">
              <div class="msg">${av(T)}<div><div class="n">Tom<span>lundi</span></div><p>Il reste 60 € à trouver pour la cagnotte 💸</p></div></div>
              <span class="btn o" id="mr" style="align-self:flex-start;margin-left:2.8em">${icon('clock')} Me rappeler</span>
              <span class="ok pop" id="ok" style="margin-left:3.2em">Rappel prévu vendredi 9 h · pour vous seule</span>
            </div>
            <div class="menu pop" id="mn" style="left:3.4em;top:9.6em"><span>Demain 9 h</span><span>Dans 2 jours</span><span id="ve">Vendredi 9 h</span></div>
          </div>
          <div style="flex:.9;position:relative">
            <div class="w pop" id="nf" style="position:absolute;left:0;right:0;top:20%">
              <div class="w-h">${icon('flag')} Rappel <small>vendredi 9:00</small></div>
              <div class="w-b"><p style="margin:0;font-weight:600">Tom : « Il reste 60 € à trouver pour la cagnotte »</p><span class="muted">Un clic rouvre le message.</span></div>
            </div>
          </div>`,
        steps: [[600, (S) => S.move('#mr')], [1100, (S) => { S.click(); S.on('#mn'); }], [1600, (S) => S.move('#ve')], [2000, (S) => S.on('#ve')],
          [2400, (S) => { S.click(); S.off('#mn'); S.on('#ok'); S.hideCur(); S.tool('rappel'); }], [3800, (S) => { S.cap('Vendredi 9 h : <em>le rappel arrive.</em>'); S.on('#nf'); }]]
      },
      { // 7. Le sommet
        cap: 'Samedi 14 : <em>SURPRISE !</em>', dur: 11000,
        html: cheminHtml(CH, A, `
          <div class="toast" id="ts">🎉 Sommet atteint : Marc ne se doutait de rien !</div>
          <div class="w pop" id="ph" style="position:absolute;left:2%;bottom:5%;width:46%">
            <div class="w-h">${icon('folder')} Documents › Photos de la soirée <small>142 photos</small></div>
            <div class="w-b" style="gap:.45em">
              <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:.3em">${['#F6C177', '#E07A5F', '#81B29A', '#3D405B'].map((c) => `<span style="height:3.2em;border-radius:.4em;background:${c}"></span>`).join('')}</div>
              <div class="row pop" id="lk">${icon('link')} Album de la soirée.zip : lien envoyé à Marc <span class="r">30 jours · sans compte</span></div>
            </div>
          </div>`),
        steps: [[300, (S) => climb(S)], [5700, (S) => { S.on('#ts'); S.confetti(); }],
          [7600, (S) => { S.off('#ts'); S.on('#ph'); S.tool('docs'); S.cap('Le lendemain, <em>Marc reçoit toutes les photos.</em>'); }], [8800, (S) => { S.on('#lk'); S.tool('lien'); }]]
      }
    ]
  });
})();
