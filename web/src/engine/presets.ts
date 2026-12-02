/**
 * Built-in protein presets and verified ProteinGym v1.3 benchmark tables (Rev 2).
 * All benchmark metrics verified against ProteinGym v1.3 (217 assays, 2,465,767 variants)
 * and Zenodo DOI 10.5281/zenodo.24708774.
 */

export interface QuickMutationPanel {
  label: string;
  mutations: string;
}

export interface RegionAnnotation {
  label: string;
  startPos: number;
  endPos: number;
  highlight?: boolean;
}

export interface HeatmapBracket {
  label: string;
  startCol: number; // 0-based inclusive
  endCol: number;   // 0-based inclusive
  color?: string;
}

export interface PresetOption {
  id: 'A4_HUMAN' | 'TADBP_HUMAN' | 'SYUA_HUMAN';
  name: string;
  shortLabel: string;
  cardMeta: string;
  dmsId: string;
  sequence: string;
  offset: number;
  uniprotStart: number;
  domainRange: string;
  af2MeanPlddt: number;
  af2FracDisordered: string;
  defaultMutations: string;
  defaultHeatmapMutant: string;
  quickPanels: QuickMutationPanel[];
  mutationContexts: Record<string, { subtitle: string; explanation: string; shortExplanation: string }>;
  regions: RegionAnnotation[];
  heatmapBrackets: HeatmapBracket[];
  positionTicks: number[];
  assayPolarity: 1 | -1;
  nVariants: number;
  zsAdditiveRho: number;
  zs3MacroCgRho: number;
  polarityNote?: string;
  demoFusionCsv: string;
}

export const HEATMAP_AA_ORDER = 'WFYILVMCAGTSNQHKRDEP';

export const HEATMAP_AA_GROUPS = [
  {
    label: 'Water-repelling',
    sublabel: 'Often increases clumping',
    startRow: 0,
    endRow: 7, // W F Y I L V M C
    color: '#A63923',
  },
  {
    label: 'Neutral / polar',
    sublabel: 'Mild or context-dependent',
    startRow: 8,
    endRow: 13, // A G T S N Q
    color: '#47505E',
  },
  {
    label: 'Charged & proline',
    sublabel: 'Usually blocks clumping',
    startRow: 14,
    endRow: 19, // H K R D E P
    color: '#2457C5',
  },
];

