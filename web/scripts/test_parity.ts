/**
 * Automated Cross-Language Parity Test: Python `thermoidp` vs TypeScript `src/engine/thermoidp.ts`.
 *
 * Verifies < 1e-12 floating-point agreement across 150+ single and multi-point mutations
 * covering all 3 amyloid presets (A4_HUMAN, TADBP_HUMAN, SYUA_HUMAN), short peptides,
 * all scoring modes (zs_additive, zs_2macro, zs_3macro), biophysical breakdowns,
 * disorder descriptors, and zero-shot fusion (fuse_plm_scores & fuse_af2_gated).
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AA20,
  computeDisorderDescriptors,
  fuseAf2Gated,
  fusePlmScores,
  scoreMutations,
  type ScoringMode,
} from '../src/engine/thermoidp.ts';
import { PRESETS } from '../src/engine/presets.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const monoSrc = path.resolve(__dirname, '../../src');
const workspaceSrc = path.resolve(__dirname, '../../thermoidp_pkg/src');
const pkgSrc = fs.existsSync(path.join(monoSrc, 'thermoidp')) ? monoSrc : workspaceSrc;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface CasePayload {
  name: string;
  seq: string;
  offset: number;
  mutations: string[];
}

const rng = mulberry32(20261201);
const cases: CasePayload[] = [];

for (const preset of Object.values(PRESETS)) {
  const L = preset.sequence.length;
  const muts: string[] = [
    'WT',
    ...preset.defaultMutations.split(',').map((s) => s.trim()),
    `${preset.sequence[0]}${preset.offset}P`,
    `${preset.sequence[L - 1]}${preset.offset + L - 1}W`,
    `${preset.sequence[0]}${preset.offset}D:${preset.sequence[L - 1]}${preset.offset + L - 1}K`,
  ];
  for (let i = 0; i < 45; i++) {
    const depth = [1, 1, 1, 2, 3, 4][Math.floor(rng() * 6)];
    const chosen = new Set<number>();
    while (chosen.size < depth) chosen.add(Math.floor(rng() * L));
    const toks = Array.from(chosen).map((p) => {
      const aa = AA20[Math.floor(rng() * 20)];
      return `${preset.sequence[p]}${p + preset.offset}${aa}`;
    });
    muts.push(toks.join(':'));
  }
  cases.push({ name: preset.id, seq: preset.sequence, offset: preset.offset, mutations: muts });
}

// Short peptide edge case (L < k_b)
cases.push({
  name: 'SHORT_PEPTIDE',
  seq: 'KLVFFAEDV',
  offset: 1,
  mutations: ['WT', 'K1P', 'V9D', 'L2W:E7K'],
});

const fusionInput = {
  plm: Array.from({ length: 60 }, (_, i) => Math.sin(i * 0.37) * 2.1 + (i % 5) * 0.1),
  thermo: Array.from({ length: 60 }, (_, i) => -0.6 * Math.sin(i * 0.37) + Math.cos(i * 0.21)),
  plddt: Array.from({ length: 60 }, (_, i) => (i % 3 === 0 ? 45 + (i % 25) : 78 + (i % 20))),
};

const pyCode = `
import json, sys
from thermoidp import (
    score_mutations,
    compute_disorder_descriptors,
    fuse_plm_scores,
    fuse_af2_gated,
)

payload = json.loads(sys.stdin.read())
out = {"cases": {}, "fusion": {}}
for c in payload["cases"]:
    cres = {"disorder": compute_disorder_descriptors(c["seq"]), "modes": {}}
    for mode in ("zs_additive", "zs_2macro", "zs_3macro"):
        scored = score_mutations(c["seq"], c["mutations"], mode=mode, offset=c["offset"], backend="pure")
        cres["modes"][mode] = [
            {
                "score": r.score,
                "d_phi_mix_beta": r.d_phi_mix_beta,
                "d_phi_amph_alpha": r.d_phi_amph_alpha,
                "d_neg_core_elec": r.d_neg_core_elec,
                "d_phi_dry_beta": r.d_phi_dry_beta,
                "d_phi_int_beta": r.d_phi_int_beta,
                "d_f_3macro": r.d_f_3macro,
                "breakdown": r.breakdown.to_dict(),
            }
            for r in scored
        ]
    out["cases"][c["name"]] = cres

fi = payload["fusion"]
out["fusion"]["ungated"] = fuse_plm_scores(fi["plm"], fi["thermo"], weight=0.20, return_details=True).scores
af2_res = fuse_af2_gated(fi["plm"], fi["thermo"], fi["plddt"], return_details=True)
out["fusion"]["af2"] = {
    "scores": af2_res.scores,
    "r_bt": af2_res.r_bt,
    "gate_weights": af2_res.gate_weights,
    "n_untouched": af2_res.n_untouched_variants,
}
print(json.dumps(out))
`;

const pyRaw = execFileSync('python3', ['-c', pyCode], {
  input: JSON.stringify({ cases, fusion: fusionInput }),
  env: { ...process.env, PYTHONPATH: pkgSrc },
  encoding: 'utf-8',
  maxBuffer: 32 * 1024 * 1024,
});
const pyOut = JSON.parse(pyRaw);

const TOL = 1e-12;
let totalMutationsChecked = 0;
let maxErr = 0.0;

function check(label: string, a: number, b: number): void {
  const err = Math.abs(a - b);
  if (err > maxErr) maxErr = err;
  if (!(err < TOL)) {
    throw new Error(`PARITY FAILURE [${label}]: TS=${a} vs PY=${b} (err=${err})`);
  }
}

for (const c of cases) {
  const pyCase = pyOut.cases[c.name];
  const tsDis = computeDisorderDescriptors(c.seq);
  for (const k of Object.keys(tsDis) as Array<keyof typeof tsDis>) {
    check(`${c.name}.disorder.${k}`, tsDis[k], pyCase.disorder[k]);
  }

  for (const mode of ['zs_additive', 'zs_2macro', 'zs_3macro'] as ScoringMode[]) {
    const t0 = performance.now();
    const tsScored = scoreMutations(c.seq, c.mutations, { mode, offset: c.offset });
    const dt = performance.now() - t0;
    const pyScored = pyCase.modes[mode];
    if (tsScored.length !== pyScored.length) {
      throw new Error(`Length mismatch on ${c.name}/${mode}`);
    }
    for (let i = 0; i < tsScored.length; i++) {
      const ts = tsScored[i];
      const py = pyScored[i];
      check(`${c.name}.${mode}[${i}].score`, ts.score, py.score);
      check(`${c.name}.${mode}[${i}].d_phi_mix_beta`, ts.d_phi_mix_beta, py.d_phi_mix_beta);
      check(`${c.name}.${mode}[${i}].d_phi_amph_alpha`, ts.d_phi_amph_alpha, py.d_phi_amph_alpha);
      check(`${c.name}.${mode}[${i}].d_neg_core_elec`, ts.d_neg_core_elec, py.d_neg_core_elec);
      check(`${c.name}.${mode}[${i}].d_phi_dry_beta`, ts.d_phi_dry_beta, py.d_phi_dry_beta);
      check(`${c.name}.${mode}[${i}].d_phi_int_beta`, ts.d_phi_int_beta, py.d_phi_int_beta);
      check(`${c.name}.${mode}[${i}].d_f_3macro`, ts.d_f_3macro, py.d_f_3macro);
      for (const bk of Object.keys(ts.breakdown) as Array<keyof typeof ts.breakdown>) {
        check(`${c.name}.${mode}[${i}].bd.${bk}`, ts.breakdown[bk], py.breakdown[bk]);
      }
      if (mode === 'zs_additive') totalMutationsChecked++;
    }
    if (mode === 'zs_additive') {
      console.log(`  [PASS] ${c.name.padEnd(14)} (${c.mutations.length} variants, 3 modes) in ${dt.toFixed(2)}ms`);
    }
  }
}

// Fusion parity checks
const tsUngated = fusePlmScores(fusionInput.plm, fusionInput.thermo, { weight: 0.2 });
for (let i = 0; i < fusionInput.plm.length; i++) {
  check(`fusion.ungated[${i}]`, tsUngated.scores[i], pyOut.fusion.ungated[i]);
}

const tsAf2 = fuseAf2Gated(fusionInput.plm, fusionInput.thermo, fusionInput.plddt);
check('fusion.af2.r_bt', tsAf2.r_bt, pyOut.fusion.af2.r_bt);
if (tsAf2.n_untouched_variants !== pyOut.fusion.af2.n_untouched) {
  throw new Error(`Untouched count mismatch: ${tsAf2.n_untouched_variants} vs ${pyOut.fusion.af2.n_untouched}`);
}
for (let i = 0; i < fusionInput.plm.length; i++) {
  check(`fusion.af2.gate[${i}]`, tsAf2.gate_weights[i], pyOut.fusion.af2.gate_weights[i]);
  check(`fusion.af2.score[${i}]`, tsAf2.scores[i], pyOut.fusion.af2.scores[i]);
}

console.log(
  `\nCROSS-LANGUAGE PARITY PASSED: ${totalMutationsChecked} mutations x 3 modes + 60-variant ungated/AF2-gated fusion | max_err = ${maxErr.toExponential(2)} (< 1e-12)`,
);
