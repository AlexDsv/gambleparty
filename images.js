// Gamble Party : images des jeux de la famille « Images », récupérées par le serveur.
// - Où est-ce ? : vraies photos géolocalisées de Wikimedia Commons (licences libres),
//   prises au hasard autour d'un lieu de la liste PLACES. La bonne réponse est la
//   position de la photo elle-même, pas celle du lieu de départ.
// - Zoom, Flou, Pixels : image principale d'articles de Wikipédia sur des personnalités et
//   des personnages connus (films, séries, dessins animés, jeux vidéo) : voir ITEMS.
// Avec la variable d'environnement GP_IMAGE_MOCK=1, des images factices sont générées
// (utile pour tester sans accès à Internet).

const { shuffle, rnd } = require('./shared/games');

const UA = 'GambleParty/1.0 (https://github.com/AlexDsv/gambleparty)';
const MOCK = process.env.GP_IMAGE_MOCK === '1';

// Lieux de départ (latitude, longitude) : villes et sites variés sur tous les continents
const PLACES = [[48.8566, 2.3522], [45.764, 4.8357], [43.2965, 5.3698], [44.8378, -0.5792], [48.5734, 7.7521], [45.8992, 6.1294], [48.636, -1.5115], [45.9237, 6.8694], [43.7102, 7.262], [41.9192, 8.7386], [51.5074, -0.1278], [55.9533, -3.1883], [53.3498, -6.2603], [52.3676, 4.9041], [50.8503, 4.3517], [52.52, 13.405], [48.1351, 11.582], [48.2082, 16.3738], [50.0755, 14.4378], [47.4979, 19.0402], [50.0647, 19.945], [41.9028, 12.4964], [45.4408, 12.3155], [43.7696, 11.2558], [40.8518, 14.2681], [41.3874, 2.1686], [40.4168, -3.7038], [37.3891, -5.9845], [38.7223, -9.1393], [41.1579, -8.6291], [37.9838, 23.7275], [36.3932, 25.4615], [41.0082, 28.9784], [64.1466, -21.9426], [59.9139, 10.7522], [60.3913, 5.3221], [59.3293, 18.0686], [60.1699, 24.9384], [55.7558, 37.6173], [42.6507, 18.0944], [46.0207, 7.7491], [47.5622, 13.6493], [31.6295, -7.9811], [35.1714, -5.2697], [30.0444, 31.2357], [-33.9249, 18.4241], [-1.2921, 36.8219], [-6.1659, 39.2026], [14.7167, -17.4677], [25.2048, 55.2708], [31.7683, 35.2137], [19.076, 72.8777], [26.9124, 75.7873], [27.7172, 85.324], [13.7563, 100.5018], [21.0278, 105.8342], [1.3521, 103.8198], [-8.5069, 115.2625], [22.3193, 114.1694], [31.2304, 121.4737], [39.9042, 116.4074], [37.5665, 126.978], [35.6762, 139.6503], [35.0116, 135.7681], [-33.8688, 151.2093], [-37.8136, 144.9631], [-45.0312, 168.6626], [-36.8485, 174.7633], [40.7128, -74.006], [37.7749, -122.4194], [34.0522, -118.2437], [36.1699, -115.1398], [41.8781, -87.6298], [29.9511, -90.0715], [25.7617, -80.1918], [45.5017, -73.5673], [46.8139, -71.208], [49.2827, -123.1207], [51.1784, -115.5708], [19.4326, -99.1332], [23.1136, -82.3666], [-13.532, -71.9675], [-22.9068, -43.1729], [-34.6037, -58.3816], [-33.4489, -70.6693], [-33.0472, -71.6127], [-54.8019, -68.303], [61.2181, -149.9003], [21.3069, -157.8583]];

