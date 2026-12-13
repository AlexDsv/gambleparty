// Gamble Party : serveur de salons (Express + Socket.io).
// Le serveur est l'arbitre : il tire les duels, les mini-jeux, gère les paris
// et attribue les points. Les navigateurs ne font qu'afficher et envoyer des actions.

const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');
const { GAMES, CATS, catalog, decide, tally, rnd, pick, shuffle } = require('./shared/games');
const images = require('./images');

const compression = require('compression');
const app = express();
app.use(compression());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/shared', express.static(path.join(__dirname, 'shared')));
app.use('/vendor/leaflet', express.static(path.join(__dirname, 'node_modules', 'leaflet', 'dist'), { maxAge: '7d' }));
app.use('/vendor/topojson', express.static(path.join(__dirname, 'node_modules', 'topojson-client', 'dist'), { maxAge: '7d' }));
app.use('/vendor/world', express.static(path.join(__dirname, 'node_modules', 'world-atlas'), { maxAge: '7d' }));
// Images pour l'atelier et l'essai des règles (entraînement contre le bot)
app.get('/api/prep/:id', async (req, res) => {
  const g = GAMES[req.params.id];
  if (!g || g.kind !== 'image') return res.status(404).json({ err: 'Jeu inconnu' });
  try { res.json({ rounds: await images.prepare(req.params.id, Math.min(12, +req.query.n || 8)) }); }
  catch (e) { res.status(503).json({ err: 'Images indisponibles pour le moment' }); }
});
app.get('/health', (req, res) => res.send('ok'));
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;

const COLORS = ['#e5493a', '#4a7cf0', '#2fb36b', '#9b5cf6', '#f08a24', '#14a3b8', '#e2468f', '#c9a227', '#7f9a4b', '#d9643a'];
// Durées des phases, en millisecondes
// La phase « règles » attend que tout le monde soit prêt ; ready n'est qu'une sécurité.
const T = { nextRound: 6000, bets: 25000, ready: 120000, teampick: 20000, result: 11000, countdown: 3500, between: 3200 };
const MAX_PLAYERS = 10;

const rooms = new Map();
const byId = (room, id) => room.players.find(p => p.id === id);
const active = room => room.players.filter(p => p.connected);
const cleanName = n => String(n || '').replace(/\s+/g, ' ').trim().slice(0, 14);
const fmtO = o => o.toFixed(1).replace('.', ',');

function newCode() {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let c;
  do { c = ''; for (let i = 0; i < 4; i++) c += A[rnd(A.length)]; } while (rooms.has(c));
  return c;
}

function makeRoom() {
  const room = {
    code: newCode(), hostId: null, players: [], nextId: 1,
    phase: 'lobby', deadline: null, timer: null, timers: [], tugInt: null,
    round: 0, deck: [], lastPair: '', cur: null, teamScore: [0, 0], final: null, emptySince: null,
    settings: { mode: 'bet', rounds: 8, cats: Object.keys(CATS) },
  };
  rooms.set(room.code, room);
  return room;
}

function uniqueName(room, name) {
  let n = name, k = 2;
  while (room.players.some(p => p.name.toLowerCase() === n.toLowerCase())) n = `${name.slice(0, 12)} ${k++}`;
  return n;
}

function addPlayer(room, name) {
  const used = room.players.map(p => p.color);
  const t0 = room.players.filter(q => q.team === 0).length, t1 = room.players.length - t0;
  const p = {
    id: room.nextId++, token: crypto.randomBytes(12).toString('hex'), name: uniqueName(room, name),
    color: COLORS.find(c => !used.includes(c)) || pick(COLORS), team: t0 <= t1 ? 0 : 1,
    coins: 12, wins: 0, played: room.players.length ? Math.min(...room.players.map(q => q.played)) : 0,
    connected: false, socketId: null,
  };
  room.players.push(p);
  return p;
}

// ---------- état envoyé aux navigateurs ----------
function pools(c) { const p = [0, 0]; c.bets.forEach(b => { if (b.side >= 0) p[b.side] += b.stake; }); return p; }
function odds(c, x) { const p = pools(c); return Math.min(5, Math.max(1.2, Math.round((p[0] + p[1] + 4) / (p[x] + 2) * 10) / 10)); }

