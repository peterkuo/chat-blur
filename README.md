# Chat Blur Stitch

Live app: **https://peterkuo.github.io/chat-blur/**

More tools: **https://peterkuo.github.io/webApps/**

A lightweight, 100% local browser utility for redacting LINE, Threads, or Instagram chat screenshots and stitching up to 6 screenshots into a seamless long PNG.

## What it does

- **Semi-automatic redaction (no brittle AI guessing):** Batch-cover the left avatar column and top name bar across all imported screenshots using simple sliders, choosing between **Mosaic** (irreversible pixelation) or **Solid** color masks.
- **Manual redaction boxes:** Switch to **Draw mask** and drag over any real name, handle, or phone number inside a chat bubble. Drag across seams to mask multiple screenshots in one gesture. Tap a mask to select it, then delete it as a group, or press **Undo** (`Ctrl/⌘+Z`).
- **Overlap seam trimming & reordering:** Adjust top/bottom crop percentages on each screenshot (`−0.5%` / `+0.5%` fine nudges included) to stitch repeated messages cleanly. Preview seam guides never appear in the exported PNG.
- **iOS Safari crash protection:** Output defaults to a safe max width of `1080 px` and enforces a strict `12 MP` / `14,000 px` height cap (well below iOS Safari's ~16.7 MP canvas limit). Longer conversations automatically downscale safely or switch to **Auto-split** mode to download multiple crisp PNG parts.
- **Built-in sample chat:** Click **Try sample chat** to test batch redaction, seam trimming, and export immediately with fictitious messages.

## Privacy & local processing

All decoding, redacting, stitching, and PNG encoding run locally in your browser using HTML5 Canvas. Screenshots are **never uploaded** and **never written to `localStorage`**. Only your language and tool preferences are saved locally, one setting per key (wrapped in `try/catch`).

On the official site, [GoatCounter](https://www.goatcounter.com/help/privacy) counts online page visits under the fixed path `/chat-blur/` with a fixed title and random cache buster. URL parameters, fragments, user actions, and screenshots are excluded. Local previews, offline launches, and downloaded HTML files skip counting.

## Offline use & updates

- **Browser tabs** check for a newer release when opened or reloaded.
- **Installed Home Screen apps** (iOS Safari *Share → Add to Home Screen*; Android Chrome *⋮ → Install / Add to Home screen*) keep a separate copy and only update when you tap **? → Check for updates and install**.
- **Standalone offline HTML:** Press `Ctrl+S` / `⌘S` or open **? → Download offline HTML** to save a single portable file that works completely offline and never auto-updates.

## Languages

Supports 18 languages (`en`, `zh-TW`, `zh-CN`, `ja`, `ko`, `es`, `pt`, `fr`, `de`, `it`, `ru`, `tr`, `ar` RTL, `hi`, `bn`, `id`, `vi`, `th`). Automatic mode follows the browser's primary language (`navigator.languages[0]`), falling back to English if unsupported.

## Limits

- Up to **6 screenshots** per stitch session.
- Imported images are downscaled to at most `1440 px` wide in memory to keep mobile browsers responsive.
- Clipboard image copy requires browser `ClipboardItem` support; PNG download always works.

## Development

Requires Node.js 22.15+ or 24+ and Git. Run from the project root:

```sh
node tools/icons.mjs
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/preview.mjs
```

`v001` is labeled **`v001 · Beta`** in the page header while awaiting real-device polish across all mobile browsers.

## Author and license

I write under the pen name TaiOne, which sounds like Taiwan. If these little tools make your day a bit easier, I hope they’ll bring Taiwan a little closer to your heart.

[MIT License](LICENSE) · [Handoff](docs/HANDOFF.md) · [Source](https://github.com/peterkuo/chat-blur)
