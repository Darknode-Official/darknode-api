// Small request helpers shared by the routes.
const { getStore } = require("./store");

async function readJson(c) {
  try {
    const body = await c.req.json();
    return body && typeof body === "object" && !Array.isArray(body) ? body : null;
  } catch (_) {
    return null;
  }
}

function normalizeEmail(value) {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (email.length > 254) return null;
  return /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : null;
}

// Keys come from the X-API-Key or Authorization header. The body is accepted only
// where older clients sent it there (license verify and usage).
function keyFromHeaders(c) {
  return c.req.header("X-API-Key") || (c.req.header("Authorization") || "").replace(/^Bearer\s+/i, "") || "";
}

function authenticate(c, body) {
  const key = keyFromHeaders(c) || (body && typeof body.apiKey === "string" ? body.apiKey : "");
  return key ? getStore().findByKey(key) : null;
}

module.exports = { readJson, normalizeEmail, keyFromHeaders, authenticate };
