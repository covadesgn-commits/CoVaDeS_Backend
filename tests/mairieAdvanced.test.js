// Tests du module Mairie, priorité 2 : plaintes et incidents, campagnes et planning, contrôle des prestations,
// synthèse, préférences d'alertes et volet PME. Commune isolée. Lancer le serveur, puis : npm run test:mairie2
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const User = require('../models/User.model');
const Zone = require('../models/Zone.model');
const Commune = require('../models/Commune.model');
const PmeTour = require('../models/PmeTour.model');
const MairieCase = require('../models/MairieCase.model');
const MairieCampaign = require('../models/MairieCampaign.model');
const MairieInspection = require('../models/MairieInspection.model');
const ActorObservation = require('../models/ActorObservation.model');
const AuditLog = require('../models/AuditLog.model');
const Notification = require('../models/Notification.model');

const BASE = process.env.TEST_API_URL || 'http://localhost:5000/api';
const PASSWORD = 'MairieAvance2026';
const COMMUNE = `Commune Test P2 ${Date.now().toString(36)}`;
const phone = () => `+22463${String(Math.floor(1000000 + Math.random() * 8999999))}`;
const users = {};
const tokens = {};
const state = {};
const DAY = 24 * 3600 * 1000;
const iso = (offsetDays) => new Date(Date.now() + offsetDays * DAY).toISOString().slice(0, 10);
const square = (lng, lat) => ({ type: 'Polygon', coordinates: [[[lng - 0.01, lat - 0.01], [lng + 0.01, lat - 0.01], [lng + 0.01, lat + 0.01], [lng - 0.01, lat + 0.01], [lng - 0.01, lat - 0.01]]] });

