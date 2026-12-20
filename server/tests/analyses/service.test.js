import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sequelize } from '../../src/config/database.js';
import { Analysis } from '../../src/modules/analyses/analysis.model.js';
import {
  createAnalysis,
  deleteAnalysis,
  getAnalysis,
  getHistory,
  listAnalyses,
  transitionAnalysis,
  updateAnalysis,
} from '../../src/modules/analyses/analysisService.js';
import { createSchema, dropSchema, insertDataset, insertUser } from './helpers/schema.js';

// Teste de integrare pentru serviciul de analize: logica de business + baza de date reală (în memorie).

const CONFIG = { groupBy: 'month', metric: 'revenue', chartType: 'bar' };
const NORMALIZED_CONFIG = { ...CONFIG, filters: {} };
const STATES = ['DRAFT', 'SUBMITTED', 'PUBLISHED', 'REJECTED', 'ARCHIVED'];

let ana; // analist, proprietarul analizelor din teste
let bob; // alt analist
let admin;
let datasetId;

// Verifică o eroare AppError cu codul și statusul așteptate.
const failsWith = (promise, code, status) =>
  expect(promise).rejects.toMatchObject({ name: 'AppError', code, status });

const create = (actor = ana, name = 'Raport', extra = {}) =>
  createAnalysis(actor, { name, datasetId, config: CONFIG, ...extra });

const act = (actor, analysis, action, comment) =>
  transitionAnalysis(actor, analysis.id, { action, version: analysis.version, comment });

// Pașii prin care ajunge o analiză într-o anumită stare, pornind din DRAFT.
const PATHS = {
  DRAFT: [],
  SUBMITTED: [[() => ana, 'submit']],
  PUBLISHED: [
    [() => ana, 'submit'],
    [() => admin, 'publish'],
  ],
  REJECTED: [
    [() => ana, 'submit'],
    [() => admin, 'reject', 'Nu are sens'],
  ],
  ARCHIVED: [
    [() => ana, 'submit'],
    [() => admin, 'publish'],
    [() => ana, 'archive'],
  ],
};

// Creează o analiză a lui Ana și o duce în starea cerută, prin serviciu (cu istoric real).
async function createInState(state, name = `Analiză ${state}`) {
  let analysis = await create(ana, name);
  for (const [who, action, comment] of PATHS[state]) {
    analysis = await act(who(), analysis, action, comment);
  }
  expect(analysis.status).toBe(state);
  return analysis;
}

const rowOf = async (id) => {
  const [row] = await sequelize.query('SELECT * FROM analyses WHERE id = ?', {
    replacements: [id],
    type: 'SELECT',
  });
  return row;
};

const count = async (table) => {
  const [row] = await sequelize.query(`SELECT COUNT(*) AS n FROM ${table}`, { type: 'SELECT' });
  return row.n;
};

beforeAll(async () => {
  await createSchema();
});

afterAll(async () => {
  await dropSchema();
});

beforeEach(async () => {
  await sequelize.query('DELETE FROM analyses');
  await sequelize.query('DELETE FROM datasets');
  await sequelize.query('DELETE FROM users');
  ana = { id: await insertUser('ana@example.com'), role: 'analyst' };
  bob = { id: await insertUser('bob@example.com'), role: 'analyst' };
  admin = { id: await insertUser('admin@example.com', 'admin'), role: 'admin' };
  datasetId = await insertDataset('Vânzări 2026', admin.id);
});

