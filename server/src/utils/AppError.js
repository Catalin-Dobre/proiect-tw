// Erorile cunoscute ale aplicației. Codurile și statusurile sunt cele din docs/architecture.md.
export const ERROR_CODES = Object.freeze({
  VALIDATION_ERROR: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  EXTERNAL_SERVICE_ERROR: 502,
});

export class AppError extends Error {
  /**
   * @param {keyof typeof ERROR_CODES} code
   * @param {string} message mesaj sigur de afișat clientului
   * @param {Array<{ field?: string, message: string }>} [details]
   */
  constructor(code, message, details) {
    if (!(code in ERROR_CODES)) {
      throw new TypeError(`Cod de eroare necunoscut: ${code}`);
    }
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = ERROR_CODES[code];
    this.details = details;
  }
}
