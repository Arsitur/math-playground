# Roadmap

Ideas intentionally parked for future releases after `v0.1.0-beta.3` so the core experience stays fast, simple, and rock-solid.

## Planned / Exploring

- **Native iPadOS app build (Tauri iOS / App Store):**
  - Native Apple Pencil 2 / Pro barrel double-tap (`UIPencilInteraction`) to toggle Pen ↔ Eraser automatically (browser engines on iPadOS do not expose this gesture yet).
  - Full-screen native canvas without browser chrome.
  - Native filesystem sync & iCloud Drive backup folder.
- **Handwriting Lasso → AI Diagram Conversion:**
  - Lasso-select handwritten notes or sketches on iPad and convert them straight into live editable Math Playground diagrams (`math-playground/diagram`), LaTeX, or Mermaid.
- **Board Categories & Folders:**
  - Optional grouping/tags for organizing large libraries of boards as projects grow (kept intentionally flat for now to stay minimalist).
- **GPU Complex Domain Coloring & Audio Sonification:**
  - WebGL shader domain coloring for complex functions (e.g. Gamma, Riemann Zeta).
  - Optional Web Audio sonification for Fourier/wave examples.
- **Printable PDF Worksheet Export:**
  - Export boards as clean printable PDFs.
