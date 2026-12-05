// User store. Still a JSON file (one Fly volume), but:
//  - API keys are stored only as SHA-256 hashes, with an in-memory index;
//  - every write is atomic (temp file + rename);
//  - the legacy format, which held plaintext keys, is migrated on first load.
// Move to a real database before running more than one machine.
const path = require("path");
const { readJsonFile, writeJsonFileAtomic } = require("./fsutil");
const { hashKey, keyPrefix } = require("./keys");

const VERSION = 2;

class UserStore {
  constructor(file) {
    this.file = file;
    this.users = null;
    this.byKeyHash = new Map();
  }

  load() {
    if (this.users) return;
    const raw = readJsonFile(this.file, {});
    let migrated = false;
    let users;
    if (raw && raw.version === VERSION && raw.users && typeof raw.users === "object") {
      users = raw.users;
    } else {
      // Legacy shape: { [email]: { apiKey, name, ... } } with plaintext keys.
      users = {};
      for (const [email, u] of Object.entries(raw || {})) {
        if (!u || typeof u !== "object") continue;
        const { apiKey, ...rest } = u;
        users[email.trim().toLowerCase()] = {
          ...rest,
          keyHash: apiKey ? hashKey(apiKey) : rest.keyHash || null,
          keyPrefix: apiKey ? keyPrefix(apiKey) : rest.keyPrefix || null,
          tier: rest.tier || "free",
          verified: rest.verified === true,
        };
        migrated = true;
      }
    }
    this.users = users;
    this.byKeyHash.clear();
    for (const [email, u] of Object.entries(users)) {
      if (u.keyHash) this.byKeyHash.set(u.keyHash, email);
    }
    if (migrated) this.save();
  }

  save() {
    writeJsonFileAtomic(this.file, { version: VERSION, users: this.users });
  }

  get(email) {
    this.load();
    return this.users[email] || null;
  }

  create(email, user) {
    this.load();
    if (this.users[email]) throw new Error("account exists");
    this.users[email] = user;
    if (user.keyHash) this.byKeyHash.set(user.keyHash, email);
    this.save();
    return user;
  }

  update(email, changes) {
    this.load();
    const current = this.users[email];
    if (!current) throw new Error("no such account");
    if (changes.keyHash && changes.keyHash !== current.keyHash) {
      if (current.keyHash) this.byKeyHash.delete(current.keyHash);
      this.byKeyHash.set(changes.keyHash, email);
    }
    const next = { ...current, ...changes };
    for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
    this.users[email] = next;
    this.save();
    return next;
  }

  // Returns { email, user } for a presented key, or null.
  findByKey(key) {
    this.load();
    if (typeof key !== "string" || key.length < 10 || key.length > 200) return null;
    const email = this.byKeyHash.get(hashKey(key));
    return email ? { email, user: this.users[email] } : null;
  }
}

const stores = new Map();
function dbFile() {
  return process.env.AUTH_DB || path.join(__dirname, "../../data/users.json");
}
function getStore() {
  const file = dbFile();
  if (!stores.has(file)) stores.set(file, new UserStore(file));
  return stores.get(file);
}

module.exports = { getStore, UserStore };
