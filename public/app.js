// Duel Fiesta en ligne : le navigateur affiche l'état envoyé par le serveur
// et renvoie les actions du joueur. Aucune décision de jeu n'est prise ici.
(() => {
const socket = io();
const app = document.getElementById('app');
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const tri = x => 1 - Math.abs((((x % 2) + 2) % 2) - 1); // même formule que le serveur
const f2 = ms => (ms / 1000).toFixed(2).replace('.', ',') + ' s';
const fmtO = o => o.toFixed(1).replace('.', ',');
const minus = n => String(n).replace('-', '−');
const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;

let S = null, ME = null, CAT = { games: [], cats: {} }, offset = 0, acts = {}, lastKey = '', err = '';
const ui = { side: null, stake: 1, revealed: '', drawn: '' };
const KEY = 'duelfiesta-online';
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
    g.gain.setValueAtTime(0.06, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + d);
    o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + d);
  } catch (e) {}
}

const P = id => S && S.players.find(p => p.id === id);
const game = id => CAT.games.find(g => g.id === id) || { name: '…', rules: [], cat: '' };
const pen = () => (S.settings.pen === 'sip'
  ? { one: 'boit une gorgée', many: 'boivent une gorgée', you: 'buvez une gorgée', noun: 'Gorgées', head: 'Gorgée pour' }
  : { one: 'prend un gage', many: 'prennent un gage', you: 'prenez un gage', noun: 'Gages', head: 'Gage pour' });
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
socket.on('catalog', c => { CAT = c; if (S && ME) render(); });
socket.on('connect', () => {
  document.querySelector('.net')?.remove();
  const s = store.get(KEY), hash = location.hash.slice(1).toUpperCase();
  if (s && (!hash || hash === s.code)) {
    socket.emit('rejoin', s, res => {
      if (res.err) { store.del(KEY); ME = null; S = null; renderHome(); } else ME = res;
    });
  } else if (!ME) renderHome();
});
socket.on('disconnect', () => {
  if (!document.querySelector('.net')) document.body.insertAdjacentHTML('beforeend', '<p class="net done" style="position:fixed;left:12px;right:12px;bottom:12px;z-index:50;text-align:center">Connexion perdue, reconnexion en cours…</p>');
});
socket.on('state', st => { offset = st.now - Date.now(); const prev = S; S = st; render(prev); });

function render(prev) {
  if (!S || !ME) return renderHome();
  const k = S.phase + ':' + S.round;
  if (S.phase === 'duel' && prev && prev.phase === 'duel' && prev.round === S.round && D) {
    const b = $('.bar'); if (b) b.outerHTML = bar();
    return;
  }
  if (k !== lastKey) { stopDuel(); ui.side = null; ui.stake = 1; ui.drawn = ''; }
  lastKey = k;
  // garde la saisie en cours si l'écran se redessine pendant qu'on tape
  const f = document.activeElement, keep = f && f.id && f.tagName === 'INPUT' ? { id: f.id, v: f.value, a: f.selectionStart, b: f.selectionEnd } : null;
  acts = { leave };
  ({ lobby: renderLobby, bets: renderBets, sides: renderSides, reveal: renderReveal, teampick: renderTeamPick, duel: renderDuel, result: renderResult, final: renderFinal })[S.phase]();
  if (keep) { const el = document.getElementById(keep.id); if (el) { el.value = keep.v; el.focus(); try { el.setSelectionRange(keep.a, keep.b); } catch (e) {} } }
}

function leave(v, b) {
  if (S && S.phase !== 'lobby' && !b.dataset.c) { b.dataset.c = 1; b.textContent = 'Vraiment quitter ?'; return; }
  socket.emit('leave');
  store.del(KEY); ME = null; S = null; stopDuel();
  history.replaceState(null, '', location.pathname);
  renderHome();
}

