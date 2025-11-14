/**
 * Entry point for the FileMaker Web Viewer diff UI.
 * Renders independent side-by-side, word-level diffs per prompt using diff2html.
 */

let currentPairs = [];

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

  // If identical, emit a context-only hunk so both panes show the text
  if (oStr === eStr) {
    const lines = oStr.split("\n");
    if (lines.length && lines[lines.length - 1] === "") lines.pop();
    const count = lines.length;
    const start = count ? 1 : 0;
    const hunk = `@@ -${start},${count} +${start},${count} @@`;
    return [
      `--- a/${file}`,
      `+++ b/${file}`,
      hunk,
      ...lines.map((l) => ` ${l}`),
      ""
    ].join("\n");
  }

  const DiffLib = window.Diff || window.JsDiff;
  if (DiffLib && typeof DiffLib.createTwoFilesPatch === "function") {
    // Include neutral context lines so unchanged lines are not colored
    return DiffLib.createTwoFilesPatch(
      `a/${file}`,
      `b/${file}`,
      oStr,
      eStr,
      "",
      "",
      { context: 3 }
    );
  }

  // Fallback if diff lib is unavailable (will color all lines as changed)
  const oArr = oStr.split("\n");
  if (oArr.length && oArr[oArr.length - 1] === "") oArr.pop();
  const eArr = eStr.split("\n");
  if (eArr.length && eArr[eArr.length - 1] === "") eArr.pop();

  const oldCount = oArr.length;
  const newCount = eArr.length;
  const oldStart = oldCount ? 1 : 0;
  const newStart = newCount ? 1 : 0;

  const hunk = `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`;

  return [
    `--- a/${file}`,
    `+++ b/${file}`,
    hunk,
    ...oArr.map((l) => `-${l}`),
    ...eArr.map((l) => `+${l}`),
    ""
  ].join("\n");
}

function pairByIndex(originalArr, editedArr) {
  const maxLen = Math.max(originalArr.length, editedArr.length);
  const pairs = [];
  for (let i = 0; i < maxLen; i++) {
    const left = originalArr[i] || {};
    const right = editedArr[i] || {};
    const orig = ensureString(left.Prompt || "");
    const edit = ensureString(right.Prompt || "");
    pairs.push({
      primaryKey: ensureString(right.PrimaryKey || left.PrimaryKey || ""),
      title: ensureString(right.Title || left.Title || `Prompt ${i + 1}`),
      original: orig,
      edited: edit,
      isUnchanged: orig === edit
    });
  }
  return pairs;
}

function renderOneDiff(targetElem, pair) {
  targetElem.innerHTML = "";
  const diffString = buildUnifiedDiff(pair.original, pair.edited, pair.title);

  // Diff2HtmlUI is provided by the CDN script include on window
  const ui = new window.Diff2HtmlUI(targetElem, diffString, {
    drawFileList: false,
    matching: "words",
    outputFormat: "side-by-side",
    synchronisedScroll: true,
    highlight: false,
    stickyFileHeaders: true,
    fileListToggle: false,
    fileListStartVisible: false,
    fileContentToggle: false
  });

  try {
    ui.draw();
  } catch (e) {
    console.error("Diff2HtmlUI draw failed:", e, { title: pair.title, pk: pair.primaryKey });
  }
}

function sendToFileMaker(action, pair, chosenText) {
  const payload = {
    action,
    PrimaryKey: pair.primaryKey,
    Title: pair.title,
    Prompt: ensureString(chosenText)
  };

  const scripts = window.FM_SCRIPTS || {
    accept: "WebViewer Accept Prompt Changes",
    reject: "WebViewer Reject Prompt Changes"
  };
  const scriptName = action === "accept" ? scripts.accept : scripts.reject;

  if (window.FileMaker && typeof window.FileMaker.PerformScript === "function") {
    window.FileMaker.PerformScript(scriptName, JSON.stringify(payload));
  } else {
    console.log(`[FM callback] ${scriptName}:`, payload);
  }
}

