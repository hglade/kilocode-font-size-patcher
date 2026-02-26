# KiloCode Font Size Patcher - Technical Details (for Developers)

This document describes the internal mechanics of the extension.

## What Exactly Gets Patched

The extension finds the installed `kilocode.kilo-code` version and works with the file:

`<extensionPath>/webview-ui/build/assets/index.css`

Where `<extensionPath>` is the actual path to the current `kilocode.kilo-code-*` version in your VS Code extensions folder.

Current built-in patch (from `src/extension.ts`):

```css
/* KILO CUSTOM PATCH APPLIED */

/* === BEGIN: custom CSS patch === */
html { --vscode-font-size: <kilocodeCssPatcher.fontSizePx value>px !important; }
/* === END: custom CSS patch === */
```

## How the Extension Works

1) On activation (`onStartupFinished`):
- Looks for the `kilocode.kilo-code` extension.
- Checks whether the current version was patched before (via `globalState`, key `kilocodePatchedVersion`).
- If the version is new, adds the patch.
- If the patch already exists but `kilocodeCssPatcher.fontSizePx` changed, updates the existing block.

2) While VS Code is running:
- Sets `fs.watch` on the directory that contains extension folders.
- Tracks new folders with the `kilocode.kilo-code-` prefix.
- Uses a **300 ms** debounce to process a burst of events for one directory.
- When a new version appears, tries to patch its `index.css`.

3) On setting changes:
- Subscribes to changes of `kilocodeCssPatcher.fontSizePx`.
- When the value changes, forcibly rechecks the active version and updates the already inserted patch block.

4) Manual command:
- `KiloCode Font Size Patcher: Patch Now`
- Forcibly runs validation for the current active version.
- Shows `Kilocode CSS patched (forced).` or `Kilocode CSS already up-to-date.`.

## Important Limitations

- If `kilocode.kilo-code` is not installed, the watcher is not created either.
- If `index.css` already contains the `/* KILO CUSTOM PATCH APPLIED */` marker, the extension does not duplicate the block and updates it when the font size changes.
- `Patch Now` bypasses the version check and brings the CSS to the current state for the current `kilocodeCssPatcher.fontSizePx`.
- After updating the target extension, VS Code usually requires **Reload Window**; this is VS Code behavior.

## Build, Package, and Run

### Build `.vsix` from Sources

```powershell
npm install
npm run compile
npm run package
```

Then install the resulting `.vsix` via **Install from VSIX...**.

### Run in Development Mode

```powershell
npm install
npm run compile
```

Then press `F5` in VS Code (the Extension Development Host will open).

## Configuration

Configuration key:

- `kilocodeCssPatcher.fontSizePx` (integer, default `15`)
