#!/usr/bin/env python3
"""Build the data for the "Comparison to experimental complexes" viewer (#38).

For each of the experimental complexes (one per PDB entry), this compares
every method's predicted complex, and every tool's effector monomer, with the
experimental structure, and writes:

  OUT/benchmark.json                  entries + metrics, served by /api/benchmark
  OUT/structures/<PDB>/experimental.pdb        experimental complex (A=effector, B=host)
  OUT/structures/<PDB>/complex_<method>.pdb    predicted complex, superposed on it
  OUT/structures/<PDB>/monomer_<tool>.pdb      effector monomer, superposed on the
                                               experimental effector chain
  OUT/structures/<PDB>/effector_<method>.pdb   effector chain of the predicted
                                               complex, superposed the same way

Metrics use the same tools as the manuscript benchmark pipeline:
  US-align  whole complex (-mm 1 -ter 1), TM-score normalised by the experimental complex
  TM-align  per chain (US-align default mode), normalised by the experimental chain
  DockQ     interface (v2, mapping AB:AB)

Usage (on the VM, in a venv with gemmi + DockQ, and USalign on PATH or $USALIGN):
  python build-benchmark.py EXP_DIR MONOMER_DIR COMPLEX_DIR OUT [METADATA_TSV]
    EXP_DIR      unzipped experimental_structures/ (has manifest.csv)
    MONOMER_DIR  folder holding the unzipped <tool>_monomers/ folders and
                 effector_monomer_ptm_5tool.csv
    COMPLEX_DIR  the cloud export's structures/ folder (<method>/<pair>/model_0.*),
                 i.e. the same model per method that the PPI viewer serves
    METADATA_TSV experimental details per PDB entry (method, resolution, release
                 date, constructs); defaults to experimental_metadata.tsv next to
                 this script
"""
import csv, glob, json, os, re, subprocess, sys, tempfile
import gemmi

EXP_DIR, MONO_DIR, COMPLEX_DIR, OUT = sys.argv[1:5]
METADATA_TSV = sys.argv[5] if len(sys.argv) > 5 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "experimental_metadata.tsv")
USALIGN = os.environ.get("USALIGN", "USalign")
DOCKQ = os.environ.get("DOCKQ", "DockQ")

METHODS = ["af3", "afm", "boltz2", "chai", "esmfold2"]          # predicted complexes
TOOLS = {"af2": "AF2", "af3": "AF3", "boltz": "Boltz", "chai": "Chai-1", "esmfold2": "ESMFold2"}  # monomers -> ptm csv column

tmp = tempfile.mkdtemp(prefix="bench_")


def clean(path, chains=None, rename=True):
    """Read any PDB/mmCIF, keep polymer atoms of the first two chains (or the
    named ones), relabel them A, B, and return a gemmi Structure."""
    st = gemmi.read_structure(path)
    st.remove_ligands_and_waters(); st.remove_hydrogens(); st.remove_alternative_conformations()
    model = st[0]
    names = [c.name for c in model]
    keep = chains or names[:2]
    for n in names:
        if n not in keep:
            model.remove_chain(n)
    if rename:
        for c, new in zip(model, "AB"):
            c.name = new
    for c in model:            # drop any leftover HETATM inside polymer chains
        for i in reversed(range(len(c))):
            if c[i].het_flag == "H":
                del c[i]
    st.setup_entities()
    return st


