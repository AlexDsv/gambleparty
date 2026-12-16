// Gamble Party : le navigateur affiche l'état envoyé par le serveur et renvoie
// les actions du joueur. En partie, aucune décision de jeu n'est prise ici.
// L'atelier et l'essai des règles rejouent les mêmes mini-jeux en local,
// contre un bot, grâce à la logique partagée (shared/games.js → window.GP).
(() => {
const socket = io();
const LIB = window.GP;
const app = document.getElementById('app');
// L'atelier est caché par défaut. Pour l'afficher sur un appareil, ouvrir le site une fois avec « ?atelier »
// à la fin de l'adresse (c'est ensuite mémorisé) ; « ?atelier=non » le cache à nouveau.
const ATELIER = (() => {
  const q = new URLSearchParams(location.search).get('atelier');
  try {
    if (q === 'non') localStorage.removeItem('gp-atelier');
    else if (q !== null) localStorage.setItem('gp-atelier', '1');
    return localStorage.getItem('gp-atelier') === '1';
  } catch (e) { return q !== null && q !== 'non'; }
})();
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const f2 = ms => (ms / 1000).toFixed(2).replace('.', ',') + ' s';
const fmtO = o => o.toFixed(1).replace('.', ',');
const fm = x => String(x).replace('.', ',');
const minus = n => String(n).replace('-', '−');
const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;

let S = null, ME = null, offset = 0, acts = {}, lastKey = '', err = '';
const ui = { side: null, stake: 1, revealed: '', view: null, teamPick: null };
const CAT = { games: LIB.catalog, cats: LIB.CATS };
const KEY = 'gambleparty';
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} },
};

let ac;
function beep(f = 660, d = 0.12, t = 'square') {
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = t; o.frequency.value = f;
    g.gain.setValueAtTime(0.05, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + d);
    o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + d);
  } catch (e) {}
}

const P = id => S && S.players.find(p => p.id === id);
const game = id => CAT.games.find(g => g.id === id) || { name: '…', rules: [], cat: '' };
const left = () => (S && S.deadline ? Math.max(0, Math.ceil((S.deadline - (Date.now() + offset)) / 1000)) : 0);
const timer = () => `<span class="timer" data-dl>${left()} s</span>`;
setInterval(() => document.querySelectorAll('[data-dl]').forEach(el => { el.textContent = left() + ' s'; }), 250);

app.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  const f = acts[b.dataset.act];
  if (f) f(b.dataset.v, b);
});

// ---------- connexion ----------
socket.on('connect', () => {
  document.querySelector('.net')?.remove();
  const s = store.get(KEY), hash = location.hash.slice(1).toUpperCase();
  if (s && (!hash || hash === s.code)) {
    socket.emit('rejoin', s, res => {
      if (res.err) { store.del(KEY); ME = null; S = null; if (!ui.view) renderHome(); } else ME = res;
    });
  } else if (!ME && !ui.view) renderHome();
});
socket.on('disconnect', () => {
  if (!document.querySelector('.net')) document.body.insertAdjacentHTML('beforeend', '<p class="net done" style="position:fixed;left:12px;right:12px;bottom:12px;z-index:50;text-align:center">Connexion perdue, reconnexion en cours…</p>');
});
socket.on('state', st => {
  offset = st.now - Date.now();
  const prev = S; S = st;
  if (ui.view && S.phase === 'lobby') return; // l'atelier ouvert depuis le salon reste affiché
  if (ui.view) { ui.view = null; stopDuel(); }
  render(prev);
});
socket.on('teampick', m => { if (S && m.round === S.round) { ui.teamPick = m.pid; if (S.phase === 'teampick' && !ui.view) renderTeamPick(); } });

// Grand écran : pendant un duel (ou un essai dans l'atelier), la fenêtre de jeu s'élargit et le contenu
// des mini-jeux grandit. --k = facteur d'agrandissement selon la place en largeur ET en hauteur (de 1 à 1,5).
function fitScreen() {
  const k = Math.max(1, Math.min(1.5, innerWidth / 900, innerHeight / 760));
  document.documentElement.style.setProperty('--k', k.toFixed(3));
}
fitScreen();
addEventListener('resize', fitScreen);
new MutationObserver(() => document.body.classList.toggle('wide', !!app.querySelector('.arena'))).observe(app, { childList: true, subtree: true });

function render(prev) {
  if (ui.view === 'atelier') return renderAtelier();
  if (ui.view) return;
  if (!S || !ME) return renderHome();
  const k = S.phase + ':' + S.round;
  const same = prev && prev.phase === S.phase && prev.round === S.round && k === lastKey;
  if (same && S.phase === 'duel' && D) return refreshBar();
  if (same && S.phase === 'reveal' && $('#rdy')) { refreshBar(); return renderReady(); }
  if (k !== lastKey) { stopDuel(); ui.side = null; ui.stake = 1; ui.teamPick = null; }
  lastKey = k;
  // garde la saisie en cours si l'écran se redessine pendant qu'on tape
  const f = document.activeElement, keep = f && f.id && f.tagName === 'INPUT' ? { id: f.id, v: f.value, a: f.selectionStart, b: f.selectionEnd } : null;
  acts = { leave, atelier: openAtelier };
  ({ lobby: renderLobby, bets: renderBets, reveal: renderReveal, teampick: renderTeamPick, duel: renderDuel, result: renderResult, final: renderFinal })[S.phase]();
  if (keep) { const el = document.getElementById(keep.id); if (el) { el.value = keep.v; el.focus(); try { el.setSelectionRange(keep.a, keep.b); } catch (e) {} } }
}
function refreshBar() { const b = $('.bar'); if (b) b.outerHTML = bar(); }

function leave(v, b) {
  if (S && S.phase !== 'lobby' && !b.dataset.c) { b.dataset.c = 1; b.textContent = 'Vraiment quitter ?'; return; }
  socket.emit('leave');
  store.del(KEY); ME = null; S = null; stopDuel();
  history.replaceState(null, '', location.pathname);
  renderHome();
}

// ---------- accueil ----------
const chips = () => `<div class="chiprow" aria-hidden="true">${['#8b5cf6', '#ff4fa3', '#ffc94d', '#3ff0c3'].map(c => `<i style="--c:${c}"></i>`).join('')}</div>`;
function renderHome() {
  stopDuel();
  const code = location.hash.slice(1).toUpperCase().slice(0, 4);
  const name = store.get(KEY + '-name') || '';
  app.innerHTML = `<header class="hero"><h1>Gamble Party</h1>${chips()}<p>Des duels éclair entre potes, chacun chez soi. Deux joueurs s'affrontent dans un mini-jeu, les autres misent leurs jetons sur le vainqueur.</p></header>
  <section class="poster">
    <div class="field"><label for="nm">Ton pseudo</label><input id="nm" maxlength="14" value="${esc(name)}" autocomplete="nickname"></div>
    ${code ? `<p>Tu es invité dans le salon <b>${esc(code)}</b>.</p><button class="go" data-act="join">Rejoindre le salon ${esc(code)}</button><button class="link wide" data-act="nocode">Créer mon propre salon à la place</button>`
      : `<button class="go" data-act="create">Créer un salon</button><p class="or">ou rejoindre le salon d'un pote</p><div class="joinrow"><input id="cd" maxlength="4" placeholder="CODE" aria-label="Code du salon" autocomplete="off"><button class="go blue sm" style="margin:0" data-act="join">Rejoindre</button></div>`}
    <p class="err" role="alert">${esc(err)}</p>
  </section>
  ${ATELIER ? `<section class="poster"><h2>Atelier des mini-jeux</h2><p>Teste les ${CAT.games.length} mini-jeux contre un bot, sans lancer de partie, et note ceux que tu veux garder, améliorer ou enlever.</p><button class="go gold" data-act="atelier">Ouvrir l'atelier</button></section>` : ''}`;
  acts = {
    create: () => enter('create', {}),
    join: () => enter('join', { code: code || ($('#cd') ? $('#cd').value : '') }),
    nocode: () => { history.replaceState(null, '', location.pathname); renderHome(); },
    atelier: openAtelier,
  };
  app.querySelectorAll('input').forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter') (code || $('#cd')?.value ? acts.join : acts.create)(); }));
}
function enter(ev, data) {
  const name = $('#nm').value.trim();
  if (!name) { err = 'Choisis un pseudo.'; return renderHome(); }
  store.set(KEY + '-name', name);
  beep(520);
  socket.emit(ev, { ...data, name }, res => {
    if (res.err) { err = res.err; return renderHome(); }
    err = ''; ME = res;
    store.set(KEY, { code: res.code, token: res.token });
    history.replaceState(null, '', '#' + res.code);
  });
}

// ---------- éléments communs ----------
function bar() {
  const sc = S.settings.mode === 'team'
    ? `<span class="chip"><i style="--c:var(--pink)"></i>Équipe A <b>${S.teamScore[0]}</b></span><span class="chip"><i style="--c:var(--mint)"></i>Équipe B <b>${S.teamScore[1]}</b></span>`
    : S.players.map(p => `<span class="chip ${p.id === ME.id ? 'me' : ''} ${p.connected ? '' : 'off'}"><i style="--c:${p.color}"></i>${esc(p.name)} <b>${p.coins}</b></span>`).join('');
  return `<div class="bar"><span class="rd">${S.round}/${S.total}</span><div class="chips">${sc}</div><button class="link" data-act="leave">Quitter</button></div>`;
}
const fighters = (a, b, extra) => `<div class="vs">${[a, b].map((p, i) => `${i ? '<div class="vsx">VS</div>' : ''}<div class="fighter" style="--c:${p.color}"><b>${esc(p.name)}</b>${extra ? extra(p) : ''}</div>`).join('')}</div>`;
const tag = p => `<span class="nm" style="--c:${p.color}">${esc(p.name)}</span>`;

// ---------- salon ----------
const MODES = [
  { id: 'bet', name: 'Paris', d: '12 jetons chacun. Les spectateurs misent sur chaque duel ; miser sur l\'outsider rapporte plus. Le plus riche à la fin gagne.' },
  { id: 'team', name: 'Équipes', d: 'Deux équipes. Le mini-jeu est révélé d\'abord, puis chaque équipe envoie son champion. Un point par duel gagné.' },
];
function renderLobby() {
  const s = S.settings, host = S.hostId === ME.id, H = P(S.hostId), dis = host ? '' : 'disabled';
  const url = location.origin + location.pathname + '#' + S.code;
  const opts = s.mode === 'bet' ? ''
    : '<p class="note" style="margin:0">Chacun choisit son équipe avec le bouton à côté de son nom. Il faut au moins 2 joueurs par équipe.</p>';
  app.innerHTML = `
  <section class="poster"><p class="kick">Code du salon</p><div class="code">${esc(S.code)}</div>
    <p>Envoie ce lien à tes potes, ou juste le code :</p>
    <div class="share"><input id="url" readonly value="${esc(url)}" aria-label="Lien d'invitation"><button class="ghost" data-act="copy">Copier le lien</button></div></section>
  <section class="poster"><h2>Joueurs (${S.players.length}/10)</h2><ul class="plist">${S.players.map(p => {
    const mine = p.id === ME.id, can = mine || host;
    return `<li class="${p.connected ? '' : 'off'}"><button class="sw" style="--c:${p.color}" data-act="color" data-v="${p.id}" ${can ? '' : 'disabled'} aria-label="Changer la couleur de ${esc(p.name)}"></button>
      <span class="pn">${esc(p.name)}${mine ? '<small>toi</small>' : ''}${p.id === S.hostId ? '<small>hôte</small>' : ''}${p.connected ? '' : '<small>déconnecté</small>'}</span>
      ${s.mode === 'team' ? `<button class="team t${p.team}" data-act="team" data-v="${p.id}" ${can ? '' : 'disabled'}>Équipe ${p.team ? 'B' : 'A'}</button>` : '<span></span>'}</li>`;
  }).join('')}</ul>
    <p class="note">${S.players.length < 3 ? 'Les paris commencent à 3 joueurs. ' : ''}Lancez un appel vocal à côté : c'est plus drôle de s'entendre râler.</p></section>
  <section class="poster ${host ? '' : 'ro'}"><h2>Réglages</h2>${host ? '' : `<p class="note" style="margin:0 0 10px">Seul l'hôte, ${esc(H ? H.name : '')}, peut modifier les réglages.</p>`}
    <div class="modes">${MODES.map(x => `<button class="mode" data-act="mode" data-v="${x.id}" aria-pressed="${s.mode === x.id}" ${dis}><b>${x.name}</b><span>${x.d}</span></button>`).join('')}</div>
    ${opts ? `<div class="opt-box">${opts}</div>` : ''}
    <p class="lbl" style="margin-top:16px">Nombre de duels</p><div class="row">${[5, 8, 10, 15, 20].map(n => `<button class="tg" data-act="rounds" data-v="${n}" aria-pressed="${s.rounds === n}" ${dis}>${n}</button>`).join('')}</div>
    <p class="lbl" style="margin-top:14px">Familles de mini-jeux</p>
    ${Object.entries(CAT.cats).map(([k, n]) => `<div class="catg ${s.cats.includes(k) ? '' : 'off'}"><button class="tg" data-act="cat" data-v="${k}" aria-pressed="${s.cats.includes(k)}" ${dis}>${esc(n)}</button><ul>${CAT.games.filter(g => g.cat === k).map(g => `<li>${esc(g.name)}</li>`).join('')}</ul></div>`).join('')}
    ${ATELIER ? `<button class="ghost wide" data-act="atelier" style="margin-top:16px">Tester les mini-jeux dans l'atelier</button>` : ''}
  </section>
  ${host ? `<p class="err" role="alert">${esc(err)}</p><button class="go" data-act="start">Lancer la partie</button>` : `<p class="done">En attente du lancement par ${esc(H ? H.name : 'l\'hôte')}…</p>`}
  <button class="link wide" data-act="leave">Quitter le salon</button>`;
  const set = v => socket.emit('settings', v);
  Object.assign(acts, {
    copy: (v, b) => {
      const done = () => { b.textContent = 'Lien copié'; };
      if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, () => $('#url').select()); else $('#url').select();
    },
    color: v => socket.emit('me', { pid: +v, color: true }),
    team: v => socket.emit('me', { pid: +v, team: 1 - P(+v).team }),
    mode: v => set({ mode: v }),
    rounds: v => set({ rounds: +v }), cat: v => set({ cat: v }),
    start: () => socket.emit('start', {}, res => { if (res && res.err) { err = res.err; render(); } else err = ''; }),
  });
}

// ---------- paris ----------
function renderBets() {
  const c = S.cur, A = P(c.a), B = P(c.b), me = P(ME.id), F = [A, B];
  const duelist = c.a === ME.id || c.b === ME.id, mine = c.bets.find(b => b.p === ME.id);
  const feed = c.bets.filter(b => b.side >= 0).map(b => `<li>${tag(P(b.p))} mise ${plural(b.stake, 'jeton')} sur ${esc(F[b.side].name)}</li>`).join('');
  let panel;
  if (duelist) panel = `<p class="done">Tu es en duel contre ${esc((ME.id === c.a ? B : A).name)} ! Les autres misent sur vous. Juste après les paris, tu pourras relire les règles et t'entraîner contre un bot.</p>`;
  else if (mine) panel = `<p class="done">${mine.side < 0 ? 'Tu ne mises pas sur ce duel.' : `Mise enregistrée : ${plural(mine.stake, 'jeton')} sur ${esc(F[mine.side].name)} (cote actuelle ×${fmtO(c.odds[mine.side])}, fixée à la fermeture des paris).`} On attend les autres.</p>`;
  else {
    const max = Math.min(3, me.coins);
    if (ui.stake > max) ui.stake = max;
    const gain = ui.side != null ? Math.max(1, Math.round(ui.stake * (c.odds[ui.side] - 1))) : 0;
    panel = `<h3>À toi de miser (${plural(me.coins, 'jeton')})</h3>
    <div class="two">${F.map((f, i) => `<button class="fbtn" style="--c:${f.color}" data-act="side" data-v="${i}" aria-pressed="${ui.side === i}"><b>${esc(f.name)}</b><span>cote ×${fmtO(c.odds[i])}</span><small>${plural(c.pools[i], 'jeton')} misé${c.pools[i] > 1 ? 's' : ''}</small></button>`).join('')}</div>
    <p class="lbl">Ta mise</p><div class="coins">${[1, 2, 3].map(n => `<button class="coin" data-act="stake" data-v="${n}" aria-pressed="${ui.stake === n}" ${n > max ? 'disabled' : ''}>${n}</button>`).join('')}</div>
    ${ui.side != null ? `<p class="gain">Si ${esc(F[ui.side].name)} gagne : environ +${plural(gain, 'jeton')} à la cote actuelle. La cote retenue est celle à la fermeture des paris, la même pour tout le monde. Sinon, tu perds ta mise.</p>` : ''}
    <button class="go" data-act="bet" ${ui.side == null ? 'disabled' : ''}>Valider la mise</button><button class="ghost wide" data-act="pass">Ne pas miser</button>`;
  }
  // L'épreuve est connue avant de miser
  const g = game(c.gameId), bk = `${S.round}:${c.gameId}:${c.a}`, first = ui.betGame !== bk; ui.betGame = bk;
  preload();
  const gbox = g ? `<div class="betgame ${first ? 'pop' : ''}"><p class="kick">L'épreuve</p><div class="bgname">${esc(g.name)}</div><span class="badge">${esc(CAT.cats[g.cat])}</span>
    <ol class="rules">${g.rules.map(r => `<li>${esc(r)}</li>`).join('')}</ol></div>` : '';
  if (first && g) beep(880, 0.25, 'triangle');
  app.innerHTML = bar() + `<section class="poster"><p class="kick">Duel ${S.round} : les mises ferment dans ${timer()}</p>
    ${fighters(A, B, p => `<span>${plural(p.coins, 'jeton')}</span>`)}${gbox}${panel}${feed ? `<ul class="feed">${feed}</ul>` : ''}</section>`;
  Object.assign(acts, {
    side: v => { ui.side = +v; render(); }, stake: v => { ui.stake = +v; render(); },
    bet: () => { beep(520); socket.emit('bet', { side: ui.side, stake: ui.stake }); },
    pass: () => socket.emit('bet', { pass: true }),
  });
}

