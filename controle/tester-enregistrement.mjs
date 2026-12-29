/* Contrôleur interne — vérifie l'ENREGISTREMENT des données (v23).
   Simule une mémoire pleine (chaque écriture « budget_ » échoue) et contrôle, pour
   chaque chemin d'enregistrement, qu'aucun message de réussite n'apparaît, que
   l'opération n'est montrée nulle part et que les données du téléphone sont intactes.
   Vérifie aussi l'import des sauvegardes (noms « Pro », tout ou rien), les étiquettes
   des champs et la conservation des données d'une v22.
   Écran de téléphone (390 × 844), horloge figée au 20/10/2026.
   Lancement : node controle/tester-enregistrement.mjs   (nécessite le paquet playwright) */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { servir } from './serveur-local.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const URL_APP = await servir(RACINE);
const lancement = { headless: true };
if (fs.existsSync('/opt/pw-browsers/chromium')) lancement.executablePath = '/opt/pw-browsers/chromium';
const navigateur = await chromium.launch(lancement).catch(() => chromium.launch({ headless: true }));

/* Données d'une v22 : comptes, transferts, pointages, noms Pro, notes. */
const DONNEES = {
  budget_entries: [
    { id: 1760000000000001, date: '2026-10-18', type: 'gain', cat: 'Salaire', amount: 600000, desc: 'Salaire', acc: 'banque' },
    { id: 1760000000000002, date: '2026-10-19', type: 'depense', cat: 'Transport', amount: 2000, desc: 'Taxi', acc: 'wave1' },
    { id: 1760000000000003, date: '2026-10-19', type: 'depense', cat: 'Alimentation', amount: 4300, desc: 'Maquis', acc: 'wave2' },
    { id: 1760000000000004, date: '2026-09-05', type: 'depense', cat: 'Loyer', amount: 150000, desc: 'Loyer', acc: 'banque' },
  ],
  budget_planned: [{ id: 1760000000000010, date: '2026-11-05', type: 'depense', cat: 'Loyer', amount: 150000, desc: 'Loyer' }],
  budget_targets: { Alimentation: 60000 },
  budget_pro_names: { doudou: 1, 'saveur royale': 1 },
  budget_notes: [{ id: 1760000000000020, date: '2026-10-19', text: 'Penser au loyer' }],
  budget_transfers: [{ id: 1760000000000030, date: '2026-10-19', from: 'wave2', to: 'cash', amount: 3000, desc: '' }],
  budget_checkpoints: [{ date: '2026-10-01', real: 50000, mark: 1759000000000000, ecart: 0, recorded: false }],
};
const SEED = `(() => {
  if (!localStorage.getItem('__seme')) {
    const D = ${JSON.stringify(DONNEES)};
    for (const k in D) localStorage.setItem(k, JSON.stringify(D[k]));
    localStorage.setItem('budget_mode', 'lite');
    localStorage.setItem('__seme', '1');
  }
  const o = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    const erreur = () => { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; return e; };
    if (this === localStorage && String(k).indexOf('budget_') === 0) {
      // Mode « plein » : toute écriture échoue. Mode « quota » : vraie limite de place.
      if (localStorage.getItem('__plein') === '1') throw erreur();
      const q = Number(localStorage.getItem('__quota') || 0);
      if (q) {
        let total = 0;
        for (let i = 0; i < localStorage.length; i++) { const c = localStorage.key(i); if (c !== k && c.indexOf('budget_') === 0) total += localStorage.getItem(c).length; }
        if (total + String(v).length > q) throw erreur();
      }
    }
    return o.call(this, k, v);
  };
})();`;

const resultats = [];
const erreursJS = [];
const ok = (nom, obtenu, attendu) => resultats.push([nom, obtenu, attendu]);

