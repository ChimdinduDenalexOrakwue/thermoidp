/**
 * Pure utility helpers for mutation parsing, CSV import/export,
 * plain-English interpretation, and live Python snippet generation.
 */

import type { FusionResult, MutationScore, ScoringMode } from './thermoidp.ts';

export function parseMutationList(input: string): string[] {
  return input
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export interface ParsedFusionRow {
  mutant: string;
  plmScore: number;
  plddt: number | null;
}

export interface ParsedFusionTable {
  rows: ParsedFusionRow[];
  hasPlddt: boolean;
  plmColumnName: string;
  errors: string[];
}

export function parseFusionTable(rawText: string): ParsedFusionTable {
  const lines = rawText
    .split(/\r?\n/)
    .map((ln) => ln.trim())
    .filter((ln) => ln.length > 0);

  if (lines.length === 0) {
    return { rows: [], hasPlddt: false, plmColumnName: 'plm_score', errors: [] };
  }

  const delim = lines[0].includes('\t') ? '\t' : ',';
  const splitLine = (ln: string) => ln.split(delim).map((c) => c.trim().replace(/^"|"$/g, ''));
  const firstCols = splitLine(lines[0]);
  const expectedCols = firstCols.length;

  let mutIdx = 0;
  let plmIdx = 1;
  let plddtIdx = -1;
  let plmColumnName = 'plm_score';
  let startRow = 0;

  if (expectedCols < 2) {
    return {
      rows: [],
      hasPlddt: false,
      plmColumnName,
      errors: [`Row 1: expected at least 2 columns (mutant, AI score), found ${expectedCols}.`],
    };
  }

  // Detect header row: treat row 0 as data if 2nd column is numeric OR 1st column is a mutation token
  const mutantTokenRe = /^(?:WT|[A-Za-z]-?\d+[A-Za-z](?:[:+][A-Za-z]-?\d+[A-Za-z])*)$/;
  const secondRaw = firstCols[1]?.trim() ?? '';
  const secondIsNum = firstCols.length >= 2 && secondRaw !== '' && Number.isFinite(Number(secondRaw));
  const firstLooksLikeMutant = firstCols.length >= 1 && mutantTokenRe.test(firstCols[0].trim());

  const isMutantHeader = (c: string) => c === 'mutant' || c === 'mutation' || c === 'variant';
  const isPlddtHeader = (c: string) => c.includes('plddt') || c.includes('confidence') || c === 'af2';
  const isPlmHeader = (c: string) =>
    c.includes('plm') ||
    c.includes('score') ||
    c.includes('esm') ||
    c.includes('venus') ||
    c.includes('prosst') ||
    c.includes('gemme') ||
    c.includes('vespa') ||
    c.includes('model');

  if (!secondIsNum && !firstLooksLikeMutant) {
    startRow = 1;
    const lower = firstCols.map((c) => c.toLowerCase());

    const plddtCand = lower.findIndex((c) => isPlddtHeader(c));
    if (plddtCand >= 0) plddtIdx = plddtCand;

    const mCand = lower.findIndex((c, i) => i !== plddtIdx && isMutantHeader(c));
    if (mCand >= 0) {
      mutIdx = mCand;
    } else {
      const mutFallback = lower.findIndex((c, i) => c !== '' && i !== plddtIdx && !isPlddtHeader(c));
      if (mutFallback < 0) {
        return {
          rows: [],
          hasPlddt: false,
          plmColumnName,
          errors: [
            'Header is missing a mutation column and a distinct numeric AI score column (expected e.g. "mutant, ai_score" or "mutant, ai_score, plddt").',
          ],
        };
      }
      mutIdx = mutFallback;
    }

    const plmCand = lower.findIndex(
      (c, i) => i !== mutIdx && i !== plddtIdx && !isPlddtHeader(c) && isPlmHeader(c),
    );
    if (plmCand >= 0) {
      plmIdx = plmCand;
      plmColumnName = firstCols[plmCand];
    } else {
      const fallback = lower.findIndex(
        (c, i) => c !== '' && i !== mutIdx && i !== plddtIdx && !isPlddtHeader(c),
      );
      if (fallback < 0) {
        return {
          rows: [],
          hasPlddt: false,
          plmColumnName,
          errors: [
            'Header is missing a distinct numeric AI score column separate from mutant and pLDDT/confidence columns (expected e.g. "mutant, ai_score" or "mutant, ai_score, plddt").',
          ],
        };
      }
      plmIdx = fallback;
      plmColumnName = firstCols[plmIdx];
    }
  } else if (expectedCols >= 3) {
    plddtIdx = 2;
  }

  // Enforce consistent row widths across all rows (never silently drop extra columns or substitute fallback confidence)
  const widthErrors: string[] = [];
  for (let r = 1; r < lines.length; r++) {
    const cols = splitLine(lines[r]);
    if (cols.length !== expectedCols) {
      widthErrors.push(
        `Row ${r + 1}: inconsistent row width (${cols.length} column${cols.length === 1 ? '' : 's'}, expected ${expectedCols} to match row 1). All rows must have the same number of columns.`,
      );
    }
  }
  if (widthErrors.length > 0) {
    return { rows: [], hasPlddt: false, plmColumnName, errors: widthErrors };
  }

  const rows: ParsedFusionRow[] = [];
  const errors: string[] = [];
  let sawAnyPlddt = false;

  for (let r = startRow; r < lines.length; r++) {
    const cols = splitLine(lines[r]);
    if (cols.length < 2) {
      errors.push(`Row ${r + 1}: expected at least 2 columns (mutant, AI score).`);
      continue;
    }
    const mutant = cols[mutIdx]?.trim() ?? '';
    if (!mutant) {
      errors.push(`Row ${r + 1}: missing mutation name.`);
      continue;
    }
    const rawPlm = cols[plmIdx]?.trim() ?? '';
    if (rawPlm === '') {
      errors.push(`Row ${r + 1} (${mutant}): missing AI score (empty values are not allowed).`);
      continue;
    }
    const plmVal = Number(rawPlm);
    if (!Number.isFinite(plmVal)) {
      errors.push(`Row ${r + 1} (${mutant}): AI score "${rawPlm}" is not a valid finite number.`);
      continue;
    }
    let plddt: number | null = null;
    if (plddtIdx >= 0) {
      const rawPlddt = cols[plddtIdx]?.trim() ?? '';
      if (rawPlddt === '') {
        errors.push(
          `Row ${r + 1} (${mutant}): missing pLDDT confidence value (expected 0–100; omit the pLDDT column to use fallback).`,
        );
        continue;
      }
      const pVal = Number(rawPlddt);
      if (!Number.isFinite(pVal)) {
        errors.push(`Row ${r + 1} (${mutant}): pLDDT "${rawPlddt}" is not a valid finite number in [0, 100].`);
        continue;
      }
      if (pVal < 0 || pVal > 100) {
        errors.push(`Row ${r + 1} (${mutant}): pLDDT ${pVal} is outside valid range [0, 100].`);
        continue;
      }
      plddt = pVal;
      sawAnyPlddt = true;
    }
    rows.push({ mutant, plmScore: plmVal, plddt });
  }

  return { rows, hasPlddt: sawAnyPlddt, plmColumnName, errors };
}

export interface PlainEffectLabel {
  label: string;
  shortLabel: string;
  direction: 'increase' | 'neutral' | 'decrease';
}

export function interpretScorePlain(score: number): PlainEffectLabel {
  if (score >= 1.5) return { label: 'Much more clumping', shortLabel: 'Much more clumping', direction: 'increase' };
  if (score >= 0.8) return { label: 'More clumping', shortLabel: 'More clumping', direction: 'increase' };
  if (score >= 0.15) return { label: 'Slight increase', shortLabel: 'Slight increase', direction: 'increase' };
  if (score > -0.15) return { label: 'Minimal change', shortLabel: 'Minimal change', direction: 'neutral' };
  if (score > -0.8) return { label: 'Slight decrease', shortLabel: 'Slight decrease', direction: 'decrease' };
  if (score > -3.0) return { label: 'Less clumping', shortLabel: 'Less clumping', direction: 'decrease' };
  return { label: 'Strongly blocks clump', shortLabel: 'Strongly blocks', direction: 'decrease' };
}

export function explainMutationPlain(
  r: MutationScore,
  contexts: Record<string, { subtitle: string; explanation: string; shortExplanation: string }>,
): { subtitle: string; explanation: string; shortExplanation: string } {
  const known = contexts[r.mutant];
  if (known) return known;

  const bd = r.breakdown;
  const subtitle = r.n_mutations > 1 ? `${r.n_mutations}-site combination` : 'Point substitution';

  if (bd.proline_penalty_kcal > 1.0) {
    return {
      subtitle: 'Structure breaker',
      explanation: 'Adds a rigid proline kink that disrupts flat sheets and helices',
      shortExplanation: 'Proline kink breaks structure',
    };
  }
  if (bd.proline_penalty_kcal < -1.0) {
    return {
      subtitle: 'Proline removal',
      explanation: 'Removes a proline kink, letting the chain pack more tightly',
      shortExplanation: 'Removes proline bend',
    };
  }
  if (bd.charge_stack_kcal > 0.5) {
    return {
      subtitle: 'Charge insertion',
      explanation: 'Places a water-loving charged letter that pushes strands apart',
      shortExplanation: 'Adds water-loving charge',
    };
  }
  if (bd.charge_stack_kcal < -0.5) {
    return {
      subtitle: 'Charge removal',
      explanation: 'Removes a protective charge that kept neighboring strands apart',
      shortExplanation: 'Removes repelling charge',
    };
  }
  if (Math.abs(r.d_phi_amph_alpha) > Math.abs(r.d_phi_mix_beta) * 1.15 && Math.abs(r.d_phi_amph_alpha) > 0.25) {
    return r.d_phi_amph_alpha > 0
      ? {
          subtitle: 'Membrane-helix shift',
          explanation: 'Strengthens lipid-binding amphipathic helix formation',
          shortExplanation: 'Strengthens membrane helix',
        }
      : {
          subtitle: 'Membrane-helix shift',
          explanation: 'Weakens lipid-binding amphipathic helix formation',
          shortExplanation: 'Weakens membrane helix',
        };
  }
  if (r.score >= 0.15) {
    return {
      subtitle,
      explanation: 'Makes this stretch more water-repelling and prone to stack',
      shortExplanation: 'Increases hydrophobic stickiness',
    };
  }
  if (r.score <= -0.15) {
    return {
      subtitle,
      explanation: 'Makes this stretch more water-friendly and less prone to stack',
      shortExplanation: 'Reduces local stickiness',
    };
  }
  return {
    subtitle,
    explanation: 'Minimal shift in hydropathy, charge, and sheet tendency',
    shortExplanation: 'Near wild-type chemistry',
  };
}

export function formatSigned(val: number, digits = 3): string {
  const rounded = Math.abs(val) < 0.5 * Math.pow(10, -digits) ? 0 : val;
  if (rounded === 0) return (0).toFixed(digits);
  if (rounded > 0) return `+${rounded.toFixed(digits)}`;
  return `\u2212${Math.abs(rounded).toFixed(digits)}`;
}

export function formatChargeDelta(dq: number): string {
  const r = Math.abs(dq) < 1e-6 ? 0 : dq;
  if (r === 0) return '0';
  const s = Math.abs(r - Math.round(r)) < 1e-4 ? String(Math.abs(Math.round(r))) : Math.abs(r).toFixed(2);
  return r > 0 ? `+${s}` : `\u2212${s}`;
}

function csvEscape(v: string | number): string {
  const s = String(v);
  return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
}

export function exportScoresToCsv(
  results: MutationScore[],
  fusion?: {
    plmScores: number[];
    plddtScores: Array<number | null>;
    plddtSources?: Array<'input' | 'preset_mean' | 'default_fallback' | 'unused'>;
    result: FusionResult;
  } | null,
): string {
  const headers = [
    'mutant',
    'thermoidp_score_kcal',
    'mode',
    'cross_beta_shift',
    'membrane_helix_shift',
    'electrostatic_shift',
    'dry_hydropathy_kcal',
    'octanol_transfer_kcal',
    'interface_transfer_kcal',
    'beta_propensity_kcal',
    'helix_propensity_kcal',
    'proline_penalty_kcal',
    'delta_charge',
    'delta_aromatic',
  ];
  if (fusion) {
    headers.push('plm_score', 'plddt_used', 'plddt_source', 'disorder_gate', 'fused_score');
  }

  const lines = [headers.join(',')];
  results.forEach((r, i) => {
    const row: Array<string | number> = [
      r.mutant,
      r.score.toFixed(6),
      r.mode,
      r.d_phi_mix_beta.toFixed(6),
      r.d_phi_amph_alpha.toFixed(6),
      r.d_neg_core_elec.toFixed(6),
      r.breakdown.hydropathy_kd_kcal.toFixed(6),
      r.breakdown.octanol_transfer_kcal.toFixed(6),
      r.breakdown.interface_transfer_kcal.toFixed(6),
      r.breakdown.beta_propensity_kcal.toFixed(6),
      r.breakdown.helix_propensity_kcal.toFixed(6),
      r.breakdown.proline_penalty_kcal.toFixed(6),
      r.breakdown.delta_charge.toFixed(4),
      r.breakdown.delta_aromatic,
    ];
    if (fusion) {
      const src = fusion.plddtSources?.[i] ?? (fusion.plddtScores[i] !== null ? 'input' : 'default_fallback');
      row.push(
        fusion.plmScores[i]?.toFixed(6) ?? '',
        src === 'unused'
          ? ''
          : fusion.plddtScores[i] !== null && fusion.plddtScores[i] !== undefined
            ? fusion.plddtScores[i]!.toFixed(2)
            : '',
        src,
        fusion.result.gate_weights[i]?.toFixed(4) ?? '',
        fusion.result.scores[i]?.toFixed(6) ?? '',
      );
    }
    lines.push(row.map(csvEscape).join(','));
  });
  return lines.join('\n') + '\n';
}

export function generatePythonSnippet(opts: {
  presetId: string | null;
  sequence: string;
  mutations: string[];
  mode: ScoringMode;
  offset: number;
  scanAll: boolean;
  fusionMode: 'none' | 'ungated' | 'af2_gated';
}): string {
  const { presetId, sequence, mutations, mode, offset, scanAll, fusionMode } = opts;
  const seqExpr = presetId ? `PRESETS["${presetId}"].sequence` : `"${sequence.slice(0, 60)}${sequence.length > 60 ? '...' : ''}"`;
  const offsetArg = offset !== 1 ? `, offset=${offset}` : '';
  const modeArg = mode !== 'zs_additive' ? `, mode="${mode}"` : '';

  if (fusionMode === 'af2_gated') {
    return [
      `from thermoidp import ${presetId ? 'PRESETS, ' : ''}score_mutations, fuse_af2_gated`,
      ``,
      `seq = ${seqExpr}`,
      `thermo = [r.score for r in score_mutations(seq, mutants${modeArg}${offsetArg})]`,
      `fused = fuse_af2_gated(plm_scores, thermo, plddt_scores)  # pLDDT >= 75: 0 physics weight (z-scored base)`,
    ].join('\n');
  }

  if (fusionMode === 'ungated') {
    return [
      `from thermoidp import ${presetId ? 'PRESETS, ' : ''}score_mutations, fuse_plm_scores`,
      ``,
      `seq = ${seqExpr}`,
      `thermo = [r.score for r in score_mutations(seq, mutants${modeArg}${offsetArg})]`,
      `fused = fuse_plm_scores(plm_scores, thermo, weight=0.20)`,
    ].join('\n');
  }

  if (scanAll) {
    return [
      `from thermoidp import ${presetId ? 'PRESETS, ' : ''}scan_single_mutants`,
      ``,
      `seq = ${seqExpr}`,
      `results = scan_single_mutants(seq${modeArg}${offsetArg})  # all ${19 * sequence.length} single substitutions`,
    ].join('\n');
  }

  const mutPreview = mutations.slice(0, 5).map((m) => `"${m}"`).join(', ');
  const mutList = mutations.length > 5 ? `[${mutPreview}, ...]` : `[${mutPreview || '"E22G"'}]`;
  return [
    `from thermoidp import ${presetId ? 'PRESETS, ' : ''}score_mutations`,
    ``,
    `seq = ${seqExpr}`,
    `results = score_mutations(seq, ${mutList}${modeArg}${offsetArg})`,
  ].join('\n');
}