// ---------- règles + essai + « prêt » ----------
function renderReveal() {
  const c = S.cur, g = game(c.gameId), A = P(c.a), B = P(c.b), key = lastKey;
  app.innerHTML = bar() + `<section class="poster"><p class="kick">Le mini-jeu du duel ${S.round}</p><div class="slot" id="slot">?</div><div id="rv"></div></section>`;
  const detail = () => {
    $('#slot').textContent = g.name;
    $('#rv').innerHTML = `<div class="badges"><span class="badge">${esc(CAT.cats[g.cat])}</span>${A && B ? `<span class="badge">${esc(A.name)} contre ${esc(B.name)}</span>` : ''}</div>
      <ol class="rules">${g.rules.map(r => `<li>${esc(r)}</li>`).join('')}</ol>
      <div id="rdy"></div>
      <div class="trial"><div class="row" style="justify-content:space-between"><h3 style="margin:0">Essai contre un bot</h3><button class="ghost" data-act="trial" id="trialbtn">Essayer le jeu</button></div>
      <p class="note">L'essai ne compte pas. Il s'arrête tout seul quand le duel commence.</p><div id="trialbox"></div></div>`;
    renderReady();
  };
  acts.ready = () => { beep(700); socket.emit('ready'); };
  acts.force = () => socket.emit('force');
  acts.trial = () => {
    if (D && D.local) { stopDuel(); $('#trialbox').innerHTML = ''; $('#trialbtn').textContent = 'Essayer le jeu'; }
    else startTrial(c.gameId);
  };
  if (ui.revealed === key || ui.betGame === `${S.round}:${c.gameId}:${c.a}` || matchMedia('(prefers-reduced-motion: reduce)').matches) { ui.revealed = key; return detail(); }
  ui.revealed = key;
  let n = 0;
  const tick = () => {
    if (lastKey !== key || !$('#slot')) return;
    if (n >= 14) { beep(880, 0.25, 'triangle'); return detail(); }
    $('#slot').textContent = CAT.games[Math.floor(Math.random() * CAT.games.length)].name;
    beep(260 + Math.random() * 240, 0.03); n++;
    setTimeout(tick, 45 + n * 14);
  };
  tick();
}
const preloaded = new Set();
// Précharge les images et la carte du mini-jeu à venir
function preload() {
  if (S.cur && S.cur.preload) S.cur.preload.forEach(u => { if (!preloaded.has(u)) { preloaded.add(u); new Image().src = u; } });
  if (S.cur && S.cur.gameId === 'geo') worldData().catch(() => {});
}
function renderReady() {
  preload();
  const box = $('#rdy'); if (!box) return;
  const c = S.cur, ready = c.ready || [], act = S.players.filter(p => p.connected);
  const nOk = act.filter(p => ready.includes(p.id)).length, meOk = ready.includes(ME.id), host = S.hostId === ME.id;
  box.innerHTML = `${meOk ? `<p class="done">Tu es prêt. ${nOk} sur ${act.length} joueurs prêts.</p>` : '<button class="go gold" data-act="ready">Je suis prêt</button>'}
    <div class="readyrow">${act.map(p => `<span class="${ready.includes(p.id) ? 'ok' : ''}">${esc(p.name)}${ready.includes(p.id) ? ' : prêt' : ''}</span>`).join('')}</div>
    <p class="note">${S.settings.mode === 'team' ? 'Quand tout le monde est prêt, chaque équipe choisit son champion.' : 'Le duel démarre dès que tout le monde est prêt.'} Départ automatique dans ${timer()} au plus tard.</p>
    ${host && nOk < act.length ? '<button class="link" data-act="force">Lancer sans attendre les autres</button>' : ''}`;
}
function startTrial(gid) {
  const me = P(ME.id), box = $('#trialbox');
  if (!box) return;
  $('#trialbtn').textContent = 'Arrêter l\'essai';
  mountDuel(box, {
    gid, i: 0, local: true, A: { name: 'Toi', color: me ? me.color : '#ff4fa3' }, B: { name: 'Bot', color: '#7d72a8' },
    note: 'Entraînement : ça ne compte pas',
    onEnd: w => endOverlay(w === 0 ? 'Essai gagné !' : 'Le bot gagne l\'essai', 'Rejouer l\'essai', () => startTrial(gid)),
  });
}

function renderTeamPick() {
  const c = S.cur, g = game(c.gameId), myT = P(ME.id).team;
  app.innerHTML = bar() + `<section class="poster"><p class="kick">Duel ${S.round} : ${esc(g.name)}</p><h2>Quel champion envoie ton équipe ?</h2>
    <p>N'importe quel membre de l'équipe peut choisir. Sans choix dans ${timer()}, celui qui a le moins joué y va.</p>
    <div class="two">${[0, 1].map(k => `<div><h3>Équipe ${'AB'[k]}${k === myT ? ' (la tienne)' : ''}</h3>${
      k === myT
        ? S.players.filter(p => p.team === k && p.connected).map(p => `<button class="pbtn" style="--c:${p.color}" data-act="tp" data-v="${p.id}" aria-pressed="${ui.teamPick === p.id}">${esc(p.name)}<small>${plural(p.played, 'duel')} joué${p.played > 1 ? 's' : ''}</small></button>`).join('')
        : `<p class="note">${c.pick[k] ? 'Champion choisi, gardé secret.' : 'Choix en cours…'}</p>`
    }</div>`).join('')}</div></section>`;
  acts.tp = v => { beep(520); ui.teamPick = +v; socket.emit('teampick', { pid: +v }); renderTeamPick(); };
}

