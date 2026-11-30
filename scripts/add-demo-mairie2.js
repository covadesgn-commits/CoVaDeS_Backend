// Données de démonstration du module Mairie, priorité 2, pour la mairie de Ratoma (+224620000002) :
// plaintes et incidents, campagnes, contrôles de prestations.
// Ne s'exécute que sur une base dont le nom se termine par _demo. Sans effet si déjà présentes.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const mongoose = require('mongoose');
const User = require('../models/User.model');
const Zone = require('../models/Zone.model');
const MairieCase = require('../models/MairieCase.model');
const MairieCampaign = require('../models/MairieCampaign.model');
const MairieInspection = require('../models/MairieInspection.model');
const ActorObservation = require('../models/ActorObservation.model');

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const ago = (days) => new Date(Date.now() - days * DAY);
const ahead = (days) => new Date(Date.now() + days * DAY);
const h = (action, detail, by, at) => ({ action, detail, byName: by, at });

async function run() {
  const uri = process.env.MONGODB_URI || '';
  if (!/\/[^/?]+_demo(\?|$)/.test(uri)) {
    console.error('Refus : ce script ne s’exécute que sur une base dont le nom se termine par _demo.');
    process.exit(1);
  }
  await mongoose.connect(uri);
  const mairie = await User.findOne({ phone: '+224620000002' });
  if (!mairie) {
    console.error('Mairie de démonstration introuvable : lancez d’abord seed-demo.js.');
    return mongoose.disconnect();
  }
  const commune = mairie.mairieInfo?.commune || 'Ratoma';
  if (await MairieCase.exists({ commune })) {
    console.log('Module Mairie priorité 2 déjà présent.');
    return mongoose.disconnect();
  }
  const zones = await Zone.find({ commune, isActive: true }).populate('assignedPME', 'name pmeInfo.businessName');
  const covered = zones.filter((z) => z.assignedPME);
  if (!covered.length) {
    console.error('Aucun quartier de Ratoma n’a de PME : lancez d’abord seed-demo.js.');
    return mongoose.disconnect();
  }
  const by = mairie.name;
  const q = (i) => covered[i % covered.length];
  const pmeOf = (i) => q(i).assignedPME;
  const label = (z) => z.quartier || z.name;

  const cases = [
    { kind: 'plainte', category: 'collecte_non_effectuee', channel: 'telephone', complainant: { name: 'Aïssatou Diallo', phone: '+224622110045' }, zone: q(0), description: 'Aucun passage du camion depuis six jours dans la rue de la mosquée.', priority: 'moyenne', status: 'transmise', target: pmeOf(0), createdAt: ago(2), actorResponse: { text: 'Camion immobilisé pour réparation. Passage prévu demain à 7 h.', byName: pmeOf(0).name, at: ago(1) } },
    { kind: 'incident', category: 'caniveau_bouche', channel: 'terrain', zone: q(1), description: 'Caniveau bouché par des sacs plastiques sur 30 mètres, eau stagnante.', priority: 'élevée', status: 'en_traitement', createdAt: ago(5) },
    { kind: 'plainte', category: 'depot_sauvage', channel: 'guichet', complainant: { name: 'Ibrahima Sylla' }, zone: q(2), description: 'Dépôt sauvage qui grossit derrière l’école primaire, les enfants passent à côté.', priority: 'moyenne', status: 'reçue', createdAt: ago(0.2) },
    { kind: 'plainte', category: 'comportement_agent', channel: 'telephone', complainant: { name: 'Mariam Camara', phone: '+224628440912' }, zone: q(0), description: 'Les collecteurs ont exigé un pourboire pour emporter les sacs.', priority: 'moyenne', status: 'clôturée', target: pmeOf(0), createdAt: ago(12), resolvedAt: ago(9), resolution: 'La PME a rappelé la consigne à l’équipe et sanctionné l’agent.', answer: 'Rappelée par téléphone : mesures prises par la PME expliquées.' },
  ];
  for (const c of cases) {
    const delay = c.priority === 'urgente' ? 48 : 72;
    const doc = new MairieCase({
      commune, kind: c.kind, category: c.category, channel: c.channel, complainant: c.complainant, quartier: label(c.zone), zone: c.zone._id,
      description: c.description, priority: c.priority, dueAt: new Date(c.createdAt.getTime() + delay * HOUR), status: c.status,
      target: c.target?._id ?? null, targetRole: c.target ? 'pme' : null, actorResponse: c.actorResponse, resolution: c.resolution, answer: c.answer, resolvedAt: c.resolvedAt,
      assignedTo: c.status === 'reçue' ? null : mairie._id, assignedName: c.status === 'reçue' ? undefined : by,
      createdBy: mairie._id, createdByName: by,
      history: [h('Enregistrement', `${c.kind === 'incident' ? 'Incident' : 'Plainte'} · ${c.priority}`, by, c.createdAt), ...(c.target ? [h('Transmission', c.target.pmeInfo?.businessName || c.target.name, by, new Date(c.createdAt.getTime() + HOUR))] : []), ...(c.actorResponse ? [h('Réponse de la PME', c.actorResponse.text, c.actorResponse.byName, c.actorResponse.at)] : []), ...(c.resolution ? [h('Résolution', c.resolution, by, c.resolvedAt), h('Clôture', c.answer, by, c.resolvedAt)] : [])]
    });
    doc.createdAt = c.createdAt;
    await doc.save({ timestamps: false });
    await MairieCase.collection.updateOne({ _id: doc._id }, { $set: { createdAt: c.createdAt, updatedAt: c.actorResponse?.at ?? c.resolvedAt ?? c.createdAt } });
  }

  const pmeIds = [...new Set(covered.map((z) => String(z.assignedPME._id)))];
  const nextApril = new Date(new Date().getFullYear() + 1, 3, 6);
  await MairieCampaign.create([
    {
      commune, title: 'Journée de salubrité de décembre', type: 'salubrite', quartiers: covered.slice(0, 2).map(label), startDate: ago(1), endDate: ahead(1), pmes: pmeIds.slice(0, 2),
      partners: 'Jeunes volontaires du quartier', targetKg: 3000, targetPoints: 12, budget: 4500000, status: 'en_cours', createdByName: by,
      progress: [{ date: ago(1), quartier: label(covered[0]), kg: 1200, points: 5, participants: 46, spent: 1800000, note: 'Forte mobilisation des jeunes', byName: by }],
      history: [h('Planification', covered.slice(0, 2).map(label).join(', '), by, ago(15)), h('Démarrage', undefined, by, ago(1)), h('Suivi', `${label(covered[0])} · 1200 kg · 5 point(s)`, by, ago(1))]
    },
    {
      commune, title: 'Curage des caniveaux avant l’hivernage', type: 'curage_caniveaux', quartiers: covered.map(label), startDate: nextApril, endDate: new Date(nextApril.getTime() + 20 * DAY), pmes: pmeIds,
      targetPoints: 25, budget: 15000000, notes: 'Priorité aux zones inondables. Évacuer les boues vers la décharge sous 48 h.', status: 'planifiée', createdByName: by,
      history: [h('Planification', covered.map(label).join(', '), by, ago(3))]
    }
  ]);

  const criteria = MairieInspection.CRITERIA;
  const grids = [
    { days: 20, pme: 0, fails: {} },
    { days: 8, pme: 1, fails: { proprete: 'Sacs déchirés laissés au sol', epi: 'Deux agents sans gants' }, action: { text: 'Distribuer les gants et repasser nettoyer le point de regroupement.', due: 2 }, status: 'répondu', response: 'Gants distribués à toute l’équipe, point nettoyé le jour même.' },
    { days: 3, pme: 0, fails: { horaires: 'Passage à 14 h au lieu de 7 h', points: 'Point du marché non vidé', vehicule: 'Benne non bâchée', proprete: 'Déchets tombés sur la chaussée', passage: 'Rue secondaire oubliée' }, action: { text: 'Vider le point du marché et bâcher la benne.', due: -1 }, status: 'action_demandée' }
  ];
  for (const g of grids) {
    const pme = pmeOf(g.pme);
    const zone = q(g.pme);
    const items = criteria.map(({ key, label: l }) => ({ key, label: l, result: g.fails[key] ? 'non_conforme' : key === 'dangereux' ? 'na' : 'conforme', comment: g.fails[key] }));
    const applicable = items.filter((i) => i.result !== 'na');
    const score = Math.round((applicable.filter((i) => i.result === 'conforme').length / applicable.length) * 100);
    const result = score >= 80 ? 'conforme' : score >= 50 ? 'à_améliorer' : 'non_conforme';
    const doc = await MairieInspection.create({
      commune, date: ago(g.days), quartier: label(zone), zone: zone._id, pme: pme._id, items, score, result, inspector: mairie._id, inspectorName: by,
      correctiveAction: g.action ? { text: g.action.text, dueDate: ahead(g.action.due) } : undefined,
      pmeResponse: g.response ? { text: g.response, byName: pme.name, at: ago(g.days - 1) } : undefined,
      status: g.status ?? 'clos',
      history: [h('Contrôle', `${score} % · ${result.replace('_', ' ')}`, by, ago(g.days)), ...(g.response ? [h('Réponse de la PME', g.response, pme.name, ago(g.days - 1))] : [])]
    });
    await ActorObservation.create({ commune, actor: pme._id, author: mairie._id, authorName: by, text: `Contrôle ${doc.ref} (${doc.quartier}) : ${score} % · ${result.replace('_', ' ')}` });
  }

  console.log(`Mairie priorité 2 (${commune}) : ${cases.length} dossiers, 2 campagnes, ${grids.length} contrôles.`);
  await mongoose.disconnect();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