describe('createAnalysis', () => {
  it('creează o analiză în DRAFT, cu versiunea 1 și configurația normalizată', async () => {
    const analysis = await create(ana, '  Vânzări pe lună ');

    expect(analysis).toEqual({
      id: expect.any(Number),
      ownerId: ana.id,
      datasetId,
      name: 'Vânzări pe lună',
      config: NORMALIZED_CONFIG,
      status: 'DRAFT',
      version: 1,
    });
  });

  it('salvează configurația ca JSON, nu ca text arbitrar', async () => {
    const analysis = await create();
    const row = await rowOf(analysis.id);

    expect(JSON.parse(row.config)).toEqual(NORMALIZED_CONFIG);
  });

  it('proprietarul vine din actor, nu din corp', async () => {
    await failsWith(create(ana, 'A', { ownerId: bob.id }), 'VALIDATION_ERROR', 400);
    expect((await create(ana)).ownerId).toBe(ana.id);
  });

  it('nu poate seta singur starea sau versiunea', async () => {
    await failsWith(create(ana, 'A', { status: 'PUBLISHED' }), 'VALIDATION_ERROR', 400);
    await failsWith(create(ana, 'B', { version: 9 }), 'VALIDATION_ERROR', 400);
    expect(await count('analyses')).toBe(0);
  });

  it('respinge date invalide cu 400', async () => {
    await failsWith(create(ana, ''), 'VALIDATION_ERROR', 400);
    await failsWith(
      createAnalysis(ana, { name: 'A', datasetId, config: { ...CONFIG, metric: 'profit' } }),
      'VALIDATION_ERROR',
      400,
    );
    await failsWith(createAnalysis(ana, null), 'VALIDATION_ERROR', 400);
  });

  it('respinge un set de date inexistent cu 400, pe câmpul datasetId', async () => {
    const err = await create(ana, 'A', { datasetId: 9999 }).catch((e) => e);

    expect(err).toMatchObject({ code: 'VALIDATION_ERROR', status: 400 });
    expect(err.details).toEqual([expect.objectContaining({ field: 'datasetId' })]);
  });

  it('respinge un nume duplicat al aceluiași proprietar cu 409', async () => {
    await create(ana, 'Raport');

    await failsWith(create(ana, 'Raport'), 'CONFLICT', 409);
  });

  it('acceptă același nume la proprietari diferiți', async () => {
    await create(ana, 'Raport');

    await expect(create(bob, 'Raport')).resolves.toMatchObject({ ownerId: bob.id });
  });
});

describe('vizibilitate: getAnalysis și listAnalyses', () => {
  // Cine ce vede, pentru fiecare stare a unei analize a lui Ana.
  it.each(STATES)('analiza %s: proprietarul și adminul o văd', async (state) => {
    const analysis = await createInState(state);

    await expect(getAnalysis(ana, analysis.id)).resolves.toMatchObject({ id: analysis.id });
    await expect(getAnalysis(admin, analysis.id)).resolves.toMatchObject({ id: analysis.id });
  });

  it.each(STATES)('analiza %s: alt analist o vede doar dacă e PUBLISHED', async (state) => {
    const analysis = await createInState(state);

    if (state === 'PUBLISHED') {
      await expect(getAnalysis(bob, analysis.id)).resolves.toMatchObject({ status: 'PUBLISHED' });
    } else {
      await failsWith(getAnalysis(bob, analysis.id), 'NOT_FOUND', 404);
    }
  });

  it('o analiză invizibilă răspunde la fel ca una inexistentă', async () => {
    const hidden = await createInState('DRAFT');
    const hiddenError = await getAnalysis(bob, hidden.id).catch((e) => e);
    const missingError = await getAnalysis(bob, 99999).catch((e) => e);

    expect(hiddenError.status).toBe(404);
    expect(hiddenError.message).toBe(missingError.message);
  });

  it('respinge un id invalid cu 400', async () => {
    await failsWith(getAnalysis(ana, 'abc'), 'VALIDATION_ERROR', 400);
    await failsWith(getAnalysis(ana, '0'), 'VALIDATION_ERROR', 400);
  });

  it('configurația se întoarce ca obiect, nu ca text', async () => {
    const analysis = await create();

    expect((await getAnalysis(ana, analysis.id)).config).toEqual(NORMALIZED_CONFIG);
  });

  it('lista unui analist: analizele proprii și cele PUBLISHED ale altora', async () => {
    const own = await createInState('DRAFT', 'A1 DRAFT');
    const bobsPublished = await createInState('PUBLISHED', 'unused');
    await sequelize.query('UPDATE analyses SET ownerId = ? WHERE id = ?', {
      replacements: [bob.id, bobsPublished.id],
    });
    // Analizele lui Bob care nu se văd pentru Ana, fiecare în altă stare.
    for (const state of ['DRAFT', 'SUBMITTED', 'REJECTED', 'ARCHIVED']) {
      const analysis = await createInState(state, `Bob ${state}`);
      await sequelize.query('UPDATE analyses SET ownerId = ? WHERE id = ?', {
        replacements: [bob.id, analysis.id],
      });
    }

    const visible = await listAnalyses(ana);

    expect(visible.map((a) => a.id)).toEqual([own.id, bobsPublished.id]);
  });

  it('lista adminului conține toate analizele', async () => {
    for (const state of STATES) await createInState(state);

    expect(await listAnalyses(admin)).toHaveLength(STATES.length);
  });

  it('lista e goală când nu există nimic și e ordonată după id', async () => {
    expect(await listAnalyses(ana)).toEqual([]);
    const first = await create(ana, 'Prima');
    const second = await create(ana, 'A doua');

    expect((await listAnalyses(ana)).map((a) => a.id)).toEqual([first.id, second.id]);
  });
});

