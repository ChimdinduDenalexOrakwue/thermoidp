# ThermoIDP Web Scorer

Static, zero-backend interactive web application for **ThermoIDP**, built with Vite, React, and TypeScript. Runs the exact `O(L) + O(mk + m^2)` biophysical scoring engine and AlphaFold2 pLDDT-gated AI fusion 100% client-side in the browser (`< 2 ms` for mutation lists, `< 6 ms` for exhaustive `19 × L` scans).

Deployable directly to Cloudflare Pages (`Build command: npm run build`, `Build output directory: dist`).

## Local Development & Verification

```bash
npm install
npm run test:parity   # Verifies < 1e-12 agreement against Python thermoidp across 167 mutations x 3 modes + fusion
npm run build         # Type-checks (tsc -b) and builds static production bundle in dist/
npm run dev           # Local dev server
```

## Links

- **Paper (Zenodo):** https://doi.org/10.5281/zenodo.24708775
- **GitHub:** https://github.com/ChimdinduDenalexOrakwue/thermoidp
- **Author:** Denalex Orakwue (https://x.com/denalexorakwue) · CC BY 4.0 / MIT
