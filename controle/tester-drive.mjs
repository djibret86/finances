/* Contrôleur interne — vérifie la SAUVEGARDE GOOGLE DRIVE (v25).
   Le vrai script Google (texte #drive-script de index.html, tel que l'app le copie)
   tourne ici face à un Drive simulé en mémoire. On vérifie l'envoi automatique, les
   coupures, les conflits entre appareils, l'historique et la restauration complète.
   Ce test ne remplace pas un essai avec un vrai compte Google.
   Lancement : node controle/tester-drive.mjs   (nécessite le paquet playwright) */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { servir } from './serveur-local.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const URL_APP = await servir(RACINE);
const URL_SCRIPT = 'https://script.google.com/macros/s/AKfycbTest_123-x/exec';
const lancement = { headless: true };
if (fs.existsSync('/opt/pw-browsers/chromium')) lancement.executablePath = '/opt/pw-browsers/chromium';
const navigateur = await chromium.launch(lancement).catch(() => chromium.launch({ headless: true }));

const resultats = [], erreursJS = [];
const ok = (nom, obtenu, attendu) => resultats.push([nom, obtenu, attendu]);

/* Un compte Google simulé : juste ce que le script utilise. */
function faireGoogle() {
  const g = { fichiers: [], props: {}, mode: 'ok', appels: [], horloge: Date.UTC(2026, 11, 26, 9, 0, 0), dossiers: 0, script: null };
  const fichier = (nom, contenu, date) => {
    const f = { nom, contenu, date, corbeille: false, desc: '' };
    return Object.assign(f, { getName: () => f.nom, getDescription: () => f.desc, setDescription: d => { f.desc = d; }, isTrashed: () => f.corbeille,
      setTrashed: b => { f.corbeille = b; }, getDateCreated: () => new Date(f.date), getBlob: () => ({ getDataAsString: () => f.contenu }) });
  };
  g.ajouter = (nom, contenu, date) => { const f = fichier(nom, contenu, date); g.fichiers.push(f); return f; };
  const dossier = { getId: () => 'D1', isTrashed: () => false, createFile: (n, c) => g.ajouter(n, c, g.horloge),
    getFiles: () => { const l = g.fichiers.slice(); let i = 0; return { hasNext: () => i < l.length, next: () => l[i++] }; } };
  class Horloge extends Date { constructor(...a) { a.length ? super(...a) : super(g.horloge += 1000); } }
  g.installer = code => {
    g.script = vm.createContext({ Date: Horloge, JSON, String, Array,
      DriveApp: { getFolderById: () => dossier, createFolder: () => { g.dossiers++; return dossier; } },
      PropertiesService: { getScriptProperties: () => ({ getProperty: k => g.props[k] ?? null, setProperty: (k, v) => { g.props[k] = v; } }) },
      LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
      ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ t, setMimeType() { return this; } }) } });
    vm.runInContext(code, g.script);
  };
  g.post = corps => {
    if (!g.script) return JSON.stringify({ ok: false, erreur: 'non installe' });
    g.script.__e = { postData: { contents: corps } }; return vm.runInContext('doPost(__e).t', g.script); };
  g.vivants = () => g.fichiers.filter(f => !f.corbeille);
  return g;
}

