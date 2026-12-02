import { useState } from 'react';
import { BIBTEX_CITATION, GLOSSARY_ITEMS } from '../engine/presets.ts';
import { BookIcon, DocIcon, GitHubIcon, XLogoIcon } from './Icons.tsx';

export function ReferenceDrawersAndFooter() {
  const [limitationsOpen, setLimitationsOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
  );
  const [glossaryOpen, setGlossaryOpen] = useState(false);
  const [copiedBib, setCopiedBib] = useState(false);

  const handleCopyBibtex = () => {
    navigator.clipboard?.writeText(BIBTEX_CITATION).catch(() => {});
    setCopiedBib(true);
    window.setTimeout(() => setCopiedBib(false), 1800);
  };

  return (
    <>
      <section className="drawers-section">
        <div className="container">
          {/* Drawer 1: Research & limitations */}
          <div className="drawer-row">
            <button
              type="button"
              className="drawer-trigger"
              aria-expanded={limitationsOpen}
              onClick={() => setLimitationsOpen((v) => !v)}
            >
              <span className="drawer-title-wrap">
                <DocIcon />
                <span className="drawer-title">Research &amp; limitations</span>
                <span className="drawer-sub">Where chemistry alone works — and where it stops</span>
              </span>
              <span className="drawer-icon">{limitationsOpen ? '−' : '+'}</span>
            </button>

            {limitationsOpen && (
              <div className="drawer-body">
                <div className="limitations-grid">
                  <div>
                    <strong>TDP-43 toxicity direction:</strong> In the Bolognesi (2019) yeast study, solid clumping
                    protects cells, so raw clumping scores run opposite to yeast toxicity (TDP-43{' '}
                    <span className="mono">ρ = −0.724</span>; 3-dataset amyloid mean{' '}
                    <span className="mono" style={{ color: '#A63923' }}>
                      |ρ| = 0.538–0.571
                    </span>
                    ). AI blending aligns direction automatically.
                  </div>
                  <div>
                    <strong>High-pLDDT globular domains &amp; CIs:</strong> Chemistry scales alone average{' '}
                    <span className="mono">+0.1254</span> across all 217 datasets (<span className="mono">+0.209</span>{' '}
                    stability, <span className="mono">+0.340</span> membrane helices) and cannot infer active sites.
                    Under pLDDT-gated fusion, sites with <span className="mono">pLDDT ≥ 75</span> receive 0% physics
                    weight while retaining within-assay z-score standardization; all 6 tested baselines show positive
                    point estimates while grouped 95% CIs cross zero for 3/6. Full 217-assay archives are published in{' '}
                    <a
                      href="https://github.com/ChimdinduDenalexOrakwue/thermoidp/releases/tag/v0.1.0-eval-artifacts"
                      target="_blank"
                      rel="noreferrer"
                    >
                      release v0.1.0-eval-artifacts
                    </a>
                    .
                  </div>
                </div>
                <div style={{ marginTop: 14 }}>
                  <button type="button" className="secondary-btn" onClick={handleCopyBibtex}>
                    {copiedBib ? 'BibTeX citation copied ✓' : 'Copy BibTeX citation'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Drawer 2: Words you'll see */}
          <div className="drawer-row">
            <button
              type="button"
              className="drawer-trigger"
              aria-expanded={glossaryOpen}
              onClick={() => setGlossaryOpen((v) => !v)}
            >
              <span className="drawer-title-wrap">
                <BookIcon />
                <span className="drawer-title">Words you&apos;ll see</span>
              </span>
              <span className="drawer-icon">{glossaryOpen ? '−' : '+'}</span>
            </button>

            {glossaryOpen && (
              <div className="drawer-body">
                <div className="glossary-grid">
                  {GLOSSARY_ITEMS.map((item) => (
                    <div key={item.term}>
                      <div className="glossary-term">{item.term}</div>
                      <div className="glossary-def">{item.definition}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Exact ants-bench-style centered footer */}
      <footer className="site-footer">
        <div className="container">
          <div className="footer-ants-row">
            <a
              href="https://doi.org/10.5281/zenodo.24708775"
              target="_blank"
              rel="noreferrer"
              className="footer-icon-link"
            >
              <DocIcon color="currentColor" />
              <span className="desktop-only-inline">Paper (Zenodo)</span>
              <span className="mobile-only-inline">Paper</span>
            </a>
            <span className="footer-vrule" aria-hidden="true" />
            <a
              href="https://github.com/ChimdinduDenalexOrakwue/thermoidp"
              target="_blank"
              rel="noreferrer"
              className="footer-icon-link"
            >
              <GitHubIcon />
              <span>GitHub</span>
            </a>
            <span className="footer-vrule" aria-hidden="true" />
            <a
              href="https://thermoab.dev"
              target="_blank"
              rel="noreferrer"
              className="footer-icon-link"
            >
              <span>ThermoAb</span>
            </a>
            <span className="footer-vrule" aria-hidden="true" />
            <a
              href="https://thermorna.com"
              target="_blank"
              rel="noreferrer"
              className="footer-icon-link"
            >
              <span>ThermoRNA</span>
            </a>
            <span className="footer-vrule" aria-hidden="true" />
            <a
              href="https://x.com/denalexorakwue"
              target="_blank"
              rel="noreferrer"
              className="footer-icon-link"
            >
              <XLogoIcon />
              <span>Denalex Orakwue</span>
            </a>
          </div>
        </div>
      </footer>
    </>
  );
}
