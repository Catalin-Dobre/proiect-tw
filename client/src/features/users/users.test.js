import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/client.js';
import {
  countByRole,
  countLabel,
  filterUsers,
  formatDate,
  loadError,
  otherRole,
  replaceUser,
  roleActionLabel,
  roleChangeError,
} from './users.js';

describe('countLabel', () => {
  it.each([
    [0, '0 conturi'],
    [1, '1 cont'],
    [2, '2 conturi'],
    [19, '19 conturi'],
    [20, '20 de conturi'],
    [101, '101 conturi'],
    [119, '119 conturi'],
    [120, '120 de conturi'],
    [200, '200 de conturi'],
  ])('%i → „%s”', (count, expected) => {
    expect(countLabel(count, 'cont', 'conturi')).toBe(expected);
  });
});

const users = [
  { id: 1, email: 'admin@example.com', role: 'admin', createdAt: '2026-12-19T09:00:00Z' },
  { id: 2, email: 'ana@example.com', role: 'analyst', createdAt: '2026-12-19T09:00:00Z' },
  { id: 3, email: 'Bob@Example.com', role: 'analyst', createdAt: '2026-12-20T10:00:00Z' },
];

const apiError = (status, message = 'mesajul serverului') =>
  new ApiError({ status, code: 'X', message });

describe('otherRole și roleActionLabel', () => {
  it('comută între cele două roluri', () => {
    expect(otherRole('analyst')).toBe('admin');
    expect(otherRole('admin')).toBe('analyst');
  });

  it('butonul spune ce se va întâmpla', () => {
    expect(roleActionLabel('analyst')).toBe('Fă administrator');
    expect(roleActionLabel('admin')).toBe('Retrogradează la analist');
  });
});

describe('filterUsers', () => {
  it('fără text de căutare întoarce toată lista', () => {
    expect(filterUsers(users, '   ')).toBe(users);
  });

  it('caută în email, fără diferență între majuscule', () => {
    expect(filterUsers(users, 'bob').map((user) => user.id)).toEqual([3]);
    expect(filterUsers(users, ' EXAMPLE ').map((user) => user.id)).toEqual([1, 2, 3]);
    expect(filterUsers(users, 'nimeni')).toEqual([]);
  });
});

describe('countByRole', () => {
  it('numără utilizatorii pe fiecare rol', () => {
    expect(countByRole(users)).toEqual({ admin: 1, analyst: 2 });
    expect(countByRole([])).toEqual({ admin: 0, analyst: 0 });
  });
});

describe('replaceUser', () => {
  it('înlocuiește doar utilizatorul actualizat și nu modifică lista inițială', () => {
    const updated = { ...users[1], role: 'admin' };
    const result = replaceUser(users, updated);

    expect(result.map((user) => user.role)).toEqual(['admin', 'admin', 'analyst']);
    expect(users[1].role).toBe('analyst');
  });
});

describe('roleChangeError', () => {
  it('la 409 arată mesajul serverului (adminul își schimbă propriul rol, F3.7)', () => {
    expect(roleChangeError(apiError(409, 'Nu îți poți schimba propriul rol'))).toBe(
      'Nu îți poți schimba propriul rol',
    );
  });

  it.each([
    [0, /Serverul nu răspunde/],
    [401, /Sesiunea a expirat/],
    [403, /Nu mai ai drepturi de administrator/],
    [404, /Utilizatorul nu mai există/],
    [500, /Rolul nu a putut fi schimbat/],
  ])('explică eroarea %i', (status, expected) => {
    expect(roleChangeError(apiError(status))).toMatch(expected);
  });
});

describe('loadError', () => {
  it('deosebește lipsa serverului, lipsa dreptului și celelalte erori', () => {
    expect(loadError(apiError(0))).toBe('Serverul nu răspunde.');
    expect(loadError(apiError(403))).toMatch(/doar administratorilor/);
    expect(loadError(apiError(500))).toBe('Lista de utilizatori nu a putut fi încărcată.');
  });
});

describe('formatDate', () => {
  it('afișează data în format românesc', () => {
    expect(formatDate('2026-12-19T09:00:00Z')).toMatch(/2026/);
  });

  it('o dată invalidă devine „—”', () => {
    expect(formatDate('nu e dată')).toBe('—');
    expect(formatDate(undefined)).toBe('—');
  });
});
