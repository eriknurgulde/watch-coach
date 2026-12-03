// Makes a VAPID key pair for web push. Prints ONLY the private JWK (the public key is derived from it).
// Store it as a secret on both the Pages project and the cron worker, e.g. pipe it straight in:
//   node tools/vapid_keys.mjs | npx --yes wrangler@4 pages secret put VAPID_PRIVATE_JWK --project-name YOUR-PROJECT
// Never commit or paste it anywhere.
const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
process.stdout.write(JSON.stringify({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d }));
