const { Hono } = require("hono");
const { getStore } = require("../lib/store");
const keys = require("../lib/keys");
const mailer = require("../lib/mailer");
const { rateLimit, clientIp } = require("../lib/ratelimit");
const { readJson, normalizeEmail, keyFromHeaders } = require("../lib/http");

const app = new Hono();

const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_CODE_ATTEMPTS = 5;
const authLimit = rateLimit({
  name: "auth",
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.AUTH_RATE_MAX) || 10,
  key: clientIp,
});

function issueKey() {
  const apiKey = keys.newKey();
  return { apiKey, keyHash: keys.hashKey(apiKey), keyPrefix: keys.keyPrefix(apiKey) };
}

function publicProfile(email, user) {
  return {
    email,
    name: user.name,
    tier: user.tier || "free",
    verified: user.verified === true,
    keyPrefix: user.keyPrefix,
    createdAt: user.createdAt,
    usage: user.usage || { requests: 0, tokens: 0 },
  };
}

// POST /v1/auth/signup  { email, name? }  -> a new key, shown once.
app.post("/signup", authLimit, async (c) => {
  const body = await readJson(c);
  if (!body) return c.json({ error: "invalid JSON body" }, 400);
  const email = normalizeEmail(body.email);
  if (!email) return c.json({ error: "a valid email is required" }, 400);
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";

  const store = getStore();
  if (store.get(email)) {
    return c.json({ error: "an account already exists for this email; sign in with POST /v1/auth/login" }, 409);
  }
  const { apiKey, keyHash, keyPrefix } = issueKey();
  store.create(email, {
    name: name || email.split("@")[0],
    keyHash,
    keyPrefix,
    tier: "free",
    verified: false,
    createdAt: new Date().toISOString(),
    usage: { requests: 0, tokens: 0 },
  });
  return c.json(
    { apiKey, message: "Account created. This key is shown only once, so store it now. Send it in the X-API-Key header." },
    201
  );
});

// POST /v1/auth/login  { email }  -> emails a 6-digit code. Never returns a key.
// The reply is the same whether or not the account exists.
app.post("/login", authLimit, async (c) => {
  const body = await readJson(c);
  if (!body) return c.json({ error: "invalid JSON body" }, 400);
  const email = normalizeEmail(body.email);
  if (!email) return c.json({ error: "a valid email is required" }, 400);
  if (!mailer.configured()) return c.json({ error: "email sign-in is not configured on this server" }, 503);

  const store = getStore();
  if (store.get(email)) {
    const code = keys.newCode();
    store.update(email, { login: { codeHash: keys.hashCode(email, code), expires: Date.now() + CODE_TTL_MS, attempts: 0 } });
    try {
      await mailer.sendLoginCode(email, code);
    } catch (e) {
      console.error("sign-in email failed:", e.message);
      return c.json({ error: "could not send the sign-in email, try again later" }, 502);
    }
  }
  return c.json(
    { message: "If an account exists for that email, a 6-digit sign-in code is on its way. It expires in 10 minutes." },
    202
  );
});

// POST /v1/auth/login/verify  { email, code }  -> a fresh key; the old key stops working.
app.post("/login/verify", authLimit, async (c) => {
  const body = await readJson(c);
  if (!body) return c.json({ error: "invalid JSON body" }, 400);
  const email = normalizeEmail(body.email);
  const code = typeof body.code === "string" || typeof body.code === "number" ? String(body.code).trim() : "";
  if (!email || !/^\d{6}$/.test(code)) return c.json({ error: "email and a 6-digit code are required" }, 400);

  const store = getStore();
  const user = store.get(email);
  const pending = user && user.login;
  const reject = () => c.json({ error: "invalid or expired code" }, 401);
  if (!pending) return reject();
  if (Date.now() > pending.expires || pending.attempts >= MAX_CODE_ATTEMPTS) {
    store.update(email, { login: undefined });
    return reject();
  }
  if (!keys.safeEqualHex(pending.codeHash, keys.hashCode(email, code))) {
    store.update(email, { login: { ...pending, attempts: pending.attempts + 1 } });
    return reject();
  }
  const { apiKey, keyHash, keyPrefix } = issueKey();
  store.update(email, { login: undefined, verified: true, keyHash, keyPrefix });
  return c.json({ apiKey, message: "Signed in. Your previous key no longer works. This key is shown only once." });
});

// POST /v1/auth/keys/rotate  (X-API-Key)  -> a fresh key; the old key stops working.
app.post("/keys/rotate", authLimit, async (c) => {
  const store = getStore();
  const found = store.findByKey(keyFromHeaders(c));
  if (!found) return c.json({ error: "a valid API key is required in the X-API-Key header" }, 401);
  const { apiKey, keyHash, keyPrefix } = issueKey();
  store.update(found.email, { keyHash, keyPrefix });
  return c.json({ apiKey, message: "Key rotated. The previous key no longer works. This key is shown only once." });
});

// GET /v1/auth/me  (X-API-Key)
app.get("/me", (c) => {
  const found = getStore().findByKey(keyFromHeaders(c));
  if (!found) return c.json({ error: "a valid API key is required in the X-API-Key header" }, 401);
  return c.json(publicProfile(found.email, found.user));
});

module.exports = app;