export const PRESETS: Record<PresetOption['id'], PresetOption> = {
  A4_HUMAN: {
    id: 'A4_HUMAN',
    name: 'Amyloid-β42',
    shortLabel: 'Aβ42',
    cardMeta: "Linked to Alzheimer's plaques",
    dmsId: 'A4_HUMAN_Seuma_2022',
    sequence: 'DAEFRHDSGYEVHHQKLVFFAEDVGSNKGAIIGLMVGGVVIA',
    offset: 1,
    uniprotStart: 672,
    domainRange: '672–713',
    af2MeanPlddt: 46.4,
    af2FracDisordered: '78.6% < 70',
    defaultMutations: 'E22G, D23N, K16A, F19P, I31D',
    defaultHeatmapMutant: 'E22G',
    quickPanels: [
      { label: "Alzheimer's examples", mutations: 'E22G, D23N, E22Q, K16A, A21G, F19P, I31D' },
      { label: 'Clump-blockers', mutations: 'F19P, F20P, I31D, I31P, I32P, L34D, V40D' },
    ],
    mutationContexts: {
      E22G: {
        subtitle: "Arctic · early Alzheimer's",
        explanation: 'Removes a negative charge that kept strands apart',
        shortExplanation: 'Removes a protective charge',
      },
      D23N: {
        subtitle: "Iowa · early Alzheimer's",
        explanation: 'Neutralizes a protective guardrail near the core',
        shortExplanation: 'Neutralizes core guardrail',
      },
      E22Q: {
        subtitle: "Dutch · early Alzheimer's",
        explanation: 'Neutralizes negative charge at position 22',
        shortExplanation: 'Neutralizes negative charge',
      },
      E22K: {
        subtitle: "Italian · early Alzheimer's",
        explanation: 'Flips negative charge to positive at position 22',
        shortExplanation: 'Flips charge at site 22',
      },
      K16A: {
        subtitle: 'Gatekeeper removal',
        explanation: 'Replaces a charged guard with a neutral letter',
        shortExplanation: 'Removes charged guard',
      },
      A21G: {
        subtitle: "Flemish · early Alzheimer's",
        explanation: 'Slightly loosens local hydrophobic packing',
        shortExplanation: 'Loosens local packing',
      },
      F19P: {
        subtitle: 'Structure breaker',
        explanation: 'Adds a proline kink that disrupts flat sheets',
        shortExplanation: 'Proline kink breaks sheets',
      },
      F20P: {
        subtitle: 'Structure breaker',
        explanation: 'Adds a proline kink inside the sticky KLVFF patch',
        shortExplanation: 'Proline kink in sticky patch',
      },
      I31D: {
        subtitle: 'Core charge insertion',
        explanation: 'Places a water-loving charge inside sticky core',
        shortExplanation: 'Adds water-loving charge',
      },
      I31P: {
        subtitle: 'Core sheet breaker',
        explanation: 'Inserts a rigid proline bend into the clumping core',
        shortExplanation: 'Proline bends core sheet',
      },
      I32P: {
        subtitle: 'Core sheet breaker',
        explanation: 'Inserts a rigid proline bend into the clumping core',
        shortExplanation: 'Proline bends core sheet',
      },
      'E22G:D23N': {
        subtitle: 'Double charge removal',
        explanation: 'Eliminates both adjacent negative guardrails at 22–23',
        shortExplanation: 'Removes both charges at 22–23',
      },
    },
    regions: [
      { label: '1–16 · Water-friendly tail', startPos: 1, endPos: 16 },
      { label: '17–21 · Sticky middle patch', startPos: 17, endPos: 21, highlight: true },
      { label: "22–23 · Familial Alzheimer's sites", startPos: 22, endPos: 23 },
      { label: '29–42 · Primary clumping core', startPos: 29, endPos: 42, highlight: true },
    ],
    heatmapBrackets: [
      { label: 'Water-friendly start', startCol: 0, endCol: 15, color: '#646E7D' },
      { label: 'Sticky patch', startCol: 16, endCol: 20, color: '#A63923' },
      { label: 'E22/D23', startCol: 21, endCol: 22, color: '#A63923' },
      { label: 'Main clumping core (29–42)', startCol: 28, endCol: 41, color: '#A63923' },
    ],
    positionTicks: [1, 10, 17, 22, 29, 42],
    assayPolarity: 1,
    nVariants: 14811,
    zsAdditiveRho: 0.4055,
    zs3MacroCgRho: 0.4747,
    demoFusionCsv: [
      '# Example CSV columns (AlphaFold confidence is optional)',
      'mutation, ai_score, alphafold_confidence',
      'E22G, 0.41, 41.2',
      'D23N, 0.58, 42.8',
      'K16A, 0.08, 45.1',
      'F19P, -0.72, 48.5',
      'I31D, -1.85, 53.6',
    ].join('\n'),
  },
  TADBP_HUMAN: {
    id: 'TADBP_HUMAN',
    name: 'TDP-43',
    shortLabel: 'TDP-43',
    cardMeta: 'Linked to ALS & dementia',
    dmsId: 'TADBP_HUMAN_Bolognesi_2019',
    sequence:
      'NRQLERSGRFGGNPGGFGNQGGFGNSRGGGAGLGNNQGSNMGGGMNFGAFSINPAMMAAAQAALQSSWGMMGMLASQQNQSGPSGNNQNQGNMQREPNQAFGSGNNSYSGSNSGAAIGWGSASNAGSGSGFNGGFGSSMDSKSSGWGM',
    offset: 267,
    uniprotStart: 267,
    domainRange: '267–414',
    af2MeanPlddt: 42.0,
    af2FracDisordered: '100% < 70',
    defaultMutations: 'A321V, M337V, G294A, Q331K, I318P',
    defaultHeatmapMutant: 'A321V',
    quickPanels: [
      { label: 'ALS examples', mutations: 'A321V, M337V, G294A, G298S, Q331K, I318P' },
      { label: 'Clump-blockers', mutations: 'I318P, M323P, A325P, Q331K, A321D, M337D' },
    ],
    mutationContexts: {
      A321V: {
        subtitle: 'ALS-linked · hydrophobic core',
        explanation: 'Adds hydrophobic bulk that reinforces core packing',
        shortExplanation: 'Reinforces core packing',
      },
      M337V: {
        subtitle: 'ALS-linked · core packing',
        explanation: 'Increases β-sheet preference in the assembly segment',
        shortExplanation: 'Boosts core sheet packing',
      },
      G294A: {
        subtitle: 'ALS-linked · glycine-rich',
        explanation: 'Reduces backbone flexibility in the glycine linker',
        shortExplanation: 'Stiffens glycine linker',
      },
      G298S: {
        subtitle: 'ALS-linked · glycine-rich',
        explanation: 'Mild polar swap in the flexible glycine region',
        shortExplanation: 'Mild linker substitution',
      },
      Q331K: {
        subtitle: 'ALS-linked · adds charge',
        explanation: 'Introduces positive charge repulsion in the core',
        shortExplanation: 'Adds repelling +1 charge',
      },
      I318P: {
        subtitle: 'Core structure breaker',
        explanation: 'Inserts a proline kink that breaks the central core',
        shortExplanation: 'Proline kink breaks core',
      },
    },
    regions: [
      { label: '267–310 · Flexible glycine linker', startPos: 267, endPos: 310 },
      { label: '311–342 · Central clumping core', startPos: 311, endPos: 342, highlight: true },
      { label: '343–414 · Polar Q/N tail', startPos: 343, endPos: 414 },
    ],
    heatmapBrackets: [
      { label: 'Glycine linker', startCol: 0, endCol: 43, color: '#646E7D' },
      { label: 'Central core (311–342)', startCol: 44, endCol: 75, color: '#A63923' },
      { label: 'Polar Q/N tail (343–414)', startCol: 76, endCol: 147, color: '#646E7D' },
    ],
    positionTicks: [267, 295, 311, 342, 378, 414],
    assayPolarity: -1,
    nVariants: 1196,
    zsAdditiveRho: -0.7145,
    zs3MacroCgRho: -0.7241,
    polarityNote:
      'TDP-43 yeast toxicity direction: In the Bolognesi (2019) yeast experiment, solid clumping actually protects cells, so higher clumping scores run opposite to toxicity (ρ = −0.715). AI blending aligns this direction automatically.',
    demoFusionCsv: [
      '# Example CSV columns (AlphaFold confidence is optional)',
      'mutation, ai_score, alphafold_confidence',
      'A321V, -0.74, 43.5',
      'M337V, -0.42, 41.8',
      'G294A, -0.18, 39.2',
      'Q331K, 0.88, 44.1',
      'I318P, 1.32, 45.0',
    ].join('\n'),
  },
  SYUA_HUMAN: {
    id: 'SYUA_HUMAN',
    name: 'α-Synuclein',
    shortLabel: 'α-Syn',
    cardMeta: "Linked to Parkinson's",
    dmsId: 'SYUA_HUMAN_Newberry_2020',
    sequence:
      'MDVYMKGLSKAKEGVVAAAEKTKQGVAEAAGKTKEGVLFVGSKTKEGVVHGVATVAEKTKEQVTNVGGAVVTGVTAVAQKTVEGAGSIAAATGYVKKDQLGKNEEGAPQEGILEDMPVDPDNEAFEMPSEEGFQDFEPEA',
    offset: 1,
    uniprotStart: 1,
    domainRange: '1–140',
    af2MeanPlddt: 71.8,
    af2FracDisordered: '33.8% < 70',
    defaultMutations: 'E46K, A53T, A30P, G51D, V70P, V71D',
    defaultHeatmapMutant: 'E46K',
    quickPanels: [
      { label: "Parkinson's examples", mutations: 'E46K, A53T, A30P, G51D, V70P, V71D' },
      { label: 'Clump-blockers', mutations: 'A30P, V66P, V70P, V71D, V74D, A76P' },
    ],
    mutationContexts: {
      E46K: {
        subtitle: "Parkinson's · membrane anchor",
        explanation: 'Replaces −1 with +1 charge, strengthening lipid binding',
        shortExplanation: 'Strengthens lipid attraction',
      },
      A53T: {
        subtitle: "Parkinson's · familial variant",
        explanation: 'Subtle polar change inside the amphipathic region',
        shortExplanation: 'Subtle polar shift',
      },
      A30P: {
        subtitle: "Parkinson's · helix breaker",
        explanation: 'Proline kink disrupts the membrane-binding helix',
        shortExplanation: 'Proline breaks membrane helix',
      },
      G51D: {
        subtitle: "Parkinson's · charge shift",
        explanation: 'Adds negative charge that opposes anionic lipids',
        shortExplanation: 'Opposes lipid binding',
      },
      V70P: {
        subtitle: 'NAC core breaker',
        explanation: 'Inserts a rigid proline kink inside the NAC clumping core',
        shortExplanation: 'Proline kink breaks NAC core',
      },
      V71D: {
        subtitle: 'Core charge insertion',
        explanation: 'Places a water-loving charge inside the hydrophobic NAC core',
        shortExplanation: 'Adds charge in NAC core',
      },
    },
    regions: [
      { label: '1–60 · Membrane-binding helix', startPos: 1, endPos: 60, highlight: true },
      { label: '61–95 · Sticky NAC core', startPos: 61, endPos: 95, highlight: true },
      { label: '96–140 · Acidic water-friendly tail', startPos: 96, endPos: 140 },
    ],
    heatmapBrackets: [
      { label: 'Membrane helix (1–60)', startCol: 0, endCol: 59, color: '#47505E' },
      { label: 'Sticky NAC core (61–95)', startCol: 60, endCol: 94, color: '#A63923' },
      { label: 'Acidic tail (96–140)', startCol: 95, endCol: 139, color: '#646E7D' },
    ],
    positionTicks: [1, 30, 61, 95, 120, 140],
    assayPolarity: 1,
    nVariants: 2497,
    zsAdditiveRho: 0.4945,
    zs3MacroCgRho: 0.5131,
    demoFusionCsv: [
      '# Example CSV columns (AlphaFold confidence is optional)',
      'mutation, ai_score, alphafold_confidence',
      'E46K, 0.34, 67.2',
      'A53T, 0.12, 68.5',
      'A30P, -0.84, 72.1',
      'V70P, -1.48, 69.4',
      'V71D, -1.55, 69.8',
    ].join('\n'),
  },
};