const E = (n, debut = 1) => Array.from({ length: n }, (_, i) => ({ id: 1760000000000000 + debut + i, date: '2026-12-20', type: i ? 'depense' : 'gain', cat: i ? 'Transport' : 'Salaire', amount: i ? 1000 : 500000, desc: i ? 'Taxi ' + (debut + i) : 'Salaire' }));
async function ouvrir(google, donnees = {}) {
  const contexte = await navigateur.newContext({ serviceWorkers: 'block', locale: 'fr-FR', timezoneId: 'Africa/Abidjan', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await contexte.newPage();
  page.on('pageerror', e => erreursJS.push(e.message));
  await page.route('https://script.google.com/**', async route => {
    const corps = route.request().postData();
    google.appels.push(JSON.parse(corps));
    if (google.mode === 'coupe') return route.abort('internetdisconnected');
    const rep = google.mode === 'refus' ? '<html>Connexion requise</html>' : google.post(corps);
    if (google.mode === 'reponse-perdue') return route.abort('connectionreset');
    if (google.mode === 'lent') await new Promise(r => setTimeout(r, 500));
    return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: rep });
  });
  await page.addInitScript(d => { if (!localStorage.getItem('__seme')) { for (const k in d) localStorage.setItem(k, JSON.stringify(d[k])); localStorage.setItem('__seme', '1'); } }, donnees);
  await page.goto(URL_APP); await page.waitForTimeout(400);
  await page.evaluate(() => { DRIVE_DELAI = 150; DRIVE_ATTENTES = [400, 400, 400]; goNav('plus'); });
  return { page, contexte };
}
const activer = async (page, adresse = URL_SCRIPT) => { await page.fill('#drive-url', adresse); await page.evaluate(() => { activerDrive(); }); await page.waitForTimeout(500); };
const etat = page => page.evaluate(() => JSON.parse(localStorage.getItem('budget_drive')));
const modal = page => page.evaluate(() => document.getElementById('app-modal').style.display === 'flex' ? document.getElementById('modal-text').innerText : '');
const saisir = async (page, t) => { await page.evaluate(x => { goNav('accueil'); document.getElementById('quick-input').value = x; saveQuick(); }, t); };
const contenu = f => JSON.parse(f.contenu);