def write_pdb(st, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    opts = gemmi.PdbWriteOptions(); opts.minimal_file = True
    st.write_pdb(path, opts)


def single_chain(st, name):
    s = st.clone()
    for c in list(s[0]):
        if c.name != name:
            s[0].remove_chain(c.name)
    return s


def usalign(model, ref, complex_=False):
    """Return (metrics, (U, t)) for model superposed onto ref."""
    mat = os.path.join(tmp, "mat.txt")
    args = [USALIGN, model, ref, "-outfmt", "2", "-m", mat]
    if complex_:
        args += ["-mm", "1", "-ter", "1"]
    out = subprocess.run(args, capture_output=True, text=True, check=True).stdout
    row = [l for l in out.splitlines() if l and not l.startswith("#")][0].split("\t")
    # columns: chain1 chain2 TM1 TM2 RMSD ID1 ID2 IDali L1 L2 Lali
    m = {"tm": float(row[3]), "tm_model": float(row[2]), "rmsd": float(row[4]),
         "aligned": int(float(row[10])), "len_ref": int(float(row[9]))}
    U, t = [], []
    for line in open(mat):
        p = line.split()
        if len(p) == 5 and p[0] in "012":
            t.append(float(p[1])); U.append([float(x) for x in p[2:5]])
    return m, (U, t)


def superpose(st, Ut):
    U, t = Ut
    tr = gemmi.Transform(gemmi.Mat33(U), gemmi.Vec3(*t))
    s = st.clone()
    s[0].transform_pos_and_adp(tr)
    return s


def dockq(model, ref):
    js = os.path.join(tmp, "dockq.json")
    r = subprocess.run([DOCKQ, model, ref, "--mapping", "AB:AB", "--json", js],
                       capture_output=True, text=True)
    if r.returncode or not os.path.exists(js):
        return None
    d = json.load(open(js))
    best = next(iter(d["best_result"].values()))
    os.remove(js)
    return {k: round(best[k], 3) for k in ("DockQ", "fnat", "iRMSD", "LRMSD") if best.get(k) is not None}


def find_monomer(tool, key):
    for f in glob.glob(os.path.join(MONO_DIR, f"{tool}_monomers", "**", "*"), recursive=True):
        if os.path.isfile(f) and re.search(r"\.(pdb|cif)$", f):
            stem = re.sub(r"_model$", "", os.path.splitext(os.path.basename(f))[0])
            if stem.lower() == key.lower():
                return f
    return None


ptm = {}
for r in csv.DictReader(open(os.path.join(MONO_DIR, "effector_monomer_ptm_5tool.csv"))):
    ptm[r["effector"].lower()] = {t: (float(r[col]) if r.get(col) else None) for t, col in TOOLS.items()}

experiment = {}
if os.path.exists(METADATA_TSV):
    for r in csv.DictReader(open(METADATA_TSV, encoding="utf-8"), delimiter="	"):
        experiment[r["pdb"]] = {"method": r["method"], "resolution": float(r["resolution_A"]), "released": r["released"],
                                "effector_construct": r["effector_construct"], "host_construct": r["host_construct"]}
else:
    print(f"note: no {METADATA_TSV}, entries will have no experimental details")

# Pathogen and plant species per pair, from the curated dataset the PPI viewer reads.
# Defaults to the app's own data folder, the same default server.js uses.
CURATED_TSV = os.environ.get("CURATED_TSV") or os.path.join(
    os.environ.get("INPUT_DATA_DIR") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "input_data"),
    "metadata_curated_positive.tsv")
species = {}
if os.path.exists(CURATED_TSV):
    for r in csv.DictReader(open(CURATED_TSV, encoding="utf-8"), delimiter="	"):
        species[r["Identifier"]] = (r.get("Pathogen Species", "").strip(), r.get("Plant species", "").strip())

