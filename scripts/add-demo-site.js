// Données de démonstration du site public : une actualité publiée et un message de contact.
// Ne s'exécute que sur une base dont le nom se termine par _demo. Sans effet si déjà présentes.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const mongoose = require('mongoose');
const User = require('../models/User.model');
const Article = require('../models/Article.model');
const ContactMessage = require('../models/ContactMessage.model');

async function run() {
  const uri = process.env.MONGODB_URI || '';
  if (!/\/[^/?]+_demo(\?|$)/.test(uri)) {
    console.error('Refus : ce script ne s’exécute que sur une base dont le nom se termine par _demo.');
    process.exit(1);
  }
  await mongoose.connect(uri);
  if (await Article.exists({ slug: 'ratoma-premiers-quartiers-couverts' })) {
    console.log('Données du site public déjà présentes.');
    return mongoose.disconnect();
  }
  const admin = await User.findOne({ role: 'admin' });
  await Article.create({
    title: 'Ratoma : les premiers quartiers couverts par CoVaDeS',
    slug: 'ratoma-premiers-quartiers-couverts',
    summary: 'Kipé, Kaporo, Koloma et Lambanyi sont desservis par deux PME agréées par la mairie, avec un centre de tri à Lambanyi.',
    body: [
      'La commune de Ratoma est la première à utiliser CoVaDeS de bout en bout. Les signalements des habitants sont transmis aux PME agréées par la mairie pour chaque quartier.',
      'Les déchets collectés sont pesés à leur arrivée au centre de tri de Lambanyi, puis triés par matière. Les lots de plastique sont déjà transformés par une usine partenaire en pavés et en seaux.',
      '(Article de démonstration.)',
    ].join('\n\n'),
    commune: 'Ratoma',
    status: 'publié',
    publishedAt: new Date(Date.now() - 2 * 24 * 3600 * 1000),
    author: admin?._id,
    authorName: admin?.name || 'Administration CoVaDeS',
  });
  await ContactMessage.create({
    name: 'Mairie de Matam',
    profile: 'Mairie',
    commune: 'Matam',
    phone: '+224620000099',
    message: 'Bonjour, la commune de Matam souhaite rejoindre CoVaDeS. Pouvez-vous nous présenter la plateforme ? (message de démonstration)',
  });
  console.log('Site public : 1 actualité publiée, 1 message de contact.');
  await mongoose.disconnect();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
