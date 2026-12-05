const path = require("path");
const { Hono } = require("hono");
const { readJsonFile, writeJsonFileAtomic } = require("../lib/fsutil");
const { rateLimit, clientIp } = require("../lib/ratelimit");
const { readJson, authenticate } = require("../lib/http");

const app = new Hono();

const MAX_EVENTS = 10000;
const MAX_PROPS_BYTES = 2048;

function telemetryFile() {
  return process.env.TELEMETRY_DB || path.join(__dirname, "../../data/telemetry.json");
}

const telemetryLimit = rateLimit({ name: "telemetry", windowMs: 60 * 1000, max: Number(process.env.TELEMETRY_RATE_MAX) || 60, key: clientIp });

// POST /v1/telemetry  (X-API-Key)  { event: "cli.start", props?: { ... } }
// Only signed-in clients may send events, only in this shape, and events are
// stored against the key's prefix, not the account email.
app.post("/", telemetryLimit, async (c) => {
  const body = await readJson(c);
  if (!body) return c.json({ error: "invalid JSON body" }, 400);
  const found = authenticate(c, null);
  if (!found) return c.json({ error: "a valid API key is required in the X-API-Key header" }, 401);

  const { event, props } = body;
  if (typeof event !== "string" || !/^[a-z0-9_.:-]{1,64}$/.test(event)) {
    return c.json({ error: "event must be 1-64 characters: lowercase letters, digits, _ . : -" }, 400);
  }
  if (props !== undefined && (typeof props !== "object" || props === null || Array.isArray(props))) {
    return c.json({ error: "props must be an object" }, 400);
  }
  if (props !== undefined && Buffer.byteLength(JSON.stringify(props)) > MAX_PROPS_BYTES) {
    return c.json({ error: `props must be at most ${MAX_PROPS_BYTES} bytes` }, 400);
  }

  const file = telemetryFile();
  let events = readJsonFile(file, []);
  if (!Array.isArray(events)) events = [];
  events.push({ event, props: props || {}, key: found.user.keyPrefix, receivedAt: new Date().toISOString() });
  if (events.length > MAX_EVENTS) events = events.slice(-MAX_EVENTS);
  writeJsonFileAtomic(file, events);
  return c.json({ ok: true });
});

module.exports = app;
