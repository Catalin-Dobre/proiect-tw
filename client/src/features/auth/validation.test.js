import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/client.js';
import {
  fieldErrorsFrom,
  formErrorMessage,
  passwordByteLength,
  redirectAfterLogin,
  validateLogin,
  validateRegister,
} from './validation.js';

const valid = { email: 'ana@example.com', password: 'parola-buna', confirm: 'parola-buna' };

describe('validateLogin', () => {
  it('acceptă email și parolă completate', () => {
    expect(validateLogin({ email: ' ana@example.com ', password: 'x' })).toEqual({});
  });

  it('cere emailul și parola', () => {
    expect(validateLogin({ email: '  ', password: '' })).toEqual({
      email: 'Emailul este obligatoriu',
      password: 'Parola este obligatorie',
    });
  });

  it('nu aplică regulile de parolă nouă: orice parolă greșită o judecă serverul (F5.4)', () => {
    expect(validateLogin({ email: 'ana@example.com', password: 'scurt' })).toEqual({});
  });

  it.each(['ana', 'ana@', 'ana@example', 'a b@example.com'])('respinge emailul „%s”', (email) => {
    expect(validateLogin({ email, password: 'x' })).toEqual({ email: 'Email invalid' });
  });

  it('respinge un email mai lung de 254 de caractere', () => {
    const email = `${'a'.repeat(250)}@example.com`;
    expect(validateLogin({ email, password: 'x' }).email).toBe('Emailul este prea lung');
  });
});

describe('validateRegister', () => {
  it('acceptă un formular corect', () => {
    expect(validateRegister(valid)).toEqual({});
  });

  it('cere cel puțin 8 caractere la parolă (F5.3)', () => {
    const errors = validateRegister({ ...valid, password: '1234567', confirm: '1234567' });
    expect(errors).toEqual({ password: 'Parola trebuie să aibă cel puțin 8 caractere' });
    expect(validateRegister({ ...valid, password: '12345678', confirm: '12345678' })).toEqual({});
  });

  it('limitează parola la 72 de octeți, nu la 72 de caractere (F5.3)', () => {
    const ascii = 'a'.repeat(72);
    expect(validateRegister({ ...valid, password: ascii, confirm: ascii })).toEqual({});

    // 37 de „ș” = 37 de caractere, dar 74 de octeți.
    const diacritics = 'ș'.repeat(37);
    expect(validateRegister({ ...valid, password: diacritics, confirm: diacritics })).toEqual({
      password: 'Parola poate avea cel mult 72 de octeți (diacriticele ocupă 2)',
    });
  });

  it('cere confirmarea identică cu parola', () => {
    expect(validateRegister({ ...valid, confirm: 'alta-parola' })).toEqual({
      confirm: 'Parolele nu coincid',
    });
  });

  it('nu cere confirmarea cât timp parola lipsește', () => {
    expect(validateRegister({ email: '', password: '', confirm: '' })).toEqual({
      email: 'Emailul este obligatoriu',
      password: 'Parola este obligatorie',
    });
  });
});

describe('passwordByteLength', () => {
  it('numără octeții UTF-8', () => {
    expect(passwordByteLength('abc')).toBe(3);
    expect(passwordByteLength('șț')).toBe(4);
    expect(passwordByteLength('😀')).toBe(4);
  });
});

describe('fieldErrorsFrom', () => {
  it('pune erorile serverului pe câmpuri, păstrând prima eroare a fiecărui câmp', () => {
    const error = new ApiError({
      status: 400,
      code: 'VALIDATION_ERROR',
      message: 'Date invalide',
      details: [
        { field: 'email', message: 'Email invalid' },
        { field: 'password', message: 'Prea scurtă' },
        { field: 'password', message: 'Altă eroare' },
      ],
    });
    expect(fieldErrorsFrom(error)).toEqual({ email: 'Email invalid', password: 'Prea scurtă' });
  });

  it('fără detalii nu întoarce nicio eroare de câmp', () => {
    expect(fieldErrorsFrom(new ApiError({ status: 401, message: 'x' }))).toEqual({});
    expect(fieldErrorsFrom(undefined)).toEqual({});
  });
});

describe('formErrorMessage', () => {
  const apiError = (status, message = 'mesajul serverului') =>
    new ApiError({ status, code: 'X', message });

  it('afișează mesajul serverului la 401, 409, 429 și 400', () => {
    expect(formErrorMessage(apiError(401, 'Email sau parolă greșită'))).toBe(
      'Email sau parolă greșită',
    );
    expect(formErrorMessage(apiError(409))).toBe('mesajul serverului');
    expect(formErrorMessage(apiError(429))).toBe('mesajul serverului');
    expect(formErrorMessage(apiError(400))).toBe('mesajul serverului');
  });

  it('explică lipsa conexiunii și ascunde detaliile erorilor neașteptate', () => {
    expect(formErrorMessage(apiError(0))).toMatch(/Serverul nu răspunde/);
    expect(formErrorMessage(apiError(500, 'stack intern'))).toBe(
      'A apărut o eroare neașteptată. Încearcă din nou.',
    );
  });

  it('fără eroare nu afișează nimic', () => {
    expect(formErrorMessage(null)).toBeNull();
  });
});

describe('redirectAfterLogin', () => {
  it('revine la pagina cerută inițial, cu tot cu parametri', () => {
    expect(redirectAfterLogin('/datasets/1?region=Nord')).toBe('/datasets/1?region=Nord');
  });

  it.each([
    [undefined],
    [''],
    ['https://alt-site.ro'],
    ['//alt-site.ro'],
    ['/login'],
    ['/login?x=1'],
    ['/register'],
  ])('trimite la prima pagină pentru %s', (from) => {
    expect(redirectAfterLogin(from)).toBe('/');
  });
});
