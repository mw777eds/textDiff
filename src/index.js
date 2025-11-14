/**
 * Entry point for the FileMaker Web Viewer diff UI.
 * Renders independent side-by-side, word-level diffs per item using diff2html.
 */

let currentPairs = [];

// App-level metadata passed from FileMaker
let appMeta = { title: 'Diffs', type: null };

// Ordering state provided by FileMaker (or derived), includes temp keys for adds
let orderState = { originalOrder: [], editedOrder: [] };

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

function pairByKeyWithOrder(originalArr, editedArr, originalOrder, editedOrder) {
  const origMap = new Map();
  const editMap = new Map();

  for (const o of originalArr) {
    const key = ensureString(o?.PrimaryKey || "");
    if (key) origMap.set(key, o);
  }
  for (const e of editedArr) {
    const key = ensureString(e?.PrimaryKey || "");
    if (key) editMap.set(key, e);
  }

  const oOrder = Array.isArray(originalOrder) ? originalOrder.map(String) : [];
  const eOrder = Array.isArray(editedOrder) ? editedOrder.map(String) : [];

  // Start from edited order (shows inserts/moves)
  const displayOrder = eOrder.slice();

  // Re-insert removed keys (present in original, missing from edited) into a natural place
  const editedSet = new Set(eOrder);
  const removedInEdited = oOrder.filter((k) => !editedSet.has(k));
  for (const rk of removedInEdited) {
    // Find the next neighbor from original that still exists in displayOrder
    const idxInOriginal = oOrder.indexOf(rk);
    let anchorIndex = -1;
    for (let j = idxInOriginal + 1; j < oOrder.length; j++) {
      const neighbor = oOrder[j];
      const foundAt = displayOrder.indexOf(neighbor);
      if (foundAt !== -1) {
        anchorIndex = foundAt;
        break;
      }
    }
    if (anchorIndex === -1) {
      displayOrder.push(rk);
    } else {
      displayOrder.splice(anchorIndex, 0, rk);
    }
  }

  // Build pairs following the merged display order
  const pairs = [];
  for (let i = 0; i < displayOrder.length; i++) {
    const key = displayOrder[i];
    const left = origMap.get(key);
    const right = editMap.get(key);

    const origBody = ensureString(left?.Body || "");
    const editBody = ensureString(right?.Body || "");
    const origTitle = ensureString(left?.Title || "");
    const editTitle = ensureString(right?.Title || "");

    let kind = "updated";
    if (!left && right) kind = "added";
    else if (left && !right) kind = "removed";

    const isUnchanged =
      kind === "updated" && origBody === editBody && origTitle === editTitle;

    const moved =
      !!left &&
      !!right &&
      oOrder.indexOf(key) !== -1 &&
      eOrder.indexOf(key) !== -1 &&
      oOrder.indexOf(key) !== eOrder.indexOf(key);

    pairs.push({
      primaryKey: key,
      pkIsTemp: key.startsWith("tmp_"),
      inOriginal: !!left,
      inEdited: !!right,
      kind,
      moved,
      // Titles and bodies
      originalTitle: origTitle,
      editedTitle: editTitle,
      title: editTitle || origTitle || `Item ${i + 1}`,
      // immutable baseline
      initialOriginal: origBody,
      initialEdited: editBody,
      initialOriginalTitle: origTitle,
      initialEditedTitle: editTitle,
      // mutable working values used by the UI
      original: origBody,
      edited: editBody,
      isUnchanged,
      status: null, // "accepted" | "rejected" | null
      snapshot: null // { status }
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
    Body: ensureString(chosenText)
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

function updateStatusBadge(titleEl, pair) {
  // Remove existing badges
  const oldNoChange = titleEl.querySelector(".no-change-badge");
  if (oldNoChange) oldNoChange.remove();
  const oldState = titleEl.querySelector(".state-badge");
  if (oldState) oldState.remove();

  if (pair.status === "accepted") {
    const badge = document.createElement("span");
    badge.className = "state-badge accepted-badge";
    badge.textContent = "Accepted";
    titleEl.appendChild(badge);
  } else if (pair.status === "rejected") {
    const badge = document.createElement("span");
    badge.className = "state-badge rejected-badge";
    badge.textContent = "Rejected";
    titleEl.appendChild(badge);
  } else if (pair.isUnchanged) {
    const badge = document.createElement("span");
    badge.className = "no-change-badge";
    badge.textContent = "No changes";
    titleEl.appendChild(badge);
  }
}

function setControlsState(acceptBtn, rejectBtn, undoBtn, pair) {
  const resolved = pair.status === "accepted" || pair.status === "rejected";
  const hideAcceptReject = pair.kind === "updated" && pair.status === null && pair.isUnchanged === true;

  // Hide Accept/Reject when there are no content changes on updated rows; show for added/removed or changed
  acceptBtn.style.display = hideAcceptReject ? "none" : "";
  rejectBtn.style.display = hideAcceptReject ? "none" : "";

  // If resolved (accepted/rejected), keep buttons visible but disabled
  acceptBtn.disabled = resolved;
  rejectBtn.disabled = resolved;

  if (undoBtn) undoBtn.style.display = resolved ? "" : "none";
}

/**
 * Collect rows that differ from their initial (baseline) values
 * or have a non-null status (accepted/rejected).
 */
function collectUnsavedChanges() {
  return (currentPairs || [])
    .filter((p) => {
      const originalChanged = ensureString(p.original) !== ensureString(p.initialOriginal);
      const editedChanged = ensureString(p.edited) !== ensureString(p.initialEdited);
      const statusSet = p.status !== null;
      return originalChanged || editedChanged || statusSet;
    })
    .map((p) => ({
      PrimaryKey: p.primaryKey,
      Title: p.title,
      original: p.original,
      edited: p.edited,
      status: p.status,
    }));
}

/**
 * Exposed to FileMaker: returns true if there are unsaved changes.
 */
window.hasUnsavedChanges = function () {
  // 1) Rows that were different on load and are still undecided (no user action)
  const hasPendingDecisions = (currentPairs || []).some((p) => {
    const baselineDiffers =
      ensureString(p.initialOriginal) !== ensureString(p.initialEdited) ||
      ensureString(p.initialOriginalTitle || "") !== ensureString(p.initialEditedTitle || "");
    const untouched =
      ensureString(p.original) === ensureString(p.initialOriginal) &&
      ensureString(p.edited) === ensureString(p.initialEdited);
    const undecided = p.status === null;
    return baselineDiffers && undecided && untouched;
  });

  // 2) User typed edits but has not accepted/rejected yet
  const editsNotDecided = (currentPairs || []).some((p) => {
    const editedChanged =
      ensureString(p.edited) !== ensureString(p.initialEdited) ||
      ensureString(p.editedTitle || p.title || "") !== ensureString(p.initialEditedTitle || "");
    return editedChanged && p.status === null;
  });

  // 3) There are staged accept/reject decisions not yet saved
  const stagedDecisions = (currentPairs || []).some((p) => p.status !== null);

  // 4) The final order differs from the original order
  const orderChanged = !arraysEqual(computeFinalOrder(), orderState.originalOrder);

  return hasPendingDecisions || editsNotDecided || stagedDecisions || orderChanged;
};

/**
 * Optional helper for debugging or advanced workflows.
 */
window.getUnsavedChanges = function () {
  return collectUnsavedChanges();
};

/**
 * Collect rows to save: only accepted changes that actually modify the original
 * Excludes rejected and unchanged rows.
 */
function collectSaveResults() {
  // Build action list based on decisions
  const actions = [];
  for (const p of currentPairs || []) {
    if (p.status !== "accepted") continue;

    if (p.kind === "added") {
      const entry = {
        action: "create",
        Title: p.editedTitle || p.title || "",
        Body: p.edited
      };
      if (p.pkIsTemp) entry.tempKey = p.primaryKey;
      else entry.PrimaryKey = p.primaryKey;
      actions.push(entry);
      continue;
    }

    if (p.kind === "removed") {
      actions.push({
        action: "delete",
        PrimaryKey: p.primaryKey
      });
      continue;
    }

    // updated
    const bodyChanged = ensureString(p.edited) !== ensureString(p.initialOriginal);
    const titleChanged = ensureString(p.editedTitle || p.title || "") !== ensureString(p.initialOriginalTitle || "");
    if (bodyChanged || titleChanged) {
      actions.push({
        action: "update",
        PrimaryKey: p.primaryKey,
        Title: p.editedTitle || p.title || "",
        Body: p.edited
      });
    }
  }
  return actions;
}

/**
 * Compare two arrays shallowly for equality
 */
function arraysEqual(a, b) {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b)) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Compute final order to persist on Save:
 * - Start with editedOrder
 * - Exclude added items that are not accepted
 * - Reinsert removed items that are not accepted, near their original neighbors
 */
function computeFinalOrder() {
  let order = orderState.editedOrder.slice();
  const byKey = new Map((currentPairs || []).map((p) => [p.primaryKey, p]));
  const inOrder = (k) => order.indexOf(k) !== -1;

  // Exclude unaccepted additions
  order = order.filter((k) => {
    const p = byKey.get(k);
    if (!p) return true;
    if (p.kind === "added" && p.status !== "accepted") return false;
    return true;
  });

  // Reinsert removed items unless accepted (accepted => delete)
  const removedCandidates = orderState.originalOrder.filter((k) => !inOrder(k));
  for (const rk of removedCandidates) {
    const p = byKey.get(rk);
    if (!p) continue;
    if (p.kind === "removed" && p.status !== "accepted") {
      // insert near next neighbor in original order
      const idxInOriginal = orderState.originalOrder.indexOf(rk);
      let anchorIndex = -1;
      for (let j = idxInOriginal + 1; j < orderState.originalOrder.length; j++) {
        const neighbor = orderState.originalOrder[j];
        const foundAt = order.indexOf(neighbor);
        if (foundAt !== -1) {
          anchorIndex = foundAt;
          break;
        }
      }
      if (anchorIndex === -1) order.push(rk);
      else order.splice(anchorIndex, 0, rk);
    }
  }

  return order;
}

/**
 * Enable/disable global Save/Cancel buttons based on unsaved changes.
 */
function updateGlobalButtons() {
  const actions = collectSaveResults();
  const finalOrder = computeFinalOrder();
  const orderChanged = !arraysEqual(finalOrder, orderState.originalOrder);

  // Enable Save if there are actions or order changed
  const needsSave = actions.length > 0 || orderChanged;

  const saveBtn = document.getElementById("save-changes");
  const cancelBtn = document.getElementById("cancel-changes");
  if (saveBtn) saveBtn.disabled = !needsSave;
  // Cancel should always be available to close the window via FileMaker
  if (cancelBtn) cancelBtn.disabled = false;
}

/**
 * Save: send all unsaved changes to FileMaker in a single batch.
 * After sending, we optimistically roll the baseline forward.
 * If you prefer to wait for FM confirmation, remove the optimistic section
 * and call window.applyCommitResult(true|false) from FileMaker.
 */
window.commitChanges = function () {
  const actions = collectSaveResults();
  const finalOrder = computeFinalOrder();
  const payload = { action: "save", type: appMeta.type || null, result: actions, order: finalOrder };

  // Send to FileMaker using a single script for save/cancel
  const scripts = window.FM_SCRIPTS || {
    saveOrCancel: "WebViewer SaveOrCancel",
  };
  if (window.FileMaker && typeof window.FileMaker.PerformScript === "function") {
    window.FileMaker.PerformScript(scripts.saveOrCancel, JSON.stringify(payload));
  } else {
    console.log("[FM callback] saveOrCancel (save):", payload);
  }

  // Optimistically roll baseline forward:
  if (actions.length > 0 || !arraysEqual(finalOrder, orderState.originalOrder)) {
    // Apply actions to local baseline
    // 1) Remove accepted deletions
    const deleteKeys = new Set(actions.filter(a => a.action === "delete").map(a => a.PrimaryKey));
    let nextPairs = (currentPairs || []).filter(p => !deleteKeys.has(p.primaryKey));

    // 2) For accepted creates and updates, roll original forward to edited
    for (const p of nextPairs) {
      if (p.status === "accepted") {
        if (p.kind === "added" || p.kind === "updated") {
          p.initialOriginal = p.edited;
          p.initialEdited = p.edited;
          p.original = p.edited;
          // Titles
          p.initialOriginalTitle = p.editedTitle || p.title || "";
          p.initialEditedTitle = p.editedTitle || p.title || "";
          p.originalTitle = p.editedTitle || p.title || "";
          p.title = p.editedTitle || p.title || "";
          p.kind = "updated";
          p.isUnchanged = true;
        }
      }
      // Clear transient UI state for all rows
      p.snapshot = null;
      p.status = null;
      p.isUnchanged = ensureString(p.original) === ensureString(p.edited) &&
                       ensureString(p.originalTitle || "") === ensureString(p.editedTitle || p.title || "");
    }

    // 3) Reorder pairs according to finalOrder
    const byKey = new Map(nextPairs.map(p => [p.primaryKey, p]));
    nextPairs = finalOrder.map(k => byKey.get(k)).filter(Boolean);

    // 4) Update order baseline
    orderState.originalOrder = finalOrder.slice();
    orderState.editedOrder = finalOrder.slice();

    // 5) Re-render
    renderDiffBlocks(nextPairs);
  }
};

/**
 * Cancel: discard all local changes and restore from baseline.
 */
window.discardAllChanges = function () {
  // Notify FileMaker to close/cancel
  const scripts = window.FM_SCRIPTS || {
    saveOrCancel: "Diff_SaveOrCancel",
  };
  const payload = { action: "cancel", type: appMeta.type || null, result: [] };
  if (window.FileMaker && typeof window.FileMaker.PerformScript === "function") {
    window.FileMaker.PerformScript(scripts.saveOrCancel, JSON.stringify(payload));
  } else {
    console.log("[FM callback] saveOrCancel (cancel):", payload);
  }

  // Locally discard any edits and decisions and restore order
  if (!currentPairs || currentPairs.length === 0) return;
  currentPairs.forEach((p) => {
    p.original = p.initialOriginal;
    p.edited = p.initialEdited;
    p.snapshot = null;
    p.status = null;
    p.isUnchanged = ensureString(p.original) === ensureString(p.edited);
  });

  // Reset edited order back to original
  orderState.editedOrder = orderState.originalOrder.slice();

  // Reorder pairs to original baseline order
  const byKey = new Map(currentPairs.map(p => [p.primaryKey, p]));
  const sorted = orderState.originalOrder.map(k => byKey.get(k)).filter(Boolean);

  renderDiffBlocks(sorted);
};

/**
 * Optional: FileMaker can call this after applying the commit.
 * If success is false, you could reload from FM or keep current state.
 */
window.applyCommitResult = function (success) {
  if (!success) {
    console.warn("Commit failed - state left unchanged for user to retry.");
    return;
  }
  // On success we already rolled baseline optimistically in commitChanges.
};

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
      // Snapshot previous decision only (no value mutations in deferred model)
      p.snapshot = { status: p.status || null };

      // Accept without mutating original/edited; defer the change to Save
      p.status = "accepted";

      // Collapse after resolving
      content.style.display = "none";
      block.classList.add("viewed");
      viewBtn.textContent = "Show";

      updateStatusBadge(titleEl, p);
      setControlsState(acceptBtn, rejectBtn, undoBtn, p);
      updateGlobalButtons();

      // deferred commit: will send to FileMaker on Save
    });

    const rejectBtn = document.createElement("button");
    rejectBtn.type = "button";
    rejectBtn.textContent = "Reject";
    rejectBtn.addEventListener("click", () => {
      const p = currentPairs[i];
      // Snapshot previous decision only (no value mutations in deferred model)
      p.snapshot = { status: p.status || null };

      // Reject without mutating original/edited; just mark decision
      p.status = "rejected";

      // Collapse after resolving
      content.style.display = "none";
      block.classList.add("viewed");
      viewBtn.textContent = "Show";

      updateStatusBadge(titleEl, p);
      setControlsState(acceptBtn, rejectBtn, undoBtn, p);
      updateGlobalButtons();

      // deferred commit: will send to FileMaker on Save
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

    const undoBtn = document.createElement("button");
    undoBtn.type = "button";
    undoBtn.textContent = "Undo";
    undoBtn.style.display = "none";
    undoBtn.addEventListener("click", () => {
      const p = currentPairs[i];
      if (!p.snapshot) return;
      const snap = p.snapshot;

      // Restore previous decision (values were never mutated)
      p.status = snap.status || null;
      p.snapshot = null;

      // Expand if changed, collapse if unchanged
      p.isUnchanged = ensureString(p.original) === ensureString(p.edited);
      if (p.isUnchanged) {
        content.style.display = "none";
        block.classList.add("viewed");
        viewBtn.textContent = "Show";
      } else {
        content.style.display = "";
        block.classList.remove("viewed");
        viewBtn.textContent = "Hide";
      }

      updateStatusBadge(titleEl, p);
      setControlsState(acceptBtn, rejectBtn, undoBtn, p);
      updateGlobalButtons();
    });

    controls.appendChild(acceptBtn);
    controls.appendChild(rejectBtn);
    controls.appendChild(editBtn);
    controls.appendChild(viewBtn);
    controls.appendChild(undoBtn);

    // Initialize control state for this row
    setControlsState(acceptBtn, rejectBtn, undoBtn, pair);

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

      // Clear any previous resolution and undo snapshot
      const p = currentPairs[i];
      p.status = null;
      p.snapshot = null;

      // Recalculate unchanged state
      p.isUnchanged = ensureString(p.original) === ensureString(p.edited);

      // Re-render diff preview
      renderOneDiff(content, p);

      // Collapse/expand based on current state
      if (p.isUnchanged) {
        content.style.display = "none";
        block.classList.add("viewed");
        viewBtn.textContent = "Show";
      } else {
        content.style.display = "";
        block.classList.remove("viewed");
        viewBtn.textContent = "Hide";
      }

      // Update badges and controls
      updateStatusBadge(titleEl, p);
      setControlsState(acceptBtn, rejectBtn, undoBtn, p);

      // Auto-close editor after applying
      editor.style.display = "none";
      editBtn.textContent = "Edit";

      updateGlobalButtons();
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
  updateGlobalButtons();
}

function init() {
  // Ensure a container exists; index.html provides one, but guard just in case.
  if (!document.getElementById("diff-container")) {
    const app = document.getElementById("app") || document.body;
    const container = document.createElement("div");
    container.id = "diff-container";
    app.appendChild(container);
  }

  const saveBtn = document.getElementById("save-changes");
  if (saveBtn) {
    saveBtn.addEventListener("click", () => window.commitChanges());
  }

  const cancelBtn = document.getElementById("cancel-changes");
  if (cancelBtn) {
    cancelBtn.addEventListener("click", () => window.discardAllChanges());
  }

  console.log("Diff UI initialized");
  updateGlobalButtons();
}

document.addEventListener("DOMContentLoaded", init);

// This function is called by FileMaker with either a JSON string or object:
// { original: [...], edited: [...] }
window.loadWidget = function (payload) {
  try {
    const data = typeof payload === "string" ? JSON.parse(payload) : payload || {};
    // Title and Type from FileMaker
    appMeta.title = ensureString(data.title || "Load Text to Diff");
    appMeta.type = data.type != null ? data.type : null;
    const headerTitleEl = document.querySelector(".topbar h1");
    if (headerTitleEl) headerTitleEl.textContent = appMeta.title;

    const original = Array.isArray(data.original) ? data.original : [];
    const edited = Array.isArray(data.edited) ? data.edited : [];

    // Establish orders (use provided or derive from arrays)
    const oo = Array.isArray(data.originalOrder)
      ? data.originalOrder.map(String)
      : original.map((o) => ensureString(o?.PrimaryKey || ""));
    const eo = Array.isArray(data.editedOrder)
      ? data.editedOrder.map(String)
      : edited.map((o) => ensureString(o?.PrimaryKey || ""));

    orderState.originalOrder = oo.slice();
    orderState.editedOrder = eo.slice();

    const pairs = pairByKeyWithOrder(original, edited, oo, eo);
    renderDiffBlocks(pairs);
  } catch (err) {
    console.error("Failed to load widget data:", err);
  }
};