// ---------- duel (en ligne ou contre le bot) ----------
let D = null;
// Chrono de la manche : barre qui se vide + secondes restantes
function startClock(ms) {
  stopClock();
  const box = $('#rclock'); if (!box || !(ms > 0)) return;
  const bar = box.querySelector('i'), lbl = box.querySelector('span'), end = now() + ms;
  box.hidden = false; box.classList.remove('low');
  bar.style.transition = 'none'; bar.style.width = '100%'; void bar.offsetWidth;
  bar.style.transition = `width ${ms}ms linear`; bar.style.width = '0%';
  let lastS = null;
  const tick = () => {
    const left = Math.max(0, end - now()), s = Math.ceil(left / 1000);
    lbl.textContent = s + ' s';
    if (s <= 5) box.classList.add('low');
    if (s !== lastS && s <= 3 && s > 0) beep(440, 0.04);
    lastS = s;
    if (left <= 0) stopClock(true);
  };
  tick(); D.clockInt = setInterval(tick, 200);
}
function stopClock(keep) { if (D && D.clockInt) { clearInterval(D.clockInt); D.clockInt = 0; } const box = $('#rclock'); if (box && !keep) box.hidden = true; }
// Entre deux manches : décompte « Manche N » avant la suivante
function nextRoundCountdown(r, wait) {
  const d = D, show = Math.min(3, Math.floor((wait - 1800) / 1000)); // 1,8 s pour lire le résultat, puis le décompte
  if (show < 1) return;
  const at = wait - show * 1000;
  later(() => {
    const a = arena(); if (D !== d || !a) return;
    a.insertAdjacentHTML('beforeend', `<div class="over nextr"><p class="kick">Prépare-toi</p><div class="verdict-msg">Manche ${r + 1}</div><div class="big pop" id="nrc">${show}</div></div>`);
    beep(500);
    for (let k = 1; k < show; k++) later(() => { const e = $('#nrc'); if (!e) return; e.textContent = show - k; e.classList.remove('pop'); void e.offsetWidth; e.classList.add('pop'); beep(500); }, k * 1000);
  }, at);
}
// ---- Écran partagé : les spectateurs voient en direct l'écran des deux duellistes ----
// Côté duelliste : copie de l'arène (les zones de dessin deviennent de petites images) envoyée ~4 fois par seconde
function liveShot() {
  const a = arena(); if (!a || !D) return;
  const cl = a.cloneNode(true);
  const cvs = a.querySelectorAll('canvas'), out = cl.querySelectorAll('canvas');
  cvs.forEach((cv, k) => {
    const im = document.createElement('img'), w = cv.width, h = cv.height;
    if (w && h) {
      const sc = Math.min(1, 320 / w), t = document.createElement('canvas');
      t.width = Math.round(w * sc); t.height = Math.round(h * sc);
      try { t.getContext('2d').drawImage(cv, 0, 0, t.width, t.height); im.src = t.toDataURL('image/jpeg', 0.6); } catch (e) { /* image d'un autre site : ignorée */ }
    }
    im.className = cv.className; im.style.cssText = cv.style.cssText;
    const r = cv.getBoundingClientRect(); im.style.width = r.width + 'px'; im.style.height = r.height + 'px';
    out[k].replaceWith(im);
  });
  a.querySelectorAll('input').forEach((x, k) => { const y = cl.querySelectorAll('input')[k]; if (y) y.setAttribute('value', x.value); });
  cl.querySelectorAll('[id]').forEach(e => e.removeAttribute('id'));
  const html = cl.innerHTML;
  if (html === D.liveLast) return;
  D.liveLast = html;
  socket.emit('duel:view', { r: D.r, html, cls: a.className, w: a.clientWidth, h: a.clientHeight });
}
function startLive() {
  stopLive();
  if (!D || D.local || D.i < 0 || LIB.GAMES[D.g.id].live === false) return;
  D.liveLast = ''; D.liveInt = setInterval(liveShot, 250);
}
function stopLive() { if (D && D.liveInt) { clearInterval(D.liveInt); D.liveInt = 0; } }
// Côté spectateur : les deux écrans côte à côte, réduits à la taille disponible
function onView(m) {
  if (!D || D.i >= 0 || m.r !== D.r) return;
  const box = $('#live'), a = arena(); if (!box || !a) return;
  if (box.hidden) {
    box.innerHTML = [0, 1].map(k => `<div class="lpane" style="--c:${who(k).color}"><div class="lname">${esc(who(k).name)}</div><div class="lwin"><div class="lscale"><p class="hint">En attente de son écran…</p></div></div></div>`).join('');
    box.hidden = false; a.style.display = 'none';
  }
  const pane = box.children[m.i], win = pane.querySelector('.lwin'), sc = pane.querySelector('.lscale');
  const s = Math.min(1, win.clientWidth / m.w);
  sc.className = 'lscale ' + m.cls; sc.style.width = m.w + 'px'; sc.style.height = m.h + 'px'; sc.style.transform = `scale(${s})`;
  win.style.height = m.h * s + 'px';
  sc.innerHTML = m.html;
}
function hideLive() { const box = $('#live'), a = arena(); if (box && !box.hidden) { box.hidden = true; box.innerHTML = ''; } if (a) a.style.display = ''; }
// Photo en plein écran (Où est-ce ?) : un clic ou Échap pour fermer. Le chrono continue derrière.
function lightbox(src) {
  closeLightbox();
  const box = document.createElement('div');
  box.className = 'lightbox';
  box.innerHTML = `<img src="${esc(src)}" alt="Photo agrandie" draggable="false"><p>Clique n'importe où ou appuie sur Échap pour revenir à la carte</p>`;
  box.onclick = closeLightbox;
  document.body.append(box);
}
function closeLightbox() { document.querySelectorAll('.lightbox').forEach(e => e.remove()); }
addEventListener('keydown', e => { if (e.key === 'Escape') closeLightbox(); });
function stopDuel() { closeLightbox(); if (!D) return; if (D.clockInt) clearInterval(D.clockInt); stopLive(); if (D.map) { try { D.map.remove(); } catch (e) {} } if (D.eng) D.eng.stop(); D.timers.forEach(clearTimeout); cancelAnimationFrame(D.raf); D = null; }
const later = (fn, ms) => { D.timers.push(setTimeout(fn, ms)); };
const loop = fn => { const d = D; const f = () => { if (D !== d) return; if (fn() !== false) d.raf = requestAnimationFrame(f); }; d.raf = requestAnimationFrame(f); };
const arena = () => $('#arena');
const who = k => (k ? D.B : D.A);
const mine = () => D.i >= 0;
const now = () => performance.now();
function stat(k, html, cls) { const e = $('#st' + k); if (e) { e.innerHTML = html; e.className = cls || ''; } }
function dsend(data) {
  if (!D || D.i < 0 || D.sent) return;
  D.sent = true;
  if (D.eng) D.eng.sub(data); else socket.emit('duel:sub', data);
  beep(600, 0.05);
}
function tryAnswer(w) { if (!D || D.i < 0 || D.sent) return; if (D.eng) D.eng.tryAnswer(w); else socket.emit('duel:try', { w }); }
function onWrong(m) {
  if (!D || m.r !== D.r) return;
  stat(m.i, `${tag(who(m.i))} : « ${esc(m.w)} » ✗`);
  if (m.i === D.i) { const b = $('#gin'); if (b) { b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake'); } beep(140, 0.1, 'sawtooth'); }
}
function pull() { if (!D || D.i < 0) return; if (D.eng) D.eng.tap(); else socket.emit('duel:tap'); }
function tapArea(a, fn) {
  a.classList.add('tap');
  a.onpointerdown = e => { if (e.target.closest('button')) return; e.preventDefault(); fn(); };
  D.key = e => { if (e.code === 'Space') { fn(); return true; } };
}

function mountDuel(box, { gid, A, B, i, local, note, onEnd }) {
  stopDuel();
  const g = { ...game(gid), id: gid };
  D = { i, A, B, g, local, timers: [], raf: 0, key: null, r: 0, sent: false, eng: null };
  box.innerHTML = `<div class="dhead"><div class="dside ${i === 0 ? 'me' : ''}" style="--c:${A.color}"><span>${esc(A.name)}</span><b id="s0">0</b></div><em>${esc(g.name)}</em><div class="dside ${i === 1 ? 'me' : ''}" style="--c:${B.color}"><span>${esc(B.name)}</span><b id="s1">0</b></div></div>
    <p class="role">${note}</p><div class="rclock" id="rclock" hidden><i></i><span></span></div><div class="arena" id="arena"></div><div class="live" id="live" hidden></div><div class="dstat"><p id="st0"></p><p id="st1"></p></div>`;
  const d = D;
  let n = 3;
  const cd = () => {
    if (D !== d) return;
    const a = arena();
    if (n === 0) {
      a.innerHTML = '<div class="big">C\'est parti !</div>';
      if (local) { d.eng = localEngine(gid, onEnd); d.eng.start(); }
      return;
    }
    a.innerHTML = `<div class="big pop">${n}</div><p class="hint">${esc(g.rules[0] || '')}</p>`;
    beep(500); n--;
    later(cd, local ? 800 : 1000);
  };
  cd();
}
function renderDuel() {
  const c = S.cur, A = P(c.a), B = P(c.b), i = [c.a, c.b].indexOf(ME.id), g = game(c.gameId);
  app.innerHTML = bar() + '<section id="duelbox"></section>';
  mountDuel($('#duelbox'), { gid: c.gameId, A, B, i, local: false, note: i < 0 ? 'Tu regardes le duel en direct' : `Tu affrontes ${esc((i ? A : B).name)}${g.target ? `, premier à ${g.target}` : ''}` });
  if (c.score) { $('#s0').textContent = c.score[0]; $('#s1').textContent = c.score[1]; }
}

// Moteur local : rejoue un duel contre le bot avec les mêmes règles que le serveur.
function localEngine(gid, onEnd) {
  const G = LIB.GAMES[gid], tm = [], rt = [];
  let st = 'idle', r = 0, score = [0, 0], subs = [null, null], pub, priv, rope = 0, lastTap = 0, prep = null;
  const T = (f, ms, list = tm) => { list.push(setTimeout(f, ms)); };
  function next() {
    r++; subs = [null, null];
    ({ pub, priv } = G.prompt(r, prep));
    st = 'round';
    onPrompt({ r, prompt: pub, score });
    if (G.secret) onSecret(G.secret(pub, priv)[0]);
    if (G.events) G.events(pub, priv).forEach(ev => T(() => onEvent({ type: ev.type, r, data: ev.data }), ev.at, rt));
    const b = G.bot(pub, priv);
    T(() => { if (st !== 'round' || subs[1] || !b.data) return; subs[1] = b.data; onSubbed({ i: 1, r }); if (G.attempts) end(); else check(); }, b.delay, rt);
    T(end, G.timeout(pub, priv), rt);
  }
  const check = () => { if (subs[0] && subs[1]) T(end, 250, rt); };
  function end() {
    if (st !== 'round') return;
    rt.forEach(clearTimeout); rt.length = 0;
    if (G.kind === 'vote') {
      st = 'voting';
      const entries = subs.map(x => (x ? G.clean(x) : null)), order = LIB.shuffle([0, 1]), guess = G.voteMode === 'guess';
      onVote({ r, entries: order.map(i => (G.voteEntry ? G.voteEntry(entries[i], priv, i) : entries[i])), voters: [], sec: 3, local: true, mode: G.voteMode || 'pick' });
      T(() => {
        st = 'between';
        const ballots = guess ? [[LIB.rnd(4), LIB.rnd(4)], [LIB.rnd(4), LIB.rnd(4)]] : [LIB.rnd(2)];
        const t = (G.tallyVotes || LIB.tally)(order, entries, ballots, priv), sc = [t.w === 0 ? 1 : 0, t.w === 1 ? 1 : 0];
        onRound({ r, pts: sc, info: { entries, votes: t.votes, order, ...(G.voteInfo ? G.voteInfo(priv) : {}) }, score: sc, w: t.w, coin: t.coin });
        T(() => finish(t.w), 3200);
      }, 2800);
      return;
    }
    st = 'between';
    const res = G.score(pub, priv, subs);
    score[0] += res.pts[0]; score[1] += res.pts[1];
    const { w, coin } = LIB.decide(G, score, r);
    onRound({ r, pts: res.pts, info: res.info, score: score.slice(), w, coin: !!coin, next: w == null ? 6000 : 0 });
    T(() => (w == null ? next() : finish(w)), w == null ? 6000 : 3200);
  }
  function startTug() {
    st = 'tug'; rope = 0; r = 1;
    onPrompt({ r: 1, prompt: { N: G.N, limit: G.limit }, score });
    const bot = () => { if (st !== 'tug') return; pullRope(1); T(bot, 1000 / (G.botRate + Math.random() * 2 - 1)); };
    T(bot, 500);
    T(() => endTug(rope === 0 ? LIB.rnd(2) : rope < 0 ? 0 : 1, rope === 0), G.limit);
  }
  function pullRope(i) { if (st !== 'tug') return; rope += i ? 1 : -1; onTug(rope); if (Math.abs(rope) >= G.N) endTug(rope < 0 ? 0 : 1); }
  function endTug(w, coin) {
    if (st !== 'tug') return;
    st = 'between';
    const sc = [w === 0 ? 1 : 0, w === 1 ? 1 : 0];
    onRound({ r: 1, pts: sc, info: { rope }, score: sc, w, coin: !!coin });
    T(() => finish(w), 3200);
  }
  function finish(w) { st = 'over'; if (onEnd) onEnd(w); }
  return {
    async start() {
      if (gid === 'geo') worldData().catch(() => {});
      if (G.kind === 'image') {
        try { const res = await fetch(`/api/prep/${gid}?n=${G.maxRounds + 4}`); if (!res.ok) throw new Error(); prep = (await res.json()).rounds; }
        catch (e) { const a = arena(); if (a) a.innerHTML = '<div class="big">Images indisponibles</div><p class="hint">Le serveur n\'arrive pas à joindre Wikimedia pour le moment. Réessaie plus tard.</p>'; return; }
        if (st === 'over') return;
      }
      if (G.kind === 'tug') startTug(); else next();
    },
    sub(data) { if (st !== 'round' || subs[0]) return; subs[0] = data; onSubbed({ i: 0, r }); check(); },
    tryAnswer(w) {
      if (st !== 'round' || subs[0]) return;
      if (G.check(priv, w)) { subs[0] = { win: true }; onSubbed({ i: 0, r }); end(); } else onWrong({ i: 0, r, w });
    },
    tap() { const t = Date.now(); if (t - lastTap < 45) return; lastTap = t; pullRope(0); },
    stop() { st = 'over'; tm.forEach(clearTimeout); rt.forEach(clearTimeout); },
  };
}
function endOverlay(title, label, again) {
  const a = arena(); if (!a) return;
  a.insertAdjacentHTML('beforeend', `<div class="over pop"><div class="verdict-msg">${esc(title)}</div><button class="go gold sm" style="width:auto;padding:12px 26px" id="again">${esc(label)}</button></div>`);
  $('#again').onclick = again;
}

// Événements de duel : envoyés par le serveur, ou par le moteur local.
function onPrompt(m) {
  if (!D) return;
  D.timers.forEach(clearTimeout); D.timers = []; cancelAnimationFrame(D.raf);
  Object.assign(D, { r: m.r, sent: false, key: null, t0: now() });
  [0, 1].forEach(k => stat(k, `${tag(who(k))} réfléchit…`));
  const a = arena();
  a.className = 'arena'; a.onpointerdown = null;
  CG[D.g.id].prompt(a, m.prompt);
  // Chrono visible, sauf pour les jeux où la durée est secrète ou déjà affichée
  const G = LIB.GAMES[D.g.id];
  let ms = 0;
  if (G.clock !== false) { try { ms = G.kind === 'tug' ? m.prompt.limit : G.timeout(m.prompt, {}); } catch (e) { ms = 0; } }
  if (ms > 0) startClock(ms); else stopClock();
  hideLive(); startLive();
}
// Vote du public : les deux créations, anonymes, dans un ordre tiré au hasard
function onVote(m) {
  if (!D) return;
  stopClock(); stopLive(); hideLive();
  D.timers.forEach(clearTimeout); D.timers = []; cancelAnimationFrame(D.raf); D.key = null;
  const a = arena(), isDraw = D.g.id === 'draw';
  const canVote = !D.eng && S && m.voters.includes(ME.id);
  if (m.mode === 'guess') return guessVote(a, m, canVote);
  a.className = 'arena'; a.onpointerdown = null;
  const head = canVote ? 'Vote pour ta création préférée' : D.eng ? 'Le jury (le bot) vote au hasard…' : D.i >= 0 ? 'Le public vote… croise les doigts' : 'Vote en cours';
  a.innerHTML = `<p class="hint">${head}</p><div class="entries">${m.entries.map((e, k) => `<div class="entry"><div class="elabel">${isDraw ? 'Dessin' : 'Réponse'} ${'AB'[k]}</div>
    ${isDraw ? `<canvas class="canvas" data-e="${k}" aria-label="Dessin ${'AB'[k]}"></canvas>` : `<div class="punchcard">${e && e.t ? esc(e.t) : '<i>(rien écrit)</i>'}</div>`}
    ${canVote ? `<button class="go sm" data-vote="${k}">Voter ${'AB'[k]}</button>` : ''}</div>`).join('')}</div>
    <p class="hint"><span id="vn">0 vote</span> · <span class="timer" id="vtm">${m.sec} s</span></p>`;
  [0, 1].forEach(k => stat(k, `${tag(who(k))} attend le verdict`));
  if (isDraw) requestAnimationFrame(() => a.querySelectorAll('canvas[data-e]').forEach(cv => { sizeCanvas(cv); paint(cv, (m.entries[+cv.dataset.e] || { strokes: [] }).strokes); }));
  const end = now() + m.sec * 1000;
  const tick = () => { const e = $('#vtm'); if (!e) return; e.textContent = Math.max(0, Math.ceil((end - now()) / 1000)) + ' s'; later(tick, 250); };
  tick();
  if (!canVote) return;
  a.querySelectorAll('[data-vote]').forEach(b => { b.onclick = () => {
    socket.emit('duel:ballot', { k: +b.dataset.vote }); beep(700, 0.06);
    a.querySelectorAll('[data-vote]').forEach(x => { x.disabled = true; });
    b.textContent = 'Ton vote'; b.closest('.entry').classList.add('picked');
  }; });
}
// Mime en emojis : chaque spectateur devine le titre de chaque mime
function guessVote(a, m, canVote) {
  D.timers.forEach(clearTimeout); D.timers = [];
  const sel = [null, null];
  const head = canVote ? 'Devine le titre de chaque mime' : D.eng ? 'Le jury (le bot) devine au hasard…' : D.i >= 0 ? 'Les spectateurs devinent tes emojis…' : 'Les spectateurs devinent';
  const draw = () => {
    a.innerHTML = `<p class="hint">${head}</p><div class="entries">${m.entries.map((e, k) => `<div class="entry"><div class="elabel">Mime ${'AB'[k]}</div>
      <div class="mimes">${e.e.length ? e.e.map(i => LIB.EMOJIS[i]).join('') : '<i class="hint">(rien)</i>'}</div>
      <div class="gopts">${e.opts.map((o, j) => `<button class="ghost" data-g="${k}:${j}" aria-pressed="${sel[k] === j}" ${canVote ? '' : 'disabled'}>${esc(o)}</button>`).join('')}</div></div>`).join('')}</div>
      ${canVote ? `<button class="go sm" id="gok" style="width:auto;padding:10px 26px" ${sel[0] == null && sel[1] == null ? 'disabled' : ''}>Valider mes réponses</button>` : ''}
      <p class="hint"><span id="vn">0 vote</span> · <span class="timer" id="vtm">${m.sec} s</span></p>`;
    if (!canVote) return;
    a.querySelectorAll('[data-g]').forEach(b => { b.onclick = () => { const [k, j] = b.dataset.g.split(':').map(Number); sel[k] = j; const n = $('#vn').textContent; draw(); $('#vn').textContent = n; }; });
    $('#gok').onclick = () => { socket.emit('duel:ballot', { g: sel }); beep(700, 0.06); a.querySelectorAll('button').forEach(x => { x.disabled = true; }); $('#gok').textContent = 'Réponses envoyées'; };
  };
  draw();
  const end = now() + m.sec * 1000;
  const tick = () => { const e = $('#vtm'); if (!e) return; e.textContent = Math.max(0, Math.ceil((end - now()) / 1000)) + ' s'; later(tick, 250); };
  tick();
}
function onSecret(data) { if (D && CG[D.g.id].secret) CG[D.g.id].secret(data); }
function onSubbed(m) { if (D && m.r === D.r) stat(m.i, `${tag(who(m.i))} a répondu`, 'ok'); }
function onEvent(m) { if (D && m.r === D.r && CG[D.g.id].event) CG[D.g.id].event(m); }
function onTug(rope) { if (D && CG[D.g.id].tug) CG[D.g.id].tug(rope); }
function onRound(m) {
  closeLightbox();
  if (!D) return;
  stopClock(); stopLive(); hideLive();
  D.timers.forEach(clearTimeout); D.timers = []; cancelAnimationFrame(D.raf); D.key = null;
  const a = arena();
  a.classList.remove('tap'); a.onpointerdown = null;
  a.querySelectorAll('button').forEach(b => { b.disabled = true; });
  $('#s0').textContent = m.score[0]; $('#s1').textContent = m.score[1];
  D.lastPts = m.pts;
  const lines = CG[D.g.id].round(a, m.info);
  [0, 1].forEach(k => stat(k, `${tag(who(k))} : ${lines[k]}${m.pts[k] ? ' <b>+1</b>' : ''}`, m.pts[k] ? 'ok' : ''));
  const verdict = m.w != null ? `${esc(who(m.w).name)} remporte le duel !${m.coin ? '<br><small>(départagé à pile ou face)</small>' : ''}`
    : m.pts[0] || m.pts[1] ? `Point pour ${esc(who(m.pts[0] ? 0 : 1).name)}` : 'Personne ne marque';
  a.insertAdjacentHTML('beforeend', `<div class="verdict-msg pop">${verdict}</div>`);
  if (m.w != null) beep(m.w === D.i ? 990 : 300, 0.3, 'triangle'); else if (D.i >= 0 && m.pts[D.i]) beep(880, 0.1);
  if (m.w == null && m.next) nextRoundCountdown(m.r, m.next);
}
socket.on('duel:prompt', m => { if (D && !D.eng && S && S.phase === 'duel') onPrompt(m); });
socket.on('duel:subbed', m => { if (D && !D.eng) onSubbed(m); });
socket.on('duel:event', m => { if (D && !D.eng) onEvent(m); });
socket.on('duel:tug', m => { if (D && !D.eng) onTug(m.rope); });
socket.on('duel:round', m => { if (D && !D.eng) onRound(m); });
socket.on('duel:vote', m => { if (D && !D.eng) onVote(m); });
socket.on('duel:view', m => { if (D && !D.eng) onView(m); });
socket.on('duel:wrong', m => { if (D && !D.eng) onWrong(m); });
socket.on('duel:secret', m => { if (D && !D.eng && m.r === D.r) onSecret(m.data); });
socket.on('duel:voted', m => { if (D && !D.eng && m.r === D.r) { const e = $('#vn'); if (e) e.textContent = plural(m.n, 'vote'); } });
addEventListener('keydown', e => {
  if (D && D.key && !e.repeat && !e.target.matches('input,textarea')) { if (D.key(e)) e.preventDefault(); }
});

// ---------- mini-jeux : scènes et saisie ----------
// Saisie tapée (Dactylo, Anagramme) : part toute seule quand le mot est juste
function typed(a, head, hint) {
  a.innerHTML = `<p class="hint">${hint}</p>${head}${mine() ? '<input class="typebox" id="tin" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Ta réponse"><p class="hint">Entrée pour valider</p>' : '<p class="hint">Les duellistes tapent…</p>'}`;
  if (!mine()) return;
  const i = $('#tin'), ans = D.g.id === 'type' ? LIB.norm(a.querySelector('.q').textContent) : null;
  const send = () => { if (D.sent || !i.value.trim()) return; dsend({ w: i.value, ms: now() - D.t0 }); i.disabled = true; };
  i.focus();
  i.addEventListener('input', () => { if (ans && LIB.norm(i.value) === ans) send(); });
  i.addEventListener('keydown', e => { if (e.key === 'Enter') send(); });
}
const typedLines = info => [0, 1].map(k => (info.ok[k] ? `juste en ${f2(info.ms[k])}` : info.w[k] ? `« ${esc(info.w[k])} » (faux)` : 'pas de réponse'));




// ----- Images : carte (Leaflet servi par notre serveur) et effets -----
let leafletP = null;
function leaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (!leafletP) leafletP = new Promise((res, rej) => {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/vendor/leaflet/leaflet.css'; document.head.append(l);
    const sc = document.createElement('script'); sc.src = '/vendor/leaflet/leaflet.js'; sc.onload = () => res(window.L); sc.onerror = rej; document.head.append(sc);
  });
  return leafletP;
}
// Carte du monde dessinée par le navigateur à partir des données libres Natural Earth
// (servies par notre serveur) : aucune clé d'API, aucun service de tuiles externe.
let worldP = null;
function loadScript(src) { return new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = src; sc.onload = res; sc.onerror = rej; document.head.append(sc); }); }
function worldData() {
  if (!worldP) worldP = Promise.all([leaflet(), window.topojson ? null : loadScript('/vendor/topojson/topojson-client.min.js'), fetch('/vendor/world/countries-50m.json').then(r => r.json()),
    fetch('/countries-fr.json').then(r => r.json()).catch(() => ({}))])
    .then(([, , topo, fr]) => {
      const all = window.topojson.feature(topo, topo.objects.countries);
      all.features = all.features.filter(f => f.id !== '010'); // sans l'Antarctique (déformée et inutile ici)
      // Les contours qui traversent la ligne de changement de date (Russie, Fidji…) sautent de +180° à -180° :
      // on « déroule » les longitudes pour éviter des traits horizontaux à travers toute la carte.
      const unwrap = ring => { let off = 0; for (let i = 1; i < ring.length; i++) { const d = ring[i][0] + off - ring[i - 1][0]; if (d > 180) off -= 360; else if (d < -180) off += 360; ring[i] = [ring[i][0] + off, ring[i][1]]; } };
      all.features.forEach(f => { const g = f.geometry; if (!g) return; (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).forEach(poly => poly.forEach(unwrap)); });
      // Noms des pays en français, placés au centre du plus grand morceau de chaque pays
      const labels = [];
      all.features.forEach(f => {
        const g = f.geometry, name = fr[f.properties.name]; if (!g || !name) return;
        let best = null, bestA = 0;
        (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).forEach(poly => { const c = ringCenter(poly[0]); if (c.a > bestA) { bestA = c.a; best = c; } });
        if (!best) return;
        const fix = LABEL_POS[name], lon = ((best.lon + 540) % 360) - 180;
        // plus le pays est grand, plus son nom apparaît tôt quand on zoome
        labels.push({ name, area: bestA, lat: fix ? fix[0] : best.lat, lon: fix ? fix[1] : lon, zoom: bestA > 150 ? 1 : bestA > 25 ? 2.5 : bestA > 4 ? 3.5 : bestA > 0.8 ? 4.5 : 5.5 });
      });
      labels.sort((x, y) => y.area - x.area); // les grands pays d'abord : ils sont prioritaires quand deux noms se chevauchent
      return { countries: all, labels };
    })
    .catch(e => { worldP = null; throw e; });
  return worldP;
}
// Quelques pays dont le centre calculé tombe mal (forme très étirée ou à cheval sur la ligne de changement de date)
const LABEL_POS = { Russie: [62, 95], 'États-Unis': [39, -98], Canada: [58, -105], Norvège: [62, 9.5], Croatie: [45.6, 15.9], Vietnam: [14.5, 108.3], Indonésie: [-2, 114], Japon: [36.5, 138.5], Chili: [-30, -70.5], Malaisie: [3.8, 102.2], Italie: [42.6, 12.7] };
// Centre (barycentre de surface) d'un contour, et sa surface en « degrés² » corrigée de la latitude
function ringCenter(r) {
  let a = 0, x = 0, y = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const k = r[j][0] * r[i][1] - r[i][0] * r[j][1]; a += k; x += (r[j][0] + r[i][0]) * k; y += (r[j][1] + r[i][1]) * k; }
  if (!a) return { a: 0 };
  const lat = y / (3 * a), lon = x / (3 * a);
  return { a: Math.abs(a / 2) * Math.cos(lat * Math.PI / 180), lat, lon };
}
function countryLabels(L, map, labels) {
  map.createPane('labels').style.zIndex = 450;
  const marks = labels.map(l => ({ z: l.zoom, w: l.name.length * 6.4 + 6, m: L.marker([l.lat, l.lon], { pane: 'labels', interactive: false, keyboard: false, icon: L.divIcon({ className: 'cty', html: `<span>${esc(l.name)}</span>`, iconSize: [0, 0] }) }) }));
  // À chaque zoom : on affiche les noms autorisés à ce niveau, sauf ceux qui chevaucheraient un nom déjà placé
  const show = () => {
    const z = map.getZoom(), placed = [];
    marks.forEach(({ z: min, w, m }) => {
      let on = z >= min;
      if (on) {
        const p = map.latLngToLayerPoint(m.getLatLng()), b = [p.x - w / 2, p.y - 8, p.x + w / 2, p.y + 8];
        on = !placed.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
        if (on) placed.push(b);
      }
      if (on && !map.hasLayer(m)) m.addTo(map); else if (!on && map.hasLayer(m)) m.remove();
    });
  };
  map.on('zoomend', show); show();
}
async function worldMap(el) {
  const [L, w] = await Promise.all([leaflet(), worldData()]);
  const map = L.map(el, { minZoom: 1, maxZoom: 9, zoomSnap: 0.5, preferCanvas: true, maxBounds: [[-75, -220], [85, 220]], maxBoundsViscosity: 0.8, attributionControl: true }).setView([25, 10], 1.5);
  L.geoJSON(w.countries, { interactive: false, style: { color: '#7d6bd6', weight: 0.7, fillColor: '#3b2c7e', fillOpacity: 1 } }).addTo(map);
  countryLabels(L, map, w.labels);
  map.attributionControl.setPrefix(false).addAttribution('Natural Earth');
  setTimeout(() => map.invalidateSize(), 50);
  return map;
}
const pin = (L, ll, color, big) => L.circleMarker(ll, { radius: big ? 11 : 9, color: '#fff', weight: 3, fillColor: color, fillOpacity: 1 });
const credit = info => (info.credit ? `<p class="credit">Image : ${info.page ? `<a href="${esc(info.page)}" target="_blank" rel="noopener">${esc(info.credit)}</a>` : esc(info.credit)}</p>` : '');
function guessBox(a) {
  if (!mine()) { a.insertAdjacentHTML('beforeend', '<p class="hint">Les duellistes tapent leurs réponses</p>'); return; }
  a.insertAdjacentHTML('beforeend', '<input class="typebox" id="gin" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Qu\'est-ce que c\'est ?" aria-label="Ta réponse"><p class="hint">Entrée pour proposer, autant de fois que tu veux</p>');
  const i = $('#gin');
  i.focus();
  i.addEventListener('keydown', e => { if (e.key === 'Enter' && i.value.trim()) { tryAnswer(i.value); i.select(); } });
}
// Révèle l'image au fil du temps selon l'effet (zoom, flou, pixels)
function revealImage(a, p, fx) {
  a.innerHTML = `<p class="hint" id="ih">Chargement de l'image…</p><div class="imgbox" id="ib">${fx === 'pixel' ? '<canvas id="ic"></canvas>' : `<img id="ii" alt="Image à deviner" draggable="false">`}</div>`;
  const img = fx === 'pixel' ? new Image() : $('#ii');
  const start = () => {
    if (!$('#ib')) return;
    $('#ih').textContent = 'Qu\'est-ce que c\'est ?';
    const t0 = now();
    if (fx === 'zoom') {
      img.style.transformOrigin = `${p.fx * 100}% ${p.fy * 100}%`; img.style.transform = 'scale(12)';
      requestAnimationFrame(() => requestAnimationFrame(() => { img.style.transition = `transform ${p.dur}ms cubic-bezier(.3,.1,.6,1)`; img.style.transform = 'scale(1)'; }));
    } else if (fx === 'blur') {
      img.style.filter = 'blur(42px)'; img.style.transform = 'scale(1.15)';
      requestAnimationFrame(() => requestAnimationFrame(() => { img.style.transition = `filter ${p.dur}ms linear, transform ${p.dur}ms linear`; img.style.filter = 'blur(0)'; img.style.transform = 'scale(1)'; }));
    } else {
      const cv = $('#ic'), box = $('#ib'), W = box.clientWidth, H = box.clientHeight;
      cv.width = W; cv.height = H;
      const ctx = cv.getContext('2d'), sm = document.createElement('canvas'), sctx = sm.getContext('2d');
      const sc = Math.max(W / img.naturalWidth, H / img.naturalHeight), sw = W / sc, sh = H / sc, sx = (img.naturalWidth - sw) / 2, sy = (img.naturalHeight - sh) / 2;
      let last = -1;
      loop(() => {
        if (!$('#ic')) return false;
        const k = Math.min(1, (now() - t0) / p.dur), cols = Math.round(5 * Math.pow(W / 5, k)), step = Math.max(5, Math.min(W, cols));
        if (step === last) return; last = step;
        const rows = Math.max(3, Math.round(step * H / W));
        sm.width = step; sm.height = rows;
        sctx.drawImage(img, sx, sy, sw, sh, 0, 0, step, rows);
        ctx.imageSmoothingEnabled = false; ctx.drawImage(sm, 0, 0, W, H);
        if (k >= 1) return false;
      });
    }
  };
  img.onload = start;
  img.onerror = () => { const h = $('#ih'); if (h) h.textContent = 'Image introuvable : manche perdue pour tout le monde'; };
  img.src = p.img;
  if (img.complete && img.naturalWidth) start();
  guessBox(a);
}
const imageGameC = fx => ({
  prompt(a, p) { revealImage(a, p, fx); D.img = p.img; },
  round(a, info) {
    a.innerHTML = `<p class="hint">C'était</p><div class="q">${esc(info.label)}</div><div class="imgbox"><img src="${esc(D.img)}" alt="${esc(info.label)}"></div>${credit(info)}`;
    return [0, 1].map(k => (info.label && D.lastPts && D.lastPts[k] ? 'a trouvé en premier' : 'pas trouvé'));
  },
});

