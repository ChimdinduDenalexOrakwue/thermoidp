# ThermoIDP

[![Web App](https://img.shields.io/badge/web-thermoidp.com-C84B31)](https://thermoidp.com)
[![PyPI](https://img.shields.io/pypi/v/thermoidp?color=2457C5)](https://pypi.org/project/thermoidp/)
[![Rust Accelerator](https://img.shields.io/pypi/v/thermoidp-rs?label=thermoidp-rs&color=C84B31)](https://pypi.org/project/thermoidp-rs/)
[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.24708774.svg)](https://doi.org/10.5281/zenodo.24708774)
[![CI](https://github.com/ChimdinduDenalexOrakwue/thermoidp/actions/workflows/ci.yml/badge.svg)](https://github.com/ChimdinduDenalexOrakwue/thermoidp/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-47505E)](LICENSE)

> **Try it live in your browser (zero install):** **[thermoidp.com](https://thermoidp.com)**

## The Problem in Plain English

Most proteins fold into crisp, rigid 3D machines—like origami keys built for one specific lock. Roughly a third of human proteins—called **Intrinsically Disordered Proteins (IDPs)**—do the opposite: they stay loose and flexible in water, drifting like strands of wet yarn so they can signal, adapt, and weave temporary droplets inside cells. That flexibility comes with a dark side. In diseases like Alzheimer's (**Amyloid-β42**), ALS (**TDP-43**), and Parkinson's (**α-Synuclein**), a single genetic typo can strip away a protective electrical charge or add a water-repelling patch, causing thousands of loose strands to zip together like Velcro into insoluble **amyloid plaques**. **ThermoIDP** predicts whether any mutation will push a flexible protein toward clumping or keep it safely dissolved—directly from classical physical chemistry, with zero neural training and zero external dependencies.

![ThermoIDP Disordered-Protein Clumping Physics & Zero-Shot AI Fusion](docs/figures/thermoidp_hero.svg)

---

## Why This Is Hard (And Where Standard AI Breaks)

Modern protein AI models—like **ESM-2**, **ESMC**, **GEMME**, **ProSST-2048**, and **VenusREM**—have transformed biology by reading millions of evolutionary sequences and AlphaFold2 structures. When a protein has a fixed 3D fold, evolution leaves unmistakable footprints: mutate a load-bearing hinge inside an enzyme, and every species in nature shows that mutation is fatal. On rigid globular proteins, frontier AI models now score above `0.51` average correlation across the entire **ProteinGym v1.3** benchmark.

Flexible, disordered proteins break that rulebook. Because they have no single native fold to conserve, evolutionary sequences drift rapidly, and AlphaFold2 assigns them low per-residue model confidence (`pLDDT < 70`). Whether an Amyloid-β42 or TDP-43 mutation triggers clumping is not an evolutionary puzzle—it is a **thermodynamic phase transition** governed by dehydration, flat cross-β sheet stacking, membrane affinity, and electrostatic repulsion. As a result, pure sequence AI models that excel on rigid enzymes stumble sharply on neurodegeneration-linked amyloid assays (`ESM2-650M`: mean `|ρ| = 0.2293`, even inverting sign on TDP-43 at `−0.120`; `ESMC-600M` / `GEMME`: `0.2470`).

---

## How It Works (The Core Breakthrough)

Instead of fitting neural weights to experimental mutation screens, **ThermoIDP** computes the physical free-energy shift ($\Delta F$, in $\mathrm{kcal/mol}$) from four pre-benchmark **Deep Mutational Scanning (DMS)**-independent physical-chemistry scales published between 1978 and 1999 (**Wimley–White 1996/1999** water-to-membrane and water-to-octanol transfer energies, **Kyte–Doolittle 1982** hydropathy, **Chou–Fasman 1978** sheet propensities, and **Pace–Scholtz 1998** helix/proline penalties):

1. **Grand-Canonical Cross-β & Membrane-Helix Partition Function (Default Sequence Scorer, 0 fitted parameters):** Sliding windows evaluate whether each stretch prefers staying dissolved in water, zipping into a cross-β fibril core ($\Phi_{\text{mix-}\beta}$), or anchoring onto an anionic lipid membrane ($\Phi_{\text{amph-}\alpha}$), offset by a Debye-screened electrostatic repulsion barrier ($G_{\text{core-elec}}$) that rewards protective charged "gatekeepers." Because the assembly channels sum localized windows directly without global macrostate switching, the default scorer is robust to flanking-sequence cropping (`0.5382` full-length vs. `0.5333` excised domains on the 3 amyloid assays), and evaluates incrementally in $O(L) + O(mk + m^2)$ time ($L$ = sequence length, $m$ = mutations, $k$ = window width)—scoring all **2,465,767** ProteinGym v1.3 variants in **88.6 seconds on one CPU**.
2. **Optional 3D Coarse-Grained Polymer Simulation (`CALVADOS-2` in memory-safe Rust, no `unsafe`):** In [`rust/`](rust/), `thermoidp-rs` accelerates sequence scoring by **78.8×–94.2×** (`1.44M–1.75M variants/s`) and adds a native **CALVADOS-2** coarse-grained Langevin molecular dynamics + Zwanzig free-energy perturbation engine (the 3-macrostate coarse-grained scorer) capturing single-chain compaction.
3. **AlphaFold2-Gated AI Fusion (`fuse_af2_gated`, zero mutation-assay labels):** Rather than competing with protein AI on conserved globular domains, `fuse_af2_gated` adds chemistry *exclusively* where AlphaFold2 per-residue model confidence is low (`pLDDT < 75`) and sets physics weight smoothly to `0` where `pLDDT ≥ 75`—preserving within-assay z-score standardization of base AI scores (`s_fused(v) = z(s_base)(v)`) and aligning assay sign automatically from the unlabeled correlation $r_{\text{bt}}$ between AI model scores and ThermoIDP scores.

---

## Real-World Impact & Key Results

Evaluated across **all 217 ProteinGym v1.3 substitution datasets (2,465,767 mutations, 5,000 grouped bootstraps)** with zero mutation-assay training labels. Complete per-assay and per-variant evaluation artifacts (`all_217_eval_detailed.json`, `fusion_217_summary.json`, `proteingym_v1_3_per_dms.csv`, `PG_DMS_Spearman_baselines.csv`, `ThermoIDP_v1_3_all217_scores.zip`, and `SHA256SUMS.txt`) are published in GitHub Release **[`v0.1.0-eval-artifacts`](https://github.com/ChimdinduDenalexOrakwue/thermoidp/releases/tag/v0.1.0-eval-artifacts)**:

- **#1 of 97 Models on the 3-Assay Disordered Amyloid Subset:** Strictly on the 3-assay ProteinGym v1.3 disordered amyloid/self-assembly subset (Amyloid-β42, TDP-43, and α-Synuclein; $18{,}504$ variants), training-free `ThermoIDP` ranks **#1 of 97** published models in sign-invariant mean `|ρ|` (`0.5382` standalone sequence-only scorer; **`0.5706`** with CALVADOS-2 3D coarse-grained simulation)—beating `#1 AI` on this subset `ProSST-2048` (`0.5247`), `VenusREM` (`0.5093`; `#2` overall on ProteinGym v1.3 at `0.5182`, tied at displayed 3-decimal precision `0.518` with `#1` `AIDO Protein-RAG 16B`), `ESMC-600M` (`0.2470`), and `ESM2-650M` (`0.2293`). (Standalone `ThermoIDP-Additive` averages `+0.1254` overall across all 217 assays.) On familial Alzheimer's disease (fAD) mutations within Aβ42 (`n = 796`), the zero-shot 3D coarse-grained scorer achieves **AUROC `0.7193`** (ranking Arctic `E22G` in the top `4.9%`, Iowa `D23N` top `10.3%`, and Dutch `E22Q` top `10.4%`).
- **Complementary Zero-Shot AI Fusion (Zero DMS Labels):** Ungated `+0.2·ThermoIDP` delivers `>5σ` all-217 improvements on `ESMC-600M` (`+0.0107 ± 0.0019`, `5.5σ`, `161/217` wins), `ESM2-650M` (`+0.0101 ± 0.0020`, `5.2σ`, `154/217` wins), and `GEMME` (`+0.0052 ± 0.0034`, `139/217` wins). Per-mutant AlphaFold2 pLDDT-gated fusion (`fuse_af2_gated`) produces **positive all-217 point estimates on all 6 of 6 tested baselines**—while **deterministic grouped 95% CIs (`5,000` draws, `seed=42`, sorted `(UniProt_ID, Selection Type)` groups; reproducible via `scripts/compute_gated_fusion_cis.py`) exclude zero for 3/6** (`ESMC-600M` `+0.00085`, `[+0.000275, +0.001623]`, `P=1.0000`; `GEMME` `+0.00069`, `[+0.000055, +0.001527]`, `P=0.9852`; `ESM2-650M` `+0.00066`, `[+0.000002, +0.001413]`, `P=0.9758`) and **cross zero for 3/6** (`VenusREM` `#2`, tied at `0.518` with `#1`: `0.5182 → 0.5189`, 95% CI `[−0.000211, +0.001847]`, Amyloid-3 `+0.509 → +0.551`; `ProSST-2048`: `0.5069 → 0.5075`, 95% CI `[−0.000313, +0.001687]`, Amyloid-3 `+0.525 → +0.563`; `VespaG`: `0.4579 → 0.4586`, 95% CI `[−0.000534, +0.002270]`), because `<7%` (`15/217`) of ProteinGym assays have mutated-site mean `pLDDT < 75`. High-confidence sites (`pLDDT ≥ 75`) receive zero physics weight while retaining within-assay z-score standardization (high-pLDDT `≥ 85` subset `n = 161`: `Δ|ρ| = −0.0003` from minor `<75` loop/terminal residues).

| Evaluation Regime (ProteinGym v1.3, 217 Datasets) | Metric | ThermoIDP (Sequence, unfitted) | ESM2-650M | ESMC-600M | GEMME | ProSST-2048 (#3) | VenusREM (#2, tied #1) |
|---|---|---:|---:|---:|---:|---:|---:|
| Amyloid Subset (`A4` Aβ42, `TADBP` TDP-43, `SYUA` α-Syn; 3 assays) | Mean `\|ρ\|` | **0.5382** *(0.5706 w/ 3D CG)* | 0.2293 | 0.2470 | 0.2470 | 0.5247 | 0.5093 |
| Transmembrane Helices (`n = 6`) | Mean `ρ` | **+0.340** | +0.345 | +0.390 | +0.354 | +0.492 | +0.500 |
| All 217 Datasets (Official UniProt × Assay avg) | Signed `ρ` | +0.1254 | +0.4137 | +0.4052 | +0.4547 | +0.5069 | +0.5182 |
| **+ Zero-Shot Fusion** (`+0.2·ThermoIDP` / `fuse_af2_gated`) | All-217 `Δρ` | — | **+0.0101** (`5.2σ`) | **+0.0107** (`5.5σ`) | **+0.0052** *(gated `+0.0007`)* | **+0.0006** *(CI crosses 0; Amy `0.525→0.563`)* | **+0.0007** *(CI crosses 0; Amy `0.509→0.551`)* |

> ### What It Does Not Do (Honest Limitations)
> - **Not a standalone replacement on rigid enzymes or binding pockets:** Pure 1D physical chemistry cannot infer conserved catalytic active sites (`+0.1254` all-217 average vs. `+0.5182` for `#2 VenusREM`; `"#1 of 97"` applies strictly to the 3-assay disordered amyloid subset). On high-pLDDT globular proteins, pair ThermoIDP with an AI model via `fuse_af2_gated`, which sets physics weight to `0` at `pLDDT ≥ 75` while preserving within-assay z-score standardization of base AI scores.
> - **Modest benchmark-wide pLDDT-gated CIs:** All 6 pLDDT-gated gains have positive all-217 point estimates, but grouped 95% CIs cross zero for 3 of 6 (`VenusREM`, `ProSST-2048`, `VespaG`) because only `15/217` (`<7%`) ProteinGym v1.3 assays have mutated-site mean `pLDDT < 75`. Note also that pLDDT measures AlphaFold2 per-residue structural confidence rather than folding directly.
> - **Assay polarity on TDP-43:** In Bolognesi et al. (2019), solid TDP-43 aggregation actually protects yeast cells from toxic soluble oligomers, so raw clumping propensity correlates negatively with measured yeast toxicity (`TDP-43 ρ = −0.715` to `−0.724`; 3-dataset amyloid mean `|ρ| = 0.538–0.571`). `fuse_af2_gated` aligns polarity automatically using the unlabeled correlation $r_{\text{bt}}$ between AI and ThermoIDP scores.
> - **Macrostate routing sensitivity:** The 3-macrostate coarse-grained 3D scorer reaches `0.5706` on the 3-assay amyloid subset, but its sharp macrostate softmax is sensitive to strongly basic IDPs or flanking folded domains. Use the switching-free default sequence scorer (`0.5382` full-length vs. `0.5333` excised domains; strictly `0.522–0.536` across all 14 robustness perturbations) as the default.

---

## Try It Yourself (Quickstart)

### Install (Zero Required Dependencies)

```bash
# Recommended: install with uv (Python 3.9+, pure stdlib)
uv add thermoidp

# Optional: 78x-94x native Rust + CALVADOS-2 accelerator
uv add "thermoidp[fast]"

# Or with pip
pip install thermoidp
```

### 6-Line Python Example

```python
from thermoidp import PRESETS, score_mutations, fuse_af2_gated

abeta42 = PRESETS["A4_HUMAN"].sequence
for r in score_mutations(abeta42, ["E22G", "D23N", "F19P", "I31D"]):
    print(f"{r.mutant:6s}  dF={r.score:+.3f} kcal/mol  (beta={r.d_phi_mix_beta:+.3f}, elec={r.d_neg_core_elec:+.3f})")

# Zero-shot AlphaFold2-gated fusion with any AI model (zero mutation-assay labels):
# fused = fuse_af2_gated(ai_scores, thermo_scores, af2_plddt)
```

### CLI & Native Rust (`thermoidp-rs`)

```bash
# Score mutations straight from the terminal via uvx
uvx thermoidp score --preset A4_HUMAN E22G D23N F19P I31D

# Native Rust CLI & CALVADOS-2 coarse-grained simulation (see rust/README.md)
cd rust && cargo run --release -- calvados2 --preset A4_HUMAN --temp 298 --ph 7.4 --ionic 0.15
```

---

## Technical Architecture, Verification & Sister Projects

| Directory / Resource | Description |
|---|---|
| [`src/thermoidp/`](src/thermoidp/) | Pure-Python stdlib incremental scorer (`O(L) + O(mk + m^2)`), CLI, and zero-shot AI fusion helpers (`fuse_plm_scores`, `fuse_af2_gated`). |
| [`rust/`](rust/) | `#![forbid(unsafe_code)]` Rust accelerator (`78.8×–94.2×` speedup, `1.42e-14` max parity error across 18,504 amyloid variants) + **CALVADOS-2** Langevin MD / Zwanzig FEP ([`rust/README.md`](rust/README.md)). |
| [`web/`](web/) | Client-side interactive scorer powering **[thermoidp.com](https://thermoidp.com)** (`3.55e-15` max TS-vs-Python parity error). |
| **All-217 Eval Artifacts** | [Release `v0.1.0-eval-artifacts`](https://github.com/ChimdinduDenalexOrakwue/thermoidp/releases/tag/v0.1.0-eval-artifacts) — complete 217-assay scores (`ThermoIDP_v1_3_all217_scores.zip`), `all_217_eval_detailed.json`, `fusion_217_summary.json`, `proteingym_v1_3_per_dms.csv`, `PG_DMS_Spearman_baselines.csv`, and `SHA256SUMS.txt`. |
| **Preprint (Zenodo)** | [DOI: 10.5281/zenodo.24708774](https://doi.org/10.5281/zenodo.24708774) — *Zero-Shot Biophysical Free-Energy Scoring and Disorder-Gated Complementary Physics–pLM Fusion Across ProteinGym v1.3*. |

### Sister Projects
- **[ThermoAb](https://github.com/ChimdinduDenalexOrakwue/thermoab)** ([thermoab.dev](https://thermoab.dev) · [DOI: 10.5281/zenodo.24727881](https://doi.org/10.5281/zenodo.24727881)) — Signed 3D axial electrostatics and physics-guided antibody developability.
- **[ThermoRNA](https://github.com/ChimdinduDenalexOrakwue/thermorna)** ([thermorna.com](https://thermorna.com)) — Pure-Rust multi-temperature Turner-2004 RNA partition function and synonymous mRNA shelf-life design.
- **[OpenADMET-PhysNet](https://github.com/ChimdinduDenalexOrakwue/openadmet-physics)** — Physics-grounded small-molecule drug safety and metabolism on tautomer-deduplicated benchmarks.

### Citation & License

> Chimdindu Denalex Orakwue (2026). *Zero-Shot Biophysical Free-Energy Scoring and Disorder-Gated Complementary Physics–pLM Fusion Across ProteinGym v1.3*. Zenodo. https://doi.org/10.5281/zenodo.24708774

**Author:** Chimdindu Denalex Orakwue ([ORCID: 0009-0003-9851-042X](https://orcid.org/0009-0003-9851-042X)) · **License:** [MIT](LICENSE)
