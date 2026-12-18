import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

// Compare the actual packaged snapshots, including generated course buckets.
async function snapshot(root) {
  const files = (await readdir(root, { recursive: true }))
    .filter((name) => name.endsWith(".json")).sort();
  assert(files.length > 0, `No JSON under ${root}`);
  const hashes = new Map();
  for (const name of files) {
    const bytes = await readFile(join(root, name));
    hashes.set(name, createHash("sha256").update(bytes).digest("hex"));
  }
  return hashes;
}

const web = await snapshot("dist/client/data");
const app = await snapshot(process.argv[2] ?? "ios/App/App/public/data");
assert.deepEqual([...app.keys()], [...web.keys()], "JSON file lists differ");
for (const [name, hash] of web) {
  assert.equal(app.get(name), hash, `Snapshot mismatch: ${name}`);
}
console.log(`Web and iOS match (${web.size} JSON files).`);