describe('updateAnalysis', () => {
  it('schimbă numele și configurația și crește versiunea', async () => {
    const analysis = await create();
    const newConfig = { ...CONFIG, groupBy: 'region', filters: { channel: 'online' } };

    const updated = await updateAnalysis(ana, analysis.id, {
      version: 1,
      name: 'Nou',
      config: newConfig,
    });

    expect(updated).toMatchObject({ name: 'Nou', config: newConfig, version: 2, status: 'DRAFT' });
    expect(await getAnalysis(ana, analysis.id)).toEqual(updated);
  });

  it('schimbă doar ce i se cere', async () => {
    const analysis = await create();

    const updated = await updateAnalysis(ana, analysis.id, { version: 1, name: 'Doar numele' });

    expect(updated.config).toEqual(NORMALIZED_CONFIG);
  });

  it('permite editări succesive, fiecare cu versiunea curentă', async () => {
    const analysis = await create();
    const v2 = await updateAnalysis(ana, analysis.id, { version: 1, name: 'v2' });
    const v3 = await updateAnalysis(ana, analysis.id, { version: v2.version, name: 'v3' });

    expect(v3).toMatchObject({ name: 'v3', version: 3 });
  });

  it('adminul poate edita o analiză DRAFT a altcuiva', async () => {
    const analysis = await create();

    await expect(
      updateAnalysis(admin, analysis.id, { version: 1, name: 'Editat de admin' }),
    ).resolves.toMatchObject({ name: 'Editat de admin', ownerId: ana.id });
  });

  it('alt analist: 404 la o analiză invizibilă', async () => {
    const analysis = await create();

    await failsWith(updateAnalysis(bob, analysis.id, { version: 1, name: 'X' }), 'NOT_FOUND', 404);
  });

  it('alt analist: 403 la o analiză PUBLISHED pe care o vede dar nu o deține', async () => {
    const analysis = await createInState('PUBLISHED');

    await failsWith(updateAnalysis(bob, analysis.id, { version: 3, name: 'X' }), 'FORBIDDEN', 403);
  });

  it.each(STATES.filter((s) => s !== 'DRAFT'))(
    'respinge editarea în starea %s cu 409, pentru proprietar și pentru admin',
    async (state) => {
      const analysis = await createInState(state);
      const body = { version: analysis.version, name: 'Modificat' };

      await failsWith(updateAnalysis(ana, analysis.id, body), 'CONFLICT', 409);
      await failsWith(updateAnalysis(admin, analysis.id, body), 'CONFLICT', 409);
    },
  );

  it.each(['PUBLISHED', 'ARCHIVED'])(
    'invarianta: analiza %s rămâne neschimbată în baza de date după încercări de editare',
    async (state) => {
      const analysis = await createInState(state);
      const before = await rowOf(analysis.id);

      await updateAnalysis(ana, analysis.id, {
        version: analysis.version,
        name: 'Hack',
        config: { ...CONFIG, metric: 'count' },
      }).catch(() => {});
      await updateAnalysis(admin, analysis.id, { version: analysis.version, name: 'Hack' }).catch(
        () => {},
      );

      expect(await rowOf(analysis.id)).toEqual(before);
    },
  );

  it('respinge o versiune veche cu 409 și nu modifică nimic', async () => {
    const analysis = await create();
    await updateAnalysis(ana, analysis.id, { version: 1, name: 'v2' });

    await failsWith(updateAnalysis(ana, analysis.id, { version: 1, name: 'v3' }), 'CONFLICT', 409);
    expect((await getAnalysis(ana, analysis.id)).name).toBe('v2');
  });

  it('respinge o versiune din viitor cu 409', async () => {
    const analysis = await create();

    await failsWith(updateAnalysis(ana, analysis.id, { version: 5, name: 'X' }), 'CONFLICT', 409);
  });

  it('respinge corpuri invalide cu 400', async () => {
    const analysis = await create();

    await failsWith(updateAnalysis(ana, analysis.id, { name: 'X' }), 'VALIDATION_ERROR', 400);
    await failsWith(updateAnalysis(ana, analysis.id, { version: 1 }), 'VALIDATION_ERROR', 400);
    await failsWith(
      updateAnalysis(ana, analysis.id, { version: 1, status: 'PUBLISHED' }),
      'VALIDATION_ERROR',
      400,
    );
    await failsWith(
      updateAnalysis(ana, analysis.id, { version: 1, config: { ...CONFIG, groupBy: 'day' } }),
      'VALIDATION_ERROR',
      400,
    );
  });

  it('respinge un nume deja folosit de același proprietar cu 409', async () => {
    await create(ana, 'Existent');
    const other = await create(ana, 'Altul');

    await failsWith(
      updateAnalysis(ana, other.id, { version: 1, name: 'Existent' }),
      'CONFLICT',
      409,
    );
    expect((await getAnalysis(ana, other.id)).version).toBe(1);
  });

  it('o analiză inexistentă dă 404', async () => {
    await failsWith(updateAnalysis(ana, 99999, { version: 1, name: 'X' }), 'NOT_FOUND', 404);
  });
});

