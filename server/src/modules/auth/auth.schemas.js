import { z } from 'zod';
import { MAX_PASSWORD_BYTES, passwordByteLength } from './password.js';

// Obiectele sunt stricte: un câmp necunoscut (de exemplu `role` la înregistrare) produce 400,
// nu este ignorat (docs/architecture.md, „Convenții”).

const email = z
  .string({ error: 'Emailul este obligatoriu' })
  .trim()
  .toLowerCase()
  .max(254, 'Emailul este prea lung')
  .pipe(z.email('Email invalid'));

const newPassword = z
  .string({ error: 'Parola este obligatorie' })
  .min(8, 'Parola trebuie să aibă cel puțin 8 caractere')
  .refine((value) => passwordByteLength(value) <= MAX_PASSWORD_BYTES, {
    error: `Parola poate avea cel mult ${MAX_PASSWORD_BYTES} de octeți (diacriticele ocupă 2)`,
  });

export const registerSchema = z.strictObject({ email, password: newPassword });

// La login nu se verifică regulile parolei: orice parolă greșită primește același 401.
// Limita de lungime oprește doar cererile absurde.
export const loginSchema = z.strictObject({
  email,
  password: z
    .string({ error: 'Parola este obligatorie' })
    .min(1, 'Parola este obligatorie')
    .max(1024),
});
