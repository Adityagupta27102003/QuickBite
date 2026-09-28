#!/usr/bin/env node
/**
 * Writes a root .env with freshly generated secrets.
 *
 * docker compose reads the root .env automatically, and every credential in
 * docker-compose.yml is interpolated from it, so this one file is the single
 * place real secrets live. It is gitignored - never commit the result.
 *
 *   node scripts/generate-secrets.js          # create .env (refuses to clobber)
 *   node scripts/generate-secrets.js --force  # regenerate, invalidating all sessions
 *   node scripts/generate-secrets.js --print  # print to stdout instead of writing
 */
const { randomBytes } = require('crypto');
const { readFileSync, writeFileSync, existsSync, copyFileSync } = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ENV_PATH = path.join(ROOT, '.env');
const EXAMPLE_PATH = path.join(ROOT, '.env.example');

/** url-safe base64, so values never need quoting in .env or compose files. */
function secret(bytes = 48) {
  return randomBytes(bytes).toString('base64url');
}

/** Passwords go into connection URLs, so keep them free of URL-significant characters. */
function password(bytes = 24) {
  return randomBytes(bytes).toString('base64url').replace(/[-_]/g, '');
}

const values = {
  POSTGRES_PASSWORD: password(),
  MONGO_PASSWORD: password(),
  REDIS_PASSWORD: password(),
  JWT_SECRET: secret(),
  JWT_REFRESH_SECRET: secret(),
  INTERNAL_API_TOKEN: secret(),
};

const args = process.argv.slice(2);
const force = args.includes('--force');
const printOnly = args.includes('--print');

// Build the file from .env.example so comments and any non-secret defaults
// (ports, db names, URLs) are carried over rather than reinvented here.
if (!existsSync(EXAMPLE_PATH)) {
  console.error('.env.example is missing - cannot tell which variables are needed.');
  process.exit(1);
}

let output = readFileSync(EXAMPLE_PATH, 'utf8');
const unreplaced = [];

for (const [key, value] of Object.entries(values)) {
  const pattern = new RegExp(`^${key}=.*$`, 'm');
  if (pattern.test(output)) {
    output = output.replace(pattern, `${key}=${value}`);
  } else {
    unreplaced.push(key);
  }
}

if (unreplaced.length) {
  console.error(`.env.example has no line for: ${unreplaced.join(', ')}`);
  process.exit(1);
}

if (printOnly) {
  process.stdout.write(output);
  process.exit(0);
}

if (existsSync(ENV_PATH) && !force) {
  console.error('.env already exists. Pass --force to regenerate.');
  console.error('Regenerating rotates JWT_SECRET, which signs every active session out.');
  process.exit(1);
}

if (existsSync(ENV_PATH)) {
  // Rotating secrets while the databases still hold data encrypted/authenticated
  // with the old ones is a good way to lock yourself out. Keep a copy.
  const backup = `${ENV_PATH}.backup`;
  copyFileSync(ENV_PATH, backup);
  console.log(`Previous .env backed up to ${path.basename(backup)}`);
}

writeFileSync(ENV_PATH, output, { mode: 0o600 });

console.log('Wrote .env with generated secrets:');
for (const key of Object.keys(values)) {
  console.log(`  ${key} (${values[key].length} chars)`);
}
console.log('\nThis file is gitignored. Do not commit it.');
if (force) {
  console.log('Database passwords changed - existing volumes still expect the old ones.');
  console.log('Either restore the backup or reset the data: docker compose down -v');
}
