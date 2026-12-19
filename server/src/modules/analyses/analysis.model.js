import { DataTypes, literal } from 'sequelize';
import { sequelize } from '../../config/database.js';

// Modelele Sequelize pentru tabelele create de migrări (docs/architecture.md).
// Tabelele și constrângerile le definesc migrările; aici doar descriem coloanele, ca să putem
// citi și scrie rânduri fără SQL de mână. Nu se folosește sequelize.sync().

export const Analysis = sequelize.define(
  'Analysis',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    ownerId: { type: DataTypes.INTEGER, allowNull: false },
    datasetId: { type: DataTypes.INTEGER, allowNull: false },
    name: { type: DataTypes.TEXT, allowNull: false },
    // Text JSON; serviciul îl serializează la scriere și îl parsează la citire.
    config: { type: DataTypes.TEXT, allowNull: false },
    status: { type: DataTypes.TEXT, allowNull: false },
    version: { type: DataTypes.INTEGER, allowNull: false },
  },
  { tableName: 'analyses', timestamps: false },
);

export const AnalysisTransition = sequelize.define(
  'AnalysisTransition',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    analysisId: { type: DataTypes.INTEGER, allowNull: false },
    fromStatus: { type: DataTypes.TEXT, allowNull: false },
    toStatus: { type: DataTypes.TEXT, allowNull: false },
    actorId: { type: DataTypes.INTEGER, allowNull: false },
    comment: { type: DataTypes.TEXT, allowNull: true },
    // Completat de baza de date, ca în migrare (DEFAULT CURRENT_TIMESTAMP); aplicația nu îl scrie.
    createdAt: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: literal('CURRENT_TIMESTAMP'),
    },
  },
  { tableName: 'analysis_transitions', timestamps: false },
);
