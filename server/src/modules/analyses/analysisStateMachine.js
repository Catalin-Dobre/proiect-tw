import { AppError } from '../../utils/AppError.js';

// Mașina de stări a unei analize. Toate regulile ciclului de viață sunt în acest fișier:
// ce tranziții există și cine le poate face (docs/architecture.md, secțiunea „Analize”).
// Nu cunoaște HTTP și nu atinge baza de date: serviciul îl apelează, apoi salvează rezultatul.

export const STATUS = Object.freeze({
  DRAFT: 'DRAFT',
  SUBMITTED: 'SUBMITTED',
  PUBLISHED: 'PUBLISHED',
  REJECTED: 'REJECTED',
  ARCHIVED: 'ARCHIVED',
});

// Cine poate face o tranziție:
//   'owner' = utilizatorul care deține analiza;
//   'admin' = utilizatorul cu rolul admin.
export const TRANSITIONS = Object.freeze({
  submit: { from: STATUS.DRAFT, to: STATUS.SUBMITTED, allowed: ['owner'] },
  publish: { from: STATUS.SUBMITTED, to: STATUS.PUBLISHED, allowed: ['admin'] },
  reject: {
    from: STATUS.SUBMITTED,
    to: STATUS.REJECTED,
    allowed: ['admin'],
    requiresComment: true,
  },
  revise: { from: STATUS.REJECTED, to: STATUS.DRAFT, allowed: ['owner'] },
  archive: { from: STATUS.PUBLISHED, to: STATUS.ARCHIVED, allowed: ['owner', 'admin'] },
});

// Configurația se poate edita doar în DRAFT. Astfel, o analiză trimisă, publicată sau arhivată
// nu mai poate fi modificată (invarianta din specificație), indiferent de cine face cererea.
const EDITABLE_STATUSES = [STATUS.DRAFT];

// Se șterg doar analizele care nu au fost încă acceptate. Una trimisă, publicată sau arhivată
// rămâne, ca istoricul ei să nu se piardă (schema șterge istoricul odată cu analiza).
const DELETABLE_STATUSES = [STATUS.DRAFT, STATUS.REJECTED];

function isAllowedFor(rule, actor, ownerId) {
  const isOwner = actor.id === ownerId;
  const isAdmin = actor.role === 'admin';
  return (rule.allowed.includes('owner') && isOwner) || (rule.allowed.includes('admin') && isAdmin);
}

/**
 * Verifică o tranziție și întoarce rezultatul ei. Nu modifică nimic.
 *
 * Ordinea verificărilor: acțiune necunoscută (400), drepturi (403), comentariu (400),
 * apoi starea curentă (409). Drepturile se verifică primele, ca un utilizator fără drept
 * să nu afle în ce stare se află analiza.
 *
 * @param {object} params
 * @param {string} params.status starea curentă a analizei
 * @param {string} params.action una dintre cheile din TRANSITIONS
 * @param {{ id: number, role: 'analyst' | 'admin' }} params.actor utilizatorul care face cererea
 * @param {number} params.ownerId id-ul proprietarului analizei
 * @param {string} [params.comment] comentariul tranziției (obligatoriu la reject)
 * @returns {{ action: string, from: string, to: string, comment: string | null }}
 */
export function applyTransition({ status, action, actor, ownerId, comment }) {
  // Object.hasOwn, nu `in`: `in` ar accepta și nume moștenite, precum „toString”.
  if (typeof action !== 'string' || !Object.hasOwn(TRANSITIONS, action)) {
    throw new AppError('VALIDATION_ERROR', 'Acțiune necunoscută', [
      { field: 'action', message: `Valori permise: ${Object.keys(TRANSITIONS).join(', ')}` },
    ]);
  }
  const rule = TRANSITIONS[action];

  if (!isAllowedFor(rule, actor, ownerId)) {
    throw new AppError('FORBIDDEN', 'Nu ai dreptul să execuți această acțiune');
  }

  if (comment !== undefined && comment !== null && typeof comment !== 'string') {
    throw new AppError('VALIDATION_ERROR', 'Comentariu invalid', [
      { field: 'comment', message: 'Trebuie să fie text' },
    ]);
  }
  const cleanComment = comment?.trim() || null;
  if (rule.requiresComment && cleanComment === null) {
    throw new AppError('VALIDATION_ERROR', 'Comentariu lipsă', [
      { field: 'comment', message: 'Comentariul este obligatoriu la respingere' },
    ]);
  }

  if (status !== rule.from) {
    throw new AppError('CONFLICT', `Acțiunea „${action}” nu este permisă din starea ${status}`);
  }

  return { action, from: status, to: rule.to, comment: cleanComment };
}

// Folosită la PATCH: configurația se poate modifica doar în DRAFT.
export function assertEditable(status) {
  if (!EDITABLE_STATUSES.includes(status)) {
    throw new AppError(
      'CONFLICT',
      `Analiza nu mai poate fi modificată în starea ${status}; se poate edita doar în DRAFT`,
    );
  }
}

// Folosită la DELETE: se poate șterge doar o analiză în DRAFT sau REJECTED.
export function assertDeletable(status) {
  if (!DELETABLE_STATUSES.includes(status)) {
    throw new AppError(
      'CONFLICT',
      `Analiza nu poate fi ștearsă în starea ${status}; se poate șterge doar în DRAFT sau REJECTED`,
    );
  }
}
