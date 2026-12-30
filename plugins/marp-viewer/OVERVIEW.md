Marp Viewer previews [Marp](https://marp.app/) slide decks inside Paseo and redraws them when the files change.

## What it does

- Lists the Markdown files in the workspace that declare `marp: true`, or previews the Markdown file you have open, from the Command Center or a workspace / Explorer panel.
- Renders with marp-core, including custom themes from `.vscode/settings.json` (`markdown.marp.themes`) and `themes/` or `theme/` folders.
- Shows slides as a vertical list or one at a time, with slide numbers, keyboard navigation and a button that opens the source at the current slide.
- Loads images and GIFs as slides come into view. Video and audio load only when you press play.

## Access and safety

- Read-only. It never writes to the workspace.
- Only files inside the workspace are read, and only media and font types are sent to the viewer.
- Scripts, event handlers and iframes written in a deck are removed. The deck is shown in a sandboxed frame.
- Remote `https` images and fonts referenced by a deck (including emoji from cdn.jsdelivr.net) are fetched by your app.

## Limits

- No export, editing or presenter mode.
- It does not register as the default viewer for `.md` files.
- Files larger than 200 MB and `http://` images are not shown.
