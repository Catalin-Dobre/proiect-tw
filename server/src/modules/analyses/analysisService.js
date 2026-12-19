import { Op, UniqueConstraintError } from 'sequelize';
import { sequelize } from '../../config/database.js';
import { AppError } from '../../utils/AppError.js';
import { Analysis, AnalysisTransition } from './analysis.model.js';
import {
  parseIdParam,
  validateCreateBody,
  validateTransitionBody,
  validateUpdateBody,
} from './analysisInput.js';
import {
  STATUS,
  applyTransition,
  assertDeletable,
  assertEditable,
} from './analysisStateMachine.js';
import { validateConfig } from './analysisValidation.js';
import { datasetExists } from './datasetLookup.js';

// Logica de business pentru analize. Nu cunoaște HTTP: primește utilizatorul curent ca
// `actor = { id, role }` (rutele îl iau din req.user) și aruncă AppError.
//
// Ordinea verificărilor într-o operație pe o analiză existentă:
//   404 (analiza nu există sau nu o poți vedea) -> 403 (o vezi, dar nu ai drept) ->
//   409 (starea nu permite) -> 400 (date invalide) -> 409 (versiune veche).
// Astfel, cine nu are voie să vadă o analiză nu află nici măcar că există.

const isAdmin = (actor) => actor.role === 'admin';
const isOwner = (row, actor) => row.ownerId === actor.id;

// Regula de vizibilitate: proprietarul și adminul văd tot; ceilalți doar analizele PUBLISHED.
// Analizele ARCHIVED ale altora nu se văd: arhivarea le scoate din uz.
function canView(row, actor) {
  return isAdmin(actor) || isOwner(row, actor) || row.status === STATUS.PUBLISHED;
}

function assertOwnerOrAdmin(row, actor) {
  if (!isOwner(row, actor) && !isAdmin(actor)) {
    throw new AppError('FORBIDDEN', 'Nu ai dreptul să faci această operație pe analiza altcuiva');
  }
}

const staleVersion = () =>
  new AppError('CONFLICT', 'Analiza a fost modificată între timp; reîncarcă-o și încearcă din nou');

// Încarcă o analiză pe care actorul are voie s-o vadă; altfel 404, la fel ca pentru una inexistentă.
async function loadVisible(actor, rawId) {
  const row = await Analysis.findByPk(parseIdParam(rawId));
  if (!row || !canView(row, actor)) throw new AppError('NOT_FOUND', 'Analiza nu există');
  return row;
}

function toDto(row) {
  const { config, ...rest } = row.get({ plain: true });
  return { ...rest, config: JSON.parse(config) };
}

// Numele e unic per proprietar (UNIQUE (ownerId, name)); încălcarea devine 409.
function mapDbError(err) {
  if (err instanceof UniqueConstraintError) {
    return new AppError('CONFLICT', 'Ai deja o analiză cu acest nume', [
      { field: 'name', message: 'Numele trebuie să fie unic' },
    ]);
  }
  return err;
}

/** GET /api/analyses: analizele proprii plus cele PUBLISHED ale altora; adminul le vede pe toate. */
export async function listAnalyses(actor) {
  const where = isAdmin(actor)
    ? {}
    : { [Op.or]: [{ ownerId: actor.id }, { status: STATUS.PUBLISHED }] };
  const rows = await Analysis.findAll({ where, order: [['id', 'ASC']] });
  return rows.map(toDto);
}

/** GET /api/analyses/:id */
export async function getAnalysis(actor, rawId) {
  return toDto(await loadVisible(actor, rawId));
}

/** POST /api/analyses: creează o analiză în DRAFT, cu versiunea 1. */
export async function createAnalysis(actor, body) {
  const input = validateCreateBody(body);

  if (!(await datasetExists(input.datasetId))) {
    throw new AppError('VALIDATION_ERROR', 'Set de date inexistent', [
      { field: 'datasetId', message: 'Setul de date nu există' },
    ]);
  }

  try {
    const row = await Analysis.create({
      ownerId: actor.id,
      datasetId: input.datasetId,
      name: input.name,
      config: JSON.stringify(input.config),
      status: STATUS.DRAFT,
      version: 1,
    });
    return toDto(row);
  } catch (err) {
    throw mapDbError(err);
  }
}

