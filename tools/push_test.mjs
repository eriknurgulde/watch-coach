// Self-test for functions/_lib/push.js: encrypt as the server would, decrypt as a browser would (RFC 8291),
// and verify the VAPID JWT signature with the public key. Run: node tools/push_test.mjs
import { encryptPayload, vapidPublic, unb64u, b64u } from "../functions/_lib/push.js";
const enc = new TextEncoder(), dec = new TextDecoder();
const hmac = async (k, d) => new Uint8Array(await crypto.subtle.sign("HMAC", await crypto.subtle.importKey("raw", k, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), d));
const cat = (...p) => { const o = new Uint8Array(p.reduce((s, x) => s + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };
let fails = 0; const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };

// "browser" subscription keys
const ua = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
const uaPub = new Uint8Array(await crypto.subtle.exportKey("raw", ua.publicKey)), auth = crypto.getRandomValues(new Uint8Array(16));
const sub = { endpoint: "https://web.push.apple.com/abc", keys: { p256dh: b64u(uaPub), auth: b64u(auth) } };
const msg = JSON.stringify({ title: "Recovery 63% · Moderate", body: "A steady day: aim for strain 10–14." });
const body = await encryptPayload(sub, msg);

// decrypt (receiver side)
const salt = body.slice(0, 16), rs = new DataView(body.buffer).getUint32(16), idlen = body[20], asPub = body.slice(21, 21 + idlen), ct = body.slice(21 + idlen);
ok(rs === 4096 && idlen === 65, "header: record size 4096, 65-byte sender key");
const asKey = await crypto.subtle.importKey("raw", asPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: asKey }, ua.privateKey, 256));
const ikm = await hmac(await hmac(auth, ecdh), cat(enc.encode("WebPush: info\0"), uaPub, asPub, new Uint8Array([1])));
const prk = await hmac(salt, ikm);
const cek = (await hmac(prk, cat(enc.encode("Content-Encoding: aes128gcm\0"), new Uint8Array([1])))).slice(0, 16);
const nonce = (await hmac(prk, cat(enc.encode("Content-Encoding: nonce\0"), new Uint8Array([1])))).slice(0, 12);
const pt = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]), ct));
ok(pt[pt.length - 1] === 2, "padding delimiter 0x02 on the last record");
ok(dec.decode(pt.slice(0, -1)) === msg, "decrypted payload matches");

// RFC 8291 appendix A test vector (fixed keys and salt) -> known ciphertext
const T = { plaintext: "When I grow up, I want to be a watermelon", as_priv: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", as_pub: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8", ua_priv: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94", ua_pub: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg", salt: "DGv6ra1nlYgDCS1FRnbzlw", out: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN" };
const pub = unb64u(T.as_pub), asPair = { publicKey: await crypto.subtle.importKey("raw", pub, { name: "ECDH", namedCurve: "P-256" }, true, []), privateKey: await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33)), d: T.as_priv }, { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) };
const vec = await encryptPayload({ keys: { p256dh: T.ua_pub, auth: T.auth } }, T.plaintext, { as: asPair, salt: unb64u(T.salt) });
ok(b64u(vec) === T.out, "matches the RFC 8291 test vector byte for byte");

// VAPID: public key derived from the private JWK, JWT verifies
const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
const env = { VAPID_PRIVATE_JWK: JSON.stringify({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d }) };
const vpub = vapidPublic(env), raw = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
ok(vpub === b64u(raw), "derived public key equals the real one");
let authHeader = null;
globalThis.fetch = async (url, init) => { authHeader = init.headers.authorization; return new Response(null, { status: 201 }); };
const { sendPush } = await import("../functions/_lib/push.js");
const r = await sendPush(env, sub, { title: "t", body: "b", tag: "morning" });
ok(r.ok, "sendPush posts and reports success");
const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(authHeader || "");
ok(!!m && m[4] === vpub, "Authorization header has JWT + public key");
const claims = JSON.parse(dec.decode(unb64u(m[2])));
ok(claims.aud === "https://web.push.apple.com" && claims.exp > Date.now() / 1000 && /^https:/.test(claims.sub), "JWT claims: aud, exp, sub (URL, no email)");
const valid = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, kp.publicKey, unb64u(m[3]), enc.encode(m[1] + "." + m[2]));
ok(valid, "JWT signature verifies with the public key");
console.log(fails ? `\n${fails} failed` : "\nall passed"); process.exit(fails ? 1 : 0);
