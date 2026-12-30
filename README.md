<div align="center">
  <img src="docs/pictures/banner.png" alt="Math Playground — An Infinite Whiteboard Where Math Is Alive" width="100%" />

  <h3>An infinite, local-first math whiteboard — like Figma or GoodNotes, except every formula on the canvas actually runs.</h3>

  <p>
    <a href="https://github.com/Arsitur/math-playground/releases"><img src="https://img.shields.io/github/v/release/Arsitur/math-playground?include_prereleases&style=flat-square&color=d97757&label=release" alt="Release" /></a>
    <a href="https://github.com/Arsitur/math-playground/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Arsitur/math-playground/ci.yml?branch=main&style=flat-square&label=CI" alt="CI Status" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/github/license/Arsitur/math-playground?style=flat-square&color=2ea043" alt="MIT License" /></a>
    <a href="#quick-start"><img src="https://img.shields.io/badge/platforms-Web%20%C2%B7%20Desktop%20%C2%B7%20iPad-2563eb?style=flat-square" alt="Platforms: Web, Desktop, iPad" /></a>
    <a href="https://github.com/Arsitur/math-playground/stargazers"><img src="https://img.shields.io/github/stars/Arsitur/math-playground?style=flat-square&color=eab308" alt="GitHub Stars" /></a>
  </p>

  <p>
    <a href="https://arsitur.github.io/math-playground/"><strong>Live Demo</strong></a> ·
    <a href="https://github.com/Arsitur/math-playground/releases"><strong>Download App</strong></a> ·
    <a href="#quick-start">Quick Start</a> ·
    <a href="#highlights">Highlights</a> ·
    <a href="#paste-diagrams-from-ai-ctrlv">Ctrl+V Diagrams</a> ·
    <a href="#47-interactive-examples">Examples</a> ·
    <a href="docs/PLUGINS.md">Plugins</a> ·
    <a href="CONTRIBUTING.md">Contribute</a>
  </p>
</div>

---

Write a number, drag it, and every curve, integral, matrix, 3D surface, and neural network that uses it updates immediately. Zero accounts, zero cloud servers, zero subscriptions — works offline across **Web**, **Desktop** (Windows / macOS / Linux), and **iPad with Apple Pencil**.

> [!TIP]
> **Most of what Math Playground supports is built for drawing and exploring interactive diagrams from 3Blue1Brown's *Essence of Calculus* and *Essence of Linear Algebra*** — so instead of just watching `dx`, integrals, linear transformations, eigenvectors, and determinants move on screen, you can build them and drag them live yourself.

<sub>**Status:** `v0.1.0-beta.4` — actively used for real math studying while rough edges get polished. Bug reports, ideas, and community PRs are warmly welcome!</sub>

## See It in Action

| | |
| --- | --- |
| <img src="docs/pictures/distance.png" alt="Live calculus strips under a curve" width="100%" /><br/><sub>**Real steps under a curve** — drag `dt` and watch strips converge to the exact area.</sub> | <img src="docs/pictures/network.png" alt="Interactive neural network separating points" width="100%" /><br/><sub>**Live neural networks** — pull individual weights and call the network inside any formula.</sub> |
| <img src="docs/pictures/winding.png" alt="Sound wound around a circle (Fourier transform)" width="100%" /><br/><sub>**Fourier winding** — spin a wave around a circle and watch its center of mass pop out.</sub> | <img src="docs/pictures/matrix.png" alt="Matrix transforming the plane" width="100%" /><br/><sub>**Matrices move the plane** — see eigenvectors, determinants, and transforms directly.</sub> |

## Quick Start