async function scenarioPrincipal() {
  const g = faireGoogle();
  const { page, contexte } = await ouvrir(g, { budget_entries: E(3), budget_notes: [{ id: 7, date: '2026-12-20', text: 'Rembourser Koffi' }], budget_targets: { Transport: 20000 },
    budget_checkpoints: [{ date: '2026-12-19', real: 50000, mark: 1759000000000000, ecart: null, recorded: false }], budget_pro_names: { doudou: 1 } });
  ok('Avant activation : aucun envoi', g.appels.length, 0);
  const script = await page.evaluate(() => scriptDrive());
  const cle = (await etat(page)).cle;
  ok('Clé secrète tirée au sort, présente une fois dans le script copié', [/^[0-9a-f]{48}$/.test(cle), script.split(cle).length - 1, script.includes('__CLE__')], [true, 1, false]);
  await page.reload(); await page.waitForTimeout(300); await page.evaluate(() => { DRIVE_DELAI = 150; DRIVE_ATTENTES = [400, 400, 400]; goNav('plus'); });
  ok('Même clé après rechargement (script déjà copié toujours valable)', (await etat(page)).cle, cle);
  g.installer(script);
  ok('Page du script : confirme l\'installation sans donner la clé', [/bien installe/.test(vm.runInContext('doGet().t', g.script)), vm.runInContext('doGet().t', g.script).includes(cle)], [true, false]);
  ok('Sans la bonne clé : refus', JSON.parse(g.post(JSON.stringify({ cle: 'x', action: 'liste' }))), { ok: false, erreur: 'cle' });

  await activer(page, 'http://exemple.com/exec');
  ok('Adresse étrangère refusée, rien envoyé', [/non reconnue/.test(await page.textContent('#drive-msg')), g.appels.length], [true, 0]);
  g.mode = 'refus'; await activer(page);
  ok('Accès mal réglé : expliqué, pas activé', [/Tout le monde/.test(await page.textContent('#drive-msg')), !!(await etat(page)).actif], [true, false]);
  g.mode = 'ok'; await activer(page);
  ok('Activation : première sauvegarde faite', [g.vivants().length, /active/.test(await page.textContent('#drive-msg'))], [1, true]);
  const c = contenu(g.vivants()[0]);
  ok('Contenu complet : entrées, notes, budgets, pointages, noms Pro', [c.entries.length, c.notes.length, c.budgets.Transport, c.checkpoints.length, c.proNames.doudou], [3, 1, 20000, 1, 1]);
  ok('La clé n\'est jamais dans la sauvegarde', g.vivants()[0].contenu.includes(cle), false);
  ok('Date et heure de la dernière sauvegarde affichées', /Dernière sauvegarde réussie : 26\/12\/2026 à 09:00 · 3 entrée/.test(await page.textContent('#drive-body')), true);

  await saisir(page, 'Taxi -2000'); await page.waitForTimeout(500);
  ok('Une saisie : envoyée toute seule', [g.vivants().length, contenu(g.vivants()[1]).entries.length], [2, 4]);
  await page.evaluate(() => envoyerDrive()); await page.waitForTimeout(100);
  ok('Rien de changé : pas d\'envoi inutile', g.vivants().length, 2);

  // Coupure de réseau
  g.mode = 'coupe'; await saisir(page, 'Pain -500'); await page.waitForTimeout(300);
  await page.evaluate(() => goNav('plus'));
  ok('Réseau coupé : saisie gardée, échec affiché, pas de fausse réussite', [await page.evaluate(() => entries.length), /échoué/.test(await page.textContent('#drive-body')), g.vivants().length], [5, true, 2]);
  g.mode = 'ok'; await page.waitForTimeout(700);
  ok('Réseau revenu : renvoyé tout seul', [contenu(g.vivants().at(-1)).entries.length, /✓ Active/.test(await page.textContent('#drive-body'))], [5, true]);

  // Réponse perdue : Google a enregistré, l'appareil ne le sait pas
  g.mode = 'reponse-perdue'; await saisir(page, 'Pain -600'); await page.waitForTimeout(300);
  g.mode = 'ok'; await page.waitForTimeout(700);
  ok('Réponse perdue : l\'essai suivant passe, sans faux conflit', [(await etat(page)).conflit ?? null, contenu(g.vivants().at(-1)).entries.length], [null, 6]);

  // Saisie pendant un envoi lent
  g.mode = 'lent'; await saisir(page, 'Pain -700'); await page.waitForTimeout(300); await saisir(page, 'Pain -800'); await page.waitForTimeout(1700);
  g.mode = 'ok';
  ok('Saisie pendant un envoi : rien d\'oublié', contenu(g.vivants().at(-1)).entries.length, 8);

  // Restauration : l'état actuel est mis à l'abri d'abord
  const ancien = g.vivants()[0].nom;
  await page.evaluate(() => { goNav('plus'); clearEntriesOnly(); }); await page.waitForTimeout(100); await page.click('#modal-ok'); await page.waitForTimeout(500);
  ok('Tout effacé sur l\'appareil : Drive n\'est pas écrasé par du vide', contenu(g.vivants().at(-1)).entries.length, 8);
  await page.evaluate(() => voirDrive()); await page.waitForTimeout(200);
  ok('Historique affiché, le plus récent d\'abord', /8 entrée/.test(await page.textContent('#drive-liste .entry-item')), true);
  await page.evaluate(() => { restaurerDrive(0); }); await page.waitForTimeout(300); await page.click('#modal-ok'); await page.waitForTimeout(500);
  ok('Restauration : 8 entrées, notes et budgets revenus, enregistrés sur l\'appareil', await page.evaluate(() => [JSON.parse(localStorage.getItem('budget_entries')).length, notes.length, budgets.Transport]), [8, 1, 20000]);
  await saisir(page, 'Pain -900'); await page.waitForTimeout(400);
  const avant = g.vivants().length;
  await page.evaluate(() => { drive.sig = 'x'; saveDrive(); goNav('plus'); });
  await page.evaluate(n => { restaurerNom(n); }, ancien); await page.waitForTimeout(400);
  ok('Avant de remplacer : version actuelle mise à l\'abri', [g.vivants().length, contenu(g.vivants().at(-1)).entries.length], [avant + 1, 9]);
  ok('Avant de remplacer : confirmation avec Annuler', [/3 entrée/.test(await modal(page)), await page.locator('#modal-cancel').innerText()], [true, 'Annuler']);
  await page.click('#modal-cancel'); await page.waitForTimeout(200);
  ok('Annuler : rien n\'a changé', await page.evaluate(() => entries.length), 9);
  g.mode = 'coupe';
  await page.evaluate(n => restaurerNom(n), ancien);
  ok('Restauration sans réseau : refusée, données intactes', [/Échec/.test(await page.textContent('#drive-msg')), await page.evaluate(() => entries.length)], [true, 9]);
  g.mode = 'ok';

  ok('Clé absente de l\'export fichier', (await page.evaluate(() => backupBlob().text())).includes(cle), false);
  await page.evaluate(() => { goNav('plus'); desactiverDrive(); }); await page.click('#modal-ok'); await page.waitForTimeout(200);
  const n = g.appels.length; await saisir(page, 'Pain -100'); await page.waitForTimeout(400);
  ok('Arrêt : plus aucun envoi', g.appels.length, n);
  await contexte.close();
}

