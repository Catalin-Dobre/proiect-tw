// Regulile paginii de utilizatori, fără React, ca să se poată testa direct.

export const ROLE_LABELS = Object.freeze({ analyst: 'Analist', admin: 'Administrator' });

/** Rolul în care trece utilizatorul la apăsarea butonului (sunt doar două roluri). */
export const otherRole = (role) => (role === 'admin' ? 'analyst' : 'admin');

/** Textul butonului care schimbă rolul. */
export const roleActionLabel = (role) =>
  role === 'admin' ? 'Retrogradează la analist' : 'Fă administrator';

/** Utilizatorii al căror email conține textul căutat (fără diferență între majuscule). */
export function filterUsers(users, query) {
  const text = query.trim().toLowerCase();
  if (!text) return users;
  return users.filter((user) => user.email.toLowerCase().includes(text));
}

/** Câți utilizatori are fiecare rol. */
export function countByRole(users) {
  const counts = { analyst: 0, admin: 0 };
  for (const user of users) counts[user.role] = (counts[user.role] ?? 0) + 1;
  return counts;
}

/**
 * Numărul cu forma corectă a cuvântului: „1 cont”, „4 conturi”, „20 de conturi”.
 * În română se pune „de” când ultimele două cifre nu sunt între 01 și 19 (și numărul nu e 0).
 */
export function countLabel(count, one, many) {
  if (count === 1) return `${count} ${one}`;
  const lastTwo = count % 100;
  const needsDe = count !== 0 && (lastTwo === 0 || lastTwo >= 20);
  return `${count} ${needsDe ? 'de ' : ''}${many}`;
}

/** Lista cu utilizatorul înlocuit de versiunea primită de la server. */
export const replaceUser = (users, updated) =>
  users.map((user) => (user.id === updated.id ? updated : user));

/** Mesajul afișat când schimbarea rolului nu reușește. */
export function roleChangeError(error) {
  switch (error?.status) {
    case 0:
      return 'Serverul nu răspunde. Încearcă din nou.';
    case 401:
      return 'Sesiunea a expirat. Autentifică-te din nou.';
    case 403:
      return 'Nu mai ai drepturi de administrator. Reîncarcă pagina.';
    case 404:
      return 'Utilizatorul nu mai există. Reîncarcă lista.';
    case 409:
      // Singurul 409 al rutei: adminul își schimbă propriul rol (F3.7).
      return error.message;
    default:
      return 'Rolul nu a putut fi schimbat. Încearcă din nou.';
  }
}

/** Mesajul afișat când lista nu se poate încărca. */
export function loadError(error) {
  if (error?.status === 0) return 'Serverul nu răspunde.';
  if (error?.status === 403) return 'Lista de utilizatori este disponibilă doar administratorilor.';
  return 'Lista de utilizatori nu a putut fi încărcată.';
}

const DATE_FORMAT = new Intl.DateTimeFormat('ro-RO', { dateStyle: 'medium' });

/** Data creării contului, în format românesc. */
export function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : DATE_FORMAT.format(date);
}
