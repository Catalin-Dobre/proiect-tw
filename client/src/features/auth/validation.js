// Regulile formularelor de login și înregistrare, fără React, ca să se poată testa direct.
// Sunt aceleași ca pe server (docs/requirements.md, F5), doar ca utilizatorul să afle greșeala
// înainte de trimitere. Decizia finală o ia tot serverul.

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_BYTES = 72;
const MAX_EMAIL_LENGTH = 254;

// Verificare simplă de formă; serverul face validarea completă.
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Lungimea parolei în octeți UTF-8 (o literă cu diacritice ocupă 2). */
export const passwordByteLength = (value) => new TextEncoder().encode(value).length;

function emailError(email) {
  const value = email.trim();
  if (!value) return 'Emailul este obligatoriu';
  if (value.length > MAX_EMAIL_LENGTH) return 'Emailul este prea lung';
  if (!EMAIL_SHAPE.test(value)) return 'Email invalid';
  return null;
}

const withoutEmpty = (errors) =>
  Object.fromEntries(Object.entries(errors).filter(([, message]) => message));

/** Erorile formularului de login, pe câmpuri ({} dacă se poate trimite). */
export function validateLogin({ email, password }) {
  return withoutEmpty({
    email: emailError(email),
    password: password ? null : 'Parola este obligatorie',
  });
}

/** Erorile formularului de înregistrare, pe câmpuri ({} dacă se poate trimite). */
export function validateRegister({ email, password, confirm }) {
  let passwordError = null;
  if (!password) passwordError = 'Parola este obligatorie';
  else if (password.length < MIN_PASSWORD_LENGTH) {
    passwordError = `Parola trebuie să aibă cel puțin ${MIN_PASSWORD_LENGTH} caractere`;
  } else if (passwordByteLength(password) > MAX_PASSWORD_BYTES) {
    passwordError = `Parola poate avea cel mult ${MAX_PASSWORD_BYTES} de octeți (diacriticele ocupă 2)`;
  }

  return withoutEmpty({
    email: emailError(email),
    password: passwordError,
    confirm: password && confirm !== password ? 'Parolele nu coincid' : null,
  });
}

/**
 * Erorile primite de la server, pe câmpuri, din `details` ({ field, message }).
 * Pentru un câmp cu mai multe erori se păstrează prima.
 */
export function fieldErrorsFrom(error) {
  const errors = {};
  for (const { field, message } of error?.details ?? []) {
    if (field && message && !errors[field]) errors[field] = message;
  }
  return errors;
}

/** Mesajul general afișat deasupra formularului, după răspunsul serverului. */
export function formErrorMessage(error) {
  if (!error) return null;
  if (error.status === 0) return 'Serverul nu răspunde. Verifică conexiunea și încearcă din nou.';
  // 401 (email sau parolă greșită), 409 (email folosit), 429 (prea multe încercări):
  // serverul trimite deja un mesaj clar.
  if ([400, 401, 409, 429].includes(error.status)) return error.message;
  return 'A apărut o eroare neașteptată. Încearcă din nou.';
}

/**
 * Adresa la care se revine după login: cea cerută inițial, dacă este o adresă din aplicație.
 * Orice altceva (adresă externă, „//site”, pagina de login însăși) duce la prima pagină.
 */
export function redirectAfterLogin(from) {
  if (typeof from !== 'string' || !from.startsWith('/') || from.startsWith('//')) return '/';
  if (from === '/login' || from.startsWith('/login?') || from.startsWith('/register')) return '/';
  return from;
}