async function scenarioConflit() {
  const g = faireGoogle();
  const a = await ouvrir(g, { budget_entries: E(5) });
  g.installer(await a.page.evaluate(() => scriptDrive())); await activer(a.page);
  const code = await a.page.evaluate(() => drive.url + '#' + drive.cle);
  // Ordinateur vide : relié avec le code, ne doit rien écraser
  const vide = await ouvrir(g); await activer(vide.page, code);
  ok('Appareil vide relié : n\'écrase rien', [g.vivants().length, (await etat(vide.page)).actif], [1, true]);
  await vide.contexte.close();
  // Second appareil avec d'autres données
  const b = await ouvrir(g, { budget_entries: E(2, 100) }); await activer(b.page, code);
  ok('Second appareil : conflit signalé, rien écrasé', [/Deux versions/.test(await modal(b.page)), g.vivants().length], [true, 1]);
  ok('Conflit : les deux versions sont décrites', [/5 entrée/.test(await modal(b.page)), /Ici : 2 entrée/.test(await modal(b.page))], [true, true]);
  await b.page.click('#modal-cancel'); await saisir(b.page, 'Taxi -1'); await b.page.waitForTimeout(400);
  ok('Plus tard : envois en pause, bandeau sur l\'Accueil', [g.vivants().length, await b.page.locator('#drive-conflit').isVisible()], [1, true]);
  await b.page.click('#drive-conflit'); await b.page.click('#modal-alt'); await b.page.waitForTimeout(500);
  ok('Prendre Drive : les données d\'ici sont d\'abord mises à l\'abri', [g.vivants().length, contenu(g.vivants()[1]).entries.length], [2, 3]);
  await b.page.click('#modal-ok'); await b.page.waitForTimeout(700);
  ok('Prendre Drive : 5 entrées ici, conflit levé', [await b.page.evaluate(() => entries.length), (await etat(b.page)).conflit ?? null], [5, null]);
  // Le premier appareil revient avec une saisie : conflit, il garde la sienne
  await saisir(a.page, 'Taxi -3'); await a.page.waitForTimeout(500);
  ok('Premier appareil : conflit détecté à son tour', !!(await etat(a.page)).conflit, true);
  await a.page.evaluate(() => { resoudreConflit(); }); await a.page.click('#modal-ok'); await a.page.waitForTimeout(400);
  ok('Garder cet appareil : envoyé, conflit levé, anciennes versions gardées', [contenu(g.vivants().at(-1)).entries.length, (await etat(a.page)).conflit ?? null, g.vivants().length >= 3], [6, null, true]);
  await a.contexte.close(); await b.contexte.close();
  // Écran « Plus » affiché avant la fin du démarrage : la liaison doit survivre
  const c = await ouvrir(faireGoogle(), { budget_entries: E(1), budget_drive: { cle: 'c'.repeat(48), url: URL_SCRIPT, actif: true, bases: [] } });
  await c.page.route('**/index.html?tot', r => r.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(RACINE, 'index.html'), 'utf8').replace('\nload().then(', '\nrenderDrive();\nload().then(') }));
  await c.page.goto(URL_APP + '?tot'); await c.page.waitForTimeout(300);
  ok('Affichage avant la fin du démarrage : clé et liaison gardées', [(await etat(c.page)).cle, (await etat(c.page)).actif], ['c'.repeat(48), true]);
  await c.contexte.close();
}