// ---------- accueil ----------
function renderHome() {
  stopDuel();
  const code = location.hash.slice(1).toUpperCase().slice(0, 4);
  const name = store.get(KEY + '-name') || '';
  app.innerHTML = `<header class="hero"><h1>Duel<br>Fiesta</h1><p>Des duels éclair entre potes, chacun chez soi. Crée un salon, envoie le lien, et pendant que deux joueurs s'affrontent, les autres parient sur le vainqueur.</p></header>
  <section class="poster">
    <div class="field"><label for="nm">Ton pseudo</label><input id="nm" maxlength="14" value="${esc(name)}" autocomplete="nickname"></div>
    ${code ? `<p>Tu es invité dans le salon <b>${esc(code)}</b>.</p><button class="go" data-act="join">Rejoindre le salon ${esc(code)}</button><button class="link wide" data-act="nocode">Créer mon propre salon à la place</button>`
      : `<button class="go" data-act="create">Créer un salon</button><p class="or">ou rejoindre le salon d'un pote</p><div class="joinrow"><input id="cd" maxlength="4" placeholder="CODE" aria-label="Code du salon" autocomplete="off"><button class="go blue sm" style="margin:0" data-act="join">Rejoindre</button></div>`}
    <p class="err" role="alert">${esc(err)}</p>
  </section>`;
  acts = {
    create: () => enter('create', {}),
    join: () => enter('join', { code: code || ($('#cd') ? $('#cd').value : '') }),
    nocode: () => { history.replaceState(null, '', location.pathname); renderHome(); },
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
  const m = S.settings.mode;
  const sc = m === 'team'
    ? `<span class="chip">Équipe A <b>${S.teamScore[0]}</b></span><span class="chip">Équipe B <b>${S.teamScore[1]}</b></span>`
    : `<span class="chip">${m === 'bet' ? 'Pièces' : pen().noun}</span>` + S.players.map(p => `<span class="chip ${p.id === ME.id ? 'me' : ''} ${p.connected ? '' : 'off'}"><i style="--c:${p.color}"></i>${esc(p.name)} <b>${m === 'bet' ? p.coins : p.sips}</b></span>`).join('');
  return `<div class="bar"><span class="rd">${S.round}/${S.total}</span><div class="chips">${sc}</div><button class="link" data-act="leave">Quitter</button></div>`;
}
const fighters = (a, b, extra) => `<div class="vs">${[a, b].map((p, i) => `${i ? '<div class="vsx">VS</div>' : ''}<div class="fighter" style="--c:${p.color}"><b>${esc(p.name)}</b>${extra ? extra(p) : ''}</div>`).join('')}</div>`;
const tag = p => `<span class="nm" style="--c:${p.color}">${esc(p.name)}</span>`;

// ---------- salon ----------
const MODES = [
  { id: 'bet', name: 'Paris', d: '12 pièces chacun. Les spectateurs misent sur chaque duel ; parier sur l\'outsider rapporte plus.' },
  { id: 'party', name: 'Fête', d: 'Pas de pièces. Chacun choisit son camp ; ceux qui ont soutenu le perdant trinquent avec lui.' },
  { id: 'team', name: 'Équipes', d: 'Deux équipes. Le mini-jeu est révélé d\'abord, puis chaque équipe envoie son champion.' },
];
function renderLobby() {
  const s = S.settings, host = S.hostId === ME.id, H = P(S.hostId), dis = host ? '' : 'disabled', Pn = pen();
  const url = location.origin + location.pathname + '#' + S.code;
  let opts;
  if (s.mode === 'bet') {
    opts = `<div class="row"><button class="tg" data-act="flag" data-v="punish" aria-pressed="${s.punish}" ${dis}>Mode gage : le perdant est tiré au sort</button></div>
    ${s.punish ? `<p class="note">À la fin, les joueurs les moins riches entrent dans un tirage : moins on a de pièces, plus on a de chances d'être tiré.</p>
    <div class="row" style="margin-top:8px">${s.forfeits.map((f, i) => `<button class="tg" data-act="ff" data-v="${i}" aria-pressed="${f.on}" ${dis}>${esc(f.t)}</button>`).join('')}</div>
    ${host ? '<div class="ffadd"><input id="ffin" maxlength="60" placeholder="Écrire votre propre gage"><button class="ghost" data-act="addff">Ajouter</button></div>' : ''}` : ''}`;
  } else {
    opts = `<p class="lbl" style="margin-top:0">Pénalité</p><div class="row"><button class="tg" data-act="pen" data-v="gage" aria-pressed="${s.pen === 'gage'}" ${dis}>Gage</button><button class="tg" data-act="pen" data-v="sip" aria-pressed="${s.pen === 'sip'}" ${dis}>Gorgée</button></div>
    ${s.pen === 'sip' ? '<p class="note">Réservé aux adultes. Gardez de l\'eau ou du sans-alcool à portée.</p>' : ''}
    ${s.mode === 'party'
      ? `<div class="row" style="margin-top:10px"><button class="tg" data-act="flag" data-v="curses" aria-pressed="${s.curses}" ${dis}>Règle de la maison à chaque duel</button></div><p class="note">Exemple : « Interdit de dire un prénom ». Qui l'enfreint ${Pn.one}.</p>`
      : `<p class="lbl">Score</p><div class="row"><button class="tg" data-act="tp" data-v="0" aria-pressed="${!s.teamParty}" ${dis}>Aux points</button><button class="tg" data-act="tp" data-v="1" aria-pressed="${s.teamParty}" ${dis}>Façon fête : l'équipe perdante ${Pn.one}</button></div><p class="note">Chacun choisit son équipe avec le bouton à côté de son nom.</p>`}`;
  }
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
    <p class="note">${S.players.length < 3 ? 'Les paris commencent à 3 joueurs. ' : ''}Lancez un appel vocal ou vidéo à côté : c'est plus drôle de s'entendre râler.</p></section>
  <section class="poster ${host ? '' : 'ro'}"><h2>Réglages</h2>${host ? '' : `<p class="note" style="margin:0 0 10px">Seul l'hôte, ${esc(H ? H.name : '')}, peut modifier les réglages.</p>`}
    <div class="modes">${MODES.map(x => `<button class="mode" data-act="mode" data-v="${x.id}" aria-pressed="${s.mode === x.id}" ${dis}><b>${x.name}</b><span>${x.d}</span></button>`).join('')}</div>
    <div class="opt-box">${opts}</div>
    <p class="lbl" style="margin-top:16px">Nombre de duels</p><div class="row">${[5, 8, 10, 15, 20].map(n => `<button class="tg" data-act="rounds" data-v="${n}" aria-pressed="${s.rounds === n}" ${dis}>${n}</button>`).join('')}</div>
    <p class="lbl" style="margin-top:14px">Familles de mini-jeux (${CAT.games.length} jeux)</p>
    ${Object.entries(CAT.cats).map(([k, n]) => `<div class="catg ${s.cats.includes(k) ? '' : 'off'}"><button class="tg" data-act="cat" data-v="${k}" aria-pressed="${s.cats.includes(k)}" ${dis}>${esc(n)}</button><ul>${CAT.games.filter(g => g.cat === k).map(g => `<li>${esc(g.name)}</li>`).join('')}</ul></div>`).join('')}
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
    mode: v => set({ mode: v }), flag: v => set({ [v]: !s[v] }), ff: v => set({ ff: +v }),
    addff: () => { const i = $('#ffin'); if (i.value.trim()) { set({ addff: i.value }); i.value = ''; } },
    pen: v => set({ pen: v }), tp: v => set({ teamParty: v === '1' }), rounds: v => set({ rounds: +v }), cat: v => set({ cat: v }),
    start: () => socket.emit('start', {}, res => { if (res && res.err) { err = res.err; render(); } else err = ''; }),
  });
  const ffin = $('#ffin');
  if (ffin) ffin.addEventListener('keydown', e => { if (e.key === 'Enter') acts.addff(); });
}

