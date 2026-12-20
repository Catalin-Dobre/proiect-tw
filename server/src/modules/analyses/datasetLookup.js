import { sequelize } from '../../config/database.js';

// Singurul loc în care modulul analyses atinge tabela datasets, care aparține modulului lui Vali.
// Arhitectura cere ca un modul să folosească alt modul prin serviciul acestuia. Până apare
// serviciul de seturi de date, verificarea e aici; când apare, doar corpul acestei funcții se schimbă.
export async function datasetExists(id) {
  const rows = await sequelize.query('SELECT 1 AS found FROM datasets WHERE id = ?', {
    replacements: [id],
    type: 'SELECT',
  });
  return rows.length > 0;
}
