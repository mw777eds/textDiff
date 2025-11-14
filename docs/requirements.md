# Requirements: FileMaker Web Viewer Diff Interface  
**Version: Per-Prompt Independent Diff Blocks**

## Purpose
Create a Web Viewer in FileMaker that accepts **two arrays of prompt objects**—an original array and an edited array—and displays **independent, side-by-side, word-level diffs** using `diff2html`.  
Each prompt pair must generate **its own diff block**, rendered separately, to support future per-prompt actions such as accepting, rejecting, or editing changes.

---

## Data Inputs

### 1. Original Prompt Array
Each object contains:
- `PrimaryKey`
- `Title`
- `Prompt`

Example:
```json
[
  { "PrimaryKey": "123", "Title": "Greeting", "Prompt": "Hello, how are you?" },
  { "PrimaryKey": "124", "Title": "Reminder", "Prompt": "Don't forget the meeting today." }
]

2. Edited Prompt Array

Each object contains:
	•	PrimaryKey
	•	Title
	•	Prompt

Example:

[
  { "PrimaryKey": "123", "Title": "Greeting", "Prompt": "Hello, how are you doing today?" },
  { "PrimaryKey": "124", "Title": "Reminder", "Prompt": "Don’t forget the meeting at 3 PM." }
]

Matching Rule
	•	Index-based pairing only
	•	original[0] ↔ edited[0]
	•	original[1] ↔ edited[1]
	•	PrimaryKey must not be used for matching.

If the arrays differ in size
	•	A missing left or right prompt is treated as empty text.

⸻

Web Viewer Functional Requirements

1. Render Independent Diff Blocks

For each index pair:
	•	Create a dedicated HTML container (<div id="diff-i">)
	•	Build a separate unified diff string
	•	Instantiate one Diff2HtmlUI object per prompt
	•	Render each prompt’s diff independently
(not as part of a single large diff)

2. Display Requirements

Each diff block must:
	•	Use side-by-side layout
	•	Use word-level diff (matching: 'words')
	•	Show additions in green, deletions in red
	•	Use Title as the filename header
	•	Keep scroll panes synchronized
	•	Omit syntax highlighting (plain text)

3. Web Viewer HTML Structure

The HTML must include:

<div id="diff-container"></div>

JavaScript will append:

<div id="diff-0" class="diff-block"></div>
<div id="diff-1" class="diff-block"></div>
<div id="diff-2" class="diff-block"></div>
...


⸻

Unified Diff Generation Requirements

1. For each prompt pair:

Generate a separate unified diff:

diff --git a/<Title> b/<Title>
--- a/<Title>
+++ b/<Title>
@@
<original Prompt>
<edited Prompt>

Rules:
	•	Title becomes the “filename”
	•	Escape characters breaking diff format
	•	Ensure newline terminators

2. Do not concatenate diffs

Each diff is its own entity, for its own UI block.

⸻

JavaScript Responsibilities

1. Receive JSON from FileMaker

Input JSON:

{
  "original": [ ... ],
  "edited": [ ... ]
}

2. Build the UI dynamically

const container = document.getElementById("diff-container");

pairs.forEach((pair, i) => {
  const div = document.createElement("div");
  div.id = `diff-${i}`;
  div.className = "diff-block";
  container.appendChild(div);
});

3. Render each diff separately

diffStrings.forEach((diffString, i) => {
  const target = document.getElementById(`diff-${i}`);

  const ui = new Diff2HtmlUI(target, diffString, {
    drawFileList: true,
    matching: "words",
    outputFormat: "side-by-side",
    synchronisedScroll: true,
    highlight: false
  });

  ui.draw();
});


⸻

Required Script Includes

<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/diff2html/bundles/css/diff2html.min.css">
<script src="https://cdn.jsdelivr.net/npm/diff2html/bundles/js/diff2html-ui.min.js"></script>


⸻

UI/UX Requirements
	•	Each prompt gets its own visually separated block
	•	Expand the first block by default
	•	Sticky file headers inside each diff
	•	Minimal custom CSS to avoid interfering with FileMaker styling
	•	Scroll sync applies within each block, not globally

⸻

Future Enhancements (Not Required for v1)

Per-Prompt Accept / Reject
	•	Buttons per block:
	•	“Accept changes”
	•	“Reject changes”
	•	Sends edited text or original text back to FileMaker.

Inline Editing
	•	Make the edited pane contenteditable
	•	Save updated text to FileMaker

Version History & Multi-Diff Chains
	•	Compare v1→v2→v3 for a single prompt
	•	Timeline navigation within the block

Change Navigation Controls
	•	“Next difference”
	•	“Previous difference”
	•	Collapse unchanged blocks for large prompts

⸻

Deliverables
	1.	Fully functioning HTML/JS file for the Web Viewer
	2.	FileMaker script that:
	•	Prepares the two arrays
	•	Converts them to JSON
	•	Sends them to the Web Viewer via “Perform JavaScript in Web Viewer”
	3.	Per-prompt unified diff builder
	4.	Per-prompt renderer using separate Diff2HtmlUI instances