// ---------- paris et camps ----------
function renderBets() {
  const c = S.cur, A = P(c.a), B = P(c.b), me = P(ME.id), F = [A, B];
  const duelist = c.a === ME.id || c.b === ME.id, mine = c.bets.find(b => b.p === ME.id);
  const feed = c.bets.filter(b => b.side >= 0).map(b => `<li>${tag(P(b.p))} mise ${b.stake} sur ${esc(F[b.side].name)} à ×${fmtO(b.odds)}</li>`).join('');
  let panel;
  if (duelist) panel = `<p class="done">Tu es en duel contre ${esc((ME.id === c.a ? B : A).name)} ! Les autres parient sur vous. Le mini-jeu reste secret jusqu'à la fin des paris.</p>`;
  else if (mine) panel = `<p class="done">${mine.side < 0 ? 'Tu ne paries pas sur ce duel.' : `Pari enregistré : ${plural(mine.stake, 'pièce')} sur ${esc(F[mine.side].name)} à ×${fmtO(mine.odds)}.`} On attend les autres.</p>`;
  else {
    const max = Math.min(3, me.coins);
    if (ui.stake > max) ui.stake = max;
    const gain = ui.side != null ? Math.max(1, Math.round(ui.stake * (c.odds[ui.side] - 1))) : 0;
    panel = `<h3>À toi de miser (${plural(me.coins, 'pièce')})</h3>
    <div class="two">${F.map((f, i) => `<button class="fbtn" style="--c:${f.color}" data-act="side" data-v="${i}" aria-pressed="${ui.side === i}"><b>${esc(f.name)}</b><span>cote ×${fmtO(c.odds[i])}</span><small>${plural(c.pools[i], 'pièce')} misée${c.pools[i] > 1 ? 's' : ''}</small></button>`).join('')}</div>
    <p class="lbl">Ta mise</p><div class="coins">${[1, 2, 3].map(n => `<button class="coin" data-act="stake" data-v="${n}" aria-pressed="${ui.stake === n}" ${n > max ? 'disabled' : ''}>${n}</button>`).join('')}</div>
    ${ui.side != null ? `<p class="gain">Si ${esc(F[ui.side].name)} gagne : +${plural(gain, 'pièce')} à la cote actuelle. Sinon, tu perds ta mise.</p>` : ''}
    <button class="go" data-act="bet" ${ui.side == null ? 'disabled' : ''}>Valider le pari</button><button class="ghost wide" data-act="pass">Ne pas parier</button>`;
  }
  app.innerHTML = bar() + `<section class="poster"><p class="kick">Duel ${S.round} : les paris ferment dans ${timer()}</p>
    ${fighters(A, B, p => `<span>${plural(p.coins, 'pièce')}</span>`)}${panel}${feed ? `<ul class="feed">${feed}</ul>` : ''}</section>`;
  Object.assign(acts, {
    side: v => { ui.side = +v; render(); }, stake: v => { ui.stake = +v; render(); },
    bet: () => { beep(520); socket.emit('bet', { side: ui.side, stake: ui.stake }); },
    pass: () => socket.emit('bet', { pass: true }),
  });
}
function renderSides() {
  const c = S.cur, A = P(c.a), B = P(c.b), F = [A, B], duelist = c.a === ME.id || c.b === ME.id, mine = c.sides[ME.id];
  const feed = Object.entries(c.sides).map(([id, sd]) => `<li>${tag(P(+id))} soutient ${esc(F[sd].name)}</li>`).join('');
  const panel = duelist
    ? `<p class="done">Tu es en duel contre ${esc((ME.id === c.a ? B : A).name)} ! Les autres choisissent leur camp.</p>`
    : `<h3>Choisis ton camp</h3><p>Si ton duelliste perd, vous ${pen().you} ensemble. Sans choix, le hasard décide pour toi.</p><div class="two">${F.map((f, i) => `<button class="fbtn" style="--c:${f.color}" data-act="sd" data-v="${i}" aria-pressed="${mine === i}"><b>${esc(f.name)}</b></button>`).join('')}</div>`;
  app.innerHTML = bar() + `<section class="poster"><p class="kick">Duel ${S.round} : choix des camps encore ${timer()}</p>${fighters(A, B)}
    ${c.curse ? `<p class="curse">Règle de la maison jusqu'au prochain duel : <b>${esc(c.curse)}</b>. Qui l'enfreint ${pen().one}.</p>` : ''}
    ${panel}${feed ? `<ul class="feed">${feed}</ul>` : ''}</section>`;
  acts.sd = v => { beep(520); socket.emit('side', { side: +v }); };
}

