/**
 * Entry point for the app/widget.
 * Keep this minimal; build features incrementally.
 */

function init() {
  console.log("App initialized");
}

document.addEventListener("DOMContentLoaded", init);

// This function can be called by FileMaker to initialize or pass data.
window.loadWidget = function () {
  console.log("FileMaker called loadWidget");
};
