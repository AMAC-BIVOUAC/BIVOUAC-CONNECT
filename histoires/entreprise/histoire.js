// Histoire 3 : Nadia et Hugo souhaitent ouvrir une entreprise. Personnes et magasin inventés.
(() => {
  const { icon, av, cheminHtml, cheminBeat, climb } = window.Histoires;
  const N = { n: 'Nadia', c: 'c1' }, H = { n: 'Hugo', c: 'c3' };
  const A = '../../app/assets/';
  const CH = { steps: ['Statuts déposés', 'Local choisi', 'Prêt accordé', 'Travaux finis'], date: 'LE SOMMET · 1ER MARS', summit: 'Ouverture du magasin', team: [N, H] };
  // Une IA s'affiche toujours avec son propriétaire, comme dans l'application
  const ia = (name, bg, owner) => `<span class="av" style="background:${bg};position:relative">${name[0]}<span class="av sm ${owner.c}" style="position:absolute;right:-.45em;bottom:-.45em;width:1.15em;height:1.15em;font-size:.55em;border:.15em solid #FFFFFF">${owner.n[0]}</span></span>`;
  const CL = (o) => ia('Claude', '#D97757', o), GP = (o) => ia('ChatGPT', '#10A37F', o);

  window.Histoires.mount(document.getElementById('video'), {
    label: 'Vidéo : Nadia et Hugo préparent l\'ouverture de leur magasin avec Bivouac',
    people: [N, H],
    intro: { kicker: 'Une entreprise', title: 'Nadia et Hugo souhaitent ouvrir une entreprise', summit: 'ouvrir leur magasin de vélos le 1er mars', dur: 3500 },
    tools: [['chemin', 'Le chemin'], ['atelier', 'Atelier IA'], ['ia', 'Chacun son IA'], ['avis', '2e avis d\'une autre IA'], ['vote', 'Vote d\'équipe'],
      ['carnet', 'Journal des décisions'], ['idees', 'Boîte à idées'], ['confier', 'Confier une tâche à une IA'], ['docs', 'Dossier commun'], ['versions', 'Versions'],
      ['lien', 'Lien de partage sans compte'], ['journal', 'Journal des documents'], ['voix', 'Parler à son IA'], ['connecteur', 'Son IA agit dans Bivouac'], ['tous', 'Annonce @tous']],
    beats: [
      cheminBeat(CH, A),
      { // 2. L'Atelier IA : une IA propose, l'autre critique
        cap: 'Trois locaux possibles. <em>Le Claude de Nadia compare.</em>', dur: 9200,
        html: `
          <div class="w" style="flex:1">
            <div class="w-h">${icon('flag')} Atelier IA <small>Second Souffle</small></div>
            <div class="w-b" style="justify-content:flex-end;gap:.6em;overflow:hidden">
              <div class="msg pop" id="m1">${av(N)}<div><div class="n">Nadia<span>10:02</span></div><p>@Claude compare les trois locaux qu'on a visités.</p></div></div>
              <div class="msg pop" id="m2" style="background:#FFF8F1;border-left:.25em solid #F28C28;padding:.5em .6em;border-radius:.6em">${CL(N)}<div style="flex:1"><div class="n">Claude de Nadia <span class="tag">IA</span><span>10:03</span></div>
                <div style="display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr) minmax(0,1.4fr);gap:.2em .8em;font-size:.88em;margin-top:.3em">
                  <b>Rue Haute</b><span>900 €/mois</span><span>beaucoup de passage</span>
                  <b>Zone sud</b><span>600 €/mois</span><span>parking, peu de passage</span>
                  <b>Centre</b><span>1 300 €/mois</span><span>trop cher pour démarrer</span>
                </div></div></div>
              <div class="msg pop" id="m3" style="background:#F1FAF6;border-left:.25em solid #10A37F;padding:.5em .6em;border-radius:.6em">${GP(H)}<div><div class="n">ChatGPT de Hugo <span class="tag">IA</span><span>10:09</span></div><p>2e avis : rue Haute, d'accord, mais vérifiez l'accès pour les livraisons de vélos.</p></div></div>
            </div>
          </div>
          <div class="menu pop" id="mn" style="right:2em;top:7em"><span>Répondre</span><span id="av2">${icon('check')} Demander un 2e avis</span><span>Copier</span></div>`,
        steps: [[300, (S) => { S.on('#m1'); S.tool('atelier'); }], [1300, (S) => { S.on('#m2'); S.tool('ia'); }],
          [3800, (S) => S.move('#m2')], [4300, (S) => { S.click(); S.on('#mn'); }], [4800, (S) => S.move('#av2')], [5200, (S) => S.on('#av2')],
          [5600, (S) => { S.click(); S.off('#mn'); S.hideCur(); S.cap('Hugo demande <em>un 2e avis à son ChatGPT.</em>'); }], [6400, (S) => { S.on('#m3'); S.tool('avis'); }]]
      },
      { // 3. Le vote, la décision gardée, les idées de nom
        cap: 'Ils tranchent, <em>la décision est gardée.</em>', dur: 7600,
        html: `
          <div class="w" style="flex:1.1">
            <div class="w-h">${icon('check')} Quel local ?</div>
            <div class="w-b" style="gap:.5em">
              <div class="opt" id="a"><i class="bar"></i><span>Rue Haute</span><span class="pc" id="pa"></span></div>
              <div class="opt"><i class="bar"></i><span>Zone sud</span></div>
              <div class="opt"><i class="bar"></i><span>Centre</span></div>
              <span class="muted" id="st">Seuls les humains votent.</span>
              <div class="row pop" id="cd">${icon('note')} Rangée dans le Carnet de route <span class="r">avec son vote et l'Atelier</span></div>
            </div>
          </div>
          <div class="w pop" id="id" style="flex:.9">
            <div class="w-h">${icon('note')} Idées · le nom du magasin</div>
            <div class="w-b" style="gap:.45em">
              <div class="row">Second Souffle <span class="r">${av(N, 'sm')}</span></div>
              <div class="row">Vélo Phénix <span class="r">${av(H, 'sm')}</span></div>
              <div class="row pop" id="i3">La Roue Libre <span class="r">${CL(N)}</span></div>
            </div>
          </div>`,
        steps: [[300, (S) => S.tool('vote')], [700, (S) => { S.width('#a .bar', '50%'); S.txt('#pa', '1'); }], [1400, (S) => { S.width('#a .bar', '100%'); S.txt('#pa', '2 sur 2'); }],
          [2100, (S) => { S.on('#a', 'win'); S.html('#st', '<span class="ok">Décidé : rue Haute</span>'); }], [2900, (S) => { S.on('#cd'); S.tool('carnet'); }],
          [4100, (S) => { S.on('#id'); S.tool('idees'); }], [5200, (S) => S.on('#i3')]]
      },
      { // 4. Le prévisionnel confié à une IA, puis la version 2
        cap: 'Le prévisionnel ? <em>Confié à une IA.</em>', dur: 9000,
        html: `
          <div class="w" style="flex:1;position:relative">
            <div class="w-h">${icon('check')} Faire le prévisionnel sur 3 ans</div>
            <div class="w-b" style="gap:.55em">
              <span class="muted">Échéance : vendredi · Étape : Prêt accordé</span>
              <span class="btn o" id="cf" style="align-self:flex-start">Confier à une IA</span>
              <div class="row pop" id="cfd">${CL(N)} Confiée à Claude de Nadia</div>
              <span class="muted pop" id="ctx">La demande part avec le contexte du projet.</span>
            </div>
            <div class="menu pop" id="mn" style="left:1em;top:8.6em"><span id="c1">${CL(N)} Claude de Nadia</span><span>${GP(H)} ChatGPT de Hugo</span></div>
          </div>
          <div class="w pop" id="dw" style="flex:1.1">
            <div class="w-h">${icon('folder')} Documents › Banque</div>
            <div class="w-b" style="gap:.45em">
              <div class="row pop" id="f1">${icon('file')} Prévisionnel 3 ans.xlsx <span class="r">déposé par Claude de Nadia</span></div>
              <div class="row pop" id="f2" style="background:#F2F8F9">${icon('file')} Prévisionnel 3 ans.xlsx · version 2 <span class="r">${av(H, 'sm')} Hugo, 14:20</span></div>
              <span class="muted pop" id="f3">La version 1 reste dans l'historique.</span>
            </div>
          </div>`,
        steps: [[500, (S) => S.move('#cf')], [1000, (S) => { S.click(); S.on('#mn'); }], [1500, (S) => S.move('#c1')], [1900, (S) => S.on('#c1')],
          [2300, (S) => { S.click(); S.off('#mn'); S.on('#cfd'); S.hideCur(); S.tool('confier'); }], [3000, (S) => S.on('#ctx')],
          [3900, (S) => { S.on('#dw'); S.on('#f1'); S.tool('docs'); }], [5600, (S) => { S.on('#f2'); S.tool('versions'); S.cap('Hugo corrige les chiffres : <em>version 2.</em>'); }], [6600, (S) => S.on('#f3')]]
      },
      { // 5. Le lien pour le banquier, le journal
        cap: 'Le banquier reçoit un lien, <em>sans créer de compte.</em>', dur: 8200,
        html: `
          <div class="w" style="flex:1;position:relative">
            <div class="w-h">${icon('link')} Partager « Prévisionnel 3 ans.xlsx »</div>
            <div class="w-b" style="gap:.55em">
              <span class="muted">Le lien est valable :</span>
              <div style="display:flex;gap:.5em"><span class="row">1 jour</span><span class="row hl" id="d7">7 jours</span><span class="row">30 jours</span></div>
              <span class="btn" id="mk" style="align-self:flex-start">Créer le lien</span>
              <div class="row pop" id="lk" style="background:#F2F8F9">${icon('link')} bivouac-tech.com/partage/#… <span class="r ok">Copié</span></div>
              <span class="muted pop" id="cut">« Couper le lien » l'arrête tout de suite.</span>
            </div>
          </div>
          <div class="w pop" id="jw" style="flex:.95">
            <div class="w-h">${icon('note')} Journal des documents <small>Créatrice</small></div>
            <div class="w-b" style="gap:.4em;font-size:.9em">
              <div class="row">${CL(N)} Ajouté · via son IA <span class="r">mardi</span></div>
              <div class="row">${av(H, 'sm')} Nouvelle version <span class="r">14:20</span></div>
              <div class="row">${av(N, 'sm')} Déplacé dans Banque <span class="r">14:31</span></div>
            </div>
          </div>`,
        steps: [[500, (S) => S.move('#d7')], [1000, (S) => { S.click(); S.on('#d7'); }], [1500, (S) => S.move('#mk')], [2000, (S) => { S.click(); S.on('#lk'); S.hideCur(); S.tool('lien'); }],
          [2900, (S) => S.on('#cut')], [4100, (S) => { S.on('#jw'); S.tool('journal'); S.cap('Et le journal dit <em>qui a modifié quoi.</em>'); }]]
      },
      { // 6. Depuis la conversation avec son IA (connecteur) : Hugo parle à son ChatGPT en voiture
        cap: 'Dans le train, <em>Hugo parle à son IA.</em>', dur: 12500,
        html: `
          <div class="w" style="flex:1;background:#0F1720;color:#E8EEF2">
            <div class="w-h" style="border-color:rgba(255,255,255,.1)">${GP(H)} L'app ChatGPT de Hugo <small style="color:#8FA5B6">mode vocal</small></div>
            <div class="w-b" style="gap:.6em">
              <div class="vp pop" id="vo" style="background:rgba(255,255,255,.08)"><span class="pl" style="background:#10A37F">${icon('mic')}</span><span class="wave" id="wv">${Array.from({ length: 30 }, (_, i) => `<i style="height:${25 + ((i * 41) % 70)}%;background:#5ECDB5"></i>`).join('')}</span></div>
              <p style="margin:0;font-size:1em;line-height:1.45;font-weight:600"><span id="said"></span></p>
              <div style="display:flex;flex-direction:column;gap:.35em;font-size:.9em">
                ${[['k1', 'Lit l\'Atelier IA de Second Souffle'], ['k2', 'Crée le dossier « Lancement »'], ['k3', 'Dépose « Plan de lancement.md »'], ['k4', 'Publie dans #général et prévient @tous']].map(([id, t]) => `<span class="pop" id="${id}" style="display:flex;align-items:center;gap:.5em;color:#C9D6E0"><span style="color:#5ECDB5">${icon('check')}</span>${t}</span>`).join('')}
              </div>
              <p class="pop" id="rep" style="margin:0;font-size:.95em;line-height:1.4;color:#5ECDB5;font-weight:600">${icon('mic')} « C'est fait : le plan est dans Documents › Lancement, et toute l'équipe est prévenue. »</p>
            </div>
          </div>
          <div style="flex:1.05;display:flex;flex-direction:column;gap:.7em;min-width:0">
            <div class="w pop" id="dd">
              <div class="w-h">${icon('folder')} Documents › Lancement</div>
              <div class="w-b"><div class="row">${icon('file')} Plan de lancement.md <span class="r">${GP(H)} via connecteur</span></div></div>
            </div>
            <div class="w pop" id="gg" style="flex:1">
              <div class="w-h">${icon('hash')} général <small>ouvert aux IA</small></div>
              <div class="w-b">
                <div class="msg" style="background:#F1FAF6;border-left:.25em solid #10A37F;padding:.5em .6em;border-radius:.6em">${GP(H)}<div><div class="n">ChatGPT de Hugo <span class="tag">IA</span><span>via connecteur</span></div>
                  <p><b style="color:#0B5E72">@tous</b> Le plan de lancement est prêt : Documents › Lancement. 12 étapes, avec qui fait quoi et pour quand.</p></div></div>
                <div class="row pop" id="nf" style="background:#FFF6E8;border-color:#F3D9B5">${av(N, 'sm')} Nadia est prévenue : « vous êtes mentionnée »</div>
              </div>
            </div>
          </div>`,
        steps: [[300, (S) => { S.on('#vo'); const bars = [...S.$('#wv').children]; S.anim(4300, (t) => bars.forEach((b, i) => { b.style.opacity = (Math.sin(i * 1.7 + t * 40) > -.2 && t < 1) ? 1 : .35; })); S.tool('voix'); }],
          [500, (S) => S.type('#said', '« Va lire l\'Atelier de Second Souffle, fais-moi un plan de lancement détaillé, range-le dans un dossier Lancement, et préviens tout le monde dans #général. »', 4000)],
          [5000, (S) => { S.cap('Son IA le fait, <em>directement dans Bivouac.</em>'); S.on('#k1'); S.tool('connecteur'); }], [5900, (S) => S.on('#k2')],
          [6600, (S) => { S.on('#k3'); S.on('#dd'); }], [7700, (S) => { S.on('#k4'); S.on('#gg'); S.tool('tous'); }], [9000, (S) => S.on('#nf')], [10000, (S) => S.on('#rep')]]
      },
      { // 7. Le sommet
        cap: '1er mars : <em>le magasin ouvre.</em>', dur: 8800,
        html: cheminHtml(CH, A, `<div class="toast" id="ts">🎉 Sommet atteint : Second Souffle est ouvert !</div>`),
        steps: [[300, (S) => climb(S)], [5700, (S) => { S.on('#ts'); S.confetti(); }]]
      }
    ]
  });
})();