// Sujets à deviner (pop culture) : [titre de l'article Wikipédia en anglais, réponse affichée, réponses acceptées]
// L'image utilisée est l'image principale de l'article (photo pour les personnalités, visuel officiel pour les personnages).
const ITEMS = [
  // Personnalités (ciné, musique, sport…)
  ['Leonardo DiCaprio', 'Leonardo DiCaprio', ['dicaprio', 'leonardo dicaprio', 'leo dicaprio']],
  ['Brad Pitt', 'Brad Pitt', ['brad pitt', 'pitt']],
  ['Tom Cruise', 'Tom Cruise', ['tom cruise', 'cruise']],
  ['Johnny Depp', 'Johnny Depp', ['johnny depp', 'depp']],
  ['Keanu Reeves', 'Keanu Reeves', ['keanu reeves', 'keanu']],
  ['Will Smith', 'Will Smith', ['will smith']],
  ['Dwayne Johnson', 'Dwayne Johnson', ['dwayne johnson', 'the rock']],
  ['Arnold Schwarzenegger', 'Arnold Schwarzenegger', ['schwarzenegger', 'arnold', 'schwarzi']],
  ['Jackie Chan', 'Jackie Chan', ['jackie chan']],
  ['Morgan Freeman', 'Morgan Freeman', ['morgan freeman']],
  ['Scarlett Johansson', 'Scarlett Johansson', ['scarlett johansson', 'johansson']],
  ['Margot Robbie', 'Margot Robbie', ['margot robbie']],
  ['Zendaya', 'Zendaya', ['zendaya']],
  ['Timothée Chalamet', 'Timothée Chalamet', ['timothee chalamet', 'chalamet']],
  ['Ryan Reynolds', 'Ryan Reynolds', ['ryan reynolds', 'reynolds']],
  ['Ryan Gosling', 'Ryan Gosling', ['ryan gosling', 'gosling']],
  ['Jim Carrey', 'Jim Carrey', ['jim carrey', 'carrey']],
  ['Tom Hanks', 'Tom Hanks', ['tom hanks', 'hanks']],
  ['Robert Downey Jr.', 'Robert Downey Jr.', ['robert downey', 'downey']],
  ['Samuel L. Jackson', 'Samuel L. Jackson', ['samuel l jackson', 'samuel jackson']],
  ['Omar Sy', 'Omar Sy', ['omar sy']],
  ['Jean Dujardin', 'Jean Dujardin', ['jean dujardin', 'dujardin']],
  ['Marion Cotillard', 'Marion Cotillard', ['marion cotillard', 'cotillard']],
  ['Louis de Funès', 'Louis de Funès', ['louis de funes', 'de funes']],
  ['Jean Reno', 'Jean Reno', ['jean reno']],
  ['Charlie Chaplin', 'Charlie Chaplin', ['charlie chaplin', 'chaplin', 'charlot']],
  ['Marilyn Monroe', 'Marilyn Monroe', ['marilyn monroe', 'marilyn']],
  ['Albert Einstein', 'Albert Einstein', ['einstein', 'albert einstein']],
  ['Beyoncé', 'Beyoncé', ['beyonce']],
  ['Rihanna', 'Rihanna', ['rihanna']],
  ['Taylor Swift', 'Taylor Swift', ['taylor swift']],
  ['Lady Gaga', 'Lady Gaga', ['lady gaga']],
  ['Michael Jackson', 'Michael Jackson', ['michael jackson']],
  ['Freddie Mercury', 'Freddie Mercury', ['freddie mercury']],
  ['Elvis Presley', 'Elvis Presley', ['elvis', 'elvis presley']],
  ['Ed Sheeran', 'Ed Sheeran', ['ed sheeran', 'sheeran']],
  ['Billie Eilish', 'Billie Eilish', ['billie eilish']],
  ['Snoop Dogg', 'Snoop Dogg', ['snoop dogg']],
  ['Eminem', 'Eminem', ['eminem']],
  ['Stromae', 'Stromae', ['stromae']],
  ['Aya Nakamura', 'Aya Nakamura', ['aya nakamura']],
  ['Johnny Hallyday', 'Johnny Hallyday', ['johnny hallyday', 'hallyday']],
  ['Daft Punk', 'Daft Punk', ['daft punk']],
  ['Zinedine Zidane', 'Zinedine Zidane', ['zidane', 'zizou']],
  ['Kylian Mbappé', 'Kylian Mbappé', ['mbappe']],
  ['Lionel Messi', 'Lionel Messi', ['messi']],
  ['Cristiano Ronaldo', 'Cristiano Ronaldo', ['ronaldo', 'cristiano', 'cr7']],
  ['Usain Bolt', 'Usain Bolt', ['usain bolt', 'bolt']],
  ['Serena Williams', 'Serena Williams', ['serena williams']],
  ['Teddy Riner', 'Teddy Riner', ['teddy riner', 'riner']],
  ['Tony Parker', 'Tony Parker', ['tony parker']],
  ['LeBron James', 'LeBron James', ['lebron', 'lebron james']],
  ['Michael Jordan', 'Michael Jordan', ['michael jordan', 'jordan']],
  ['Elon Musk', 'Elon Musk', ['elon musk', 'musk']],
  ['MrBeast', 'MrBeast', ['mrbeast', 'mr beast']],
  ['Squeezie', 'Squeezie', ['squeezie']],
  // Personnages de films, séries, BD, dessins animés
  ['Darth Vader', 'Dark Vador', ['dark vador', 'vador', 'darth vader']],
  ['Yoda', 'Yoda', ['yoda']],
  ['Chewbacca', 'Chewbacca', ['chewbacca', 'chewie']],
  ['R2-D2', 'R2-D2', ['r2d2', 'r2 d2']],
  ['Shrek (character)', 'Shrek', ['shrek']],
  ['Homer Simpson', 'Homer Simpson', ['homer', 'homer simpson']],
  ['Bart Simpson', 'Bart Simpson', ['bart', 'bart simpson']],
  ["SpongeBob SquarePants (character)", "Bob l'éponge", ["bob l eponge", "bob leponge", "spongebob"]],
  ['Mickey Mouse', 'Mickey', ['mickey']],
  ['Donald Duck', 'Donald', ['donald']],
  ['Bugs Bunny', 'Bugs Bunny', ['bugs bunny']],
  ['Batman', 'Batman', ['batman']],
  ['Superman', 'Superman', ['superman']],
  ['Spider-Man', 'Spider-Man', ['spiderman', 'spider man']],
  ['Iron Man', 'Iron Man', ['iron man', 'ironman']],
  ['Wolverine (character)', 'Wolverine', ['wolverine']],
  ['Joker (character)', 'Joker', ['joker']],
  ['Hulk', 'Hulk', ['hulk']],
  ['Captain America', 'Captain America', ['captain america']],
  ['Wonder Woman', 'Wonder Woman', ['wonder woman']],
  ['Deadpool', 'Deadpool', ['deadpool']],
  ['Thanos', 'Thanos', ['thanos']],
  ['Goku', 'Son Goku', ['goku', 'son goku', 'sangoku']],
  ['Naruto Uzumaki', 'Naruto', ['naruto']],
  ['Monkey D. Luffy', 'Luffy', ['luffy', 'monkey d luffy']],
  ['Gollum', 'Gollum', ['gollum']],
  ['Gandalf', 'Gandalf', ['gandalf']],
  ['Jack Sparrow', 'Jack Sparrow', ['jack sparrow']],
  ['Indiana Jones (character)', 'Indiana Jones', ['indiana jones', 'indy']],
  ['Terminator (character)', 'Terminator', ['terminator']],
  ['E.T. the Extra-Terrestrial (character)', 'E.T.', ['et', 'e t']],
  ['Elsa (Frozen)', 'Elsa', ['elsa', 'reine des neiges']],
  ["Buzz Lightyear", "Buzz l'Éclair", ["buzz", "buzz l eclair", "buzz lightyear"]],
  ['Sheriff Woody', 'Woody', ['woody']],
  ['Minions (Despicable Me)', 'Minions', ['minion', 'minions']],
  ['Scooby-Doo (character)', 'Scooby-Doo', ['scooby doo', 'scoubidou']],
  ['Garfield (character)', 'Garfield', ['garfield']],
  ['Snoopy', 'Snoopy', ['snoopy']],
  ['Tintin (character)', 'Tintin', ['tintin']],
  ['Asterix (character)', 'Astérix', ['asterix']],
  ['Obelix', 'Obélix', ['obelix']],
  ['Lucky Luke', 'Lucky Luke', ['lucky luke']],
  ['Smurfs', 'Les Schtroumpfs', ['schtroumpf', 'schtroumpfs', 'smurf']],
  ['Rick Sanchez', 'Rick (Rick et Morty)', ['rick', 'rick sanchez']],
  ['Pink Panther (character)', 'La Panthère rose', ['panthere rose']],
  ["Winnie-the-Pooh", "Winnie l'ourson", ["winnie", "winnie l ourson"]],
  ['Stitch (Lilo & Stitch)', 'Stitch', ['stitch']],
  ['Sherlock Holmes', 'Sherlock Holmes', ['sherlock', 'sherlock holmes']],
  ['Godzilla', 'Godzilla', ['godzilla']],
  ['King Kong', 'King Kong', ['king kong']],
  ['Kermit the Frog', 'Kermit la grenouille', ['kermit']],
  ['Cookie Monster', 'Macaron (Cookie Monster)', ['cookie monster', 'macaron']],
  ['Grinch', 'Le Grinch', ['grinch']],
  ['Wednesday Addams', 'Mercredi Addams', ['mercredi', 'wednesday', 'mercredi addams']],
  ['Hello Kitty', 'Hello Kitty', ['hello kitty']],
  ['Totoro', 'Totoro', ['totoro']],
  ['Pingu', 'Pingu', ['pingu']],
  ['Hermione Granger', 'Hermione', ['hermione', 'hermione granger']],
  ['Harry Potter (character)', 'Harry Potter', ['harry potter', 'harry']],
  ['Voldemort', 'Voldemort', ['voldemort']],
  ['James Bond', 'James Bond', ['james bond', '007']],
  ['Mr. Bean', 'Mr Bean', ['mr bean', 'bean']],
  // Personnages de jeux vidéo
  ['Mario', 'Mario', ['mario']],
  ['Luigi', 'Luigi', ['luigi']],
  ['Bowser', 'Bowser', ['bowser']],
  ['Princess Peach', 'Princesse Peach', ['peach', 'princesse peach']],
  ['Yoshi', 'Yoshi', ['yoshi']],
  ['Donkey Kong (character)', 'Donkey Kong', ['donkey kong']],
  ['Wario', 'Wario', ['wario']],
  ['Link (The Legend of Zelda)', 'Link', ['link']],
  ['Princess Zelda', 'Zelda', ['zelda']],
  ['Pikachu', 'Pikachu', ['pikachu']],
  ['Charizard', 'Dracaufeu', ['dracaufeu', 'charizard']],
  ['Jigglypuff', 'Rondoudou', ['rondoudou', 'jigglypuff']],
  ['Mewtwo', 'Mewtwo', ['mewtwo']],
  ['Kirby (character)', 'Kirby', ['kirby']],
  ['Sonic the Hedgehog (character)', 'Sonic', ['sonic']],
  ['Pac-Man (character)', 'Pac-Man', ['pacman', 'pac man']],
  ['Lara Croft', 'Lara Croft', ['lara croft', 'lara']],
  ['Master Chief (Halo)', 'Master Chief', ['master chief']],
  ['Kratos (God of War)', 'Kratos', ['kratos']],
  ['Solid Snake', 'Solid Snake', ['solid snake', 'snake']],
  ['Samus Aran', 'Samus', ['samus', 'samus aran']],
  ['Crash Bandicoot (character)', 'Crash Bandicoot', ['crash', 'crash bandicoot']],
  ['Spyro (character)', 'Spyro', ['spyro']],
  ['Rayman (character)', 'Rayman', ['rayman']],
  ['Cloud Strife', 'Cloud', ['cloud', 'cloud strife']],
  ['Geralt of Rivia', 'Geralt de Riv', ['geralt', 'geralt de riv']],
  ['Ezio Auditore da Firenze', 'Ezio', ['ezio', 'ezio auditore']],
  ['Mega Man (character)', 'Mega Man', ['megaman', 'mega man']],
  ['Steve (Minecraft)', 'Steve (Minecraft)', ['steve']],
  ['Creeper (Minecraft)', 'Creeper', ['creeper']],
  ['GLaDOS', 'GLaDOS', ['glados']],
  ['Doomguy', 'Doomguy', ['doomguy', 'doom guy', 'doom slayer']],
  ['Arthur Morgan', 'Arthur Morgan', ['arthur morgan']],
  ['Sackboy', 'Sackboy', ['sackboy']],
  ['Ryu (Street Fighter)', 'Ryu', ['ryu']],
  ['Chun-Li', 'Chun-Li', ['chun li', 'chunli']],
  ['Scorpion (Mortal Kombat)', 'Scorpion', ['scorpion']],
  ['Lakitu', 'Lakitu', ['lakitu']],
  ['Agent 47', 'Agent 47', ['agent 47', 'hitman']],
  ['Professor Layton (character)', 'Professeur Layton', ['layton', 'professeur layton']],
  ['Isabelle (Animal Crossing)', 'Marie (Animal Crossing)', ['marie', 'isabelle']],
  ['Tom Nook', 'Tom Nook', ['tom nook', 'nook']],
  ['Pyramid Head', 'Pyramid Head', ['pyramid head']],
  ['Ellie (The Last of Us)', 'Ellie', ['ellie']],
];

