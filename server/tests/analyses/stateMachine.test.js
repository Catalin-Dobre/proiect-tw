import { describe, expect, it } from 'vitest';
import {
  STATUS,
  TRANSITIONS,
  applyTransition,
  assertDeletable,
  assertEditable,
} from '../../src/modules/analyses/analysisStateMachine.js';
import { AppError } from '../../src/utils/AppError.js';

const OWNER_ID = 1;
const OTHER_ID = 2;

const owner = { id: OWNER_ID, role: 'analyst' };
const otherAnalyst = { id: OTHER_ID, role: 'analyst' };
const otherAdmin = { id: OTHER_ID, role: 'admin' };
// Adminul care deține analiza are drepturile ambelor roluri: e actorul „permis” la orice acțiune.
const adminOwner = { id: OWNER_ID, role: 'admin' };

const ACTIONS = Object.keys(TRANSITIONS);
const STATUSES = Object.values(STATUS);

// Aruncă o eroare dacă funcția nu aruncă nimic, ca testul să nu treacă din greșeală.
function catchError(fn) {
  try {
    fn();
  } catch (err) {
    return err;
  }
  throw new Error('Nu a fost aruncată nicio eroare');
}

function expectAppError(fn, code, status) {
  const err = catchError(fn);
  expect(err).toBeInstanceOf(AppError);
  expect(err.code).toBe(code);
  expect(err.status).toBe(status);
  return err;
}

function run(action, status, actor, extra = {}) {
  return applyTransition({ status, action, actor, ownerId: OWNER_ID, ...extra });
}

describe('tranziții valide', () => {
  const cases = [
    ['submit', STATUS.DRAFT, STATUS.SUBMITTED, owner],
    ['publish', STATUS.SUBMITTED, STATUS.PUBLISHED, otherAdmin],
    ['reject', STATUS.SUBMITTED, STATUS.REJECTED, otherAdmin],
    ['revise', STATUS.REJECTED, STATUS.DRAFT, owner],
    ['archive', STATUS.PUBLISHED, STATUS.ARCHIVED, owner],
    ['archive', STATUS.PUBLISHED, STATUS.ARCHIVED, otherAdmin],
  ];

  it.each(cases)('%s: %s -> %s', (action, from, to, actor) => {
    const comment = action === 'reject' ? 'Metrica nu are sens aici' : undefined;

    const result = run(action, from, actor, { comment });

    expect(result).toEqual({ action, from, to, comment: comment ?? null });
  });

  it('are exact tranzițiile din contract', () => {
    expect(ACTIONS).toEqual(['submit', 'publish', 'reject', 'revise', 'archive']);
  });
});

describe('tranziții din stare greșită (409)', () => {
  const wrongStates = ACTIONS.flatMap((action) =>
    STATUSES.filter((status) => status !== TRANSITIONS[action].from).map((status) => [
      action,
      status,
    ]),
  );

  it.each(wrongStates)('%s nu e permisă din %s', (action, status) => {
    // Actorul permis la orice acțiune, ca singura problemă să fie starea.
    expectAppError(() => run(action, status, adminOwner, { comment: 'motiv' }), 'CONFLICT', 409);
  });

  it.each(ACTIONS)('%s nu poate fi repetată după ce s-a executat', (action) => {
    const { to } = run(action, TRANSITIONS[action].from, adminOwner, { comment: 'motiv' });

    expectAppError(() => run(action, to, adminOwner, { comment: 'motiv' }), 'CONFLICT', 409);
  });
});

describe('drepturi (403)', () => {
  // [actor, acțiunile pe care NU le poate face]
  const forbidden = [
    ['proprietar analist', owner, ['publish', 'reject']],
    ['alt analist', otherAnalyst, ['submit', 'publish', 'reject', 'revise', 'archive']],
    ['alt admin', otherAdmin, ['submit', 'revise']],
  ];

  describe.each(forbidden)('%s', (_label, actor, actions) => {
    it.each(actions)('nu poate face %s', (action) => {
      // Starea e cea corectă, deci un 403 vine doar din drepturi.
      expectAppError(
        () => run(action, TRANSITIONS[action].from, actor, { comment: 'motiv' }),
        'FORBIDDEN',
        403,
      );
    });
  });

  it('drepturile se verifică înaintea stării: analistul nu află starea analizei', () => {
    expectAppError(() => run('publish', STATUS.DRAFT, owner), 'FORBIDDEN', 403);
  });

  it('adminul care deține analiza o poate trimite spre publicare', () => {
    expect(run('submit', STATUS.DRAFT, adminOwner).to).toBe(STATUS.SUBMITTED);
  });
});

describe('comentariu', () => {
  it.each([undefined, null, '', '   '])('reject fără comentariu (%j) -> 400', (comment) => {
    const err = expectAppError(
      () => run('reject', STATUS.SUBMITTED, otherAdmin, { comment }),
      'VALIDATION_ERROR',
      400,
    );
    expect(err.details).toEqual([expect.objectContaining({ field: 'comment' })]);
  });

  it('comentariul este curățat de spații la capete', () => {
    const result = run('reject', STATUS.SUBMITTED, otherAdmin, { comment: '  Prea vag  ' });

    expect(result.comment).toBe('Prea vag');
  });

  it('comentariul e opțional la celelalte acțiuni; gol devine null', () => {
    expect(run('submit', STATUS.DRAFT, owner).comment).toBeNull();
    expect(run('submit', STATUS.DRAFT, owner, { comment: '   ' }).comment).toBeNull();
    expect(run('submit', STATUS.DRAFT, owner, { comment: 'Gata' }).comment).toBe('Gata');
  });

  it.each([42, true, {}, ['x']])('un comentariu care nu e text (%j) -> 400', (comment) => {
    expectAppError(() => run('submit', STATUS.DRAFT, owner, { comment }), 'VALIDATION_ERROR', 400);
  });

  it('reject fără comentariu și fără drept -> 403 (drepturile au prioritate)', () => {
    expectAppError(() => run('reject', STATUS.SUBMITTED, owner), 'FORBIDDEN', 403);
  });
});

describe('acțiune necunoscută (400)', () => {
  it.each(['delete', '', 'PUBLISH', 'toString', '__proto__', 'constructor', undefined, null, 7])(
    'respinge %j',
    (action) => {
      const err = expectAppError(
        () => run(action, STATUS.DRAFT, adminOwner),
        'VALIDATION_ERROR',
        400,
      );
      expect(err.details).toEqual([expect.objectContaining({ field: 'action' })]);
    },
  );
});

describe('assertEditable', () => {
  it('permite editarea în DRAFT', () => {
    expect(() => assertEditable(STATUS.DRAFT)).not.toThrow();
  });

  it.each([STATUS.SUBMITTED, STATUS.PUBLISHED, STATUS.REJECTED, STATUS.ARCHIVED])(
    'respinge editarea în %s (409)',
    (status) => {
      expectAppError(() => assertEditable(status), 'CONFLICT', 409);
    },
  );
});

describe('assertDeletable', () => {
  it.each([STATUS.DRAFT, STATUS.REJECTED])('permite ștergerea în %s', (status) => {
    expect(() => assertDeletable(status)).not.toThrow();
  });

  it.each([STATUS.SUBMITTED, STATUS.PUBLISHED, STATUS.ARCHIVED])(
    'respinge ștergerea în %s (409)',
    (status) => {
      expectAppError(() => assertDeletable(status), 'CONFLICT', 409);
    },
  );
});