function scenarioRangement() {
  const g = faireGoogle();
  const html = fs.readFileSync(path.join(RACINE, 'index.html'), 'utf8');
  g.installer(html.match(/id="drive-script">([\s\S]*?)<\/script>/)[1].replace('__CLE__', 'k'));
  let rev = null; const debut = Date.UTC(2026, 8, 1, 8);
  for (let j = 0; j < 80; j++) for (let k = 0; k < 3; k++) {
    g.horloge = debut + j * 86400000 + k * 3600000;
    const r = 'r' + j + '-' + k; g.post(JSON.stringify({ cle: 'k', action: 'envoyer', rev: r, bases: [rev], donnees: { entries: [{ id: 1 }] } })); rev = r;
  }
  for (let k = 0; k < 15; k++) { g.horloge += 60000; const r = 'z' + k; g.post(JSON.stringify({ cle: 'k', action: 'envoyer', rev: r, bases: [rev], donnees: { entries: [{ id: 1 }] } })); rev = r; }
  const jours = {}; g.vivants().forEach(f => { const j = f.nom.slice(9, 19); jours[j] = (jours[j] || 0) + 1; });
  const cles = Object.keys(jours).sort();
  ok('Historique : 60 jours gardés, 1 par jour passé, 10 pour le dernier jour', [cles.length, new Set(cles.slice(0, -1).map(j => jours[j])).size, jours[cles[0]], jours[cles.at(-1)]], [60, 1, 1, 10]);
  ok('Un fichier étranger n\'est jamais touché ni lisible', (() => { const f = g.ajouter('impots.json', '{}', g.horloge); g.post(JSON.stringify({ cle: 'k', action: 'envoyer', rev: 'q', bases: [rev], donnees: { entries: [{ id: 1 }] } }));
    return [f.corbeille, JSON.parse(g.post(JSON.stringify({ cle: 'k', action: 'lire', nom: 'impots.json' }))).erreur]; })(), [false, 'introuvable']);
  ok('Sauvegarde vide refusée par le script', JSON.parse(g.post(JSON.stringify({ cle: 'k', action: 'envoyer', rev: 'v', force: true, donnees: { entries: [] } }))).ok, false);
}

try { scenarioRangement(); await Promise.all([scenarioPrincipal(), scenarioConflit()]); }
catch (e) { ok('Déroulé du test', String(e.message).slice(0, 300), 'sans interruption'); }
finally { await navigateur.close(); }

ok('Aucune erreur JavaScript', [...new Set(erreursJS)], []);
let echecs = 0;
for (const [nom, obtenu, attendu] of resultats) {
  const bon = JSON.stringify(obtenu) === JSON.stringify(attendu);
  if (!bon) echecs++;
  console.log(`  ${bon ? '✔' : '✘'} ${nom}${bon ? '' : ` — obtenu ${JSON.stringify(obtenu)}, attendu ${JSON.stringify(attendu)}`}`);
}
console.log(`\nRésultat : ${resultats.length - echecs}/${resultats.length} contrôles de sauvegarde Drive justes`);
if (echecs) { console.log('→ Sauvegarde Drive : ÉCHEC.'); process.exit(1); }
console.log('→ Sauvegarde Drive OK.');
