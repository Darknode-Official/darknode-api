const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "darknode-api-test-"));
process.env.AUTH_DB = path.join(tmp, "users.json");
process.env.TELEMETRY_DB = path.join(tmp, "telemetry.json");
process.env.AUTH_RATE_MAX = "1000";

const app = require("../src/app");
const mailer = require("../src/lib/mailer");
const { getStore } = require("../src/lib/store");

const sent = [];
before(() => mailer.setTransport((msg) => sent.push(msg)));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

function post(url, body, headers = {}) {
  return app.request(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
}

async function signup(email) {
  const res = await post("/v1/auth/signup", { email, name: "Test" });
  assert.equal(res.status, 201);
  return (await res.json()).apiKey;
}

test("signup returns a key once and stores only its hash", async () => {
  const key = await signup("Alice@Example.com");
  assert.match(key, /^dk_[0-9a-f]{48}$/);
  const raw = fs.readFileSync(process.env.AUTH_DB, "utf8");
  assert.ok(!raw.includes(key), "plaintext key must not be stored");
  assert.ok(getStore().get("alice@example.com"), "email is normalized");
});

test("duplicate signup is refused", async () => {
  await signup("dup@example.com");
  const res = await post("/v1/auth/signup", { email: "DUP@example.com" });
  assert.equal(res.status, 409);
});

test("login never returns a key, for real or unknown accounts", async () => {
  await signup("bob@example.com");
  for (const email of ["bob@example.com", "nobody@example.com"]) {
    const res = await post("/v1/auth/login", { email });
    assert.equal(res.status, 202);
    const body = await res.json();
    assert.equal(body.apiKey, undefined);
  }
  assert.equal(sent.filter((m) => m.to === "nobody@example.com").length, 0);
});

test("a correct code issues a new key and disables the old one", async () => {
  const oldKey = await signup("carol@example.com");
  await post("/v1/auth/login", { email: "carol@example.com" });
  const { code } = sent.filter((m) => m.to === "carol@example.com").pop();

  const res = await post("/v1/auth/login/verify", { email: "carol@example.com", code });
  assert.equal(res.status, 200);
  const { apiKey } = await res.json();
  assert.notEqual(apiKey, oldKey);

  const me = await app.request("/v1/auth/me", { headers: { "X-API-Key": apiKey } });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).verified, true);
  const stale = await app.request("/v1/auth/me", { headers: { "X-API-Key": oldKey } });
  assert.equal(stale.status, 401);

  const reuse = await post("/v1/auth/login/verify", { email: "carol@example.com", code });
  assert.equal(reuse.status, 401, "a code works only once");
});

test("wrong codes are limited to 5 attempts", async () => {
  await signup("dave@example.com");
  await post("/v1/auth/login", { email: "dave@example.com" });
  const { code } = sent.filter((m) => m.to === "dave@example.com").pop();
  const wrong = code === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++) {
    const r = await post("/v1/auth/login/verify", { email: "dave@example.com", code: wrong });
    assert.equal(r.status, 401);
  }
  const r = await post("/v1/auth/login/verify", { email: "dave@example.com", code });
  assert.equal(r.status, 401, "even the right code fails after 5 wrong tries");
});

test("key rotation", async () => {
  const key = await signup("erin@example.com");
  const res = await post("/v1/auth/keys/rotate", {}, { "X-API-Key": key });
  assert.equal(res.status, 200);
  const { apiKey } = await res.json();
  assert.equal((await app.request("/v1/auth/me", { headers: { "X-API-Key": key } })).status, 401);
  assert.equal((await app.request("/v1/auth/me", { headers: { "X-API-Key": apiKey } })).status, 200);
});

test("usage rejects negative, fractional and oversized reports", async () => {
  const key = await signup("frank@example.com");
  for (const bad of [{ requests: -100 }, { tokens: 1.5 }, { requests: 10 ** 9 }, { requests: "5" }]) {
    const r = await post("/v1/license/usage", { apiKey: key, ...bad });
    assert.equal(r.status, 400, JSON.stringify(bad));
  }
  const ok = await post("/v1/license/usage", { requests: 3, tokens: 100 }, { "X-API-Key": key });
  assert.equal(ok.status, 200);
  assert.deepEqual(getStore().get("frank@example.com").usage, { requests: 3, tokens: 100 });
});

test("license verify accepts the key in the header or the body", async () => {
  const key = await signup("gina@example.com");
  const h = await post("/v1/license/verify", {}, { "X-API-Key": key });
  const b = await post("/v1/license/verify", { apiKey: key });
  assert.equal((await h.json()).valid, true);
  assert.equal((await b.json()).valid, true);
  const bad = await post("/v1/license/verify", { apiKey: "dk_nope" });
  assert.equal(bad.status, 401);
});

test("telemetry needs a key and a valid event", async () => {
  const key = await signup("hank@example.com");
  assert.equal((await post("/v1/telemetry", { event: "cli.start" })).status, 401);
  assert.equal((await post("/v1/telemetry", { event: "<script>" }, { "X-API-Key": key })).status, 400);
  assert.equal((await post("/v1/telemetry", { event: "cli.start", props: { v: "2.0.0" } }, { "X-API-Key": key })).status, 200);
  const stored = JSON.parse(fs.readFileSync(process.env.TELEMETRY_DB, "utf8"));
  assert.equal(stored.at(-1).event, "cli.start");
  assert.ok(!JSON.stringify(stored).includes("hank@example.com"), "telemetry is not tied to the email");
});

test("CORS only answers allowed origins", async () => {
  const good = await app.request("/v1/health", { headers: { Origin: "https://darknode.ai" } });
  assert.equal(good.headers.get("Access-Control-Allow-Origin"), "https://darknode.ai");
  const evil = await app.request("/v1/health", { headers: { Origin: "https://evil.example" } });
  assert.equal(evil.headers.get("Access-Control-Allow-Origin"), null);
});

test("oversized bodies are refused", async () => {
  const res = await post("/v1/auth/signup", { email: "big@example.com", name: "x".repeat(20000) });
  assert.equal(res.status, 413);
});
