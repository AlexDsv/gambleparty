# Duel Fiesta en ligne

Un jeu de duels entre potes, chacun chez soi. Un joueur crée un salon et envoie le lien. À chaque manche, deux joueurs s'affrontent dans un mini-jeu pendant que les autres parient sur le vainqueur (ou choisissent leur camp).

## Lancer en local

Il faut Node.js 18 ou plus récent.

```bash
npm install
npm start
```

Ouvre http://localhost:3000. Pour tester seul, ouvre plusieurs fenêtres de navigation privée : chacune compte comme un joueur.

Tes potes sur le même Wi-Fi peuvent aussi rejoindre avec l'adresse IP locale de ton PC, par exemple `http://192.168.1.20:3000`.

## Mettre en ligne gratuitement (Render)

1. Crée un dépôt GitHub et pousse-y ce dossier (sans `node_modules`).
2. Sur https://render.com, crée un compte, puis choisis **New → Web Service** et sélectionne ton dépôt.
3. Réglages :
   - Runtime : Node
   - Build command : `npm install`
   - Start command : `npm start`
   - Instance type : Free
4. Clique sur **Create Web Service**. Au bout de quelques minutes, tu obtiens une adresse en `https://…onrender.com` à partager.

Sur l'offre gratuite, le serveur s'endort après 15 minutes sans visite : la première connexion peut alors prendre environ 30 secondes. Les salons sont gardés en mémoire, donc un redémarrage du serveur les efface.

Railway, Fly.io ou un petit VPS marchent aussi : n'importe quel hébergeur Node qui accepte les WebSockets. Le port est lu dans la variable `PORT`.

## Fichiers

| Fichier | Rôle |
|---|---|
| `server.js` | Salons, déroulé des manches, paris, camps, équipes, reconnexion |
| `games.js` | Les 12 mini-jeux : consignes, arbitrage, points |
| `public/index.html` | Page unique |
| `public/app.js` | Affichage de chaque écran et saisie des joueurs |
| `public/style.css` | Le style |

## Comment c'est arbitré

Le serveur décide de tout : qui s'affronte, quel mini-jeu, qui marque. Les temps de réaction sont mesurés par le navigateur de chaque joueur, à partir du moment où la consigne apparaît chez lui : un joueur avec une connexion lente n'est pas désavantagé. La contrepartie, c'est qu'un petit malin qui ouvre les outils de développement pourrait tricher sur son temps. Entre potes, ça suffit.

## Ajouter un mini-jeu

1. Dans `games.js`, ajoute une entrée à `GAMES` avec `name`, `cat`, `rules`, `target` (points pour gagner), `maxRounds`, puis :
   - `prompt(r)` : renvoie `{ pub, priv }`. `pub` est envoyé aux joueurs, `priv` reste sur le serveur.
   - `timeout(pub, priv)` : durée maximale de la manche, en millisecondes.
   - `score(pub, priv, subs)` : `subs` contient les deux réponses. Renvoie `{ pts: [0|1, 0|1], info }`.
2. Dans `public/app.js`, ajoute une entrée du même nom à `CG` :
   - `prompt(arene, pub)` : affiche la consigne et appelle `dsend({...})` avec la réponse du joueur.
   - `round(arene, info)` : affiche le résultat et renvoie une ligne de texte par joueur.