// ---------- révélation et choix des champions ----------
function renderReveal() {
  const c = S.cur, g = game(c.gameId), A = P(c.a), B = P(c.b), key = lastKey;
  app.innerHTML = bar() + `<section class="poster"><p class="kick">Le mini-jeu du duel ${S.round}</p><div class="slot" id="slot">?</div><div id="rv"></div></section>`;
  const detail = () => {
    $('#slot').textContent = g.name;
    $('#rv').innerHTML = `<div class="badges"><span class="badge">${esc(CAT.cats[g.cat])}</span></div>
      ${A && B ? `<p><b>${esc(A.name)}</b> contre <b>${esc(B.name)}</b></p>` : ''}
      ${c.curse && S.settings.mode === 'party' ? `<p class="curse">Règle de la maison : <b>${esc(c.curse)}</b>.</p>` : ''}
      <ol class="rules">${g.rules.map(r => `<li>${esc(r)}</li>`).join('')}</ol>
      <p class="done">${S.settings.mode === 'team' ? 'Choix des champions' : 'Le duel commence'} dans ${timer()}</p>`;
  };
  if (ui.revealed === key || matchMedia('(prefers-reduced-motion: reduce)').matches) { ui.revealed = key; return detail(); }
  ui.revealed = key;
  let n = 0;
  const tick = () => {
    if (lastKey !== key || !$('#slot')) return;
    if (n >= 16) { beep(880, 0.25, 'triangle'); return detail(); }
    $('#slot').textContent = CAT.games[Math.floor(Math.random() * CAT.games.length)].name;
    beep(260 + Math.random() * 240, 0.03); n++;
    setTimeout(tick, 45 + n * 14);
  };
  tick();
}
function renderTeamPick() {
  const c = S.cur, g = game(c.gameId), myT = P(ME.id).team;
  app.innerHTML = bar() + `<section class="poster"><p class="kick">Duel ${S.round} : ${esc(g.name)}</p><h2>Quel champion envoie ton équipe ?</h2>
    <p>N'importe quel membre de l'équipe peut choisir. Sans choix dans ${timer()}, celui qui a le moins joué y va.</p>
    <div class="two">${[0, 1].map(k => `<div><h3>Équipe ${'AB'[k]}${k === myT ? ' (la tienne)' : ''}</h3>${
      k === myT
        ? S.players.filter(p => p.team === k && p.connected).map(p => `<button class="pbtn" style="--c:${p.color}" data-act="tp" data-v="${p.id}" aria-pressed="${c.pick[k] === p.id}">${esc(p.name)}<small>${plural(p.played, 'duel')} joué${p.played > 1 ? 's' : ''}</small></button>`).join('')
        : `<p class="note">${c.pick[k] != null ? 'Champion choisi, gardé secret.' : 'Choix en cours…'}</p>`
    }</div>`).join('')}</div></section>`;
  acts.tp = v => { beep(520); socket.emit('teampick', { pid: +v }); };
}

// ---------- duel ----------
let D = null;
function stopDuel() { if (!D) return; D.timers.forEach(clearTimeout); cancelAnimationFrame(D.raf); D = null; }
const later = (fn, ms) => { D.timers.push(setTimeout(fn, ms)); };
const loop = fn => { const f = () => { if (!D) return; if (fn() !== false) D.raf = requestAnimationFrame(f); }; D.raf = requestAnimationFrame(f); };
const arena = () => $('#arena');
const who = k => (k ? D.B : D.A);
const mine = () => D.i >= 0;
function stat(k, html, cls) { const e = $('#st' + k); if (e) { e.innerHTML = html; e.className = cls || ''; } }
function dsend(data) {
  if (!D || D.i < 0 || D.sent) return;
  D.sent = true;
  socket.emit('duel:sub', data);
  beep(600, 0.05);
}
function tapArea(a, fn) {
  a.classList.add('tap');
  a.onpointerdown = e => { if (e.target.closest('button')) return; e.preventDefault(); fn(); };
  D.key = e => { if (e.code === 'Space') { fn(); return true; } };
}

function renderDuel() {
  const c = S.cur, g = game(c.gameId), A = P(c.a), B = P(c.b), i = [c.a, c.b].indexOf(ME.id);
  stopDuel();
  D = { i, A, B, g, timers: [], raf: 0, key: null, r: 0, sent: false };
  const sc = c.score || [0, 0];
  app.innerHTML = bar() + `<section>
    <div class="dhead"><div class="dside ${i === 0 ? 'me' : ''}" style="--c:${A.color}"><span>${esc(A.name)}</span><b id="s0">${sc[0]}</b></div><b>${esc(g.name)}</b><div class="dside ${i === 1 ? 'me' : ''}" style="--c:${B.color}"><span>${esc(B.name)}</span><b id="s1">${sc[1]}</b></div></div>
    <p class="role">${i < 0 ? 'Tu regardes le duel en direct' : `Tu affrontes ${esc((i ? A : B).name)}${g.target ? `, premier à ${g.target}` : ''}`}</p>
    <div class="arena" id="arena"></div>
    <div class="dstat"><p id="st0"></p><p id="st1"></p></div></section>`;
  let n = 3;
  const cd = () => {
    const a = arena();
    if (!a || !D) return;
    if (n === 0) { a.innerHTML = '<div class="big">C\'est parti !</div>'; return; }
    a.innerHTML = `<div class="big">${n}</div><p class="hint">${esc(g.rules[0] || '')}</p>`;
    beep(500); n--;
    later(cd, 1000);
  };
  cd();
}

