const fs = require("fs");
const path = require("path");

function readJsonFile(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") return fallback;
    throw new Error(`could not read ${file}: ${e.message}`);
  }
}

// Write to a temporary file, then rename over the target, so a crash mid-write
// never leaves a half-written (corrupt) data file behind.
function writeJsonFileAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

module.exports = { readJsonFile, writeJsonFileAtomic };
