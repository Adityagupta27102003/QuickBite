import path from 'path';
import { config } from 'dotenv';
import { assertSecrets, secretFingerprint } from '@quickbite/shared';

/**
 * Environment bootstrap. Imported for its side effects before anything that
 * reads process.env, so a misconfigured service fails at boot rather than
 * after it has opened database connections and started serving traffic.
 */

// The service-local .env loads first so its host-dev values (localhost URLs,
// ports) win, then the repo-root .env supplies the secrets every service
// shares. dotenv never overwrites an already-set variable, so first load wins.
// Inside Docker neither file is present - compose provides the values - and
// dotenv simply ignores a missing file.
config();
config({ path: path.join(__dirname, '../../../../.env') });

assertSecrets(['JWT_SECRET', 'JWT_REFRESH_SECRET', 'INTERNAL_API_TOKEN']);

// Tokens are minted by user-service and verified everywhere else, so every
// service must share one JWT_SECRET. Logging a short fingerprint makes a
// mismatch obvious in the logs instead of surfacing as unexplained 401s.
console.log(`JWT_SECRET fingerprint ${secretFingerprint(process.env.JWT_SECRET!)}`);