export interface AmyloidBarDatum {
  label: string;
  sublabel: string;
  value: number;
  barColor: string;
  valueColor: string;
  isBold?: boolean;
}

export const AMYLOID_BARS: AmyloidBarDatum[] = [
  {
    label: 'ThermoIDP + 3D sim',
    sublabel: '3-assay subset · #1 of 97',
    value: 0.5706,
    barColor: '#C84B31',
    valueColor: '#A63923',
    isBold: true,
  },
  {
    label: 'ThermoIDP default',
    sublabel: 'Sequence chemistry only',
    value: 0.5382,
    barColor: '#D6684F',
    valueColor: '#A63923',
    isBold: true,
  },
  {
    label: 'ProSST-2048',
    sublabel: 'AI + structure',
    value: 0.5247,
    barColor: '#2457C5',
    valueColor: '#2457C5',
  },
  {
    label: 'VenusREM',
    sublabel: 'AI + retrieval (#2 overall)',
    value: 0.5093,
    barColor: '#4A74CE',
    valueColor: '#2457C5',
  },
  {
    label: 'ESMC-600M',
    sublabel: '600M AI model',
    value: 0.247,
    barColor: '#A3ABB8',
    valueColor: '#47505E',
  },
  {
    label: 'ESM2-650M',
    sublabel: '650M AI model',
    value: 0.2293,
    barColor: '#B8BFCB',
    valueColor: '#47505E',
  },
];

