import { DataTypes } from 'sequelize';
import { sequelize } from '../../config/database.js';

// Modelele pentru tabelele datasets și records (docs/architecture.md).
// Tabelele, constrângerile CHECK și indexurile le creează migrările; aici doar descriem
// coloanele, ca să putem citi și scrie rânduri fără SQL de mână. Nu se folosește sync().

export const CURRENCIES = Object.freeze(['EUR', 'RON', 'USD', 'GBP']);

export const Dataset = sequelize.define(
  'Dataset',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    name: { type: DataTypes.TEXT, allowNull: false },
    description: { type: DataTypes.TEXT, allowNull: true },
    source: { type: DataTypes.TEXT, allowNull: true },
    currency: { type: DataTypes.TEXT, allowNull: false },
    rowCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    createdBy: { type: DataTypes.INTEGER, allowNull: false },
  },
  { tableName: 'datasets', timestamps: false },
);

export const Record = sequelize.define(
  'Record',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    datasetId: { type: DataTypes.INTEGER, allowNull: false },
    date: { type: DataTypes.TEXT, allowNull: false },
    region: { type: DataTypes.TEXT, allowNull: false },
    category: { type: DataTypes.TEXT, allowNull: false },
    product: { type: DataTypes.TEXT, allowNull: false },
    channel: { type: DataTypes.TEXT, allowNull: false },
    quantity: { type: DataTypes.INTEGER, allowNull: false },
    unitPriceCents: { type: DataTypes.INTEGER, allowNull: false },
  },
  { tableName: 'records', timestamps: false },
);

Dataset.hasMany(Record, { foreignKey: 'datasetId', as: 'records' });
Record.belongsTo(Dataset, { foreignKey: 'datasetId', as: 'dataset' });