function pub(room) {
  const c = room.cur;
  return {
    code: room.code, phase: room.phase, hostId: room.hostId, deadline: room.deadline, now: Date.now(),
    round: room.round, total: room.settings.rounds, settings: room.settings, teamScore: room.teamScore,
    players: room.players.map(({ token, socketId, ...p }) => p),
    cur: c && {
      a: c.a, b: c.b,
      gameId: c.gameId, // affiché dès les paris : on mise en connaissant l'épreuve
      bets: c.bets, pools: pools(c), odds: [odds(c, 0), odds(c, 1)], ready: c.ready || [],
      pick: room.phase === 'teampick' ? c.pick.map(x => x != null) : c.pick, // choix des équipes cachés
      preload: c.prepData && ['bets', 'reveal', 'teampick'].includes(room.phase) ? c.prepData.slice(0, 3).map(x => x.pub.img) : null,
      w: c.w ?? null, effects: c.effects || null, score: c.duel ? c.duel.score : null, coin: !!c.coin,
    },
    final: room.final,
  };
}
const send = room => io.to(room.code).emit('state', pub(room));

function clearTimers(room) {
  clearTimeout(room.timer); room.timer = null;
  room.timers.forEach(clearTimeout); room.timers = [];
  if (room.tugInt) { clearInterval(room.tugInt); room.tugInt = null; }
}
function phase(room, ph, ms, next) {
  clearTimers(room);
  room.phase = ph;
  room.deadline = ms ? Date.now() + ms : null;
  if (ms && next) room.timer = setTimeout(() => next(room), ms);
  send(room);
}

// ---------- déroulé d'une partie ----------
function startGame(room) {
  room.players.forEach(p => { p.coins = 12; p.wins = 0; p.played = 0; });
  Object.assign(room, { round: 0, deck: [], lastPair: '', teamScore: [0, 0], final: null, cur: null });
  nextRound(room);
}
// Les jeux « vote » (créatifs) ont besoin d'au moins un spectateur pour voter
function drawGame(room, needVoters, noImage) {
  const okId = id => (!needVoters || GAMES[id].kind !== 'vote') && (!noImage || GAMES[id].kind !== 'image');
  const pool = () => shuffle(Object.keys(GAMES).filter(id => room.settings.cats.includes(GAMES[id].cat) && okId(id)));
  if (!room.deck.length) room.deck = pool();
  let k = room.deck.length - 1;
  while (k >= 0 && !okId(room.deck[k])) k--;
  if (k < 0) { room.deck = pool(); k = room.deck.length - 1; }
  if (k < 0) return pick(Object.keys(GAMES).filter(id => !GAMES[id].kind));
  return room.deck.splice(k, 1)[0];
}
// Jeux d'images : on lance le téléchargement dès le tirage du jeu
function prepImages(room) {
  const c = room.cur, g = GAMES[c.gameId];
  if (g.kind !== 'image') return;
  c.prep = images.prepare(c.gameId, g.maxRounds + 4).then(d => { c.prepData = d; return d; }).catch(e => { console.log('Images indisponibles :', e.message); return null; });
}
function pickPair(room) {
  const ps = shuffle(active(room)).sort((x, y) => x.played - y.played);
  const key = (x, y) => [x.id, y.id].sort().join('-');
  const a = ps[0], b = ps.slice(1).find(p => key(a, p) !== room.lastPair) || ps[1];
  room.lastPair = key(a, b);
  return [a, b];
}
const spectators = room => active(room).filter(p => p.id !== room.cur.a && p.id !== room.cur.b);

async function nextRound(room) {
  if (room.loading) return; // déjà en train de préparer le duel suivant
  const m = room.settings.mode;
  if (room.round >= room.settings.rounds) return finish(room);
  if (m === 'team' ? [0, 1].some(k => !active(room).some(p => p.team === k)) : active(room).length < 2) return finish(room);
  room.round++;
  if (m === 'team') {
    const gameId = drawGame(room, active(room).length < 3);
    room.cur = { gameId, a: null, b: null, pick: [null, null], bets: [], ready: [] };
    prepImages(room);
    return showRules(room);
  }
  const [a, b] = pickPair(room);
  const gameId = drawGame(room, active(room).length < 3);
  room.cur = { gameId, a: a.id, b: b.id, bets: [], pick: [null, null], ready: [] };
  prepImages(room);
  if (!spectators(room).length) return showRules(room);
  // L'épreuve est affichée pendant les paris : pour un jeu d'images, on vérifie d'abord que les images sont prêtes
  // (sinon on change de jeu maintenant, pas après que les spectateurs ont misé)
  room.loading = true;
  try { if (!(await ensureImages(room))) return; } finally { room.loading = false; }
  phase(room, 'bets', T.bets, showRules);
}