describe('deleteAnalysis', () => {
  it.each(['DRAFT', 'REJECTED'])('proprietarul poate șterge o analiză %s', async (state) => {
    const analysis = await createInState(state);

    await deleteAnalysis(ana, analysis.id);

    await failsWith(getAnalysis(ana, analysis.id), 'NOT_FOUND', 404);
  });

  it.each(['SUBMITTED', 'PUBLISHED', 'ARCHIVED'])(
    'respinge ștergerea unei analize %s cu 409',
    async (state) => {
      const analysis = await createInState(state);

      await failsWith(deleteAnalysis(ana, analysis.id), 'CONFLICT', 409);
      await failsWith(deleteAnalysis(admin, analysis.id), 'CONFLICT', 409);
      expect(await rowOf(analysis.id)).toBeDefined();
    },
  );

  it('ștergerea unei analize respinse șterge și istoricul ei', async () => {
    const analysis = await createInState('REJECTED');
    expect(await count('analysis_transitions')).toBe(2);

    await deleteAnalysis(ana, analysis.id);

    expect(await count('analysis_transitions')).toBe(0);
  });

  it('adminul poate șterge o analiză DRAFT a altcuiva', async () => {
    const analysis = await create();

    await deleteAnalysis(admin, analysis.id);

    expect(await count('analyses')).toBe(0);
  });

  it('alt analist: 404 la o analiză invizibilă, 403 la una PUBLISHED', async () => {
    const draft = await create(ana, 'Draft');
    const published = await createInState('PUBLISHED');

    await failsWith(deleteAnalysis(bob, draft.id), 'NOT_FOUND', 404);
    await failsWith(deleteAnalysis(bob, published.id), 'FORBIDDEN', 403);
    expect(await count('analyses')).toBe(2);
  });

  it('o analiză inexistentă sau un id invalid dau 404, respectiv 400', async () => {
    await failsWith(deleteAnalysis(ana, 99999), 'NOT_FOUND', 404);
    await failsWith(deleteAnalysis(ana, 'x'), 'VALIDATION_ERROR', 400);
  });
});

