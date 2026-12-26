# Contributing to Math Playground

Thanks for wanting to help make **Math Playground** better. You don't need to be a compiler wizard or math PhD to contribute — clear bug reports, beginner-friendly examples, docs fixes, and small UI tweaks are just as valuable as new math features.

## Where to Start

- **Found a bug or weird math result?** Open a [Bug Report](.github/ISSUE_TEMPLATE/bug_report.yml). Always include the exact formula you typed and what you expected.
- **Have an idea for a feature or example?** Open a [Feature Request](.github/ISSUE_TEMPLATE/feature_request.yml).
- **Want to write a plugin without touching core code?** Start with [docs/PLUGINS.md](docs/PLUGINS.md).
- **Want to understand how the repo is structured?** Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/LANGUAGE.md](docs/LANGUAGE.md).

## Local Development Setup

You need **Node.js 22+**.

```bash
git clone https://github.com/Arsitur/math-playground.git
cd math-playground
npm install
npm run dev
```

For the **desktop app** (optional — only needed when changing Tauri/Rust code), install [Rust](https://rustup.rs) and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/), then run:

```bash
npm run app:dev
```

## Checks Before Opening a Pull Request

Run all three — CI runs the exact same checks:

```bash
npm run check   # TypeScript & Svelte checks
npm test        # Unit tests (Vitest)
npm run build   # Production web build
```

## Easy Ways to Contribute

1. **Add an example board:** look in `src/lib/examples/` — examples are written cleanly using `Page`, just like typing notes and plots on a board.
2. **Add a built-in math function:** follow the single-source-of-truth checklist in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (`src/lib/math/names.ts` → `num/builtin/` → `tests/unit/num/builtins.test.ts`).
3. **Add a diagram paste importer:** implement `PasteImporter` via `registerPasteImporter` (see [docs/PLUGINS.md](docs/PLUGINS.md)).
4. **Improve docs & beginner guides:** if something confused you while learning, improving [docs/GUIDE.md](docs/GUIDE.md) helps everyone after you.

## Pull Request Tips

- Keep PRs focused on one clear change.
- If you change what the math language accepts, update the matching table row in [docs/LANGUAGE.md](docs/LANGUAGE.md) first — every row is an automated test.
- If you change the visual UI, include a quick screenshot (Night and Paper themes if relevant).
- By contributing, you agree that your work will be licensed under the **MIT License**.
