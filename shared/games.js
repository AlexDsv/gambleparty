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

  const CATS = { speed: 'Vitesse', nerve: 'Sang-froid', brains: 'Cerveau', skill: 'Adresse' };
  const catalog = Object.entries(GAMES).map(([id, g]) => ({ id, name: g.name, cat: g.cat, rules: g.rules, target: g.target || null }));

  return { GAMES, CATS, catalog, decide, rnd, pick, shuffle, tri, flight, aim };
});
