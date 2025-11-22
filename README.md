# FileMaker Web Viewer Text Diff

Side‑by‑side, word‑level diffs for arrays of text items inside a FileMaker Web Viewer. Each item renders in its own independent block with Accept/Reject/Undo, inline editing, and a single Save/Cancel handoff back to FileMaker.

Features
- Independent diff blocks per item; first block expanded by default.
- Side‑by‑side, word‑level diffs (Diff2Html + diff).
- Per‑item controls: Accept, Reject, Undo, Edit (with Update Preview).
- Global Save/Cancel buttons.
- Single FileMaker callback for Save/Cancel: Diff_SaveOrCancel.
- Order-aware: maintains item ordering and returns final order on save.
- Built with Vite; single-file production build for easy inlining.

Requirements
- Node.js and npm (dev server and build).
- FileMaker Pro (to host the Web Viewer and receive callbacks).
- Optional macOS helpers used by dev utilities (pbcopy/osascript in generate-script-steps).

Quick Start
1. npm install
2. npm start
3. Open your FileMaker layout with a Web Viewer pointing at http://localhost:1234 (or load index.html directly), then call window.loadWidget(...) with your data.

What gets built
- Vite + vite-plugin-singlefile produce a fully inlined dist/index.html for offline use in FileMaker.
- npm run deploy-to-fm builds and opens an fmp:// URL to run your UploadToHTML script, passing the built file path.

Configuration
- widget.config.cjs
  - widgetName: label for the widget.
  - server: FileMaker host for fmp:// URLs.
  - file: FileMaker file name.
  - uploadScript: FileMaker script that accepts a JSON param { widgetName, thePath }.

Development scripts
- npm start — run dev server at http://localhost:1234
- npm run start-fm-dev — triggers your FileMaker Dev script to enable dev mode (uses fmp://).
- npm run reload — triggers your FileMaker Reload script (uses fmp://).
- npm run build — production single-file build to dist/index.html
- npm run upload — opens an fmp:// URL to call uploadScript with the built file path.
- npm run deploy-to-fm — build then upload.

Web Viewer HTML
index.html includes:
- ./src/style.css
- diff@5 (CDN)
- diff2html-ui-base (CDN)
- Module script importing ./src/index.js

Browser API exposed to FileMaker
- window.loadWidget(payload)
  - payload shape:
    {
      title?: string,
      type?: string|null,
      original: Array<{ PrimaryKey: string, Title: string, Body: string }>,
      edited:   Array<{ PrimaryKey: string, Title: string, Body: string }>,
      originalOrder?: string[], // list of PrimaryKey in baseline order
      editedOrder?: string[]    // list of PrimaryKey in edited order
    }
  - Notes:
    - Items are paired by PrimaryKey (with ordering rules to visualize adds/moves/removals).
    - Titles are used as filenames in the diff headers.
- window.hasUnsavedChanges(): boolean — indicates if there are staged changes.
- window.getUnsavedChanges(): object[] — diagnostic dump of staged changes (optional).

Save/Cancel handoff to FileMaker
- Global Save calls FileMaker script Diff_SaveOrCancel with:
  {
    action: "save",
    type: string|null,
    result: Array<
      | { action: "create", Title: string, Body: string, tempKey?: string }
      | { action: "update", PrimaryKey: string, Title: string, Body: string }
      | { action: "delete", PrimaryKey: string }
    >,
    order: string[] // final PrimaryKey order after applying accepted changes
  }
- Global Cancel calls Diff_SaveOrCancel with:
  { action: "cancel", type: string|null, result: [] }

UI Behavior
- Accept/Reject decisions are staged locally and included in the next Save batch.
- Undo reverses the last decision on that item.
- Edit opens a simple editor for the right-hand (edited) text; Update Preview re-renders the diff.
- Items with no content differences display a “No changes” badge; Accept/Reject are hidden for unchanged updates.
- Sticky file headers and synchronized scroll are applied within each block.

Tech Notes
- Diff generation prefers Diff.createTwoFilesPatch (from diff@5) for cleaner context; falls back to a basic unified format if the library is unavailable.
- Build uses vite-plugin-singlefile to inline all assets into one HTML file.

License
MIT
