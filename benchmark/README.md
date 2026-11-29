# Structural Benchmark data

The scripts and data here build the **Structural Benchmark and Conformational Analysis**
viewer (issue #38):

| File | What |
|---|---|
| `build-benchmark.py` | Superposes and scores every prediction against each experimental complex, and writes `benchmark.json` + `structures/` to `BENCHMARK_DIR` |
| `experimental_metadata.tsv` | Experimental details for each PDB entry: method, resolution, release date (ISO), effector and host constructs |

The full documentation is in
[`docs/STRUCTURAL_BENCHMARK_VIEWER.md`](../docs/STRUCTURAL_BENCHMARK_VIEWER.md). It covers the inputs on
Acacia, the metrics, how to rebuild, the API and the known gaps.