function renderDiffBlocks(pairs) {
  currentPairs = pairs.slice();

  const container = document.getElementById("diff-container");
  if (!container) return;

  container.innerHTML = "";

  pairs.forEach((pair, i) => {
    const block = document.createElement("div");
    block.className = "diff-block";
    block.dataset.index = String(i);

    // Header with title and controls
    const header = document.createElement("div");
    header.className = "diff-header";

    const titleEl = document.createElement("div");
    titleEl.className = "diff-title";
    titleEl.textContent = pair.title;

    const controls = document.createElement("div");
    controls.className = "diff-controls";

    const acceptBtn = document.createElement("button");
    acceptBtn.type = "button";
    acceptBtn.textContent = "Accept";
    acceptBtn.addEventListener("click", () => {
      const p = currentPairs[i];
      sendToFileMaker("accept", p, p.edited);
    });

    const rejectBtn = document.createElement("button");
    rejectBtn.type = "button";
    rejectBtn.textContent = "Reject";
    rejectBtn.addEventListener("click", () => {
      const p = currentPairs[i];
      sendToFileMaker("reject", p, p.original);
    });

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.textContent = "Edit";
    editBtn.addEventListener("click", () => {
      editor.style.display = editor.style.display === "none" ? "block" : "none";
      editBtn.textContent = editor.style.display === "none" ? "Edit" : "Hide Editor";
      textarea.value = currentPairs[i].edited;
    });

    const viewBtn = document.createElement("button");
    viewBtn.type = "button";
    viewBtn.textContent = "Hide";

    controls.appendChild(acceptBtn);
    controls.appendChild(rejectBtn);
    controls.appendChild(editBtn);
    controls.appendChild(viewBtn);

    if (pair.isUnchanged) {
      const badge = document.createElement("span");
      badge.className = "no-change-badge";
      badge.textContent = "No changes";
      titleEl.appendChild(badge);
    }

    header.appendChild(titleEl);
    header.appendChild(controls);

    // Editor area (hidden by default)
    const editor = document.createElement("div");
    editor.className = "editor";
    editor.style.display = "none";

    const textarea = document.createElement("textarea");
    textarea.placeholder = "Edit the right-side (edited) text...";

    const editorActions = document.createElement("div");
    editorActions.className = "editor-actions";

    const applyBtn = document.createElement("button");
    applyBtn.type = "button";
    applyBtn.textContent = "Update Preview";
    applyBtn.addEventListener("click", () => {
      // Update edited text
      currentPairs[i].edited = textarea.value;

      // Recalculate unchanged state
      const isUnchangedNow = ensureString(currentPairs[i].original) === ensureString(currentPairs[i].edited);
      currentPairs[i].isUnchanged = isUnchangedNow;

      // Update or remove the "No changes" badge
      let badge = titleEl.querySelector(".no-change-badge");
      if (isUnchangedNow) {
        if (!badge) {
          badge = document.createElement("span");
          badge.className = "no-change-badge";
          badge.textContent = "No changes";
          titleEl.appendChild(badge);
        }
      } else if (badge) {
        badge.remove();
      }

      // Re-render diff preview
      renderOneDiff(content, currentPairs[i]);

      // Collapse/expand based on current state
      if (isUnchangedNow) {
        content.style.display = "none";
        block.classList.add("viewed");
        viewBtn.textContent = "Show";
      } else {
        content.style.display = "";
        block.classList.remove("viewed");
        viewBtn.textContent = "Hide";
      }

      // Auto-close editor after applying
      editor.style.display = "none";
      editBtn.textContent = "Edit";
    });

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.textContent = "Discard";
    cancelBtn.addEventListener("click", () => {
      editor.style.display = "none";
      editBtn.textContent = "Edit";
      textarea.value = currentPairs[i].edited;
    });

    editorActions.appendChild(applyBtn);
    editorActions.appendChild(cancelBtn);

    editor.appendChild(textarea);
    editor.appendChild(editorActions);

    // Diff content area
    const content = document.createElement("div");
    content.className = "diff-content";

    // Toggle visibility of diff content (shared)
    function toggleVisibility() {
      const isHidden = content.style.display === "none";
      content.style.display = isHidden ? "" : "none";
      viewBtn.textContent = isHidden ? "Hide" : "Show";
      if (isHidden) {
        block.classList.remove("viewed");
      } else {
        block.classList.add("viewed");
      }
    }
    viewBtn.addEventListener("click", toggleVisibility);
    header.addEventListener("click", (e) => {
      // Ignore clicks that originate from the controls area/buttons
      if (e.target && e.target.closest && e.target.closest(".diff-controls")) return;
      toggleVisibility();
    });

    block.appendChild(header);
    block.appendChild(editor);
    block.appendChild(content);
    container.appendChild(block);

    // Render first so diff2html can measure, then collapse if unchanged
    renderOneDiff(content, pair);

    if (pair.isUnchanged) {
      content.style.display = "none";
      block.classList.add("viewed");
      viewBtn.textContent = "Show";
    }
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
      { PrimaryKey: "123", Title: "Greeting", Prompt: "Hello,\nHow are you?\nIt's nice to see you." },
      { PrimaryKey: "124", Title: "Reminder", Prompt: "Reminder:\nDon't forget the meeting today.\nThanks." },
      { PrimaryKey: "125", Title: "Closing",  Prompt: "Closing:\nThanks and goodbye.\nTake care." }
    ],
    edited: [
      { PrimaryKey: "123", Title: "Greeting", Prompt: "Hello,\nHow are you doing today?\nIt's nice to see you." },
      { PrimaryKey: "124", Title: "Reminder", Prompt: "Reminder:\nDon't forget the meeting today.\nThanks." },
      { PrimaryKey: "125", Title: "Closing",  Prompt: "Closing:\nThanks, and goodbye!\nTake care." }
    ]
  });
};
