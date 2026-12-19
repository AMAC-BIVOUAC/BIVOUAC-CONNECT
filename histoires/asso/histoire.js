// Histoire 1 : l'asso du Lac prépare sa fête de quartier. Personnes et lieux inventés.
(() => {
  const L = { n: 'Léa', c: 'c1' }, K = { n: 'Karim', c: 'c2' }, I = { n: 'Inès', c: 'c3' }, M = { n: 'Marc', c: 'c4' };
  const A = '../../app/assets/';
  const CH = { steps: ['Salle réservée', 'Programme voté', 'Bénévoles trouvés', 'Affiches posées'], date: 'LE SOMMET · 21 JUIN', summit: 'La fête du quartier', team: [L, K, I] };
  const { icon, av, ia, cheminHtml, cheminBeat, climb, voiceBeat } = window.Histoires;

  window.Histoires.mount(document.getElementById('video'), {
    label: 'Vidéo : l\'asso du Lac prépare sa fête de quartier avec Bivouac',
    people: [L, K, I],
    intro: { kicker: 'Une association', title: 'L\'asso du Lac prépare sa fête de quartier', summit: 'la fête du quartier, le 21 juin', dur: 3500 },
    tools: [['chemin', 'Le chemin'], ['vocal', 'Qui est en vocal'], ['visio', 'Visio'], ['ecran', 'Partage d\'écran'], ['rec', 'Réunion enregistrée'],
      ['cr', 'Transcription et compte rendu'], ['vote', 'Vote d\'équipe'], ['tache', 'Décision → tâche'], ['cal', 'Calendrier'],
      ['statut', 'Statut Absent et relais'], ['sourd', 'Sourdine'], ['abs', 'Pendant votre absence'], ['invite', 'Invité limité à un salon'],
      ['voix', 'Parler à son IA'], ['connecteur', 'Son IA agit dans Bivouac'], ['prog', 'Message programmé'], ['notes', 'Notes du projet'], ['docs', 'Dossier commun'], ['carnet', 'Carnet de route']],
    beats: [
      cheminBeat(CH, A),
      { // 2. La visio du jeudi, le partage d'écran, l'enregistrement
        cap: 'Jeudi soir, <em>réunion en visio.</em>', dur: 10400,
        html: `
          <div class="side">
            <span class="t">Salons</span>
            <span class="s">${icon('hash')} général</span>
            <span class="s">${icon('hash')} bureau</span>
            <span class="s cur">${icon('head')} réunion</span>
            <span class="who"><span class="zoom" id="v1">${av(L, 'sm')}</span><span class="zoom" id="v2">${av(K, 'sm')}</span><span class="zoom" id="v3">${av(I, 'sm')}</span></span>
            <span class="muted pop" id="vt" style="color:#8FA5B6;padding-left:1.6em">en vocal</span>
          </div>
          <div style="flex:1;display:flex;flex-direction:column;gap:.6em;min-width:0;position:relative">
            <div class="pop" id="call" style="flex:1;display:flex;gap:.6em;min-height:0">
              <div class="tiles" id="tl" style="flex:1;grid-template-columns:repeat(3,minmax(0,1fr))">
                <div class="tile">${av(L, 'lg')}<span class="nm">Léa</span></div><div class="tile">${av(K, 'lg')}<span class="nm">Karim (vous)</span></div><div class="tile">${av(I, 'lg')}<span class="nm">Inès</span></div>
              </div>
              <div class="share" id="sh" style="display:none;flex:1">
                <span class="sh">Vous partagez : Plan des stands</span>
                <svg viewBox="0 0 400 170" style="flex:1;width:100%;background:#F7F3EC">
                  <text x="20" y="24" font-family="Montserrat" font-size="13" font-weight="800" fill="#12283A">Fête du quartier · plan des stands</text>
                  <rect x="20" y="34" width="360" height="120" rx="8" fill="none" stroke="#C9BCA8" stroke-width="2" stroke-dasharray="6 5"/>
                  <g font-family="Montserrat" font-size="11" font-weight="700" fill="#12283A">
                    <rect x="40" y="50" width="80" height="34" rx="5" fill="#FFE6CC"/><text x="52" y="71">Buvette</text>
                    <rect x="140" y="50" width="90" height="34" rx="5" fill="#DDEFF2"/><text x="152" y="71">Jeux enfants</text>
                    <rect x="250" y="50" width="110" height="34" rx="5" fill="#E7E2F7"/><text x="262" y="71">Scène</text>
                    <rect x="40" y="100" width="120" height="34" rx="5" fill="#E4F2EC"/><text x="52" y="121">Vide-grenier</text>
                    <rect x="180" y="100" width="80" height="34" rx="5" fill="#FFF3C4"/><text x="192" y="121">Accueil</text>
                  </g>
                </svg>
              </div>
              <div id="watch" style="display:none;flex:0 0 24%;flex-direction:column;gap:.5em">
                <div class="tile" style="flex:1">${av(L)}<span class="nm">Léa regarde</span></div><div class="tile" style="flex:1">${av(I)}<span class="nm">Inès regarde</span></div>
              </div>
              <span class="rec zoom" id="rec"><i></i> Enregistrement</span>
            </div>
            <div style="flex:none;display:flex;gap:.5em;justify-content:center" id="bar">
              <span class="btn o">${icon('mic')} Micro</span><span class="btn o" id="pe">${icon('flag')} Partager l'écran</span><span class="btn o" id="re">${icon('clock')} Enregistrer</span>
            </div>
            <div class="w pop" id="pick" style="position:absolute;left:18%;right:18%;top:14%">
              <div class="w-h">Que voulez-vous montrer ?</div>
              <div class="w-b"><div class="row hl" id="pf">${icon('file')} Plan des stands.pdf</div><div class="row">${icon('flag')} Écran entier</div></div>
            </div>
            <div class="w pop" id="dir" style="position:absolute;right:0;bottom:0;width:60%">
              <div class="w-h">${icon('folder')} Documents › Réunions › jeudi 21 h</div>
              <div class="w-b" style="gap:.4em">
                <div class="row">${icon('mic')} Son de tous · une piste par personne <span class="r">52 min</span></div>
                <div class="row pop" id="tr">${icon('file')} Transcription.md <span class="r">faite sur le PC</span></div>
                <div class="row pop" id="crr">${icon('file')} Compte rendu.md <span class="r">par le Claude de Léa</span></div>
              </div>
            </div>
          </div>`,
        steps: [[300, (S) => S.on('#v1')], [600, (S) => S.on('#v2')], [900, (S) => { S.on('#v3'); S.on('#vt'); S.tool('vocal'); }], [1200, (S) => { S.on('#call'); S.tool('visio'); }],
          [2200, (S) => S.move('#pe')], [2700, (S) => { S.click(); S.on('#pick'); }], [3200, (S) => S.move('#pf')], [3700, (S) => { S.click(); S.on('#pf'); }],
          [4100, (S) => { S.off('#pick'); S.$('#tl').style.display = 'none'; S.$('#sh').style.display = 'flex'; S.$('#watch').style.display = 'flex'; S.cap('Karim partage son écran : <em>tout le monde voit le plan.</em>'); S.tool('ecran'); }],
          [6000, (S) => S.move('#re')], [6400, (S) => { S.click(); S.on('#rec'); S.tool('rec'); S.cap('La réunion est enregistrée… <em>le compte rendu suit.</em>'); }],
          [7300, (S) => { S.hideCur(); S.on('#dir'); }], [8200, (S) => S.on('#tr')], [8900, (S) => { S.on('#crr'); S.tool('cr'); }]]
      },
      { // 3. Le vote, puis la tâche
        cap: 'Le compte rendu propose, <em>l\'équipe tranche.</em>', dur: 7200,
        html: `
          <div class="w" style="flex:1.15">
            <div class="w-h">${icon('check')} À décider <small>proposé dans le compte rendu</small></div>
            <div class="w-b">
              <b style="font-size:1.15em;color:var(--brun)">Buvette maison ou food-truck ?</b>
              <div class="opt" id="a"><i class="bar"></i><span>Buvette maison</span><span class="pc" id="pa"></span></div>
              <div class="opt" id="b"><i class="bar"></i><span>Food-truck</span><span class="pc" id="pb"></span></div>
              <div style="display:flex;align-items:center;gap:.8em;min-height:2.4em"><span class="muted" id="st">Votes en cours · clôture mardi</span><span class="btn pop" id="ds" style="margin-left:auto">Donner suite</span></div>
              <div class="row pop" id="tsk">${icon('check')} Réserver le food-truck <span class="r">${av(K, 'sm')} sam. 14</span></div>
            </div>
          </div>
          <div class="w pop" id="cw" style="flex:1">
            <div class="w-h">${icon('cal')} Calendrier · juin</div>
            <div class="w-b"><div class="cal">
              ${[8, 9, 10, 11, 12, 13, 14].map((d) => `<span>${d}${d === 10 || d === 12 ? '<i class="ev">Permanence</i>' : ''}${d === 14 ? '<i class="ev t pop" id="ev">Food-truck</i>' : ''}</span>`).join('')}
              ${[15, 16, 17, 18, 19, 20, 21].map((d) => `<span>${d}${d === 21 ? '<i class="ev" style="background:#B4560A">Fête !</i>' : ''}</span>`).join('')}
            </div></div>
          </div>`,
        steps: [[400, (S) => S.tool('vote')], [700, (S) => { S.width('#a .bar', '30%'); S.txt('#pa', '1'); S.width('#b .bar', '35%'); S.txt('#pb', '1'); }],
          [1300, (S) => { S.width('#b .bar', '70%'); S.txt('#pb', '3'); }], [1900, (S) => { S.on('#b', 'win'); S.html('#st', '<span class="ok">Décidé : food-truck</span>'); S.on('#ds'); }],
          [2500, (S) => S.move('#ds')], [3100, (S) => { S.click(); S.on('#tsk'); S.tool('tache'); }], [3700, (S) => { S.hideCur(); S.on('#cw'); S.tool('cal'); }], [4600, (S) => S.on('#ev')]]
      },
      { // 4. Inès part, puis revient
        cap: 'Inès part en vacances… <em>et rattrape tout au retour.</em>', dur: 7800,
        html: `
          <div class="w" style="flex:1">
            <div class="w-h">${av(I, 'sm')} Avant de partir</div>
            <div class="w-b">
              <div class="row pop" id="s1">${icon('moon')} Statut : Absente jusqu'au 10 <span class="r">relais : ${av(K, 'sm')} Karim</span></div>
              <div class="row pop" id="s2">${icon('belloff')} #général en sourdine <span class="r">2 semaines</span></div>
              <span class="muted pop" id="s3">L'équipe voit qu'elle est absente, et à qui s'adresser.</span>
            </div>
          </div>
          <div class="w pop" id="ret" style="flex:1.25">
            <div class="w-h">${icon('flag')} Pendant votre absence <small>12 jours</small></div>
            <div class="w-b" style="gap:.5em">
              <span style="font-weight:800;font-size:.8em;color:var(--brun);text-transform:uppercase;letter-spacing:.06em">Pour vous</span>
              <div class="row pop" id="r1">${av(L, 'sm')} Léa vous a cité : « les comptes de la buvette ? »</div>
              <div class="row pop" id="r2">${icon('check')} Un vote attend votre voix</div>
              <span class="pop" id="r3" style="font-weight:800;font-size:.8em;color:var(--ardoise);text-transform:uppercase;letter-spacing:.06em">Ce qui a avancé</span>
              <div class="row pop" id="r4">${icon('check')} 9 tâches terminées · 2 étapes franchies</div>
              <div class="row pop" id="r5">${icon('hash')} général · 48 messages</div>
            </div>
          </div>`,
        steps: [[400, (S) => { S.on('#s1'); S.tool('statut'); }], [1300, (S) => { S.on('#s2'); S.tool('sourd'); }], [2000, (S) => S.on('#s3')],
          [3300, (S) => { S.on('#ret'); S.tool('abs'); }], [3900, (S) => S.on('#r1')], [4400, (S) => S.on('#r2')], [5000, (S) => S.on('#r3')], [5400, (S) => S.on('#r4')], [5900, (S) => S.on('#r5')]]
      },
      { // 5. Le bénévole d'un jour
        cap: 'Il manque du monde ? <em>Un bénévole d\'un jour.</em>', dur: 6600,
        html: `
          <div class="w" style="flex:1">
            <div class="w-h">${icon('user')} Inviter quelqu'un <small>Fête du quartier</small></div>
            <div class="w-b">
              <div class="row">${icon('flag')} Tout le projet</div>
              <div class="row hl" id="o2">${icon('hash')} Seulement le salon #bénévoles</div>
              <div style="display:flex;gap:.6em;align-items:center;margin-top:.2em"><span class="btn" id="mk">Créer le lien</span></div>
              <div class="row pop" id="lnk" style="background:#F2F8F9">${icon('link')} bivouac-tech.com/rejoindre/#K7QM-4TPX <span class="r ok">Copié</span></div>
            </div>
          </div>
          <div class="w pop" id="mv" style="flex:1.05">
            <div class="w-h">${av(M, 'sm')} Ce que voit Marc <small>Invité</small></div>
            <div class="w-b">
              <div class="row" style="background:#F2F8F9">${icon('hash')} bénévoles <span class="r">son seul salon</span></div>
              <div class="msg pop" id="m1">${av(L)}<div><div class="n">Léa<span>18:02</span></div><p>Bienvenue Marc 👋 Tu peux tenir la buvette de 14 h à 16 h ?</p></div></div>
              <div class="msg pop" id="m2">${av(M)}<div><div class="n">Marc<span>18:05</span></div><p>Avec plaisir !</p></div></div>
            </div>
          </div>`,
        steps: [[600, (S) => S.move('#o2')], [1300, (S) => { S.click(); S.on('#o2'); }], [1800, (S) => S.move('#mk')], [2300, (S) => { S.click(); S.on('#lnk'); }],
          [2900, (S) => { S.hideCur(); S.on('#mv'); S.tool('invite'); S.cap('Marc rejoint… <em>et ne voit que #bénévoles.</em>'); }], [3900, (S) => S.on('#m1')], [5000, (S) => S.on('#m2')]]
      },
      voiceBeat({ // 6. Le soir, Léa parle à son IA (appli Claude, connecteur)
        cap: 'Le soir, <em>Léa parle à son IA.</em>', cap2: 'Son Claude fait <em>le planning à sa place.</em>',
        app: 'Claude', color: '#D97757', owner: L,
        ask: '« Lis le salon #bénévoles, fais le planning par créneau, range-le dans un dossier Fête, et crée une tâche pour chaque responsable de stand. »',
        acts: ['Lit le salon #bénévoles', 'Dépose « Planning bénévoles.md » dans Fête', 'Crée 4 tâches, une par stand', 'Prévient l\'équipe dans l\'Atelier IA'],
        reply: '« C\'est fait : 14 bénévoles sur 6 créneaux, et chaque responsable a sa tâche. »',
        side: `
          <div class="w pop" id="dd"><div class="w-h">${icon('folder')} Documents › Fête</div>
            <div class="w-b"><div class="row">${icon('file')} Planning bénévoles.md <span class="r">${ia('Claude', '#D97757', L)} via connecteur</span></div></div></div>
          <div class="w pop" id="tt" style="flex:1"><div class="w-h">${icon('check')} Tâches <small>créées par le Claude de Léa</small></div>
            <div class="w-b" style="gap:.4em">
              ${[['Stand crêpes', K], ['Buvette', M], ['Jeux des enfants', I], ['Accueil et caisse', L]].map(([t, p], k) => `<div class="row pop" id="t${k}">${t}<span class="r">${av(p, 'sm')} ${p.n}</span></div>`).join('')}
            </div></div>`,
        onAct: { 1: (S) => S.on('#dd'), 2: (S) => { S.on('#tt'); [0, 1, 2, 3].forEach((k) => setTimeout(() => S.on('#t' + k), k * 180)); } }
      }),
      { // 7. Le message programmé
        cap: 'Le rappel part <em>tout seul</em>, samedi à 8 h.', dur: 6400,
        html: `
          <div class="w" style="flex:1.2">
            <div class="w-h">${icon('hash')} bénévoles</div>
            <div class="w-b" style="justify-content:flex-end">
              <div class="msg">${av(L)}<div><div class="n">Léa<span>mardi</span></div><p>Le planning du samedi est dans les Documents. Merci à tous ! 🙌</p></div></div>
              <div class="msg">${av(M)}<div><div class="n">Marc<span>mardi</span></div><p>Noté pour la buvette 👍</p></div></div>
              <div class="row" style="min-height:4.2em;align-items:flex-start;font-weight:500"><span id="txt"></span></div>
              <div style="display:flex;gap:.6em;align-items:center">
                <span class="btn o" id="pg">${icon('clock')} Programmer</span>
                <span class="row pop" id="when" style="padding:.4em .8em">Samedi 21 · 8:00</span>
                <span class="ok pop" id="done" style="margin-left:auto">Programmé ✓</span>
              </div>
            </div>
          </div>
          <div class="w pop" id="nt" style="flex:.9">
            <div class="w-h">${icon('note')} Notes du projet</div>
            <div class="w-b">
              <b>Qui a les clés ?</b>
              <div class="row">${icon('lock')} Salle des fêtes <span class="r">${av(K, 'sm')} Karim</span></div>
              <div class="row">${icon('lock')} Local du matériel <span class="r">${av(I, 'sm')} Inès</span></div>
              <span class="muted">Toute l'équipe peut la relire et la compléter.</span>
            </div>
          </div>`,
        steps: [[300, (S) => S.type('#txt', 'RDV 9 h place du marché ! Pour les clés, voir les Notes du projet 🔑', 1700)], [2200, (S) => S.move('#pg')],
          [2600, (S) => { S.click(); S.on('#when'); }], [3200, (S) => { S.on('#done'); S.tool('prog'); S.hideCur(); }], [3900, (S) => { S.on('#nt'); S.tool('notes'); }]]
      },
      { // 7. Le jour J : le sommet
        cap: 'Samedi 21 juin : <em>la fête a lieu.</em>', dur: 10500,
        html: cheminHtml(CH, A, `
          <div class="toast" id="ts">🏁 Sommet atteint : la fête du quartier !</div>
          <div class="w pop" id="cdr" style="position:absolute;left:2%;bottom:5%;width:46%">
            <div class="w-h">${icon('note')} Carnet de route <small>tout est gardé</small></div>
            <div class="w-b" style="gap:.4em">
              <div class="row">${icon('check')} 4 décisions, avec leurs votes</div>
              <div class="row">${icon('file')} 2 comptes rendus de réunion</div>
              <div class="row pop" id="ph">${icon('folder')} Photos de la fête <span class="r">86 photos</span></div>
            </div>
          </div>`),
        steps: [[300, (S) => climb(S)],
          [5700, (S) => { S.on('#ts'); S.confetti(); S.cap('Le sommet est atteint : <em>30 bénévoles, 600 visiteurs.</em>'); }],
          [7600, (S) => { S.off('#ts'); S.on('#cdr'); S.tool('carnet'); }], [8600, (S) => { S.on('#ph'); S.tool('docs'); }]]
      }
    ]
  });
})();