// Règles du mini-jeu : on attend que chaque joueur connecté clique « Prêt »
// (ou que l'hôte force le départ). Pendant ce temps, chacun peut s'entraîner.
// Jeux d'images : attend les images (9 s au plus). Introuvables : on remplace par un autre jeu plutôt que de bloquer la partie.
// Renvoie false si la partie a changé entre-temps.
async function ensureImages(room) {
  const c = room.cur;
  if (c.prep && !c.prepData) {
    clearTimers(room);
    await Promise.race([c.prep, new Promise(r => setTimeout(r, 9000))]);
    if (room.cur !== c) return false;
    if (!c.prepData) { c.gameId = drawGame(room, active(room).length < 3, true); c.prep = null; }
  }
  return true;
}
async function showRules(room) {
  if (!(await ensureImages(room))) return;
  phase(room, 'reveal', T.ready, afterRules);
}
function afterRules(room) {
  if (room.phase !== 'reveal') return;
  if (room.settings.mode === 'team') phase(room, 'teampick', T.teampick, endTeamPick);
  else startDuel(room);
}
function checkReady(room) {
  if (room.phase === 'reveal' && active(room).every(p => room.cur.ready.includes(p.id))) afterRules(room);
}

function endTeamPick(room) {
  const c = room.cur;
  [0, 1].forEach(k => {
    if (c.pick[k] == null || !byId(room, c.pick[k])?.connected) {
      const ms = active(room).filter(p => p.team === k).sort((x, y) => x.played - y.played);
      c.pick[k] = ms[0] ? ms[0].id : null;
    }
  });
  if (c.pick[0] == null || c.pick[1] == null) return finish(room);
  c.a = c.pick[0]; c.b = c.pick[1];
  startDuel(room);
}

