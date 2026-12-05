const { Hono } = require("hono");
const { bodyLimit } = require("hono/body-limit");
const auth = require("./routes/auth");
const license = require("./routes/license");
const releases = require("./routes/releases");
const health = require("./routes/health");
const telemetry = require("./routes/telemetry");

const DEFAULT_ORIGINS = ["https://darknode.ai", "https://www.darknode.ai"];

function allowedOrigins() {
  const configured = (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return configured.length ? configured : DEFAULT_ORIGINS;
}

const app = new Hono();

// CORS: only Darknode's own sites (or ALLOWED_ORIGINS) may call the API from a
// browser. The CLI and desktop app are not browsers and are unaffected.
app.use("*", async (c, next) => {
  const origin = c.req.header("Origin");
  if (origin && allowedOrigins().includes(origin)) {
    c.header("Access-Control-Allow-Origin", origin);
    c.header("Vary", "Origin");
    c.header("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    c.header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-API-Key");
    c.header("Access-Control-Max-Age", "600");
  }
  if (c.req.method === "OPTIONS") return c.body(null, 204);
  await next();
});

// Security headers on every response.
app.use("*", async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "no-referrer");
  c.header("Cache-Control", "no-store");
  c.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
});

app.use("*", bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json({ error: "request body too large" }, 413) }));

app.route("/v1/auth", auth);
app.route("/v1/license", license);
app.route("/v1/releases", releases);
app.route("/v1/health", health);
app.route("/v1/telemetry", telemetry);

app.get("/", (c) =>
  c.json({
    name: "Darknode API",
    version: "1.1.0",
    docs: "https://darknode.ai/docs",
    endpoints: ["/v1/health", "/v1/auth", "/v1/license", "/v1/releases", "/v1/telemetry"],
  })
);

app.notFound((c) => c.json({ error: "not found" }, 404));

// Never send stack traces or internal messages to clients.
app.onError((err, c) => {
  console.error(err);
  return c.json({ error: "internal error" }, 500);
});

module.exports = app;