async function getJSON(url) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA }, signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}
const strip = h => String(h || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);

// --- images d'articles (Zoom, Flou, Pixels), mises en cache 6 heures ---
let itemCache = null, itemAt = 0;
async function itemImages() {
  if (itemCache && Date.now() - itemAt < 6 * 3600e3) return itemCache;
  const found = new Map();
  for (let i = 0; i < ITEMS.length; i += 45) {
    const titles = ITEMS.slice(i, i + 45).map(x => x[0]);
    const j = await getJSON(`https://en.wikipedia.org/w/api.php?action=query&format=json&prop=pageimages&piprop=thumbnail&pithumbsize=1024&pilicense=any&redirects=1&titles=${encodeURIComponent(titles.join('|'))}`);
    const back = new Map();
    for (const n of (j.query && j.query.normalized) || []) back.set(n.to, n.from);
    for (const n of (j.query && j.query.redirects) || []) back.set(n.to, back.get(n.from) || n.from);
    for (const p of Object.values((j.query && j.query.pages) || {})) {
      if (p.thumbnail && p.thumbnail.source) found.set(back.get(p.title) || p.title, { img: p.thumbnail.source, page: `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, '_'))}` });
    }
  }
  itemCache = ITEMS.filter(x => found.has(x[0])).map(x => ({ ...found.get(x[0]), label: x[1], a: x[2] }));
  const missing = ITEMS.filter(x => !found.has(x[0])).map(x => x[0]);
  if (missing.length) console.log(`Images : pas d'image trouvée pour ${missing.length} sujet(s) : ${missing.join(', ')}`);
  itemAt = Date.now();
  return itemCache;
}