/** PATCH /api/analyses/:id: schimbă numele și/sau configurația, doar în DRAFT. */
export async function updateAnalysis(actor, rawId, body) {
  const row = await loadVisible(actor, rawId);
  assertOwnerOrAdmin(row, actor);
  // Invarianta: o analiză care a trecut de DRAFT nu se mai modifică, indiferent cine cere.
  assertEditable(row.status);

  const input = validateUpdateBody(body);
  if (input.version !== row.version) throw staleVersion();

  const values = { version: row.version + 1 };
  if (input.name !== undefined) values.name = input.name;
  if (input.config !== undefined) values.config = JSON.stringify(input.config);

  let changed;
  try {
    // Condițiile din WHERE fac verificarea atomică: dacă între timp analiza s-a schimbat,
    // nu se modifică niciun rând.
    [changed] = await Analysis.update(values, {
      where: { id: row.id, version: row.version, status: STATUS.DRAFT },
    });
  } catch (err) {
    throw mapDbError(err);
  }
  if (changed === 0) throw staleVersion();

  return toDto(await Analysis.findByPk(row.id));
}

/** DELETE /api/analyses/:id: doar în DRAFT sau REJECTED. Istoricul se șterge odată cu ea. */
export async function deleteAnalysis(actor, rawId) {
  const row = await loadVisible(actor, rawId);
  assertOwnerOrAdmin(row, actor);
  assertDeletable(row.status);

  const deleted = await Analysis.destroy({ where: { id: row.id, status: row.status } });
  if (deleted === 0) throw staleVersion();
}

/** POST /api/analyses/:id/transitions: { action, version, comment? } */
export async function transitionAnalysis(actor, rawId, body) {
  const row = await loadVisible(actor, rawId);
  const input = validateTransitionBody(body);

  // Verifică acțiunea, drepturile, comentariul și starea; nu modifică nimic.
  const transition = applyTransition({
    status: row.status,
    action: input.action,
    actor,
    ownerId: row.ownerId,
    comment: input.comment,
  });

  if (input.version !== row.version) throw staleVersion();

  if (transition.action === 'submit') {
    // O analiză se trimite spre publicare doar cu o configurație validă pe un set de date existent.
    validateConfig(JSON.parse(row.config));
    if (!(await datasetExists(row.datasetId))) {
      throw new AppError('VALIDATION_ERROR', 'Set de date inexistent', [
        { field: 'datasetId', message: 'Setul de date nu există' },
      ]);
    }
  }

  // Schimbarea de stare și rândul din istoric se salvează împreună sau deloc. Un dublu-click
  // pe „Publică" trimite două cereri cu aceeași versiune: prima reușește și crește versiunea,
  // a doua nu mai găsește rândul cu versiunea veche și primește 409, deci nu apar două tranziții.
  await sequelize.transaction(async (transaction) => {
    const [changed] = await Analysis.update(
      { status: transition.to, version: row.version + 1 },
      { where: { id: row.id, version: row.version, status: transition.from }, transaction },
    );
    if (changed === 0) throw staleVersion();

    await AnalysisTransition.create(
      {
        analysisId: row.id,
        fromStatus: transition.from,
        toStatus: transition.to,
        actorId: actor.id,
        comment: transition.comment,
      },
      { transaction },
    );
  });

  return toDto(await Analysis.findByPk(row.id));
}

/** GET /api/analyses/:id/history: doar proprietarul și adminul. */
export async function getHistory(actor, rawId) {
  const row = await loadVisible(actor, rawId);
  assertOwnerOrAdmin(row, actor);

  const rows = await AnalysisTransition.findAll({
    where: { analysisId: row.id },
    order: [['id', 'ASC']],
  });
  return rows.map((transition) => transition.get({ plain: true }));
}