async function call(who, method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(tokens[who] ? { Authorization: `Bearer ${tokens[who]}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, data: json.data, message: json.message };
}

function ok(r, label) {
  assert.ok(r.status >= 200 && r.status < 300, `${label} : ${r.status} ${r.message ?? ''}`);
  return r.data;
}

const notes = (user, pattern) => Notification.countDocuments({ user: user._id, title: pattern });
const fullGrid = (overrides = {}) =>
  MairieInspection.CRITERIA.map(({ key }) => ({ key, result: 'conforme', ...(overrides[key] ?? {}) }));

before(async () => {
  const uri = process.env.MONGODB_URI || '';
  if (!/\/[^/?]+_demo(\?|$)/.test(uri)) throw new Error('Ces tests ne tournent que sur la base de démonstration (_demo).');
  await mongoose.connect(uri);
  const base = { password: PASSWORD, isPhoneVerified: true, accountStatus: 'active', location: { type: 'Point', coordinates: [-13.6, 9.6], commune: COMMUNE } };
  const staff = (name, profile) => User.create({ ...base, name, phone: phone(), role: 'mairie', mairieInfo: { commune: COMMUNE, profile } });
  users.admin = await staff('Admin communal Test', 'admin_communal');
  users.terrain = await staff('Agent terrain Test', 'agent_terrain');
  users.reader = await staff('Lecteur Test', 'lecteur');
  users.pme = await User.create({ ...base, name: 'PME Commune Test', phone: phone(), role: 'pme', pmeInfo: { businessName: 'PME Commune Test' } });
  users.outsider = await User.create({ ...base, name: 'PME Ailleurs Test', phone: phone(), role: 'pme', pmeInfo: { businessName: 'PME Ailleurs Test' }, location: { type: 'Point', coordinates: [-13.7, 9.5], commune: 'Kaloum' } });
  state.zoneA = await Zone.create({ name: 'Zone P2 A', commune: COMMUNE, quartier: 'Bonfi Test', assignedPME: users.pme._id, isActive: true, center: { type: 'Point', coordinates: [-13.6, 9.6] }, boundaries: square(-13.6, 9.6) });
  state.zoneB = await Zone.create({ name: 'Zone P2 B', commune: COMMUNE, quartier: 'Coléah Test', isActive: true, center: { type: 'Point', coordinates: [-13.62, 9.62] }, boundaries: square(-13.62, 9.62) });
  for (const key of Object.keys(users)) tokens[key] = (await call(null, 'POST', '/auth/login', { phone: users[key].phone, password: PASSWORD })).data?.token;
});

after(async () => {
  const ids = Object.values(users).map((u) => u?._id).filter(Boolean);
  await Promise.all([
    MairieCase.deleteMany({ commune: COMMUNE }),
    MairieCampaign.deleteMany({ commune: COMMUNE }),
    MairieInspection.deleteMany({ commune: COMMUNE }),
    ActorObservation.deleteMany({ commune: COMMUNE }),
    AuditLog.deleteMany({ commune: COMMUNE }),
    PmeTour.deleteMany({ pme: { $in: ids } }),
    Zone.deleteMany({ commune: COMMUNE }),
    Commune.deleteMany({ name: COMMUNE }),
    Notification.deleteMany({ user: { $in: ids } }),
    User.deleteMany({ _id: { $in: ids } }),
  ]);
  await mongoose.disconnect();
});

test('1. plainte : enregistrement par un agent, priorité automatique, délai et alerte selon les préférences', async () => {
  const body = { kind: 'incident', category: 'inondation', channel: 'terrain', quartier: 'bonfi test', description: 'Caniveau débordant devant le marché après la pluie.' };
  assert.equal((await call('reader', 'POST', '/mairie/cases', body)).status, 403, 'un lecteur n’enregistre pas');
  assert.equal((await call('terrain', 'POST', '/mairie/cases', { ...body, description: 'court' })).status, 400, 'description trop courte');
  assert.equal((await call('terrain', 'POST', '/mairie/cases', { ...body, quartier: '' })).status, 400, 'quartier obligatoire');

  const created = ok(await call('terrain', 'POST', '/mairie/cases', body), 'incident');
  assert.match(created.ref, /^PLT-/);
  assert.equal(created.priority, 'urgente', 'une inondation est urgente d’office');
  assert.equal(created.quartier, 'Bonfi Test', 'quartier rattaché à la zone connue');
  assert.equal(String(created.zone), String(state.zoneA._id));
  const hours = (new Date(created.dueAt) - new Date(created.createdAt)) / 3600000;
  assert.ok(Math.abs(hours - 48) < 0.1, `délai urgent de 48 h (obtenu ${hours})`);
  assert.equal(await notes(users.admin, /^Urgence : PLT-/), 1, 'l’administrateur est alerté');
  assert.equal(await notes(users.terrain, /^Urgence : PLT-/), 0, 'l’auteur n’est pas alerté de sa propre saisie');

  const prefs = ok(await call('admin', 'PUT', '/mairie/preferences', { urgentCases: false }), 'préférences');
  assert.equal(prefs.urgentCases, false);
  assert.equal(prefs.newCases, true);
  ok(await call('terrain', 'POST', '/mairie/cases', { ...body, category: 'dechets_dangereux', description: 'Fûts d’huile abandonnés au bord de la route.' }), 'second incident');
  assert.equal(await notes(users.admin, /^Urgence : PLT-/), 1, 'alerte coupée : plus de notification');
  ok(await call('admin', 'PUT', '/mairie/preferences', { urgentCases: true }), 'réactivation');
  state.case = created;
});

test('2. plainte : transmission à la PME du quartier, réponse de la PME, résolution et réponse au plaignant', async () => {
  const plainte = ok(await call('admin', 'POST', '/mairie/cases', {
    category: 'collecte_non_effectuee', channel: 'telephone', quartier: 'Bonfi Test', description: 'Aucun passage depuis cinq jours rue du marché.',
    complainant: { name: 'Aïssatou Bah', phone: '+224622334455' },
  }), 'plainte');
  assert.equal(plainte.priority, 'moyenne');

  const masked = ok(await call('reader', 'GET', `/mairie/cases/${plainte._id}`), 'lecture');
  assert.ok(masked.complainant.phone.includes('••'), 'numéro masqué pour un lecteur');

  assert.equal((await call('admin', 'POST', `/mairie/cases/${plainte._id}/actions`, { action: 'transmit', target: String(users.outsider._id) })).status, 400, 'PME hors commune refusée');
  const sent = ok(await call('admin', 'POST', `/mairie/cases/${plainte._id}/actions`, { action: 'transmit' }), 'transmission automatique');
  assert.equal(sent.status, 'transmise');
  assert.equal(String(sent.target._id), String(users.pme._id), 'PME attribuée au quartier');
  assert.equal(await notes(users.pme, /dossier PLT-.* transmis/), 1, 'la PME est prévenue');

  const pmeView = ok(await call('pme', 'GET', '/pme/mairie'), 'espace PME');
  const seen = pmeView.cases.find((c) => c._id === plainte._id);
  assert.ok(seen, 'la PME voit le dossier');
  assert.equal(seen.complainant, undefined, 'la PME ne voit pas les coordonnées du plaignant');
  assert.equal((await call('outsider', 'POST', `/pme/mairie/cases/${plainte._id}/response`, { text: 'Rien à voir' })).status, 404, 'une autre PME ne répond pas');
  ok(await call('pme', 'POST', `/pme/mairie/cases/${plainte._id}/response`, { text: 'Camion en panne, passage prévu demain matin.' }), 'réponse PME');
  assert.equal(await notes(users.admin, /^Réponse de la PME sur PLT-/), 1, 'la mairie est prévenue de la réponse');

  assert.equal((await call('admin', 'POST', `/mairie/cases/${plainte._id}/actions`, { action: 'resolve' })).status, 400, 'résolution motivée');
  ok(await call('admin', 'POST', `/mairie/cases/${plainte._id}/actions`, { action: 'resolve', text: 'Collecte faite le lendemain, vérifiée sur place.' }), 'résolution');
  assert.equal((await call('admin', 'POST', `/mairie/cases/${plainte._id}/actions`, { action: 'close' })).status, 400, 'réponse au plaignant obligatoire');
  const closed = ok(await call('admin', 'POST', `/mairie/cases/${plainte._id}/actions`, { action: 'close', answer: 'Appelée le 30/11 : collecte faite.' }), 'clôture');
  assert.equal(closed.status, 'clôturée');
  assert.equal((await call('admin', 'POST', `/mairie/cases/${plainte._id}/actions`, { action: 'resolve', text: 'encore' })).status, 400, 'dossier clos');
  const reopened = ok(await call('admin', 'POST', `/mairie/cases/${plainte._id}/actions`, { action: 'reopen', text: 'Nouveau dépôt signalé au même endroit.' }), 'réouverture');
  assert.equal(reopened.status, 'en_traitement');
  assert.ok(reopened.history.length >= 6, 'historique complet');

  assert.equal((await call('admin', 'POST', `/mairie/cases/${plainte._id}/actions`, { action: 'assign', userId: String(users.reader._id) })).status, 400, 'un lecteur ne reçoit pas de dossier');
  const assigned = ok(await call('admin', 'POST', `/mairie/cases/${plainte._id}/actions`, { action: 'assign', userId: String(users.terrain._id) }), 'affectation');
  assert.equal(assigned.assignedName, 'Agent terrain Test');
  assert.equal(await notes(users.terrain, /^Dossier PLT-.* à traiter/), 1, 'l’agent affecté est prévenu');
});

test('3. campagne : planification contrôlée, démarrage, suivi, bilan', async () => {
  const valid = { title: 'Curage avant l’hivernage', type: 'curage_caniveaux', quartiers: ['Bonfi Test', 'Coléah Test'], startDate: iso(0), endDate: iso(10), pmes: [String(users.pme._id)], targetKg: 2000, targetPoints: 10, budget: 5000000 };
  assert.equal((await call('terrain', 'POST', '/mairie/campaigns', valid)).status, 403, 'un agent de terrain ne planifie pas');
  assert.equal((await call('admin', 'POST', '/mairie/campaigns', { ...valid, quartiers: ['Inconnu'] })).status, 400, 'quartier inconnu');
  assert.equal((await call('admin', 'POST', '/mairie/campaigns', { ...valid, endDate: iso(-2) })).status, 400, 'fin avant début');
  assert.equal((await call('admin', 'POST', '/mairie/campaigns', { ...valid, pmes: [String(users.outsider._id)] })).status, 400, 'PME hors commune');

  const campaign = ok(await call('admin', 'POST', '/mairie/campaigns', valid), 'campagne');
  assert.match(campaign.ref, /^CMP-/);
  assert.equal(campaign.status, 'planifiée');
  assert.equal(await notes(users.pme, /^Campagne de la mairie/), 1, 'la PME mobilisée est prévenue');

  const id = campaign._id;
  assert.equal((await call('admin', 'POST', `/mairie/campaigns/${id}/actions`, { action: 'progress', quartier: 'Bonfi Test', kg: 100 })).status, 400, 'suivi avant démarrage');
  ok(await call('admin', 'POST', `/mairie/campaigns/${id}/actions`, { action: 'start' }), 'démarrage');
  assert.equal((await call('admin', 'PUT', `/mairie/campaigns/${id}`, { title: 'Autre' })).status, 400, 'pas de modification en cours');
  assert.equal((await call('admin', 'POST', `/mairie/campaigns/${id}/actions`, { action: 'progress', quartier: 'Bonfi Test', kg: 100, date: iso(3) })).status, 400, 'date future');
  assert.equal((await call('admin', 'POST', `/mairie/campaigns/${id}/actions`, { action: 'progress', quartier: 'Ailleurs', kg: 100 })).status, 400, 'quartier hors campagne');
  assert.equal((await call('admin', 'POST', `/mairie/campaigns/${id}/actions`, { action: 'progress', quartier: 'Bonfi Test' })).status, 400, 'suivi vide');
  ok(await call('admin', 'POST', `/mairie/campaigns/${id}/actions`, { action: 'progress', quartier: 'Bonfi Test', kg: 800, points: 4, participants: 25, spent: 1200000 }), 'suivi 1');
  const after2 = ok(await call('admin', 'POST', `/mairie/campaigns/${id}/actions`, { action: 'progress', quartier: 'Coléah Test', kg: 700, points: 3, participants: 18 }), 'suivi 2');
  assert.deepEqual([after2.totals.kg, after2.totals.points, after2.totals.participants, after2.totals.kgRate], [1500, 7, 43, 75]);

  assert.equal((await call('admin', 'POST', `/mairie/campaigns/${id}/actions`, { action: 'finish' })).status, 400, 'bilan obligatoire');
  const done = ok(await call('admin', 'POST', `/mairie/campaigns/${id}/actions`, { action: 'finish', text: '7 caniveaux curés sur 10, reste prévu en janvier.' }), 'bilan');
  assert.equal(done.status, 'terminée');
  assert.equal((await call('admin', 'POST', `/mairie/campaigns/${id}/actions`, { action: 'cancel', text: 'trop tard' })).status, 400, 'campagne close');
  state.campaign = done;
});

test('4. planning du mois : campagnes, tournées des PME sur la commune, fréquences des quartiers', async () => {
  const today = new Date();
  await PmeTour.create([
    { pme: users.pme._id, date: today, quartiers: ['Bonfi Test', 'Hors commune'], kind: 'quotidienne' },
    { pme: users.pme._id, date: today, quartiers: ['Hors commune'], kind: 'quotidienne' },
  ]);
  const month = today.toISOString().slice(0, 7);
  const planning = ok(await call('reader', 'GET', `/mairie/planning?month=${month}`), 'planning');
  assert.ok(planning.campaigns.some((c) => c._id === state.campaign._id), 'la campagne apparaît');
  assert.equal(planning.tours.length, 1, 'seules les tournées sur un quartier de la commune');
  assert.deepEqual(planning.tours[0].quartiers, ['Bonfi Test'], 'quartiers hors commune masqués');
  assert.equal(planning.zones.length, 2);
});

test('5. contrôle de prestation : grille complète, action corrective, réponse de la PME, levée vérifiée', async () => {
  const base = { pme: String(users.pme._id), quartier: 'Bonfi Test', date: new Date().toISOString() };
  assert.equal((await call('reader', 'POST', '/mairie/inspections', { ...base, items: fullGrid() })).status, 403, 'un lecteur ne contrôle pas');
  assert.equal((await call('terrain', 'POST', '/mairie/inspections', { ...base, items: fullGrid().slice(1) })).status, 400, 'grille incomplète');
  assert.equal((await call('terrain', 'POST', '/mairie/inspections', { ...base, pme: String(users.outsider._id), items: fullGrid() })).status, 400, 'PME hors commune');
  assert.equal((await call('terrain', 'POST', '/mairie/inspections', { ...base, items: fullGrid({ proprete: { result: 'non_conforme' } }) })).status, 400, 'écart à décrire');

  const good = ok(await call('terrain', 'POST', '/mairie/inspections', { ...base, items: fullGrid({ dangereux: { result: 'na' } }) }), 'contrôle conforme');
  assert.equal(good.score, 100);
  assert.equal(good.status, 'clos');

  const bad = { ...base, items: fullGrid({ proprete: { result: 'non_conforme', comment: 'Déchets laissés au sol' }, points: { result: 'non_conforme', comment: 'Point non vidé' }, epi: { result: 'non_conforme', comment: 'Sans gants' }, horaires: { result: 'non_conforme', comment: '3 h de retard' }, vehicule: { result: 'non_conforme', comment: 'Benne non bâchée' } }) };
  assert.equal((await call('terrain', 'POST', '/mairie/inspections', bad)).status, 400, 'action corrective obligatoire');
  const created = ok(await call('terrain', 'POST', '/mairie/inspections', { ...bad, correctiveAction: { text: 'Repasser et nettoyer le point de regroupement', dueDate: iso(3) } }), 'contrôle non conforme');
  assert.match(created.ref, /^CTL-/);
  assert.equal(created.score, 44, '4 conformes sur 9');
  assert.equal(created.result, 'non_conforme');
  assert.equal(created.status, 'action_demandée');
  assert.equal(await notes(users.pme, /^Contrôle de la mairie/), 1, 'la PME est prévenue');
  assert.equal(await ActorObservation.countDocuments({ commune: COMMUNE, actor: users.pme._id }), 2, 'contrôles versés au dossier de l’acteur');

  assert.equal((await call('terrain', 'POST', `/mairie/inspections/${created._id}/actions`, { action: 'lift', text: 'Vu' })).status, 403, 'un agent de terrain ne lève pas');
  const answered = ok(await call('pme', 'POST', `/pme/mairie/inspections/${created._id}/response`, { text: 'Point nettoyé, gants distribués à l’équipe.' }), 'réponse PME');
  assert.equal(answered.status, 'répondu');
  assert.equal((await call('admin', 'POST', `/mairie/inspections/${created._id}/actions`, { action: 'lift' })).status, 400, 'vérification à décrire');
  const lifted = ok(await call('admin', 'POST', `/mairie/inspections/${created._id}/actions`, { action: 'lift', text: 'Contre-visite le 02/12 : point propre.' }), 'levée');
  assert.equal(lifted.status, 'levé');
  assert.equal((await call('pme', 'POST', `/pme/mairie/inspections/${created._id}/response`, { text: 'encore' })).status, 400, 'plus de réponse attendue');
  state.inspection = created;
});

test('6. tableau de bord et synthèse : retards signalés, indicateurs calculés', async () => {
  await MairieCase.updateOne({ _id: state.case._id }, { $set: { dueAt: new Date(Date.now() - 3600 * 1000) } });
  const overview = ok(await call('admin', 'GET', '/mairie/overview?period=mois'), 'tableau de bord');
  const late = overview.alerts.find((a) => a.type === 'Plainte en retard');
  assert.ok(late, 'la plainte en retard est en alerte');
  assert.equal(late.level, 'urgente');

  const summary = ok(await call('admin', 'GET', '/mairie/summary'), 'synthèse');
  assert.equal(summary.cases.total, 3);
  assert.equal(summary.cases.incidents, 2);
  assert.equal(summary.cases.overdue, 1);
  assert.equal(summary.cases.solved, 0, 'la plainte rouverte ne compte plus comme résolue');
  assert.equal(summary.inspections.total, 2);
  assert.equal(summary.inspections.avgScore, 72);
  assert.equal(summary.inspections.byPme[0].label, 'PME Commune Test');
  assert.equal(summary.inspections.criteria.find((c) => c.key === 'proprete').rate, 50);
  assert.equal(summary.inspections.criteria.find((c) => c.key === 'dangereux').evaluated, 1, 'critère non applicable exclu');
  assert.equal(summary.campaigns.kg, 1500);
  assert.equal(summary.campaigns.budget, 5000000);
  assert.equal((await call('pme', 'GET', '/mairie/summary')).status, 403, 'réservé à la mairie');
});