describe('transitionAnalysis: ciclul de viață', () => {
  it('parcurge DRAFT -> SUBMITTED -> PUBLISHED -> ARCHIVED, cu versiunea crescând cu 1', async () => {
    const draft = await create();
    const submitted = await act(ana, draft, 'submit');
    const published = await act(admin, submitted, 'publish');
    const archived = await act(ana, published, 'archive');

    expect([draft, submitted, published, archived].map((a) => a.status)).toEqual([
      'DRAFT',
      'SUBMITTED',
      'PUBLISHED',
      'ARCHIVED',
    ]);
    expect([draft, submitted, published, archived].map((a) => a.version)).toEqual([1, 2, 3, 4]);
  });

  it('respinge, apoi proprietarul corectează și retrimite', async () => {
    const submitted = await act(ana, await create(), 'submit');
    const rejected = await act(admin, submitted, 'reject', 'Metrica nu are sens aici');
    const revised = await act(ana, rejected, 'revise');
    const edited = await updateAnalysis(ana, revised.id, {
      version: revised.version,
      config: { ...CONFIG, metric: 'quantity' },
    });
    const resubmitted = await act(ana, edited, 'submit');

    expect(resubmitted).toMatchObject({ status: 'SUBMITTED', version: 6 });
    expect(resubmitted.config.metric).toBe('quantity');
  });

  it('adminul poate arhiva o analiză publicată a altcuiva', async () => {
    const published = await createInState('PUBLISHED');

    await expect(act(admin, published, 'archive')).resolves.toMatchObject({ status: 'ARCHIVED' });
  });

  it('respinge acțiuni care nu se potrivesc cu starea curentă cu 409', async () => {
    const draft = await create();

    await failsWith(act(admin, draft, 'publish'), 'CONFLICT', 409);
    await failsWith(act(ana, draft, 'archive'), 'CONFLICT', 409);
    await failsWith(act(ana, draft, 'revise'), 'CONFLICT', 409);
    expect((await getAnalysis(ana, draft.id)).status).toBe('DRAFT');
  });

  it('un analist nu poate publica sau respinge (403), nici propria analiză', async () => {
    const submitted = await createInState('SUBMITTED');

    await failsWith(act(ana, submitted, 'publish'), 'FORBIDDEN', 403);
    await failsWith(act(ana, submitted, 'reject', 'motiv'), 'FORBIDDEN', 403);
    expect((await getAnalysis(ana, submitted.id)).status).toBe('SUBMITTED');
  });

  it('un analist nu poate trimite sau arhiva analiza altcuiva', async () => {
    const draft = await create();
    const published = await createInState('PUBLISHED');

    await failsWith(act(bob, draft, 'submit'), 'NOT_FOUND', 404);
    await failsWith(act(bob, published, 'archive'), 'FORBIDDEN', 403);
  });

  it('respingerea cere comentariu (400) și nu schimbă nimic fără el', async () => {
    const submitted = await createInState('SUBMITTED');

    await failsWith(act(admin, submitted, 'reject'), 'VALIDATION_ERROR', 400);
    await failsWith(act(admin, submitted, 'reject', '   '), 'VALIDATION_ERROR', 400);
    expect((await getAnalysis(admin, submitted.id)).status).toBe('SUBMITTED');
    expect(await count('analysis_transitions')).toBe(1);
  });

  it('respinge o acțiune necunoscută și corpuri invalide cu 400', async () => {
    const draft = await create();

    await failsWith(act(ana, draft, 'delete'), 'VALIDATION_ERROR', 400);
    await failsWith(transitionAnalysis(ana, draft.id, { version: 1 }), 'VALIDATION_ERROR', 400);
    await failsWith(
      transitionAnalysis(ana, draft.id, { action: 'submit' }),
      'VALIDATION_ERROR',
      400,
    );
    await failsWith(
      transitionAnalysis(ana, draft.id, { action: 'submit', version: 1, to: 'PUBLISHED' }),
      'VALIDATION_ERROR',
      400,
    );
  });

  it('o analiză inexistentă dă 404', async () => {
    await failsWith(
      transitionAnalysis(ana, 99999, { action: 'submit', version: 1 }),
      'NOT_FOUND',
      404,
    );
  });
});

