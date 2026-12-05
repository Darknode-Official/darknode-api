// API keys and sign-in codes. Keys are random 192-bit secrets; only their
// SHA-256 hash is stored, so a leaked data file does not leak usable keys.
const crypto = require("crypto");

const KEY_PREFIX = "dk_";
const CODE_SECRET = process.env.CODE_SECRET || crypto.randomBytes(32).toString("hex");

function newKey() {
  return KEY_PREFIX + crypto.randomBytes(24).toString("hex");
}

function hashKey(key) {
  return crypto.createHash("sha256").update(String(key)).digest("hex");
}

// First characters of a key, safe to show so people can tell keys apart.
function keyPrefix(key) {
  return String(key).slice(0, KEY_PREFIX.length + 4);
}

function newCode() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, "0");
}

// Sign-in codes are bound to the email they were issued for.
function hashCode(email, code) {
  return crypto.createHmac("sha256", CODE_SECRET).update(`${email}\n${code}`).digest("hex");
}

function safeEqualHex(a, b) {
  const A = Buffer.from(String(a || ""), "hex");
  const B = Buffer.from(String(b || ""), "hex");
  return A.length > 0 && A.length === B.length && crypto.timingSafeEqual(A, B);
}

module.exports = { KEY_PREFIX, newKey, hashKey, keyPrefix, newCode, hashCode, safeEqualHex };