export const UNGATED_FUSION_ROWS = [
  {
    model: 'ESMC-600M',
    before: '0.4052',
    after: '0.4159',
    gain: '+0.0107',
    sig: '(5.5σ)',
    won: '161 / 217',
    stability: '+0.041',
  },
  {
    model: 'ESM2-650M',
    before: '0.4137',
    after: '0.4239',
    gain: '+0.0101',
    sig: '(5.2σ)',
    won: '154 / 217',
    stability: '+0.039',
  },
  {
    model: 'GEMME',
    before: '0.4547',
    after: '0.4599',
    gain: '+0.0052',
    sig: '',
    won: '139 / 217',
    stability: '+0.035',
  },
];

export const GATED_FUSION_ROWS = [
  {
    model: 'VenusREM (#2*)',
    allBefore: '0.5182',
    allAfter: '0.5189',
    amyBefore: '0.509',
    amyAfter: '0.551',
    flexible: '+0.0145',
    folded: '−0.0003',
  },
  {
    model: 'ProSST-2048 (#3)',
    allBefore: '0.5069',
    allAfter: '0.5075',
    amyBefore: '0.525',
    amyAfter: '0.563',
    flexible: '+0.0119',
    folded: '−0.0003',
  },
  {
    model: 'VespaG (#16)',
    allBefore: '0.4579',
    allAfter: '0.4586',
    amyBefore: '0.273',
    amyAfter: '0.289',
    flexible: '+0.0122',
    folded: '−0.0003',
  },
  {
    model: 'GEMME (#20)',
    allBefore: '0.4547',
    allAfter: '0.4554',
    amyBefore: '0.247',
    amyAfter: '0.251',
    flexible: '+0.0059',
    folded: '+0.0001',
  },
  {
    model: 'ESM2-650M',
    allBefore: '0.4137',
    allAfter: '0.4144',
    amyBefore: '0.150',
    amyAfter: '0.140',
    flexible: '+0.0031',
    folded: '0.0000',
  },
  {
    model: 'ESMC-600M',
    allBefore: '0.4052',
    allAfter: '0.4060',
    amyBefore: '0.247',
    amyAfter: '0.260',
    flexible: '+0.0082',
    folded: '0.0000',
  },
];

