import { createHash } from 'crypto';

/**
 * Startup-time environment validation.
 *
 * Every service verifies JWTs with the same secret, so a missing, weak or
 * still-default secret is not a config annoyance - it is an authentication
 * bypass waiting to happen. These checks run before a service starts
 * listening, so a misconfigured deployment fails loudly at boot instead of
 * silently accepting forged tokens.
 */

/**
 * Values that ship in example files and tutorials. A secret matching any of
 * these is public knowledge, so treat it as no secret at all.
 */
const PLACEHOLDER_PATTERNS: RegExp[] = [
  /change[-_ ]?(in[-_ ]?production|me)/i,
  /your[-_ ]?(super[-_ ]?)?secret/i,
  /^(secret|password|changeme|test|dev|example|placeholder|todo)$/i,
  /^(my|the)[-_ ]?secret/i,
  /xxx+/i,
];

/** Secrets shorter than this are brute-forceable; 32 chars is the floor for HS256. */
export const MIN_SECRET_LENGTH = 32;

export class EnvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EnvError';
  }
}

/** Reads a required non-secret variable (a URL, a host, a port). */
export function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new EnvError(`${name} is not set. Copy .env.example to .env and fill it in.`);
  }
  return value;
}

/**
 * Reads a required secret and refuses anything guessable: absent, too short,
 * a known placeholder, or a single repeated character.
 */
export function requireSecret(name: string, minLength: number = MIN_SECRET_LENGTH): string {
  const value = process.env[name]?.trim();

  if (!value) {
    throw new EnvError(
      `${name} is not set. Generate one with \`node scripts/generate-secrets.js\` and keep it out of version control.`
    );
  }
  if (value.length < minLength) {
    throw new EnvError(
      `${name} is only ${value.length} characters; at least ${minLength} are required. ` +
        'Generate one with `node scripts/generate-secrets.js`.'
    );
  }
  const matched = PLACEHOLDER_PATTERNS.find((pattern) => pattern.test(value));
  if (matched) {
    throw new EnvError(
      `${name} still looks like an example value (matched ${matched}). ` +
        'Generate a real one with `node scripts/generate-secrets.js`.'
    );
  }
  if (new Set(value).size < 8) {
    throw new EnvError(`${name} has too little variety to be random. Generate one with \`node scripts/generate-secrets.js\`.`);
  }

  return value;
}

/**
 * A short, non-reversible fingerprint of a secret, safe to log.
 *
 * Services must share one JWT secret or tokens minted by user-service will not
 * verify anywhere else - a failure that otherwise shows up as confusing 401s.
 * Printing the fingerprint at boot makes a mismatch obvious in the logs.
 */
export function secretFingerprint(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 8);
}

/**
 * Validates every listed secret at once and reports all problems together, so
 * a misconfigured deployment does not have to be fixed one restart at a time.
 * Returns the JWT fingerprint when JWT_SECRET is among the checked names.
 */
export function assertSecrets(names: string[], minLength: number = MIN_SECRET_LENGTH): void {
  const problems: string[] = [];

  for (const name of names) {
    try {
      requireSecret(name, minLength);
    } catch (err) {
      problems.push(`  - ${(err as Error).message}`);
    }
  }

  if (problems.length > 0) {
    throw new EnvError(`Refusing to start - insecure configuration:\n${problems.join('\n')}`);
  }
}
