const { Hono } = require("hono");
const { getStore } = require("../lib/store");
const { rateLimit, clientIp } = require("../lib/ratelimit");
const { readJson, authenticate } = require("../lib/http");

const app = new Hono();

// Tier definitions. Model lists can be replaced without a code change by setting
// TIER_MODELS to JSON, e.g. {"pro":["model-a","model-b"]}, so retired models
// never strand paying users.
const TIERS = {
  free: {
    name: "Free",
    price: 0,
    engine: "ollama",
    models: ["gpt-oss:120b", "gpt-oss:20b", "qwen2.5-coder", "deepseek-coder", "hermes3", "llama3.1"],
    description: "Local AI that runs on your machine",
    requestsPerDay: -1, // local models are not metered
    maxTokens: 32768,
    cloudAI: false,
    features: ["nexus-engine", "cli-tools", "local-ai", "mcp-servers", "plugins"],
  },
  pro: {
    name: "Pro",
    price: 15,
    engine: "cloud",
    models: ["claude-haiku-4-5-20251001", "claude-sonnet-4-20250514", "gpt-4o-mini"],
    description: "Cloud AI, 500 requests a day",
    requestsPerDay: 500,
    maxTokens: 8192,
    cloudAI: true,
    features: ["nexus-engine", "cli-tools", "local-ai", "cloud-ai", "mcp-servers", "plugins", "priority-support"],
  },
  ultra: {
    name: "Ultra",
    price: 30,
    engine: "cloud",
    models: ["claude-opus-4-20250514", "claude-sonnet-4-20250514", "claude-haiku-4-5-20251001", "gpt-4o", "gpt-4o-mini"],
    description: "All models, 5,000 requests a day",
    requestsPerDay: 5000,
    maxTokens: 32768,
    cloudAI: true,
    features: ["nexus-engine", "cli-tools", "local-ai", "cloud-ai", "mcp-servers", "plugins", "priority-support", "multi-agent", "early-access"],
  },
};

function modelOverrides() {
  try {
    const parsed = JSON.parse(process.env.TIER_MODELS || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (_) {
    console.error("TIER_MODELS is not valid JSON; using built-in model lists");
    return {};
  }
}

function tierInfo(id) {
  const base = TIERS[id] || TIERS.free;
  const override = modelOverrides()[id];
  return Array.isArray(override) ? { ...base, models: override } : base;
}

// Per-report caps: a client can never add more than this in one call.
const MAX_REQUESTS_PER_REPORT = 1000;
const MAX_TOKENS_PER_REPORT = 5000000;

function countField(value, max) {
  if (value === undefined || value === null) return 0;
  return Number.isInteger(value) && value >= 0 && value <= max ? value : null;
}

const licenseLimit = rateLimit({ name: "license", windowMs: 60 * 1000, max: Number(process.env.LICENSE_RATE_MAX) || 120, key: clientIp });

// POST /v1/license/verify  (X-API-Key header, or { apiKey } in the body for older clients)
app.post("/verify", licenseLimit, async (c) => {
  const body = (await readJson(c)) || {};
  const found = authenticate(c, body);
  if (!found) return c.json({ valid: false, error: "invalid or missing API key" }, 401);
  const tier = found.user.tier || "free";
  return c.json({ valid: true, tier, ...tierInfo(tier) });
});

// POST /v1/license/usage  { requests, tokens, model? }
// Client-reported usage can only go up, and only by bounded amounts. Limits that
// matter for billing must be enforced where cloud requests are actually served.
app.post("/usage", licenseLimit, async (c) => {
  const body = await readJson(c);
  if (!body) return c.json({ error: "invalid JSON body" }, 400);
  const found = authenticate(c, body);
  if (!found) return c.json({ error: "invalid or missing API key" }, 401);

  const requests = countField(body.requests, MAX_REQUESTS_PER_REPORT);
  const tokens = countField(body.tokens, MAX_TOKENS_PER_REPORT);
  if (requests === null || tokens === null) {
    return c.json(
      { error: `requests and tokens must be whole numbers from 0 to ${MAX_REQUESTS_PER_REPORT} and ${MAX_TOKENS_PER_REPORT}` },
      400
    );
  }
  const usage = found.user.usage || { requests: 0, tokens: 0 };
  getStore().update(found.email, {
    usage: { requests: usage.requests + requests, tokens: usage.tokens + tokens },
    lastActive: new Date().toISOString(),
  });
  return c.json({ ok: true });
});

// GET /v1/license/tiers  (public, shown on the website)
app.get("/tiers", (c) =>
  c.json({
    tiers: Object.keys(TIERS).map((id) => {
      const t = tierInfo(id);
      return { id, name: t.name, price: t.price, description: t.description, models: t.models, features: t.features, cloudAI: t.cloudAI };
    }),
  })
);

module.exports = app;
