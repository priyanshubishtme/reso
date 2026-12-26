(function () {
  'use strict';
  var page = document.documentElement;
  var btn = document.querySelector('#watchReplay') || (function () {
    var b = document.createElement('button');
    b.type = 'button';
    b.id = 'watchReplay';
    b.className = 'pbtn';
    b.textContent = 'Watch replay';
    var row = document.querySelector('.floor-links');
    if (row) row.insertBefore(b, row.querySelector('#runAgain'));
    return b;
  })();
  function hasWatchableRun() {
    try {
      var live = JSON.parse(localStorage.getItem('office-last-watchable-run') || 'null');
      if (!live || !live.runId || !live.lines) return false;
      return live.lines.length > 0;
    } catch (e) { return false; }
  }
  function enable() {
    if (!btn) return;
    btn.disabled = false;
    btn.hidden = false;
  }
  function disable() {
    if (!btn) return;
    btn.disabled = true;
    btn.hidden = true;
  }
  if (btn) {
    if (hasWatchableRun()) enable(); else disable();
  }
  window.__officeWatchReplay = function (runId, lines) {
    try {
      localStorage.setItem('office-last-watchable-run', JSON.stringify({ runId: runId, lines: lines }));
    } catch (e) { /* ignore */ }
    if (btn) enable();
  };
})();
