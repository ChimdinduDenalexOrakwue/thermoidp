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
  zscore,
  type ScoringMode,
} from '../src/engine/thermoidp.ts';
import { PRESETS } from '../src/engine/presets.ts';
import { parseFusionTable } from '../src/engine/utils.ts';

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

// High-pLDDT zero-physics z-score standardization invariant check
{
  const rawPlm = [10.0, 20.0, 30.0, 40.0];
  const rawThermo = [0.5, -0.2, 1.4, -1.1];
  const highPlddt = [75.0, 85.0, 92.0, 99.0];
  const gatedHigh = fuseAf2Gated(rawPlm, rawThermo, highPlddt);
  const expectedZ = zscore(rawPlm);
  for (let i = 0; i < rawPlm.length; i++) {
    if (gatedHigh.gate_weights[i] !== 0.0) {
      throw new Error(`Expected 0 gate weight at pLDDT=${highPlddt[i]}, got ${gatedHigh.gate_weights[i]}`);
    }
    check(`fusion.highPlddt.zscore[${i}]`, gatedHigh.scores[i], expectedZ[i]);
  }
}

// Input validation unit tests for parseFusionTable
function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(`VALIDATION TEST FAILURE: ${msg}`);
}

{
  // 1. Reject missing/empty pLM score (never coerce "" to 0)
  const missingScoreCsv = [
    'mutation, ai_score, alphafold_confidence',
    'E22G, , 41.2',
    'D23N, 0.58, 42.8',
  ].join('\n');
  const res1 = parseFusionTable(missingScoreCsv);
  assert(res1.rows.length === 1 && res1.rows[0].mutant === 'D23N', `Expected only D23N valid, got ${JSON.stringify(res1.rows)}`);
  assert(res1.errors.length === 1 && res1.errors[0].includes('E22G') && res1.errors[0].includes('missing AI score'), `Expected missing AI score error, got ${JSON.stringify(res1.errors)}`);

  // 2. Reject headerless row 1 with missing pLM score (must NOT treat E22G as header)
  const headerlessMissing = ['E22G, , 41.2', 'D23N, 0.58, 42.8'].join('\n');
  const res2 = parseFusionTable(headerlessMissing);
  assert(res2.rows.length === 1 && res2.rows[0].mutant === 'D23N', `Headerless missing failed: ${JSON.stringify(res2)}`);
  assert(res2.errors.length === 1 && res2.errors[0].includes('E22G'), `Headerless error missing: ${JSON.stringify(res2.errors)}`);

  // 3. Reject pLDDT outside [0, 100]: 150, -5, NaN, empty in declared pLDDT column
  const badPlddtCsv = [
    'mutation, ai_score, plddt',
    'E22G, 0.41, 150',
    'D23N, 0.58, -5',
    'K16A, 0.08, NaN',
    'F19P, -0.72, ',
    'I31D, -1.85, 0',
    'I32P, -1.90, 100',
  ].join('\n');
  const res3 = parseFusionTable(badPlddtCsv);
  assert(res3.rows.length === 2, `Expected 2 boundary-valid rows (0 and 100), got ${JSON.stringify(res3.rows)}`);
  assert(res3.rows[0].plddt === 0 && res3.rows[1].plddt === 100, `Boundary pLDDT mismatch: ${JSON.stringify(res3.rows)}`);
  assert(res3.errors.length === 4, `Expected 4 pLDDT errors (150, -5, NaN, empty), got ${JSON.stringify(res3.errors)}`);
  assert(res3.errors[0].includes('150') && res3.errors[0].includes('[0, 100]'), `Expected pLDDT 150 error, got ${res3.errors[0]}`);
  assert(res3.errors[1].includes('-5') && res3.errors[1].includes('[0, 100]'), `Expected negative pLDDT error, got ${res3.errors[1]}`);
  assert(res3.errors[2].includes('NaN'), `Expected NaN pLDDT error, got ${res3.errors[2]}`);
  assert(res3.errors[3].includes('missing pLDDT'), `Expected empty pLDDT error, got ${res3.errors[3]}`);

  // 4. Valid 2-column CSV without pLDDT column -> plddt: null, hasPlddt: false, 0 errors
  const twoColCsv = ['mutation, ai_score', 'E22G, 0.41', 'D23N, 0.58'].join('\n');
  const res4 = parseFusionTable(twoColCsv);
  assert(res4.errors.length === 0 && !res4.hasPlddt && res4.rows.length === 2 && res4.rows[0].plddt === null, `2-col CSV failed: ${JSON.stringify(res4)}`);

  // 5. Reject missing distinct numeric AI score column (NEVER parse pLDDT 60 as AI score +60.000)
  const missingAiColCsv = ['mutant,plddt', 'WT,60'].join('\n');
  const res5 = parseFusionTable(missingAiColCsv);
  assert(
    res5.rows.length === 0 && !res5.hasPlddt && res5.errors.length === 1 && res5.errors[0].toLowerCase().includes('distinct numeric ai score column'),
    `Expected missing distinct AI score column rejection for mutant,plddt + WT,60, got ${JSON.stringify(res5)}`,
  );

  // 5b. Reversed header without distinct AI score column (plddt,mutant + 60,WT)
  const reversedMissingAiColCsv = ['plddt,mutant', '60,WT'].join('\n');
  const res5b = parseFusionTable(reversedMissingAiColCsv);
  assert(
    res5b.rows.length === 0 && res5b.errors.length === 1 && res5b.errors[0].toLowerCase().includes('distinct numeric ai score column'),
    `Expected missing distinct AI score column rejection for plddt,mutant + 60,WT, got ${JSON.stringify(res5b)}`,
  );

  // 5c. Reject unrecognized numeric metadata columns (NEVER infer coverage/id/index/depth/position as AI score!)
  const coverageMetaCsv = ['mutant,coverage,plddt', 'WT,99,60'].join('\n');
  const res5c = parseFusionTable(coverageMetaCsv);
  assert(
    res5c.rows.length === 0 &&
      !res5c.hasPlddt &&
      res5c.errors.length === 1 &&
      res5c.errors[0].includes('"coverage"') &&
      res5c.errors[0].includes('ai_score'),
    `Expected unrecognized coverage column rejection, got ${JSON.stringify(res5c)}`,
  );

  // 5d. Reject numeric id column in all positions (id,mutant,plddt / mutant,id,plddt / id,plddt)
  for (const [label, csv] of [
    ['id,mutant,plddt', ['id,mutant,plddt', '1,WT,60'].join('\n')],
    ['mutant,id,plddt', ['mutant,id,plddt', 'WT,1,60'].join('\n')],
    ['id,plddt', ['id,plddt', '1,60'].join('\n')],
    ['mutant,depth,reads,plddt', ['mutant,depth,reads,plddt', 'WT,120,450,60'].join('\n')],
    ['mutant,position,plddt', ['mutant,position,plddt', 'WT,22,60'].join('\n')],
    ['mutant,rank,plddt', ['mutant,rank,plddt', 'WT,5,60'].join('\n')],
  ] as const) {
    const resId = parseFusionTable(csv);
    assert(
      resId.rows.length === 0 && !resId.hasPlddt && resId.errors.length >= 1,
      `Expected rejection for "${label}", got ${JSON.stringify(resId)}`,
    );
  }

  // 5e. Reject headerless tables with numeric ID column (1,WT,60 / 1,60 / multi-row 1,WT,60 + 2,E22G,45 / 4-col headerless)
  for (const [label, csv] of [
    ['headerless 1,WT,60', '1,WT,60'],
    ['headerless 1,60', '1,60'],
    ['headerless multi-row numeric id', ['1,WT,60', '2,E22G,45'].join('\n')],
    ['headerless 4-col', 'E22G,0.41,41.2,99'],
  ] as const) {
    const resNumId = parseFusionTable(csv);
    assert(
      resNumId.rows.length === 0 && !resNumId.hasPlddt && resNumId.errors.length >= 1,
      `Expected rejection for "${label}", got ${JSON.stringify(resNumId)}`,
    );
  }

  // 6. Reject ragged / inconsistent row widths (NEVER silently drop 150 or substitute fallback confidence)
  const raggedHeaderlessCsv = ['K16A,2', 'E22G,3,150'].join('\n');
  const res6 = parseFusionTable(raggedHeaderlessCsv);
  assert(
    res6.rows.length === 0 && !res6.hasPlddt && res6.errors.length === 1 && res6.errors[0].toLowerCase().includes('inconsistent row width'),
    `Expected ragged row-width rejection for K16A,2 + E22G,3,150, got ${JSON.stringify(res6)}`,
  );

  // 6b. Reject ragged row width with header (2-col header, 3-col data row) and reverse (3-col -> 2-col)
  const raggedHeaderCsv = ['mutant,ai_score', 'K16A,2', 'E22G,3,150'].join('\n');
  const res6b = parseFusionTable(raggedHeaderCsv);
  assert(
    res6b.rows.length === 0 && res6b.errors.length === 1 && res6b.errors[0].toLowerCase().includes('inconsistent row width'),
    `Expected ragged row-width rejection for headered ragged table, got ${JSON.stringify(res6b)}`,
  );
  const raggedShortRowCsv = ['mutant,ai_score,plddt', 'E22G,3,45', 'K16A,2'].join('\n');
  const res6c = parseFusionTable(raggedShortRowCsv);
  assert(
    res6c.rows.length === 0 && res6c.errors.length === 1 && res6c.errors[0].toLowerCase().includes('inconsistent row width'),
    `Expected ragged row-width rejection for short row, got ${JSON.stringify(res6c)}`,
  );

  // 7. Valid reordered 3-column CSV, valid headerless 2-col & 3-col CSV, and recognized AI headers alongside extra id column
  const reorderedValidCsv = ['plddt,mutant,ai_score', '41.2,E22G,0.41', '42.8,D23N,0.58'].join('\n');
  const res7 = parseFusionTable(reorderedValidCsv);
  assert(
    res7.errors.length === 0 &&
      res7.hasPlddt &&
      res7.rows.length === 2 &&
      res7.rows[0].mutant === 'E22G' &&
      res7.rows[0].plmScore === 0.41 &&
      res7.rows[0].plddt === 41.2,
    `Reordered 3-col CSV failed: ${JSON.stringify(res7)}`,
  );
  const headerless2ColCsv = ['K16A,-2.1', 'E22G,0.41'].join('\n');
  const res7a = parseFusionTable(headerless2ColCsv);
  assert(
    res7a.errors.length === 0 &&
      !res7a.hasPlddt &&
      res7a.rows.length === 2 &&
      res7a.rows[0].mutant === 'K16A' &&
      res7a.rows[0].plmScore === -2.1 &&
      res7a.rows[0].plddt === null,
    `Headerless 2-col CSV failed: ${JSON.stringify(res7a)}`,
  );
  const headerless3ColCsv = ['K16A,-2.1,72', 'D23N,0.58,42.8'].join('\n');
  const res7b = parseFusionTable(headerless3ColCsv);
  assert(
    res7b.errors.length === 0 &&
      res7b.hasPlddt &&
      res7b.rows.length === 2 &&
      res7b.rows[0].plddt === 72 &&
      res7b.rows[1].plddt === 42.8,
    `Headerless 3-col CSV failed: ${JSON.stringify(res7b)}`,
  );
  const idPlusRecognizedCsv = ['id,mutant,esm2_650m,plddt', '1,K16A,-2.1,72', '2,E22G,0.41,45'].join('\n');
  const res7c = parseFusionTable(idPlusRecognizedCsv);
  assert(
    res7c.errors.length === 0 &&
      res7c.hasPlddt &&
      res7c.plmColumnName === 'esm2_650m' &&
      res7c.rows.length === 2 &&
      res7c.rows[0].mutant === 'K16A' &&
      res7c.rows[0].plmScore === -2.1 &&
      res7c.rows[0].plddt === 72,
    `id + recognized esm2_650m CSV failed: ${JSON.stringify(res7c)}`,
  );
  for (const colName of ['ai', 'score', 'dms_score', 'fitness', 'llr', 'log_likelihood', 'delta_ll', 'plm_score', 'zero_shot', 'gemme', 'prosst_2048', 'vespag', 'venusrem', 'prediction', 'pred', 'model_score']) {
    const r = parseFusionTable(`variant,${colName}\nK16A,-1.5\n`);
    assert(
      r.errors.length === 0 && r.rows.length === 1 && r.rows[0].plmScore === -1.5,
      `Recognized AI header "${colName}" failed: ${JSON.stringify(r)}`,
    );
  }

  console.log(
    '  [PASS] parseFusionTable validation (missing pLM, headerless empty, pLDDT [0,100], missing/unrecognized AI col, numeric ID rejection, ragged row widths, reordered/2-col/3-col valid)',
  );
}

console.log(
  `\nCROSS-LANGUAGE PARITY + VALIDATION PASSED: ${totalMutationsChecked} mutations x 3 modes + 60-variant ungated/AF2-gated fusion | max_err = ${maxErr.toExponential(2)} (< 1e-12)`,
);
