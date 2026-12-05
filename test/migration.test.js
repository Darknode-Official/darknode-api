const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { UserStore } = require("../src/lib/store");
const { hashKey } = require("../src/lib/keys");

test("legacy plaintext keys are migrated to hashes and keep working", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "darknode-migrate-"));
  const file = path.join(dir, "users.json");
  const legacyKey = "dk_" + "ab".repeat(24);
  fs.writeFileSync(file, JSON.stringify({ "Old@Example.com": { name: "old", apiKey: legacyKey, createdAt: "2026-01-01", usage: { requests: 2, tokens: 9 } } }));

  const store = new UserStore(file);
  const found = store.findByKey(legacyKey);
  assert.equal(found.email, "old@example.com");
  assert.equal(found.user.keyHash, hashKey(legacyKey));

  const saved = fs.readFileSync(file, "utf8");
  assert.ok(!saved.includes(legacyKey), "plaintext key removed from disk");
  assert.equal(JSON.parse(saved).version, 2);
  fs.rmSync(dir, { recursive: true, force: true });
});