async function ouvrir() {
  const contexte = await navigateur.newContext({ serviceWorkers: 'block', locale: 'fr-FR', timezoneId: 'Africa/Abidjan', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await contexte.newPage();
  await page.clock.setFixedTime(new Date('2026-10-20T10:00:00Z'));
  page.on('pageerror', e => erreursJS.push(e.message));
  await page.addInitScript(SEED);
  await page.goto(URL_APP, { waitUntil: 'load' });
  await page.waitForTimeout(500);
  return { page, contexte };
}
const plein = (page, oui) => page.evaluate(o => localStorage.setItem('__plein', o ? '1' : '0'), oui);
const stocke = (page, cle = 'budget_entries') => page.evaluate(c => localStorage.getItem(c), cle);
/* Même contenu, quel que soit l'ordre des lignes ou des champs. */
const trier = o => Object.keys(o).sort().reduce((a, k) => (a[k] = o[k], a), {});
const canon = v => Array.isArray(v) ? JSON.stringify(v.map(trier).sort((a, b) => a.id - b.id)) : JSON.stringify(trier(v || {}));
const memoireEgaleDisque = (page, cle = 'budget_entries', variable = 'entries') =>
  page.evaluate(([c, v]) => [JSON.stringify(window.eval(v)), localStorage.getItem(c)], [cle, variable])
    .then(([m, d]) => canon(JSON.parse(m)) === canon(JSON.parse(d)));
const confirmer = async page => { await page.waitForTimeout(150); if (await page.locator('#app-modal').isVisible()) await page.click('#modal-ok'); await page.waitForTimeout(250); };
const texteModal = page => page.evaluate(() => document.getElementById('app-modal').style.display === 'flex' ? document.getElementById('modal-text').innerText : '');
const REUSSITE = /✓|enregistrée\(s\)|supprimée\(s\)|effacées|ajoutée\(s\)|Restauré|annulée/;

/* Un chemin d'enregistrement avec mémoire pleine : prépare, agit, puis vérifie. */
async function cheminEchoue(nom, { prep, action, msgId }) {
  const { page, contexte } = await ouvrir();
  if (prep) await prep(page);
  const avantDisque = await stocke(page);
  await plein(page, true);
  await action(page);
  await page.waitForTimeout(300);
  const msg = msgId ? await page.evaluate(id => document.getElementById(id).textContent, msgId) : await texteModal(page);
  const disque = await stocke(page);
  ok(`${nom} — données du téléphone intactes`, disque === avantDisque, true);
  ok(`${nom} — l'affichage montre ce qui est enregistré`, await memoireEgaleDisque(page), true);
  ok(`${nom} — message d'échec affiché`, /Non enregistré/.test(msg), true);
  ok(`${nom} — aucun message de réussite`, REUSSITE.test(msg), false);
  await contexte.close();
}

try {
  // ===== 1. Les 11 chemins d'enregistrement des opérations =====
  await cheminEchoue('1. Corriger une entrée (repairOne)', {
    action: p => p.evaluate(() => repairOne(1760000000000001)),
  });
  await cheminEchoue('2. Corriger toutes les entrées (repairAll)', {
    action: async p => { await p.evaluate(() => { window.findSuspects = () => [entries[0]]; repairAll(); }); await confirmer(p); },
  });
  await cheminEchoue('3. Annuler une saisie (undoLast)', {
    prep: async p => { await p.fill('#quick-input', 'Pain -500'); await p.evaluate(() => saveQuick()); await p.waitForTimeout(300); },
    action: p => p.evaluate(() => undoLast()), msgId: 'hero-msg',
  });
  await cheminEchoue('4. Saisie rapide d\'une ligne (saveHero)', {
    prep: async p => { await p.evaluate(() => goNav('budgets')); await p.evaluate(() => proTab('saisie')); },
    action: async p => { await p.fill('#hero-input-pro', 'Taxi -2000'); await p.evaluate(() => saveHero('hero-input-pro', 'hero-msg-pro', 'hero-preview-pro')); },
    msgId: 'hero-msg-pro',
  });
  await cheminEchoue('5. Saisie multiligne de l\'Accueil (saveQuick)', {
    action: async p => { await p.fill('#quick-input', 'Taxi -2000\nPain -500'); await p.evaluate(() => saveQuick()); },
    msgId: 'hero-msg',
  });
  await cheminEchoue('6. Saisie détaillée (saveEntry)', {
    prep: async p => { await p.evaluate(() => { goNav('budgets'); proTab('saisie'); }); },
    action: async p => { await p.evaluate(() => { document.getElementById('f-date').value = '2026-10-20'; document.getElementById('f-type').value = 'depense'; updateCats(); document.getElementById('f-amount').value = '2500'; document.getElementById('f-desc').value = 'Essence'; saveEntry(); }); },
    msgId: 'f-msg',
  });
  await cheminEchoue('7. Raccourci (useShortcut)', {
    action: p => p.evaluate(() => useShortcut(0)), msgId: 'hero-msg',
  });
  await cheminEchoue('8. Supprimer une journée (deleteByDay)', {
    action: async p => { await p.evaluate(() => { goNav('plus'); document.getElementById('del-day').value = '2026-10-19'; deleteByDay(); }); await confirmer(p); },
    msgId: 'del-msg',
  });
  await cheminEchoue('9. Supprimer un mois (deleteByMonth)', {
    action: async p => { await p.evaluate(() => { goNav('plus'); document.getElementById('del-month').value = '10'; document.getElementById('del-year').value = '2026'; deleteByMonth(); }); await confirmer(p); },
    msgId: 'del-msg',
  });
  await cheminEchoue('10. Supprimer les entrées filtrées (deleteFiltered)', {
    action: async p => { await p.evaluate(() => { goNav('plus'); deleteFiltered(); }); await confirmer(p); },
    msgId: 'del-msg',
  });
  await cheminEchoue('11. Effacer toutes les entrées (clearEntriesOnly)', {
    action: async p => { await p.evaluate(() => { goNav('plus'); clearEntriesOnly(); }); await confirmer(p); },
    msgId: 'del-msg',
  });

  // ===== Autres écritures qui affichaient une réussite =====
  {
    const { page, contexte } = await ouvrir();
    await page.evaluate(() => goNav('plus'));
    await plein(page, true);
    // Écritures de plusieurs données : en cas d'échec, tout est remis et l'app se recharge.
    const apresRechargement = async (nom, action, cle, variable) => {
      const avant = await stocke(page, cle);
      await page.evaluate(() => goNav('plus'));
      await page.evaluate(action); await confirmer(page);
      await page.waitForLoadState('load'); await page.waitForTimeout(600);
      ok(`${nom}, mémoire pleine — données intactes`, await stocke(page, cle), avant);
      ok(`${nom}, mémoire pleine — l'app montre les données d'avant`, await memoireEgaleDisque(page, cle, variable), true);
      const t = await texteModal(page);
      ok(`${nom}, mémoire pleine — « Non enregistré », aucune réussite`, /Non enregistré/.test(t) && !REUSSITE.test(t), true);
      if (await page.locator('#app-modal').isVisible()) await page.click('#modal-ok');
    };
    await apresRechargement('Réinitialiser les budgets', 'clearBudgetsOnly()', 'budget_targets', 'budgets');
    await apresRechargement('Effacer les prévisions', 'clearPlannedOnly()', 'budget_planned', 'planned');
    await apresRechargement('Supprimer une catégorie', "document.getElementById('del-cat').value = 'Transport'; deleteByCat()", 'budget_entries', 'entries');
    let m;
    await page.evaluate(() => { goNav('prevu'); document.getElementById('planned-input').value = 'Internet -20000'; addPlanned(); });
    await page.waitForTimeout(300);
    m = await page.evaluate(() => document.getElementById('planned-msg').innerText);
    ok('Ajouter une prévision, mémoire pleine — échec signalé', /Non enregistré/.test(m), true);
    ok('Ajouter une prévision, mémoire pleine — prévision non affichée', await memoireEgaleDisque(page, 'budget_planned', 'planned'), true);
    ok('Bandeau « Sauvegarde indisponible » visible', await page.locator('#storage-bar').isVisible(), true);
    await contexte.close();
  }

  // ===== Filet général (v24) : les actions sans message ne montrent jamais un faux changement =====
  for (const [nom, action, valider] of [
    ['Supprimer une entrée', 'deleteEntry(1760000000000002)'],
    ['Modifier une entrée', "openEdit(1760000000000002); document.getElementById('edit-amount').value = '9999'; saveEdit()"],
    ['Changer un budget', "budgets.Alimentation = 1; saveBudgets().then(renderBudgets)"],
    ['Valider une prévision', 'validatePlanned(1760000000000010)', true],
  ]) {
    // Pire cas : seule l'écriture des entrées échoue (la plus grosse), les autres passent.
    for (const mode of ['tout', 'entrees']) {
      if (mode === 'entrees' && !valider) continue;
      const { page, contexte } = await ouvrir();
      await page.touchscreen.tap(5, 5);   // l'utilisateur a touché l'écran : ce n'est pas une écriture de démarrage
      const lireTout = () => page.evaluate(() => JSON.stringify(Object.keys(localStorage).filter(k => k.startsWith('budget_') && k !== 'budget_mode').sort().map(k => [k, localStorage.getItem(k)])));
      const avant = await lireTout();
      if (mode === 'tout') await plein(page, true);
      else await page.evaluate(() => localStorage.setItem('__quota', String(Object.keys(localStorage).filter(k => k.startsWith('budget_')).reduce((t, k) => t + localStorage.getItem(k).length, 0))));
      await page.evaluate(a => { window.eval(a); }, action);
      if (valider) await confirmer(page);
      await page.waitForTimeout(900);
      const n = nom + (valider ? (mode === 'tout' ? ' (mémoire pleine)' : ' (une écriture sur deux passe)') : '');
      ok(`${n} — données intactes`, await lireTout() === avant, true);
      ok(`${n} — l'app montre ce qui est enregistré`, [await memoireEgaleDisque(page), await memoireEgaleDisque(page, 'budget_planned', 'planned'), await memoireEgaleDisque(page, 'budget_transfers', 'transfers'), await memoireEgaleDisque(page, 'budget_targets', 'budgets')], [true, true, true, true]);
      ok(`${n} — « Non enregistré » affiché`, /Non enregistré/.test(await texteModal(page)), true);
      await contexte.close();
    }
  }
  {
    const { page, contexte } = await ouvrir();
    await page.touchscreen.tap(5, 5);
    await plein(page, true);
    await page.evaluate(() => { goNav('notes'); document.getElementById('note-input').value = 'Rappeler Awa'; submitNote(); });
    await page.waitForTimeout(400);
    ok('Note, mémoire pleine — le texte reste dans le champ', await page.inputValue('#note-input'), 'Rappeler Awa');
    ok('Note, mémoire pleine — pas affichée comme enregistrée', await memoireEgaleDisque(page, 'budget_notes', 'notes'), true);
    await contexte.close();
  }
  {
    // Une écriture automatique au démarrage qui échoue ne doit pas recharger l'app en boucle.
    const { page, contexte } = await ouvrir();
    await page.evaluate(() => { localStorage.setItem('budget_recurrents', JSON.stringify([{ id: 900, type: 'depense', cat: 'Logement', desc: 'Loyer', word: 'loyer', amount: 150000, day: 5, gen: [] }])); });
    await plein(page, true);
    let chargements = 0; page.on('load', () => chargements++);
    await page.reload(); await page.waitForTimeout(1200);
    ok('Démarrage mémoire pleine — un seul chargement, pas de boucle', chargements, 1);
    await contexte.close();
  }

  // ===== Comptes séparés retirés (v24) : plus affichés, rien d'effacé =====
  {
    const { page, contexte } = await ouvrir();
    const txt = await page.evaluate(() => { goNav('plus'); document.querySelectorAll('details').forEach(d => d.open = true); const p = document.body.innerText; goNav('accueil'); return p + document.body.innerText; });
    ok('Plus de Wave 151202, Wave 5747 ni « Mes comptes » à l\'écran', /Wave 151202|Wave 5747|Mes comptes/.test(txt), false);
    await page.evaluate(() => { openEdit(1760000000000002); document.getElementById('edit-amount').value = '2500'; saveEdit(); });
    await page.waitForTimeout(300);
    const e = JSON.parse(await stocke(page)).find(x => x.id === 1760000000000002);
    ok('Modifier une ancienne entrée garde son rattachement', [e.amount, e.acc], [2500, 'wave1']);
    const sauv = await page.evaluate(async () => JSON.parse(await backupBlob().text()));
    ok('La sauvegarde contient toujours transferts et comptes', [sauv.transfers.length, sauv.comptes.length], [1, 5]);
    await contexte.close();
  }

  // ===== Sauvegarde en un geste (v26) : règles de partage de Chrome Android =====
  {
    const { page, contexte } = await ouvrir();
    await page.evaluate(() => {
      window.__envois = []; window.__fermer = false;
      navigator.canShare = d => d.files.every(f => /\.(txt|csv|pdf|png)$/.test(f.name) && f.type !== 'application/json');   // .json refusé, comme sur Android
      navigator.share = async d => { if (window.__fermer) { const e = new Error('x'); e.name = 'AbortError'; throw e; } window.__envois.push({ nom: d.files[0].name, texte: await d.files[0].text() }); };
      window.__fichiers = 0; window.downloadBlob = () => { window.__fichiers++; };
      renderAll();
    });
    ok('Accueil : ligne de sauvegarde visible, « Jamais sauvegardé »', [await page.locator('#backup-reminder').isVisible(), await page.textContent('#backup-reminder-text')], [true, '💾 Jamais sauvegardé']);
    await page.evaluate(() => { window.__fermer = true; }); await page.click('#backup-reminder button'); await page.waitForTimeout(150);
    ok('Partage refermé sans choisir : pas compté comme sauvegardé', await page.textContent('#backup-reminder-text'), '💾 Jamais sauvegardé');
    await page.evaluate(() => { window.__fermer = false; exportJSON(); }); await page.waitForTimeout(100);
    ok('Fichier gardé sur le téléphone : pas compté comme sauvegardé', [await page.evaluate(() => window.__fichiers), await page.textContent('#backup-reminder-text')], [1, '💾 Jamais sauvegardé']);
    await page.click('#backup-reminder button'); await page.waitForTimeout(200);
    const envoi = await page.evaluate(() => window.__envois[0]);
    ok('Un seul toucher : fichier .txt proposé au partage', envoi && /^finances_backup_.*\.txt$/.test(envoi.nom), true);
    ok('Après envoi : « aujourd\'hui »', await page.textContent('#backup-reminder-text'), '💾 Dernière sauvegarde : aujourd\'hui');
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'finances-')), f = path.join(dossier, envoi.nom);
    fs.writeFileSync(f, envoi.texte);
    const avant = JSON.parse(await stocke(page)).length;
    await page.evaluate(() => { entries = []; notes = []; budgets = {}; save(); saveNotes(); saveBudgets(); goNav('plus'); });
    await page.setInputFiles('input[type=file][accept*="json"]', f); await page.waitForTimeout(300);
    await page.click('#modal-ok'); await page.waitForTimeout(300);
    ok('Le .txt envoyé restaure tout (entrées, notes, budgets)', [JSON.parse(await stocke(page)).length, JSON.parse(await stocke(page, 'budget_notes')).length, JSON.parse(await stocke(page, 'budget_targets'))], [avant, 1, { Alimentation: 60000 }]);
    fs.rmSync(dossier, { recursive: true, force: true });
    await contexte.close();
  }

  // ===== Accueil (v24) : la saisie est visible sans défiler =====
  {
    const { page, contexte } = await ouvrir();
    const y = await page.evaluate(() => document.querySelector('.add-btn').getBoundingClientRect().bottom);
    const nav = await page.evaluate(() => document.querySelector('.nav-btn').getBoundingClientRect().top);
    ok(`Accueil — bouton + visible sans défiler (bas à ${Math.round(y)} px, barre à ${Math.round(nav)} px)`, y < nav, true);
    await contexte.close();
  }

  // ===== Non-régression : mémoire disponible, tout s'enregistre =====
  {
    const { page, contexte } = await ouvrir();
    await page.fill('#quick-input', 'Taxi -2000\nPain -500');
    await page.evaluate(() => saveQuick()); await page.waitForTimeout(300);
    const msg = await page.evaluate(() => document.getElementById('hero-msg').innerText);
    ok('Saisie normale — message de réussite', /2 entrée\(s\) enregistrée\(s\)/.test(msg), true);
    ok('Saisie normale — 6 entrées sur le téléphone', JSON.parse(await stocke(page)).length, 6);
    ok('Saisie normale — champ vidé', await page.inputValue('#quick-input'), '');
    // Après un échec, on libère la place et on réessaie : le texte attendait dans le champ.
    await plein(page, true);
    await page.fill('#quick-input', 'Essence -10000');
    await page.evaluate(() => saveQuick()); await page.waitForTimeout(300);
    ok('Échec — le texte tapé reste dans le champ', await page.inputValue('#quick-input'), 'Essence -10000');
    ok('Échec — toujours 6 entrées', JSON.parse(await stocke(page)).length, 6);
    await plein(page, false);
    await page.evaluate(() => saveQuick()); await page.waitForTimeout(300);
    ok('Nouvel essai réussi — 7 entrées, sans doublon', JSON.parse(await stocke(page)).length, 7);
    ok('Nouvel essai réussi — bandeau d\'alerte retiré', await page.locator('#storage-bar').isVisible(), false);
    await page.evaluate(() => { goNav('plus'); document.getElementById('del-day').value = '2026-10-20'; deleteByDay(); }); await confirmer(page);
    ok('Suppression normale — « 3 supprimée(s) »', await page.evaluate(() => document.getElementById('del-msg').textContent), '3 supprimée(s).');
    ok('Suppression normale — 4 entrées restantes', JSON.parse(await stocke(page)).length, 4);
    await contexte.close();
  }

  // ===== 5. Noms « Pro » à l'import =====
  {
    const { page, contexte } = await ouvrir();
    const r = await page.evaluate(() => {
      const s = o => { const x = sanitizeProNames(o); return [x.ok, Object.keys(x.clean).sort().join(','), x.rejetes]; };
      return {
        valides: s({ doudou: 1, 'saveur royale': true }),
        invalides: s({ 'De Doudou': 1, x: 1, '0707070707': 1, '<img src=x>': 1, 'a\u0000b': 1, ok1: 0, 'garde': 1, ['z'.repeat(150)]: 1, ['z'.repeat(201)]: 1, ' a  b': 1 }),
        tableau: s(['doudou']), texte: s('doudou'), nul: s(null),
        plafond: Object.keys(sanitizeProNames(Object.fromEntries(Array.from({ length: 600 }, (_, i) => ['nom' + i + 'a', 1]))).clean).length,
      };
    });
    ok('Noms Pro valides conservés', r.valides, [true, 'doudou,saveur royale', 0]);
    ok('Noms Pro : numéro et nom long gardés ; majuscules, trop court, HTML, contrôle, 0, plus de 200 car., espaces rejetés', r.invalides, [true, '0707070707,garde,' + 'z'.repeat(150), 7]);
    ok('Liste Pro en tableau refusée', r.tableau[0], false);
    ok('Liste Pro en texte refusée', r.texte[0], false);
    ok('Liste Pro absente refusée', r.nul[0], false);
    ok('Au plus 500 noms Pro', r.plafond, 500);

    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'finances-'));
    const sauvegarde = (nom, contenu) => { const f = path.join(dossier, nom); fs.writeFileSync(f, JSON.stringify(contenu)); return f; };
    const base = { entries: DONNEES.budget_entries, planned: [], budgets: {} };
    const importer = async (fichier, bouton) => {
      await page.evaluate(() => goNav('plus'));
      await page.setInputFiles('input[type=file][accept*="json"]', fichier);
      await page.waitForTimeout(300);
      const question = await texteModal(page);
      await page.click(bouton === 'fusion' ? '#modal-alt' : '#modal-ok');
      await page.waitForTimeout(400);
      return question;
    };
    let q = await importer(sauvegarde('a.json', { ...base, proNames: { maman: 1, '<b>x</b>': 1, Taxi: 1 } }), 'fusion');
    ok('Import — nombre de noms Pro rejetés annoncé', /2 nom\(s\) « Pro » invalide\(s\) ignoré\(s\)/.test(q), true);
    ok('Import (fusion) — noms valides ajoutés, anciens gardés', Object.keys(JSON.parse(await stocke(page, 'budget_pro_names'))).sort().join(','), 'doudou,maman,saveur royale');
    q = await importer(sauvegarde('b.json', { ...base, proNames: 'doudou' }), 'remplacer');
    ok('Import — liste Pro illisible annoncée', /illisible/.test(q), true);
    ok('Import (remplacer) — liste Pro illisible : celle du téléphone conservée', Object.keys(JSON.parse(await stocke(page, 'budget_pro_names'))).sort().join(','), 'doudou,maman,saveur royale');
    await importer(sauvegarde('c.json', { ...base }), 'remplacer');
    ok('Import (remplacer) — sauvegarde sans noms Pro : ceux du téléphone conservés', Object.keys(JSON.parse(await stocke(page, 'budget_pro_names'))).length, 3);
    await importer(sauvegarde('d.json', { ...base, proNames: { maman: 1 } }), 'remplacer');
    ok('Import (remplacer) — liste Pro valide : remplace', await stocke(page, 'budget_pro_names'), '{"maman":1}');

    // Tout ou rien : mémoire pleine pendant l'import → données d'avant intactes.
    const avant = await page.evaluate(() => { const o = {}; const ks = []; for (let i = 0; i < localStorage.length; i++) ks.push(localStorage.key(i)); ks.filter(k => k.startsWith('budget_')).sort().forEach(k => o[k] = localStorage.getItem(k)); return JSON.stringify(o); });
    await page.evaluate(() => { let t = 0; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('budget_')) t += localStorage.getItem(k).length; } localStorage.setItem('__quota', String(t + 200)); });
    const gros = Array.from({ length: 300 }, (_, i) => ({ id: 1700000000000000 + i, date: '2026-01-01', type: 'depense', cat: 'Transport', amount: 1000, desc: 'Taxi ' + i }));
    await importer(sauvegarde('e.json', { entries: gros, budgets: { Transport: 1 }, proNames: { autre: 1 }, notes: [] }), 'remplacer');
    await page.waitForTimeout(1200);
    await page.evaluate(() => localStorage.removeItem('__quota'));
    const apres = await page.evaluate(() => { const o = {}; const ks = []; for (let i = 0; i < localStorage.length; i++) ks.push(localStorage.key(i)); ks.filter(k => k.startsWith('budget_')).sort().forEach(k => o[k] = localStorage.getItem(k)); return JSON.stringify(o); });
    if (apres !== avant) { const A = JSON.parse(avant), B = JSON.parse(apres); for (const k of new Set([...Object.keys(A), ...Object.keys(B)])) if (A[k] !== B[k]) console.log('   diff', k, String(A[k]).slice(0, 80), '→', String(B[k]).slice(0, 80)); }
    ok('Import raté — toutes les données d\'avant intactes', apres === avant, true);
    ok('Import raté — l\'app affiche les données d\'avant', await memoireEgaleDisque(page), true);
    ok('Import raté — message « rien n\'a été modifié »', /rien n'a été modifié/.test(await texteModal(page)), true);
    ok('Import raté — aucun « Restauré »', /Restauré/.test(await page.evaluate(() => document.getElementById('import-msg').innerText)), false);
    fs.rmSync(dossier, { recursive: true, force: true });
    await contexte.close();
  }

  // ===== 5 bis. Un nom marqué « Pro » dans l'app survit au rechargement =====
  {
    const { page, contexte } = await ouvrir();
    const long = 'Paiement marchand Supermarché Grand Bassam Avenue Principale Zone 4';   // plus de 60 caractères
    const lignes = ['De A Koffi', 'De 0707070707', long];
    await page.evaluate(t => { goNav('plus'); t.forEach(n => { document.getElementById('pro-name-input').value = n; ajouterNomPro(); }); }, lignes);
    await page.waitForTimeout(300);
    const avant = await page.evaluate(() => Object.keys(proNames).length);
    await page.reload(); await page.waitForTimeout(600);
    const apres = await page.evaluate(d => ({ n: Object.keys(proNames).length, tous: d.every(x => estPro(x)) }), ['De A Koffi', 'De 0707070707', long]);
    ok('Marquage Pro (« De A Koffi », numéro, nom long) — 3 noms ajoutés', avant, 5);
    ok('Marquage Pro — les 3 noms sont toujours là après rechargement', apres, { n: 5, tous: true });
    await contexte.close();
  }

  // ===== 4. Étiquettes des champs (lecteurs d'écran) =====
  {
    const { page, contexte } = await ouvrir();
    const sansNom = await page.evaluate(() => [...document.querySelectorAll('input:not([type=hidden]):not([type=file]), select, textarea')]
      .filter(x => !x.labels?.length && !x.getAttribute('aria-label') && !x.getAttribute('aria-labelledby') && !x.getAttribute('placeholder'))
      .map(x => x.id || x.tagName));
    ok('Aucun champ sans nom lisible', sansNom, []);
    await page.evaluate(() => goNav('bilan'));
    await page.getByLabel('Mois affiché', { exact: true }).selectOption('09');
    ok('Bilan — choisir le mois par son étiquette fonctionne', await page.evaluate(() => document.getElementById('m-month').value), '09');
    await page.evaluate(() => goNav('plus'));
    await page.evaluate(() => document.querySelectorAll('details').forEach(d => d.open = true));
    await page.getByLabel('Filtrer par type', { exact: true }).selectOption('gain');
    ok('Historique — filtre par type via son étiquette', await page.evaluate(() => document.getElementById('h-type').value), 'gain');
    await page.getByLabel('Une journée', { exact: true }).fill('2026-10-19');
    ok('Supprimer — date via son étiquette', await page.inputValue('#del-day'), '2026-10-19');
    ok('Pas de débordement horizontal sur téléphone', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await contexte.close();
  }

  // ===== Données d'une v22 intégralement conservées =====
  {
    const { page, contexte } = await ouvrir();
    await page.fill('#quick-input', 'Pain -500');
    await page.evaluate(() => saveQuick()); await page.waitForTimeout(300);
    const r = await page.evaluate(() => ({
      entrees: JSON.parse(localStorage.getItem('budget_entries')).length,
      comptes: JSON.parse(localStorage.getItem('budget_entries')).filter(e => e.acc).map(e => e.id + ':' + e.acc).sort().join(','),
      prevu: localStorage.getItem('budget_planned'),
      notes: localStorage.getItem('budget_notes'),
      transferts: localStorage.getItem('budget_transfers'),
      pro: Object.keys(proNames).sort().join(','),
    }));
    ok('v22 → v24 : 4 entrées + la nouvelle', r.entrees, 5);
    ok('v22 → v24 : comptes des entrées conservés', r.comptes, DONNEES.budget_entries.map(e => e.id + ':' + e.acc).sort().join(','));
    ok('v22 → v24 : prévisions intactes', r.prevu, JSON.stringify(DONNEES.budget_planned));
    ok('v22 → v24 : notes intactes', r.notes, JSON.stringify(DONNEES.budget_notes));
    ok('v22 → v24 : transferts intacts', r.transferts, JSON.stringify(DONNEES.budget_transfers));
    ok('v22 → v24 : noms Pro conservés', r.pro, 'doudou,saveur royale');
    await contexte.close();
  }
} finally {
  await navigateur.close();
}

ok('Aucune erreur JavaScript', [...new Set(erreursJS)], []);
let echecs = 0;
for (const [nom, obtenu, attendu] of resultats) {
  const bon = JSON.stringify(obtenu) === JSON.stringify(attendu);
  if (!bon) echecs++;
  console.log(`  ${bon ? '✔' : '✘'} ${nom}${bon ? '' : ` — obtenu ${JSON.stringify(obtenu)}, attendu ${JSON.stringify(attendu)}`}`);
}
console.log(`\nRésultat : ${resultats.length - echecs}/${resultats.length} contrôles d'enregistrement justes`);
if (echecs) { console.log('→ Enregistrement : ÉCHEC.'); process.exit(1); }
console.log('→ Enregistrement OK.');