### Browser (fastest)
Open the **[live web demo](https://arsitur.github.io/math-playground/)**. After the first load, it works completely offline.

### Desktop app (Windows · macOS · Linux)
Grab the latest build from **[GitHub Releases](https://github.com/Arsitur/math-playground/releases)** (`.msi` / `-setup.exe`, `.dmg`, `.AppImage` / `.deb`). Desktop builds automatically mirror every board to **`Documents/Math Playground`** as portable `.board.json` files.

### iPad & Apple Pencil
Open the live demo in Safari → **Share → Add to Home Screen** (or pair with your PC over private Wi-Fi). Once an Apple Pencil touches the screen, palm rejection switches on automatically: one finger pans, Pencil writes, two-finger tap undoes, three-finger tap redoes.

### Run from source
```bash
git clone https://github.com/Arsitur/math-playground.git
cd math-playground
npm install
npm start       # opens http://localhost:5180
```

Want to open your local dev server on a tablet over Wi-Fi? Run `npm run tablet`. New to the app? Start with the **[2-minute Beginner's Guide](docs/GUIDE.md)**.

## Highlights

- **Concrete calculus & linear algebra** — write `dx = 0.25`, `x = 0 -> 3`, and `sum x^2 dx`, drag `dx` toward zero, and manipulate vectors, matrices, eigenvectors, determinants, and 3D surfaces directly.
- **Everything stays wired together** — connect live notes, 2D planes, 3D spaces, number lines, tables, matrix grids, and neural networks so one change ripples across the whole board.
- **Honest CAS & counterexample checker** — flags false identities like `(a + b)^2 = a^2 + b^2` with a real counterexample and admits when a check is too slow instead of guessing.
- **Zero-cloud PC ↔ iPad Live Sync** — pair once with a QR code or 6-digit PIN over your local Wi-Fi (persists across PC restarts, with 1-click Windows Firewall setup), optional auto-follow camera, last-write-wins conflict handling, and out-of-band binary picture sync.
- **Precision ink & smooth controls** — partial or whole-stroke eraser for ink and `L` lines, `↑`/`↓` thickness, `1–9, 0` color hotkeys, `Space` pan for mouse/Wacom, hold-to-shape snapping, and freehand Lasso → AI diagram conversion.
- **Paste diagrams from AI (`Ctrl+V`) & import GoodNotes** — drop in `math-playground/diagram` JSON, Mermaid, SVG, `.goodnotes` 5/6 archives, or `.pdf` files right onto the canvas.
- **Study intuition lenses & vector PDF print** — explore GPU complex domain coloring, listen to Fourier waves via Web Audio, pin & tag boards, and export clean light-paper vector PDFs.
- **Local-first & non-destructive** — instant autosave, automatic Desktop disk mirror, branch experiments (`B`), trace dependencies (`J`), and replay any board step-by-step (`Shift+T`).

## Paste Diagrams from AI (`Ctrl+V`)

Copy any of these to your clipboard, click an empty spot on a board, and press **`Ctrl+V`**:

- **Live Math Playground diagrams** (`math-playground/diagram` JSON) — real editable notes, live equations, planes, 3D spaces, tables, matrices, neural nets, ideas, and connecting threads.
- **Mermaid diagrams** — flowcharts, sequence diagrams, state machines, mindmaps, timelines, and charts matched to your Night or Paper theme.
- **Raw SVG** — sanitized automatically and rendered crisp at 2× sharpness.
- **Exported boards** (`.board.json` text) — pastes directly onto the current board.

Grab copy-ready templates and an AI prompt snippet in **[docs/DIAGRAMS.md](docs/DIAGRAMS.md)**.

## 47 Interactive Examples

Open **Examples** from the top-left grid button to explore and break real boards — they stay read-only until you duplicate or save a copy.

<p align="center">
  <img src="docs/pictures/examples.png" alt="Built-in interactive math examples" width="88%" />
</p>

| Shelf | Count | What's inside |
| --- | :---: | --- |
| **Start here** | 2 | 60-second quick tour, Organize & format a board |
| **Calculus** | 14 | Area of a circle, power rule, sine derivative, product & chain rules, `e`, implicit differentiation, L'Hôpital, FTC, Taylor series, fixed points |
| **Linear Algebra** | 10 | Span, transformations, matrix multiplication, determinants, linear systems, dot & cross products, eigenvalues, Fibonacci matrices, derivative as a matrix |
| **Waves** | 8 | Euler's formula, Fourier series, Fourier transform winding, pendulum ODE, heat equation, 3 complex domain coloring explorers |
| **Chance** | 5 | Bayes' theorem, Central Limit Theorem, Monte Carlo `π`, maximum likelihood, entropy & cross-entropy |
| **Learning** | 8 | Linear regression, gradient descent & momentum, neurons, backpropagation, softmax & temperature, neural networks, attention/transformers, word embeddings |

## Documentation & Community

Math Playground is MIT-licensed and built to stay open, local-first, and hackable. Issues, new study examples, plugins, and PRs are all welcome.

| Guide | What it covers |
| --- | --- |
| **[Beginner's Guide](docs/GUIDE.md)** | 2-minute walkthrough — zero jargon, zero intimidation |
| **[Ctrl+V Diagrams](docs/DIAGRAMS.md)** | JSON schema, templates, and AI prompt snippet |
| **[Plugins](docs/PLUGINS.md)** | Build commands, `Ctrl+V` importers, and example packs |
| **[Math Language](docs/LANGUAGE.md)** | Every rule and syntax form (every row is a test) |
| **[Architecture](docs/ARCHITECTURE.md)** | How the canvas, math engine, sync, and Tauri app fit together |
| **[Contributing](CONTRIBUTING.md)** | Local setup, conventions, and how to submit PRs |
| **[Code of Conduct](CODE_OF_CONDUCT.md)** | Community expectations |
| **[Changelog](CHANGELOG.md)** | Release history and what's new in `v0.1.0-beta.4` |

## License

Released under the **[MIT License](LICENSE)** — free to use, study, modify, and build on.

<div align="center">
  <sub>If Math Playground helps you see math more clearly, consider leaving a ⭐ on GitHub.</sub>
</div>