// ----- Pack rejouabilité : aides de dessin -----
const flagSvg = f => `<svg class="scene" viewBox="0 0 300 200" style="max-width:calc(300px*var(--k));border-radius:12px;box-shadow:0 12px 30px #0008" role="img" aria-label="Drapeau">${f.cols.map((c, k) => (f.dir === 'v' ? `<rect x="${k * 300 / f.cols.length}" y="0" width="${300 / f.cols.length + 1}" height="200" fill="${c}"/>` : `<rect x="0" y="${k * 200 / f.cols.length}" width="300" height="${200 / f.cols.length + 1}" fill="${c}"/>`)).join('')}</svg>`;
const SHAPES = ['●', '▲', '■', '◆', '★', '✚'], SHCOL = ['#ff4fa3', '#3ff0c3', '#ffc94d', '#5b8cff'];
const sym = v => `<span style="color:${SHCOL[Math.floor(v / 6)]}">${SHAPES[v % 6]}</span>`;
const ARROWS = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'], ARROW_LABEL = ['Haut', 'Droite', 'Bas', 'Gauche'];
// La rotation est faite À L'INTÉRIEUR du dessin (sur le chemin) : l'animation d'apparition « pop » modifie
// le transform CSS du <svg>, ce qui effaçait la rotation pendant l'animation (la flèche pointait vers le haut).
const arrowSvg = (d, inv) => `<svg viewBox="-50 -50 100 100" width="150" class="pop" style="width:calc(150px*var(--k));height:auto;filter:drop-shadow(0 0 18px ${inv ? '#ff4fa3' : '#8b5cf6'})" aria-label="Flèche ${ARROW_LABEL[d]}"><path transform="rotate(${d * 90})" d="M0 -42 L34 0 L12 0 L12 40 L-12 40 L-12 0 L-34 0 Z" fill="${inv ? '#ff4fa3' : '#8b5cf6'}" stroke="#fff" stroke-width="3" stroke-linejoin="round"/></svg>`;
const cardHtml = (v, hidden) => `<div class="pcard ${hidden ? 'back' : ''}">${hidden ? '' : `<b>${v}</b><span>${v}</span>`}</div>`;
function strokeCanvas(cv, pts, color, clear) {
  const ctx = cv.getContext('2d'), W = cv.width, k = W / 1000;
  if (clear) { ctx.fillStyle = '#120a2a'; ctx.fillRect(0, 0, W, W); }
  if (!pts || pts.length < 4) return;
  ctx.strokeStyle = color; ctx.lineWidth = 9 * k; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.shadowColor = color; ctx.shadowBlur = 12 * k;
  ctx.beginPath(); ctx.moveTo(pts[0] * k, pts[1] * k); for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i] * k, pts[i + 1] * k); ctx.stroke(); ctx.shadowBlur = 0;
}
function numberInput(a, label, onSend) {
  a.insertAdjacentHTML('beforeend', `<div class="row" style="justify-content:center"><input class="typebox" id="nv" inputmode="decimal" autocomplete="off" aria-label="${label}" style="max-width:calc(220px*var(--k))"><button class="go sm" id="nvok" style="width:auto;margin:0;padding:10px 22px">Valider</button></div>`);
  const i = $('#nv'), send = () => { if (D.sent || !i.value.trim()) return; onSend(i.value); i.disabled = true; $('#nvok').disabled = true; };
  i.focus(); i.addEventListener('keydown', e => { if (e.key === 'Enter') send(); }); $('#nvok').onclick = send;
}

// ----- Créatif : toile de dessin -----
const PALETTE = ['#1b1236', '#ff4fa3', '#8b5cf6', '#14a37f', '#ffb02e', '#5b8cff', '#e5493a', '#ffffff'];
const SIZES = [5, 12, 30];
function sizeCanvas(cv) { const w = cv.getBoundingClientRect().width || 300; cv.width = cv.height = Math.round(w * Math.min(2, window.devicePixelRatio || 1)); }
function paint(cv, strokes, blank = true) {
  const ctx = cv.getContext('2d'), W = cv.width, k = W / 1000;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, W);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const st of strokes) {
    const p = st.p; ctx.strokeStyle = PALETTE[st.c] || '#000'; ctx.lineWidth = SIZES[st.s] * k;
    ctx.beginPath(); ctx.moveTo(p[0] * k, p[1] * k);
    if (p.length === 2) ctx.lineTo(p[0] * k + 0.1, p[1] * k);
    for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i] * k, p[i + 1] * k);
    ctx.stroke();
  }
  if (blank && !strokes.length) { ctx.fillStyle = '#b3a8d8'; ctx.font = `700 ${Math.round(W / 16)}px Manrope,sans-serif`; ctx.textAlign = 'center'; ctx.fillText('(page blanche)', W / 2, W / 2); }
}
function countdown(id, sec, done) {
  const end = now() + sec * 1000;
  const tick = () => { const e = $('#' + id); if (!e) return; const r = Math.max(0, Math.ceil((end - now()) / 1000)); e.textContent = r + ' s'; e.style.color = r <= 10 ? 'var(--pink)' : ''; if (r <= 0) return done(); later(tick, 250); };
  tick();
}
function entriesView(info, isDraw) {
  return `<div class="entries">${[0, 1].map(k => `<div class="entry ${info.votes[k] >= info.votes[1 - k] ? 'top' : ''}"><div class="elabel">${esc(who(k).name)} : ${plural(info.votes[k], 'vote')}</div>
    ${isDraw ? `<canvas class="canvas" data-a="${k}"></canvas>` : `<div class="punchcard" style="border-color:${who(k).color}">${info.entries[k] && info.entries[k].t ? esc(info.entries[k].t) : '<i>(rien écrit)</i>'}</div>`}</div>`).join('')}</div>`;
}

