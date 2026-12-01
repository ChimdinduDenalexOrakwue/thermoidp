import { useState, type ReactNode } from 'react';
import { CheckIcon, ClipboardIcon } from './Icons.tsx';

interface PythonSdkSectionProps {
  presetId: string | null;
  sequence: string;
  mutations: string[];
  offset: number;
}

type SdkTab = 'combine' | 'score' | 'cli';

interface TerminalRow {
  id: string;
  promptColor: string;
  cmd: string;
  desktopOnly?: boolean;
  renderCmd: () => ReactNode;
}

const TERMINAL_ROWS: TerminalRow[] = [
  {
    id: 'uv',
    promptColor: '#E07A5F',
    cmd: 'uv add thermoidp',
    renderCmd: () => (
      <>
        uv add <span className="tok-str">thermoidp</span>
      </>
    ),
  },
  {
    id: 'uvx',
    promptColor: '#81C9A8',
    cmd: 'uvx thermoidp score --preset A4_HUMAN E22G',
    desktopOnly: true,
    renderCmd: () => <>uvx thermoidp score --preset A4_HUMAN E22G</>,
  },
  {
    id: 'pip',
    promptColor: '#7D8899',
    cmd: 'pip install thermoidp',
    renderCmd: () => (
      <>
        pip install <span className="tok-str">thermoidp</span>
      </>
    ),
  },
];