socket.on('duel:prompt', m => {
  if (!D || !S || S.phase !== 'duel') return;
  D.timers.forEach(clearTimeout); D.timers = []; cancelAnimationFrame(D.raf);
  Object.assign(D, { r: m.r, sent: false, key: null, t0: performance.now() });
  [0, 1].forEach(k => stat(k, `${tag(who(k))} réfléchit…`));
  const a = arena();
  a.className = 'arena'; a.onpointerdown = null;
  CG[D.g.id].prompt(a, m.prompt);
});
socket.on('duel:subbed', m => { if (D && m.r === D.r) stat(m.i, `${tag(who(m.i))} a répondu`, 'ok'); });
socket.on('duel:event', m => { if (D && m.r === D.r && CG[D.g.id].event) CG[D.g.id].event(m); });
socket.on('duel:tug', m => { if (D && CG[D.g.id].tug) CG[D.g.id].tug(m.rope); });
socket.on('duel:round', m => {
  if (!D) return;
  D.timers.forEach(clearTimeout); D.timers = []; cancelAnimationFrame(D.raf); D.key = null;
  const a = arena();
  a.classList.remove('tap', 'dim', 'green'); a.onpointerdown = null;
  a.querySelectorAll('button').forEach(b => { b.disabled = true; });
  $('#s0').textContent = m.score[0]; $('#s1').textContent = m.score[1];
  const lines = CG[D.g.id].round(a, m.info);
  [0, 1].forEach(k => stat(k, `${tag(who(k))} : ${lines[k]}${m.pts[k] ? ' <b>+1</b>' : ''}`, m.pts[k] ? 'ok' : ''));
  const verdict = m.w != null ? `${esc(who(m.w).name)} remporte le duel !${m.coin ? '<br><small>(départagé à pile ou face)</small>' : ''}`
    : m.pts[0] || m.pts[1] ? `Point pour ${esc(who(m.pts[0] ? 0 : 1).name)}` : 'Personne ne marque';
  a.insertAdjacentHTML('beforeend', `<div class="big hot">${verdict}</div>`);
  if (m.w != null) beep(m.w === D.i ? 990 : 300, 0.3, 'triangle'); else if (m.pts[D.i] && D.i >= 0) beep(880, 0.1);
});

// ---------- mini-jeux : affichage et saisie ----------
const reactLine = v => (v === 'foul' ? 'faux départ' : v == null ? 'pas de réponse' : `${v} ms`);
const quizHint = { math: 'Combien ça fait ?', odd: 'Trouve l\'intrus', stroop: 'De quelle couleur est l\'encre ?' };
const quizC = {
  prompt(a, p) {
    const id = D.g.id, n = p.opts.length;
    const q = id === 'stroop' ? `<div class="q" style="color:${esc(p.q.color)}">${esc(p.q.word)}</div>` : id === 'odd' ? '' : `<div class="q">${esc(p.q)}</div>`;
    a.innerHTML = `<p class="hint">${quizHint[id]}</p>${q}<div class="opts n${n}">${p.opts.map((o, k) => `<button class="opt ${id === 'odd' ? 'glyph' : ''}" data-k="${k}" ${mine() ? '' : 'disabled'}>${esc(o)}<span class="kb">${k + 1}</span></button>`).join('')}</div>`;
    D.opts = p.opts;
    if (!mine()) return;
    const bs = [...a.querySelectorAll('.opt')];
    const choose = k => { if (D.sent || k < 0 || k >= n) return; dsend({ k, ms: performance.now() - D.t0 }); bs[k].classList.add('mine'); bs.forEach(b => { b.disabled = true; }); };
    bs.forEach(b => { b.onclick = () => choose(+b.dataset.k); });
    D.key = e => { const k = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code); const k2 = ['Numpad1', 'Numpad2', 'Numpad3', 'Numpad4'].indexOf(e.code); const v = k >= 0 ? k : k2; if (v >= 0) { choose(v); return true; } };
  },
  round(a, info) {
    const bs = [...a.querySelectorAll('.opt')];
    bs.forEach((b, k) => b.classList.add(k === info.ok ? 'good' : 'wrong'));
    return [0, 1].map(k => (info.ans[k] == null ? 'pas de réponse' : `${esc(D.opts[info.ans[k]])} ${info.ans[k] === info.ok ? '(juste)' : '(faux)'} en ${f2(info.ms[k])}`));
  },
};
const PADS = ['#ffd23f', '#ffffff', '#7fe3ff', '#ff8fb1'];

