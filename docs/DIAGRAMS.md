# Pasting Diagrams (`Ctrl+V`)

You don't have to build every diagram by hand. Copy any supported diagram from an AI chat, editor, or browser, click on an empty spot on your board, and press **`Ctrl+V`** (or **`Cmd+V`** on macOS).

Math Playground automatically detects **four formats**:

1. **Live Math Playground Diagrams (`math-playground/diagram` JSON)** — real editable notes, live equations, interactive planes, 3D spaces, tables, matrices, neural networks, ideas, and connecting threads.
2. **Exported Board JSON (`math-playground/board`)** — paste the raw JSON text of any exported board.
3. **Mermaid Diagrams** — flowcharts, sequence diagrams, state diagrams, class diagrams, ER diagrams, pie charts, mindmaps, timelines, and `xychart-beta` plots (rendered at 2× sharpness matching your Night or Paper theme).
4. **Raw SVG** — bare `<svg>...</svg>`, fenced ` ```svg ` blocks, or `data:image/svg+xml` URIs (sanitized automatically and rasterized at 2× resolution so exported boards always keep them intact).

You can also **drag and drop** `.svg`, `.mmd`, or `.mermaid` files straight onto the board.

---

## 1. Quick Prompt for Any AI Chat

Copy this short instruction whenever you want an AI to generate a live interactive diagram you can paste straight onto your board:

> Output a fenced `math-board` JSON block using `format: "math-playground/diagram"` with `items` (`note`, `plane`, `space`, `maps`, `table`, `cells`, `net`, `idea`) and optional `threads` connecting their `id`s. Use `{ "math": "...", "id": "...", "color": "blue" }` inside note `content`, and reference those line IDs in planes using `{ "ref": "..." }`.

---

## 2. Live Diagram JSON Example

Copy this entire block and press **`Ctrl+V`** on a Math Playground board:

````json
{
  "format": "math-playground/diagram",
  "title": "Derivative as a real step",
  "idea": true,
  "items": [
    {
      "type": "note",
      "id": "notes",
      "x": 0,
      "y": 0,
      "w": 360,
      "content": [
        "# Slope with a real step",
        "Drag $dx$ closer to $0$ and watch the ratio settle.",
        { "math": "f(x) = x^2", "id": "fn", "color": "blue" },
        { "math": "dx = 0.25", "color": "orange" },
        { "math": "x = 1", "color": "teal" },
        { "math": "df/dx", "color": "red" }
      ]
    },
    {
      "type": "plane",
      "id": "plot",
      "x": 420,
      "y": 0,
      "w": 420,
      "h": 300,
      "window": [-1, 4, -1, 10],
      "rows": [{ "ref": "fn", "color": "blue" }]
    }
  ],
  "threads": [
    { "from": "notes", "to": "plot", "label": "visualizes" }
  ]
}
````

### Supported `items` types

| Type | Required fields | Optional fields |
| --- | --- | --- |
| `note` | `x`, `y`, `content` (`string` or `{ math, id?, color?, range? }`) | `id`, `w` |
| `plane` | `x`, `y`, `window: [x0, x1, y0, y1]` | `id`, `w`, `h`, `names`, `rows`, `grid`, `axes`, `even` |
| `space` | `x`, `y` | `id`, `w`, `h`, `range`, `names`, `rows`, `even`, `grid` |
| `maps` | `x`, `y` | `id`, `w`, `h`, `name`, `range`, `at`, `rows` |
| `table` | `x`, `y` | `id`, `name`, `values`, `rows`, `changes` |
| `cells` | `x`, `y` | `id`, `rows`, `numbers`, `scale`, `same`, `zoom` |
| `net` | `x`, `y`, `name` | `id`, `w`, `h`, `layers`, `activation`, `learns` |
| `idea` | `title`, `items` (array of local item `id`s) | `id`, `color`, `mood` |

Colors: `ink`, `blue`, `teal`, `green`, `yellow`, `orange`, `red`, `pink`, `purple`, `gray`.

Inside `rows` of a `plane`, `space`, `maps`, `table`, or `cells`, each entry can be:
- A plain math string: `"sin(x)"`
- A live reference to a note's math line ID: `{ "ref": "fn", "color": "blue", "as": "line" }`
- A standalone styled formula: `{ "math": "x^2", "color": "red", "as": "fill" }`

---

## 3. Mermaid Example

Copy and press **`Ctrl+V`** anywhere on the board:

````mermaid
flowchart LR
  A["Name quantity: dx = 0.01"] --> B["Build pieces: v(t) dt"]
  B --> C["Sum them: sum v(t) dt"]
  C --> D["Drag dx → 0"]
````

---

## 4. SVG Example

Copy and press **`Ctrl+V`** anywhere on the board:

```svg
<svg viewBox="0 0 220 120" xmlns="http://www.w3.org/2000/svg">
  <rect width="220" height="120" rx="10" fill="#181d24"/>
  <circle cx="70" cy="60" r="34" fill="none" stroke="#38bdf8" stroke-width="3"/>
  <path d="M 110 60 L 145 60" stroke="#94a3b8" stroke-width="2.5"/>
  <rect x="155" y="26" width="38" height="68" fill="#10b981" fill-opacity="0.25" stroke="#10b981" stroke-width="2.5"/>
</svg>
```

> **Safety note:** Pasted SVGs are sanitized automatically (`<script>`, inline `on*` handlers, and `javascript:` links are stripped) before being rendered to a crisp 2× PNG image stored inside your board.
