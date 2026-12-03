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

export interface ParseFusionTableOptions {
  scoreColumn?: string;
}

export interface ParsedFusionTable {
  rows: ParsedFusionRow[];
  hasPlddt: boolean;
  plmColumnName: string;
  candidateScoreColumns: string[];
  selectedScoreColumn?: string;
  errors: string[];
}

export function parseFusionTable(
  rawText: string,
  options?: ParseFusionTableOptions | string,
): ParsedFusionTable {
  const requestedScoreColumn =
    typeof options === 'string'
      ? options.trim()
      : typeof options?.scoreColumn === 'string'
        ? options.scoreColumn.trim()
        : '';

  const lines = rawText
    .split(/\r?\n/)
    .map((ln) => ln.trim())
    .filter((ln) => ln.length > 0);

  if (lines.length === 0) {
    return {
      rows: [],
      hasPlddt: false,
      plmColumnName: 'plm_score',
      candidateScoreColumns: [],
      selectedScoreColumn: undefined,
      errors: [],
    };
  }

  const delim = lines[0].includes('\t') ? '\t' : ',';
  const splitLine = (ln: string) => ln.split(delim).map((c) => c.trim().replace(/^"|"$/g, ''));
  const firstCols = splitLine(lines[0]);
  const expectedCols = firstCols.length;

  let mutIdx = 0;
  let plmIdx = 1;
  let plddtIdx = -1;
  let plmColumnName = 'plm_score';
  let candidateScoreColumns: string[] = [];
  let selectedScoreColumn: string | undefined = undefined;
  let startRow = 0;

  if (expectedCols < 2) {
    return {
      rows: [],
      hasPlddt: false,
      plmColumnName,
      candidateScoreColumns: [],
      selectedScoreColumn: undefined,
      errors: [`Row 1: expected at least 2 columns (mutant, AI score), found ${expectedCols}.`],
    };
  }

  // Detect header row vs headerless data row.
  // A row is treated as headerless data iff column 0 is a valid mutation token OR any cell in row 0 is purely numeric
  // (e.g. a numeric ID column like "1,WT,60" or "1,60" is never treated as a header row).
  const mutantTokenRe = /^(?:WT|[A-Za-z]-?\d+[A-Za-z](?:[:+][A-Za-z]-?\d+[A-Za-z])*)$/i;
  const isNumericCell = (s: string) => s !== '' && Number.isFinite(Number(s));
  const firstLooksLikeMutant = firstCols.length >= 1 && mutantTokenRe.test(firstCols[0].trim());
  const firstHasNumeric = firstCols.some((c) => isNumericCell(c.trim()));

  const normalizeHeader = (c: string) =>
    c
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');

  // Split headers on both non-alphanumeric separators AND camelCase boundaries while keeping
  // known single-word model/structure names intact (e.g. ProteinMPNN -> ['proteinmpnn'],
  // ProteinMPNNRank -> ['proteinmpnn', 'rank'], AlphaFold_pLDDT -> ['alphafold', 'plddt'],
  // esm2Coverage -> ['esm2', 'coverage']).
  const tokenizeHeader = (raw: string): string[] => {
    const preserved = raw
      .trim()
      .replace(/alphafold[23]?/gi, (m) => ` ${m.toLowerCase()} `)
      .replace(/esmfold/gi, ' esmfold ')
      .replace(/colabfold/gi, ' colabfold ')
      .replace(/openfold/gi, ' openfold ')
      .replace(/proteinmpnn/gi, ' proteinmpnn ')
      .replace(/alphamissense/gi, ' alphamissense ')
      .replace(/evmutation/gi, ' evmutation ')
      .replace(/trancepteve/gi, ' trancepteve ')
      .replace(/tranception/gi, ' tranception ')
      .replace(/saprot/gi, ' saprot ')
      .replace(/prosst/gi, ' prosst ')
      .replace(/protssn/gi, ' protssn ')
      .replace(/venusrem/gi, ' venusrem ')
      .replace(/vespag/gi, ' vespag ')
      .replace(/(^|[^a-z0-9])b_?factor(?=$|[^a-z0-9])/gi, '$1 bfactor ')
      .replace(/plddt/gi, ' plddt ')
      .replace(/iptm/gi, ' iptm ')
      .replace(/pvalue/gi, ' pvalue ')
      .replace(/qvalue/gi, ' qvalue ')
      .replace(/dms_?score/gi, ' dms score ');
    const camelSplit = preserved
      .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2');
    return camelSplit
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
  };

  const hasBigram = (tokens: string[], bigramSet: Set<string>): boolean => {
    for (let i = 0; i + 1 < tokens.length; i++) {
      if (bigramSet.has(`${tokens[i]}_${tokens[i + 1]}`)) return true;
    }
    return false;
  };

  const MUTANT_HEADERS = new Set([
    'mutant',
    'mutation',
    'variant',
    'mut',
    'substitution',
    'substitutions',
    'variant_id',
    'mutant_id',
    'mutation_id',
    'variant_name',
    'mutant_name',
    'mutation_name',
  ]);

  // Experimental ground-truth / assay outcome columns MUST NEVER be treated as AI prediction scores.
  const EXPERIMENTAL_OUTCOME_EXACT_HEADERS = new Set([
    'dms_score',
    'dms_score_bin',
    'dms',
    'dms_bin',
    'dms_fitness',
    'experimental',
    'exp',
    'exp_score',
    'experimental_score',
    'measured',
    'measured_score',
    'ground_truth',
    'truth',
    'true',
    'true_score',
    'label',
    'labels',
    'y_true',
    'ytrue',
    'outcome',
    'outcomes',
    'assay',
    'assay_score',
    'assay_fitness',
    'phenotype',
    'activity',
    'stability',
    'ddg',
    'delta_delta_g',
    'dg',
    'tm',
    'observed',
    'observed_score',
    'obs',
    'target',
    'targets',
    'fitness_exp',
    'exp_fitness',
    'experimental_fitness',
    'measured_fitness',
    'observed_fitness',
    'true_fitness',
    'enrichment',
    'enrichment_score',
    'toxicity',
    'viability',
    'growth',
    'expression',
    'binding',
    'solubility',
    'functional_score',
    'selection_score',
    'clinical_significance',
  ]);

  const EXPERIMENTAL_OUTCOME_TOKENS = new Set([
    'dms',
    'experimental',
    'exp',
    'measured',
    'truth',
    'true',
    'label',
    'labels',
    'outcome',
    'outcomes',
    'assay',
    'phenotype',
    'activity',
    'stability',
    'ddg',
    'tm',
    'observed',
    'obs',
    'target',
    'targets',
    'ytrue',
    'enrichment',
    'toxicity',
    'viability',
    'growth',
    'expression',
    'binding',
    'solubility',
    'clinical',
  ]);

  const EXPERIMENTAL_OUTCOME_BIGRAMS = new Set([
    'dms_score',
    'exp_score',
    'assay_score',
    'ground_truth',
    'y_true',
    'fitness_exp',
    'exp_fitness',
    'delta_g',
  ]);

  // Metadata / QC / identifier / uncertainty / diagnostic / non-prediction tokens that disqualify
  // ANY header (including compound headers such as ESMC_uncertainty, esm2_coverage, esmc_rank,
  // ESM2_entropy, ESM2_perplexity, ESM2_neff, esm2_std, esm2_pvalue, etc.).
  const METADATA_TOKENS = new Set([
    'uncertainty',
    'uncert',
    'unc',
    'entropy',
    'perplexity',
    'ppl',
    'sigma',
    'ci',
    'lower',
    'upper',
    'margin',
    'width',
    'interval',
    'noise',
    'calibration',
    'calib',
    'temperature',
    'temp',
    'loss',
    'pae',
    'ptm',
    'iptm',
    'rmsd',
    'tmscore',
    'sasa',
    'rsa',
    'asa',
    'bfactor',
    'neff',
    'eff',
    'weight',
    'weights',
    'flag',
    'status',
    'pass',
    'valid',
    'missing',
    'quality',
    'qc',
    'pct',
    'percentile',
    'quantile',
    'runtime',
    'time',
    'ms',
    'sec',
    'seconds',
    'memory',
    'mem',
    'token',
    'tokens',
    'length',
    'len',
    'coverage',
    'cov',
    'depth',
    'read',
    'reads',
    'count',
    'counts',
    'rank',
    'ranks',
    'std',
    'stdev',
    'stddev',
    'sd',
    'se',
    'sem',
    'stderr',
    'error',
    'err',
    'var',
    'variance',
    'pvalue',
    'pval',
    'fdr',
    'qvalue',
    'qval',
    'plddt',
    'confidence',
    'conf',
    'id',
    'ids',
    'idx',
    'index',
    'indices',
    'pos',
    'position',
    'positions',
    'residue',
    'residues',
    'res',
    'nmut',
    'nummut',
    'hamming',
    'distance',
    'dist',
    'wt',
    'wildtype',
    'mut',
    'mutant',
    'mutants',
    'mutation',
    'mutations',
    'variant',
    'variants',
    'seq',
    'sequence',
    'sequences',
    'aa',
    'uniprot',
    'gene',
    'protein',
    'name',
    'names',
    'bin',
    'bins',
    'binary',
    'class',
    'classes',
    'label',
    'labels',
    'split',
    'splits',
    'fold',
    'folds',
    'replicate',
    'replicates',
    'rep',
    'reps',
    'site',
    'sites',
    'chain',
    'chains',
    'offset',
    'msa',
    'note',
    'notes',
    'comment',
    'comments',
    'source',
    'dataset',
    'batch',
    'group',
    'cluster',
    'tier',
    'category',
    'accession',
    'entry',
    'taxon',
    'species',
    'organism',
    'version',
    'checksum',
    'hash',
    'timestamp',
  ]);

  const METADATA_BIGRAMS = new Set([
    'n_mut',
    'num_mut',
    'score_bin',
    'p_value',
    'p_val',
    'q_value',
    'q_val',
    'wild_type',
    'std_dev',
    'std_err',
    'b_factor',
    'ci_low',
    'ci_high',
    'tm_score',
  ]);

  // Tokens that explicitly disqualify a column from being matched as per-residue pLDDT / confidence.
  const PLDDT_REJECT_TOKENS = new Set([
    'pae',
    'ptm',
    'iptm',
    'rmsd',
    'tm',
    'tmscore',
    'distance',
    'dist',
    'error',
    'err',
    'uncertainty',
    'uncert',
    'unc',
    'std',
    'stdev',
    'stddev',
    'sd',
    'se',
    'sem',
    'stderr',
    'var',
    'variance',
    'entropy',
    'perplexity',
    'ppl',
    'rank',
    'ranks',
    'coverage',
    'cov',
    'depth',
    'sigma',
    'ci',
    'lower',
    'upper',
    'margin',
    'width',
    'interval',
    'noise',
    'loss',
    'pvalue',
    'pval',
    'fdr',
    'qvalue',
    'qval',
    'count',
    'counts',
    'reads',
    'bin',
    'binary',
    'class',
    'label',
    'flag',
    'status',
    'dms',
    'ddg',
  ]);

  const PLDDT_REJECT_BIGRAMS = new Set([
    'tm_score',
    'std_dev',
    'std_err',
    'p_value',
    'p_val',
    'q_value',
    'q_val',
    'ci_low',
    'ci_high',
    'score_bin',
  ]);

  // Strict allowlist of qualifiers permitted alongside an explicit "plddt" token.
  const PLDDT_QUALIFIER_TOKENS = new Set([
    'af',
    'af2',
    'af3',
    'alphafold',
    'alphafold2',
    'alphafold3',
    'colabfold',
    'esmfold',
    'openfold',
    'mean',
    'avg',
    'average',
    'median',
    'site',
    'residue',
    'res',
    'local',
    'per',
    'structure',
    'structural',
    'model',
    'score',
    'bfactor',
    'pred',
    'predicted',
    'wt',
    'mutant',
    'mutation',
    'variant',
  ]);

  // Strict allowlist of qualifiers permitted alongside an explicit "confidence" token.
  const CONFIDENCE_QUALIFIER_TOKENS = new Set([
    'af',
    'af2',
    'af3',
    'alphafold',
    'alphafold2',
    'alphafold3',
    'colabfold',
    'esmfold',
    'openfold',
    'model',
    'local',
    'residue',
    'res',
    'site',
    'per',
    'structure',
    'structural',
    'mean',
    'avg',
    'average',
    'score',
  ]);

  // Generic (non-model-family) exact AI prediction score headers.
  const AI_SCORE_EXACT_HEADERS = new Set([
    'ai',
    'ai_score',
    'score',
    'scores',
    'fitness',
    'fitness_score',
    'llr',
    'log_likelihood',
    'log_likelihood_ratio',
    'delta_ll',
    'delta_llr',
    'dllr',
    'plm',
    'plm_score',
    'zero_shot',
    'zero_shot_score',
    'zs_score',
    'prediction',
    'pred',
    'pred_score',
    'predicted_score',
    'predicted_fitness',
    'model_score',
    'model_pred',
    'model_prediction',
    'am_score',
    'am_pathogenicity',
  ]);

  // Multi-token recognized AI model family prefixes (checked longest-first on separator tokens).
  const AI_MODEL_MULTI_PREFIXES: readonly (readonly string[])[] = [
    ['msa', 'transformer'],
    ['sa', 'prot'],
    ['protein', 'mpnn'],
    ['alpha', 'missense'],
    ['esm', 'if1'],
    ['esm', 'if'],
    ['esm', '1b'],
    ['esm', '1v'],
    ['esm', '2'],
    ['esm', 'c'],
    ['progen', '2'],
  ];

  // Single-token recognized AI model family prefixes.
  const AI_MODEL_FAMILY_TOKENS = new Set([
    'esm',
    'esm1b',
    'esm1v',
    'esm2',
    'esmc',
    'esmif',
    'esmif1',
    'gemme',
    'prosst',
    'vespa',
    'vespag',
    'venusrem',
    'proteinmpnn',
    'mpnn',
    'tranception',
    'trancepteve',
    'saprot',
    'eve',
    'evmutation',
    'carp',
    'protssn',
    'kermut',
    'poet',
    'amplify',
    'ankh',
    'progen',
    'progen2',
    'rita',
    'alphamissense',
  ]);

  // Generic multi-token AI score prefixes that may optionally be qualified by model/variant/score tokens.
  const AI_GENERIC_MULTI_PREFIXES: readonly (readonly string[])[] = [
    ['ai', 'score'],
    ['plm', 'score'],
    ['model', 'score'],
    ['zero', 'shot'],
    ['log', 'likelihood'],
    ['delta', 'll'],
    ['delta', 'llr'],
  ];

  // Strict positive grammar (i): recognized model size / variant / version / aggregation tokens.
  const AI_MODEL_VARIANT_TOKENS = new Set([
    '8m',
    '35m',
    '38m',
    '76m',
    '120m',
    '150m',
    '200m',
    '300m',
    '350m',
    '600k',
    '600m',
    '640m',
    '650m',
    '1b',
    '3b',
    '6b',
    '15b',
    '20',
    '128',
    '512',
    '1024',
    '2048',
    '4096',
    't6',
    't12',
    't30',
    't33',
    't36',
    't48',
    'ur50d',
    'af2',
    'pdb',
    '3di',
    'oas',
    'bfd90',
    'retrieval',
    'v1',
    'v2',
    'v3',
    'v4',
    '1',
    '2',
    '3',
    '4',
    '5',
    'tiny',
    'small',
    'medium',
    'base',
    'large',
    'xl',
    'xlarge',
    'xxl',
    's',
    'm',
    'l',
    'single',
    'paired',
    'zeroshot',
    'masked',
    'pseudo',
    'marginal',
    'marginals',
    'ensemble',
    'mean',
    'avg',
    'sum',
  ]);

  // Strict positive grammar (ii): explicit prediction-score suffix tokens.
  const AI_SCORE_SUFFIX_TOKENS = new Set([
    'score',
    'scores',
    'pred',
    'prediction',
    'predictions',
    'predicted',
    'llr',
    'll',
    'dllr',
    'loglikelihood',
    'likelihood',
    'fitness',
    'effect',
    'logit',
    'logits',
    'prob',
    'probability',
    'zscore',
    'z',
    'pathogenicity',
  ]);

  const AI_ALLOWED_TRIGRAMS = new Set(['log_likelihood_ratio']);

  const AI_ALLOWED_BIGRAMS = new Set([
    'delta_ll',
    'delta_llr',
    'log_likelihood',
    'ai_score',
    'plm_score',
    'model_score',
    'z_score',
    'zero_shot',
    'wt_marginal',
    'masked_marginal',
    'no_retrieval',
  ]);

  const ACCEPTED_AI_HEADERS_HINT =
    'ai_score, score, plm_score, llr, esm2, esmc, gemme, prosst, vespag, venusrem, prediction';

  const isMutantHeader = (norm: string) => MUTANT_HEADERS.has(norm);

  const hasPlddtRejectToken = (raw: string, norm: string): boolean => {
    if (!norm) return true;
    const sepTokens = norm.split('_').filter(Boolean);
    const camelTokens = tokenizeHeader(raw);
    if (
      sepTokens.some((tok) => PLDDT_REJECT_TOKENS.has(tok)) ||
      camelTokens.some((tok) => PLDDT_REJECT_TOKENS.has(tok))
    ) {
      return true;
    }
    return (
      hasBigram(sepTokens, PLDDT_REJECT_BIGRAMS) ||
      hasBigram(camelTokens, PLDDT_REJECT_BIGRAMS)
    );
  };

  // Tier 1 (highest priority): explicit per-residue pLDDT header.
  // NEVER matches bare "alphafold" / "af" / "af2" or PAE/pTM/ipTM/RMSD/TM-score/error/uncertainty metrics.
  const isStrictPlddtHeader = (raw: string, norm: string): boolean => {
    if (!norm || hasPlddtRejectToken(raw, norm)) return false;
    const tokens = tokenizeHeader(raw);
    if (!tokens.includes('plddt')) return false;
    return tokens.every((tok) => tok === 'plddt' || PLDDT_QUALIFIER_TOKENS.has(tok));
  };

  // Tier 2 (used only when no explicit pLDDT header is present): explicit local/AF confidence header.
  const isExplicitConfidenceHeader = (raw: string, norm: string): boolean => {
    if (!norm || hasPlddtRejectToken(raw, norm)) return false;
    const tokens = tokenizeHeader(raw);
    if (!tokens.includes('confidence')) return false;
    return tokens.every((tok) => tok === 'confidence' || CONFIDENCE_QUALIFIER_TOKENS.has(tok));
  };

  const isPlddtHeader = (raw: string, norm: string): boolean =>
    isStrictPlddtHeader(raw, norm) || isExplicitConfidenceHeader(raw, norm);

  const isExperimentalOutcomeHeader = (raw: string, norm: string): boolean => {
    if (!norm) return false;
    if (EXPERIMENTAL_OUTCOME_EXACT_HEADERS.has(norm)) return true;
    const sepTokens = norm.split('_').filter(Boolean);
    const camelTokens = tokenizeHeader(raw);
    if (
      sepTokens.some((tok) => EXPERIMENTAL_OUTCOME_TOKENS.has(tok)) ||
      camelTokens.some((tok) => EXPERIMENTAL_OUTCOME_TOKENS.has(tok))
    ) {
      return true;
    }
    return (
      hasBigram(sepTokens, EXPERIMENTAL_OUTCOME_BIGRAMS) ||
      hasBigram(camelTokens, EXPERIMENTAL_OUTCOME_BIGRAMS)
    );
  };

  const hasDisqualifyingMetaToken = (tokens: string[]): boolean => {
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      // Permit "wt" strictly as part of the "wt_marginal" scoring mode and "msa" strictly as "msa_transformer".
      if (tok === 'wt' && i + 1 < tokens.length && tokens[i + 1] === 'marginal') continue;
      if (tok === 'msa' && i === 0 && i + 1 < tokens.length && tokens[1] === 'transformer') continue;
      if (METADATA_TOKENS.has(tok)) return true;
    }
    return false;
  };

  const hasMetadataToken = (raw: string, norm: string): boolean => {
    if (!norm) return false;
    const sepTokens = norm.split('_').filter(Boolean);
    const camelTokens = tokenizeHeader(raw);
    if (hasDisqualifyingMetaToken(sepTokens) || hasDisqualifyingMetaToken(camelTokens)) {
      return true;
    }
    return (
      hasBigram(sepTokens, METADATA_BIGRAMS) || hasBigram(camelTokens, METADATA_BIGRAMS)
    );
  };

  const hasOnlyAllowedAiSuffixTokens = (
    tokens: string[],
    allowNestedModelFamily: boolean,
  ): boolean => {
    let idx = 0;
    while (idx < tokens.length) {
      if (
        idx + 2 < tokens.length &&
        AI_ALLOWED_TRIGRAMS.has(`${tokens[idx]}_${tokens[idx + 1]}_${tokens[idx + 2]}`)
      ) {
        idx += 3;
        continue;
      }
      if (
        idx + 1 < tokens.length &&
        AI_ALLOWED_BIGRAMS.has(`${tokens[idx]}_${tokens[idx + 1]}`)
      ) {
        idx += 2;
        continue;
      }
      if (allowNestedModelFamily) {
        let matchedMulti = false;
        for (const prefix of AI_MODEL_MULTI_PREFIXES) {
          if (
            idx + prefix.length <= tokens.length &&
            prefix.every((p, j) => tokens[idx + j] === p)
          ) {
            idx += prefix.length;
            matchedMulti = true;
            break;
          }
        }
        if (matchedMulti) continue;
        if (AI_MODEL_FAMILY_TOKENS.has(tokens[idx])) {
          idx += 1;
          continue;
        }
      }
      if (
        AI_MODEL_VARIANT_TOKENS.has(tokens[idx]) ||
        AI_SCORE_SUFFIX_TOKENS.has(tokens[idx])
      ) {
        idx += 1;
        continue;
      }
      return false;
    }
    return true;
  };

  const isAiScoreHeader = (raw: string, norm: string): boolean => {
    if (!norm || isMutantHeader(norm) || isPlddtHeader(raw, norm)) return false;
    if (isExperimentalOutcomeHeader(raw, norm)) return false;
    if (hasMetadataToken(raw, norm)) return false;
    if (AI_SCORE_EXACT_HEADERS.has(norm)) return true;

    const sepTokens = norm.split('_').filter(Boolean);
    if (sepTokens.length === 0) return false;

    for (const prefix of AI_MODEL_MULTI_PREFIXES) {
      if (
        sepTokens.length >= prefix.length &&
        prefix.every((p, j) => sepTokens[j] === p)
      ) {
        return hasOnlyAllowedAiSuffixTokens(sepTokens.slice(prefix.length), false);
      }
    }

    if (AI_MODEL_FAMILY_TOKENS.has(sepTokens[0])) {
      return hasOnlyAllowedAiSuffixTokens(sepTokens.slice(1), false);
    }

    for (const prefix of AI_GENERIC_MULTI_PREFIXES) {
      if (
        sepTokens.length >= prefix.length &&
        prefix.every((p, j) => sepTokens[j] === p)
      ) {
        return hasOnlyAllowedAiSuffixTokens(sepTokens.slice(prefix.length), true);
      }
    }

    return false;
  };

  let isHeadered = false;
  if (!firstHasNumeric && !firstLooksLikeMutant) {
    isHeadered = true;
    startRow = 1;
    const normalized = firstCols.map(normalizeHeader);

    // Prioritize explicit per-residue pLDDT headers over generic/AF confidence headers.
    let plddtCand = firstCols.findIndex((raw, i) => isStrictPlddtHeader(raw, normalized[i]));
    if (plddtCand < 0) {
      plddtCand = firstCols.findIndex((raw, i) => isExplicitConfidenceHeader(raw, normalized[i]));
    }
    if (plddtCand >= 0) plddtIdx = plddtCand;

    const mCand = normalized.findIndex((c, i) => i !== plddtIdx && isMutantHeader(c));

    const aiCandIndices: number[] = [];
    for (let i = 0; i < firstCols.length; i++) {
      if (i === mCand || i === plddtIdx) continue;
      if (isAiScoreHeader(firstCols[i], normalized[i])) {
        aiCandIndices.push(i);
      }
    }
    candidateScoreColumns = aiCandIndices.map((i) => firstCols[i]);

    const excludedOutcomeCols: string[] = [];
    const excludedMetaCols: string[] = [];
    const unrecognizedCols: string[] = [];
    for (let i = 0; i < firstCols.length; i++) {
      if (i === mCand || i === plddtIdx || aiCandIndices.includes(i)) continue;
      const rawCol = firstCols[i].trim();
      if (!rawCol) continue;
      if (isExperimentalOutcomeHeader(rawCol, normalized[i])) {
        excludedOutcomeCols.push(rawCol);
      } else if (hasMetadataToken(rawCol, normalized[i])) {
        excludedMetaCols.push(rawCol);
      } else {
        unrecognizedCols.push(rawCol);
      }
    }
    const allOtherCols = [...excludedOutcomeCols, ...excludedMetaCols, ...unrecognizedCols];

    if (mCand < 0 && aiCandIndices.length === 0) {
      const note =
        allOtherCols.length > 0
          ? ` Non-qualifying/unrecognized column(s): ${allOtherCols.map((u) => `"${u}"`).join(', ')}.`
          : '';
      return {
        rows: [],
        hasPlddt: false,
        plmColumnName,
        candidateScoreColumns: [],
        selectedScoreColumn: undefined,
        errors: [
          `Header is missing a recognized mutation column (e.g. "mutant", "mutation", "variant") and a distinct numeric AI score column (accepted headers: ${ACCEPTED_AI_HEADERS_HINT}).${note}`,
        ],
      };
    }

    if (mCand < 0) {
      const note =
        allOtherCols.length > 0
          ? ` Column(s) ${allOtherCols.map((u) => `"${u}"`).join(', ')} cannot be assumed to be mutation labels.`
          : '';
      return {
        rows: [],
        hasPlddt: false,
        plmColumnName,
        candidateScoreColumns,
        selectedScoreColumn: undefined,
        errors: [
          `Header is missing a recognized mutation column (expected e.g. "mutant", "mutation", or "variant").${note}`,
        ],
      };
    }

    mutIdx = mCand;

    if (aiCandIndices.length === 0) {
      if (excludedOutcomeCols.length > 0 || excludedMetaCols.length > 0) {
        const parts: string[] = [];
        if (excludedOutcomeCols.length > 0) {
          parts.push(
            `experimental outcome/label column(s) ${excludedOutcomeCols.map((u) => `"${u}"`).join(', ')}`,
          );
        }
        if (excludedMetaCols.length > 0) {
          parts.push(
            `metadata/non-prediction column(s) ${excludedMetaCols.map((u) => `"${u}"`).join(', ')}`,
          );
        }
        if (unrecognizedCols.length > 0) {
          parts.push(`unrecognized column(s) ${unrecognizedCols.map((u) => `"${u}"`).join(', ')}`);
        }
        return {
          rows: [],
          hasPlddt: false,
          plmColumnName,
          candidateScoreColumns: [],
          selectedScoreColumn: undefined,
          errors: [
            `No qualifying AI prediction column found — ${parts.join(' and ')} cannot be used as AI predictions. Provide or rename a model prediction column (e.g. ${ACCEPTED_AI_HEADERS_HINT}).`,
          ],
        };
      }
      if (unrecognizedCols.length > 0) {
        return {
          rows: [],
          hasPlddt: false,
          plmColumnName,
          candidateScoreColumns: [],
          selectedScoreColumn: undefined,
          errors: [
            `Header has no recognized AI score column — unrecognized column(s) ${unrecognizedCols.map((u) => `"${u}"`).join(', ')} will not be interpreted as AI scores. Rename your AI score column to a recognized header (e.g. ${ACCEPTED_AI_HEADERS_HINT}).`,
          ],
        };
      }
      return {
        rows: [],
        hasPlddt: false,
        plmColumnName,
        candidateScoreColumns: [],
        selectedScoreColumn: undefined,
        errors: [
          `Header is missing a distinct numeric AI score column separate from mutant and pLDDT/confidence columns (expected e.g. "mutant, ai_score" or "mutant, ai_score, plddt"; accepted AI score headers: ${ACCEPTED_AI_HEADERS_HINT}).`,
        ],
      };
    }

    // Require explicit column selection when >= 2 qualifying AI score columns exist.
    if (aiCandIndices.length >= 2 && !requestedScoreColumn) {
      return {
        rows: [],
        hasPlddt: false,
        plmColumnName,
        candidateScoreColumns,
        selectedScoreColumn: undefined,
        errors: [
          `Multiple AI prediction columns detected (${candidateScoreColumns.map((c) => `"${c}"`).join(', ')}). Select one AI score column to run fusion.`,
        ],
      };
    }

    let chosenIdx = aiCandIndices[0];
    if (requestedScoreColumn) {
      let matches = aiCandIndices.filter((i) => firstCols[i] === requestedScoreColumn);
      if (matches.length === 0) {
        const reqLower = requestedScoreColumn.toLowerCase();
        matches = aiCandIndices.filter((i) => firstCols[i].toLowerCase() === reqLower);
      }
      if (matches.length === 0) {
        return {
          rows: [],
          hasPlddt: false,
          plmColumnName,
          candidateScoreColumns,
          selectedScoreColumn: undefined,
          errors: [
            `Selected AI score column "${requestedScoreColumn}" is not a qualifying AI prediction column in this table (available: ${candidateScoreColumns.map((c) => `"${c}"`).join(', ')}).`,
          ],
        };
      }
      if (matches.length > 1) {
        return {
          rows: [],
          hasPlddt: false,
          plmColumnName,
          candidateScoreColumns,
          selectedScoreColumn: undefined,
          errors: [
            `Duplicate AI prediction column name "${requestedScoreColumn}" is ambiguous. Give each AI prediction column a unique header.`,
          ],
        };
      }
      chosenIdx = matches[0];
    }

    plmIdx = chosenIdx;
    plmColumnName = firstCols[chosenIdx];
    selectedScoreColumn = firstCols[chosenIdx];
  } else {
    if (expectedCols > 3) {
      return {
        rows: [],
        hasPlddt: false,
        plmColumnName,
        candidateScoreColumns: [],
        selectedScoreColumn: undefined,
        errors: [
          `Row 1: headerless tables support only 2 columns (mutant, ai_score) or 3 columns (mutant, ai_score, plddt), found ${expectedCols}. Add a header row so ThermoIDP can identify each column.`,
        ],
      };
    }
    if (expectedCols === 3) {
      plddtIdx = 2;
    }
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
    return {
      rows: [],
      hasPlddt: false,
      plmColumnName,
      candidateScoreColumns,
      selectedScoreColumn,
      errors: widthErrors,
    };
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
    if (isNumericCell(mutant)) {
      errors.push(
        `Row ${r + 1}: column ${mutIdx + 1} ("${mutant}") is numeric rather than a mutation label (e.g. "WT", "E22G", or "E22G:D23N"). If your table includes an ID column, add column headers (e.g. "id, mutant, ai_score, plddt") or remove the ID column.`,
      );
      continue;
    }
    if (!isHeadered && !mutantTokenRe.test(mutant)) {
      errors.push(
        `Row ${r + 1}: "${mutant}" is not a valid mutation label (expected e.g. "WT", "E22G", or "E22G:D23N"). Add a header row if row 1 contains column names.`,
      );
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

  return {
    rows,
    hasPlddt: sawAnyPlddt,
    plmColumnName,
    candidateScoreColumns,
    selectedScoreColumn,
    errors,
  };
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