const CG = {
  light: {
    prompt(a, p) {
      a.classList.add('dim');
      a.innerHTML = `<div class="big">Attends…</div><p class="hint">${mine() ? 'Clique dès que ça passe au vert, ou appuie sur Espace' : 'Le premier qui clique au vert marque'}</p>`;
      let green = false, t = 0;
      later(() => {
        green = true; t = performance.now(); beep(880);
        a.classList.remove('dim'); a.classList.add('green');
        if (!D.sent) a.innerHTML = '<div class="big">Maintenant !</div>';
      }, p.delay);
      if (mine()) tapArea(a, () => {
        if (D.sent) return;
        if (!green) { dsend({ foul: true }); a.innerHTML = '<div class="big">Trop tôt !</div>'; }
        else { const ms = performance.now() - t; dsend({ ms }); a.innerHTML = `<div class="big">${Math.round(ms)} ms</div>`; }
      });
    },
    round(a, info) { return info.v.map(reactLine); },
  },
  snatch: {
    prompt(a, p) {
      a.innerHTML = `<div class="big" id="word">…</div><p class="hint">${mine() ? `Clique seulement sur « ${esc(p.target)} », ou appuie sur Espace` : `Le mot cible : « ${esc(p.target)} »`}</p>`;
      let shown = null, acc = 0;
      const last = p.words.length - 1;
      p.words.forEach((w, k) => {
        acc += p.gaps[k];
        later(() => {
          const e = $('#word'); if (!e) return;
          e.textContent = w; e.classList.toggle('hot', k === last);
          beep(k === last ? 990 : 330, 0.06);
          if (k === last) shown = performance.now();
        }, acc);
      });
      if (mine()) tapArea(a, () => {
        if (D.sent) return;
        if (shown == null) { dsend({ foul: true }); a.querySelector('.hint').textContent = 'Faux départ !'; }
        else { const ms = performance.now() - shown; dsend({ ms }); a.querySelector('.hint').textContent = `${Math.round(ms)} ms`; }
      });
    },
    round(a, info) { return info.v.map(reactLine); },
  },
  tug: {
    prompt(a, p) {
      D.N = p.N;
      a.innerHTML = `<div class="ropelbl"><span>${esc(D.A.name)}</span><span>${esc(D.B.name)}</span></div>
        <div class="rope" style="--c1:${D.A.color};--c2:${D.B.color}"><div class="fill" id="rf"></div></div>
        ${mine() ? '<button class="bigbtn" id="tb">Tire !</button><p class="hint">ou martèle la barre Espace</p>' : '<p class="hint">Les deux duellistes tapent comme des fous</p>'}`;
      if (!mine()) return;
      const pull = () => socket.emit('duel:tap');
      $('#tb').onpointerdown = e => { e.preventDefault(); pull(); };
      D.key = e => { if (e.code === 'Space') { pull(); return true; } };
    },
    tug(rope) { const f = $('#rf'); if (f && D.N) f.style.width = ((D.N - rope) / (2 * D.N)) * 100 + '%'; },
    round(a, info) { const w = info.rope < 0 ? 0 : 1; return [0, 1].map(k => (k === w ? 'a ramené la corde' : 'a lâché')); },
  },
  bomb: {
    prompt(a, p) {
      D.boom = false; D.stopped = null;
      a.innerHTML = `<p class="hint">Score de la manche</p><div class="clock" id="bv">0</div>${mine() ? '<button class="bigbtn" id="bs">Je m\'arrête</button><p class="hint">ou barre Espace</p>' : '<p class="hint">Qui craquera le premier ?</p>'}`;
      loop(() => {
        const e = $('#bv'); if (!e) return false;
        if (D.boom) return false;
        if (D.stopped == null) e.textContent = Math.floor((performance.now() - D.t0) / 100);
      });
      if (!mine()) return;
      const stop = () => {
        if (D.sent || D.boom) return;
        const ms = performance.now() - D.t0; D.stopped = ms; dsend({ ms });
        $('#bv').textContent = Math.floor(ms / 100); $('#bs').disabled = true; $('#bs').textContent = 'Arrêté';
      };
      $('#bs').onclick = stop;
      D.key = e => { if (e.code === 'Space') { stop(); return true; } };
    },
    event(m) {
      if (m.type !== 'boom') return;
      D.boom = true; beep(110, 0.6, 'sawtooth');
      const a = arena(); a.style.background = 'var(--red)';
      later(() => { a.style.background = ''; }, 700);
      const b = $('#bs'); if (b && !D.sent) { b.disabled = true; b.textContent = 'Boum !'; }
      const e = $('#bv'); if (e && D.stopped == null) e.textContent = 'BOUM !';
    },
    round(a, info) {
      a.insertAdjacentHTML('beforeend', `<p class="hint">La bombe a explosé à ${Math.floor(info.boom / 100)} points.</p>`);
      return info.ms.map(ms => (ms == null ? 'n\'a pas bougé : explosé' : ms >= info.boom ? 'trop tard : explosé' : `arrêté à ${Math.floor(ms / 100)} points`));
    },
  },
  bluff: {
    prompt(a) {
      if (!mine()) { a.innerHTML = '<div class="big">Bluff en cours…</div><p class="hint">Chacun cache des pièces et annonce un total en secret</p>'; return; }
      let c = null, g = null;
      const draw = () => {
        a.innerHTML = `<p class="hint">Combien de pièces caches-tu ?</p><div class="choice">${[0, 1, 2, 3].map(n => `<button data-c="${n}" aria-pressed="${c === n}">${n}</button>`).join('')}</div>
          <p class="hint">Ton annonce : le total des deux mains</p><div class="choice">${[0, 1, 2, 3, 4, 5, 6].map(n => `<button data-g="${n}" aria-pressed="${g === n}" ${c == null || n < c ? 'disabled' : ''}>${n}</button>`).join('')}</div>
          <button class="bigbtn" id="bok" ${c == null || g == null ? 'disabled' : ''}>Valider</button>`;
        a.querySelectorAll('[data-c]').forEach(b => { b.onclick = () => { c = +b.dataset.c; if (g != null && g < c) g = null; draw(); }; });
        a.querySelectorAll('[data-g]').forEach(b => { b.onclick = () => { g = +b.dataset.g; draw(); }; });
        $('#bok').onclick = () => { dsend({ c, g }); a.innerHTML = `<div class="big">${c} caché${c > 1 ? 's' : ''}, annonce ${g}</div><p class="hint">En attente de l'adversaire…</p>`; };
      };
      draw();
    },
    round(a, info) {
      a.innerHTML = `<p class="hint">Total des deux mains</p><div class="big">${info.total}</div>`;
      return [0, 1].map(k => (info.c[k] == null ? 'pas de réponse' : `cachait ${info.c[k]}, annonçait ${info.g[k]}${info.g[k] === info.total ? ' (pile !)' : ''}`));
    },
  },
  math: quizC, odd: quizC, stroop: quizC,
  memo: {
    prompt(a, p) {
      a.innerHTML = `<p class="hint" id="mh">Regarde bien…</p><div class="pads">${PADS.map((c, k) => `<button class="pad" data-k="${k}" style="--p:${c}" disabled aria-label="Case ${k + 1}"><span class="kb">${k + 1}</span></button>`).join('')}</div>`;
      const pads = [...a.querySelectorAll('.pad')];
      const lit = k => { pads[k].classList.add('lit'); setTimeout(() => pads[k].classList.remove('lit'), 280); };
      p.seq.forEach((k, n) => later(() => { lit(k); beep(300 + k * 120, 0.2, 'triangle'); }, 700 + n * 560));
      later(() => {
        $('#mh').textContent = mine() ? 'À toi : reproduis la série' : 'Les duellistes reproduisent la série';
        if (!mine()) return;
        const inp = [], t = performance.now();
        const press = k => {
          if (D.sent || k < 0) return;
          lit(k); beep(300 + k * 120, 0.08, 'triangle'); inp.push(k);
          if (inp.length === p.seq.length) { dsend({ inp, ms: performance.now() - t }); $('#mh').textContent = 'Série envoyée'; pads.forEach(b => { b.disabled = true; }); }
        };
        pads.forEach(b => { b.disabled = false; b.onclick = () => press(+b.dataset.k); });
        D.key = e => { const k = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code); if (k >= 0) { press(k); return true; } };
      }, 700 + p.seq.length * 560);
    },
    round(a, info) { return info.good.map(g => (g ? `série de ${info.len} réussie` : 's\'est trompé')); },
  },
  chrono: {
    prompt(a, p) {
      a.innerHTML = `<p class="hint">Arrête le chrono pile à</p><div class="big hot">${p.T},00 s</div><div class="clock" id="ck">0,00</div><p class="hint">${mine() ? 'Clique ou appuie sur Espace pour l\'arrêter' : 'Le chrono disparaît après 1,5 s'}</p>`;
      let stopped = false;
      loop(() => {
        const e = $('#ck'); if (!e) return false;
        if (stopped) return false;
        const ms = performance.now() - D.t0;
        e.textContent = ms < 1500 ? f2(ms).replace(' s', '') : '? ? ?';
      });
      if (mine()) tapArea(a, () => { if (D.sent) return; stopped = true; dsend({ ms: performance.now() - D.t0 }); $('#ck').textContent = 'Arrêté'; });
    },
    round(a, info) { return [0, 1].map(k => (info.ms[k] == null ? 'pas arrêté' : `${f2(info.ms[k])} (écart ${f2(info.d[k])})`)); },
  },
  plane: {
    prompt(a, p) {
      a.innerHTML = `<p class="hint">Puissance</p><div class="meter"><i id="pw"></i></div><p class="hint">Angle (idéal vers 45°)</p><div class="dial"><span class="sweet"></span><i id="ang"></i></div>
        ${mine() ? '<button class="bigbtn" id="pb">Fixer la puissance</button>' : '<p class="hint">Les duellistes règlent leur lancer</p>'}`;
      let st = 0, t1 = 0, s2 = 0;
      loop(() => {
        const pw = $('#pw'), an = $('#ang'); if (!pw) return false;
        const now = performance.now();
        if (st === 0) pw.style.width = tri((now - D.t0) / p.pp) * 100 + '%';
        if (st === 1) an.style.transform = `rotate(${-90 * tri((now - s2) / p.ap)}deg)`;
        if (st === 2) return false;
      });
      if (!mine()) return;
      const click = () => {
        if (D.sent) return;
        const now = performance.now();
        if (st === 0) { t1 = now - D.t0; st = 1; s2 = now; $('#pb').textContent = 'Lancer !'; beep(500, 0.05); return; }
        const t2 = now - s2; st = 2;
        dsend({ t1, t2 });
        const pw = tri(t1 / p.pp), ang = 90 * tri(t2 / p.ap);
        const dist = Math.round(60 * Math.pow(pw, 1.15) * Math.sin(2 * ang * Math.PI / 180) * 10) / 10;
        $('#pb').disabled = true; $('#pb').textContent = `${String(dist).replace('.', ',')} m`;
      };
      $('#pb').onclick = click;
      D.key = e => { if (e.code === 'Space') { click(); return true; } };
    },
    round(a, info) { return info.dist.map(d => `${String(d).replace('.', ',')} m`); },
  },
  target: {
    prompt(a, p) {
      a.innerHTML = `<div class="tgt" id="tg"><span class="x" id="xh"></span></div><p class="hint">${mine() ? 'Clique ou appuie sur Espace pour tirer' : 'Chacun a son propre viseur'}</p>`;
      const pos = t => [0.9 * Math.sin(p.fx * t + p.px), 0.9 * Math.sin(p.fy * t + p.py)];
      let shot = false;
      loop(() => {
        const x = $('#xh'); if (!x) return false;
        const [px, py] = pos(performance.now() - D.t0);
        x.style.left = 50 + px * 50 + '%'; x.style.top = 50 + py * 50 + '%';
        if (shot) return false;
      });
      if (mine()) tapArea(a, () => {
        if (D.sent) return;
        const t = performance.now() - D.t0, [px, py] = pos(t);
        shot = true; dsend({ t });
        $('#tg').insertAdjacentHTML('beforeend', `<span class="shot" style="--c:${who(D.i).color};left:${50 + px * 50}%;top:${50 + py * 50}%"></span>`);
      });
    },
    round(a, info) {
      a.innerHTML = `<div class="tgt">${info.pos.map((q, k) => (q ? `<span class="shot" style="--c:${who(k).color};left:${50 + q[0] * 50}%;top:${50 + q[1] * 50}%"></span>` : '')).join('')}</div>`;
      return info.pos.map(q => (q ? `à ${Math.round(Math.hypot(q[0], q[1]) * 100)} % du centre` : 'pas de tir'));
    },
  },
};
addEventListener('keydown', e => {
  if (D && D.key && !e.repeat && !e.target.matches('input')) { if (D.key(e)) e.preventDefault(); }
});

