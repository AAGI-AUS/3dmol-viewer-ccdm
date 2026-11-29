# 3Dmol Structure Prediction Viewer

A web-based protein structure viewer for effector–host interaction predictions, built with [3Dmol.js](https://3dmol.org). Browses and visualises predictions produced by **five different structure prediction methods** for the same curated set of effector/host protein pairs, with cross-method comparison, interface residue detection, pLDDT confidence coloring, and customisable colours.

## Features

- **Curated pair browser** — search and cross-filter interaction pairs by plant species, pathogen species, and effector name (each filter's options are derived from the other two, so every combination stays valid)
- **Multi-method structure comparison** — switch between AF3, AlphaFold-Multimer, Boltz-2, Chai-1, and ESMFold2 predictions for the same pair, and between ranked models within a method
- **Interface residue detection** — highlight residues within a configurable distance cutoff (default 10 Å) between chains
- **pLDDT confidence coloring** — optional per-residue coloring using the AlphaFold DB confidence bands (read from the B-factor / `_atom_site.B_iso_or_equiv` field, present in every method's output)
- **Sequence viewer panel** — per-chain sequence display synced to residue selection/highlighting
- **Live colour pickers** — independently set structure and interface colours for Chain A and Chain B
- **Display styles** — Cartoon, Stick, Surface
- **JWT authentication** — login-protected; designed for easy migration to a remote user database
- **Structural Benchmark and Conformational Analysis** — a second viewer, chosen after sign-in: 21 experimental complexes, each method's prediction superposed and scored against them (TM-score, DockQ), and induced folding of the effector (AF2 monomer vs AlphaFold-Multimer). See [Structural Benchmark](#structural-benchmark-and-conformational-analysis)

> **Rebuilding this app elsewhere?** See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the full system architecture plus a copy-paste-ready prompt for reconstructing it from scratch with Claude.

## Documentation

| Document | What it covers |
|---|---|
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | System architecture, the rules for resolving each method's files, and a rebuild-from-scratch prompt. Links each viewer's description file |
| [`docs/CURATED_DATASET_VIEWER.md`](docs/CURATED_DATASET_VIEWER.md) | The Curated Effector–Host Interaction Dataset viewer: the dataset, how to use the viewer, its prediction scores, which structure is shown for each method, exports, API and gaps |
| [`docs/STRUCTURAL_BENCHMARK_VIEWER.md`](docs/STRUCTURAL_BENCHMARK_VIEWER.md) | The Structural Benchmark and Conformational Analysis viewer: how to use it, its metrics, the 21 experimental complexes, how its data is built, its API and known gaps |
| [`INSTALL.md`](INSTALL.md) | Installation |
| [`CHANGELOG.md`](CHANGELOG.md) | Changes by release |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | How to contribute |

---

## Supported Prediction Methods

| Key | Label | Models served | Notes |
|---|---|---|---|
| `af3` | AlphaFold3 | 1 (top-level `PairName_model.cif`) | the top-ranked of five samples; sample numbers are not a ranking |
| `afm` | AlphaFold-Multimer | 1 (`ranked_0.pdb`) | the best-ranked model only (#21); never an unrelaxed fallback — see rule below |
| `boltz2` | Boltz-2 | 1 (`model_0`) | this pipeline only emits a single model per pair |
| `chai` | Chai-1 | 1 (`pred.model_idx_<n>.cif`) | the model with the highest `aggregate_score` in `scores.model_idx_<n>.npz`; idx numbers are not a ranking |
| `esmfold2` | ESMFold2 | 1 (`_structure.cif`) | single-model method |

Each method has its own resolver function in `server.js` (`resolveAf3`, `resolveAfm`, `resolveBoltz2`, `resolveChai`, `resolveEsmfold2`), and `GET /api/methods/:id` reports which models are actually available for a given pair across all five.

Not every pair has output from every method — some prediction runs failed (typically GPU out-of-memory on unusually long sequences). The resolvers check file existence directly, so a method with no completed run for a pair simply reports zero available models rather than erroring.

---

## Data Structure Expected

The viewer reads directly from a shared input data directory (`INPUT_DATA_DIR`) containing the curated metadata TSV and one output directory per method:

```
INPUT_DATA_DIR/
├── metadata_curated_positive.tsv
├── curated_positive_af3_results/
│   └── PairName/
│       ├── PairName_model.cif             # top-ranked sample, the one served
│       └── seed-1_sample-N/
│           └── PairName_seed-1_sample-N_model.cif
├── curated_positive_afm_results/
│   └── PairName/
│       └── PairName/                      # nested subdirectory, same name
│           └── ranked_N.pdb
├── curated_positive_boltz2_results/
│   └── PairName.yaml/
│       └── boltz_results_PairName/predictions/PairName/
│           └── PairName_model_0.cif
├── curated_positive_chai_results/
│   └── models/
│       └── PairName/
│           └── pred.model_idx_N.cif
└── curated_positive_esmfold2_results/
    └── PairName/
        └── PairName_structure.cif
```

`PairName` is the pair identifier as it appears in the `Identifier` column of the metadata TSV (see aliasing rule below — the on-disk directory name doesn't always match exactly).

---

## Rules Applied When Resolving Structures

These were added after auditing the pipeline outputs against the metadata TSV and finding two systematic issues affecting cross-method lookups.

### 1. Identifier aliasing (special-character mismatches)

AlphaFold3 sanitizes special characters out of job names on submission, and the metadata TSV's `Identifier` column was generated from AF3's spelling. The other four pipelines (AFM, Boltz-2, Chai, ESMFold2) were run with the literal, unsanitized name, so for a handful of pairs the on-disk directory name differs from the TSV identifier — meaning those pairs' non-AF3 data was invisible to the viewer even though the files existed.

Confirmed characters affected: Greek letters (`α`, `ε`), parentheses, semicolons, and extra whitespace around abbreviations — all silently dropped or collapsed by AF3's sanitizer but preserved by the other four pipelines.

Watch out for invisible characters. The `Pst15882_Puccinia_striiformis f._sp. tritici…` directories use **non-breaking spaces (U+00A0)**, not ordinary spaces. They look the same in a terminal, but they don't match a typed alias, and until #35 all four methods showed "no model" for that pair. Write alias targets byte-for-byte as they are on disk, and use `\u00A0`-style escapes in `server.js` for anything outside ASCII that isn't visible. To check a name, run `ls <dir> | grep <pair> | od -c`; a non-breaking space shows up as `302 240`.

Fix: a static `ID_ALIASES` map in `server.js` (TSV identifier → actual on-disk name), applied only to the `afm`, `boltz2`, `chai`, and `esmfold2` resolvers — never to `af3`, whose directory names already match the TSV identifier for every pair. The map is explicit and static rather than fuzzy-matched at runtime, so a future naming collision can't silently mismatch two different pairs.

### 2. AFM: only the official `ranked_*.pdb` files are served, with no fallback

The AFM resolver previously fell back to `unrelaxed_model_N_multimer_v3_pred_0.pdb` whenever a `ranked_N.pdb` file was missing for a given model index. This silently served an unrelaxed structure (steric clashes not resolved) as if it were a valid ranked prediction, and — worse — meant pairs with a genuinely failed/incomplete run (no `ranked_*.pdb` at all) still displayed a structure instead of correctly reporting "no model available."

Fix: `resolveAfm` now only ever looks for `ranked_0.pdb` … `ranked_4.pdb`. If a given index is missing, it is simply omitted — never substituted with an unrelaxed file.

---

## Server Architecture

```
Internet
   │  restricted by firewall (temporary — see note below)
   ▼
 nginx  ──► proxy_pass ──► Node.js (port 3000)
   │                            │
   │                            <app directory>/
   │                            ├── server.js        # Express API + JWT auth
   │                            ├── package.json
   │                            ├── public/
   │                            │   └── index.html   # single-page app (3Dmol.js)
   │                            └── deploy/          # service + nginx config templates
   ▼
 reads structure files + metadata TSV live from
 the shared input data directory on every request
```

> **Current deployment state — temporary.**
> - Access is currently restricted at the network firewall to a small set of approved source addresses, rather than being open to the public internet. This is a stop-gap access control, not a replacement for authentication — the app-level login is still required regardless.
> - The server is currently reached by IP address rather than a DNS hostname, so **no TLS certificate has been issued**. Let's Encrypt/Certbot (see below) requires a resolvable hostname and cannot issue a certificate for a bare IP. Traffic is not yet encrypted end-to-end; treat this as an interim state until a hostname is assigned and a certificate is provisioned.

---

## Quick Install (fresh Ubuntu 22.04)

```bash
git clone <this-repo-url>
cd 3dmol-viewer-ccdm
bash deploy/setup.sh /path/to/your/input_data
```

The script installs Node.js 20, configures nginx as a reverse proxy, registers a systemd service, and starts the app on port 80.

After setup, set your credentials in the `3dmol` service (`sudo systemctl edit --full 3dmol`):

```ini
Environment=ADMIN_PASSWORD=your-password
Environment=JWT_SECRET=your-long-random-secret
```

Then reload:

```bash
sudo systemctl daemon-reload && sudo systemctl restart 3dmol
```

### Enable HTTPS with Let's Encrypt

Once the server has a public **hostname** (not just an IP — see note above), issue a free trusted certificate with Certbot:

```bash
sudo apt-get install -y certbot python3-certbot-nginx
sudo certbot --nginx -d your-hostname.example.com \
  --non-interactive --agree-tos --email your@email.com --redirect
```

Certbot automatically configures nginx for HTTPS and sets up a systemd timer for renewal. No further action is needed — certificates renew automatically before expiry.

### Manual install

```bash
npm install --omit=dev
export INPUT_DATA_DIR=/path/to/input_data
export PORT=3000
export ADMIN_PASSWORD=your-password
export JWT_SECRET=your-secret
node server.js
```

---

## Configuration

| Variable | Required | Description |
|----------|----------|-------------|
| `INPUT_DATA_DIR` | yes | Path to the shared directory containing the metadata TSV and all five method result directories |
| `METADATA_TSV` | no (default `INPUT_DATA_DIR/metadata_curated_positive.tsv`) | Override path to the metadata TSV |
| `ADMIN_PASSWORD` | yes | Login password for the `admin` user |
| `JWT_SECRET` | yes | Secret for signing JWT tokens — use a long random string |
| `PORT` | no (default 3000) | HTTP port the Node app listens on |
| `BENCHMARK_DIR` | no (default `data/experimental_benchmark` in the app directory) | Output of `benchmark/build-benchmark.py`. If it is missing, the benchmark viewer and the viewer chooser are hidden |

> **Never commit credentials.** Set all secrets via environment variables or the systemd service file on the server. The systemd service file itself should not be committed if it contains real values.

---

## Managing Users

The password is set via the `ADMIN_PASSWORD` environment variable — no plaintext credentials in the code.

To change the password, update the systemd service:

```bash
sudo systemctl edit 3dmol
# Add under [Service]:
#   Environment=ADMIN_PASSWORD=new-password
sudo systemctl restart 3dmol
```

**Future:** replace the in-memory `USERS` object in `server.js` with a database lookup — the `bcrypt.compareSync` call in `POST /api/login` is the only change point.

---

## API Reference

All endpoints except `POST /api/login` require a Bearer token in the `Authorization` header.

### Auth

| Method | Endpoint | Body | Returns |
|--------|----------|------|---------|
| POST | `/api/login` | `{ username, password }` | `{ token, username }` |

Token expires after 8 hours.

### Metadata

| Method | Endpoint | Query | Returns |
|--------|----------|-------|---------|
| GET | `/api/metadata/filters` | `?plantSpecies=&pathogenSpecies=&effectorName=` | cross-filtered option lists for the other two fields |
| GET | `/api/metadata/search` | `?plantSpecies=&pathogenSpecies=&effectorName=` | `{ entries: [...] }` |
| GET | `/api/metadata/entry/:id` | — | metadata row for one pair |

### Structures

| Method | Endpoint | Query | Returns |
|--------|----------|-------|---------|
| GET | `/api/methods/:id` | — | `{ methods: { af3: { label, models }, afm: {...}, boltz2: {...}, chai: {...}, esmfold2: {...} } }` |
| GET | `/api/structure/:method/:id/:model` | — | Structure file (PDB or mmCIF, `text/plain`, format in `X-File-Format` header) |
| GET | `/api/structure/:method/:id/:model/sequence` | — | Per-chain residue sequence |
| GET | `/api/structure/:method/:id/:model/interface` | `?cutoff=10` | `{ cutoff, interface: { A: [...resi], B: [...resi] } }` |

**Interface cutoff** — distance in Ångströms between any atom pair across chains. Min 1 Å, max 30 Å, default 10 Å.

### Structural benchmark

| Method | Endpoint | Returns |
|--------|----------|---------|
| GET | `/api/benchmark` | `benchmark.json`: entries with experimental details, per-method complex metrics, monomer metrics and induced folding (404 if `BENCHMARK_DIR` has no data) |
| GET | `/api/benchmark/structure/:pdb/:file` | PDB file, already superposed on the experimental complex. `:file` is one of `experimental`, `complex_<method>`, `effector_<method>` or `monomer_<af2\|af3\|boltz\|chai\|esmfold2>` |

---

## Structural Benchmark and Conformational Analysis

> **Full documentation:** [`docs/STRUCTURAL_BENCHMARK_VIEWER.md`](docs/STRUCTURAL_BENCHMARK_VIEWER.md)

The second viewer compares predictions with 21 experimentally determined complexes from
the manuscript benchmark. Its metrics and superpositions are precomputed by
[`benchmark/build-benchmark.py`](benchmark/build-benchmark.py), using US-align, its
TM-align mode and DockQ. Every TM-score is normalised by the experimental structure.

- **Experimental complex**: the experimental complex in grey, and the selected method's
  prediction superposed on it in colour. A table compares all five methods: whole-complex
  TM-score, DockQ, Fnat, iRMSD, LRMSD, and the TM-score of each chain.
- **Effector · induced folding**: the experimental effector with the AF2 monomer and the
  AlphaFold-Multimer effector chain superposed on it. ΔTM is the TM-score of the complex
  effector minus that of the monomer, so a positive value means the effector gets closer
  to its bound form when predicted with its host. The other tools' monomers can be added.
- **Residues and interface**: click a residue to label it. **Highlight Interface**
  computes the interface in the browser on both complexes shown, using the PPI viewer's
  rule (any atom within the cutoff of the partner chain).
- **Overview** of all complexes × methods, with a CSV export.

The experimental structures keep their deposited residue numbering, while predictions are
numbered along the full-length sequence, so residue numbers differ between the two.

---

## Service Management

```bash
sudo systemctl status 3dmol
sudo systemctl restart 3dmol
sudo journalctl -u 3dmol -f
sudo systemctl reload nginx
```

---

## Security Notes

- `ADMIN_PASSWORD` and `JWT_SECRET` must be set as environment variables — never hardcoded or committed
- The app runs behind nginx; port 3000 is never exposed externally
- **Interim state:** inbound access is currently restricted at the network firewall to approved source addresses, and the deployment is not yet served over HTTPS (see [Server Architecture](#server-architecture)) — do not treat this as the final security posture
- Once a hostname is assigned, enable HTTPS via Let's Encrypt/Certbot and relax the firewall rule accordingly
- `.env` is in `.gitignore` — never commit credentials to the repository

## AlphaFold 3 Output

AlphaFold 3 predictions shown or exported by this viewer are for non-commercial use only and
are subject to the [AlphaFold 3 Output Terms of Use](https://github.com/google-deepmind/alphafold3/blob/main/OUTPUT_TERMS_OF_USE.md).
Cite Abramson, J. et al., *Nature* 630, 493–500 (2024). This project is not affiliated with or
endorsed by Google, Google DeepMind or Isomorphic Labs, and it does not publish the AlphaFold 3
model parameters.

`public/legal/` holds a verbatim copy of the terms (`AF3_OUTPUT_TERMS_OF_USE.txt`) and the
notice (`LEGALLY_BINDING_TERMS_OF_USE.txt`). The viewer's § panel lists the
modifications made to the predictions and the prediction metadata. Update that panel if the
served files or the AlphaFold 3 run configuration change.

## License 
This project is licensed under the BSD 3-Clause License. See [LICENSE](LICENSE) for details.

Copyright (c) 2026 Curtin University and GRDC