// Dé : 0 = face vide
function dieSvg(v) {
  const P = { 1: [[50, 50]], 2: [[30, 30], [70, 70]], 3: [[28, 28], [50, 50], [72, 72]], 4: [[30, 30], [70, 30], [30, 70], [70, 70]], 5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]], 6: [[30, 26], [70, 26], [30, 50], [70, 50], [30, 74], [70, 74]] }[v] || [];
  return `<svg viewBox="0 0 100 100" width="110" style="max-width:100%"><rect x="6" y="6" width="88" height="88" rx="20" fill="${v === 1 ? '#ff5a6e' : '#f1ecff'}" style="filter:drop-shadow(0 0 14px ${v === 1 ? '#ff5a6e' : '#8b5cf6'})"/>${P.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="8" fill="${v === 1 ? '#fff' : '#1b1236'}"/>`).join('')}</svg>`;
}
const RPS_SVG = [
  '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M8 44 L14 22 L28 10 L46 14 L58 30 L54 50 L34 56 L16 54 Z" fill="#9a8fc4"/><path d="M14 22 L28 10 L46 14 L36 26 Z" fill="#c9bff0"/><path d="M36 26 L58 30 L54 50 L40 40 Z" fill="#6f639e"/><path d="M8 44 L36 26 M36 26 L34 56" stroke="#4d4380" stroke-width="2" fill="none"/></svg>',
  '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M14 6h28l10 10v42H14z" fill="#f1ecff"/><path d="M42 6v10h10z" fill="#c9bff0"/><path d="M21 27h24M21 35h24M21 43h16" stroke="#8b80b8" stroke-width="3" stroke-linecap="round"/></svg>',
  '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="18" cy="47" r="9" fill="none" stroke="#ff4fa3" stroke-width="5"/><circle cx="46" cy="47" r="9" fill="none" stroke="#ff4fa3" stroke-width="5"/><path d="M24 40L47 8M40 40L17 8" stroke="#e8e2ff" stroke-width="5" stroke-linecap="round"/></svg>',
];
const ZONES = ['Gauche', 'Centre', 'Droite'];
function goalSvg() {
  const net = [];
  for (let x = 50; x < 350; x += 20) net.push(`<line x1="${x}" y1="34" x2="${x}" y2="178" stroke="#ffffff14"/>`);
  for (let y = 44; y < 180; y += 18) net.push(`<line x1="44" y1="${y}" x2="356" y2="${y}" stroke="#ffffff14"/>`);
  return `<svg class="scene" viewBox="0 0 400 240" style="max-width:calc(520px*var(--k))" role="img" aria-label="Cage de but">
    <rect x="0" y="180" width="400" height="60" rx="10" fill="#0f3b2e"/>${net.join('')}
    <line x1="146" y1="34" x2="146" y2="180" stroke="#ffffff22" stroke-dasharray="5 6"/><line x1="254" y1="34" x2="254" y2="180" stroke="#ffffff22" stroke-dasharray="5 6"/>
    <path d="M40 180 V30 H360 V180" fill="none" stroke="#f1ecff" stroke-width="7" stroke-linejoin="round"/>
    <g id="gkeep" style="transition:transform .45s cubic-bezier(.2,.8,.3,1)"><rect x="178" y="112" width="44" height="58" rx="14" fill="#8b5cf6"/><circle cx="200" cy="100" r="14" fill="#f1ecff"/><rect x="150" y="118" width="100" height="10" rx="5" fill="#8b5cf6"/></g>
    <g id="gball" style="transition:transform .45s cubic-bezier(.2,.8,.3,1)"><circle cx="200" cy="215" r="11" fill="#fff"/><circle cx="200" cy="215" r="4" fill="#1b1236"/></g></svg>`;
}
// Tour : blocs empilés vus de face, avec le bloc mobile (ou qui tombe)
function towerSvg(blocks, moving, k, color) {
  const H = 22, base = 330, top = Math.max(0, (blocks.length + 1) - 12) * (H + 2);
  const rect = (b, i, extra = '') => `<rect x="${20 + b.x * 260}" y="${base - i * (H + 2) + top}" width="${Math.max(1, b.w * 260)}" height="${H}" rx="5" fill="${color || `hsl(${255 + i * 9} 85% ${60 + (i % 2) * 6}%)`}" ${extra}/>`;
  return `<svg class="scene" viewBox="0 0 300 370" style="max-width:calc(300px*var(--k))" role="img" aria-label="Tour de blocs">
    <rect x="10" y="${base + H + top}" width="280" height="14" rx="4" fill="#342a5e"/>
    ${blocks.map((b, i) => rect(b, i)).join('')}
    ${moving ? rect(moving, k, moving.fall ? 'opacity=".35" transform="translate(0 30) rotate(8 150 200)"' : 'style="filter:drop-shadow(0 0 10px #ff4fa3)"') : ''}</svg>`;
}

const reactLine = v => (v === 'foul' ? 'faux départ' : v == null ? 'pas de réponse' : `${v} ms`);
const SUITS = [['●', '#ff4fa3'], ['▲', '#3ff0c3'], ['■', '#ffc94d'], ['◆', '#5b8cff']];

// Feu tricolore
const lightSvg = on => `<svg class="scene" viewBox="0 0 360 140" style="max-width:calc(380px*var(--k))" role="img" aria-label="Feu ${on === 'g' ? 'vert' : 'rouge'}">
  <rect x="14" y="18" width="332" height="104" rx="52" fill="#0a0618" stroke="#8b5cf6" stroke-width="3"/>
  ${[['#ff5a6e', 92, 'r'], ['#ffc94d', 180, 'o'], ['#3ff0c3', 268, 'g']].map(([c, x, k]) => `<circle cx="${x}" cy="70" r="36" fill="${c}" opacity="${on === k ? 1 : 0.13}" style="${on === k ? `filter:drop-shadow(0 0 18px ${c})` : ''}"/>`).join('')}</svg>`;

// Jeton doré (Le Chapardeur)
const tokenSvg = `<svg viewBox="0 0 120 120" width="92" aria-hidden="true"><circle cx="60" cy="60" r="50" fill="#e8b84a"/><circle cx="60" cy="60" r="50" fill="none" stroke="#fff6" stroke-width="10" stroke-dasharray="14 12"/><circle cx="60" cy="60" r="32" fill="#c99526"/><text x="60" y="72" text-anchor="middle" font-family="Unbounded,sans-serif" font-size="32" fill="#2a1d04">GP</text></svg>`;

// Corde : le groupe #rp glisse vers la gauche quand A tire
function tugSvg(A, B) {
  const ini = n => esc(String(n).trim().charAt(0).toUpperCase() || '?');
  return `<svg class="scene" viewBox="0 0 640 210" role="img" aria-label="Tir à la corde">
    <rect x="0" y="160" width="640" height="50" rx="10" fill="#0a0618"/>
    <line x1="320" y1="40" x2="320" y2="170" stroke="#3ff0c3" stroke-width="3" stroke-dasharray="6 6"/>
    <line x1="120" y1="60" x2="120" y2="170" stroke="${A.color}" stroke-width="5"/><text x="120" y="52" text-anchor="middle" fill="${A.color}" font-size="14" font-weight="700">${esc(A.name)}</text>
    <line x1="520" y1="60" x2="520" y2="170" stroke="${B.color}" stroke-width="5"/><text x="520" y="52" text-anchor="middle" fill="${B.color}" font-size="14" font-weight="700">${esc(B.name)}</text>
    <g id="rp" style="transition:transform .09s linear">
      <line x1="-200" y1="120" x2="840" y2="120" stroke="#b8894f" stroke-width="10" stroke-linecap="round"/>
      <line x1="-200" y1="120" x2="840" y2="120" stroke="#7a5a2f" stroke-width="10" stroke-dasharray="4 10"/>
      <rect x="310" y="100" width="20" height="40" rx="6" fill="#ff4fa3" stroke="#fff" stroke-width="2" style="filter:drop-shadow(0 0 8px #ff4fa3)"/>
    </g>
    <g transform="translate(34 120)"><circle r="28" fill="${A.color}" stroke="#fff" stroke-width="3"/><text y="10" text-anchor="middle" font-family="Unbounded,sans-serif" font-size="26" fill="#fff">${ini(A.name)}</text></g>
    <g transform="translate(606 120)"><circle r="28" fill="${B.color}" stroke="#fff" stroke-width="3"/><text y="10" text-anchor="middle" font-family="Unbounded,sans-serif" font-size="26" fill="#fff">${ini(B.name)}</text></g>
    </svg>`;
}

// Bombe : la mèche brûle à vitesse constante, sans révéler le moment de l'explosion
const bombSvg = `<svg class="scene" viewBox="0 0 420 250" id="bomb" role="img" aria-label="Bombe à mèche">
  <path id="fz" d="M130 92 C 140 40, 200 26, 232 64 S 300 128, 338 78 S 392 18, 410 44" fill="none" stroke="#c9b37e" stroke-width="6" stroke-linecap="round"/>
  <rect x="114" y="88" width="34" height="22" rx="4" fill="#3a4147"/>
  <circle cx="131" cy="170" r="72" fill="#1b2024"/><ellipse cx="105" cy="140" rx="20" ry="12" fill="#ffffff22" transform="rotate(-35 105 140)"/>
  <circle id="sk" r="7" fill="#ffd36b" style="filter:drop-shadow(0 0 8px #ff9a2e)"/></svg>`;
const boomSvg = () => {
  const pts = []; for (let k = 0; k < 24; k++) { const r = k % 2 ? 60 : 120, a = k / 24 * Math.PI * 2; pts.push(`${210 + Math.cos(a) * r},${125 + Math.sin(a) * r * 0.85}`); }
  return `<svg class="scene pop" viewBox="0 0 420 250" aria-hidden="true"><polygon points="${pts.join(' ')}" fill="#ffd36b" stroke="#e5493a" stroke-width="8"/><text x="210" y="142" text-anchor="middle" font-family="Unbounded,sans-serif" font-size="56" fill="#5a1208">BOUM</text></svg>`;
};

// Chronomètre : un tour de cadran = 10 secondes, repère doré = la cible
function dialSvg(T, hands) {
  const ticks = [];
  for (let k = 0; k < 20; k++) { const a = k / 20 * Math.PI * 2, big = k % 2 === 0, r1 = big ? 78 : 86; ticks.push(`<line x1="${Math.sin(a) * r1}" y1="${-Math.cos(a) * r1}" x2="${Math.sin(a) * 94}" y2="${-Math.cos(a) * 94}" stroke="#e8e2ff" stroke-width="${big ? 4 : 2}"/>`); if (big) ticks.push(`<text x="${Math.sin(a) * 64}" y="${-Math.cos(a) * 64 + 6}" text-anchor="middle" font-size="16" font-weight="700" fill="#b3a8d8">${k / 2}</text>`); }
  const ta = T / 10 * 360;
  return `<svg class="scene" viewBox="-110 -125 220 235" style="max-width:calc(280px*var(--k))" role="img" aria-label="Chronomètre">
    <rect x="-14" y="-124" width="28" height="18" rx="4" fill="#8b5cf6"/>
    <circle r="104" fill="#120a2a" stroke="#8b5cf6" stroke-width="8" style="filter:drop-shadow(0 0 14px #8b5cf6)"/>${ticks.join('')}
    <path d="M0 0 L ${Math.sin((ta - 4) * Math.PI / 180) * 100} ${-Math.cos((ta - 4) * Math.PI / 180) * 100} A 100 100 0 0 1 ${Math.sin((ta + 4) * Math.PI / 180) * 100} ${-Math.cos((ta + 4) * Math.PI / 180) * 100} Z" fill="#3ff0c3" opacity=".8"/>
    ${hands.map((h, k) => `<line id="hd${k}" x1="0" y1="12" x2="0" y2="-86" stroke="${h.color}" stroke-width="5" stroke-linecap="round" transform="rotate(${h.deg || 0})" opacity="${h.hide ? 0 : 1}"/>`).join('')}
    <text id="qm" y="38" text-anchor="middle" font-family="Unbounded,sans-serif" font-size="40" fill="#ff4fa3" opacity="0">?</text>
    <circle r="7" fill="#fff"/></svg>`;
}

// Avion : scène de lancer avec règle graduée, flèche d'angle et trajectoire
const PX0 = 50, PG = 250, PS = 9; // départ, sol, pixels par mètre
function planeSvg() {
  const ticks = [];
  for (let m = 10; m <= 60; m += 10) ticks.push(`<line x1="${PX0 + m * PS}" y1="${PG}" x2="${PX0 + m * PS}" y2="${PG + 10}" stroke="#b3a8d8" stroke-width="2"/><text x="${PX0 + m * PS}" y="${PG + 26}" text-anchor="middle" font-size="13" fill="#b3a8d8">${m} m</text>`);
  const arc = (a1, a2, r) => `M${PX0} ${PG} L${PX0 + Math.cos(a1 * Math.PI / 180) * r} ${PG - Math.sin(a1 * Math.PI / 180) * r} A${r} ${r} 0 0 0 ${PX0 + Math.cos(a2 * Math.PI / 180) * r} ${PG - Math.sin(a2 * Math.PI / 180) * r} Z`;
  return `<svg class="scene" viewBox="0 0 640 290" id="psc" role="img" aria-label="Piste de lancer">
    <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a1466"/><stop offset="1" stop-color="#140c33"/></linearGradient></defs>
    <rect width="640" height="${PG}" fill="url(#sky)" rx="12"/>
    <circle cx="560" cy="50" r="18" fill="#f1ecff" opacity=".85" style="filter:drop-shadow(0 0 12px #c6b2ff)"/>
    <rect y="${PG}" width="640" height="40" fill="#0a0618"/>${ticks.join('')}
    <path d="${arc(0, 90, 80)}" fill="#ffffff0d"/><path d="${arc(40, 50, 80)}" fill="#3ff0c344"/>
    <text x="${PX0 + 86}" y="${PG - 72}" font-size="12" fill="#3ff0c3">45°</text>
    <g id="arw" transform="translate(${PX0} ${PG}) rotate(0)"><line x1="0" y1="0" x2="78" y2="0" stroke="#ffc94d" stroke-width="5" stroke-linecap="round"/><path d="M78 -8 L92 0 L78 8 Z" fill="#ffc94d"/></g>
    <rect x="${PX0 - 18}" y="${PG - 8}" width="36" height="8" rx="2" fill="#8b5cf6"/>
    <g id="trails"></g>
    <path id="pl" d="M12 0 L-12 -8 L-6 0 L-12 8 Z" fill="#f1ecff" stroke="#120a2a" stroke-width="1.5" transform="translate(${PX0} ${PG - 10})"/></svg>`;
}
function trajPoints(pw, ang, D) {
  const a = ang * Math.PI / 180, h = D * Math.tan(a) / 4, sy = Math.min(PS, h > 0 ? 200 / h : PS), pts = [];
  for (let k = 0; k <= 40; k++) { const u = k / 40, x = u * D; pts.push([PX0 + x * PS, PG - 4 * h * u * (1 - u) * sy]); }
  return pts;
}
function flyPlane(pw, ang, color, done) {
  const D = LIB.flight(pw, ang), pts = trajPoints(pw, ang, D), pl = $('#pl'), tr = $('#trails');
  if (!pl || !tr) return;
  tr.insertAdjacentHTML('beforeend', `<polyline id="cur" fill="none" stroke="${color}" stroke-width="3" stroke-dasharray="7 6" points=""/>`);
  const line = $('#cur'), t0 = now(), dur = 1300;
  const step = () => {
    if (!$('#pl')) return;
    const u = Math.min(1, (now() - t0) / dur), k = Math.round(u * 40), [x, y] = pts[k], [x2, y2] = pts[Math.min(40, k + 1)];
    pl.setAttribute('transform', `translate(${x} ${y - 4}) rotate(${Math.atan2(y2 - y, x2 - x) * 180 / Math.PI || 0})`);
    line.setAttribute('points', pts.slice(0, k + 1).map(p => p.join(',')).join(' '));
    if (u < 1) requestAnimationFrame(step); else { line.removeAttribute('id'); if (done) done(D); }
  };
  step();
}

// Cible
const targetSvg = `<svg class="scene" viewBox="-110 -110 220 220" style="max-width:calc(340px*var(--k))" id="tg" role="img" aria-label="Cible">
  ${[[100, '#1b1236'], [80, '#8b5cf6'], [60, '#1b1236'], [40, '#ff4fa3'], [20, '#1b1236']].map(([r, c]) => `<circle r="${r}" fill="${c}" stroke="#ffffff22"/>`).join('')}<circle r="7" fill="#ffc94d" style="filter:drop-shadow(0 0 6px #ffc94d)"/>
  <line x1="-104" y1="0" x2="104" y2="0" stroke="#ffffff1f"/><line x1="0" y1="-104" x2="0" y2="104" stroke="#ffffff1f"/>
  <g id="shots"></g>
  <g id="xh"><circle r="14" fill="none" stroke="#ffffff" stroke-width="3"/><circle r="14" fill="none" stroke="#fff" stroke-width="1"/><line x1="-22" y1="0" x2="-6" y2="0" stroke="#ffffff" stroke-width="3"/><line x1="6" y1="0" x2="22" y2="0" stroke="#ffffff" stroke-width="3"/><line x1="0" y1="-22" x2="0" y2="-6" stroke="#ffffff" stroke-width="3"/><line x1="0" y1="6" x2="0" y2="22" stroke="#ffffff" stroke-width="3"/></g></svg>`;
const shotMark = (q, color) => `<g transform="translate(${q[0] * 100} ${q[1] * 100})"><circle r="18" fill="none" stroke="${color}" stroke-width="3" opacity=".6" class="pop"/><circle r="8" fill="${color}" stroke="#fff" stroke-width="3"/></g>`;

// Jetons du Bluff
const stack = (n, color) => `<div class="stack">${Array.from({ length: n }, () => `<i style="--c:${color}"></i>`).join('') || '<span class="hint">main vide</span>'}</div>`;

const quizHint = { math: 'Combien ça fait ?', odd: 'Trouve l\'intrus', stroop: 'De quelle couleur est l\'encre ?', glance: 'Combien de points ?', sequence: 'Quel nombre vient ensuite ?', flags: 'Quel est ce pays ?' };
const quizC = {
  prompt(a, p) {
    const id = D.g.id, n = p.opts.length;
    const q = id === 'stroop' ? `<div class="q" style="color:${esc(p.q.color)};background:#120a2a;border:1px solid #ffffff22">${esc(p.q.word)}</div>`
      : id === 'glance' ? `<svg class="scene" id="dots" viewBox="0 0 100 60" style="max-width:calc(440px*var(--k));background:#ffffff08;border-radius:16px">${p.q.dots.map(([x, y]) => `<circle cx="${x * 100}" cy="${y * 60}" r="1.9" fill="#3ff0c3"/>`).join('')}</svg>`
      : id === 'flags' ? flagSvg(p.q)
      : id === 'odd' ? '' : `<div class="q"${id === 'sequence' ? ' style="font-size:clamp(20px,5.5vw,34px)"' : ''}>${esc(p.q)}</div>`;
    a.innerHTML = `<p class="hint">${quizHint[id]}</p>${q}<div class="opts n${n}">${p.opts.map((o, k) => `<button class="opt ${id === 'odd' ? 'glyph' : id === 'stroop' || id === 'flags' ? 'word' : ''}" data-k="${k}" ${mine() ? '' : 'disabled'}>${esc(o)}<span class="kb">${k + 1}</span></button>`).join('')}</div>`;
    D.opts = p.opts;
    if (id === 'glance') later(() => { const d = $('#dots'); if (d) d.innerHTML = '<text x="50" y="38" text-anchor="middle" font-size="22" font-weight="800" fill="#ff4fa3">?</text>'; }, 1500);
    if (!mine()) return;
    const bs = [...a.querySelectorAll('.opt')];
    const choose = k => { if (D.sent || k < 0 || k >= n) return; dsend({ k, ms: now() - D.t0 }); bs[k].classList.add('mine'); bs.forEach(b => { b.disabled = true; }); };
    bs.forEach(b => { b.onclick = () => choose(+b.dataset.k); });
    D.key = e => { const k = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code), k2 = ['Numpad1', 'Numpad2', 'Numpad3', 'Numpad4'].indexOf(e.code), v = k >= 0 ? k : k2; if (v >= 0) { choose(v); return true; } };
  },
  round(a, info) {
    a.querySelectorAll('.opt').forEach((b, k) => b.classList.add(k === info.ok ? 'good' : 'wrong'));
    return [0, 1].map(k => (info.ans[k] == null ? 'pas de réponse' : `${esc(D.opts[info.ans[k]])} ${info.ans[k] === info.ok ? '(juste)' : '(faux)'} en ${f2(info.ms[k])}`));
  },
};

const CG = {
  light: {
    prompt(a, p) {
      a.innerHTML = `<div id="tl">${lightSvg('r')}</div><div class="big" id="lt">Attends…</div><p class="hint">${mine() ? 'Clique dès que le feu passe au vert, ou appuie sur Espace' : 'Le premier qui clique au vert marque'}</p>`;
      let green = false, t = 0;
      later(() => {
        green = true; t = now(); beep(880);
        $('#tl').innerHTML = lightSvg('g'); a.classList.add('go-bg');
        if (!D.sent) $('#lt').textContent = 'Maintenant !';
      }, p.delay);
      if (mine()) tapArea(a, () => {
        if (D.sent) return;
        if (!green) { dsend({ foul: true }); $('#lt').textContent = 'Trop tôt !'; $('#tl').innerHTML = lightSvg('o'); }
        else { const ms = now() - t; dsend({ ms }); $('#lt').textContent = `${Math.round(ms)} ms`; }
      });
    },
    round(a, info) { a.classList.remove('go-bg'); return info.v.map(reactLine); },
  },
  snatch: {
    prompt(a, p) {
      a.innerHTML = `<div id="tok">${tokenSvg}</div><div class="q" id="word">…</div><p class="hint" id="sh">${mine() ? `Clique seulement sur « ${esc(p.target)} », ou appuie sur Espace` : `Le mot cible : « ${esc(p.target)} »`}</p>`;
      let shown = null, acc = 0;
      const last = p.words.length - 1;
      p.words.forEach((w, k) => {
        acc += p.gaps[k];
        later(() => {
          const e = $('#word'); if (!e) return;
          e.textContent = w; e.classList.remove('pop'); void e.offsetWidth; e.classList.add('pop');
          e.style.background = k === last ? 'var(--gold)' : '';
          beep(k === last ? 990 : 330, 0.06);
          if (k === last) shown = now();
        }, acc);
      });
      if (mine()) tapArea(a, () => {
        if (D.sent) return;
        if (shown == null) { dsend({ foul: true }); $('#sh').textContent = 'Faux départ !'; }
        else { const ms = now() - shown; dsend({ ms }); $('#sh').textContent = `${Math.round(ms)} ms`; $('#tok').classList.add('pop'); }
      });
    },
    round(a, info) { return info.v.map(reactLine); },
  },
  tug: {
    prompt(a, p) {
      D.N = p.N;
      a.innerHTML = `${tugSvg(D.A, D.B)}${mine() ? '<button class="bigbtn" id="tb">Tire !</button><p class="hint">ou martèle la barre Espace</p>' : '<p class="hint">Les deux duellistes tapent comme des fous</p>'}`;
      if (!mine()) return;
      $('#tb').onpointerdown = e => { e.preventDefault(); pull(); };
      D.key = e => { if (e.code === 'Space') { pull(); return true; } };
    },
    tug(rope) { const g = $('#rp'); if (g && D.N) g.style.transform = `translateX(${rope / D.N * 200}px)`; },
    round(a, info) { const w = info.rope < 0 ? 0 : 1; return [0, 1].map(k => (k === w ? 'a ramené le nœud' : 'a lâché')); },
  },
  bomb: {
    prompt(a) {
      D.boom = false; D.stopped = null;
      a.innerHTML = `${bombSvg}<div class="clockd" id="bv">0</div><p class="hint" style="margin-top:-8px">points</p>${mine() ? '<button class="bigbtn" id="bs">Je m\'arrête</button><p class="hint">ou barre Espace</p>' : '<p class="hint">Qui craquera le premier ?</p>'}`;
      const fz = $('#fz'), sk = $('#sk'), L = fz.getTotalLength(), fuse = LIB.GAMES.bomb.fuse;
      loop(() => {
        if (D.boom || !$('#bv')) return false;
        const e = now() - D.t0, left = L * Math.max(0.02, 1 - e / fuse), pt = fz.getPointAtLength(left);
        fz.setAttribute('stroke-dasharray', `${left} ${L}`);
        sk.setAttribute('cx', pt.x); sk.setAttribute('cy', pt.y); sk.setAttribute('r', 6 + Math.random() * 3);
        if (D.stopped == null) $('#bv').textContent = Math.floor(e / 100);
      });
      if (!mine()) return;
      const stop = () => {
        if (D.sent || D.boom) return;
        const ms = now() - D.t0; D.stopped = ms; dsend({ ms });
        $('#bv').textContent = Math.floor(ms / 100); $('#bs').disabled = true; $('#bs').textContent = 'Arrêté';
      };
      $('#bs').onclick = stop;
      D.key = e => { if (e.code === 'Space') { stop(); return true; } };
    },
    event(m) {
      if (m.type !== 'boom') return;
      D.boom = true; beep(90, 0.7, 'sawtooth');
      const a = arena(), svg = $('#bomb');
      if (svg) svg.outerHTML = boomSvg();
      a.classList.add('boom-bg'); later(() => a.classList.remove('boom-bg'), 900);
      const b = $('#bs'); if (b && !D.sent) { b.disabled = true; b.textContent = 'Boum !'; }
      if (D.stopped == null && $('#bv')) $('#bv').textContent = 'BOUM !';
    },
    round(a, info) {
      a.insertAdjacentHTML('beforeend', `<p class="hint">La bombe a explosé à ${Math.floor(info.boom / 100)} points.</p>`);
      return info.ms.map(ms => (ms == null ? 'n\'a pas bougé : explosé' : ms >= info.boom ? 'trop tard : explosé' : `arrêté à ${Math.floor(ms / 100)} points`));
    },
  },
  bluff: {
    prompt(a) {
      if (!mine()) { a.innerHTML = `<div class="hands">${[0, 1].map(k => `<div class="hand">${stack(3, '#33463e')}<b>${esc(who(k).name)}</b></div>`).join('')}</div><div class="big">Bluff en cours…</div><p class="hint">Chacun cache des jetons et annonce un total en secret</p>`; return; }
      let c = null, g = null;
      const color = who(D.i).color;
      const draw = () => {
        a.innerHTML = `<p class="hint">Combien de jetons caches-tu ?</p><div class="choice">${[0, 1, 2, 3].map(n => `<button data-c="${n}" aria-pressed="${c === n}">${n}</button>`).join('')}</div>
          ${c != null ? `<div class="hand">${stack(c, color)}<span class="hint">ta main</span></div>` : ''}
          <p class="hint">Ton annonce : le total des deux mains</p><div class="choice">${[0, 1, 2, 3, 4, 5, 6].map(n => `<button data-g="${n}" aria-pressed="${g === n}" ${c == null || n < c ? 'disabled' : ''}>${n}</button>`).join('')}</div>
          <button class="bigbtn" id="bok" ${c == null || g == null ? 'disabled' : ''}>Valider</button>`;
        a.querySelectorAll('[data-c]').forEach(b => { b.onclick = () => { c = +b.dataset.c; if (g != null && g < c) g = null; draw(); }; });
        a.querySelectorAll('[data-g]').forEach(b => { b.onclick = () => { g = +b.dataset.g; draw(); }; });
        $('#bok').onclick = () => { dsend({ c, g }); a.innerHTML = `<div class="hand">${stack(c, color)}</div><div class="big">Annonce : ${g}</div><p class="hint">En attente de l'adversaire…</p>`; };
      };
      draw();
    },
    round(a, info) {
      a.innerHTML = `<div class="hands">${[0, 1].map(k => `<div class="hand pop">${stack(info.c[k] ?? 0, who(k).color)}<b>${esc(who(k).name)}</b><span class="hint">annonce ${info.g[k] ?? '—'}</span></div>`).join('')}</div><p class="hint">Total des deux mains</p><div class="big hot">${info.total}</div>`;
      return [0, 1].map(k => (info.c[k] == null ? 'pas de réponse' : `cachait ${info.c[k]}, annonçait ${info.g[k]}${info.g[k] === info.total ? ' (pile !)' : ''}`));
    },
  },
  math: quizC, odd: quizC, stroop: quizC,
  glance: quizC,
  sequence: quizC, flags: quizC,
  zoom: imageGameC('zoom'), blur: imageGameC('blur'), pixel: imageGameC('pixel'),
  geo: {
    prompt(a, p) {
      a.innerHTML = `<div class="geowrap"><div class="geoleft"><div class="imgbox geoimg" id="gimg"><img src="${esc(p.img)}" alt="Photo à localiser" draggable="false"></div><p class="hint">Clique sur la photo pour l'agrandir</p></div>
        <div class="map" id="gmap"></div></div>
        ${mine() ? `<div class="row" style="justify-content:center"><span class="timer" id="gtm">${p.sec} s</span><button class="go sm" id="gok" style="width:auto;margin:0;padding:10px 22px" disabled>Valider</button></div>` : `<p class="hint">Les duellistes placent leur repère · <span class="timer" id="gtm">${p.sec} s</span></p>`}`;
      $('#gimg').onclick = () => lightbox(p.img);
      let guess = null, marker = null;
      const send = () => { if (D.sent || !mine()) return; if (guess) dsend({ lat: guess.lat, lon: guess.lng }); else dsend({}); const b = $('#gok'); if (b) { b.disabled = true; b.textContent = 'Envoyé'; } };
      countdown('gtm', p.sec, send);
      const d0 = D;
      worldMap($('#gmap')).then(map => {
        const L = window.L;
        if (D !== d0 || !$('#gmap')) { map.remove(); return; }
        if (D.map) { D.map.remove(); }
        D.map = map;
        if (!mine()) return;
        D.map.on('click', e => {
          if (D.sent) return;
          guess = e.latlng.wrap();
          if (marker) marker.setLatLng(guess); else marker = pin(L, guess, who(D.i).color).addTo(D.map);
          $('#gok').disabled = false;
        });
        $('#gok').onclick = send;
      }).catch(() => { const m = $('#gmap'); if (m) m.innerHTML = '<p class="hint" style="padding:20px">La carte ne se charge pas.</p>'; });
    },
    round(a, info) {
      if (D.map) { D.map.remove(); D.map = null; }
      a.innerHTML = `<div class="map" id="gres"></div>${credit(info)}`;
      const d0 = D;
      worldMap($('#gres')).then(map => {
        const L = window.L;
        if (D !== d0 || !$('#gres')) { map.remove(); return; }
        D.map = map;
        const truth = [info.lat, info.lon], pts = [truth];
        L.marker(truth, { icon: L.divIcon({ className: 'goal-pin', html: '★', iconSize: [30, 30] }) }).addTo(map);
        info.g.forEach((g, k) => { if (!g) return; pts.push(g); pin(L, g, who(k).color).addTo(map); L.polyline([g, truth], { color: who(k).color, weight: 3, dashArray: '6 8' }).addTo(map); });
        map.fitBounds(L.latLngBounds(pts).pad(0.3), { maxZoom: 6 });
      });
      return info.km.map(km => (km == null ? 'pas de repère' : `à ${km.toLocaleString('fr-FR')} km`));
    },
  },

  quickdraw: {
    prompt(a, p) {
      a.innerHTML = `<p class="hint" id="qh">${mine() ? 'Attends la cible… et dégaine !' : 'Les duellistes attendent la cible'}</p><div class="aimf" id="qf"></div>`;
      const f = $('#qf'); let t = null;
      f.style.background = '#05020e';
      later(() => { t = now(); beep(880); f.style.background = ''; f.innerHTML = `<button class="tgtbtn pop" style="left:${p.x * 100}%;top:${p.y * 100}%" aria-label="Cible"></button>`; $('#qh').textContent = 'FEU !'; }, p.delay);
      if (!mine()) return;
      f.onpointerdown = e => {
        if (D.sent) return;
        if (t == null) { e.preventDefault(); dsend({ foul: true }); $('#qh').textContent = 'Trop tôt !'; return; }
        if (e.target.closest('.tgtbtn')) { e.preventDefault(); const ms = now() - t; dsend({ ms }); $('#qh').textContent = `${Math.round(ms)} ms`; f.innerHTML = ''; }
      };
    },
    round(a, info) { return info.v.map(reactLine); },
  },
  arrows: {
    prompt(a, p) {
      if (!mine()) { a.innerHTML = `${arrowSvg(0, false)}${arrowSvg(2, true)}<p class="hint">Les duellistes enchaînent les flèches (les roses s'inversent)</p>`; return; }
      let i = 0, err = 0;
      const show = () => { a.innerHTML = `<p class="hint">${i + 1} / ${p.seq.length}${err ? ` · ${err} erreur${err > 1 ? 's' : ''}` : ''}</p>${arrowSvg(p.seq[i].d, p.seq[i].inv)}<p class="hint">${p.seq[i].inv ? 'Rose : direction opposée !' : 'Même direction'}</p>
        <div class="arrowpad">${[3, 0, 2, 1].map(d => `<button class="ghost" data-d="${d}" aria-label="${ARROW_LABEL[d]}">${['↑', '→', '↓', '←'][d]}</button>`).join('')}</div>`;
        a.querySelectorAll('[data-d]').forEach(b => { b.onclick = () => press(+b.dataset.d); }); };
      const press = d => {
        if (D.sent) return;
        const want = p.seq[i].inv ? (p.seq[i].d + 2) % 4 : p.seq[i].d;
        if (d === want) beep(500 + i * 30, 0.04); else { err++; beep(140, 0.12, 'sawtooth'); }
        i++;
        if (i === p.seq.length) { const ms = now() - D.t0; dsend({ ms, err }); a.innerHTML = `<div class="big">${f2(ms + err * 500)}</div><p class="hint">${err} erreur${err > 1 ? 's' : ''} comprise${err > 1 ? 's' : ''}</p>`; return; }
        show();
      };
      D.key = e => { const d = ARROWS.indexOf(e.code); if (d >= 0) { press(d); return true; } };
      show();
    },
    round(a, info) { return info.tot.map(t => (t == null ? 'pas fini' : `${f2(t)} pénalités comprises`)); },
  },
  spot: {
    prompt(a, p) {
      const g2 = p.grid.slice(); g2[p.diff.i] = p.diff.v;
      a.innerHTML = `<p class="hint" id="sh">${mine() ? 'Trouve la case qui diffère' : 'Une case diffère entre les deux grilles'}</p><div class="spotwrap">${[p.grid, g2].map(g => `<div class="spotg">${g.map((v, i) => `<button class="spotc" data-i="${i}" ${mine() ? '' : 'disabled'}>${sym(v)}</button>`).join('')}</div>`).join('')}</div>`;
      if (!mine()) return;
      a.querySelectorAll('.spotc').forEach(b => { b.onclick = () => {
        if (D.sent) return;
        const i = +b.dataset.i; dsend({ i, ms: now() - D.t0 });
        a.querySelectorAll(`.spotc[data-i="${i}"]`).forEach(x => x.classList.add('mine'));
        $('#sh').textContent = i === p.diff.i ? 'Trouvé !' : 'Raté…'; beep(i === p.diff.i ? 880 : 140, 0.1);
      }; });
    },
    round(a, info) {
      a.querySelectorAll(`.spotc[data-i="${info.i}"]`).forEach(x => x.classList.add('good'));
      return [0, 1].map(k => (info.ok[k] ? `trouvé en ${f2(info.ms[k])}` : info.ms[k] != null ? 'mauvaise case' : 'pas trouvé'));
    },
  },
  blotto: {
    prompt(a, p) {
      D.lots = p.lots;
      if (!mine()) { a.innerHTML = `<div class="lots">${p.lots.map(v => `<div class="lot"><span class="hint">Lot</span><b>${v}</b><span class="hint">points</span></div>`).join('')}</div><p class="hint">Les duellistes répartissent leurs 10 jetons en secret</p>`; return; }
      const b = [0, 0, 0];
      const draw = () => {
        const left = 10 - b.reduce((x, y) => x + y, 0);
        a.innerHTML = `<p class="hint">Répartis tes 10 jetons : il en reste <b class="hot">${left}</b></p><div class="lots">${p.lots.map((v, k) => `<div class="lot"><span class="hint">Lot de</span><b>${v}</b><span class="hint">points</span>
          <div class="stack" style="flex-wrap:wrap;justify-content:center;max-width:110px">${Array.from({ length: b[k] }, () => '<i style="--c:#ffc94d"></i>').join('')}</div>
          <div class="row" style="justify-content:center"><button class="ic" data-m="${k}" aria-label="Retirer un jeton du lot ${v}" ${b[k] ? '' : 'disabled'}>−</button><b class="bid">${b[k]}</b><button class="ic" data-p="${k}" aria-label="Ajouter un jeton au lot ${v}" ${left ? '' : 'disabled'}>+</button></div></div>`).join('')}</div>
          <button class="bigbtn" id="bok" ${left === 10 ? 'disabled' : ''}>Valider</button>`;
        a.querySelectorAll('[data-p]').forEach(x => { x.onclick = () => { b[+x.dataset.p]++; beep(600, 0.03); draw(); }; });
        a.querySelectorAll('[data-m]').forEach(x => { x.onclick = () => { b[+x.dataset.m]--; draw(); }; });
        $('#bok').onclick = () => { dsend({ b: b.slice() }); a.querySelectorAll('button').forEach(x => { x.disabled = true; }); $('#bok').textContent = 'Envoyé'; };
      };
      draw();
    },
    round(a, info) {
      const lots = D.lots || [0, 0, 0];
      a.innerHTML = `<div class="lots">${[0, 1, 2].map(k => { const w = info.bids[0][k] > info.bids[1][k] ? 0 : info.bids[1][k] > info.bids[0][k] ? 1 : -1; return `<div class="lot" style="${w >= 0 ? `border-color:${who(w).color}` : ''}"><span class="hint">Lot</span><b>${lots[k] || '?'}</b><span>${esc(who(0).name)} : ${info.bids[0][k]}</span><span>${esc(who(1).name)} : ${info.bids[1][k]}</span></div>`; }).join('')}</div>`;
      return info.tot.map(t => `${t} point${t > 1 ? 's' : ''} de lots`);
    },
  },

  estimate: {
    prompt(a, p) {
      D.unit = p.unit;
      a.innerHTML = `<p class="hint">Estimation</p><div class="punchq">${esc(p.q)}${p.unit ? ` <span class="hint">(en ${esc(p.unit)})</span>` : ''}</div>`;
      if (mine()) numberInput(a, 'Ton estimation', v => dsend({ v }));
      else a.insertAdjacentHTML('beforeend', '<p class="hint">Les duellistes tapent leur estimation</p>');
    },
    round(a, info) {
      a.innerHTML = `<p class="hint">La bonne réponse</p><div class="q">${info.a.toLocaleString('fr-FR')} ${esc(D.unit || '')}</div>`;
      return [0, 1].map(k => (info.v[k] == null ? 'pas de réponse' : `${info.v[k].toLocaleString('fr-FR')} (écart ${Math.round(info.e[k] * 100)} %)`));
    },
  },
  cascade: {
    prompt(a, p) {
      a.innerHTML = `<p class="hint">Calcule de tête</p><div class="q" id="cq">${p.start}</div><div class="row" id="cs" style="justify-content:center;font:800 22px Manrope,sans-serif;min-height:34px"></div>`;
      p.steps.forEach((st, k) => later(() => { $('#cq').textContent = st; $('#cq').classList.remove('pop'); void $('#cq').offsetWidth; $('#cq').classList.add('pop'); beep(400 + k * 80, 0.05); $('#cs').textContent = [p.start, ...p.steps.slice(0, k + 1)].join('  '); }, p.gap * (k + 1)));
      later(() => {
        $('#cq').textContent = '= ?';
        if (!mine()) return;
        const t = now();
        numberInput(a, 'Résultat', v => dsend({ v, ms: now() - t }));
      }, p.gap * (p.steps.length + 1));
    },
    round(a, info) {
      a.insertAdjacentHTML('beforeend', `<p class="hint">Résultat : <b class="hot">${info.a}</b></p>`);
      return [0, 1].map(k => (info.ok[k] ? `juste en ${f2(info.ms[k])}` : info.v[k] ? `${esc(info.v[k])} (faux)` : 'pas de réponse'));
    },
  },
  circle: {
    prompt(a) {
      if (!mine()) { a.innerHTML = '<div class="big">○</div><p class="hint">Les duellistes dessinent leur plus beau cercle</p>'; return; }
      a.innerHTML = '<p class="hint" id="ch">Dessine un cercle d\'un seul trait</p><canvas class="canvas" id="cc" aria-label="Zone de dessin du cercle"></canvas>';
      const cv = $('#cc'); sizeCanvas(cv); strokeCanvas(cv, [], '#fff', true);
      let pts = null;
      const pos = e => { const r = cv.getBoundingClientRect(); return [Math.round((e.clientX - r.left) / r.width * 1000), Math.round((e.clientY - r.top) / r.height * 1000)]; };
      cv.onpointerdown = e => { if (D.sent) return; e.preventDefault(); cv.setPointerCapture(e.pointerId); pts = pos(e); strokeCanvas(cv, [], '#fff', true); };
      cv.onpointermove = e => { if (!pts || pts.length > 3000) return; const [x, y] = pos(e), n = pts.length; if (Math.hypot(x - pts[n - 2], y - pts[n - 1]) < 5) return; pts.push(x, y); strokeCanvas(cv, pts.slice(-4), '#3ff0c3'); };
      cv.onpointerup = () => {
        if (!pts || D.sent) return;
        const sc = LIB.circleScore(pts);
        if (pts.length < 80) { $('#ch').textContent = 'Trop petit ou trop court : recommence'; pts = null; return; }
        dsend({ p: pts }); $('#ch').textContent = `Rondeur : ${fm(sc)} / 100`; pts = null;
      };
    },
    round(a, info) {
      a.innerHTML = `<canvas class="canvas" id="cr"></canvas>`;
      const cv = $('#cr'); sizeCanvas(cv); strokeCanvas(cv, [], '#fff', true);
      [0, 1].forEach(k => strokeCanvas(cv, info.p[k], who(k).color));
      return info.sc.map(v => `${fm(v)} / 100`);
    },
  },
  wire: {
    prompt(a, p) {
      const P = p.pts.map(([x, y]) => [x * 1000, y * 600]), half = p.w * 600 / 2, line = P.map(q => q.join(',')).join(' ');
      const segs = []; let tot = 0; for (let i = 1; i < P.length; i++) { const l = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); segs.push([tot, l]); tot += l; }
      a.innerHTML = `<p class="hint" id="wh">${mine() ? 'Pose ton curseur sur la pastille verte' : 'Les duellistes suivent le fil'}</p>
        <svg class="scene wiresvg" id="ws" viewBox="0 0 1000 600" role="img" aria-label="Parcours"><rect width="1000" height="600" rx="24" fill="#05020e"/>
        <polyline points="${line}" fill="none" stroke="#8b5cf6" stroke-opacity=".35" stroke-width="${half * 2}" stroke-linecap="round" stroke-linejoin="round" id="wc"/>
        <polyline points="${line}" fill="none" stroke="#c6b2ff" stroke-width="3" stroke-dasharray="10 10"/>
        <circle cx="${P[0][0]}" cy="${P[0][1]}" r="${half}" fill="#3ff0c3"/><rect x="${P[P.length - 1][0] - 24}" y="${P[P.length - 1][1] - half}" width="40" height="${half * 2}" rx="8" fill="#ff4fa3"/>
        <circle id="wr" r="${half * 0.7}" fill="none" stroke="#ffc94d" stroke-width="5" opacity="0"/><circle id="wd" r="9" fill="#fff" opacity="0"/></svg>`;
      if (!mine()) return;
      const sv = $('#ws'); let st = 'wait', t0 = 0, hits = 0, out = false, prog = 0;
      const proj = (x, y) => { let best = Infinity, at = 0; for (let i = 1; i < P.length; i++) { const [ax, ay] = P[i - 1], [bx, by] = P[i], dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))), d = Math.hypot(x - ax - t * dx, y - ay - t * dy); if (d < best) { best = d; at = segs[i - 1][0] + t * segs[i - 1][1]; } } return [best, at]; };
      // Position à reprendre après un contact (point jaune), et dernière position connue du curseur
      const mark = (x, y, on) => { const m = $('#wr'); m.setAttribute('cx', x); m.setAttribute('cy', y); m.setAttribute('opacity', on ? 1 : 0); };
      const atPoint = d => { for (let i = 1; i < P.length; i++) { const [s0, l] = segs[i - 1]; if (d <= s0 + l) { const t = (d - s0) / l; return [P[i - 1][0] + t * (P[i][0] - P[i - 1][0]), P[i - 1][1] + t * (P[i][1] - P[i - 1][1])]; } } return P[P.length - 1]; };
      let last = null;
      // Traite un point du parcours du curseur
      const step = (x, y) => {
        if (st === 'done') return;
        if (st === 'wait') { if (Math.hypot(x - P[0][0], y - P[0][1]) < half) { st = 'run'; t0 = now(); beep(700, 0.05); $('#wh').textContent = 'C\'est parti ! Ne touche pas les bords'; } return; }
        const [d, at] = proj(x, y);
        if (d > half) {
          if (!out) { out = true; hits++; beep(120, 0.15, 'sawtooth'); $('#wc').setAttribute('stroke', '#ff5a6e'); mark(...atPoint(prog), true); $('#wh').textContent = `Touché ! ${hits} contact${hits > 1 ? 's' : ''}. Reviens au point jaune`; }
          return;
        }
        if (out) {
          if (Math.abs(at - prog) > 70) return; // il faut reprendre là où on est sorti, pas plus loin
          out = false; $('#wc').setAttribute('stroke', '#8b5cf6'); mark(0, 0, false); $('#wh').textContent = 'C\'est reparti !';
        }
        if (at <= prog + 70) prog = Math.max(prog, at);
        if (prog >= tot - 30) { st = 'done'; const ms = now() - t0; dsend({ ms, hits }); $('#wh').textContent = `Arrivé en ${f2(ms)} + ${hits} contact${hits > 1 ? 's' : ''}`; }
      };
      const move = e => {
        if (D.sent) return;
        const r = sv.getBoundingClientRect(), evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
        for (const ev of evs.length ? evs : [e]) {
          const x = (ev.clientX - r.left) / r.width * 1000, y = (ev.clientY - r.top) / r.height * 600;
          // Mouvement rapide : on découpe le trajet en petits pas pour ne rien rater (bords touchés, progression)
          const n = last ? Math.min(200, Math.ceil(Math.hypot(x - last[0], y - last[1]) / 8)) : 1;
          for (let k = 1; k <= n; k++) step(last ? last[0] + (x - last[0]) * k / n : x, last ? last[1] + (y - last[1]) * k / n : y);
          last = [x, y];
          const dot = $('#wd'); dot.setAttribute('cx', x); dot.setAttribute('cy', y); dot.setAttribute('opacity', 1);
        }
      };
      sv.onpointermove = move;
      sv.onpointerdown = e => { last = null; move(e); };
      sv.onpointerleave = () => { last = null; };
    },
    round(a, info) { return info.tot.map(t => (t == null ? 'pas arrivé' : `${f2(t)} pénalités comprises`)); },
  },
  rhythm: {
    prompt(a, p) {
      a.innerHTML = `<p class="hint" id="rh">Écoute le rythme…</p><div class="pulse" id="rp"></div><div class="row" id="rt" style="justify-content:center;min-height:24px"></div>`;
      for (let k = 0; k < 6; k++) later(() => { const e = $('#rp'); if (!e) return; e.classList.remove('beat'); void e.offsetWidth; e.classList.add('beat'); beep(880, 0.06, 'triangle'); }, p.lead + k * p.I);
      later(() => { $('#rh').textContent = mine() ? 'À toi : continue le rythme, 6 fois' : 'Les duellistes continuent le rythme'; $('#rp').classList.add('off'); }, p.lead + 5 * p.I + 120);
      if (!mine()) return;
      const t = [];
      tapArea(a, () => {
        if (D.sent) return;
        const x = now() - D.t0;
        if (x < p.lead + 5.5 * p.I) return;
        t.push(x); beep(520, 0.04);
        $('#rt').innerHTML = t.map(() => '<i class="tapdot"></i>').join('');
        if (t.length === 6) { dsend({ t }); $('#rh').textContent = 'Envoyé'; }
      });
    },
    round(a, info) { return info.err.map(e => (e == null ? 'pas assez de tapes' : `écart moyen de ${e} ms`)); },
  },
  emoji: {
    prompt(a, p) {
      D.mimeSec = p.sec;
      if (!mine()) { a.innerHTML = `<div class="big">Les mimes se préparent…</div><p class="hint">Chacun a reçu un titre secret · <span class="timer" id="mtm">${p.sec} s</span></p>`; countdown('mtm', p.sec, () => {}); return; }
      a.innerHTML = '<p class="hint">Ton titre secret arrive…</p>';
    },
    secret(data) {
      const a = arena(), e = [];
      a.innerHTML = `<p class="hint">${esc(data.kind)} à faire deviner</p><div class="punchq">${esc(data.title)}</div>
        <div class="mimes" id="me"></div>
        <div class="emojis">${LIB.EMOJIS.map((x, i) => `<button data-e="${i}" aria-label="Emoji ${i + 1}">${x}</button>`).join('')}</div>
        <div class="row" style="justify-content:center"><span class="timer" id="mtm">${D.mimeSec} s</span><button class="ghost tsm" id="mdel">Effacer le dernier</button><button class="go sm" id="mok" style="width:auto;margin:0;padding:10px 22px">Envoyer</button></div>`;
      const show = () => { $('#me').innerHTML = e.length ? e.map(i => LIB.EMOJIS[i]).join('') : '<span class="hint">Choisis jusqu\'à 6 emojis</span>'; };
      a.querySelectorAll('[data-e]').forEach(b => { b.onclick = () => { if (D.sent || e.length >= 6) return; e.push(+b.dataset.e); beep(600, 0.03); show(); }; });
      $('#mdel').onclick = () => { e.pop(); show(); };
      const send = () => { if (D.sent) return; dsend({ e: e.slice() }); a.querySelectorAll('button').forEach(b => { b.disabled = true; }); $('#mok').textContent = 'Envoyé'; };
      $('#mok').onclick = send;
      show();
      countdown('mtm', D.mimeSec, send);
    },
    round(a, info) {
      a.innerHTML = `<p class="hint">Les réponses</p><div class="entries">${[0, 1].map(k => `<div class="entry ${info.votes[k] >= info.votes[1 - k] ? 'top' : ''}"><div class="elabel">${esc(who(k).name)}</div><div class="mimes">${info.entries[k] && info.entries[k].e.length ? info.entries[k].e.map(i => LIB.EMOJIS[i]).join('') : '(rien)'}</div><div class="punchcard" style="min-height:70px;border-color:${who(k).color}">${esc(info.titles[k])}</div><span class="hint">${info.votes[k]} bonne${info.votes[k] > 1 ? 's' : ''} réponse${info.votes[k] > 1 ? 's' : ''}</span></div>`).join('')}</div>`;
      return info.votes.map(v => `deviné ${v} fois`);
    },
  },

  draw: {
    prompt(a, p) {
      if (!mine()) {
        a.innerHTML = `<p class="hint">Le sujet</p><div class="punchq">${esc(p.word)}</div><div class="big">Les artistes dessinent…</div><p class="hint">Les dessins restent anonymes jusqu'au vote · <span class="timer" id="dtm">${p.sec} s</span></p>`;
        countdown('dtm', p.sec, () => {});
        return;
      }
      let col = 0, sz = 1, cur = null, count = 0;
      const strokes = [];
      a.innerHTML = `<p class="hint">Dessine : <b class="hot">${esc(p.word)}</b></p>
        <canvas class="canvas" id="cv" aria-label="Zone de dessin"></canvas>
        <div class="tools">${PALETTE.map((c, k) => `<button class="swatch" data-col="${k}" style="--s:${c}" aria-label="Couleur ${k + 1}${k === 7 ? ' (gomme)' : ''}" aria-pressed="${k === col}"></button>`).join('')}
          <span class="sep"></span>${SIZES.map((v, k) => `<button class="size" data-sz="${k}" aria-pressed="${k === sz}" aria-label="Taille ${k + 1}"><i style="width:${6 + k * 6}px;height:${6 + k * 6}px"></i></button>`).join('')}
          <span class="sep"></span><button class="ghost tsm" id="dun">Annuler</button><button class="ghost tsm" id="dcl">Effacer</button></div>
        <div class="row" style="justify-content:center"><span class="timer" id="dtm">${p.sec} s</span><button class="go sm" id="dfin" style="width:auto;margin:0;padding:10px 22px">J'ai fini</button></div>`;
      const cv = $('#cv'); sizeCanvas(cv); paint(cv, strokes, false);
      const ctx = cv.getContext('2d');
      const pos = e => { const r = cv.getBoundingClientRect(); return [Math.round((e.clientX - r.left) / r.width * 1000), Math.round((e.clientY - r.top) / r.height * 1000)].map(v => Math.min(1000, Math.max(0, v))); };
      const seg = (x1, y1, x2, y2) => { const k = cv.width / 1000; ctx.strokeStyle = PALETTE[col]; ctx.lineWidth = SIZES[sz] * k; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x1 * k, y1 * k); ctx.lineTo(x2 * k + (x1 === x2 && y1 === y2 ? 0.1 : 0), y2 * k); ctx.stroke(); };
      cv.onpointerdown = e => {
        if (D.sent || strokes.length >= 400) return;
        e.preventDefault(); cv.setPointerCapture(e.pointerId);
        const [x, y] = pos(e); cur = { c: col, s: sz, p: [x, y] }; strokes.push(cur); count++; seg(x, y, x, y);
      };
      cv.onpointermove = e => {
        if (!cur || count > 13500) return;
        const [x, y] = pos(e), n = cur.p.length, lx = cur.p[n - 2], ly = cur.p[n - 1];
        if (Math.hypot(x - lx, y - ly) < 4) return;
        cur.p.push(x, y); count++; seg(lx, ly, x, y);
      };
      cv.onpointerup = cv.onpointercancel = () => { cur = null; };
      a.querySelectorAll('[data-col]').forEach(b => { b.onclick = () => { col = +b.dataset.col; a.querySelectorAll('[data-col]').forEach(x => x.setAttribute('aria-pressed', x === b)); }; });
      a.querySelectorAll('[data-sz]').forEach(b => { b.onclick = () => { sz = +b.dataset.sz; a.querySelectorAll('[data-sz]').forEach(x => x.setAttribute('aria-pressed', x === b)); }; });
      $('#dun').onclick = () => { strokes.pop(); paint(cv, strokes, false); };
      $('#dcl').onclick = () => { strokes.length = 0; paint(cv, strokes, false); };
      const send = () => {
        if (D.sent) return; cur = null; dsend({ strokes });
        a.querySelectorAll('.tools button, #dfin').forEach(b => { b.disabled = true; });
        cv.onpointerdown = null; $('#dfin').textContent = 'Dessin envoyé';
      };
      $('#dfin').onclick = send;
      countdown('dtm', p.sec, send);
    },
    round(a, info) {
      a.innerHTML = `<p class="hint">Les artistes se révèlent</p>${entriesView(info, true)}`;
      requestAnimationFrame(() => a.querySelectorAll('canvas[data-a]').forEach(cv => { sizeCanvas(cv); paint(cv, (info.entries[+cv.dataset.a] || { strokes: [] }).strokes); }));
      return info.votes.map(v => plural(v, 'vote'));
    },
  },


  aim: {
    prompt(a, p) {
      if (!mine()) { a.innerHTML = '<div class="big">Visée en cours…</div><p class="hint">8 cibles à toucher le plus vite possible</p>'; return; }
      a.innerHTML = '<p class="hint" id="ah">Cible 1 sur 8</p><div class="aimf" id="af"></div>';
      const f = $('#af'); let i = 0, miss = 0;
      const show = () => { f.innerHTML = `<button class="tgtbtn pop" style="left:${p.pts[i][0] * 100}%;top:${p.pts[i][1] * 100}%" aria-label="Cible"></button>`; };
      f.onpointerdown = e => {
        if (D.sent) return;
        if (e.target.closest('.tgtbtn')) {
          e.preventDefault(); beep(500 + i * 60, 0.04); i++;
          if (i === p.pts.length) { const ms = now() - D.t0; dsend({ ms, miss }); f.innerHTML = ''; $('#ah').textContent = `${f2(ms)}${miss ? ` + ${miss} raté${miss > 1 ? 's' : ''}` : ''}`; return; }
          $('#ah').textContent = `Cible ${i + 1} sur 8`; show();
        } else { miss++; beep(150, 0.05, 'sawtooth'); }
      };
      show();
    },
    round(a, info) { return info.tot.map(t => (t == null ? 'pas fini' : `${f2(t)} pénalités comprises`)); },
  },
  mole: {
    prompt(a, p) {
      a.innerHTML = `<p class="hint" id="mh">${mine() ? 'Tape les taupes !' : 'Les taupes sortent…'}</p><div class="grid9">${[...Array(9)].map((_, c) => `<button class="hole" data-c="${c}" aria-label="Trou ${c + 1}"><span class="mole"></span></button>`).join('')}</div><div class="clockd" id="ms">0</div>`;
      const holes = [...a.querySelectorAll('.hole')], up = new Map(), hits = new Set(); let miss = 0;
      p.seq.forEach((m, i) => {
        later(() => { up.set(m.c, i); holes[m.c].classList.add('up'); }, m.t);
        later(() => { if (up.get(m.c) === i) { up.delete(m.c); holes[m.c].classList.remove('up', 'hit'); } }, m.t + p.stay);
      });
      later(() => { if (mine()) { dsend({ hits: [...hits], miss }); $('#mh').textContent = 'Terminé'; } }, 12600);
      if (!mine()) { $('#ms').remove(); return; }
      const sc = () => { $('#ms').textContent = fm(hits.size - miss / 2); };
      holes.forEach(h => { h.onpointerdown = e => {
        e.preventDefault(); if (D.sent) return;
        const c = +h.dataset.c, i = up.get(c);
        if (i != null && !hits.has(i)) { hits.add(i); h.classList.add('hit'); beep(700, 0.05); } else { miss++; beep(140, 0.05, 'sawtooth'); }
        sc();
      }; });
    },
    round(a, info) { return info.val.map(v => (v == null ? 'pas de score' : `${fm(v)} point${Math.abs(v) > 1 ? 's' : ''} sur ${info.n} taupes`)); },
  },
  type: {
    prompt(a, p) { typed(a, `<div class="q">${esc(p.word)}</div>`, 'Tape ce mot'); },
    round(a, info) { return typedLines(info); },
  },
  anagram: {
    prompt(a, p) { typed(a, `<div class="row" style="justify-content:center">${p.letters.split('').map(l => `<span class="q" style="padding:6px 12px;font-size:clamp(22px,6vw,38px)">${esc(l.toUpperCase())}</span>`).join('')}</div>`, 'Retrouve le mot caché'); },
    round(a, info) { a.insertAdjacentHTML('beforeend', `<p class="hint">Le mot était <b class="hot">${esc(info.word)}</b></p>`); return typedLines(info); },
  },
  dice: {
    prompt(a) {
      Object.assign(D, { n: 0, tot: 0, bust: false, stop: false });
      a.innerHTML = `<div id="die">${dieSvg(0)}</div><div class="clockd" id="dt">0</div><p class="hint" id="dh">points en jeu</p>${mine() ? '<button class="bigbtn" id="ds">Je garde</button><p class="hint">ou barre Espace</p>' : ''}`;
      if (!mine()) return;
      const stop = () => { if (D.sent || D.bust) return; D.stop = true; dsend({ n: D.n }); $('#ds').disabled = true; $('#ds').textContent = `Gardé : ${D.tot}`; };
      $('#ds').onclick = stop;
      D.key = e => { if (e.code === 'Space') { stop(); return true; } };
    },
    event(m) {
      if (m.type !== 'roll') return;
      const { v, k } = m.data, die = $('#die');
      if (die) { die.innerHTML = dieSvg(v); die.firstChild.classList.add('pop'); }
      if (v === 1) {
        D.bust = true; beep(90, 0.6, 'sawtooth');
        arena().classList.add('boom-bg'); later(() => arena() && arena().classList.remove('boom-bg'), 800);
        if (!D.stop) { $('#dt').textContent = '0'; $('#dh').textContent = 'Le dé maudit ! Tout est perdu'; const b = $('#ds'); if (b) { b.disabled = true; b.textContent = 'Perdu'; } }
        return;
      }
      beep(300 + v * 60, 0.06);
      if (!D.stop) { D.n = k + 1; D.tot += v; $('#dt').textContent = D.tot; }
    },
    round(a, info) {
      a.innerHTML = `<p class="hint">Les lancers</p><div class="row" style="justify-content:center">${info.rolls.map(v => `<div style="width:44px">${dieSvg(v)}</div>`).join('')}</div>`;
      return [0, 1].map(k => (info.n[k] == null ? 'ne s\'est pas arrêté : 0' : info.tot[k] === 0 && info.n[k] > 0 ? 'trop tard : 0' : `a gardé ${info.tot[k]} points`));
    },
  },
  rps: {
    prompt(a) {
      if (!mine()) { a.innerHTML = '<div class="big">Chi… fou… mi…</div><p class="hint">Les duellistes choisissent en secret</p>'; return; }
      a.innerHTML = `<p class="hint">Fais ton choix</p><div class="rpsrow">${LIB.RPS.map((n, k) => `<button class="rpsbtn" data-k="${k}">${RPS_SVG[k]}<span>${n}</span><span class="kb">${k + 1}</span></button>`).join('')}</div>`;
      const bs = [...a.querySelectorAll('.rpsbtn')];
      const choose = k => { if (D.sent || k < 0 || k > 2) return; dsend({ k }); bs.forEach(b => { b.disabled = true; b.setAttribute('aria-pressed', +b.dataset.k === k); }); };
      bs.forEach(b => { b.onclick = () => choose(+b.dataset.k); });
      D.key = e => { const k = ['Digit1', 'Digit2', 'Digit3'].indexOf(e.code); if (k >= 0) { choose(k); return true; } };
    },
    round(a, info) {
      a.innerHTML = `<div class="hands">${[0, 1].map(k => `<div class="hand pop"><div style="width:90px">${info.k[k] == null ? '<div class="big">?</div>' : RPS_SVG[info.k[k]]}</div><b>${esc(who(k).name)}</b></div>`).join('<div class="big" style="align-self:center">VS</div>')}</div>`;
      return info.k.map(k => (k == null ? 'pas de choix' : LIB.RPS[k]));
    },
  },
  penalty: {
    prompt(a, p) {
      D.sh = p.shooter;
      const role = D.i < 0 ? null : D.i === p.shooter ? 'shoot' : 'keep';
      a.innerHTML = `${goalSvg()}<p class="hint">${role === 'shoot' ? 'Tu tires : choisis ton côté' : role === 'keep' ? 'Tu es dans les buts : choisis où plonger' : `${esc(who(p.shooter).name)} tire, ${esc(who(1 - p.shooter).name)} garde`}</p>
        ${role ? `<div class="row" style="justify-content:center">${ZONES.map((z, k) => `<button class="ghost" data-k="${k}" style="min-width:96px;position:relative">${z}<span class="kb">${k + 1}</span></button>`).join('')}</div>` : ''}`;
      if (!role) return;
      const bs = [...a.querySelectorAll('[data-k]')];
      const choose = k => { if (D.sent || k < 0 || k > 2) return; dsend({ k }); bs.forEach(b => { b.disabled = true; if (+b.dataset.k === k) b.style.borderColor = '#fff'; }); };
      bs.forEach(b => { b.onclick = () => choose(+b.dataset.k); });
      D.key = e => { const k = ['Digit1', 'Digit2', 'Digit3'].indexOf(e.code); if (k >= 0) { choose(k); return true; } };
    },
    round(a, info) {
      a.innerHTML = goalSvg() + `<div class="big pop" style="color:${info.goal ? 'var(--mint)' : 'var(--pink)'}">${info.goal ? 'BUT !' : 'Arrêt !'}</div>`;
      const ball = $('#gball'), kp = $('#gkeep'), X = [93, 200, 307];
      setTimeout(() => {
        if (info.dive != null && kp) kp.style.transform = `translateX(${X[info.dive] - 200}px)`;
        if (info.shot != null && ball) ball.style.transform = `translate(${X[info.shot] - 200}px, -125px)`;
      }, 60);
      return [0, 1].map(k => { const v = k === info.shooter ? info.shot : info.dive; return `${k === info.shooter ? 'tire' : 'plonge'} ${v == null ? ': rien' : ZONES[v].toLowerCase()}`; });
    },
  },
  nummem: {
    prompt(a, p) {
      a.innerHTML = `<p class="hint" id="nh">Mémorise ce nombre de ${p.len} chiffres</p><div class="q" id="nq">…</div><div id="ni"></div>`;
      D.numShow = p.show;
    },
    event(m) {
      if (m.type !== 'num') return;
      $('#nq').textContent = m.data.n.replace(/(\d{3})(?=\d)/g, '$1 ');
      later(() => {
        $('#nq').textContent = '? ? ?';
        if (!mine()) { $('#nh').textContent = 'Les duellistes tapent le nombre'; return; }
        $('#nh').textContent = 'Tape le nombre';
        $('#ni').innerHTML = '<input class="typebox" id="nin" inputmode="numeric" autocomplete="off" aria-label="Nombre"><button class="go sm" id="nok">Valider</button>';
        const i = $('#nin'), send = () => { if (D.sent) return; dsend({ v: i.value }); i.disabled = true; $('#nok').disabled = true; };
        i.focus(); i.addEventListener('keydown', e => { if (e.key === 'Enter') send(); }); $('#nok').onclick = send;
      }, D.numShow);
    },
    round(a, info) {
      a.innerHTML = `<p class="hint">Le nombre</p><div class="q">${esc(info.n)}</div>`;
      return [0, 1].map(k => (info.good[k] ? 'juste' : info.v[k] ? `« ${esc(info.v[k])} » (faux)` : 'pas de réponse'));
    },
  },
  chimp: {
    prompt(a, p) {
      const at = new Map(p.cells.map((c, i) => [c, i + 1]));
      a.innerHTML = `<p class="hint" id="ch">${mine() ? 'Touche les nombres dans l\'ordre' : `${p.cells.length} nombres à retenir`}</p><div class="grid20">${[...Array(20)].map((_, c) => `<button class="cell ${at.has(c) ? 'n' : ''}" data-c="${c}" ${mine() && at.has(c) ? '' : 'disabled'}>${at.get(c) || ''}</button>`).join('')}</div>`;
      if (!mine()) return;
      const seq = [], cells = [...a.querySelectorAll('.cell.n')];
      cells.forEach(b => { b.onclick = () => {
        if (D.sent) return;
        const c = +b.dataset.c; seq.push(c);
        if (seq.length === 1) cells.forEach(x => x.classList.add('mask'));
        if (c !== p.cells[seq.length - 1]) { beep(140, 0.2, 'sawtooth'); dsend({ seq, ms: now() - D.t0 }); $('#ch').textContent = 'Raté !'; cells.forEach(x => { x.disabled = true; }); return; }
        b.classList.add('gone'); beep(400 + seq.length * 40, 0.04);
        if (seq.length === p.cells.length) { const ms = now() - D.t0; dsend({ seq, ms }); $('#ch').textContent = f2(ms); }
      }; });
    },
    round(a, info) { return [0, 1].map(k => (info.ok[k] ? `juste en ${f2(info.ms[k])}` : 'raté')); },
  },
  stack: {
    prompt(a, p) {
      if (!mine()) { a.innerHTML = `${towerSvg([{ x: 0.25, w: 0.5 }], null, 0)}<p class="hint">Les duellistes empilent leurs blocs</p>`; return; }
      const ts = []; let t0 = now(), over = false;
      a.innerHTML = `<div id="tw"></div><div class="row" style="justify-content:center"><span class="hint" id="th">Étage 0</span><button class="ghost" id="tst">J'arrête là</button></div>`;
      const finish = () => { if (D.sent) return; over = true; dsend({ ts }); $('#tst').disabled = true; };
      const drop = () => {
        if (D.sent || over) return;
        ts.push(now() - t0); t0 = now();
        const r = LIB.stackSim(p, ts);
        if (r.fell || r.floors >= 15) { over = true; beep(r.fell ? 140 : 900, 0.3, r.fell ? 'sawtooth' : 'triangle'); $('#tw').innerHTML = towerSvg(r.blocks, r.fell ? { ...r.fell, fall: true } : null, r.blocks.length); finish(); $('#th').textContent = `${r.floors} étages`; return; }
        beep(300 + r.floors * 40, 0.05); $('#th').textContent = `Étage ${r.floors}`;
      };
      loop(() => {
        if (!$('#tw') || over) return false;
        const r = LIB.stackSim(p, ts), k = ts.length, pw = r.w, x = (1 - pw) * LIB.tri((now() - t0) / LIB.stackPeriod(p, k));
        $('#tw').innerHTML = towerSvg(r.blocks, { x, w: pw }, r.blocks.length);
      });
      tapArea(a, drop);
      $('#tst').onclick = e => { e.stopPropagation(); finish(); };
    },
    round(a, info) {
      a.innerHTML = `<div class="hands">${[0, 1].map(k => `<div class="hand" style="width:min(42vw,240px)">${towerSvg(info.blocks[k].length ? info.blocks[k] : [{ x: 0.25, w: 0.5 }], null, 0, who(k).color)}<b>${esc(who(k).name)}</b></div>`).join('')}</div>`;
      return [0, 1].map(k => `${plural(info.floors[k], 'étage')}, largeur ${Math.round(info.w[k] * 100)} %`);
    },
  },
  center: {
    prompt(a, p) {
      a.innerHTML = `<p class="hint">Arrête le curseur sur le trait central</p><div class="gauge" id="gg"><i id="gc" style="--c:${who(Math.max(0, D.i)).color}"></i></div><p class="hint">${mine() ? 'Clic ou Espace' : 'Les duellistes visent le centre'}</p>`;
      let stop = false;
      loop(() => { const c = $('#gc'); if (!c || stop) return false; c.style.left = LIB.tri((now() - D.t0) / p.P + p.off) * 100 + '%'; });
      if (mine()) tapArea(a, () => { if (D.sent) return; stop = true; dsend({ t: now() - D.t0 }); });
    },
    round(a, info) {
      a.innerHTML = `<div class="gauge">${info.pos.map((x, k) => (x == null ? '' : `<i style="left:${x * 100}%;--c:${who(k).color}"></i>`)).join('')}</div>`;
      return info.pos.map(x => (x == null ? 'pas arrêté' : `à ${Math.round(Math.abs(x - 0.5) * 200)} % du centre`));
    },
  },

  memo: {
    prompt(a, p) {
      a.innerHTML = `<p class="hint" id="mh">Regarde bien la série de ${p.seq.length} cartes…</p><div class="pads">${SUITS.map(([s, c], k) => `<button class="pad" data-k="${k}" style="--p:${c}" disabled aria-label="Carte ${k + 1}">${s}<span class="kb">${k + 1}</span></button>`).join('')}</div>`;
      const pads = [...a.querySelectorAll('.pad')];
      const lit = k => { pads[k].classList.add('lit'); setTimeout(() => pads[k].classList.remove('lit'), 280); };
      p.seq.forEach((k, n) => later(() => { lit(k); beep(300 + k * 120, 0.2, 'triangle'); }, 700 + n * 560));
      later(() => {
        $('#mh').textContent = mine() ? 'À toi : reproduis la série' : 'Les duellistes reproduisent la série';
        if (!mine()) return;
        const inp = [], t = now();
        const press = k => {
          if (D.sent || k < 0) return;
          lit(k); beep(300 + k * 120, 0.08, 'triangle'); inp.push(k);
          $('#mh').textContent = `${inp.length} / ${p.seq.length}`;
          if (inp.length === p.seq.length) { dsend({ inp, ms: now() - t }); $('#mh').textContent = 'Série envoyée'; pads.forEach(b => { b.disabled = true; }); }
        };
        pads.forEach(b => { b.disabled = false; b.style.opacity = 0.85; b.onclick = () => press(+b.dataset.k); });
        D.key = e => { const k = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code); if (k >= 0) { press(k); return true; } };
      }, 700 + p.seq.length * 560);
    },
    round(a, info) { return info.good.map(g => (g ? `série de ${info.len} réussie` : 's\'est trompé')); },
  },
  chrono: {
    prompt(a, p) {
      D.T = p.T;
      a.innerHTML = `${dialSvg(p.T, [{ color: '#ffffff' }])}<div class="clockd" id="ck">0,00</div><p class="hint">Arrête-le pile à <b class="hot">${p.T},00 s</b>${mine() ? ' : clic ou Espace' : ''}</p>`;
      let stopped = false;
      loop(() => {
        if (stopped || !$('#ck')) return false;
        const ms = now() - D.t0, hide = ms >= 1500;
        $('#hd0').setAttribute('transform', `rotate(${ms / 10000 * 360})`);
        $('#hd0').setAttribute('opacity', hide ? 0 : 1); $('#qm').setAttribute('opacity', hide ? 1 : 0);
        $('#ck').textContent = hide ? '? ? ?' : f2(ms).replace(' s', '');
      });
      if (mine()) tapArea(a, () => { if (D.sent) return; stopped = true; dsend({ ms: now() - D.t0 }); $('#ck').textContent = 'Arrêté'; });
    },
    round(a, info) {
      a.innerHTML = `${dialSvg(D.T, [0, 1].filter(k => info.ms[k] != null).map(k => ({ color: who(k).color, deg: info.ms[k] / 10000 * 360 })))}<p class="hint">Cible : ${D.T},00 s</p>`;
      return [0, 1].map(k => (info.ms[k] == null ? 'pas arrêté' : `${f2(info.ms[k])} (écart ${f2(info.d[k])})`));
    },
  },
  plane: {
    prompt(a, p) {
      a.innerHTML = `${planeSvg()}<div class="meter" aria-label="Puissance"><i id="pw"></i></div>${mine() ? '<button class="bigbtn" id="pb">Fixer la puissance</button><p class="hint">ou barre Espace</p>' : '<p class="hint">Les duellistes règlent leur lancer</p>'}`;
      let st = 0, t1 = 0, s2 = 0, pwv = 0;
      loop(() => {
        const pw = $('#pw'), arw = $('#arw'); if (!pw) return false;
        const t = now();
        if (st === 0) { pwv = LIB.tri((t - D.t0) / p.pp); pw.style.width = pwv * 100 + '%'; }
        if (st === 1) arw.setAttribute('transform', `translate(${PX0} ${PG}) rotate(${-90 * LIB.tri((t - s2) / p.ap)})`);
        if (st === 2) return false;
      });
      if (!mine()) return;
      const click = () => {
        if (D.sent || st === 2) return;
        const t = now();
        if (st === 0) { t1 = t - D.t0; st = 1; s2 = t; $('#pb').textContent = 'Lancer !'; beep(500, 0.05); return; }
        const t2 = t - s2; st = 2;
        dsend({ t1, t2 });
        const pw = LIB.tri(t1 / p.pp), ang = 90 * LIB.tri(t2 / p.ap);
        $('#pb').disabled = true; $('#pb').textContent = 'En vol…';
        flyPlane(pw, ang, who(D.i).color, d => { const b = $('#pb'); if (b) b.textContent = `${fm(d)} m`; });
      };
      $('#pb').onclick = click;
      D.key = e => { if (e.code === 'Space') { click(); return true; } };
    },
    round(a, info) {
      a.innerHTML = planeSvg();
      $('#pl').remove();
      const tr = $('#trails');
      info.shot.forEach((s, k) => {
        if (!s) return;
        const pts = trajPoints(s.pw, s.ang, s.dist), [x] = pts[40], c = who(k).color;
        tr.insertAdjacentHTML('beforeend', `<polyline fill="none" stroke="${c}" stroke-width="3" stroke-dasharray="7 6" points="${pts.map(q => q.join(',')).join(' ')}"/>
          <line x1="${x}" y1="${PG}" x2="${x}" y2="${PG - 34 - k * 22}" stroke="${c}" stroke-width="3"/><rect x="${x}" y="${PG - 34 - k * 22}" width="70" height="18" rx="3" fill="${c}"/>
          <text x="${x + 6}" y="${PG - 21 - k * 22}" font-size="12" font-weight="700" fill="#fff">${fm(s.dist)} m</text>`);
      });
      return info.dist.map((d, k) => (info.shot[k] ? `${fm(d)} m (${Math.round(info.shot[k].ang)}°, puissance ${Math.round(info.shot[k].pw * 100)} %)` : 'pas de lancer'));
    },
  },
  target: {
    prompt(a, p) {
      a.innerHTML = `${targetSvg}<p class="hint">${mine() ? 'Clique ou appuie sur Espace pour tirer' : 'Chacun a son propre viseur'}</p>`;
      let shot = false;
      loop(() => {
        const x = $('#xh'); if (!x) return false;
        const [px, py] = LIB.aim(p, now() - D.t0);
        x.setAttribute('transform', `translate(${px * 100} ${py * 100})`);
        if (shot) return false;
      });
      if (mine()) tapArea(a, () => {
        if (D.sent) return;
        const t = now() - D.t0, q = LIB.aim(p, t);
        shot = true; dsend({ t }); beep(200, 0.08, 'sawtooth');
        $('#shots').insertAdjacentHTML('beforeend', shotMark(q, who(D.i).color));
      });
    },
    round(a, info) {
      a.innerHTML = targetSvg;
      $('#xh').remove();
      $('#shots').innerHTML = info.pos.map((q, k) => (q ? shotMark(q, who(k).color) : '')).join('');
      return info.pos.map(q => (q ? `à ${Math.round(Math.hypot(q[0], q[1]) * 100)} % du centre` : 'pas de tir'));
    },
  },
};