// ---------- moteur de duel ----------
function startDuel(room) {
  const c = room.cur, g = GAMES[c.gameId];
  c.duel = { score: [0, 0], r: 0, subs: [null, null], state: 'countdown' };
  phase(room, 'duel');
  room.timer = setTimeout(() => (g.kind === 'tug' ? startTug(room) : nextDuelRound(room)), T.countdown);
}
function nextDuelRound(room) {
  const c = room.cur, d = c.duel, g = GAMES[c.gameId];
  d.r++; d.subs = [null, null];
  const { pub: p, priv } = g.prompt(d.r, c.prepData);
  Object.assign(d, { prompt: p, priv, state: 'round' });
  io.to(room.code).emit('duel:prompt', { r: d.r, prompt: p, score: d.score });
  // Information secrète : chaque duelliste ne reçoit que la sienne (carte, titre à mimer…)
  if (g.secret) g.secret(p, priv).forEach((data, i) => { const pl = byId(room, i ? c.b : c.a); if (pl && pl.socketId) io.to(pl.socketId).emit('duel:secret', { r: d.r, data }); });
  if (g.events) g.events(p, priv).forEach(ev => room.timers.push(setTimeout(() => io.to(room.code).emit('duel:event', { type: ev.type, r: d.r, data: ev.data }), ev.at)));
  room.timer = setTimeout(() => endDuelRound(room), g.timeout(p, priv));
}
function endDuelRound(room) {
  const c = room.cur, d = c && c.duel;
  if (!d || d.state !== 'round' || room.phase !== 'duel') return;
  const g = GAMES[c.gameId];
  clearTimers(room);
  d.state = 'between';
  if (g.kind === 'vote') return startVote(room);
  const res = g.score(d.prompt, d.priv, d.subs);
  d.score[0] += res.pts[0]; d.score[1] += res.pts[1];
  const { w, coin } = decide(g, d.score, d.r);
  if (coin) c.coin = true;
  // Entre deux manches, on laisse le temps de voir le résultat puis un décompte « Manche suivante »
  io.to(room.code).emit('duel:round', { r: d.r, pts: res.pts, info: res.info, score: d.score, w, coin: !!c.coin, next: w === null ? T.nextRound : 0 });
  room.timer = setTimeout(() => (w === null ? nextDuelRound(room) : endDuel(room, w)), w === null ? T.nextRound : T.between);
}
// Vote du public : les deux créations sont montrées anonymement, dans un ordre au hasard
function startVote(room) {
  const c = room.cur, d = c.duel, g = GAMES[c.gameId];
  d.entries = d.subs.map(x => (x ? g.clean(x) : null));
  d.order = shuffle([0, 1]);
  d.voters = spectators(room).map(p => p.id);
  d.ballots = {};
  d.state = 'voting';
  const shown = d.order.map(i => (g.voteEntry ? g.voteEntry(d.entries[i], d.priv, i) : d.entries[i]));
  io.to(room.code).emit('duel:vote', { r: d.r, entries: shown, voters: d.voters, sec: g.voteSec, mode: g.voteMode || 'pick' });
  if (!d.voters.length) return endVote(room);
  room.timer = setTimeout(() => endVote(room), g.voteSec * 1000 + 1500);
}
function endVote(room) {
  const c = room.cur, d = c.duel;
  if (!d || d.state !== 'voting') return;
  clearTimers(room);
  d.state = 'between';
  const g = GAMES[c.gameId];
  const { votes, w, coin } = (g.tallyVotes || tally)(d.order, d.entries, Object.values(d.ballots), d.priv);
  if (coin) c.coin = true;
  d.score = [w === 0 ? 1 : 0, w === 1 ? 1 : 0];
  const info = { entries: d.entries, votes, order: d.order, ...(g.voteInfo ? g.voteInfo(d.priv) : {}) };
  io.to(room.code).emit('duel:round', { r: d.r, pts: d.score, info, score: d.score, w, coin });
  room.timer = setTimeout(() => endDuel(room, w), T.between + 3000);
}

function startTug(room) {
  const c = room.cur, d = c.duel, g = GAMES[c.gameId];
  Object.assign(d, { state: 'tug', rope: 0, last: [0, 0], r: 1 });
  io.to(room.code).emit('duel:prompt', { r: 1, prompt: { N: g.N, limit: g.limit }, score: d.score });
  let sent = 0;
  room.tugInt = setInterval(() => { if (d.rope !== sent) { sent = d.rope; io.to(room.code).emit('duel:tug', { rope: d.rope }); } }, 80);
  room.timer = setTimeout(() => endTug(room, d.rope === 0 ? rnd(2) : d.rope < 0 ? 0 : 1, d.rope === 0), g.limit);
}
function endTug(room, w, coin) {
  const c = room.cur, d = c.duel;
  if (d.state !== 'tug') return;
  clearTimers(room);
  d.state = 'between';
  if (coin) c.coin = true;
  d.score = [w === 0 ? 1 : 0, w === 1 ? 1 : 0];
  io.to(room.code).emit('duel:tug', { rope: d.rope });
  io.to(room.code).emit('duel:round', { r: 1, pts: d.score, info: { rope: d.rope }, score: d.score, w, coin: !!coin });
  room.timer = setTimeout(() => endDuel(room, w), T.between);
}

function endDuel(room, w) {
  const c = room.cur, s = room.settings, eff = [];
  const A = byId(room, c.a), B = byId(room, c.b), W = w ? B : A, L = w ? A : B;
  c.w = w; A.played++; B.played++; W.wins++;
  const coins = (p, d, why) => { const nv = Math.max(1, p.coins + d); eff.push({ p: p.id, d: nv - p.coins, why }); p.coins = nv; };
  if (s.mode === 'bet') {
    coins(W, 3, 'victoire du duel');
    coins(L, -1, 'défaite du duel');
    // Cote finale (à la fermeture des paris) : la même pour tous ceux qui ont misé sur le même joueur
    const fin = [odds(c, 0), odds(c, 1)];
    c.bets.filter(b => b.side >= 0).forEach(b => {
      const p = byId(room, b.p);
      if (!p) return;
      if (b.side === w) coins(p, Math.max(1, Math.round(b.stake * (fin[w] - 1))), `pari gagné : ${b.stake} misée${b.stake > 1 ? 's' : ''} à ×${fmtO(fin[w])}`);
      else coins(p, -b.stake, `pari perdu sur ${L.name}`);
    });
  } else room.teamScore[w]++;
  c.effects = eff;
  phase(room, 'result', T.result, nextRound);
}

