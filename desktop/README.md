# MU Online Solo Classic — Offline Desktop Edition (Electron)

Wraps the self-contained WebAssembly client and WebAssembly GameServer inside a standalone Electron desktop application for **Windows** and **macOS**, with:

- **Zero-network local loopback HTTP server (`http://127.0.0.1`)** (Secure Context for Web Crypto AES-256-GCM, WebAssembly streaming, Web Workers, and optional online promo/analytics when connected to the internet).
- **Local disk saves** stored outside browser storage (`%APPDATA%\MU Online Solo Classic\saves\` on Windows, `~/Library/Application Support/MU Online Solo Classic/saves/` on macOS) with atomic writes and `.bak` rolling backups.
- **Portable mode support**: placing a `portable.txt` file next to the executable (or using a portable launcher) stores saves in `./saves` beside the binary.
- **Graceful auto-save on quit**: closing the window, `Alt+F4`, or `Cmd+Q` flushes active GameServer state and writes encrypted `.musav` files before exiting.
- **Unthrottled background execution**: keeps the 20 TPS GameServer tick loop and AFK auto-attack running when minimized.

---

## Prerequisites

1. **Node.js 18+** (`npm` included)
2. **Game Assets (`web/shell_login.data`, ~210 MB)**:
   Ensure Git LFS assets are present before running or packaging:
   ```bash
   git lfs pull
   # or if downloaded as ZIP:
   node web/fetch-assets.cjs
   ```
3. Install desktop dependencies:
   ```bash
   cd desktop
   npm install
   ```

---

## Run Locally

```bash
cd desktop
npm start
```

For DevTools debugging:
```bash
npm run start:dev
```

---

## Building Local Releases

Output artifacts are written to `desktop/dist/`.

### Windows (run on Windows)

Builds both an NSIS installer (`.exe`) and a portable `.zip`:
```bash
cd desktop
npm run dist:win
```

### macOS (run on macOS)

Builds `.dmg` and `.zip` for both **Apple Silicon (`arm64`)** and **Intel (`x64`)**:
```bash
cd desktop
npm run dist:mac
```

> **Note for unsigned macOS builds:** Without an Apple Developer ID certificate and notarization, macOS Gatekeeper warns on first launch. Players can launch by Right-clicking the app → **Open**, or running:
> ```bash
> xattr -cr "/Applications/MU Online Solo Classic.app"
> ```
