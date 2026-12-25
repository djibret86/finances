# Gestionnaire Financier (PWA)

Application en un seul fichier (`index.html`) + service worker (`sw.js`), publiée sur GitHub Pages.

## Avant toute mise en ligne
1. Incrémenter la version aux DEUX endroits : `APP_VERSION` dans `index.html` et `CACHE` dans `sw.js`.
2. Lancer le contrôleur interne et ne publier que s'il est entièrement vert :
   - `node controle/verifier.mjs --base origin/main`
   - `cd controle && npm ci && node tester-navigateur.mjs && node tester-calculs.mjs && node tester-enregistrement.mjs && node tester-drive.mjs`
   - Une règle de calcul modifiée (saisie, dates, catégories, budgets) = un cas à ajouter ou à ajuster dans `controle/tester-calculs.mjs`.
   - Un nouveau chemin d'enregistrement ou d'import = un cas à ajouter dans `controle/tester-enregistrement.mjs` (aucun message de réussite si l'écriture échoue).
   - Le script Google de la sauvegarde Drive (`#drive-script` dans `index.html`) est COPIÉ par l'utilisateur dans son compte : le modifier l'oblige à le réinstaller. À éviter, et à dire clairement si c'est nécessaire.
3. Sur GitHub, le workflow « Contrôle et mise en ligne » refait ces contrôles et bloque la publication en cas d'erreur.
