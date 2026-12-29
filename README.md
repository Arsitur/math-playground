<p align="center">
  <img src="docs/pictures/banner.png" alt="Math Playground — An Infinite Whiteboard Where Math Is Alive" width="100%" />
</p>

<p align="center">
  <a href="https://arsitur.github.io/math-playground/"><strong>Try Live Demo</strong></a>
  ·
  <a href="https://github.com/Arsitur/math-playground/releases"><strong>Download App (Releases)</strong></a>
  ·
  <a href="docs/GUIDE.md"><strong>Beginner Guide</strong></a>
  ·
  <a href="docs/DIAGRAMS.md"><strong>Ctrl+V Diagrams</strong></a>
  ·
  <a href="docs/PLUGINS.md"><strong>Plugins</strong></a>
  ·
  <a href="CONTRIBUTING.md"><strong>Contribute</strong></a>
</p>

---

**Math Playground** is a free, open-source infinite whiteboard — kind of like **Figma or GoodNotes, except every formula on the canvas actually runs.**

Write a number, drag it, and every curve, integral, matrix, 3D surface, and neural network that uses it updates immediately. No accounts, no cloud servers, no subscriptions. Works offline in your browser, as a **desktop app** (Windows / macOS / Linux), and on an **iPad with Apple Pencil**.

> **Status:** `v0.1.0-beta.4` — actively used for real math studying while rough edges get polished. Bug reports, ideas, and community PRs are warmly welcome!

---

## Why People Like It

- **Small steps are real numbers.** Write `dx = 0.25`, `x = 0 -> 3`, and `sum x^2 dx`. Drag `dx` down toward zero and *feel* what an integral actually is instead of memorizing a rule.
- **Everything stays connected.** Put formulas on 2D planes, 3D surfaces, number lines, tables, or colored matrix grids. Change one assumption at the top and the whole board follows.
- **It checks your math honestly.** Write `(a + b)^2 = a^2 + b^2` and it immediately shows a counterexample. If something takes too long or converges too slowly to be sure, it tells you instead of guessing wrong.
- **Real-time PC ↔ iPad Live Sync (zero cloud).** Pair once over your private Wi-Fi with a QR code or 6-digit PIN (persists across PC restarts, with 1-click Windows Firewall setup). Strokes stream instantly in both directions with optional auto-follow camera, last-write-wins conflict handling, and out-of-band binary picture sync.
- **Precision eraser & smooth controls.** Erase parts of ink strokes and `L` lines like a real eraser (or switch to Whole stroke mode), resize pen/marker/eraser with `↑`/`↓`, switch colors with `1–9, 0`, hold **`Space`** with a mouse or Wacom pen to pan, and lasso sketches to turn them into AI diagrams.
- **Paste diagrams straight from AI (`Ctrl+V`) or import GoodNotes.** Copy a **Mermaid** flowchart, an **SVG**, or a **live Math Playground JSON diagram** and press `Ctrl+V` — or drop a **GoodNotes 5/6 (`.goodnotes`)** archive or **PDF** right onto the canvas.
- **Study intuition lenses & print PDF.** Explore GPU complex domain coloring, listen to Fourier waves with Web Audio, pin & tag boards, and export clean light-paper vector PDFs.
- **Your work is always safe.** Boards save automatically in milliseconds. On the desktop app, every board is also mirrored automatically to **`Documents/Math Playground`** as portable `.board.json` files (and Chrome/Edge users can pick a local backup folder too).
- **Never lose a thought.** Branch an idea (`B`) to try a wild experiment, trace how you got somewhere (`J`), or replay the whole board from scratch (`Shift+T`).

---

## See It in Action

| | |
| --- | --- |
| <img src="docs/pictures/distance.png" alt="Live calculus strips under a curve" width="100%" /><br/><sub>**Real steps under a curve** — drag `dt` and watch strips converge to the exact area.</sub> | <img src="docs/pictures/network.png" alt="Interactive neural network separating points" width="100%" /><br/><sub>**Live neural networks** — pull individual weights and call the network inside any formula.</sub> |
| <img src="docs/pictures/winding.png" alt="Sound wound around a circle (Fourier transform)" width="100%" /><br/><sub>**Fourier winding** — spin a wave around a circle and watch its center of mass pop out.</sub> | <img src="docs/pictures/matrix.png" alt="Matrix transforming the plane" width="100%" /><br/><sub>**Matrices move the plane** — see eigenvectors, determinants, and transforms directly.</sub> |

