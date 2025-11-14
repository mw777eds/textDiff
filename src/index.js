/**
 * Entry point for the FileMaker Web Viewer diff UI.
 * Renders independent side-by-side, word-level diffs per prompt using diff2html.
 */

function ensureString(val) {
  if (val === null || val === undefined) return "";
  return String(val);
}

function sanitizeTitle(title) {
  const t = ensureString(title);
  // Replace path separators and control chars to keep a safe "filename" for diff headers
  return t.replace(/[/\\<>:"|?*\u0000-\u001F]/g, "_");
}

function ensureTrailingNewline(text) {
  const s = ensureString(text);
  return s.endsWith("\n") ? s : s + "\n";
}

function buildUnifiedDiff(original, edited, title) {
  const file = sanitizeTitle(title || "Untitled");

  const oStr = ensureString(original);
  const eStr = ensureString(edited);

  // Split into lines and drop trailing sentinel empty line (from final newline)
  let oArr = oStr.split("\n");
  if (oArr.length && oArr[oArr.length - 1] === "") oArr.pop();

  let eArr = eStr.split("\n");
  if (eArr.length && eArr[eArr.length - 1] === "") eArr.pop();

  const oldCount = oArr.length;
  const newCount = eArr.length;
  const oldStart = oldCount ? 1 : 0;
  const newStart = newCount ? 1 : 0;

  const minusLines = oArr.map((l) => `-${l}`);
  const plusLines = eArr.map((l) => `+${l}`);

  // Proper unified diff hunk header with ranges
  const hunk = `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`;

  const diff = [
    `diff --git a/${file} b/${file}`,
    `--- a/${file}`,
    `+++ b/${file}`,
    hunk,
    ...minusLines,
    ...plusLines,
    "" // final newline
  ].join("\n");

  return diff;
}

function pairByIndex(originalArr, editedArr) {
  const maxLen = Math.max(originalArr.length, editedArr.length);
  const pairs = [];
  for (let i = 0; i < maxLen; i++) {
    const left = originalArr[i] || {};
    const right = editedArr[i] || {};
    pairs.push({
      title: ensureString(right.Title || left.Title || `Prompt ${i + 1}`),
      original: ensureString(left.Prompt || ""),
      edited: ensureString(right.Prompt || "")
    });
  }
  return pairs;
}

function renderDiffBlocks(pairs) {
  const container = document.getElementById("diff-container");
  if (!container) return;

  container.innerHTML = "";

  pairs.forEach((pair, i) => {
    const div = document.createElement("div");
    div.id = `diff-${i}`;
    div.className = "diff-block";
    container.appendChild(div);

    const diffString = buildUnifiedDiff(pair.original, pair.edited, pair.title);

    // Diff2HtmlUI is provided by the CDN script include on window
    const ui = new window.Diff2HtmlUI(div, diffString, {
      drawFileList: true,
      matching: "words",
      outputFormat: "side-by-side",
      synchronisedScroll: true,
      highlight: false,
      stickyFileHeaders: true,
      fileListToggle: false,
      fileListStartVisible: false,
      fileContentToggle: true
    });

    ui.draw();
  });
}

function init() {
  // Ensure a container exists; index.html provides one, but guard just in case.
  if (!document.getElementById("diff-container")) {
    const app = document.getElementById("app") || document.body;
    const container = document.createElement("div");
    container.id = "diff-container";
    app.appendChild(container);
  }
  const btn = document.getElementById("run-example");
  if (btn && typeof window.loadWidgetExampleTwo === "function") {
    btn.addEventListener("click", () => window.loadWidgetExampleTwo());
  }
  console.log("Diff UI initialized");
}

document.addEventListener("DOMContentLoaded", init);

// This function is called by FileMaker with either a JSON string or object:
// { original: [...], edited: [...] }
window.loadWidget = function (payload) {
  try {
    const data = typeof payload === "string" ? JSON.parse(payload) : payload || {};
    const original = Array.isArray(data.original) ? data.original : [];
    const edited = Array.isArray(data.edited) ? data.edited : [];
    const pairs = pairByIndex(original, edited);
    renderDiffBlocks(pairs);
  } catch (err) {
    console.error("Failed to load widget data:", err);
  }
};

window.loadWidgetExampleTwo = function () {
  window.loadWidget({
    original: [
      { Title: "Greeting", Prompt: "Hello, how are you?" },
      { Title: "Reminder", Prompt: "Don't forget the meeting today." }
    ],
    edited: [
      { Title: "Greeting", Prompt: "Hello, how are you doing today?" },
      { Title: "Reminder", Prompt: "Don't forget the 3 PM meeting today." }
    ]
  });
};
