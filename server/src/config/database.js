import { Sequelize } from 'sequelize';
import { env } from './env.js';

// Conexiunea se dă ca obiect, nu ca URL: Node 26 respinge adresa 'sqlite::memory:'.
// Cheile străine sunt activate de Sequelize la fiecare conexiune (PRAGMA foreign_keys = ON).
export const sequelize = new Sequelize({
  dialect: 'sqlite',
  storage: env.dbStorage,
  // Fără SQL în loguri: interogările pot conține date ale utilizatorilor.
  logging: false,
});
