// Gamble Party : logique des mini-jeux, partagée entre le serveur et le navigateur.
// - En partie en ligne, c'est le serveur qui l'utilise : il est seul arbitre.
// - Dans l'atelier et pendant l'essai des règles, le navigateur l'utilise
//   pour jouer contre un bot, avec exactement les mêmes règles.
//
// Chaque jeu se joue en manches :
//   prompt(r)               -> { pub, priv } : pub est envoyé aux joueurs, priv reste secret
//   timeout(pub, priv)      -> durée max de la manche (ms)
//   score(pub, priv, subs)  -> { pts: [0|1, 0|1], info } à partir des deux réponses
//   bot(pub, priv)          -> { delay, data } : réponse de l'adversaire d'entraînement
// Les temps de réaction sont mesurés par le navigateur de chaque joueur à partir
// du moment où la consigne s'affiche chez lui : la latence ne désavantage personne.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GP = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const rnd = n => Math.floor(Math.random() * n);
  const pick = a => a[rnd(a.length)];
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const num = (x, lo, hi) => (typeof x === 'number' && isFinite(x) ? Math.min(hi, Math.max(lo, x)) : null);
  // onde triangle 0 → 1 → 0 sur une période de 2
  const tri = x => 1 - Math.abs((((x % 2) + 2) % 2) - 1);

  // --- Réflexes : le plus rapide gagne, partir trop tôt donne le point à l'autre ---
  function scoreReaction(p, priv, subs) {
    const v = subs.map(s => {
      if (!s) return null;
      if (s.foul) return 'foul';
      const ms = num(s.ms, 0, 10000);
      if (ms === null) return null;
      return ms < 90 ? 'foul' : Math.round(ms); // moins de 90 ms : anticipation
    });
    const pts = [0, 0];
    if (v[0] === 'foul' && v[1] !== 'foul') pts[1] = 1;
    else if (v[1] === 'foul' && v[0] !== 'foul') pts[0] = 1;
    else if (v[0] !== 'foul' && v[1] !== 'foul') {
      const a = v[0] ?? Infinity, b = v[1] ?? Infinity;
      if (a < b) pts[0] = 1; else if (b < a) pts[1] = 1;
    }
    return { pts, info: { v } };
  }
  const botReaction = wait => () => {
    if (Math.random() < 0.08) return { delay: Math.max(300, wait - 400 - rnd(600)), data: { foul: true } };
    const ms = 230 + rnd(220);
    return { delay: wait + ms, data: { ms } };
  };

  // --- Questions : la bonne réponse la plus rapide marque ---
  function quiz(gen) {
    return {
      prompt() { const { q, opts, ok } = gen(); return { pub: { q, opts }, priv: { ok } }; },
      timeout: () => 12000,
      score(p, priv, subs) {
        const ans = subs.map(s => (s && Number.isInteger(s.k) ? s.k : null));
        const ms = subs.map(s => (s ? num(s.ms, 0, 60000) : null));
        const good = ans.map(k => k === priv.ok);
        const pts = [0, 0];
        if (good[0] && good[1]) { if (ms[0] < ms[1]) pts[0] = 1; else if (ms[1] < ms[0]) pts[1] = 1; }
        else if (good[0]) pts[0] = 1;
        else if (good[1]) pts[1] = 1;
        return { pts, info: { ok: priv.ok, ans, ms } };
      },
      bot(p, priv) {
        const ms = 1300 + rnd(2800);
        const k = Math.random() < 0.72 ? priv.ok : pick(p.opts.map((_, i) => i).filter(i => i !== priv.ok));
        return { delay: ms, data: { k, ms } };
      },
    };
  }

  const PAIRS = [['O', 'Q'], ['b', 'd'], ['p', 'q'], ['6', '9'], ['M', 'W'], ['E', 'F'], ['n', 'u'], ['C', 'G'], ['S', '5'], ['Z', '2'], ['8', 'B'], ['m', 'n'], ['1', 'l']];
  const INKS = [['ROUGE', '#ff5a4a'], ['BLEU', '#5b8cff'], ['VERT', '#3ccf7a'], ['ORANGE', '#ff9a2e'], ['VIOLET', '#b27bff'], ['ROSE', '#ff6fb5']];
  const SIGNALS = [
    { target: 'PRENDS !', fakes: ['PRENDRE ?', 'PENDS !', 'PRÊT…', 'PRESQUE', 'PRUNE !', 'APPRENDS'] },
    { target: 'VERRE !', fakes: ['VERT', 'VER', 'VERROU', 'REVERS', 'HIVER', 'VERSE', 'VERDURE'] },
  ];
  // Avion : distance en mètres à partir de la puissance (0-1) et de l'angle (degrés)
  const flight = (pw, ang) => Math.round(60 * Math.pow(pw, 1.15) * Math.sin(2 * ang * Math.PI / 180) * 10) / 10;
  // Cible : position du viseur (dans un disque de rayon 1) au temps t
  const aim = (p, t) => [0.9 * Math.sin(p.fx * t + p.px), 0.9 * Math.sin(p.fy * t + p.py)];


  // --- Mots (sans accents pour taper vite sur tous les claviers) ---
  const TYPE_WORDS = ['parapluie', 'croissant', 'girafe', 'trampoline', 'pyjama', 'kangourou', 'saxophone', 'labyrinthe', 'chocolat', 'dinosaure', 'hippopotame', 'crocodile', 'astronaute', 'papillon', 'manette', 'fromage', 'baguette', 'tornade', 'volcan', 'sandwich', 'pingouin', 'perroquet', 'ascenseur', 'trottinette', 'champignon', 'moustache', 'escargot', 'aspirateur', 'casquette', 'toboggan', 'marmotte', 'hamburger', 'boussole', 'citrouille', 'parachute'];
  const ANAGRAMS = ['maison', 'jardin', 'soleil', 'cheval', 'bateau', 'pirate', 'tomate', 'orange', 'lapin', 'musique', 'camion', 'poisson', 'guitare', 'ballon', 'nuage', 'montagne', 'cerise', 'banane', 'citron', 'renard', 'souris', 'tigre', 'requin', 'plage', 'sable', 'train', 'avion', 'cadeau', 'bougie', 'lampe', 'tableau', 'crayon', 'cahier', 'horloge', 'valise', 'fourmi', 'abeille', 'dragon', 'robot', 'castor', 'panda', 'koala', 'gorille', 'chameau', 'mouton', 'cochon', 'canard'];
  const norm = w => String(w || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '');
  function scramble(w) { let x; do x = shuffle(w.split('')).join(''); while (x === w); return x; }
  // Réponse tapée : juste + le plus rapide marque
  function scoreTyped(p, priv, subs) {
    const ok = subs.map(s => !!(s && norm(s.w) === priv.word));
    const ms = subs.map(s => (s ? num(s.ms, 0, 60000) : null));
    const pts = [0, 0];
    if (ok[0] && ok[1]) { if (ms[0] < ms[1]) pts[0] = 1; else if (ms[1] < ms[0]) pts[1] = 1; }
    else if (ok[0]) pts[0] = 1; else if (ok[1]) pts[1] = 1;
    return { pts, info: { word: priv.word, ok, ms, w: subs.map(s => (s ? String(s.w || '').slice(0, 30) : null)) } };
  }
  // La Tour : simulation déterministe, rejouée à l'identique par le serveur et le navigateur
  const STACK_MAX = 15;
  const stackPeriod = (p, k) => Math.max(520, p.base - k * 70);
  function stackSim(p, ts) {
    let px = 0.25, pw = 0.5;
    const blocks = [{ x: px, w: pw }];
    for (let k = 0; k < Math.min(ts.length, STACK_MAX); k++) {
      const t = num(ts[k], 0, 60000);
      if (t === null) break;
      const x = (1 - pw) * tri(t / stackPeriod(p, k));
      const l = Math.max(px, x), r = Math.min(px + pw, x + pw);
      if (r - l < 0.01) return { floors: k, w: pw, blocks, fell: { x, w: pw } };
      px = l; pw = r - l;
      blocks.push({ x: px, w: pw });
    }
    return { floors: blocks.length - 1, w: pw, blocks };
  }
  const RPS = ['Pierre', 'Feuille', 'Ciseaux'];

  // --- Créatif : dessin et punchline, départagés par le vote du public ---
  const DRAW_PROMPTS = ['Un chat qui fait du ski', 'Une pizza qui part en vacances', 'Un dinosaure au fast-food', 'Le pire super-héros du monde', 'Un requin chez le dentiste', 'Un fantôme qui a peur du noir', 'Un escargot qui fait un excès de vitesse', 'Une banane en pleine crise existentielle', 'Un robot amoureux d\'un grille-pain', 'Un pigeon en costume-cravate', 'Une vache astronaute', 'Le petit-déjeuner d\'un vampire', 'Un cactus qui veut un câlin', 'Une licorne au chômage', 'Un hamster qui soulève de la fonte', 'Le pire tatouage possible', 'Un chien qui passe son permis', 'Une baleine dans une baignoire', 'Un ninja très maladroit', 'Un sandwich qui a le vertige', 'Un pingouin en vacances à la plage', 'Le monstre sous le lit qui a peur de toi', 'Un extraterrestre qui découvre la raclette', 'Un gâteau d\'anniversaire raté', 'Une girafe coincée dans un ascenseur', 'Un pirate qui a le mal de mer', 'Une tortue qui fait du parkour', 'Le roi des frites', 'Une chaussette perdue qui cherche sa jumelle', 'Un poisson qui fait du vélo', 'Un bonhomme de neige en plein été', 'Un ordinateur qui a la grippe', 'Un mouton qui compte les humains pour s\'endormir', 'Un éléphant caché derrière un lampadaire', 'Ta tête un lundi matin', 'Le boss final d\'un jeu sur les légumes'];
  const PUNCH_PROMPTS = ['La pire excuse pour arriver en retard : ___', 'Ce qu\'un chat pense vraiment de toi : ___', 'Le pire nom pour un restaurant : ___', 'Le pire cadeau d\'anniversaire : ___', 'Ce qu\'il ne faut jamais dire à un premier rendez-vous : ___', 'Le slogan d\'une marque de chaussettes : ___', 'Le titre du prochain film catastrophe : ___', 'Ce que les extraterrestres pensent de la Terre : ___', 'La pire matière à l\'école : ___', 'Le pire super-pouvoir possible : ___', 'Ce qui se cache vraiment dans le Triangle des Bermudes : ___', 'Le message à ne surtout pas envoyer à ton patron : ___', 'Le pire nom pour un animal de compagnie : ___', 'La vraie raison de la disparition des dinosaures : ___', 'Le pire jeu de société : ___', 'Une très mauvaise idée de tatouage : ___', 'Ce que ton frigo pense de toi : ___', 'La nouvelle épreuve des Jeux olympiques : ___', 'Le pire endroit pour faire une sieste : ___', 'Ce que dit ton GPS quand il en a marre : ___', 'La devise secrète des pigeons : ___', 'Le pire conseil de grand-mère : ___', 'Un parfum de glace qui ne marchera jamais : ___', 'Ce qu\'on trouve dans la poche d\'un pirate : ___', 'Le pire nom de groupe de musique : ___', 'La phrase qui fait peur aux fantômes : ___', 'Le pire métier du monde : ___', 'Ce que pense un poisson rouge pendant 3 secondes : ___', 'Le titre de ton autobiographie : ___', 'La première règle du club des chaussettes perdues : ___', 'Le pire mot de passe possible : ___', 'Ce que dirait ton lit s\'il pouvait parler : ___'];
  const BOT_PUNCH = ['Un pigeon avec une cravate', 'Le wifi de ma grand-mère', 'Trois ratons laveurs dans un manteau', 'Une raclette à 8 heures du matin', 'Mon chat, apparemment', 'Un tuto YouTube de 4 heures', 'Des chaussettes avec des sandales', 'Un sandwich beaucoup trop sûr de lui', 'Le bruit d\'un modem en 2003', 'Un câlin d\'un cactus'];
  const DRAW_LIMITS = { strokes: 400, points: 14000 };
  // Un dessin = une liste de traits { c: couleur, s: taille, p: [x, y, x, y…] } en coordonnées 0-1000
  function cleanDrawing(d) {
    if (!d || !Array.isArray(d.strokes)) return { strokes: [] };
    let total = 0; const out = [];
    for (const st of d.strokes.slice(0, DRAW_LIMITS.strokes)) {
      if (!st || !Array.isArray(st.p)) continue;
      const pts = [];
      for (const v of st.p) { if (total >= DRAW_LIMITS.points * 2) break; pts.push(Math.round(Math.min(1000, Math.max(0, +v || 0)))); total++; }
      if (pts.length % 2) pts.pop();
      if (pts.length >= 2) out.push({ c: Math.min(7, Math.max(0, st.c | 0)), s: Math.min(2, Math.max(0, st.s | 0)), p: pts });
    }
    return { strokes: out };
  }
  const cleanPunch = d => ({ t: String((d && d.t) || '').replace(/\s+/g, ' ').trim().slice(0, 90) });
  function botDoodle() {
    const cx = 380 + rnd(240), cy = 380 + rnd(240), r = 160 + rnd(120), c = rnd(6), circ = [];
    for (let k = 0; k <= 32; k++) { const a = k / 32 * Math.PI * 2; circ.push(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r * (0.8 + Math.random() * 0.3))); }
    const smile = []; for (let k = 0; k <= 12; k++) { const a = 0.2 * Math.PI + k / 12 * 0.6 * Math.PI; smile.push(Math.round(cx + Math.cos(a) * r * 0.55), Math.round(cy + Math.sin(a) * r * 0.5)); }
    const scrib = []; for (let k = 0; k < 14; k++) scrib.push(rnd(1000), rnd(1000));
    return { strokes: [{ c, s: 1, p: circ }, { c: 0, s: 2, p: [cx - r * 0.35, cy - r * 0.2, cx - r * 0.34, cy - r * 0.18].map(Math.round) }, { c: 0, s: 2, p: [cx + r * 0.35, cy - r * 0.2, cx + r * 0.36, cy - r * 0.18].map(Math.round) }, { c: 0, s: 1, p: smile }, { c: (c + 2) % 6, s: 0, p: scrib }] };
  }
  // Dépouillement : ballots = choix des votants sur l'ordre affiché, order[k] = auteur de l'entrée k
  function tally(order, entries, ballots) {
    const votes = [0, 0];
    ballots.forEach(k => { if (k === 0 || k === 1) votes[order[k]]++; });
    const empty = entries.map(e => !e || (e.strokes ? !e.strokes.length : !e.t));
    let w, coin = false;
    if (empty[0] && !empty[1]) w = 1;
    else if (empty[1] && !empty[0]) w = 0;
    else if (votes[0] !== votes[1]) w = votes[0] > votes[1] ? 0 : 1;
    else { w = rnd(2); coin = true; }
    return { votes, w, coin };
  }

  const GAMES = {
    light: {
      name: 'Feu vert', cat: 'speed', target: 3, maxRounds: 7,
      rules: ['Le feu reste au rouge, puis passe au vert après un délai au hasard.', 'Clique (ou appuie sur Espace) dès qu\'il passe au vert : le plus rapide marque.', 'Cliquer trop tôt donne le point à l\'adversaire. Premier à 3.'],
      prompt() { return { pub: { delay: 1500 + rnd(3500) }, priv: {} }; },
      timeout: p => p.delay + 4500,
      score: scoreReaction,
      bot: p => botReaction(p.delay)(),
    },
    snatch: {
      name: 'Le Chapardeur', cat: 'speed', target: 3, maxRounds: 7,
      rules: ['Des mots s\'affichent les uns après les autres.', 'Clique seulement quand le mot cible apparaît (« PRENDS ! » ou « VERRE ! »).', 'Cliquer sur un faux mot donne le point à l\'adversaire. Premier à 3.'],
      prompt() {
        const s = pick(SIGNALS), n = 2 + rnd(5), words = [], gaps = [];
        for (let i = 0; i < n; i++) { words.push(pick(s.fakes)); gaps.push(700 + rnd(900)); }
        words.push(s.target); gaps.push(700 + rnd(900));
        return { pub: { words, gaps, target: s.target }, priv: {} };
      },
      timeout: p => p.gaps.reduce((a, b) => a + b, 0) + 4500,
      score: scoreReaction,
      bot: p => botReaction(p.gaps.reduce((a, b) => a + b, 0))(),
    },
    tug: {
      name: 'Tir à la corde', cat: 'speed', kind: 'tug', N: 40, limit: 40000, botRate: 6,
      rules: ['Chaque clic (ou appui sur Espace) tire la corde vers toi.', 'Tape le plus vite possible.', 'Le premier qui amène le nœud jusqu\'à sa ligne gagne. Au bout de 40 secondes, celui qui mène l\'emporte.'],
    },
    bomb: {
      name: 'La Bombe', cat: 'nerve', target: 2, maxRounds: 6, fuse: 14000,
      rules: ['La mèche brûle et le compteur monte. La bombe explose à un moment secret.', 'Arrête-toi quand tu veux : plus tu attends, plus ton score est haut.', 'Si la bombe explose avant que tu t\'arrêtes, tu fais 0. Le plus haut score de la manche marque. Premier à 2.'],
      prompt() { return { pub: {}, priv: { boom: 3000 + rnd(9000) } }; },
      timeout: (p, priv) => priv.boom + 2500,
      events: (p, priv) => [{ at: priv.boom, type: 'boom' }],
      score(p, priv, subs) {
        const ms = subs.map(s => (s ? num(s.ms, 0, 30000) : null));
        const val = ms.map(m => (m !== null && m < priv.boom ? m : -1));
        const pts = [0, 0];
        if (val[0] > val[1]) pts[0] = 1; else if (val[1] > val[0]) pts[1] = 1;
        return { pts, info: { boom: priv.boom, ms } };
      },
      bot() { const ms = 2000 + rnd(7000); return { delay: ms, data: { ms } }; },
    },
    bluff: {
      name: 'Le Grand Bluff', cat: 'nerve', target: 2, maxRounds: 8,
      rules: ['Cache en secret 0, 1, 2 ou 3 jetons dans ta main.', 'Devine le total des deux mains (au moins ce que tu caches).', 'Seul celui qui tombe pile marque. Si vous avez juste tous les deux, ou faux tous les deux, personne ne marque. Premier à 2.'],
      prompt() { return { pub: {}, priv: {} }; },
      timeout: () => 25000,
      score(p, priv, subs) {
        const c = subs.map(s => (s && Number.isInteger(s.c) ? Math.min(3, Math.max(0, s.c)) : null));
        const g = subs.map((s, i) => (s && Number.isInteger(s.g) && c[i] !== null ? Math.min(6, Math.max(c[i], s.g)) : null));
        const total = (c[0] ?? 0) + (c[1] ?? 0);
        const exact = g.map(x => x === total);
        const pts = [0, 0];
        if (exact[0] && !exact[1]) pts[0] = 1; else if (exact[1] && !exact[0]) pts[1] = 1;
        return { pts, info: { c, g, total } };
      },
      bot() { const c = rnd(4); return { delay: 1500 + rnd(3000), data: { c, g: Math.min(6, c + rnd(4)) } }; },
    },
    math: {
      name: 'Calcul éclair', cat: 'brains', target: 4, maxRounds: 9,
      rules: ['Le même calcul s\'affiche chez vous deux.', 'Choisis la bonne carte (souris ou touches 1, 2, 3). Une seule tentative.', 'La bonne réponse la plus rapide marque. Premier à 4.'],
      ...quiz(() => {
        const op = pick(['+', '−', '×']); let x, y, r;
        if (op === '+') { x = 5 + rnd(45); y = 5 + rnd(45); r = x + y; }
        else if (op === '−') { x = 20 + rnd(60); y = 3 + rnd(x - 3); r = x - y; }
        else { x = 2 + rnd(8); y = 2 + rnd(8); r = x * y; }
        const o = new Set([r]);
        while (o.size < 3) { const d = (1 + rnd(5)) * (rnd(2) ? 1 : -1) * (op === '×' && rnd(2) ? x : 1); if (r + d >= 0) o.add(r + d); }
        const opts = shuffle([...o]);
        return { q: `${x} ${op} ${y}`, opts: opts.map(String), ok: opts.indexOf(r) };
      }),
    },
    odd: {
      name: 'L\'intrus', cat: 'brains', target: 4, maxRounds: 9,
      rules: ['Quatre cartes presque identiques s\'affichent.', 'Trouve celle qui est différente (souris ou touches 1 à 4). Une seule tentative.', 'La bonne réponse la plus rapide marque. Premier à 4.'],
      ...quiz(() => {
        const [x, y] = shuffle(pick(PAIRS)), ok = rnd(4);
        return { q: '', opts: [0, 1, 2, 3].map(k => (k === ok ? y : x)), ok };
      }),
    },
    stroop: {
      name: 'Couleur piège', cat: 'brains', target: 4, maxRounds: 9,
      rules: ['Un nom de couleur s\'affiche, écrit dans une autre couleur.', 'Choisis la couleur de l\'encre, pas le mot écrit. Une seule tentative.', 'La bonne réponse la plus rapide marque. Premier à 4.'],
      ...quiz(() => {
        const w = pick(INKS); let ink, o3;
        do ink = pick(INKS); while (ink === w);
        do o3 = pick(INKS); while (o3 === w || o3 === ink);
        const arr = shuffle([ink, w, o3]);
        return { q: { word: w[0], color: ink[1] }, opts: arr.map(x => x[0].toLowerCase()), ok: arr.indexOf(ink) };
      }),
    },
    memo: {
      name: 'Bug de mémoire', cat: 'brains', target: 1, maxRounds: 10,
      rules: ['Une série de cartes s\'allume, la même chez vous deux.', 'Reproduis-la dans l\'ordre (souris ou touches 1 à 4).', 'La série s\'allonge à chaque manche. Le premier qui se trompe alors que l\'autre réussit a perdu.'],
      prompt(r) { const seq = []; for (let i = 0; i < 2 + r; i++) seq.push(rnd(4)); return { pub: { seq }, priv: {} }; },
      timeout: p => 3000 + p.seq.length * 1900,
      score(p, priv, subs) {
        const good = subs.map(s => !!(s && Array.isArray(s.inp) && s.inp.length === p.seq.length && s.inp.every((k, i) => k === p.seq[i])));
        const pts = [0, 0];
        if (good[0] && !good[1]) pts[0] = 1; else if (good[1] && !good[0]) pts[1] = 1;
        return { pts, info: { good, len: p.seq.length } };
      },
      bot(p) {
        const inp = p.seq.slice();
        if (Math.random() > Math.max(0.35, 1 - 0.09 * (p.seq.length - 3))) { const i = rnd(inp.length); inp[i] = (inp[i] + 1 + rnd(3)) % 4; }
        return { delay: 700 + p.seq.length * 560 + p.seq.length * 420, data: { inp } };
      },
    },
    chrono: {
      name: 'Le Chrono', cat: 'skill', target: 2, maxRounds: 5,
      rules: ['Un temps cible s\'affiche (le repère doré sur le cadran) et le chrono démarre.', 'L\'aiguille disparaît au bout d\'une seconde et demie.', 'Arrête-le (clic ou Espace) quand tu penses avoir atteint la cible. Le plus proche marque. Premier à 2.'],
      prompt() { return { pub: { T: 4 + rnd(6) }, priv: {} }; },
      timeout: p => p.T * 1000 + 7000,
      score(p, priv, subs) {
        const ms = subs.map(s => (s ? num(s.ms, 0, 30000) : null));
        const d = ms.map(m => (m === null ? Infinity : Math.abs(m - p.T * 1000)));
        const pts = [0, 0];
        if (d[0] < d[1]) pts[0] = 1; else if (d[1] < d[0]) pts[1] = 1;
        return { pts, info: { ms, d: d.map(x => (x === Infinity ? null : x)) } };
      },
      bot(p) { const ms = p.T * 1000 + rnd(1400) - 700; return { delay: ms, data: { ms } }; },
    },
    plane: {
      name: 'Avion en papier', cat: 'skill', target: 2, maxRounds: 5,
      rules: ['La jauge de puissance monte et descend : clique pour la fixer.', 'Puis la flèche d\'angle oscille : clique pour lancer. Le meilleur angle est autour de 45°.', 'Le vol le plus long marque. Premier à 2.'],
      prompt() { return { pub: { pp: 1100 + rnd(400), ap: 900 + rnd(300) }, priv: {} }; },
      timeout: () => 16000,
      score(p, priv, subs) {
        const shot = subs.map(s => {
          if (!s) return null;
          const t1 = num(s.t1, 0, 20000), t2 = num(s.t2, 0, 20000);
          if (t1 === null || t2 === null) return null;
          const pw = tri(t1 / p.pp), ang = 90 * tri(t2 / p.ap);
          return { pw, ang, dist: flight(pw, ang) };
        });
        const dist = shot.map(s => (s ? s.dist : 0));
        const pts = [0, 0];
        if (dist[0] > dist[1]) pts[0] = 1; else if (dist[1] > dist[0]) pts[1] = 1;
        return { pts, info: { dist, shot } };
      },
      bot(p) {
        const t1 = p.pp * (0.6 + Math.random() * 0.38), t2 = p.ap * (0.3 + Math.random() * 0.4);
        return { delay: 900 + t1 + t2, data: { t1, t2 } };
      },
    },
    target: {
      name: 'Tir à la cible', cat: 'skill', target: 3, maxRounds: 7,
      rules: ['Ton viseur se balade tout seul sur la cible.', 'Tire (clic ou Espace) quand il passe au centre. Un seul tir par manche.', 'Le tir le plus proche du centre marque. Premier à 3.'],
      prompt() {
        return { pub: { fx: 0.0016 + Math.random() * 0.0012, fy: 0.0016 + Math.random() * 0.0012, px: Math.random() * 6.28, py: Math.random() * 6.28 }, priv: {} };
      },
      timeout: () => 11000,
      score(p, priv, subs) {
        const pos = subs.map(s => { const t = s ? num(s.t, 0, 20000) : null; return t === null ? null : aim(p, t); });
        const d = pos.map(q => (q ? Math.hypot(q[0], q[1]) : Infinity));
        const pts = [0, 0];
        if (d[0] < d[1]) pts[0] = 1; else if (d[1] < d[0]) pts[1] = 1;
        return { pts, info: { pos } };
      },
      bot(p) {
        let best = 2000, bd = 9;
        for (let i = 0; i < 14; i++) { const t = 1500 + rnd(5000), q = aim(p, t), d = Math.hypot(q[0], q[1]); if (d < bd) { bd = d; best = t; } }
        return { delay: best, data: { t: best } };
      },
    },


    // ===== Créatif : le public vote =====
    draw: {
      name: 'Duel de dessin', cat: 'creative', kind: 'vote', voteSec: 25,
      rules: ['Un sujet s\'affiche, le même pour vous deux.', 'Vous avez 60 secondes pour le dessiner. Les dessins restent anonymes.', 'Les spectateurs votent pour leur dessin préféré : le plus de votes gagne le duel.'],
      prompt() { return { pub: { word: pick(DRAW_PROMPTS), sec: 60 }, priv: {} }; },
      timeout: p => p.sec * 1000 + 4000,
      clean: cleanDrawing,
      bot() { return { delay: 5000 + rnd(4000), data: botDoodle() }; },
    },
    punch: {
      name: 'Punchline', cat: 'creative', kind: 'vote', voteSec: 25,
      rules: ['Une phrase à compléter s\'affiche, la même pour vous deux.', 'Vous avez 45 secondes pour écrire la réponse la plus drôle. Les réponses restent anonymes.', 'Les spectateurs votent pour leur préférée : le plus de votes gagne le duel.'],
      prompt() { return { pub: { text: pick(PUNCH_PROMPTS), sec: 45 }, priv: {} }; },
      timeout: p => p.sec * 1000 + 4000,
      clean: cleanPunch,
      bot() { return { delay: 6000 + rnd(8000), data: { t: pick(BOT_PUNCH) } }; },
    },
    // ===== Nouveaux duels =====
    aim: {
      name: 'Chasse aux cibles', cat: 'speed', target: 2, maxRounds: 5,
      rules: ['8 cibles apparaissent l\'une après l\'autre, aux mêmes endroits pour vous deux.', 'Touche-les le plus vite possible. Chaque clic raté ajoute 0,3 s de pénalité.', 'Le meilleur temps marque. Premier à 2.'],
      prompt() {
        const pts = [];
        while (pts.length < 8) { const q = [0.1 + Math.random() * 0.8, 0.12 + Math.random() * 0.76]; if (!pts.length || Math.hypot(q[0] - pts[pts.length - 1][0], q[1] - pts[pts.length - 1][1]) > 0.3) pts.push(q); }
        return { pub: { pts }, priv: {} };
      },
      timeout: () => 25000,
      score(p, priv, subs) {
        const tot = subs.map(s => { const ms = s ? num(s.ms, 0, 60000) : null; return ms === null ? Infinity : ms + 300 * (num(s.miss, 0, 99) || 0); });
        const pts = [0, 0];
        if (tot[0] < tot[1]) pts[0] = 1; else if (tot[1] < tot[0]) pts[1] = 1;
        return { pts, info: { tot: tot.map(x => (x === Infinity ? null : Math.round(x))) } };
      },
      bot() { const ms = 4200 + rnd(2600); return { delay: ms, data: { ms, miss: rnd(3) } }; },
    },
    mole: {
      name: 'Tape-taupe', cat: 'speed', target: 2, maxRounds: 5,
      rules: ['Des taupes sortent de leurs trous pendant 12 secondes, au même rythme pour vous deux.', 'Tape chaque taupe avant qu\'elle replonge. Taper un trou vide coûte un demi-point.', 'Le meilleur score marque. Premier à 2.'],
      prompt() {
        const seq = []; let t = 600, last = -1;
        while (t < 12000) { let c; do c = rnd(9); while (c === last); last = c; seq.push({ t, c }); t += 420 + rnd(420); }
        return { pub: { seq, stay: 850 }, priv: {} };
      },
      timeout: () => 16000,
      score(p, priv, subs) {
        const val = subs.map(s => {
          if (!s || !Array.isArray(s.hits)) return -Infinity;
          const hits = new Set(s.hits.filter(i => Number.isInteger(i) && i >= 0 && i < p.seq.length));
          return hits.size - 0.5 * (num(s.miss, 0, 999) || 0);
        });
        const pts = [0, 0];
        if (val[0] > val[1]) pts[0] = 1; else if (val[1] > val[0]) pts[1] = 1;
        return { pts, info: { val: val.map(v => (v === -Infinity ? null : v)), n: p.seq.length } };
      },
      bot(p) { const hits = p.seq.map((_, i) => i).filter(() => Math.random() < 0.7); return { delay: 12600, data: { hits, miss: rnd(3) } }; },
    },
    type: {
      name: 'Dactylo', cat: 'speed', target: 3, maxRounds: 7,
      rules: ['Un mot s\'affiche chez vous deux.', 'Tape-le le plus vite possible, puis Entrée (il part tout seul s\'il est juste).', 'Le mot juste tapé le plus vite marque. Premier à 3.'],
      prompt() { const word = pick(TYPE_WORDS); return { pub: { word }, priv: { word } }; },
      timeout: () => 15000,
      score: scoreTyped,
      bot(p, priv) { const ms = 1600 + priv.word.length * 170 + rnd(1400); return { delay: ms, data: { ms, w: Math.random() < 0.9 ? priv.word : priv.word.slice(1) } }; },
    },
    dice: {
      name: 'Le Dé maudit', cat: 'nerve', target: 2, maxRounds: 6,
      rules: ['Le dé roule tout seul et chaque lancer s\'ajoute à ton total.', 'Arrête-toi quand tu veux pour garder ton total.', 'Mais si le dé tombe sur 1 avant que tu t\'arrêtes, tu repars avec 0. Le plus gros total marque. Premier à 2.'],
      prompt() {
        const bust = 2 + rnd(8), rolls = [];
        for (let k = 0; k < bust; k++) rolls.push(2 + rnd(5));
        rolls.push(1);
        return { pub: { gap: 1000 }, priv: { rolls } };
      },
      timeout: (p, priv) => priv.rolls.length * p.gap + 2500,
      events: (p, priv) => priv.rolls.map((v, k) => ({ at: (k + 1) * p.gap, type: 'roll', data: { v, k } })),
      score(p, priv, subs) {
        const bust = priv.rolls.length - 1;
        const tot = subs.map(s => { const n = s && Number.isInteger(s.n) ? s.n : null; if (n === null || n > bust) return 0; return priv.rolls.slice(0, n).reduce((a, b) => a + b, 0); });
        const pts = [0, 0];
        if (tot[0] > tot[1]) pts[0] = 1; else if (tot[1] > tot[0]) pts[1] = 1;
        return { pts, info: { tot, rolls: priv.rolls, n: subs.map(s => (s && Number.isInteger(s.n) ? s.n : null)) } };
      },
      bot() { const n = 2 + rnd(5); return { delay: n * 1000 + 300, data: { n } }; },
    },
    rps: {
      name: 'Chifoumi', cat: 'nerve', target: 3, maxRounds: 9,
      rules: ['Pierre bat ciseaux, ciseaux bat feuille, feuille bat pierre.', 'Choisis en secret (souris ou touches 1, 2, 3).', 'Le gagnant de la manche marque. Premier à 3.'],
      prompt() { return { pub: {}, priv: {} }; },
      timeout: () => 15000,
      score(p, priv, subs) {
        const k = subs.map(s => (s && [0, 1, 2].includes(s.k) ? s.k : null));
        const pts = [0, 0];
        if (k[0] !== null && k[1] === null) pts[0] = 1;
        else if (k[1] !== null && k[0] === null) pts[1] = 1;
        else if (k[0] !== null && k[0] !== k[1]) pts[(k[0] - k[1] + 3) % 3 === 1 ? 0 : 1] = 1;
        return { pts, info: { k } };
      },
      bot() { return { delay: 1200 + rnd(2500), data: { k: rnd(3) } }; },
    },
    penalty: {
      name: 'Tirs au but', cat: 'nerve', target: 3, maxRounds: 10,
      rules: ['À tour de rôle, l\'un tire et l\'autre plonge.', 'Choisis en secret à gauche, au centre ou à droite (souris ou touches 1, 2, 3).', 'Le tireur marque si le gardien plonge du mauvais côté. Premier à 3 buts.'],
      prompt(r) { return { pub: { shooter: r % 2 === 1 ? 0 : 1 }, priv: {} }; },
      timeout: () => 12000,
      score(p, priv, subs) {
        const k = subs.map(s => (s && [0, 1, 2].includes(s.k) ? s.k : null));
        const sh = p.shooter, shot = k[sh], dive = k[1 - sh];
        const goal = shot !== null && shot !== dive;
        const pts = [0, 0]; if (goal) pts[sh] = 1;
        return { pts, info: { shooter: sh, shot, dive, goal } };
      },
      bot() { return { delay: 1000 + rnd(2500), data: { k: rnd(3) } }; },
    },
    nummem: {
      name: 'Mémoire des chiffres', cat: 'brains', target: 1, maxRounds: 12,
      rules: ['Un nombre s\'affiche quelques secondes, le même chez vous deux.', 'Une fois caché, tape-le de mémoire.', 'Il gagne un chiffre à chaque manche. Le premier qui se trompe alors que l\'autre réussit a perdu.'],
      prompt(r) { let n = String(1 + rnd(9)); for (let i = 1; i < 2 + r; i++) n += rnd(10); return { pub: { len: n.length, show: 1000 + n.length * 450 }, priv: { n } }; },
      timeout: p => p.show + 15000,
      events: (p, priv) => [{ at: 0, type: 'num', data: { n: priv.n } }],
      score(p, priv, subs) {
        const good = subs.map(s => !!(s && String(s.v || '').replace(/\D/g, '') === priv.n));
        const pts = [0, 0];
        if (good[0] && !good[1]) pts[0] = 1; else if (good[1] && !good[0]) pts[1] = 1;
        return { pts, info: { n: priv.n, good, v: subs.map(s => (s ? String(s.v || '').slice(0, 20) : null)) } };
      },
      bot(p, priv) { const ok = Math.random() < Math.max(0.25, 1 - 0.09 * (priv.n.length - 4)); return { delay: p.show + 1500 + rnd(2500), data: { v: ok ? priv.n : priv.n.slice(0, -1) + ((+priv.n.slice(-1) + 1) % 10) } }; },
    },
    chimp: {
      name: 'Ordre des nombres', cat: 'brains', target: 3, maxRounds: 8,
      rules: ['Des nombres s\'affichent sur une grille, aux mêmes places pour vous deux.', 'Touche-les dans l\'ordre, de 1 au plus grand. Dès le premier clic, les autres se cachent !', 'L\'ordre juste le plus rapide marque. Premier à 3.'],
      prompt(r) { const n = Math.min(10, 4 + r); return { pub: { cells: shuffle([...Array(20).keys()]).slice(0, n) }, priv: {} }; },
      timeout: () => 20000,
      score(p, priv, subs) {
        const ok = subs.map(s => !!(s && Array.isArray(s.seq) && s.seq.length === p.cells.length && s.seq.every((c, i) => c === p.cells[i])));
        const ms = subs.map(s => (s ? num(s.ms, 0, 60000) : null));
        const pts = [0, 0];
        if (ok[0] && ok[1]) { if (ms[0] < ms[1]) pts[0] = 1; else if (ms[1] < ms[0]) pts[1] = 1; }
        else if (ok[0]) pts[0] = 1; else if (ok[1]) pts[1] = 1;
        return { pts, info: { ok, ms } };
      },
      bot(p) { const n = p.cells.length, ok = Math.random() < Math.max(0.3, 1.1 - 0.08 * n), ms = 900 + n * 480 + rnd(1500); return { delay: ms, data: { ms, seq: ok ? p.cells : p.cells.slice().reverse() } }; },
    },
    anagram: {
      name: 'Anagramme', cat: 'brains', target: 3, maxRounds: 7,
      rules: ['Les lettres d\'un mot sont mélangées.', 'Retrouve le mot et tape-le (il part tout seul s\'il est juste).', 'La bonne réponse la plus rapide marque. Premier à 3.'],
      prompt() { const word = pick(ANAGRAMS); return { pub: { letters: scramble(word) }, priv: { word } }; },
      timeout: () => 30000,
      score: scoreTyped,
      bot(p, priv) { const ok = Math.random() < 0.7, ms = 3500 + rnd(9000); return { delay: ms, data: { ms, w: ok ? priv.word : p.letters } }; },
    },
    stack: {
      name: 'La Tour', cat: 'skill', target: 2, maxRounds: 5,
      rules: ['Un bloc glisse au-dessus de ta tour : clique (ou Espace) pour le lâcher.', 'Ce qui dépasse est coupé, et le bloc suivant est plus petit et plus rapide.', 'La tour la plus haute marque, puis la plus large en cas d\'égalité. Premier à 2.'],
      prompt() { return { pub: { base: 1300 + rnd(300) }, priv: {} }; },
      timeout: () => 45000,
      score(p, priv, subs) {
        const r = subs.map(s => (s && Array.isArray(s.ts) ? stackSim(p, s.ts) : { floors: 0, w: 0 }));
        const v = r.map(x => x.floors + x.w);
        const pts = [0, 0];
        if (v[0] > v[1]) pts[0] = 1; else if (v[1] > v[0]) pts[1] = 1;
        return { pts, info: { floors: r.map(x => x.floors), w: r.map(x => x.w), blocks: r.map(x => x.blocks || []) } };
      },
      bot(p) {
        const ts = []; let px = 0.25, pw = 0.5; const goal = 5 + rnd(8);
        for (let k = 0; k < goal; k++) {
          const P = stackPeriod(p, k), want = Math.min(0.999, Math.max(0, px / (1 - pw || 1) + (Math.random() - 0.5) * 0.12));
          const t = want * P; ts.push(t);
          const x = (1 - pw) * tri(t / P), l = Math.max(px, x), r = Math.min(px + pw, x + pw);
          if (r - l < 0.01) break; px = l; pw = r - l;
        }
        return { delay: 2000 + ts.length * 1100, data: { ts } };
      },
    },
    glance: {
      name: 'Coup d\'œil', cat: 'skill', target: 3, maxRounds: 8,
      rules: ['Un nuage de points s\'affiche une seconde et demie.', 'Devine combien il y en avait parmi les propositions.', 'La bonne réponse la plus rapide marque. Premier à 3.'],
      ...quiz(() => {
        const n = 9 + rnd(22), dots = [];
        while (dots.length < n) { const q = [0.06 + Math.random() * 0.88, 0.08 + Math.random() * 0.84]; if (dots.every(d => Math.hypot(d[0] - q[0], d[1] - q[1]) > 0.07)) dots.push(q.map(v => Math.round(v * 1000) / 1000)); }
        const o = new Set([n]); while (o.size < 4) { const v = n + (rnd(2) ? 1 : -1) * (1 + rnd(5)); if (v > 3) o.add(v); }
        const opts = shuffle([...o]);
        return { q: { dots }, opts: opts.map(String), ok: opts.indexOf(n) };
      }),
    },
    center: {
      name: 'Pile au centre', cat: 'skill', target: 3, maxRounds: 7,
      rules: ['Un curseur file sur une jauge, de plus en plus vite à chaque manche.', 'Arrête-le (clic ou Espace) le plus près possible du trait central.', 'Le plus proche du centre marque. Premier à 3.'],
      prompt(r) { return { pub: { P: Math.max(380, 1000 - r * 90), off: Math.random() * 2 }, priv: {} }; },
      timeout: () => 12000,
      score(p, priv, subs) {
        const pos = subs.map(s => { const t = s ? num(s.t, 0, 20000) : null; return t === null ? null : tri(t / p.P + p.off); });
        const d = pos.map(x => (x === null ? Infinity : Math.abs(x - 0.5)));
        const pts = [0, 0];
        if (d[0] < d[1]) pts[0] = 1; else if (d[1] < d[0]) pts[1] = 1;
        return { pts, info: { pos } };
      },
      bot(p) {
        let best = 1000, bd = 9;
        for (let i = 0; i < 6; i++) { const t = 800 + rnd(4000), d = Math.abs(tri(t / p.P + p.off) - 0.5); if (d < bd) { bd = d; best = t; } }
        return { delay: best, data: { t: best } };
      },
    },
  };

  // Qui a gagné le duel après une manche ? (règle commune serveur + entraînement)
  function decide(g, score, r) {
    const lead = score[0] === score[1] ? null : score[0] > score[1] ? 0 : 1;
    if (lead !== null && Math.max(score[0], score[1]) >= g.target) return { w: lead };
    if (r >= g.maxRounds) {
      if (lead !== null) return { w: lead };
      if (r >= g.maxRounds + 4) return { w: rnd(2), coin: true }; // égalité interminable : pile ou face
    }
    return { w: null };
  }

  const CATS = { speed: 'Vitesse', nerve: 'Sang-froid', brains: 'Cerveau', skill: 'Adresse', creative: 'Créatif' };
  const catalog = Object.entries(GAMES).map(([id, g]) => ({ id, name: g.name, cat: g.cat, rules: g.rules, target: g.target || null, kind: g.kind || null }));

  return { GAMES, CATS, catalog, decide, rnd, pick, shuffle, tri, flight, aim, stackSim, stackPeriod, norm, RPS, tally, cleanDrawing, cleanPunch };
});
