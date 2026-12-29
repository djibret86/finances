/* Sert index.html en http pour les tests, comme le vrai site.
   Ne pas revenir à file:// : quand un test pré-remplit localStorage par addInitScript,
   Chromium perd parfois tout le stockage au rechargement (13 fois sur 110 sous charge,
   0 sur 225 en http). Ce défaut n'existe que dans les tests. */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

export async function servir(racine) {
  const serveur = http.createServer((q, r) => {
    if (new URL(q.url, 'http://x').pathname !== '/index.html') { r.statusCode = 404; return r.end(); }
    r.setHeader('content-type', 'text/html; charset=utf-8');
    r.end(fs.readFileSync(path.join(racine, 'index.html')));
  });
  await new Promise(ok => serveur.listen(0, '127.0.0.1', ok));
  serveur.unref();
  return `http://127.0.0.1:${serveur.address().port}/index.html`;
}