export function PythonSdkSection({ presetId, sequence, mutations, offset }: PythonSdkSectionProps) {
  const [activeTab, setActiveTab] = useState<SdkTab>('combine');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const sampleMuts = mutations.length > 0 ? mutations.slice(0, 4) : ['E22G', 'D23N', 'F19P', 'I31D'];
  const mutListPy = `[${sampleMuts.map((m) => `"${m}"`).join(', ')}]`;
  const seqExpr = presetId
    ? `PRESETS["${presetId}"].sequence`
    : `"${sequence.slice(0, 36)}${sequence.length > 36 ? '...' : ''}"`;
  const offsetArg = offset !== 1 ? `, offset=${offset}` : '';

  const rawCode: Record<SdkTab, string> = {
    combine: [
      `from thermoidp import ${presetId ? 'PRESETS, ' : ''}score_mutations, fuse_af2_gated`,
      ``,
      `# 1. Score mutations from basic chemistry (<2 ms on CPU)`,
      `results = score_mutations(${seqExpr}, ${mutListPy}${offsetArg})`,
      ``,
      `# 2. Combine with any AI model — skips well-folded sites automatically`,
      `fused = fuse_af2_gated(venusrem_scores, [r.score for r in results], af2_plddt)`,
    ].join('\n'),
    score: [
      `from thermoidp import ${presetId ? 'PRESETS, ' : ''}score_mutations`,
      ``,
      `# Zero learned parameters · exact match with browser scorer`,
      `results = score_mutations(${seqExpr}, ${mutListPy}${offsetArg})`,
      `for r in results:`,
      `    print(f"{r.mutant:6s}  dF={r.score:+.3f}  beta={r.d_phi_mix_beta:+.3f}  alpha={r.d_phi_amph_alpha:+.3f}")`,
    ].join('\n'),
    cli: [
      `# Run immediately with uvx (zero install) or pip-installed CLI`,
      `uvx thermoidp score ${presetId ? `--preset ${presetId}` : '--fasta protein.fa'} ${sampleMuts.join(' ')}`,
      ``,
      `# Combine a CSV of AI model scores with AlphaFold gating`,
      `thermoidp fuse variants.csv ${presetId ? `--preset ${presetId}` : '--fasta protein.fa'} \\`,
      `    --plm-col VenusREM --plddt-col plddt -o fused.csv`,
    ].join('\n'),
  };

  const copyText = (text: string, id: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
  };

  return (
    <section id="python" className="band-section">
      <div className="container">
        <div className="sdk-grid">
          <div>
            <h2 className="section-title">Use in three lines of Python</h2>
            <p className="sdk-copy">
              Pure Python 3.9+ with no required dependencies. Exact match with this page, plus a CLI for scoring CSV
              files.
            </p>

            {/* Rev-4 Cohesive Dark Terminal Window (Desktop: 3 rows, Mobile: 2 rows) */}
            <div className="terminal-box">
              <div className="terminal-chrome">
                <div className="terminal-chrome-left">
                  <span className="terminal-dots" aria-hidden="true">
                    <span className="terminal-dot" />
                    <span className="terminal-dot" />
                    <span className="terminal-dot" />
                  </span>
                  <span className="terminal-title mono">terminal</span>
                </div>
                <span className="terminal-tools mono">uv · pip</span>
              </div>

              {TERMINAL_ROWS.map((row) => (
                <div
                  key={row.id}
                  className={`terminal-row${row.desktopOnly ? ' desktop-term-row' : ''}`}
                >
                  <code className="terminal-cmd mono">
                    <span style={{ color: row.promptColor }}>$ </span>
                    {row.renderCmd()}
                  </code>
                  <button
                    type="button"
                    className="term-copy-btn"
                    aria-label={`Copy ${row.cmd}`}
                    title={copiedId === row.id ? 'Copied' : 'Copy'}
                    onClick={() => copyText(row.cmd, row.id)}
                  >
                    {copiedId === row.id ? <CheckIcon /> : <ClipboardIcon />}
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="console-box">
            <div className="console-tabs-bar">
              <div className="console-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'combine'}
                  className={`console-tab${activeTab === 'combine' ? ' active' : ''}`}
                  onClick={() => setActiveTab('combine')}
                >
                  Combine with AI
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'score'}
                  className={`console-tab${activeTab === 'score' ? ' active' : ''}`}
                  onClick={() => setActiveTab('score')}
                >
                  Score mutations
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'cli'}
                  className={`console-tab${activeTab === 'cli' ? ' active' : ''}`}
                  onClick={() => setActiveTab('cli')}
                >
                  Command line
                </button>
              </div>
              <button
                type="button"
                className="console-copy-icon-btn"
                aria-label="Copy code"
                title={copiedId === 'console' ? 'Copied' : 'Copy'}
                onClick={() => copyText(rawCode[activeTab], 'console')}
              >
                {copiedId === 'console' ? <CheckIcon /> : <ClipboardIcon />}
              </button>
            </div>

            <pre className="console-pre">
              {activeTab === 'combine' && (
                <code>
                  <span className="tok-kw">from</span> thermoidp <span className="tok-kw">import</span>{' '}
                  {presetId ? 'PRESETS, ' : ''}score_mutations, fuse_af2_gated
                  {'\n\n'}
                  <span className="tok-com"># 1. Score mutations from basic chemistry (&lt;2 ms on CPU)</span>
                  {'\n'}
                  results = score_mutations(
                  {presetId ? (
                    <>
                      PRESETS[<span className="tok-str">&quot;{presetId}&quot;</span>].sequence
                    </>
                  ) : (
                    <span className="tok-str">&quot;{sequence.slice(0, 36)}...&quot;</span>
                  )}
                  , [
                  {sampleMuts.map((m, i) => (
                    <span key={m}>
                      <span className="tok-str">&quot;{m}&quot;</span>
                      {i < sampleMuts.length - 1 ? ', ' : ''}
                    </span>
                  ))}
                  ]{offsetArg})
                  {'\n\n'}
                  <span className="tok-com">
                    # 2. Combine with any AI model — skips well-folded sites automatically
                  </span>
                  {'\n'}
                  fused = fuse_af2_gated(venusrem_scores, [r.score <span className="tok-kw">for</span> r{' '}
                  <span className="tok-kw">in</span> results], af2_plddt)
                </code>
              )}

              {activeTab === 'score' && (
                <code>
                  <span className="tok-kw">from</span> thermoidp <span className="tok-kw">import</span>{' '}
                  {presetId ? 'PRESETS, ' : ''}score_mutations
                  {'\n\n'}
                  <span className="tok-com"># Zero learned parameters · exact match with browser scorer</span>
                  {'\n'}
                  results = score_mutations(
                  {presetId ? (
                    <>
                      PRESETS[<span className="tok-str">&quot;{presetId}&quot;</span>].sequence
                    </>
                  ) : (
                    <span className="tok-str">&quot;{sequence.slice(0, 36)}...&quot;</span>
                  )}
                  , [
                  {sampleMuts.map((m, i) => (
                    <span key={m}>
                      <span className="tok-str">&quot;{m}&quot;</span>
                      {i < sampleMuts.length - 1 ? ', ' : ''}
                    </span>
                  ))}
                  ]{offsetArg})
                  {'\n'}
                  <span className="tok-kw">for</span> r <span className="tok-kw">in</span> results:{'\n'}
                  {'    '}print(
                  <span className="tok-str">
                    f&quot;{'{r.mutant:6s}'}  dF={'{r.score:+.3f}'}  beta={'{r.d_phi_mix_beta:+.3f}'}  alpha=
                    {'{r.d_phi_amph_alpha:+.3f}'}&quot;
                  </span>
                  )
                </code>
              )}

              {activeTab === 'cli' && (
                <code>
                  <span className="tok-com"># Run immediately with uvx (zero install) or pip-installed CLI</span>
                  {'\n'}
                  uvx thermoidp score {presetId ? `--preset ${presetId}` : '--fasta protein.fa'}{' '}
                  {sampleMuts.join(' ')}
                  {'\n\n'}
                  <span className="tok-com"># Combine a CSV of AI model scores with AlphaFold gating</span>
                  {'\n'}
                  thermoidp fuse variants.csv {presetId ? `--preset ${presetId}` : '--fasta protein.fa'} \{'\n'}
                  {'    '}--plm-col VenusREM --plddt-col plddt -o fused.csv
                </code>
              )}
            </pre>
          </div>
        </div>
      </div>
    </section>
  );
}
