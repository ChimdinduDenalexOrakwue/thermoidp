import { AMYLOID_BARS, GATED_FUSION_ROWS, UNGATED_FUSION_ROWS } from '../engine/presets.ts';
import { FixedFoldRegimeSvg, FlexibleStrandRegimeSvg } from './Icons.tsx';
import { InfoTooltip } from './InfoTooltip.tsx';

export function BenchmarksSection() {
  return (
    <section id="how-it-works" className="band-section">
      <div className="container">
        <div className="section-header-row" style={{ alignItems: 'flex-end' }}>
          <div>
            <h2 className="section-title">Why pair chemistry with AI protein models?</h2>
            <p className="section-subcopy">
              Evaluated on all 217 ProteinGym v1.3 datasets (2,465,767 mutations) in 88.6 seconds on one CPU.
            </p>
          </div>
          <span className="section-verdigris">6 of 6 top AI baselines improved</span>
        </div>

        {/* Two Illustrated Regime Cards (Rev 2) */}
        <div className="regime-grid">
          <div className="regime-card-v2 folded">
            <FixedFoldRegimeSvg />
            <div className="regime-card-v2-body">
              <h3 className="regime-title">AI leads where a protein has a fixed fold</h3>
              <p className="regime-copy">
                AI models already excel at rigid enzymes and binding pockets. ThermoIDP switches off automatically on
                folded sites, keeping accuracy unchanged (Δ|ρ| = −0.0003 across 161 folded datasets).
              </p>
            </div>
          </div>

          <div className="regime-card-v2 flexible">
            <FlexibleStrandRegimeSvg />
            <div className="regime-card-v2-body">
              <h3 className="regime-title">Chemistry steps in where shape is flexible</h3>
              <p className="regime-copy">
                Flexible chains lack a fixed fold, so AI misses clumping physics. ThermoIDP ranks #1 of 97 models on
                amyloid clumping alone and boosts every tested top AI baseline.
              </p>
            </div>
          </div>
        </div>

        {/* Verified Amyloid-3 Bar Chart + 217-Assay AI Fusion Table */}
        <div id="benchmarks" className="bench-grid">
          <div className="plate">
            <div className="bench-card-header">
              <h3 className="bench-card-title">
                Accuracy on amyloid clumping (3 datasets)
                <InfoTooltip
                  ariaLabel="Explain amyloid clumping accuracy"
                  align="left"
                  content="Mean sign-invariant Spearman |ρ| across the 3 ProteinGym v1.3 amyloid nucleation datasets: Amyloid-β42 (A4_HUMAN, +0.475), TDP-43 (TADBP_HUMAN, −0.724), and α-Synuclein (SYUA_HUMAN, +0.513). Ranked out of 97 published models. The '+ 3D coarse-grained simulation' row adds offline CALVADOS-2 polymer simulation (paper model) to the instant sequence scorer shown above."
                />
              </h3>
              <span className="plate-meta">out of 97 models</span>
            </div>

            <div className="bench-bar-list">
              {AMYLOID_BARS.map((d) => {
                const widthPct = Math.min(100, (d.value / 0.6) * 100);
                return (
                  <div key={d.label} className="bench-bar-row">
                    <div>
                      <div className={`bench-bar-name${d.isBold ? ' bold' : ''}`}>{d.label}</div>
                      <div className="bench-bar-sub">{d.sublabel}</div>
                    </div>
                    <div className="bench-bar-track">
                      <div
                        className="bench-bar-fill"
                        style={{ width: `${widthPct.toFixed(1)}%`, background: d.barColor }}
                      />
                    </div>
                    <div className="bench-bar-val" style={{ color: d.valueColor }}>
                      {d.value.toFixed(4)}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="bench-axis-row">
              <span>Accuracy |ρ| (higher = better)</span>
              <div className="bench-axis-ticks">
                <span>0</span>
                <span>0.30</span>
                <span>0.60</span>
              </div>
              <span />
            </div>
          </div>

          <div className="plate">
            <div className="bench-card-header">
              <h3 className="bench-card-title">Adding ThermoIDP to AI models (217 datasets)</h3>
              <span className="plate-meta">5,000 bootstraps</span>
            </div>

            <div className="fusion-subhead">
              <span className="fusion-subhead-title">
                Sequence-only AI models
                <InfoTooltip
                  ariaLabel="Explain sequence-only AI model fusion"
                  align="left"
                  content="Simple ungated blend of z-scored predictions: z(AI) + 0.2·z(ThermoIDP), using sequence alone with zero training on experimental mutation assays (Deep Mutational Scanning) and no 3D structures. Parenthesized values (e.g. 5.5σ) are paired 5,000-bootstrap z-scores."
                />
              </span>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table className="compact-table">
                <thead>
                  <tr>
                    <th>AI model</th>
                    <th>All 217 datasets</th>
                    <th>Improvement</th>
                    <th className="num hide-mobile-col">Datasets won</th>
                    <th className="num hide-mobile-col">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <span>Stability assays</span>
                        <InfoTooltip
                          ariaLabel="Explain Stability assays column"
                          align="right"
                          content="Accuracy gain (Δρ) on the ProteinGym protein-thermostability assay subset, distinct from the 5,000-bootstrap significance scores in Improvement."
                        />
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {UNGATED_FUSION_ROWS.map((r) => (
                    <tr key={r.model}>
                      <td style={{ fontWeight: 600 }}>{r.model}</td>
                      <td className="mono">
                        <span className="muted-num">{r.before}</span> → <strong>{r.after}</strong>
                      </td>
                      <td className="mono gain-green">
                        {r.gain} {r.sig}
                      </td>
                      <td className="num mono hide-mobile-col">{r.won}</td>
                      <td className="num mono gain-green hide-mobile-col">{r.stability}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="fusion-subhead fusion-subhead-spaced">
              <span className="fusion-subhead-title">
                Structure-aware AI models
                <InfoTooltip
                  ariaLabel="Explain structure-aware AI model fusion"
                  align="left"
                  content="Per-site AlphaFold2 confidence gating: applies chemistry only on flexible sites (pLDDT < 75) and leaves folded cores (≥ 75) strictly unchanged, with zero training on experimental mutation assays (Deep Mutational Scanning). Ranks in parentheses indicate ProteinGym v1.3 leaderboard position."
                />
              </span>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table className="compact-table">
                <thead>
                  <tr>
                    <th>Top model</th>
                    <th>All 217 datasets</th>
                    <th>3 amyloid assays</th>
                    <th className="num hide-mobile-col">Flexible</th>
                    <th className="num hide-mobile-col">Folded</th>
                  </tr>
                </thead>
                <tbody>
                  {GATED_FUSION_ROWS.map((r) => (
                    <tr key={r.model}>
                      <td style={{ fontWeight: 600 }}>{r.model}</td>
                      <td className="mono">
                        <span className="muted-num">{r.allBefore}</span> →{' '}
                        <span className="gain-green">{r.allAfter}</span>
                      </td>
                      <td className="mono">
                        <span className="muted-num">{r.amyBefore}</span> →{' '}
                        <span className="gain-copper">{r.amyAfter}</span>
                      </td>
                      <td className="num mono gain-green hide-mobile-col">{r.flexible}</td>
                      <td className="num mono muted-num hide-mobile-col">{r.folded}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