// ---------- résultats ----------
function renderResult() {
  const c = S.cur, W = P(c.w ? c.b : c.a), g = game(c.gameId), host = S.hostId === ME.id, last = S.round >= S.total;
  const eff = c.effects || [];
  const body = S.settings.mode === 'bet'
    ? `<ul class="fx">${eff.map(o => { const p = P(o.p); return `<li>${tag(p)}<span>${esc(o.why)}${o.d === 0 ? ' (déjà au minimum)' : ''}</span><b class="${o.d > 0 ? 'up' : o.d < 0 ? 'dn' : ''}">${o.d > 0 ? '+' + o.d : minus(o.d)}</b></li>`; }).join('')}</ul>`
    : `<h3>Point pour l'équipe ${'AB'[c.w]}</h3>`;
  app.innerHTML = bar() + `<section class="poster"><p class="kick">Duel ${S.round} : ${esc(g.name)}</p>
    <p class="win pop" style="--c:${W.color}">${esc(W.name)} gagne !</p>${c.coin ? '<p class="note">Départagé à pile ou face après une égalité.</p>' : ''}${body}
    ${host ? `<button class="go" data-act="next">${last ? 'Voir le classement final' : 'Duel suivant'}</button>` : ''}
    <p class="note">${last ? 'Classement final' : 'Duel suivant'} dans ${timer()}</p></section>`;
  acts.next = () => socket.emit('next');
}
function renderFinal() {
  const host = S.hostId === ME.id, ps = S.players;
  let body;
  if (S.settings.mode === 'bet') {
    const r = ps.slice().sort((x, y) => y.coins - x.coins || y.wins - x.wins);
    body = `<p class="win" style="--c:${r[0].color}">${esc(r[0].name)} rafle la mise</p><ol class="rank">${r.map(p => `<li>${tag(p)}<b>${plural(p.coins, 'jeton')}</b></li>`).join('')}</ol>`;
  } else {
    const [a, b] = S.teamScore, best = ps.slice().sort((x, y) => y.wins - x.wins)[0];
    body = `<p class="win">${a === b ? 'Égalité parfaite' : `L'équipe ${a > b ? 'A' : 'B'} gagne`}</p>
      <div class="vs"><div class="fighter" style="--c:var(--pink)"><b>Équipe A</b><span>${a}</span></div><div class="vsx">VS</div><div class="fighter" style="--c:#14a3b8"><b>Équipe B</b><span>${b}</span></div></div>
      ${best ? `<p>Meilleur duelliste : <b>${esc(best.name)}</b>, ${plural(best.wins, 'victoire')}.</p>` : ''}`;
  }
  app.innerHTML = `<section class="poster"><p class="kick">Fin de la partie</p>${body}
    ${host ? '<button class="go" data-act="again">Rejouer avec les mêmes joueurs</button><button class="ghost wide" data-act="lobby">Retour au salon</button>' : '<p class="done">En attente de l\'hôte pour la suite…</p>'}
    <button class="link wide" data-act="leave">Quitter</button></section>`;
  acts.again = () => socket.emit('again');
  acts.lobby = () => socket.emit('lobby');
}

// ---------- atelier ----------
const NOTES = 'gambleparty-avis';
const NEW = ['geo', 'zoom', 'blur', 'pixel', 'draw', 'emoji', 'quickdraw', 'arrows', 'spot', 'blotto', 'sequence', 'flags', 'estimate', 'cascade', 'circle', 'wire', 'rhythm'];
const VERDICTS = [['keep', 'À garder'], ['fix', 'À améliorer'], ['drop', 'À enlever']];
function openAtelier() { if (!ATELIER) return; stopDuel(); ui.view = 'atelier'; renderAtelier(); window.scrollTo(0, 0); }
function closeAtelier() { stopDuel(); ui.view = null; if (S && ME) { lastKey = ''; render(); } else renderHome(); }
function recapText() {
  const n = store.get(NOTES) || {};
  const lines = CAT.games.map(g => { const v = n[g.id] || {}; const lab = (VERDICTS.find(x => x[0] === v.v) || [0, 'pas encore noté'])[1].toLowerCase(); return `- ${g.name} : ${lab}${v.n ? `. ${v.n.trim()}` : ''}`; });
  return `Gamble Party : mon avis sur les mini-jeux\n${lines.join('\n')}`;
}
function renderAtelier() {
  const n = store.get(NOTES) || {};
  app.innerHTML = `<section class="poster"><p class="kick">Atelier</p><h2>Tous les mini-jeux</h2>
    <p>Lance chaque jeu contre un bot, puis note ce que tu veux garder, améliorer ou enlever. Tes avis restent sur cet appareil ; « Copier mon récap » les copie pour que tu puisses les envoyer.</p>
    <div class="row"><button class="ghost" data-act="close">${S && ME ? 'Retour au salon' : 'Retour à l\'accueil'}</button><button class="go gold sm" style="width:auto;margin:0" data-act="recap">Copier mon récap</button></div><div id="recap"></div></section>
    ${Object.entries(CAT.cats).map(([k, name]) => `<section class="poster"><h2>${esc(name)}</h2><div class="games">${CAT.games.filter(g => g.cat === k).map(g => {
      const v = n[g.id] || {};
      return `<article class="gcard"><div class="gtop"><h3>${esc(g.name)}${NEW.includes(g.id) ? '<span class="newtag">Nouveau</span>' : ''}</h3>${g.target ? `<span class="badge">premier à ${g.target}</span>` : ''}</div>
        <ol class="rules">${g.rules.map(r => `<li>${esc(r)}</li>`).join('')}</ol>
        <button class="go sm" data-act="play" data-v="${g.id}">Jouer contre le bot</button>
        <div class="verdict" data-g="${g.id}">${VERDICTS.map(([id, lab]) => `<button class="tg ${id}" data-act="vd" data-v="${g.id}:${id}" aria-pressed="${v.v === id}">${lab}</button>`).join('')}</div>
        <textarea data-note="${g.id}" placeholder="Ce que tu en penses, ce qu'il faudrait changer…" aria-label="Note sur ${esc(g.name)}">${esc(v.n || '')}</textarea></article>`;
    }).join('')}</div></section>`).join('')}`;
  acts = {
    close: closeAtelier,
    play: v => renderPractice(v),
    vd: v => {
      const [id, val] = v.split(':'), all = store.get(NOTES) || {};
      all[id] = { ...(all[id] || {}), v: all[id] && all[id].v === val ? null : val };
      store.set(NOTES, all);
      app.querySelectorAll(`.verdict[data-g="${id}"] .tg`).forEach(b => b.setAttribute('aria-pressed', b.dataset.v === `${id}:${all[id].v}`));
    },
    recap: (v, b) => {
      const txt = recapText();
      $('#recap').innerHTML = `<div class="recap">${esc(txt)}</div>`;
      if (navigator.clipboard) navigator.clipboard.writeText(txt).then(() => { b.textContent = 'Récap copié'; }, () => {});
    },
  };
  app.querySelectorAll('textarea[data-note]').forEach(t => t.addEventListener('input', () => {
    const all = store.get(NOTES) || {};
    all[t.dataset.note] = { ...(all[t.dataset.note] || {}), n: t.value };
    store.set(NOTES, all);
  }));
}
function renderPractice(gid) {
  ui.view = 'practice';
  const g = game(gid), name = store.get(KEY + '-name') || 'Toi';
  app.innerHTML = `<section class="poster"><div class="row" style="justify-content:space-between"><button class="ghost" data-act="back">Retour à l'atelier</button><span class="badge">${esc(CAT.cats[g.cat])}</span></div>
    <ol class="rules">${g.rules.map(r => `<li>${esc(r)}</li>`).join('')}</ol><div id="duelbox"></div></section>`;
  acts = { back: () => { stopDuel(); ui.view = 'atelier'; renderAtelier(); } };
  window.scrollTo(0, 0);
  mountDuel($('#duelbox'), {
    gid, i: 0, local: true, A: { name, color: '#ff4fa3' }, B: { name: 'Bot', color: '#5b8cff' }, note: 'Entraînement contre le bot',
    onEnd: w => endOverlay(w === 0 ? 'Victoire !' : 'Le bot gagne', 'Rejouer', () => renderPractice(gid)),
  });
}
})();
