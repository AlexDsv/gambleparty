# Gamble Party

Des duels éclair entre potes, chacun chez soi. Un joueur crée un salon et envoie le lien. À chaque manche, deux joueurs s'affrontent dans un mini-jeu pendant que les autres misent leurs jetons sur le vainqueur.

## Les 41 mini-jeux

| Famille | Jeux |
|---|---|
| Vitesse | Feu vert, Le Chapardeur, Tir à la corde, Chasse aux cibles, Tape-taupe, Dactylo, Dégaine !, Flèches folles, Jeu des différences |
| Sang-froid | La Bombe, Le Grand Bluff, Le Dé maudit, Chifoumi, Tirs au but, Bataille de jetons |
| Cerveau | Calcul éclair, L'intrus, Couleur piège, Bug de mémoire, Mémoire des chiffres, Ordre des nombres, Anagramme, Suite logique, Drapeaux, Estimations, Calcul en cascade |
| Adresse | Le Chrono, Avion en papier, Tir à la cible, La Tour, Coup d'œil, Pile au centre, Cercle parfait, Fil électrique, Le Métronome |
| Créatif | Duel de dessin, Mime en emojis |
| Images | Où est-ce ?, Zoom extrême, Image floue, Pixels |

Les jeux créatifs se départagent au vote des spectateurs, sur des créations anonymes : vote pour le meilleur dessin (Duel de dessin) ou devinette du titre mimé (Mime en emojis). Ils ne sont tirés que s'il y a au moins un spectateur.

### Jeux d'images

- **Où est-ce ?** utilise de vraies photos géolocalisées de Wikimedia Commons (licences libres), prises au hasard autour d'environ 85 lieux du monde. La réponse est la position de la photo elle-même. La carte est servie par Leaflet avec le fond sombre de CARTO.
- **Zoom extrême, Image floue et Pixels** utilisent l'image principale d'articles Wikipédia sur des personnalités et des personnages connus : stars du ciné, de la musique et du sport, personnages de films, séries, dessins animés et jeux vidéo (liste `ITEMS` dans `images.js`, environ 160 sujets). Les réponses tapées tolèrent les fautes de frappe.
- Le serveur télécharge les images dès que le jeu est tiré. S'il n'y arrive pas, il remplace le duel par un autre jeu au lieu de bloquer la partie.
- Le crédit de chaque image (auteur et licence, ou article Wikipédia) s'affiche à la révélation.
- Pour tester sans Internet : `GP_IMAGE_MOCK=1 npm start` génère des images factices.

## Modes

- **Paris** : 12 jetons chacun. Le mini-jeu du duel est tiré et affiché avant les paris. Les spectateurs misent de 1 à 3 jetons, la cote bouge selon les mises et c'est la cote à la fermeture des paris qui compte, la même pour tout le monde. Pendant le duel, les spectateurs voient en direct l'écran des deux joueurs (sauf pour les jeux à choix secret). Le plus riche à la fin gagne.
- **Équipes** : deux équipes. Le mini-jeu est révélé d'abord, puis chaque équipe envoie son champion.

Avant chaque duel, les règles du mini-jeu s'affichent. Le duel ne démarre que quand tout le monde a cliqué « Je suis prêt ». L'hôte peut aussi lancer sans attendre, et le départ se fait automatiquement au bout de 2 minutes. Pendant ce temps, chacun peut essayer le jeu contre un bot.

## Atelier

L'atelier est caché par défaut. Pour l'afficher sur un appareil, ouvrir une fois le site avec `?atelier` à la fin de l'adresse (exemple : `https://mon-site.onrender.com/?atelier`) ; c'est ensuite mémorisé sur cet appareil. `?atelier=non` le cache à nouveau.

Une fois affiché, depuis l'accueil ou le salon, l'atelier permet de jouer chaque mini-jeu contre un bot, sans lancer de partie. Pour chaque jeu, on peut le noter « à garder », « à améliorer » ou « à enlever » et écrire une remarque. « Copier mon récap » copie l'ensemble des avis, pour les partager facilement.

## Lancer en local

Il faut Node.js 18 ou plus récent.

```bash
npm install
npm start
```

Ouvre http://localhost:3000. Pour tester seul, ouvre plusieurs fenêtres de navigation privée : chacune compte comme un joueur.

## Mettre en ligne gratuitement (Render)

1. Sur https://render.com, choisis **New → Web Service** et sélectionne ce dépôt.
2. Réglages : Runtime Node, Build command `npm install`, Start command `npm start`, Instance type Free.
3. À chaque push sur `main`, Render redéploie automatiquement.

Sur l'offre gratuite, le serveur s'endort après 15 minutes sans visite : la première connexion peut alors prendre environ 30 secondes. Les salons sont gardés en mémoire, donc un redémarrage du serveur les efface.

## Fichiers

| Fichier | Rôle |
|---|---|
| `images.js` | Récupération des images (Wikimedia Commons, Wikipédia), cache, images factices de test |
| `server.js` | Salons, déroulé des manches, paris, équipes, attente des joueurs prêts, reconnexion |
| `shared/games.js` | Les 41 mini-jeux : consignes, arbitrage, points, et le bot d'entraînement. Utilisé à la fois par le serveur et par le navigateur |
| `public/index.html` | Page unique |
| `public/app.js` | Écrans, scènes animées des mini-jeux, atelier, moteur local contre le bot |
| `public/style.css` | Le style (thème sombre violet) |

## Comment c'est arbitré

En partie, le serveur décide de tout : qui s'affronte, quel mini-jeu, qui marque. Les temps de réaction sont mesurés par le navigateur de chaque joueur à partir du moment où la consigne apparaît chez lui : une connexion lente ne désavantage personne. La contrepartie, c'est qu'un petit malin qui ouvre les outils de développement pourrait tricher sur son temps. Entre potes, ça suffit.

L'atelier et l'essai des règles utilisent le même fichier `shared/games.js`, joué en local contre un bot : les règles sont donc identiques à celles d'une vraie partie.

## Ajouter un mini-jeu

1. Dans `shared/games.js`, ajoute une entrée à `GAMES` avec `name`, `cat`, `rules`, `target` (points pour gagner) et `maxRounds`, puis :
   - `prompt(r)` : renvoie `{ pub, priv }`. `pub` est envoyé aux joueurs, `priv` reste sur le serveur.
   - `timeout(pub, priv)` : durée maximale de la manche, en millisecondes.
   - `score(pub, priv, subs)` : `subs` contient les deux réponses. Renvoie `{ pts: [0|1, 0|1], info }`.
   - `bot(pub, priv)` : renvoie `{ delay, data }`, la réponse du bot d'entraînement.
   - `secret(pub, priv)` (facultatif) : renvoie `[infoA, infoB]`, envoyée uniquement au duelliste concerné (titre du Mime).
   - `events(pub, priv)` (facultatif) : liste de `{ at, type, data }` envoyés pendant la manche (explosion de la bombe, lancers du dé…).
2. Dans `public/app.js`, ajoute une entrée du même nom à `CG` :
   - `prompt(arene, pub)` : dessine la scène et appelle `dsend({...})` avec la réponse du joueur.
   - `round(arene, info)` : affiche le résultat et renvoie une ligne de texte par joueur.