---

## Paste Diagrams Straight from AI (`Ctrl+V`)

Don't want to type formulas and boxes one by one? Copy any of these onto your clipboard, click an empty spot on a board, and press **`Ctrl+V`**:

- **Live Math Playground diagrams** (`math-playground/diagram` JSON) → creates real editable notes, live equations, planes, 3D spaces, tables, matrices, neural nets, ideas, and connecting threads.
- **Mermaid diagrams** → flowcharts, sequence diagrams, state machines, mindmaps, timelines, and charts (matched to your Night or Paper theme).
- **Raw SVG** → sanitized automatically and rendered crisp at 2× sharpness.
- **Exported boards** (`.board.json` text) → pastes straight onto the current board.

Grab ready-to-copy templates and an AI prompt snippet in **[docs/DIAGRAMS.md](docs/DIAGRAMS.md)**.

---

## Get Started (No Coding Required)

### 1. Open in your browser (fastest)
Launch the **[live web demo](https://arsitur.github.io/math-playground/)**. After the first load, it works offline.

### 2. Download the desktop app
Head to **[GitHub Releases](https://github.com/Arsitur/math-playground/releases)** and grab the build for your computer:
- **Windows:** `.msi` or `-setup.exe`
- **macOS:** `.dmg` (Apple Silicon & Intel)
- **Linux:** `.AppImage` or `.deb`

Desktop builds automatically mirror every board to **`Documents/Math Playground`** so your files are always easy to back up.

### 3. Use on an iPad or drawing tablet
Open the live demo in Safari → **Share → Add to Home Screen**. Once an Apple Pencil touches the screen, palm rejection switches on automatically (one finger pans, Pencil writes, two-finger tap undoes, three-finger tap redoes).

### 4. Run from source
```bash
git clone https://github.com/Arsitur/math-playground.git
cd math-playground
npm install
npm start       # opens http://localhost:5180
```
Want to run on a tablet over your home Wi-Fi? Run `npm run tablet` and open the address it prints.

New to the app? Read the **2-minute [Beginner's Guide](docs/GUIDE.md)** — zero intimidation, zero jargon.

---

## 47 Interactive Examples Included

Open **Examples** from the top-left grid button to explore and break real boards — they don't save until you change something:

- **Start here (2):** **60-second quick tour** and **Organize & format a board** (made for impatient learners!).
- **Calculus (14):** area of a circle, power rule, sine derivative, product rule, chain rule, `e`, implicit differentiation, L'Hôpital, FTC, Taylor series, fixed points, and more.
- **Linear Algebra (10):** span, transformations, matrix multiplication, determinants, linear systems, dot & cross products, eigenvalues, Fibonacci matrices, derivative as a matrix.
- **Waves (8):** Euler's formula, Fourier series, Fourier transform winding, pendulum ODE, heat equation, plus 3 **complex domain coloring** explorers.
- **Chance (5):** Bayes' theorem, Central Limit Theorem, Monte Carlo `π`, maximum likelihood, entropy & cross-entropy.
- **Learning (8):** linear regression, gradient descent & momentum, neurons, backpropagation, softmax & temperature, neural networks, attention/transformers, word embeddings.

---

## Built for the Community — Jump In!

This project is **not a closed business** — it's MIT-licensed and built to stay open, local-first, and hackable. Whether you want to tweak a note style, add a math function, share a new study example, or ship a plugin, you're welcome here:

- **Build plugins (commands, `Ctrl+V` importers, example packs):** [docs/PLUGINS.md](docs/PLUGINS.md)
- **Contribute to the app:** [CONTRIBUTING.md](CONTRIBUTING.md)
- **How the math language works (every row is a test):** [docs/LANGUAGE.md](docs/LANGUAGE.md)
- **How the codebase fits together:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- **Code of Conduct:** [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- **Release notes:** [CHANGELOG.md](CHANGELOG.md)

<p align="center">
  <img src="docs/pictures/examples.png" alt="The 42 built-in interactive examples" width="88%" />
</p>

## License

Released under the **[MIT License](LICENSE)** — free to use, study, modify, and build on.
