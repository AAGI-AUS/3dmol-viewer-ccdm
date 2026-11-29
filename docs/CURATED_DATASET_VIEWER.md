# Curated Effector–Host Interaction Dataset

The first of the app's two viewers, also called the PPI viewer. It is for browsing the
curated effector–host interactions and the predicted complexes for each one, from five
structure prediction methods, with their confidence scores and predicted interface
residues.

The other viewer, **Structural Benchmark and Conformational Analysis**, is documented in
[`STRUCTURAL_BENCHMARK_VIEWER.md`](STRUCTURAL_BENCHMARK_VIEWER.md). How both fit into the
app is described in [`ARCHITECTURE.md`](ARCHITECTURE.md).

- [The dataset](#the-dataset)
- [Using the viewer](#using-the-viewer)
- [Prediction scores](#prediction-scores)
- [Which structure is shown for each method](#which-structure-is-shown-for-each-method)
- [Exports](#exports)
- [API](#api)
- [Data layout](#data-layout)
- [Known gaps and caveats](#known-gaps-and-caveats)

---

## The dataset

The dataset holds **147 curated effector–host interactions**. Between them they cover:

- 78 effector names
- 30 pathogen species
- 21 plant species

The curation is in `metadata_curated_positive.tsv`. Each row has:

- the effector name and allele, and the plant protein or domain
- the pathogen and plant species
- the PDB entry, if there is one
- references and citation
- evidence of interaction, experiment type, host protein description, interaction and
  mechanism
- the effector and host sequences
- the prediction scores for every method

Every interaction was predicted with five methods:

| Key | Method |
|---|---|
| `af3` | AlphaFold 3 |
| `afm` | AlphaFold-Multimer |
| `boltz2` | Boltz-2 |
| `chai` | Chai-1 |
| `esmfold2` | ESMFold2 |

Chain **A is always the effector** and chain **B the target (host)** protein (issue #8).

---

## Using the viewer

After sign-in, pick **Curated Effector–Host Interaction Dataset** on the chooser. If the
benchmark data isn't installed there's no chooser, and this viewer opens directly.
**⇄ Benchmark** at the top of the sidebar switches to the other viewer.

The sidebar has four tabs.

### Browse

- **Filter Interactions**: choose plant species and pathogen species, both multi-select
  (Ctrl/Cmd+click), and an effector name.
  - Each list only offers values that still match the other two filters, so every
    combination gives results.
  - **Clear filters** resets all three.
- **Matching Interactions**: the interactions that pass the filters. Click one to select
  it.

### Model

- **Model Quality**: a preview of each method's headline score for the selected
  interaction.
- **📊 Compare all prediction scores** opens the full score table (see
  [Prediction scores](#prediction-scores)).
- **Prediction Method**: choose AF3, AFM, Boltz-2, Chai-1 or ESMFold2. Methods without a
  prediction for this interaction are greyed out.
- **Load Structure** draws it.

### Display

- **Display Style**: Cartoon, Stick or Surface.
- **Color by pLDDT confidence**: AlphaFold DB bands, read from the B-factor column, which
  every method fills.

  | pLDDT | Band |
  |---|---|
  | > 90 | very high |
  | 70 to 90 | confident |
  | 50 to 70 | low |
  | < 50 | very low |

- **Colors**: separate structure and interface colours for chain A (effector) and chain B
  (target). The defaults are colour-blind-safe, and **Reset to defaults** restores them.
- **Interface Residues**: set a cutoff (default 10 Å) and click **Highlight Interface**.
  - A residue is at the interface if any of its atoms is within the cutoff of any atom of
    the partner chain.
  - The residues are drawn in the interface colour and listed per chain.
  - **Clear Highlight** removes them.

### Details

The curated annotation of the selected interaction: species, PDB, references, evidence,
experiment type, host protein description and mechanism.

### In the viewer

- **Click a residue** to label it, and click it again to remove the label. The
  **Selected** panel on the right lists the labels by chain. The bar at the bottom left
  shows the last residue clicked.
- **Sequence panel** (≡): the sequence of each chain, synced with the residue labels and
  the interface highlight. It is coloured by pLDDT when pLDDT colouring is on, and each
  chain has a **Copy FASTA** button.
- **Controls**:

  | Button | Action |
  |---|---|
  | + / − | zoom |
  | ⊙ | reset view |
  | ↻ | spin |
  | ✕ | clear labels |
  | ≡ | show or hide sequences |
  | ⬇ | export (see [Exports](#exports)) |

- **Theme**: Dark or Light, top right. The choice is remembered and shared with the
  benchmark viewer.
- **AlphaFold 3 notice**: while an AF3 model is on screen, a notice shows the
  non-commercial terms. **§** in the sidebar header opens the full terms.
- **?** opens help and links to the repository's issues.

---

## Prediction scores

All scores come from the curated TSV, one set per method. **Compare all prediction
scores** shows them in two layouts:

- **Heatmap** or **Table**
- **Summary**, one row per quantity, or **Extended**, which adds the per-direction values
  each summary row was combined from (issue #22)

The table can be copied as TSV or downloaded as CSV.

| Group | Score | Meaning |
|---|---|---|
| Global confidence | pTM | Predicted TM-score of the whole complex |
| | ipTM | Interface predicted TM-score |
| | 0.8·ipTM + 0.2·pTM | AlphaFold ranking score, the usual headline number |
| Interface quality | pDockQ | Predicted DockQ for the interface |
| | pDockQ2 (effector A / target B) | pDockQ2 for each chain |
| | LIS | Local interaction score, the larger of the two directions |
| | ipSAE | Interface pairwise score, the larger of the two directions |
| Per-chain & MSA depth | Fraction disorder | Fraction of residues predicted disordered (lower is better) |
| | Effector pTM / Host pTM | pTM of each chain |
| | MSA depth effector / host | Alignment depth: the non-gap depth where the method reports one, otherwise the unpaired depth |

The Extended view adds:

- LIS and ipSAE in both directions
- paired, unpaired and non-gap MSA depths

A method that reported no score for an interaction gets no column.

---

## Which structure is shown for each method

Only the **best-ranked model** of each method is served, and the model selector was
removed (issue #21).

| Method | File served | How it is chosen |
|---|---|---|
| AF3 | `<id>_model.cif` | AF3's top-ranked sample (sample numbers are not a ranking) (#28) |
| AFM | `ranked_0.pdb` | AFM's own ranking. Never an unrelaxed fallback (rule 1 in [`ARCHITECTURE.md`](ARCHITECTURE.md)) |
| Boltz-2 | `<id>_model_0.cif` | The pipeline produces a single model |
| Chai-1 | `pred.model_idx_<n>.cif` | The highest `aggregate_score` in `scores.model_idx_<n>.npz` (#28) |
| ESMFold2 | `<id>_structure.cif` | Single model |

For AFM, Boltz-2, Chai-1 and ESMFold2, some on-disk folder names differ from the TSV
identifier because of special characters. A static `ID_ALIASES` table in `server.js` maps
them (rule 2 in [`ARCHITECTURE.md`](ARCHITECTURE.md)). Alias targets must match the folder
name byte for byte; one of them contains non-breaking spaces (#35).

---

## Exports

The **⬇** menu in the viewer offers:

- **Image (PNG)** of the current view
- **Structure file**: the file exactly as the method wrote it, renamed
  `<identifier>_<method>.<ext>`
- **Sequences (FASTA)**
- **Video (WEBM)**: a 6-second clip of the structure spinning

Where the browser supports it, a save dialog opens. Otherwise the file is zipped so its
format survives (#5). Exported AF3 images, videos and score tables carry the AF3 notice
(#27).

---

## API

All routes need `Authorization: Bearer <token>` from `POST /api/login`.

| Method | Endpoint | Returns |
|---|---|---|
| GET | `/api/metadata/filters?plantSpecies=&pathogenSpecies=&effectorName=` | Option lists, each filtered by the other two fields |
| GET | `/api/metadata/search?plantSpecies=&pathogenSpecies=&effectorName=` | `{ entries: [...] }` |
| GET | `/api/metadata/entry/:id` | One curated row, including its scores |
| GET | `/api/scores/metrics` | Score groups, metric definitions and method labels |
| GET | `/api/methods/:id` | Which methods have a model for this interaction |
| GET | `/api/structure/:method/:id/0` | The structure file (`X-File-Format: pdb` or `cif`) |
| GET | `/api/structure/:method/:id/0/sequence` | Residues for each chain |
| GET | `/api/structure/:method/:id/0/interface?cutoff=10` | `{ cutoff, interface: { A: [...], B: [...] } }`, with a cutoff from 1 to 30 Å |

The model segment is always `0`, because only the best-ranked model is served.

---

## Data layout

The viewer reads everything live from `INPUT_DATA_DIR`. Set it in the service
environment; if it is unset, it defaults to `data/input_data` inside the app directory:

```
INPUT_DATA_DIR/
├── metadata_curated_positive.tsv
├── curated_positive_af3_results/<id>/<id>_model.cif
├── curated_positive_afm_results/<id>/<id>/ranked_0.pdb
├── curated_positive_boltz2_results/<id>.yaml/boltz_results_<id>/predictions/<id>/<id>_model_0.cif
├── curated_positive_chai_results/models/<id>/pred.model_idx_<n>.cif (+ scores.model_idx_<n>.npz)
└── curated_positive_esmfold2_results/<id>/<id>_structure.cif
```

The full tree, and the rules behind it, are in the README and in
[`ARCHITECTURE.md`](ARCHITECTURE.md).

---

## Known gaps and caveats

Not every interaction has a model from every method. Some runs failed, mostly from GPU
memory on long sequences. The resolvers check whether the files exist, so a failed run
simply shows as "no model".

Models available, out of 147 interactions (checked 2026-11-29):

| Method | Interactions with a model |
|---|---|
| AF3 | 147 |
| AFM | 131 |
| Boltz-2 | 146 |
| Chai-1 | 134 |
| ESMFold2 | 140 |
