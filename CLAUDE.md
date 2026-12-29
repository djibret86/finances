# Gestionnaire Financier (PWA)

Application en un seul fichier (`index.html`) + service worker (`sw.js`), publiée sur GitHub Pages.

## Avant toute mise en ligne
1. Incrémenter la version aux DEUX endroits : `APP_VERSION` dans `index.html` et `CACHE` dans `sw.js`.
2. Lancer le contrôleur interne et ne publier que s'il est entièrement vert :
   - `node controle/verifier.mjs --base origin/main`
   - `cd controle && npm ci && node tester-navigateur.mjs && node tester-calculs.mjs && node tester-enregistrement.mjs`
   - Une règle de calcul modifiée (saisie, dates, catégories, budgets) = un cas à ajouter ou à ajuster dans `controle/tester-calculs.mjs`.
   - Un nouveau chemin d'enregistrement ou d'import = un cas à ajouter dans `controle/tester-enregistrement.mjs` (aucun message de réussite si l'écriture échoue).
   - La sauvegarde partagée est en `.txt` : Chrome Android refuse de partager un `.json`. Ne pas revenir en arrière.
   - Pas d'installation technique demandée à l'utilisateur (script Google essayé en v25, jugé trop compliqué, retiré).
3. Sur GitHub, le workflow « Contrôle et mise en ligne » refait ces contrôles et bloque la publication en cas d'erreur.