// --- photos géolocalisées autour d'un lieu (Où est-ce ?) ---
const BAD = /\b(map|plan|carte|logo|sign|panneau|diagram|coat of arms|blason|flag|drapeau|plaque|ticket|document|scan|screenshot|chart|poster|affiche|interior|museum|stamp)\b/i;
const geoCache = new Map();
async function geoPhotos(place) {
  const [lat, lon] = place, key = place + '';
  if (geoCache.has(key)) return geoCache.get(key);
  const j = await getJSON(`https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=geosearch&ggscoord=${lat}%7C${lon}&ggsradius=10000&ggslimit=60&ggsnamespace=6&prop=imageinfo%7Ccoordinates&iiprop=url%7Csize%7Cmime%7Cextmetadata&iiurlwidth=1280&iiextmetadatafilter=Artist%7CLicenseShortName`);
  const out = [];
  for (const p of Object.values((j.query && j.query.pages) || {})) {
    const ii = p.imageinfo && p.imageinfo[0], co = p.coordinates && p.coordinates[0];
    if (!ii || !co || ii.mime !== 'image/jpeg' || BAD.test(p.title)) continue;
    if (ii.width < 1200 || ii.height < 700 || ii.width / ii.height < 1.2 || ii.width / ii.height > 2.1) continue;
    const md = ii.extmetadata || {};
    out.push({ img: ii.thumburl || ii.url, lat: co.lat, lon: co.lon, page: ii.descriptionurl, credit: `${strip(md.Artist && md.Artist.value) || 'Wikimedia Commons'}${md.LicenseShortName ? ', ' + strip(md.LicenseShortName.value) : ''}` });
  }
  geoCache.set(key, out);
  return out;
}

