import { DataTypes, literal } from 'sequelize';
import { sequelize } from '../../config/database.js';

// Modelul pentru tabela users, creată de migrarea 20261219090000-create-users.js.
// Tabela și constrângerile (email unic fără majuscule, rol din listă) le definește migrarea.
export const User = sequelize.define(
  'User',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    email: { type: DataTypes.TEXT, allowNull: false },
    passwordHash: { type: DataTypes.TEXT, allowNull: false },
    role: { type: DataTypes.TEXT, allowNull: false, defaultValue: 'analyst' },
    // Completat de baza de date (DEFAULT CURRENT_TIMESTAMP); aplicația nu îl scrie.
    createdAt: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: literal('CURRENT_TIMESTAMP'),
    },
  },
  { tableName: 'users', timestamps: false },
);

export const ROLES = Object.freeze(['analyst', 'admin']);

// Singura formă în care un utilizator iese din server: fără parolă și fără hash.
export function toPublicUser(user) {
  const { id, email, role, createdAt } = user.get ? user.get({ plain: true }) : user;
  return { id, email, role, createdAt };
}