function finish(room) {
  room.final = {};
  phase(room, 'final');
}

function backToLobby(room) {
  room.players = room.players.filter(p => p.connected);
  room.players.forEach(p => { p.coins = 12; p.wins = 0; p.played = 0; });
  Object.assign(room, { cur: null, final: null, round: 0, teamScore: [0, 0] });
  phase(room, 'lobby');
}

// ---------- connexions ----------
io.on('connection', socket => {
  socket.emit('catalog', { games: catalog, cats: CATS });
  let room = null, me = null;
  const ok = (ack, v) => typeof ack === 'function' && ack(v);

  function bind(r, p) {
    room = r; me = p;
    p.connected = true; p.socketId = socket.id;
    r.emptySince = null;
    if (!byId(r, r.hostId)?.connected) r.hostId = p.id;
    socket.join(r.code);
  }
  const isHost = () => room && me && room.hostId === me.id;

  socket.on('create', (data, ack) => {
    if (room) return ok(ack, { err: 'Tu es déjà dans un salon.' });
    const name = cleanName(data && data.name);
    if (!name) return ok(ack, { err: 'Choisis un pseudo.' });
    const r = makeRoom(), p = addPlayer(r, name);
    r.hostId = p.id; bind(r, p);
    ok(ack, { code: r.code, id: p.id, token: p.token });
    send(r);
  });

  socket.on('join', (data, ack) => {
    if (room) return ok(ack, { err: 'Tu es déjà dans un salon.' });
    const r = rooms.get(String((data && data.code) || '').toUpperCase().trim());
    const name = cleanName(data && data.name);
    if (!r) return ok(ack, { err: 'Aucun salon avec ce code.' });
    if (!name) return ok(ack, { err: 'Choisis un pseudo.' });
    if (r.players.length >= MAX_PLAYERS) return ok(ack, { err: 'Ce salon est complet (10 joueurs).' });
    const p = addPlayer(r, name);
    bind(r, p);
    ok(ack, { code: r.code, id: p.id, token: p.token });
    send(r);
  });

  socket.on('rejoin', (data, ack) => {
    const r = rooms.get(String((data && data.code) || ''));
    const p = r && r.players.find(q => q.token === (data && data.token));
    if (!p) return ok(ack, { err: 'Salon introuvable' });
    bind(r, p);
    ok(ack, { code: r.code, id: p.id, token: p.token });
    send(r);
  });

  socket.on('leave', () => {
    if (!room) return;
    const r = room;
    if (r.phase === 'lobby') r.players = r.players.filter(p => p !== me);
    else me.connected = false;
    socket.leave(r.code);
    if (r.hostId === me.id) r.hostId = active(r)[0]?.id ?? null;
    room = null; me = null;
    send(r);
  });

  socket.on('me', data => {
    if (!room || room.phase !== 'lobby' || !data) return;
    const target = data.pid && isHost() ? byId(room, data.pid) : me;
    if (!target) return;
    if (data.color) {
      const used = room.players.filter(p => p !== target).map(p => p.color);
      let k = COLORS.indexOf(target.color);
      for (let n = 0; n < COLORS.length; n++) { k = (k + 1) % COLORS.length; if (!used.includes(COLORS[k])) break; }
      target.color = COLORS[k];
    }
    if (data.team === 0 || data.team === 1) target.team = data.team;
    send(room);
  });

  socket.on('settings', patch => {
    if (!isHost() || room.phase !== 'lobby' || !patch) return;
    const s = room.settings;
    if (['bet', 'team'].includes(patch.mode)) s.mode = patch.mode;
    if ([5, 8, 10, 15, 20].includes(patch.rounds)) s.rounds = patch.rounds;
    if (typeof patch.cat === 'string' && CATS[patch.cat]) {
      const next = s.cats.includes(patch.cat) ? s.cats.filter(c => c !== patch.cat) : [...s.cats, patch.cat];
      if (next.length) s.cats = next;
    }
    send(room);
  });

  socket.on('start', (_, ack) => {
    if (!isHost() || room.phase !== 'lobby') return;
    const s = room.settings, ps = active(room);
    if (s.mode === 'team') {
      if ([0, 1].some(k => ps.filter(p => p.team === k).length < 2)) return ok(ack, { err: 'Il faut au moins 2 joueurs connectés dans chaque équipe.' });
    } else if (ps.length < 2) return ok(ack, { err: 'Il faut au moins 2 joueurs connectés (3 ou plus pour les paris).' });
    room.players = room.players.filter(p => p.connected);
    ok(ack, { ok: true });
    startGame(room);
  });

  socket.on('bet', data => {
    if (!room || room.phase !== 'bets' || !data) return;
    const c = room.cur;
    if (me.id === c.a || me.id === c.b || c.bets.some(b => b.p === me.id)) return;
    if (data.pass) c.bets.push({ p: me.id, side: -1, stake: 0 });
    else {
      const side = data.side === 1 ? 1 : data.side === 0 ? 0 : null;
      const stake = Number.isInteger(data.stake) ? data.stake : 0;
      if (side === null || stake < 1 || stake > Math.min(3, me.coins)) return;
      c.bets.push({ p: me.id, side, stake });
    }
    if (spectators(room).every(p => c.bets.some(b => b.p === p.id))) return showRules(room);
    send(room);
  });

  socket.on('ready', () => {
    if (!room || room.phase !== 'reveal') return;
    if (!room.cur.ready.includes(me.id)) room.cur.ready.push(me.id);
    send(room);
    checkReady(room);
  });

  socket.on('force', () => { if (isHost() && room.phase === 'reveal') afterRules(room); });

  socket.on('teampick', data => {
    if (!room || room.phase !== 'teampick' || !data) return;
    const t = byId(room, data.pid);
    if (!t || !t.connected || t.team !== me.team) return;
    room.cur.pick[me.team] = t.id;
    // le choix n'est montré qu'à l'équipe qui l'a fait
    room.players.filter(p => p.team === me.team && p.socketId).forEach(p => io.to(p.socketId).emit('teampick', { pid: t.id, round: room.round }));
    if (room.cur.pick[0] != null && room.cur.pick[1] != null) return endTeamPick(room);
    send(room);
  });

  socket.on('duel:sub', data => {
    if (!room || room.phase !== 'duel') return;
    const c = room.cur, d = c.duel;
    if (!d || d.state !== 'round') return;
    const i = [c.a, c.b].indexOf(me.id);
    if (i < 0 || d.subs[i]) return;
    d.subs[i] = data && typeof data === 'object' ? data : {};
    if (GAMES[c.gameId].kind === 'vote') d.subs[i] = GAMES[c.gameId].clean(d.subs[i]);
    io.to(room.code).emit('duel:subbed', { i, r: d.r });
    const other = byId(room, i ? c.a : c.b);
    if ((d.subs[0] && d.subs[1]) || !other.connected) { const r = room; setTimeout(() => endDuelRound(r), 250); }
  });

  socket.on('duel:ballot', data => {
    if (!room || room.phase !== 'duel') return;
    const d = room.cur.duel;
    if (!d || d.state !== 'voting' || !d.voters.includes(me.id) || d.ballots[me.id] != null) return;
    if (GAMES[room.cur.gameId].voteMode === 'guess') {
      if (!data || !Array.isArray(data.g) || data.g.length !== 2) return;
      d.ballots[me.id] = data.g.map(x => ([0, 1, 2, 3].includes(x) ? x : null));
    } else {
      if (!data || (data.k !== 0 && data.k !== 1)) return;
      d.ballots[me.id] = data.k;
    }
    io.to(room.code).emit('duel:voted', { r: d.r, n: Object.keys(d.ballots).length });
    if (d.voters.every(id => d.ballots[id] != null || !byId(room, id)?.connected)) endVote(room);
  });

  // Jeux à réponse tapée : autant d'essais que voulu, le premier qui trouve gagne la manche
  socket.on('duel:try', data => {
    if (!room || room.phase !== 'duel') return;
    const c = room.cur, d = c.duel, g = GAMES[c.gameId];
    if (!d || d.state !== 'round' || !g.attempts) return;
    const i = [c.a, c.b].indexOf(me.id);
    if (i < 0 || d.subs[i]) return;
    const now = Date.now();
    if (now - (d.lastTry && d.lastTry[i] || 0) < 350) return;
    (d.lastTry = d.lastTry || [0, 0])[i] = now;
    const w = String((data && data.w) || '').slice(0, 40);
    if (g.check(d.priv, w)) { d.subs[i] = { win: true }; io.to(room.code).emit('duel:subbed', { i, r: d.r }); endDuelRound(room); }
    else io.to(room.code).emit('duel:wrong', { i, r: d.r, w });
  });

  // Écran d'un duelliste, envoyé en direct aux spectateurs (pas à l'adversaire)
  socket.on('duel:view', v => {
    if (!room || room.phase !== 'duel' || !v || typeof v.html !== 'string' || v.html.length > 300000) return;
    const c = room.cur, d = c.duel, i = [c.a, c.b].indexOf(me.id);
    if (i < 0 || !d || d.state !== 'round' || v.r !== d.r || GAMES[c.gameId].live === false) return;
    const t = Date.now();
    if (t - (me.lastView || 0) < 150) return;
    me.lastView = t;
    const msg = { i, r: d.r, html: v.html, cls: String(v.cls || '').slice(0, 80), w: +v.w || 600, h: +v.h || 400 };
    spectators(room).forEach(p => { if (p.socketId) io.to(p.socketId).emit('duel:view', msg); });
  });

  socket.on('duel:tap', () => {
    if (!room || room.phase !== 'duel') return;
    const c = room.cur, d = c.duel;
    if (!d || d.state !== 'tug') return;
    const i = [c.a, c.b].indexOf(me.id);
    if (i < 0) return;
    const now = Date.now();
    if (now - d.last[i] < 45) return; // pas plus de ~22 coups par seconde
    d.last[i] = now;
    d.rope += i ? 1 : -1;
    const N = GAMES[c.gameId].N;
    if (Math.abs(d.rope) >= N) endTug(room, d.rope < 0 ? 0 : 1);
  });

  socket.on('next', () => { if (isHost() && room.phase === 'result') nextRound(room); });
  socket.on('again', () => { if (isHost() && room.phase === 'final') startGame(room); });
  socket.on('lobby', () => { if (isHost() && room.phase === 'final') backToLobby(room); });

  socket.on('disconnect', () => {
    if (!room || !me || me.socketId !== socket.id) return;
    const r = room, p = me;
    p.connected = false;
    if (r.hostId === p.id) r.hostId = active(r)[0]?.id ?? p.id;
    if (!active(r).length) r.emptySince = Date.now();
    // dans le salon d'attente, un joueur parti depuis 30 s disparaît de la liste
    setTimeout(() => {
      if (!p.connected && r.phase === 'lobby' && r.players.includes(p)) { r.players = r.players.filter(q => q !== p); send(r); }
    }, 30000);
    if (r.phase === 'reveal') checkReady(r);
    if (r.phase === 'duel' && r.cur.duel && r.cur.duel.state === 'voting') {
      const d = r.cur.duel;
      if (d.voters.every(id => d.ballots[id] != null || !byId(r, id)?.connected)) endVote(r);
    }
    if (r.phase === 'duel') {
      const c = r.cur, d = c.duel, i = [c.a, c.b].indexOf(p.id);
      if (d && d.state === 'round' && i >= 0 && d.subs[1 - i]) endDuelRound(r);
    }
    send(r);
  });
});

// ménage : on supprime les salons vides depuis 15 minutes
setInterval(() => {
  const now = Date.now();
  for (const [code, r] of rooms) if (r.emptySince && now - r.emptySince > 15 * 60000) { clearTimers(r); rooms.delete(code); }
}, 60000);

server.listen(PORT, () => console.log(`Gamble Party en ligne sur http://localhost:${PORT}`));