export const GLOSSARY_ITEMS = [
  {
    term: 'Flexible / disordered protein',
    definition:
      'A stretch of protein that stays floppy in water instead of folding into one rigid 3D shape. Many neurodegeneration-linked proteins (Amyloid-β42, TDP-43, α-Synuclein) are flexible until they clump.',
  },
  {
    term: 'Clumping score (ΔF, kcal/mol)',
    definition:
      'The estimated energy change caused by a mutation using classic amino-acid transfer and secondary-structure scales (1978–1999). Positive values mean stronger self-assembly / clumping; negative values oppose clumping.',
  },
  {
    term: 'Correlation (|ρ|)',
    definition:
      'Spearman rank correlation from 0 (random) to 1 (perfect ranking of experimental measurements). Magnitude |ρ| measures ranking accuracy regardless of whether an experiment defines higher numbers as "more toxic" or "more clumping."',
  },
  {
    term: 'AlphaFold confidence (pLDDT, 0–100)',
    definition:
      "AlphaFold2's per-residue structural confidence estimate (0–100), not a direct physical measurement of folding. Low confidence (< 75) often flags intrinsic disorder or flexible loops; high confidence (≥ 85) typically aligns with well-ordered globular domains.",
  },
  {
    term: 'Zero training labels',
    definition:
      'Predictions computed directly from physical constants without fitting any parameter to experimental mutation datasets.',
  },
];

export const BIBTEX_CITATION = `@misc{orakwue2026thermoidp,
  author       = {Orakwue, Chimdindu Denalex},
  title        = {Zero-Shot Biophysical Free-Energy Scoring and Disorder-Gated Complementary Physics--pLM Fusion Across ProteinGym v1.3},
  year         = {2026},
  publisher    = {Zenodo},
  doi          = {10.5281/zenodo.24708774},
  url          = {https://doi.org/10.5281/zenodo.24708774}
}`;
