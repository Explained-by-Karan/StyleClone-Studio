# Skill File Generator

A Windows desktop app that takes a **single YouTube video URL**, reverse-engineers its complete editing, motion graphics, cinematography, typography, pacing, and sound design style, and exports a standalone, reusable **`SKILL.md`** file you can attach alongside your own raw footage, script, topic, or voiceover to recreate that exact editing style on any new video.

## Follow & Subscribe
Enjoying **HighRes**? Subscribe to **KarranExplains** on YouTube for more tech fixes, AI workflows, and PC guides:

[![Subscribe on YouTube](https://img.shields.io/badge/Subscribe_on_YouTube-KarranExplains-FF0000?style=for-the-badge&logo=youtube&logoColor=white)](https://www.youtube.com/@KarranExplains)

## How It Works (3 Steps)

1. **Paste a YouTube Link:** Drop any single video URL (`youtube.com/watch?v=...`, `youtu.be/...`, or `youtube.com/shorts/...`) into the centered search bar and press **Enter**.
2. **Auto-Analyze:** StyleClone extracts metadata, transcript, keyframes, scene cuts, and audio telemetry (`yt-dlp` + `ffmpeg`), then runs a two-stage AI reverse-engineering pipeline with live progress and retry/fallback protection.
3. **Download Standalone `SKILL.md`:** Review the rendered `SKILL.md` and `Style Blueprint` tabs, check automatic YAML & placeholder validation (with one-click **Auto-Fix**), and save or copy your standalone `SKILL.md`.

---

## Download for Windows

Grab the latest installers from the **[GitHub Releases](../../releases)** page:

| Package | File | Description |
| --- | --- | --- |
| **Windows Installer** *(Recommended)* | `StyleClone-Studio-Setup-1.0.0.exe` | Standard setup wizard with install-folder picker, Desktop & Start Menu shortcuts, and safe updates that preserve your settings & history. |
| **Portable Executable** | `StyleClone Studio-1.0.0-portable.exe` | Single standalone `.exe` — no installation required. |

> **Media tools:** On startup, StyleClone checks for `yt-dlp.exe`, `ffmpeg.exe`, and `ffprobe.exe` in `resources/bin/`, `%APPDATA%\StyleCloneStudio\bin\`, and your system `PATH`. If any tool is missing, use the built-in **Auto-Download** button (and one-click **Update yt-dlp** in Settings).

---

## Supported AI Backends

Switch anytime in **Settings → AI Provider**:

### 1. Google Gemini Multimodal API *(Recommended)*
- **Auto-Tier & Model Detection:** Paste your key to probe `ai.models.list()`, rank available `generateContent` models (`-pro` / flagship → `-flash` → `-flash-lite`), and build a resilient fallback chain automatically (or lock any custom model ID manually).
- **3 Analysis Modes:**
  - **Fast (Keyframe Contact Sheets — ~30s)** *(Default · Free-tier friendly)* — sends timestamped 2×2 JPEG contact sheets + `ffmpeg` telemetry + transcript directly (~4k tokens instead of 150k+).
  - **Direct YouTube URL (Web-Speed — ~1–2 min)** — passes the YouTube URL directly to Gemini without downloading or uploading MP4.
  - **Full Uploaded Video (Deepest Motion Audit)** — uploads the MP4 via Gemini File API (automatically transcoded to lightweight 720p @ 12fps + `MEDIA_RESOLUTION_LOW` for videos over 5 minutes), and deletes the remote file immediately after processing.
- **Resilient Streaming & Fallback:** Uses `generateContentStream()` with thinking-safe timeouts, `503`/`429` retries, stream-truncation recovery, and automatic fallback to Direct YouTube URL mode if `yt-dlp` hits YouTube bot-checks or `403`.
- Optional `--cookies-from-browser` dropdown (`chrome`, `edge`, `firefox`, `brave`) in **Settings → Media & Tools**.

### 2. Local Open-Weight VLM (Ollama / LM Studio)
- Works completely offline via any OpenAI-compatible `/v1/chat/completions` endpoint (e.g., `http://localhost:11434/v1` or `http://localhost:1234/v1`) with vision models like `qwen2.5-vl` or `gemma3`.
- Sends timestamped keyframe contact sheets + transcript + `ffmpeg` cut/loudness telemetry.

---

## Security & Local Storage

- API keys are encrypted locally using Electron's `safeStorage` (Windows DPAPI).
- Settings, History, and generated `.md` files live in `%APPDATA%\StyleCloneStudio\`.
- Temporary downloaded `.mp4` files and extracted keyframes are automatically deleted after every run (and on Cancel).
- External links open safely in your default browser — never inside the Electron window.

---

## Developer Setup & Build Commands

### Prerequisites
- **Node.js** 20+
- **Windows 10/11** (for NSIS installer & portable `.exe` builds)

> **PowerShell tip:** If execution policy blocks `npm`, use `npm.cmd` instead.

```bash
# Install dependencies
npm install

# Run in development mode (Vite HMR + Electron)
npm run dev

# Typecheck renderer + main process
npm run typecheck

# Compile main + renderer production bundles
npm run build

# Package Windows NSIS installer + portable .exe into ./release/
npm run build:win
```

To bundle `yt-dlp.exe`, `ffmpeg.exe`, and `ffprobe.exe` directly into the installer, place them in `resources/bin/` before running `npm run build:win`.

---

## Project Structure

```text
src/
├── prompts/
│   ├── stage1_single_video_blueprint.md   # 13-phase reverse-engineering prompt
│   └── stage2_skill_compiler.md           # Standalone 12-section SKILL.md compiler
├── shared/
│   └── types.ts                           # Shared IPC contracts & data models
├── main/
│   ├── index.ts                           # Electron main process & IPC handlers
│   ├── preload.ts                         # Typed contextBridge API
│   ├── store.ts                           # safeStorage settings & History persistence
│   ├── binaries.ts                        # yt-dlp/ffmpeg/ffprobe detection, download & update
│   ├── urlValidator.ts                    # Strict single-video YouTube URL validator
│   ├── mediaEngine.ts                     # yt-dlp ingest + ffprobe/ffmpeg telemetry & sheets
│   ├── prompts.ts                         # Dev/packaged prompt template loader
│   ├── validator.ts                       # Fence stripping, YAML validation, placeholder scan
│   ├── pipeline.ts                        # 5-step orchestrator, cancellation, cleanup, auto-fix
│   └── providers/
│       ├── gemini.ts                      # Gemini streaming, tier detection & fallback engine
│       └── localVlm.ts                    # Ollama / LM Studio OpenAI-compatible VLM client
└── renderer/
    ├── main.tsx
    ├── index.css
    ├── App.tsx
    ├── lib/format.ts
    └── components/
        ├── TitleBar.tsx                   # Custom frameless Windows titlebar
        ├── SubscribeModal.tsx             # Centered launch YouTube popup
        ├── HistoryDrawer.tsx              # Collapsible past SKILL.md history sidebar
        ├── HomeView.tsx                   # Centered single-video URL input screen
        ├── ProgressView.tsx               # 5-step tracker + telemetry strip + live console
        ├── DeliveryView.tsx               # SKILL.md / Blueprint tabs + actions + Auto-Fix
        ├── SettingsModal.tsx              # Provider, Analysis Mode, Media/Tools & Prompts
        └── MarkdownPreview.tsx            # Rendered GFM + YAML card + Raw toggle
```

---

## License

MIT — Built by [Karan](https://www.youtube.com/channel/UCckdQhdIb1xHqFdeVBmLPwg).
