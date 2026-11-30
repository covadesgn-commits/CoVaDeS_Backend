// Données de démonstration du module PME : employés, équipes, profils et collectes traçables.
// Ne s'exécute que sur une base dont le nom se termine par _demo.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const mongoose = require('mongoose');
const User = require('../models/User.model');
const Zone = require('../models/Zone.model');
const CitizenReport = require('../models/CitizenReport.model');
const Collection = require('../models/Collection.model');
const PmeEmployee = require('../models/PmeEmployee.model');
const PmeTeam = require('../models/PmeTeam.model');

const DAY = 24 * 3600 * 1000;
const ago = (days, hours = 0) => new Date(Date.now() - days * DAY - hours * 3600 * 1000);
const inDays = (days, hour = 8) => {
  const d = new Date(Date.now() + days * DAY);
  d.setHours(hour, 0, 0, 0);
  return d;
};

// Correspondance entre le statut d'un signalement et l'étape de collecte
const FROM_REPORT = { acceptée: 'équipe_affectée', en_route: 'en_route', collectée: 'collectée', livrée_ztt: 'livrée_ztt', tri_effectué: 'clôturée', disponible_matière: 'clôturée', récupéré_usine: 'clôturée' };

async function seedPme(pme, ztt, staff, teamDefs) {
  const employees = {};
  for (const [key, data] of Object.entries(staff)) employees[key] = await PmeEmployee.create({ pme: pme._id, ...data });

  const zones = await Zone.find({ assignedPME: pme._id });
  const teams = [];
  for (const def of teamDefs) {
    teams.push(await PmeTeam.create({
      pme: pme._id,
      name: def.name,
      leader: employees[def.leader]._id,
      members: def.members.map((m) => employees[m]._id),
      vehicle: def.vehicle,
      sharedPhone: def.sharedPhone,
      zones: zones.map((z) => z._id),
    }));
  }

  pme.set('pmeInfo.defaultZtt', ztt._id);
  pme.set('pmeInfo.zoneSettings', zones.map((z, i) => ({
    zone: z._id,
    teams: [teams[i % teams.length]._id],
    vehicleTypes: i % 2 ? ['tricycle', 'charrette'] : ['camion', 'tricycle'],
    frequency: i % 2 ? 'Mardi et vendredi' : 'Lundi, mercredi et samedi',
    serviceTypes: ['Signalements', 'Abonnements ménages'],
    constraints: i % 2 ? 'Ruelles étroites près du marché' : 'Route impraticable en saison des pluies',
    authorizationRef: `CONV-RAT-2025-0${i + 1}`,
    authorizationEnd: inDays(120 + i * 60),
  })));
  await pme.save();

  const actor = { by: pme._id, byName: pme.name, byRole: 'pme' };
  const reports = await CitizenReport.find({ assignedPME: pme._id, status: { $in: Object.keys(FROM_REPORT) } }).populate('citizen', 'name phone');
  let index = 0;
  for (const report of reports) {
    const status = FROM_REPORT[report.status];
    const team = teams[index % teams.length];
    const collector = employees[teamDefs[index % teamDefs.length].members[0]];
    const created = report.createdAt;
    const weight = report.actualWeight || 40 + (index % 5) * 25;
    const history = [{ ...actor, status: 'acceptée', from: 'en_attente', action: 'Signalement accepté', at: new Date(created.getTime() + 2 * 3600 * 1000) }];
    const steps = ['équipe_affectée', 'en_route', 'collectée', 'livrée_ztt', 'réception_confirmée', 'clôturée'];
    const target = steps.indexOf(status);
    steps.slice(0, target + 1).forEach((step, i) => history.push({ ...actor, status: step, from: history[history.length - 1].status, at: new Date(created.getTime() + (4 + i * 3) * 3600 * 1000), ...(step === 'réception_confirmée' ? { byName: 'ZTT de Lambanyi', byRole: 'ztt' } : {}) }));

    const delivered = target >= steps.indexOf('livrée_ztt');
    const confirmed = target >= steps.indexOf('réception_confirmée');
    const received = Math.round(weight * (index % 4 === 0 ? 0.85 : 1));
    const collection = await Collection.create({
      pme: pme._id,
      origin: 'signalement',
      report: report._id,
      zone: report.assignedZone,
      client: { name: report.citizen?.name, phone: report.citizen?.phone },
      location: report.location,
      wasteType: report.category,
      estimatedWeight: weight,
      scheduledDate: new Date(created.getTime() + 6 * 3600 * 1000),
      slot: index % 2 ? '14:00-16:00' : '08:00-10:00',
      team: team._id,
      collector: collector._id,
      vehicle: team.vehicle,
      destinationZtt: ztt._id,
      status,
      collectedWeight: target >= steps.indexOf('collectée') ? weight : undefined,
      collectedAt: target >= steps.indexOf('collectée') ? new Date(created.getTime() + 10 * 3600 * 1000) : undefined,
      observations: target >= steps.indexOf('collectée') ? 'Collecte réalisée, site nettoyé.' : undefined,
      delivery: delivered ? {
        ztt: ztt._id,
        declaredWeight: weight,
        declaredAt: new Date(created.getTime() + 13 * 3600 * 1000),
        declaredBy: pme.name,
        ...(confirmed ? { receivedWeight: received, confirmedAt: new Date(created.getTime() + 16 * 3600 * 1000), confirmedBy: ztt.name, gapReason: received !== weight ? 'Déchets humides, pesée après égouttage' : undefined } : {}),
      } : undefined,
      history,
      createdAt: created,
    });
    report.pmeCollection = collection._id;
    report.pmeHistory.push({ action: 'acceptation', from: 'reçu', to: 'acceptée', by: pme._id, byName: pme.name, at: history[0].at });
    await report.save();
    index += 1;
  }

  // Collectes hors signalement : abonnement, mairie, tournée
  const zone = zones[0];
  if (zone) {
    const base = { pme: pme._id, zone: zone._id, destinationZtt: ztt._id, location: { type: 'Point', coordinates: zone.center?.coordinates, commune: zone.commune, quartier: zone.quartier || zone.name } };
    await Collection.create({ ...base, origin: 'abonnement', client: { name: 'Restaurant Le Damier', phone: '+224621445566' }, wasteType: 'organique', estimatedWeight: 60, scheduledDate: inDays(1), slot: '07:00-09:00', team: teams[0]._id, vehicle: teams[0].vehicle, status: 'équipe_affectée', history: [{ ...actor, status: 'équipe_affectée', action: 'Création', at: ago(1) }] });
    await Collection.create({ ...base, origin: 'mairie', client: { name: 'Mairie de Ratoma', phone: '+224620000002' }, wasteType: 'autre', estimatedWeight: 400, scheduledDate: inDays(2, 9), slot: '09:00-12:00', status: 'planifiée', history: [{ ...actor, status: 'planifiée', action: 'Création', at: ago(0, 5) }] });
    await Collection.create({ ...base, origin: 'tournée', client: { name: 'Tournée du marché' }, wasteType: 'plastique', estimatedWeight: 150, scheduledDate: ago(2), slot: '06:00-08:00', team: teams[teams.length - 1]._id, vehicle: teams[teams.length - 1].vehicle, status: 'équipe_affectée', history: [{ ...actor, status: 'équipe_affectée', action: 'Création', at: ago(4) }] });
    await Collection.create({ ...base, origin: 'client', client: { name: 'École primaire de Kipé', phone: '+224622778899' }, wasteType: 'papier', estimatedWeight: 80, collectedWeight: 75, collectedAt: ago(2), scheduledDate: ago(2), team: teams[0]._id, vehicle: teams[0].vehicle, status: 'livrée_ztt', delivery: { ztt: ztt._id, declaredWeight: 75, declaredAt: ago(1, 20), declaredBy: pme.name }, history: [{ ...actor, status: 'collectée', at: ago(2) }, { ...actor, status: 'livrée_ztt', from: 'collectée', at: ago(1, 20) }] });
  }
}