// --- images factices pour les tests hors ligne ---
function mockImg(text, hue) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="768"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},70%,55%)"/><stop offset="1" stop-color="hsl(${(hue + 80) % 360},70%,35%)"/></linearGradient></defs><rect width="1024" height="768" fill="url(#g)"/><circle cx="${300 + rnd(400)}" cy="${250 + rnd(250)}" r="160" fill="#fff8"/><text x="512" y="420" font-family="sans-serif" font-size="96" font-weight="700" text-anchor="middle" fill="#fff">${text}</text></svg>`;
  return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
}
function mock(id, n) {
  return Array.from({ length: n }, (_, k) => {
    if (id === 'geo') { const [lat, lon] = PLACES[rnd(PLACES.length)]; return { img: mockImg('Photo ' + (k + 1), rnd(360)), lat, lon, page: '', credit: 'Image factice (mode test)' }; }
    const it = ITEMS[rnd(ITEMS.length)];
    return { img: mockImg(it[1], rnd(360)), page: '', label: it[1], a: it[2], credit: 'Image factice (mode test)' };
  });
}

// Prépare n manches pour un jeu d'images : [{ pub, priv }]
async function prepare(id, n) {
  let raw;
  if (MOCK) raw = mock(id, n);
  else if (id === 'geo') {
    // Lieux déjà en stock d'abord, puis recherches en parallèle par paquets (et non plus une par une)
    raw = [];
    const places = shuffle(PLACES).sort((a, b) => (geoCache.has(b + '') ? 1 : 0) - (geoCache.has(a + '') ? 1 : 0));
    for (let i = 0; i < places.length && raw.length < n; i += 12) {
      const lists = await Promise.allSettled(places.slice(i, i + 12).map(geoPhotos));
      for (const r of lists) if (r.status === 'fulfilled' && r.value.length && raw.length < n) raw.push(r.value[rnd(r.value.length)]);
    }
  } else raw = shuffle(await itemImages()).slice(0, n);
  if (raw.length < n) throw new Error('Pas assez d\'images');
  return raw.map(x => (id === 'geo'
    ? { pub: { img: x.img, sec: 35 }, priv: { lat: x.lat, lon: x.lon, credit: x.credit, page: x.page } }
    : { pub: { img: x.img, fx: 0.25 + Math.random() * 0.5, fy: 0.25 + Math.random() * 0.5, dur: 18000 }, priv: { a: x.a, label: x.label, credit: x.credit || 'Wikipédia', page: x.page } }));
}

// Au démarrage, on prépare un stock de photos (4 recherches à la fois) pour que les parties démarrent vite
async function warmUp() {
  if (MOCK) return;
  const t0 = Date.now(); let ok = 0;
  const queue = shuffle(PLACES);
  const worker = async () => { while (queue.length) { const p = queue.pop(); try { if ((await geoPhotos(p)).length) ok++; } catch (e) { /* on ignore */ } } };
  await Promise.all([worker(), worker(), worker(), worker()]);
  try { await itemImages(); } catch (e) { /* on ignore */ }
  console.log(`Images prêtes : ${ok}/${PLACES.length} lieux, ${itemCache ? itemCache.length : 0} sujets (${Math.round((Date.now() - t0) / 1000)} s)`);
}
setTimeout(warmUp, 2000);

module.exports = { prepare, MOCK };
