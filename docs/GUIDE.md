# Beginner's Guide — Start in 2 Minutes

If Math Playground looks intimidating at first glance, relax: you only need to know **three things** to get 90% of the magic out of it.

1. **Double-click** anywhere to write a note or equation.
2. **Drag any number** to watch everything that depends on it move live.
3. **Press `/`** whenever you forget where something is.

---

## 1. How to Open or Download It

### Fastest: Use it in your browser
Open the [live web demo](https://arsitur.github.io/math-playground/). It loads locally in your browser and works offline after the first visit — no account, no signup, no server.

### Desktop App (Windows, macOS, Linux)
1. Go to the [Releases page](https://github.com/Arsitur/math-playground/releases).
2. Download the installer for your system:
   - **Windows:** `.msi` or `-setup.exe`
   - **macOS:** `.dmg`
   - **Linux:** `.AppImage` or `.deb`
3. Open it. Everything you create is **automatically saved** both inside the app and as backup `.board.json` files in **`Documents/Math Playground`**.

*(On Chrome/Edge in the browser, you can also click the **Folder** icon on the **Boards** page to pick a local backup folder.)*

### iPad & Drawing Tablets
- Open the site in Safari on your iPad → **Share → Add to Home Screen** for a full-screen offline app.
- As soon as you touch the screen with an Apple Pencil, **palm rejection** turns on automatically (one finger pans, the Pencil writes).
- **Two-finger tap** = Undo · **Three-finger tap** = Redo · **Pinch** = Zoom.
- Long-press anywhere for the context menu.

---

## 2. Your First 5 Minutes

Double-click empty space and try typing these lines one under another:

```text
dx = 0.25
x = 0 -> 3
f(x) = x^2
sum f(x) dx
```

Now:
- **Drag `0.25` left and right** — `sum f(x) dx` updates instantly as the step size changes!
- Put `f(x) dx` **on a plane** (press `G` or click the view button next to the line) to see the actual rectangles under the curve.
- Type `dx -> 0` on its own line and hit **Play** to watch the strips shrink in real time.

Not sure where to start? Open **Examples** from the top-left grid button and take apart any of the **42 interactive boards** (from *Area of a circle* to *How attention works in transformers*). An example doesn't even save to your Boards list until you edit something.

---

## 3. Paste Diagrams Straight from AI (`Ctrl+V`)

Don't want to type out equations or boxes yourself? Copy any **Mermaid diagram**, **SVG**, or **live Math Playground JSON diagram**, click an empty part of the board, and press **`Ctrl+V`**.

You can also drag `.svg`, `.mmd`, or `.mermaid` files straight onto the board. See [docs/DIAGRAMS.md](DIAGRAMS.md) for copy-paste examples and a prompt you can give any AI chat.

---

## 4. Where Your Boards Are Saved (Auto-Save)

- Every edit saves automatically within a fraction of a second (you'll see a subtle `Saving…` label only while a write is in progress).
- **Desktop app:** boards are mirrored to **`Documents/Math Playground/<Name> [<id>].board.json`**. You can back up that folder with Git, Syncthing, Dropbox, or Obsidian — and if app storage is ever cleared, Math Playground automatically restores from that folder.
- **Browser:** boards live in IndexedDB on your device. Use **Boards → Folder icon** (Chrome/Edge) to mirror them to a real disk folder, or **Boards → Export all boards** anytime to download one backup file with full history and pictures.

---

## 5. Handy Shortcuts

| Key | What it does |
| --- | --- |
| **`/`** or **`Ctrl+K`** | Search and run any command |
| **`?`** | Show all keyboard shortcuts |
| **Double-click** | Start a new note right there (or enter an object) |
| **`V`** / **`H`** | Select / Hand pan tool |
| **`P`** / **`Y`** / **`E`** | Pen / Highlighter / Eraser |
| **`T`** / **`M`** | Text note / Math line |
| **`G`** | Add a 2D plane |
| **`I`** | New Idea frame (or wrap selection — scopes names like `f` and `x`!) |
| **`B`** | Branch a copy to try a wild "what if" |
| **`J`** | *How did I get here* — trace where an idea came from |
| **`Shift+T`** | Time-travel replay of the entire board |
| **`Shift+I`** | Open All Ideas index |
| **`N`** | Reroll all random values at once |
| **`Ctrl+Z` / `Ctrl+Shift+Z`** | Undo / Redo |
| **`Shift+1` / `Shift+2`** | Fit whole board / Fit selection |

---

## 6. FAQ

**Does it send my notes or equations to any server?**
No. Everything runs 100% locally on your device.

**I typed a formula and got a warning instead of a number — is it broken?**
Probably not! Math Playground prefers saying *"this takes too long"* or *"this settles too slowly to tell"* over silently giving you a wrong answer. Double-check the full language guide in [docs/LANGUAGE.md](LANGUAGE.md).

**Can I use it for drawing rough shapes with a mouse or stylus?**
Yes! Draw a messy line, circle, ellipse, rectangle, or triangle — it snaps cleanly while staying erasable ink.

**How do I switch between dark and light mode?**
Use the sun/moon button on the Boards page, or press `/` and type `theme`.
