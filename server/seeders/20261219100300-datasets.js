// Seturile de date sintetice: 100.000 + 20.000 de vânzări, generate cu seed fix.
// Rulează după 20261219090100-demo-users.js, pentru că setul aparține contului de admin.
// Logica e în src/seed/datasets.js; aici doar o legăm de sequelize-cli.
import { DEFAULT_DATASETS, removeDatasets, seedDatasets } from '../src/seed/datasets.js';
import { User } from '../src/modules/users/user.model.js';

const OWNER_EMAIL = 'admin@example.com';

export async function up() {
  const owner = await User.findOne({ where: { email: OWNER_EMAIL } });
  if (!owner) {
    throw new Error(`Lipsește contul ${OWNER_EMAIL}. Rulați întâi seeder-ul cu utilizatori.`);
  }
  await seedDatasets(owner.id);
}

export async function down() {
  await removeDatasets(DEFAULT_DATASETS.map((spec) => spec.name));
}
