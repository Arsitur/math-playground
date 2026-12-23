const LETTERS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const ALPHABET = LETTERS + '0123456789';

/**
 * A fresh id for an object, a line of math or a board. Starts with a letter so it can be used
 * anywhere an identifier is expected.
 *
 * Not `crypto.randomUUID`: that needs https, and an iPad on the home network opens the app over
 * plain http.
 */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  let id = LETTERS[bytes[0] % LETTERS.length];
  for (let i = 1; i < bytes.length; i++) id += ALPHABET[bytes[i] % ALPHABET.length];
  return id;
}

/** What an id may look like in a file that comes from outside. */
export const ID_SHAPE = /^[A-Za-z0-9_-]{1,64}$/;
