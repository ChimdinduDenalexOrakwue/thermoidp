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
  for (const colName of [
    'ai',
    'score',
    'fitness',
    'llr',
    'log_likelihood',
    'delta_ll',
    'plm_score',
    'zero_shot',
    'esm2',
    'esmc',
    'esm2_650m',
    'esmc_600m',
    'gemme',
    'prosst_2048',
    'vespag',
    'venusrem',
    'saprot',
    'SaProt_650M_AF2',
    'ProteinMPNN',
    'AlphaMissense',
    'EVmutation',
    'prediction',
    'pred',
    'model_score',
  ]) {
    const r = parseFusionTable(`variant,${colName}\nK16A,-1.5\n`);
    assert(
      r.errors.length === 0 &&
        r.rows.length === 1 &&
        r.rows[0].plmScore === -1.5 &&
        r.selectedScoreColumn === colName &&
        r.candidateScoreColumns.length === 1 &&
        r.candidateScoreColumns[0] === colName,
      `Recognized AI header "${colName}" failed: ${JSON.stringify(r)}`,
    );
  }

  // 8. Built-in presets demoFusionCsv parse cleanly with 1 qualifying column ("ai_score")
  for (const preset of Object.values(PRESETS)) {
    const cleaned = preset.demoFusionCsv
      .split(/\r?\n/)
      .filter((ln) => !ln.trim().startsWith('#'))
      .join('\n');
    const rPreset = parseFusionTable(cleaned);
    assert(
      rPreset.errors.length === 0 &&
        rPreset.hasPlddt &&
        rPreset.rows.length >= 5 &&
        rPreset.selectedScoreColumn === 'ai_score' &&
        rPreset.candidateScoreColumns.length === 1 &&
        rPreset.candidateScoreColumns[0] === 'ai_score',
      `Preset ${preset.id} demoFusionCsv failed: ${JSON.stringify(rPreset)}`,
    );
  }

  // 9. Exclude experimental outcome/label columns (DMS_score must NEVER beat ESMC or qualify standalone)
  {
    const dmsPlusEsmc = ['mutant,DMS_score,ESMC,plddt', 'WT,0.8,-1.5,60'].join('\n');
    const rDmsEsmc = parseFusionTable(dmsPlusEsmc);
    assert(
      rDmsEsmc.errors.length === 0 &&
        rDmsEsmc.hasPlddt &&
        rDmsEsmc.rows.length === 1 &&
        rDmsEsmc.rows[0].mutant === 'WT' &&
        rDmsEsmc.rows[0].plmScore === -1.5 &&
        rDmsEsmc.rows[0].plddt === 60 &&
        rDmsEsmc.plmColumnName === 'ESMC' &&
        rDmsEsmc.selectedScoreColumn === 'ESMC' &&
        rDmsEsmc.candidateScoreColumns.length === 1 &&
        rDmsEsmc.candidateScoreColumns[0] === 'ESMC',
      `Expected ESMC (-1.5) to be picked over DMS_score, got ${JSON.stringify(rDmsEsmc)}`,
    );

    const proteingymFull = [
      'mutant,DMS_score,DMS_score_bin,esm2_coverage,esmc_rank,ESMC_600M,plddt',
      'WT,0.8,1,99,2,-2.2,60',
    ].join('\n');
    const rPg = parseFusionTable(proteingymFull);
    assert(
      rPg.errors.length === 0 &&
        rPg.rows.length === 1 &&
        rPg.rows[0].plmScore === -2.2 &&
        rPg.selectedScoreColumn === 'ESMC_600M' &&
        rPg.candidateScoreColumns.length === 1 &&
        rPg.candidateScoreColumns[0] === 'ESMC_600M',
      `Expected ProteinGym-style CSV to pick ESMC_600M (-2.2), got ${JSON.stringify(rPg)}`,
    );

    const dmsOnly = ['mutant,DMS_score,plddt', 'WT,0.8,60'].join('\n');
    const rDmsOnly = parseFusionTable(dmsOnly);
    assert(
      rDmsOnly.rows.length === 0 &&
        !rDmsOnly.hasPlddt &&
        rDmsOnly.candidateScoreColumns.length === 0 &&
        rDmsOnly.errors.length === 1 &&
        rDmsOnly.errors[0].includes('"DMS_score"') &&
        rDmsOnly.errors[0].toLowerCase().includes('cannot be used as ai predictions'),
      `Expected DMS_score standalone rejection, got ${JSON.stringify(rDmsOnly)}`,
    );

    const outcomeHeaders = [
      'DMS_score',
      'DMS_score_bin',
      'dms',
      'dmsScore',
      'experimental',
      'exp_score',
      'measured',
      'ground_truth',
      'groundTruth',
      'truth',
      'label',
      'y_true',
      'yTrue',
      'outcome',
      'assay',
      'assay_score',
      'phenotype',
      'activity',
      'stability',
      'ddg',
      'ddG',
      'tm',
      'observed',
      'target',
      'fitness_exp',
      'exp_fitness',
      'esm2_dms',
      'esm2_ddG',
    ];
    for (const col of outcomeHeaders) {
      const rOut = parseFusionTable(`mutant,${col},plddt\nWT,0.8,60\n`);
      assert(
        rOut.rows.length === 0 &&
          !rOut.hasPlddt &&
          rOut.candidateScoreColumns.length === 0 &&
          rOut.errors.length === 1,
        `Expected experimental outcome column "${col}" to be rejected, got ${JSON.stringify(rOut)}`,
      );
    }
  }

  // 10. Exclude compound metadata/non-prediction headers (esm2_coverage, esmc_rank, camelCase, etc.)
  {
    const compoundMetaHeaders = [
      'esm2_coverage',
      'esm2Coverage',
      'esm2coverage',
      'esmc_rank',
      'esmcRank',
      'esm2_depth',
      'esm2_reads',
      'esm2_count',
      'esm2_counts',
      'esm2_id',
      'esm2_idx',
      'esm2_index',
      'esm2_pos',
      'esm2_position',
      'esm2_residue',
      'esm2_res',
      'esm2_length',
      'esm2_len',
      'esm2_plddt',
      'esm2_confidence',
      'esm2_conf',
      'esm2_pae',
      'esm2_ptm',
      'esm2_std',
      'esm2_stdev',
      'esm2_se',
      'esm2_sem',
      'esm2_stderr',
      'esm2_error',
      'esm2_err',
      'esm2_var',
      'esm2_variance',
      'esm2_pvalue',
      'esm2_pval',
      'esm2_p_value',
      'esm2_fdr',
      'esm2_qvalue',
      'esm2_n_mut',
      'esm2_num_mut',
      'esm2_hamming',
      'esm2_distance',
      'esm2_dist',
      'esm2_wt',
      'esm2_mut',
      'esm2_mutant',
      'esm2_mutation',
      'esm2_variant',
      'esm2_seq',
      'esm2_sequence',
      'esm2_aa',
      'esm2_uniprot',
      'esm2_gene',
      'esm2_protein',
      'esm2_name',
      'esm2_bin',
      'esm2_binary',
      'esm2_class',
      'esm2_label',
      'esm2_split',
      'esm2_fold',
      'esm2_replicate',
      'esm2_rep',
      'esm2_site',
      'esm2_chain',
      'esm2_score_bin',
      'ProteinMPNN_coverage',
      'ProteinMPNNRank',
      'prosst_rank',
      'gemme_coverage',
      'ai_score_bin',
      'plm_score_std',
    ];
    for (const col of compoundMetaHeaders) {
      const rMeta = parseFusionTable(`mutant,${col},plddt\nWT,99,60\n`);
      assert(
        rMeta.rows.length === 0 &&
          !rMeta.hasPlddt &&
          rMeta.candidateScoreColumns.length === 0 &&
          rMeta.errors.length === 1,
        `Expected compound metadata column "${col}" to be rejected, got ${JSON.stringify(rMeta)}`,
      );
    }
  }

  // 11. Require explicit column selection when >= 2 qualifying AI score columns exist
  {
    const multiAiCsv = ['mutant,ESM2_650M,ESMC_600M,plddt', 'WT,-1.1,-2.2,60'].join('\n');
    const rAmbig = parseFusionTable(multiAiCsv);
    assert(
      rAmbig.rows.length === 0 &&
        !rAmbig.hasPlddt &&
        rAmbig.selectedScoreColumn === undefined &&
        rAmbig.candidateScoreColumns.length === 2 &&
        rAmbig.candidateScoreColumns[0] === 'ESM2_650M' &&
        rAmbig.candidateScoreColumns[1] === 'ESMC_600M' &&
        rAmbig.errors.length === 1 &&
        rAmbig.errors[0].includes('Multiple AI prediction columns detected') &&
        rAmbig.errors[0].includes('"ESM2_650M"') &&
        rAmbig.errors[0].includes('"ESMC_600M"'),
      `Expected ambiguous multi-AI rejection without scoreColumn, got ${JSON.stringify(rAmbig)}`,
    );

    const rPickEsmc = parseFusionTable(multiAiCsv, { scoreColumn: 'ESMC_600M' });
    assert(
      rPickEsmc.errors.length === 0 &&
        rPickEsmc.hasPlddt &&
        rPickEsmc.rows.length === 1 &&
        rPickEsmc.rows[0].mutant === 'WT' &&
        rPickEsmc.rows[0].plmScore === -2.2 &&
        rPickEsmc.rows[0].plddt === 60 &&
        rPickEsmc.plmColumnName === 'ESMC_600M' &&
        rPickEsmc.selectedScoreColumn === 'ESMC_600M' &&
        rPickEsmc.candidateScoreColumns.length === 2,
      `Expected explicit ESMC_600M selection to succeed (-2.2), got ${JSON.stringify(rPickEsmc)}`,
    );

    const rPickEsm2 = parseFusionTable(multiAiCsv, { scoreColumn: 'ESM2_650M' });
    assert(
      rPickEsm2.errors.length === 0 &&
        rPickEsm2.rows.length === 1 &&
        rPickEsm2.rows[0].plmScore === -1.1 &&
        rPickEsm2.selectedScoreColumn === 'ESM2_650M',
      `Expected explicit ESM2_650M selection to succeed (-1.1), got ${JSON.stringify(rPickEsm2)}`,
    );

    const rPickShorthand = parseFusionTable(multiAiCsv, 'ESMC_600M');
    assert(
      rPickShorthand.errors.length === 0 &&
        rPickShorthand.rows.length === 1 &&
        rPickShorthand.rows[0].plmScore === -2.2,
      `Expected string shorthand scoreColumn selection to succeed, got ${JSON.stringify(rPickShorthand)}`,
    );

    const scoreAndEsmc = ['mutant,score,ESMC,plddt', 'WT,0.5,-1.5,60'].join('\n');
    const rScoreEsmcAmbig = parseFusionTable(scoreAndEsmc);
    assert(
      rScoreEsmcAmbig.rows.length === 0 &&
        rScoreEsmcAmbig.candidateScoreColumns.length === 2 &&
        rScoreEsmcAmbig.errors.length === 1,
      `Expected score + ESMC ambiguity rejection, got ${JSON.stringify(rScoreEsmcAmbig)}`,
    );
    const rScoreEsmcPicked = parseFusionTable(scoreAndEsmc, { scoreColumn: 'ESMC' });
    assert(
      rScoreEsmcPicked.errors.length === 0 && rScoreEsmcPicked.rows[0].plmScore === -1.5,
      `Expected explicit ESMC selection from score+ESMC to succeed, got ${JSON.stringify(rScoreEsmcPicked)}`,
    );

    // Explicitly requesting an excluded column (DMS_score) MUST be rejected
    const dmsAndMulti = ['mutant,DMS_score,ESM2_650M,ESMC_600M,plddt', 'WT,0.8,-1.1,-2.2,60'].join('\n');
    const rBadPick = parseFusionTable(dmsAndMulti, { scoreColumn: 'DMS_score' });
    assert(
      rBadPick.rows.length === 0 &&
        rBadPick.errors.length === 1 &&
        rBadPick.candidateScoreColumns.length === 2 &&
        !rBadPick.candidateScoreColumns.includes('DMS_score'),
      `Expected explicit selection of excluded DMS_score to fail, got ${JSON.stringify(rBadPick)}`,
    );

    // Duplicate AI column header must be rejected even if requested
    const dupAiCsv = ['mutant,score,score,plddt', 'WT,0.1,0.2,60'].join('\n');
    const rDup = parseFusionTable(dupAiCsv, { scoreColumn: 'score' });
    assert(
      rDup.rows.length === 0 && rDup.errors.length === 1,
      `Expected duplicate AI column name rejection, got ${JSON.stringify(rDup)}`,
    );
  }

  // 12. Strict pLDDT / confidence matching — NEVER match PAE / pTM / ipTM / RMSD / TM-score / bare alphafold/af/af2
  {
    // 12a. alphafold_pae=15 before plddt=95 MUST pick plddt=95 -> 0% chemistry weight (NOT 15 / 100%!)
    const paeBeforePlddt = ['mutant,ESMC,alphafold_pae,plddt', 'WT,-1.5,15,95'].join('\n');
    const rPaePlddt = parseFusionTable(paeBeforePlddt);
    assert(
      rPaePlddt.errors.length === 0 &&
        rPaePlddt.hasPlddt &&
        rPaePlddt.rows.length === 1 &&
        rPaePlddt.rows[0].mutant === 'WT' &&
        rPaePlddt.rows[0].plmScore === -1.5 &&
        rPaePlddt.rows[0].plddt === 95 &&
        rPaePlddt.selectedScoreColumn === 'ESMC',
      `Expected alphafold_pae=15 before plddt=95 to assign plddt=95, got ${JSON.stringify(rPaePlddt)}`,
    );
    const fusedPaePlddt = fuseAf2Gated(
      [rPaePlddt.rows[0].plmScore, -0.5],
      [1.2, -0.8],
      [rPaePlddt.rows[0].plddt, 95],
    );
    assert(
      fusedPaePlddt.gate_weights[0] === 0 && fusedPaePlddt.n_untouched_variants === 2,
      `Expected 0% chemistry weight at plddt=95 (not 100% from pae=15), got ${JSON.stringify(fusedPaePlddt)}`,
    );

    // 12b. alphafold_pae WITHOUT a plddt column MUST NOT assign plddt=15 (hasPlddt=false, plddt=null)
    const paeNoPlddt = ['mutant,alphafold_pae,ESMC', 'WT,15,-1.5'].join('\n');
    const rPaeOnly = parseFusionTable(paeNoPlddt);
    assert(
      rPaeOnly.errors.length === 0 &&
        !rPaeOnly.hasPlddt &&
        rPaeOnly.rows.length === 1 &&
        rPaeOnly.rows[0].plmScore === -1.5 &&
        rPaeOnly.rows[0].plddt === null &&
        rPaeOnly.selectedScoreColumn === 'ESMC',
      `Expected alphafold_pae without plddt to leave plddt unset (null), got ${JSON.stringify(rPaeOnly)}`,
    );

    // 12c. alphafold_ptm / alphafold_iptm / af2_rmsd / af2_tm_score / bare alphafold / af / af2 NEVER match pLDDT
    const ptmBeforePlddt = ['mutant,alphafold_ptm,plddt,ESMC', 'WT,0.8,92,-1.5'].join('\n');
    const rPtmPlddt = parseFusionTable(ptmBeforePlddt);
    assert(
      rPtmPlddt.errors.length === 0 &&
        rPtmPlddt.hasPlddt &&
        rPtmPlddt.rows.length === 1 &&
        rPtmPlddt.rows[0].plddt === 92 &&
        rPtmPlddt.rows[0].plmScore === -1.5,
      `Expected alphafold_ptm before plddt=92 to select plddt=92, got ${JSON.stringify(rPtmPlddt)}`,
    );

    for (const nonPlddtCol of [
      'alphafold',
      'af',
      'af2',
      'af3',
      'alphafold_pae',
      'alphafold_ptm',
      'alphafold_iptm',
      'af2_pae',
      'af2_ptm',
      'af2_iptm',
      'af2_rmsd',
      'af2_tm_score',
      'alphafold_tm',
      'alphafold_distance',
      'alphafold_dist',
      'alphafold_error',
      'alphafold_err',
      'alphafold_uncertainty',
      'alphafold_unc',
      'alphafold_std',
      'alphafold_se',
      'alphafold_var',
      'alphafold_entropy',
      'alphafold_perplexity',
      'alphafold_rank',
      'alphafold_coverage',
      'alphafold_depth',
      'plddt_std',
      'plddt_err',
      'plddt_pae',
      'plddt_uncertainty',
      'plddt_rank',
      'plddt_coverage',
      'confidence_std',
      'confidence_error',
      'confidence_interval',
      'esm2_plddt',
      'esm2_confidence',
    ]) {
      const rNoPlddt = parseFusionTable(`mutant,${nonPlddtCol},ESMC\nWT,15,-1.5\n`);
      assert(
        rNoPlddt.errors.length === 0 &&
          !rNoPlddt.hasPlddt &&
          rNoPlddt.rows.length === 1 &&
          rNoPlddt.rows[0].plddt === null &&
          rNoPlddt.rows[0].plmScore === -1.5,
        `Column "${nonPlddtCol}" MUST NOT be matched as pLDDT or AI score, got ${JSON.stringify(rNoPlddt)}`,
      );
      const rBeforePlddt = parseFusionTable(`mutant,${nonPlddtCol},plddt,ESMC\nWT,15,94,-1.5\n`);
      assert(
        rBeforePlddt.errors.length === 0 &&
          rBeforePlddt.hasPlddt &&
          rBeforePlddt.rows.length === 1 &&
          rBeforePlddt.rows[0].plddt === 94 &&
          rBeforePlddt.rows[0].plmScore === -1.5,
        `Column "${nonPlddtCol}" MUST NOT override explicit plddt=94, got ${JSON.stringify(rBeforePlddt)}`,
      );
    }

    // 12d. Explicit pLDDT headers ALWAYS take priority over generic confidence headers
    const confBeforePlddt = ['mutant,alphafold_confidence,plddt,ESMC', 'WT,35,96,-1.5'].join('\n');
    const rPriority = parseFusionTable(confBeforePlddt);
    assert(
      rPriority.errors.length === 0 &&
        rPriority.hasPlddt &&
        rPriority.rows.length === 1 &&
        rPriority.rows[0].plddt === 96 &&
        rPriority.rows[0].plmScore === -1.5,
      `Expected explicit plddt=96 to beat alphafold_confidence=35, got ${JSON.stringify(rPriority)}`,
    );

    // 12e. Valid explicit pLDDT & explicit confidence headers are accepted
    for (const validPlddtCol of [
      'plddt',
      'pLDDT',
      'af_plddt',
      'af2_plddt',
      'alphafold_plddt',
      'alphafold2_plddt',
      'AlphaFold2_pLDDT',
      'mean_plddt',
      'avg_plddt',
      'site_plddt',
      'residue_plddt',
      'local_plddt',
      'plddt_score',
      'bfactor_plddt',
      'b_factor_plddt',
      'confidence',
      'af_confidence',
      'af2_confidence',
      'alphafold_confidence',
      'model_confidence',
      'local_confidence',
      'residue_confidence',
    ]) {
      const rValidPlddt = parseFusionTable(`mutant,ESMC,${validPlddtCol}\nWT,-1.5,88\n`);
      assert(
        rValidPlddt.errors.length === 0 &&
          rValidPlddt.hasPlddt &&
          rValidPlddt.rows.length === 1 &&
          rValidPlddt.rows[0].plddt === 88 &&
          rValidPlddt.rows[0].plmScore === -1.5,
        `Expected valid pLDDT/confidence header "${validPlddtCol}" to parse plddt=88, got ${JSON.stringify(rValidPlddt)}`,
      );
    }
  }

  // 13. Strict positive AI score grammar + expanded diagnostic/uncertainty exclusion list
  {
    // 13a. ESMC_uncertainty alone MUST be rejected; alongside ESMC_600M MUST pick ESMC_600M (-1.5)
    const rUncOnly = parseFusionTable(['mutant,ESMC_uncertainty,plddt', 'WT,0.3,60'].join('\n'));
    assert(
      rUncOnly.rows.length === 0 &&
        !rUncOnly.hasPlddt &&
        rUncOnly.candidateScoreColumns.length === 0 &&
        rUncOnly.errors.length === 1,
      `Expected ESMC_uncertainty alone to be rejected, got ${JSON.stringify(rUncOnly)}`,
    );

    const rUncPlusScore = parseFusionTable(
      ['mutant,ESMC_uncertainty,ESMC_600M,plddt', 'WT,0.3,-1.5,60'].join('\n'),
    );
    assert(
      rUncPlusScore.errors.length === 0 &&
        rUncPlusScore.hasPlddt &&
        rUncPlusScore.rows.length === 1 &&
        rUncPlusScore.rows[0].plmScore === -1.5 &&
        rUncPlusScore.rows[0].plddt === 60 &&
        rUncPlusScore.selectedScoreColumn === 'ESMC_600M' &&
        rUncPlusScore.candidateScoreColumns.length === 1 &&
        rUncPlusScore.candidateScoreColumns[0] === 'ESMC_600M',
      `Expected ESMC_uncertainty + ESMC_600M to pick ESMC_600M (-1.5), got ${JSON.stringify(rUncPlusScore)}`,
    );

    // 13b. Diagnostic, uncertainty, calibration, runtime, structural, and arbitrary/unknown suffixes MUST ALL be rejected
    const strictRejectAiCols = [
      'ESMC_uncertainty',
      'ESMCUncertainty',
      'ESMC_uncert',
      'ESMC_unc',
      'ESM2_entropy',
      'ESM2_perplexity',
      'ESM2_ppl',
      'ESM2_neff',
      'ESM2_eff',
      'ESMC_foobar',
      'ESMC_600M_foobar',
      'ESM2_runtime',
      'ESM2_time',
      'ESM2_memory',
      'ESM2_mem',
      'ESM2_tokens',
      'ESM2_sigma',
      'ESM2_ci',
      'ESM2_ci_low',
      'ESM2_ci_high',
      'ESM2_lower',
      'ESM2_upper',
      'ESM2_margin',
      'ESM2_width',
      'ESM2_noise',
      'ESM2_calibration',
      'ESM2_calib',
      'ESM2_temperature',
      'ESM2_temp',
      'ESM2_loss',
      'ESM2_iptm',
      'ESM2_rmsd',
      'ESM2_sasa',
      'ESM2_rsa',
      'ESM2_asa',
      'ESM2_bfactor',
      'ESM2_b_factor',
      'ESM2_weight',
      'ESM2_weights',
      'ESM2_flag',
      'ESM2_status',
      'ESM2_pass',
      'ESM2_valid',
      'ESM2_missing',
      'ESM2_quality',
      'ESM2_qc',
      'ESM2_pct',
      'ESM2_percentile',
      'ESM2_quantile',
      'ai_score_uncertainty',
      'ai_score_foobar',
      'plm_score_entropy',
      'MSA_Transformer_uncertainty',
      'GEMME_foobar',
      'ProSST_2048_uncertainty',
      'VenusREM_perplexity',
      'VespaG_calib',
      'ProGen2_loss',
    ];
    for (const col of strictRejectAiCols) {
      const rRej = parseFusionTable(`mutant,${col},plddt\nWT,1.0,60\n`);
      assert(
        rRej.rows.length === 0 &&
          !rRej.hasPlddt &&
          rRej.candidateScoreColumns.length === 0 &&
          rRej.errors.length === 1,
        `Expected non-prediction/unknown-suffix column "${col}" to be rejected, got ${JSON.stringify(rRej)}`,
      );
    }

    // 13c. Valid positive-grammar model family + size/variant/prediction-score columns MUST PASS
    const strictValidAiCols = [
      'ESMC_600M',
      'ESMC_300M_score',
      'ESMC_600M_llr',
      'ESMC_600M_delta_ll',
      'ESMC_600M_log_likelihood',
      'ESMC_600M_log_likelihood_ratio',
      'ESMC_600M_zscore',
      'ESM2_t33_650M',
      'ESM2_t36_3B_pred',
      'ESM2_650M_wt_marginal',
      'ESM2_650M_masked_marginal',
      'ESM2_650M_zero_shot',
      'ESM2_650M_zeroshot_score',
      'ESM2_150M_ensemble',
      'ESM2_35M_mean',
      'ESM2_8M_avg',
      'MSA_Transformer',
      'MSA_Transformer_ensemble',
      'CARP_640M',
      'ProtSSN_ensemble',
      'Kermut_score',
      'PoET_200M',
      'AMPLIFY_350M',
      'Ankh_large',
      'ProGen2_xlarge',
      'RITA_xl',
      'Tranception_L',
      'EVE_ensemble',
      'VenusREM_score',
      'VespaG_prediction',
      'ProSST_2048_fitness',
      'GEMME_effect',
      'ai_score_esmc_600m',
    ];
    for (const col of strictValidAiCols) {
      const rAcc = parseFusionTable(`mutant,${col},plddt\nWT,-1.5,60\n`);
      assert(
        rAcc.errors.length === 0 &&
          rAcc.hasPlddt &&
          rAcc.rows.length === 1 &&
          rAcc.rows[0].plmScore === -1.5 &&
          rAcc.rows[0].plddt === 60 &&
          rAcc.selectedScoreColumn === col &&
          rAcc.candidateScoreColumns.length === 1 &&
          rAcc.candidateScoreColumns[0] === col,
        `Expected valid positive-grammar AI column "${col}" to pass, got ${JSON.stringify(rAcc)}`,
      );
    }
  }

  console.log(
    '  [PASS] parseFusionTable validation (strict pLDDT/confidence vs PAE/pTM/ipTM, strict positive AI score grammar & diagnostic exclusion, presets, multi-column selection, all prior Wave-17 fixtures)',
  );
}

console.log(
  `\nCROSS-LANGUAGE PARITY + VALIDATION PASSED: ${totalMutationsChecked} mutations x 3 modes + 60-variant ungated/AF2-gated fusion | max_err = ${maxErr.toExponential(2)} (< 1e-12)`,
);