describe('transitionAnalysis: versiuni și cereri repetate', () => {
  it('dublu-click pe „Publică": a doua cerere primește 409 și nu apare o a doua tranziție', async () => {
    const submitted = await createInState('SUBMITTED');

    await act(admin, submitted, 'publish');
    await failsWith(act(admin, submitted, 'publish'), 'CONFLICT', 409);

    const history = await getHistory(admin, submitted.id);
    expect(history.filter((h) => h.toStatus === 'PUBLISHED')).toHaveLength(1);
    expect((await getAnalysis(admin, submitted.id)).version).toBe(3);
  });

  it('respinge o versiune veche chiar dacă acțiunea ar fi permisă (analiza a fost editată)', async () => {
    const draft = await create();
    await updateAnalysis(ana, draft.id, { version: 1, name: 'Editată' });

    await failsWith(act(ana, draft, 'submit'), 'CONFLICT', 409);
    expect((await getAnalysis(ana, draft.id)).status).toBe('DRAFT');
    expect(await count('analysis_transitions')).toBe(0);
  });

  it('respinge o versiune din viitor', async () => {
    const draft = await create();

    await failsWith(
      transitionAnalysis(ana, draft.id, { action: 'submit', version: 7 }),
      'CONFLICT',
      409,
    );
  });

  // Simulăm o cursă: serviciul citește analiza, iar înainte să scrie, altcineva o modifică.
  // Baza de test din memorie are o singură conexiune, deci nu putem rula două cereri în paralel;
  // în schimb dăm serviciului o copie veche a rândului, exact ce ar vedea într-o cursă reală.
  describe('cursă între citire și scriere', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('tranziție: pierzătorul primește 409 și nu lasă nimic în istoric', async () => {
      const submitted = await createInState('SUBMITTED');
      const stale = await Analysis.findByPk(submitted.id);
      await act(admin, submitted, 'publish'); // câștigătorul
      vi.spyOn(Analysis, 'findByPk').mockResolvedValueOnce(stale);

      await failsWith(act(admin, submitted, 'reject', 'motiv'), 'CONFLICT', 409);

      expect((await rowOf(submitted.id)).status).toBe('PUBLISHED');
      const history = await getHistory(admin, submitted.id);
      expect(history.map((h) => h.toStatus)).toEqual(['SUBMITTED', 'PUBLISHED']);
    });

    it('editare: dacă analiza s-a schimbat între timp, primește 409 fără să modifice nimic', async () => {
      const draft = await create();
      const stale = await Analysis.findByPk(draft.id);
      await updateAnalysis(ana, draft.id, { version: 1, name: 'Câștigător' });
      vi.spyOn(Analysis, 'findByPk').mockResolvedValueOnce(stale);

      await failsWith(
        updateAnalysis(ana, draft.id, { version: 1, name: 'Pierzător' }),
        'CONFLICT',
        409,
      );

      expect((await rowOf(draft.id)).name).toBe('Câștigător');
    });

    it('editare: dacă analiza a fost trimisă între timp, nu se mai modifică', async () => {
      const draft = await create();
      const stale = await Analysis.findByPk(draft.id);
      await act(ana, draft, 'submit');
      vi.spyOn(Analysis, 'findByPk').mockResolvedValueOnce(stale);

      await failsWith(
        updateAnalysis(ana, draft.id, { version: 1, name: 'Prea târziu' }),
        'CONFLICT',
        409,
      );

      expect(await rowOf(draft.id)).toMatchObject({ name: 'Raport', status: 'SUBMITTED' });
    });

    it('ștergere: dacă analiza a fost trimisă între timp, nu se șterge', async () => {
      const draft = await create();
      const stale = await Analysis.findByPk(draft.id);
      await act(ana, draft, 'submit');
      vi.spyOn(Analysis, 'findByPk').mockResolvedValueOnce(stale);

      await failsWith(deleteAnalysis(ana, draft.id), 'CONFLICT', 409);

      expect(await rowOf(draft.id)).toBeDefined();
    });
  });

  it('la trimitere se verifică din nou configurația salvată', async () => {
    const draft = await create();
    // O configurație stricată direct în baza de date, ocolind API-ul.
    await sequelize.query('UPDATE analyses SET config = ? WHERE id = ?', {
      replacements: [JSON.stringify({ groupBy: 'day' }), draft.id],
    });

    await failsWith(act(ana, draft, 'submit'), 'VALIDATION_ERROR', 400);
    expect((await rowOf(draft.id)).status).toBe('DRAFT');
  });
});

describe('getHistory', () => {
  it('păstrează tranzițiile în ordine, cu cine, când și comentariul', async () => {
    const analysis = await createInState('REJECTED');

    const history = await getHistory(ana, analysis.id);

    expect(history).toEqual([
      expect.objectContaining({
        analysisId: analysis.id,
        fromStatus: 'DRAFT',
        toStatus: 'SUBMITTED',
        actorId: ana.id,
        comment: null,
        createdAt: expect.any(String),
      }),
      expect.objectContaining({
        fromStatus: 'SUBMITTED',
        toStatus: 'REJECTED',
        actorId: admin.id,
        comment: 'Nu are sens',
      }),
    ]);
  });

  it('o analiză fără tranziții are istoric gol', async () => {
    const analysis = await create();

    expect(await getHistory(ana, analysis.id)).toEqual([]);
  });

  it('adminul vede istoricul oricărei analize', async () => {
    const analysis = await createInState('ARCHIVED');

    expect(await getHistory(admin, analysis.id)).toHaveLength(3);
  });

  it('alt analist: 404 la o analiză invizibilă, 403 la una PUBLISHED', async () => {
    const draft = await create(ana, 'Draft');
    const published = await createInState('PUBLISHED');

    await failsWith(getHistory(bob, draft.id), 'NOT_FOUND', 404);
    await failsWith(getHistory(bob, published.id), 'FORBIDDEN', 403);
  });

  it('o tranziție eșuată nu lasă urme în istoric', async () => {
    const draft = await create();
    await act(admin, draft, 'publish').catch(() => {});
    await act(ana, draft, 'archive').catch(() => {});

    expect(await getHistory(ana, draft.id)).toEqual([]);
  });
});
