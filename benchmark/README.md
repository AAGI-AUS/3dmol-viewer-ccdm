# Structural Benchmark data

This folder builds the data for the **Structural Benchmark and Conformational Analysis**
viewer (issue #38). The viewer compares predicted complexes with experimentally determined
structures. All of its metrics and superpositions are computed here, once, on the VM. The
viewer only fetches and draws them.

| File | What |
|---|---|
| `build-benchmark.py` | Superposes and scores every prediction against each experimental complex and writes `benchmark.json` + `structures/` |
| `experimental_metadata.tsv` | Experimental details for each PDB entry: method, resolution, release date (ISO), effector and host constructs |

## Inputs

These come from the manuscript benchmark, on Acacia at
`pawsey1142:pavel-structuralbio-phd/chapter1/benchmarking_datasets/`:

- `experimental_structures/experimental_structures.zip`: 21 PDB entries covering 17
  interaction pairs. Each entry has the deposited `.cif`, `<PDB>_complex_scored.pdb`
  (chain A = effector, B = host), `<PDB>_effector.pdb` and `<PDB>_host.pdb`, plus
  `manifest.csv`.
- `effector_monomers/`: effector monomer predictions from AF2, AF3, Boltz-2, Chai-1 and
  ESMFold2 (one zip per tool), and `effector_monomer_ptm_5tool.csv` with their pTM.

The predicted complexes come from the cloud export (`/mnt/3dmol/cloud_export/structures`).
That export holds the same model of each method that the PPI viewer serves. Species names
come from the curated dataset TSV (`CURATED_TSV`, by default
`/mnt/structures-server/input_data/metadata_curated_positive.tsv`).

## What is computed

For each experimental complex, the script:

- Scores each of the 5 **predicted complexes** with:
  - US-align `-mm 1 -ter 1` for the whole complex: TM-score and RMSD.
  - US-align's TM-align mode for each chain against the experimental chain.
  - DockQ v2 (mapping `AB:AB`): DockQ, Fnat, iRMSD and LRMSD.
- Superposes each of the 5 **effector monomers** on the experimental effector chain with
  TM-align mode, and adds the pTM from the CSV.
- Computes **induced folding**, following the manuscript plan: the TM-score of the AF2
  monomer and of the AFM complex's effector chain, both against the experimental effector.
  ΔTM is the complex score minus the monomer score. It also records the TM-score between
  the AF2 monomer and the AFM effector.

All TM-scores are normalised by the experimental structure. Predictions are relabelled so
that their first two chains are A and B. One file needs this: the AFM file for 7A8X uses
chains B and C.

These are the same tools the manuscript pipeline used, but the values are **recomputed
here**, not copied from the manuscript tables, so small differences are possible.

## Rebuilding

The tools live on the VM in `/mnt/3dmol/experimental_benchmark/tools`:

- US-align, built from https://github.com/pylelab/USalign
- a venv with `DockQ` (2.1.3) and `gemmi`

```bash
cd /mnt/3dmol/experimental_benchmark          # unzipped inputs in unz/, the PTM CSV copied into unz/
T=$PWD/tools
USALIGN=$T/USalign/USalign DOCKQ=$T/venv/bin/DockQ $T/venv/bin/python build-benchmark.py \
  unz/experimental_structures/experimental_structures unz \
  /mnt/3dmol/cloud_export/structures /mnt/structures-server/experimental_benchmark \
  experimental_metadata.tsv
```

A rebuild takes about 3.5 minutes. The output is about 82 MB:

- `benchmark.json`
- `structures/<PDB>/` with these files:
  - `experimental.pdb`
  - `complex_<method>.pdb`
  - `effector_<method>.pdb`
  - `monomer_<tool>.pdb`

`server.js` serves that folder from `BENCHMARK_DIR`. The cloud Worker serves the same
files from R2.

## Gaps

AFM has no model for 5A6W, 6G10 and 6FUB, and Chai-1 has none for 8R7A. These runs
failed. The viewer shows "no prediction" for them, and those entries have no
induced-folding values.