// ---------- résultats ----------
function renderResult() {
  const c = S.cur, W = P(c.w ? c.b : c.a), g = game(c.gameId), host = S.hostId === ME.id, mode = S.settings.mode, last = S.round >= S.total;
  const eff = c.effects || [];
  let body;
  if (mode === 'bet') body = `<ul class="fx">${eff.map(o => { const p = P(o.p); return `<li>${tag(p)}<span>${esc(o.why)}${o.d === 0 ? ' (déjà au minimum)' : ''}</span><b class="${o.d > 0 ? 'up' : o.d < 0 ? 'dn' : ''}">${o.d > 0 ? '+' + o.d : minus(o.d)}</b></li>`; }).join('')}</ul>`;
  else if (mode === 'party') body = `<h3>${pen().head} :</h3><ul class="fx">${eff.map(o => `<li>${tag(P(o.p))}<span>${esc(o.why)}</span></li>`).join('')}</ul>`;
  else body = `<h3>Point pour l'équipe ${'AB'[c.w]}</h3>${S.settings.teamParty ? `<p>L'équipe ${'AB'[1 - c.w]} ${pen().one} : ${eff.map(o => esc(P(o.p).name)).join(', ')}.</p>` : ''}`;
  app.innerHTML = bar() + `<section class="poster"><p class="kick">Duel ${S.round} : ${esc(g.name)}</p>
    <p class="win" style="--c:${W.color}">${esc(W.name)} gagne !</p>${c.coin ? '<p class="note">Départagé à pile ou face après une égalité.</p>' : ''}${body}
    ${host ? `<button class="go" data-act="next">${last ? 'Voir le classement final' : 'Duel suivant'}</button>` : ''}
    <p class="note">${last ? 'Classement final' : 'Duel suivant'} dans ${timer()}</p></section>`;
  acts.next = () => socket.emit('next');
}
function renderFinal() {
  const host = S.hostId === ME.id, mode = S.settings.mode, ps = S.players;
  let body = '';
  if (mode === 'bet') {
    const r = ps.slice().sort((x, y) => y.coins - x.coins || y.wins - x.wins);
    body = `<p class="win" style="--c:${r[0].color}">${esc(r[0].name)} remporte la partie</p><ol class="rank">${r.map(p => `<li>${tag(p)}<b>${plural(p.coins, 'pièce')}</b></li>`).join('')}</ol>`;
    const d = S.final && S.final.draw;
    if (d) body += `<div class="draw"><h3>Le tirage du gage</h3><p class="odds">Dans le tirage : ${d.cand.map(x => `${esc(P(x.id).name)} (${x.w} chance${x.w > 1 ? 's' : ''} sur ${d.tot})`).join(', ')}</p><div class="slot" id="slot">?</div><p class="ff" id="ffo"></p></div>`;
  } else if (mode === 'party') {
    const r = ps.slice().sort((x, y) => x.sips - y.sips || y.wins - x.wins), Pn = pen();
    body = `<p class="win" style="--c:${r[0].color}">${esc(r[0].name)} s'en sort le mieux</p><ol class="rank">${r.map(p => `<li>${tag(p)}<b>${p.sips} ${Pn.noun.toLowerCase().replace(/s$/, p.sips > 1 ? 's' : '')}, ${plural(p.wins, 'victoire')}</b></li>`).join('')}</ol>`;
  } else {
    const [a, b] = S.teamScore, best = ps.slice().sort((x, y) => y.wins - x.wins)[0];
    body = `<p class="win">${a === b ? 'Égalité parfaite' : `L'équipe ${a > b ? 'A' : 'B'} gagne`}</p>
      <div class="vs"><div class="fighter" style="--c:var(--red)"><b>Équipe A</b><span>${a}</span></div><div class="vsx">VS</div><div class="fighter" style="--c:var(--blue)"><b>Équipe B</b><span>${b}</span></div></div>
      ${best ? `<p>Meilleur duelliste : <b>${esc(best.name)}</b>, ${plural(best.wins, 'victoire')}.</p>` : ''}`;
  }
  app.innerHTML = `<section class="poster"><p class="kick">Fin de la partie</p>${body}
    ${host ? '<button class="go" data-act="again">Rejouer avec les mêmes joueurs</button><button class="ghost wide" data-act="lobby">Retour au salon</button>' : `<p class="done">En attente de l'hôte pour la suite…</p>`}
    <button class="link wide" data-act="leave">Quitter</button></section>`;
  acts.again = () => socket.emit('again');
  acts.lobby = () => socket.emit('lobby');
  const d = S.final && S.final.draw;
  if (d) {
    const ch = P(d.chosen), s = $('#slot'), done = () => { s.textContent = ch.name; $('#ffo').textContent = 'Son gage : ' + d.forfeit; };
    if (ui.drawn === 'done') return done();
    ui.drawn = 'done';
    let n = 0;
    const tk = () => {
      if (!$('#slot') || S.phase !== 'final') return;
      if (n >= 22) { done(); beep(990, 0.4, 'triangle'); return; }
      $('#slot').textContent = P(d.cand[n % d.cand.length].id).name; beep(300, 0.03); n++;
      setTimeout(tk, 60 + n * 14);
    };
    setTimeout(tk, 600);
  }
}
})();