async function run() {
  const uri = process.env.MONGODB_URI || '';
  if (!/\/[^/?]+_demo(\?|$)/.test(uri)) {
    console.error('Refus : ce script ne s’exécute que sur une base dont le nom se termine par _demo.');
    process.exit(1);
  }
  await mongoose.connect(uri);

  const pme1 = await User.findOne({ phone: '+224620000003' });
  const pme2 = await User.findOne({ phone: '+224620000004' });
  const ztt = await User.findOne({ phone: '+224620000005' });
  if (!pme1 || !pme2 || !ztt) {
    console.error('Comptes de démonstration introuvables : lancez d’abord seed-demo.js.');
    return mongoose.disconnect();
  }
  if (await PmeEmployee.exists({ pme: pme1._id })) {
    console.log('Données du module PME déjà présentes.');
    return mongoose.disconnect();
  }

  pme1.set('pmeInfo.legalName', 'Salubrité Plus SARL');
  pme1.set('pmeInfo.address', 'Carrefour Kipé, Ratoma, Conakry');
  pme1.set('pmeInfo.rccm', 'GN.TCC.2024.B.04512');
  pme1.set('pmeInfo.nif', '412 586 903');
  pme1.set('pmeInfo.services', ['Pré-collecte ménages', 'Collecte des signalements', 'Collecte commerces']);
  pme1.set('pmeInfo.openingHours', '06:00 - 18:00');
  pme1.set('pmeInfo.collectionDays', ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi']);
  pme1.set('pmeInfo.contacts', [{ name: 'Fodé Camara', role: 'Directeur', phone: '+224620000003' }, { name: 'Kadiatou Barry', role: 'Responsable des opérations', phone: '+224628112233' }]);

  await seedPme(pme1, ztt, {
    sekou: { name: 'Sékou Condé', phone: '+224625001122', role: 'chef_equipe', equipment: [{ item: 'Gants' }, { item: 'Bottes' }, { item: 'Gilet' }], trainings: [{ title: 'Déchets dangereux' }] },
    moussa: { name: 'Moussa Keïta', phone: '+224625003344', role: 'collecteur', equipment: [{ item: 'Gants' }, { item: 'Masque' }] },
    abdoulaye: { name: 'Abdoulaye Diallo', role: 'collecteur', equipment: [{ item: 'Gants' }] },
    mariame: { name: 'Mariame Bangoura', phone: '+224625005566', role: 'chef_equipe', equipment: [{ item: 'Gants' }, { item: 'Gilet' }] },
    ousmane: { name: 'Ousmane Touré', phone: '+224625007788', role: 'chauffeur', trainings: [{ title: 'Conduite du tricycle' }] },
    kabine: { name: 'Kabiné Kaba', role: 'collecteur', availability: 'conge' },
  }, [
    { name: 'Équipe Kipé', leader: 'sekou', members: ['sekou', 'moussa', 'abdoulaye'], vehicle: 'Tricycle TR-01', sharedPhone: '+224625001122' },
    { name: 'Équipe Kaporo', leader: 'mariame', members: ['mariame', 'ousmane', 'kabine'], vehicle: 'Camion RC-3305-C', sharedPhone: '+224625005566' },
  ]);

  pme2.set('pmeInfo.legalName', 'Ratoma Propre SA');
  pme2.set('pmeInfo.address', 'Lambanyi, Ratoma, Conakry');
  await seedPme(pme2, ztt, {
    lamine: { name: 'Lamine Soumah', phone: '+224626001122', role: 'chef_equipe' },
    yaya: { name: 'Yaya Camara', role: 'collecteur' },
    nene: { name: 'Néné Diallo', phone: '+224626003344', role: 'chauffeur' },
  }, [{ name: 'Équipe Lambanyi', leader: 'lamine', members: ['lamine', 'yaya', 'nene'], vehicle: 'Moto avec remorque', sharedPhone: '+224626001122' }]);

  console.log('Module PME : employés, équipes, zones et collectes de démonstration créés.');
  await mongoose.disconnect();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
