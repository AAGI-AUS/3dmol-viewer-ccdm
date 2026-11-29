# Structural Benchmark and Conformational Analysis

The second of the app's two viewers (issue #38). The first, **Curated Effector–Host
Interaction Dataset**, is documented in
[`CURATED_DATASET_VIEWER.md`](CURATED_DATASET_VIEWER.md), and how both fit into the app is
described in [`ARCHITECTURE.md`](ARCHITECTURE.md).

This viewer compares the five methods' predicted complexes
with **21 experimentally determined effector–host complexes** from the manuscript benchmark,
and looks at whether effectors fold differently when predicted with their host.

- [Using the viewer](#using-the-viewer)
- [Metrics](#metrics)
- [The 21 experimental complexes](#the-21-experimental-complexes)
- [How the data is built](#how-the-data-is-built)
- [API](#api)
- [Deployment](#deployment)
- [Known gaps and caveats](#known-gaps-and-caveats)

---

## Using the viewer

After sign-in, a chooser offers two viewers:

- **Curated Effector–Host Interaction Dataset**: the PPI viewer, covering all curated
  interactions and their predicted complexes.
- **Structural Benchmark and Conformational Analysis**: this viewer.

**⇄ Benchmark** and **⇄ Dataset** at the top of each sidebar switch between the two. A
reload reopens whichever viewer was open last.

### Choosing a complex

The sidebar lists the 21 experimental complexes. Each row has:

- the PDB ID, which links to the RCSB PDB
- the effector allele and host protein
- the best DockQ any method reached for that complex

The search box matches PDB IDs, effector, allele, host and species names.

Selecting a complex shows:

- the effector – host names, and the pathogen → plant species
- a button that opens the entry on RCSB
- experimental details: method, resolution, release date, and the effector and host
  constructs, with links to UniProt
- for entries whose asymmetric unit has several copies, which copy the benchmark scored
  and its curation flag

### Experimental complex mode

- The experimental complex is drawn in grey: light for the effector, darker for the host.
- The selected method's prediction is superposed on it in colour: blue for the effector,
  orange for the host. The method buttons show each method's whole-complex TM-score.
- The checkboxes hide the experimental structure or the prediction, or colour the
  prediction by pLDDT.
- **All methods vs experimental** lists TM-score, DockQ, Fnat, iRMSD, LRMSD and the
  TM-score of each chain for every method. Click a row to show that method.
- **Interface Residues**: set a cutoff and click **Highlight Interface**. The interface is
  computed on both complexes on screen and drawn as cartoon plus sticks. The residue
  numbers for each complex are listed below the buttons.

### Effector · induced folding mode

- Shows the experimental effector in grey, with the **AF2 monomer** (green) and the
  **AlphaFold-Multimer complex's effector chain** (blue) superposed on it.
- Three cards show the TM-score of each against the experimental effector, and **ΔTM**.
- You can also add the AF3, Boltz-2, Chai-1 and ESMFold2 monomers. Each row shows its
  TM-score, RMSD and pTM.

### In both modes

- **Click any residue** to label it, for example `LYS 45 · Effector · AF3`. The
  **Selected** panel on the right lists the labels by model and chain. Click a label to
  remove it. **Clear all** and the **✕** button by the viewer remove every label.
- **⊙** resets the view, and **⬇** saves a PNG of the viewer.
- The dark and light themes are shared with the dataset viewer.

### Overview of all complexes

**📊 Overview of all complexes** opens a table of the 21 complexes × 5 methods. A selector
switches between TM complex, DockQ, TM effector and TM host. The table also shows:

- the experiment (method and resolution) for each entry
- the induced-folding columns: AF2 monomer, AFM effector and ΔTM
- the mean for each method
- for DockQ, how many complexes reach acceptable or better

Click a row to open that complex. **Download CSV** exports every metric, one row per
complex and method plus one per monomer, with the experimental details and species.

---

## Metrics

All TM-scores are **normalised by the experimental structure** (the reference), so they
answer "how much of the experimental structure does the prediction reproduce".

| Metric | Tool | What it measures |
|---|---|---|
| TM (complex) | US-align `-mm 1 -ter 1` | Global similarity of the whole two-chain complex, 0–1. Above about 0.5 means the same fold or arrangement |
| RMSD (complex) | US-align | Cα RMSD over the aligned residues after superposition, in Å |
| TM A / TM B | US-align TM-align mode | Each predicted chain against the same experimental chain, superposed on its own |
| DockQ | DockQ v2, mapping `AB:AB` | Interface quality, 0–1 |
| Fnat | DockQ | Fraction of experimental interface contacts the prediction reproduces |
| iRMSD | DockQ | RMSD of the interface residues, in Å |
| LRMSD | DockQ | RMSD of the smaller chain after superposing the larger one, in Å |
| Monomer TM | US-align TM-align mode | Effector monomer against the experimental effector chain |
| pTM | from the prediction tool | The tool's own confidence for the monomer (from `effector_monomer_ptm_5tool.csv`) |

DockQ quality bands (CAPRI):

| DockQ | Quality |
|---|---|
| ≥ 0.80 | high |
| 0.49 to 0.80 | medium |
| 0.23 to 0.49 | acceptable |
| below 0.23 | incorrect |

**Induced folding**, following the manuscript plan:

- ΔTM = TM(AFM complex effector chain vs experimental) − TM(AF2 monomer vs experimental).
- A positive ΔTM means the effector's predicted structure gets closer to its bound,
  experimental form when it is predicted together with its host.
- The note under the cards also gives the TM-score and RMSD between the AF2 monomer and
  the AFM effector chain directly.

**Interface residues** (viewer only, not part of the metrics above):

- A residue is at the interface if any of its atoms is within the cutoff (default 10 Å) of
  any atom of the partner chain.
- This is the same rule as the dataset viewer's `findInterfaceResidues` in `server.js`.
  The browser version gives identical residue lists, checked on 7XVG and 7NLJ at 5 and
  10 Å.

---

## The 21 experimental complexes

There are 17 interaction pairs. Some pairs have more than one PDB entry:

- AVR-PikD / Pikp-1-HMA: 5A6W and 6G10
- AvrSr35 / Sr35: 7XC2, 7XE0 and 7XVG

The full table, with method, resolution, release date and constructs, is in
[`benchmark/experimental_metadata.tsv`](../benchmark/experimental_metadata.tsv).

| PDB | Effector (allele) | Host | Method | Res. (Å) |
|---|---|---|---|---|
| 5A6W | AVR-Pik (AVR-PikD) | Pikp-1-HMA | X-ray | 1.6 |
| 6G11 | AVR-Pik (AVR-PikE) | Pikp-1-HMA | X-ray | 1.9 |
| 6FUB | AVR-Pik (AVR-PikE) | Pikm-1-HMA | X-ray | 1.3 |
| 6FUD | AVR-Pik (AVR-PikA) | Pikm-1-HMA | X-ray | 1.3 |
| 6FU9 | AVR-Pik (AVR-PikD) | Pikm-1-HMA | X-ray | 1.2 |
| 6G10 | AVR-Pik (AVR-PikD) | Pikp-1-HMA | X-ray | 1.35 |
| 5ZNG | AVR1-CO39 | RGA5-HMA | X-ray | 2.19 |
| 6FPG | Cmu1 | ZmKWL1 | X-ray | 1.8 |
| 6Q76 | AVR-Pia | Pikp-1-HMA | X-ray | 1.9 |
| 7B1I | AVR-Pik (AVR-PikF) | OsHIPP19-HMA | X-ray | 1.9 |
| 7A8X | AVR-Pik (AVR-PikC) | Pikh-1-HMA | X-ray | 2.3 |
| 7NLJ | APikL2 (APikL2A) | sHMA25 | X-ray | 1.8 |
| 7NMM | APikL2 (APikL2F) | sHMA94 | X-ray | 2.3 |
| 7PP2 | AVR-Pii | Exo70-F2 | X-ray | 2.69 |
| 7XC2 | AvrSr35 | Sr35 | cryo-EM | 3 |
| 7XE0 | AvrSr35 | Sr35 | cryo-EM | 3.33 |
| 7XVG | AvrSr35 | Sr35 | cryo-EM | 3.6 |
| 8PQ7 | Pi04314 | StPP1c | X-ray | 2.1 |
| 8R7A | PWL2 | OsHIPP43-HMA | X-ray | 1.8 |
| 9FYC | AVRa13 | MLA13 | cryo-EM | 3.8 |
| 9RSV | AVR-Pia | OsHPP09 | X-ray | 1.65 |

---

## How the data is built

The viewer computes nothing except the interface. Every metric and every superposition is
precomputed once, on the VM, by
[`benchmark/build-benchmark.py`](../benchmark/build-benchmark.py).

### Inputs

These come from the manuscript benchmark's data release, which has two parts: the
experimental structures and the effector monomer predictions. Unzip them into one working
folder (`WORK` below):

- `experimental_structures/experimental_structures.zip`: 21 subdirectories, one per PDB
  entry, each with:
  - `<PDB>.cif`: the deposited entry
  - `<PDB>_complex_scored.pdb`: the scored two-chain complex, chain A = effector,
    B = host
  - `<PDB>_effector.pdb` and `<PDB>_host.pdb`

  The zip also has `manifest.csv` (deposited chains, copy counts, curation flag) and a
  README.
- `effector_monomers/`: `af2_`, `af3_`, `boltz_`, `chai_` and `esmfold2_monomers.zip`,
  plus `effector_monomer_ptm_5tool.csv`.

Other inputs:

- **Predicted complexes:** the `structures/` folder of the cloud export
  (`cloud/export/export-data.mjs`), laid out as `<method>/<pair>/model_0.<ext>`. This is
  the same model of each method that the dataset viewer serves (AF3 top-ranked, Chai-1 best
  `aggregate_score`, and so on).
- **Species:** from the curated dataset TSV, `INPUT_DATA_DIR/metadata_curated_positive.tsv`
  (override with `CURATED_TSV`).
- **Experimental details:** from
  [`benchmark/experimental_metadata.tsv`](../benchmark/experimental_metadata.tsv).

### Steps, for each experimental complex

1. Clean the experimental complex: remove waters, ligands, hydrogens and alternate
   conformations.
2. For each method's predicted complex:
   1. Relabel its first two chains A and B. One file needs this: the AFM file for 7A8X
      uses chains B and C.
   2. Superpose it on the experimental complex with US-align, and save the superposed
      coordinates.
   3. Score each chain with TM-align mode, and save the effector chain superposed on the
      experimental effector.
   4. Run DockQ.
3. Superpose each tool's effector monomer on the experimental effector with TM-align
   mode, and add its pTM.
4. Compute induced folding from the AF2 monomer and the AFM effector chain.

### Tools

Install the tools in a `tools/` folder inside `WORK`:

- **US-align**, built from https://github.com/pylelab/USalign (version 20261019)
- **a venv** with DockQ 2.1.3 and gemmi 0.7.5

The versions used are recorded in `benchmark.json` under `tools`.

### Rebuild

```bash
# From WORK: inputs unzipped in unz/, the PTM CSV copied into unz/.
# INPUT_DATA_DIR, EXPORT_DIR and BENCHMARK_DIR are your own locations.
T=tools
INPUT_DATA_DIR=$INPUT_DATA_DIR USALIGN=$T/USalign/USalign DOCKQ=$T/venv/bin/DockQ \
  $T/venv/bin/python path/to/repo/benchmark/build-benchmark.py \
  unz/experimental_structures/experimental_structures unz \
  "$EXPORT_DIR/structures" "$BENCHMARK_DIR" \
  path/to/repo/benchmark/experimental_metadata.tsv
```

A rebuild takes about 3.5 minutes and writes about 82 MB to `BENCHMARK_DIR`:

```
BENCHMARK_DIR/
├── benchmark.json                    entries, metrics, experimental details, tool versions
└── structures/<PDB>/
    ├── experimental.pdb              experimental complex (A = effector, B = host)
    ├── complex_<method>.pdb          predicted complex, superposed on it
    ├── effector_<method>.pdb         its effector chain, superposed on the experimental effector
    └── monomer_<tool>.pdb            effector monomer, superposed on the experimental effector
```

`<method>` is one of `af3`, `afm`, `boltz2`, `chai` or `esmfold2`. `<tool>` is one of
`af2`, `af3`, `boltz`, `chai` or `esmfold2`.

---

## API

Both routes need the same Bearer token as the rest of the API.

| Method | Endpoint | Returns |
|---|---|---|
| GET | `/api/benchmark` | `benchmark.json`. Returns 404 when `BENCHMARK_DIR` has no data; the app then hides the chooser and the switch button |
| GET | `/api/benchmark/structure/:pdb/:file` | A PDB file from `structures/<PDB>/`. `:pdb` must be four characters (`[0-9A-Z]`) and `:file` must be one of the names above; anything else returns 404 |

---

## Deployment

**VM** (`server.js`):

- Set `BENCHMARK_DIR`. If it is unset, it defaults to `data/experimental_benchmark`
  inside the app directory.
- No other configuration is needed.
- On beta (`/beta/`), the page passes `API_BASE` to `public/js/benchmark.js`. nginx
  rewrites `/api/` only in HTML, so a separate script needs the prefix handed to it.

**Cloud** (Cloudflare Worker):

- The Worker serves the same two routes from R2, under the `benchmark/` prefix, to
  signed-in users only. Demo visitors get a 401, so the page doesn't offer them the
  benchmark viewer.
- Upload the data with `node cloud/scripts/upload-benchmark.mjs "$BENCHMARK_DIR"` (see
  `cloud/README.md`).
- The interface is computed in the browser, so the Worker's CPU limit doesn't apply to it.

---

## Known gaps and caveats

- **Missing predictions:** AlphaFold-Multimer has no model for **5A6W, 6G10 and 6FUB**,
  and Chai-1 has none for **8R7A**, because those runs failed. These show as "no
  prediction", and the three AFM gaps have no induced-folding values.
- **Recomputed metrics:** the values are recomputed here with the tools the manuscript
  pipeline used, not copied from the manuscript tables, so small differences are possible.
- **Residue numbering:** experimental structures keep their deposited numbering, while
  predictions are numbered along the full-length sequence. Residue numbers therefore
  differ between the two, and the viewer lists the two interfaces side by side rather than
  matching them.
- **Shorter constructs:** experimental constructs are often truncated (for example, Sr35
  is not always full length in the cryo-EM entries). Because TM-scores are normalised by
  the experimental structure, the parts of a prediction outside the construct don't count
  against it.
- **Multi-copy entries:** some entries have several effector and host copies in the
  asymmetric unit. The benchmark scores one copy, chosen by the manuscript pipeline; see
  `manifest.csv` and the note in the viewer.
