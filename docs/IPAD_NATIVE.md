# Native iPadOS Build & Signing Guide

This guide covers building the optional native Tauri 2 iPadOS wrapper for Math Playground on macOS.

> **Separate signing track:** Native iPadOS distribution requires macOS, Xcode, and an Apple Developer Program team. Web/PWA and desktop (Windows/macOS/Linux) releases ship independently and are **not** blocked by iPadOS signing.

## Prerequisites

- macOS with Xcode 15.4+ (Xcode 16+ recommended for iOS 18 / Apple Pencil Pro SDKs)
- Rust toolchain with iOS targets (`rustup target add aarch64-apple-ios aarch64-apple-ios-sim`)
- Node.js 20+ and CocoaPods (`brew install cocoapods`)
- An Apple Developer Team ID (free personal team works for local device testing; paid team required for TestFlight/App Store)

## 1. Initialize the Tauri iOS Project

From the repository root on macOS:

```bash
npm install
npx tauri ios init
```

Desktop-only Rust modules (`sync_server`, `autosave_open_folder`, and `local-ip-address`) are already gated behind `#[cfg(desktop)]` in `src-tauri/Cargo.toml` and `src-tauri/src/lib.rs`, while board storage, tombstones, and keyring secrets remain active on iOS.

## 2. Merge `Info.plist.template`

Merge the keys from [src-tauri/ios/Info.plist.template](../src-tauri/ios/Info.plist.template) into the generated `src-tauri/gen/apple/<AppName>_iOS/Info.plist`:

- `NSLocalNetworkUsageDescription` and `NSBonjourServices` (`_http._tcp`) for local Wi-Fi sync with Math Playground Desktop
- `UIFileSharingEnabled` and `LSSupportsOpeningDocumentsInPlace` for iPadOS Files app access
- `UIRequiresFullScreen = false` for Split View, Slide Over, and Stage Manager
- `CFBundleDocumentTypes` and `UTExportedTypeDeclarations` for `.board.json` (`dev.arsitur.math-playground.board`)

## 3. Wire `PencilInteractionPlugin.swift`

1. Add [src-tauri/ios/PencilInteractionPlugin.swift](../src-tauri/ios/PencilInteractionPlugin.swift) to the generated Xcode iOS app target (`Compile Sources`).
2. After creating the `WKWebView`, retain an instance of `PencilInteractionPlugin(webView: webView)` and call `attach()`.
3. On teardown, call `detach()`.

Events emitted into the WebView are consumed automatically by [src/lib/board/pencil-bridge.ts](../src/lib/board/pencil-bridge.ts):

- `pencil://double-tap` (iOS 12.1+): toggles Eraser ↔ last drawing tool (`pen` or `marker`)
- `pencil://squeeze` (iOS 17.5+, Apple Pencil Pro): sends `phase` (`began` / `changed` / `ended` / `cancelled`), hover pose `(x, y)` in WebView coordinates, and `preferredSqueezeAction`

On standard web browsers and desktop builds where `isTauriApp()` is false (or no Pencil interaction is attached), `initPencilBridge()` is a safe no-op.

## 4. Build, Sign & Run

Open the generated Xcode workspace or use the Tauri CLI:

```bash
npx tauri ios dev --open
# or archive for TestFlight / device install:
npx tauri ios build --export-method debugging
```

Select your Apple Developer Team under **Signing & Capabilities** in Xcode and deploy to an iPad running iPadOS 17.5+ to test Apple Pencil Pro Squeeze alongside double-tap.

## Option B: Build Unsigned `.ipa` on GitHub Actions (No Mac Required)

If you don't have a Mac, run the manual **`Build iPadOS Unsigned IPA`** workflow in the GitHub repository's **Actions** tab (`.github/workflows/ios-build.yml`):

1. Trigger **Run workflow** on `main` (runs on `macos-latest`).
2. Download the **`MathPlayground-iPadOS-unsigned`** artifact containing `MathPlayground-iPadOS-unsigned.ipa`.
3. Sideload it onto your iPad using **SideStore**, **AltStore**, or **Sideloadly** (with your free Apple ID).
4. In the installed iPad app, open **Settings → Connect**, paste your PC's Wi-Fi pairing link (`http://<pc-ip>:5180/#sync=<token>`), and tap **Connect** for full-screen native live sync.
