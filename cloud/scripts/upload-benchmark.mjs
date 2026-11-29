#!/usr/bin/env node
// Upload the Structural Benchmark data (issue #38) to R2, under benchmark/,
// for the Worker's /api/benchmark routes. BENCHMARK_DIR is the output of
// benchmark/build-benchmark.py: benchmark.json plus structures/<PDB>/*.pdb.
//
// Usage: CLOUDFLARE_ACCOUNT_ID=… CLOUDFLARE_API_TOKEN=… \
//        node upload-benchmark.mjs <BENCHMARK_DIR> [bucket=ppi-structures]

import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
const bucket = process.argv[3] || 'ppi-structures';
const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
if (!dir || !account || !token) {
  console.error('usage: CLOUDFLARE_ACCOUNT_ID=… CLOUDFLARE_API_TOKEN=… node upload-benchmark.mjs <BENCHMARK_DIR> [bucket]');
  process.exit(1);
}

// benchmark.json last, so the Worker never lists a structure that isn't there yet.
const files = [];
const sdir = path.join(dir, 'structures');
for (const pdb of fs.readdirSync(sdir).sort()) {
  for (const f of fs.readdirSync(path.join(sdir, pdb)).filter(n => n.endsWith('.pdb')).sort()) {
    files.push({ src: path.join(sdir, pdb, f), key: `benchmark/structures/${pdb}/${f}`, type: 'text/plain; charset=utf-8' });
  }
}
const index = { src: path.join(dir, 'benchmark.json'), key: 'benchmark/benchmark.json', type: 'application/json' };

const base = `https://api.cloudflare.com/client/v4/accounts/${account}/r2/buckets/${bucket}/objects/`;
async function put(f, attempt = 1) {
  const r = await fetch(base + f.key.split('/').map(encodeURIComponent).join('/'), {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': f.type },
    body: fs.readFileSync(f.src),
  });
  if (r.ok) return;
  if (attempt < 4 && (r.status === 429 || r.status >= 500)) {
    await new Promise(res => setTimeout(res, 1000 * attempt));
    return put(f, attempt + 1);
  }
  throw new Error(`${f.key}: ${r.status} ${await r.text()}`);
}

let next = 0, done = 0;
const failures = [];
async function worker() {
  while (next < files.length) {
    const f = files[next++];
    try { await put(f); } catch (e) { failures.push(e.message); }
    if (++done % 50 === 0 || done === files.length) process.stdout.write(`\r${done}/${files.length}`);
  }
}
await Promise.all(Array.from({ length: 8 }, worker));
process.stdout.write('\n');
if (failures.length) {
  console.error(`${failures.length} failed:\n` + failures.slice(0, 10).join('\n'));
  process.exit(1);
}
await put(index);
console.log(`uploaded ${files.length} structures + benchmark.json to r2://${bucket}/benchmark/`);
