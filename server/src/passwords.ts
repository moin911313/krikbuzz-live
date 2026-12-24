import argon2 from 'argon2';

// We never save the real password, only a "hash" that cannot be turned back.
// Argon2 needs time and memory for every try, so guessing millions of passwords
// becomes very expensive. These are the values OWASP recommends (19 MB, 2 rounds).
const options = { type: argon2.argon2id, memoryCost: 19 * 1024, timeCost: 2, parallelism: 1 } as const;

// Argon2 adds a random "salt" and saves it inside the result, so two people with
// the same password still get different hashes.
export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, options);
}

export function checkPassword(password: string, savedHash: string): Promise<boolean> {
  return argon2.verify(savedHash, password);
}
