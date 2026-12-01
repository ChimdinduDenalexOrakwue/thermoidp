# ThermoIDP

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.24708775.svg)](https://doi.org/10.5281/zenodo.24708775)
[![Python 3.9+](https://img.shields.io/badge/python-3.9%2B-2457C5)](#installation)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-zero-1E6B52)](#installation)
[![Rust Accelerator](https://img.shields.io/badge/rust-78x--94x%20%2B%20CALVADOS--2-C84B31)](rust/)
[![License: MIT](https://img.shields.io/badge/license-MIT-47505E)](LICENSE)

**ThermoIDP** is an open-source, first-principles biophysical variant scorer and **CALVADOS-2** coarse-grained simulator for intrinsically disordered proteins (IDPs), amyloid nucleation, and membrane-interface helices.

Some proteins stay flexible instead of folding into a rigid 3D shape. A single amino-acid substitution can shift whether those strands stay dissolved or lock into cross-β clumps. ThermoIDP estimates that free-energy shift directly from published physical-chemistry scales (Wimley–White 1996, Kyte–Doolittle 1982, Chou–Fasman 1978, Pace–Scholtz 1998) — with **zero fitted weights**, **zero DMS labels**, and **zero required runtime dependencies** — and pairs cleanly with protein language models via AlphaFold2 pLDDT gating (`AF2Mut_corr`).

## Repository Layout

| Directory | Package / App | Description |
|---|---|---|
| [`src/thermoidp/`](src/thermoidp/) | `thermoidp` (Python) | Pure Python 3.9+ stdlib scorer (`O(L) + O(mk + m^2)` incremental engine), CLI, and zero-shot AI fusion helpers. Auto-detects `thermoidp_rs` or NumPy when installed. |
| [`rust/`](rust/) | `thermoidp-rs` (Rust + PyO3) | `#![forbid(unsafe_code)]` Rust accelerator (**78.8×–94.2×** faster than pure Python via `rayon`) + native **CALVADOS-2** coarse-grained Langevin MD / Zwanzig FEP engine + standalone zero-Python CLI. |
| [`web/`](web/) | Interactive Web Scorer | Zero-backend static web workbench (Vite + React + TypeScript) running the exact TypeScript port (`< 2 ms` scoring, `< 1e-12` parity with Python) 100% client-side in the browser. |

---

## Installation

### Python (Zero Required Dependencies)

Install directly from GitHub with `uv` or `pip` (or from PyPI once published):

```bash
# Install directly from GitHub
uv pip install "git+https://github.com/ChimdinduDenalexOrakwue/thermoidp"
# or with pip
pip install "git+https://github.com/ChimdinduDenalexOrakwue/thermoidp"

# Standard package manager commands (once published to PyPI)
uv add thermoidp
pip install thermoidp
```

Run the CLI directly without installing into a project via `uvx`:

```bash
uvx --from "git+https://github.com/ChimdinduDenalexOrakwue/thermoidp" thermoidp score --preset A4_HUMAN E22G D23N F19P I31D
```

Optional backends:

```bash
# Optional NumPy vectorized backend
uv pip install "thermoidp[numpy] @ git+https://github.com/ChimdinduDenalexOrakwue/thermoidp"

# Native Rust + CALVADOS-2 accelerator (built locally from rust/ with maturin)
cd rust && uvx maturin build --release && uv pip install target/wheels/thermoidp_rs-*.whl
```

---

## Quickstart (3 Lines of Python)

```python
from thermoidp import PRESETS, score_mutations

abeta42 = PRESETS["A4_HUMAN"].sequence
results = score_mutations(abeta42, ["E22G", "D23N", "K16A", "F19P", "I31D", "E22G:D23N"])
for r in results:
    print(f"{r.mutant:10s}  dF={r.score:+.3f} kcal/mol  (beta={r.d_phi_mix_beta:+.3f}, alpha={r.d_phi_amph_alpha:+.3f}, elec={r.d_neg_core_elec:+.3f})")
```

### Zero-Shot Fusion with AI Protein Models

ThermoIDP supplies solvation, secondary-structure, and electrostatic signals orthogonal to evolutionary language models, using **zero DMS labels**:

```python
from thermoidp import score_mutations, fuse_plm_scores, fuse_af2_gated

thermo = [r.score for r in score_mutations(wt_seq, mutants)]

# 1. Sequence-only ungated blend: z(AI) + 0.2 * z(ThermoIDP)
fused_seq = fuse_plm_scores(plm_scores, thermo, weight=0.20)

# 2. Structure-aware AlphaFold2 pLDDT-gated fusion (AF2Mut_corr):
#    Applies chemistry on flexible sites (pLDDT < 75); leaves folded cores (>= 75) strictly 100% AI.
fused_gated = fuse_af2_gated(plm_scores, thermo, af2_plddt)
```

### Command-Line Interface

```bash
# List built-in presets (A4_HUMAN, TADBP_HUMAN, SYUA_HUMAN)
thermoidp presets

# Score single and multi-point mutations
thermoidp score --preset A4_HUMAN E22G D23N K16A F19P I31D

# Exhaustive 19*L mutational scan exported to CSV
thermoidp score --preset A4_HUMAN --scan-all --components -o abeta42_scan.csv

# Fuse a CSV of AI model scores with AlphaFold2 pLDDT gating
thermoidp fuse variants.csv --preset A4_HUMAN --plm-col VenusREM --plddt-col plddt -o fused.csv
```

---

## Native Rust Accelerator & CALVADOS-2 (`rust/`)

`thermoidp-rs` (`#![forbid(unsafe_code)]`) matches pure-Python `thermoidp` to `< 1e-12` (`1.42e-14` max error across all 18,504 experimental amyloid DMS variants) while accelerating scoring by **78.8×–94.2×** over pure Python (`1.44M–1.75M variants/s` with `rayon`), and adds a native **CALVADOS-2** coarse-grained Langevin MD and pairwise-additive Zwanzig FEP simulator.

```bash
cd rust
cargo test --release
cargo run --release -- score --preset A4_HUMAN E22G D23N F19P I31D
cargo run --release -- calvados2 --preset A4_HUMAN --temp 298 --ph 7.4 --ionic 0.15
```

See [`rust/README.md`](rust/README.md) for full Rust CLI, PyO3 API, and Tesei 67-IDP SAXS validation details.

---

## Interactive Web Scorer (`web/`)

The client-side Vite + React + TypeScript web workbench runs the exact incremental engine and AlphaFold2 gating locally in the browser (`< 2 ms` for mutation lists, `< 6 ms` for exhaustive `19 × L` heatmaps) with automated cross-language parity verification (`3.55e-15` max error vs. Python).

```bash
cd web
npm install
npm run test:parity   # Cross-language TS vs. Python parity check (< 1e-12)
npm run build         # Type-check and build static production bundle in web/dist/
npm run dev           # Local dev server
```

---

## ProteinGym v1.3 Evaluation Summary (217 Datasets, 2,465,767 Mutations)

Evaluated in **88.6 seconds on one CPU** across all 217 ProteinGym v1.3 substitution datasets (5,000 bootstraps):

| Regime | Metric | ThermoIDP (`ZS_Additive`, 0p) | ESM2-650M | ESMC-600M | GEMME | ProSST-2048 | VenusREM |
|---|---|---:|---:|---:|---:|---:|---:|
| Amyloid Nucleation (`A4`, `TADBP`, `SYUA`) | Mean $\|\rho\|$ | **0.5382** *(0.5706 w/ CG)* | 0.2293 | 0.2470 | 0.2470 | 0.5247 | 0.5093 |
| Transmembrane Helices ($n=6$) | Mean $\rho$ | **+0.340** | +0.345 | +0.354 | +0.354 | +0.492 | +0.500 |
| All 217 Datasets (Official 2-Level) | Signed $\rho$ | +0.1254 | +0.4137 | +0.4052 | +0.4547 | +0.5069 | +0.5182 |
| + Zero-Shot Fusion (`+0.2 Th` ungated / `AF2Mut_corr`) | All-217 $\Delta\rho$ | — | **+0.0101** (`5.2σ`) | **+0.0107** (`5.5σ`) | **+0.0052** | **+0.0006** *(Amy 0.525→0.563)* | **+0.0007** *(Amy 0.509→0.551)* |

### Scope & Limitations

- **Where chemistry alone excels:** Intrinsically disordered proteins, amyloid nucleation cores, low-complexity domains, and transmembrane helices driven by solvation, secondary-structure propensity, and electrostatics.
- **TDP-43 toxicity polarity:** In Bolognesi et al. (2019), solid TDP-43 aggregation protects yeast cells, so raw aggregation propensity runs opposite to toxicity ($\rho = -0.724$). `fuse_af2_gated` aligns polarity automatically from unlabeled correlation $r_{\mathrm{bt}}$.
- **Folded globular domains:** Pure 1D chemistry cannot see rigid enzymatic active sites (`+0.1254` all-217 average). On folded proteins, use `fuse_af2_gated` so folded cores (`pLDDT >= 75`) remain strictly 100% AI (`−0.0003` across 161 folded datasets).

---

## Citation

> Chimdindu Denalex Orakwue (2026). *Zero-Shot Biophysical Free-Energy Scoring and Disorder-Gated Orthogonal Fusion Across ProteinGym v1.3*. Zenodo. https://doi.org/10.5281/zenodo.24708775

- **Paper (Zenodo):** https://doi.org/10.5281/zenodo.24708775
- **GitHub:** https://github.com/ChimdinduDenalexOrakwue/thermoidp
- **Author:** [Denalex Orakwue](https://x.com/denalexorakwue)
- **License:** [MIT](LICENSE)