manifest = [r for r in csv.DictReader(open(os.path.join(EXP_DIR, "manifest.csv"))) if r["role"] == "scored_complex_PDB"]
entries = []
for r in manifest:
    pdb, sub, pair = r["pdb"], r["subdir"], r["folder_tag"]
    key = r["allele"] or r["effector"]
    sdir = os.path.join(OUT, "structures", pdb)
    print(f"{pdb} {key} ...", flush=True)

    exp = clean(os.path.join(EXP_DIR, sub, f"{pdb}_complex_scored.pdb"), rename=False)
    exp_path = os.path.join(sdir, "experimental.pdb"); write_pdb(exp, exp_path)
    exp_eff = os.path.join(tmp, "exp_A.pdb"); write_pdb(single_chain(exp, "A"), exp_eff)
    exp_host = os.path.join(tmp, "exp_B.pdb"); write_pdb(single_chain(exp, "B"), exp_host)

    complexes = {}
    for m in METHODS:
        src = glob.glob(os.path.join(COMPLEX_DIR, m, pair, "model_0.*"))
        if not src:
            complexes[m] = None; continue
        pred = clean(src[0])
        p_path = os.path.join(tmp, f"pred_{m}.pdb"); write_pdb(pred, p_path)
        cm, Ut = usalign(p_path, exp_path, complex_=True)
        write_pdb(superpose(pred, Ut), os.path.join(sdir, f"complex_{m}.pdb"))
        pa = os.path.join(tmp, f"pred_{m}_A.pdb"); write_pdb(single_chain(pred, "A"), pa)
        pb = os.path.join(tmp, f"pred_{m}_B.pdb"); write_pdb(single_chain(pred, "B"), pb)
        em, eUt = usalign(pa, exp_eff)
        hm, _ = usalign(pb, exp_host)
        write_pdb(superpose(single_chain(pred, "A"), eUt), os.path.join(sdir, f"effector_{m}.pdb"))
        complexes[m] = {"tm_complex": cm["tm"], "rmsd_complex": cm["rmsd"],
                        "tm_effector": em["tm"], "rmsd_effector": em["rmsd"],
                        "tm_host": hm["tm"], "rmsd_host": hm["rmsd"],
                        "dockq": dockq(p_path, exp_path)}

    monomers = {}
    for tool in TOOLS:
        src = find_monomer(tool, key)
        if not src:
            monomers[tool] = None; continue
        mono = clean(src)
        for c in list(mono[0])[1:]:
            mono[0].remove_chain(c.name)
        m_path = os.path.join(tmp, f"mono_{tool}.pdb"); write_pdb(mono, m_path)
        mm, Ut = usalign(m_path, exp_eff)
        write_pdb(superpose(mono, Ut), os.path.join(sdir, f"monomer_{tool}.pdb"))
        monomers[tool] = {"tm": mm["tm"], "rmsd": mm["rmsd"], "ptm": (ptm.get(key.lower()) or {}).get(tool)}

    # Induced folding (manuscript): AF2 monomer vs AFM complex effector chain.
    induced = None
    if monomers.get("af2") and complexes.get("afm"):
        mono_vs_afm, _ = usalign(os.path.join(tmp, "mono_af2.pdb"), os.path.join(tmp, "pred_afm_A.pdb"))
        induced = {"tm_af2_monomer": monomers["af2"]["tm"],
                   "tm_afm_effector": complexes["afm"]["tm_effector"],
                   "delta_tm": round(complexes["afm"]["tm_effector"] - monomers["af2"]["tm"], 4),
                   "tm_af2_vs_afm": mono_vs_afm["tm"], "rmsd_af2_vs_afm": mono_vs_afm["rmsd"]}

    entries.append({
        "pdb": pdb, "pair": pair, "effector": r["effector"], "allele": r["allele"], "host": r["host"],
        "pathogen_species": species.get(pair, ("", ""))[0], "plant_species": species.get(pair, ("", ""))[1],
        "confidence": r["confidence"], "n_eff_copies": int(r["n_eff_copies"]), "n_host_copies": int(r["n_host_copies"]),
        "deposited_chains": {"effector": r["deposited_effector_chain"], "host": r["deposited_host_chain"]},
        "experiment": experiment.get(pdb),
        "complexes": complexes, "monomers": monomers, "induced_folding": induced,
    })

def tool_versions():
    from importlib.metadata import version, PackageNotFoundError
    us = re.search(r"Version (\w+)", subprocess.run([USALIGN, "-h"], capture_output=True, text=True).stdout)
    try:
        dq = version("DockQ")
    except PackageNotFoundError:
        dq = ""
    return {"usalign": us.group(1) if us else "", "dockq": dq, "gemmi": gemmi.__version__}


json.dump({"entries": entries, "methods": METHODS, "monomer_tools": list(TOOLS), "tools": tool_versions()},
          open(os.path.join(OUT, "benchmark.json"), "w"), indent=1)
print(f"wrote {len(entries)} entries to {OUT}")
