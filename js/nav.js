// OWNER: Sanvith | Scanning engine: highlights .selectable items, blink clicks them
// OWNER: Sanvith | EyeTalkNav: the scanning engine (highlights buttons one by one, a blink clicks)
// ---------------------------------------------------------------------------
// HOW IT WORKS
//   Any element with class "selectable" inside the current screen is scanned.
//   The engine highlights them one at a time (class "scan-focus"). When a
//   "eyetalk:select" event arrives (a blink, or the Space key), it clicks the
//   highlighted element. Items with class "shell-selectable" in the shell page
//   (for example the Back button) are scanned LAST.
//
// KEYBOARD STAND-IN FOR THE EYES (so everyone can test without a camera)
//   Tap Space (held up to 1.5 s)  -> fires "eyetalk:select"
//   Hold Space 3 seconds          -> fires "eyetalk:emergency"
//   Hold Space 1.5 - 3 seconds    -> ignored (same as a long, unclear eye closure)
//
// WINDOW EVENTS
//   Listens:  "eyetalk:select"                         (eyes.js and Space both fire it)
//   Fires:    "eyetalk:emergency"   detail {source}
//             "eyetalk:closure"     detail {ms, state: "closing" | "open"}
//             "eyetalk:focus"       detail {index, total, text}
//             "eyetalk:clicked"     detail {text}
//
// LOOK MODE (press G): the highlight no longer moves by itself.
//   "eyetalk:look" {dir:"right"} = next item, {dir:"left"} = previous item.
//   "up"/"down" move too. Arrow keys do the same (for testing).
//   Press V to switch between four-way and left/right only.
//   A blink or Space still selects.
//
// PUBLIC FUNCTIONS (global object: EyeTalkNav)
//   init({frame, shellSelector, scanMs})  frame = iframe element or its id (optional)
//   start() / stop()                      start or stop scanning
//   pause() / resume()                    for the emergency overlay
//   refresh()                             re-read the selectable list (automatic too)
//   selectCurrent()                       click the highlighted item
//   setScanMs(ms) / getScanMs()           scan speed, 600 - 5000 ms
//   getCurrent()                          {index, total, element} for debugging
// ---------------------------------------------------------------------------

(function () {
  "use strict";

  var EMERGENCY_HOLD_MS = 3000; // hold Space this long = emergency
  var KEY_MAX_SELECT_MS = 1500; // a Space press longer than this is not a select
  var DEFAULT_SCAN_MS = 1500;
  var MIN_SCAN_MS = 600;
  var MAX_SCAN_MS = 5000;
  var AFTER_LOAD_DELAY_MS = 900; // pause after a new screen opens, before scanning
  var AFTER_SELECT_DELAY_MS = 1200; // pause after a click, before scanning restarts

  // Default look of the highlight, so it is NEVER invisible. The shared.css file
  // (Amogha) loads after this and can restyle it.
  var STYLE_ID = "eyetalk-nav-style";
  var DEFAULT_CSS =
    ".scan-focus{outline:8px solid #ffc800;outline-offset:4px;" +
    "box-shadow:0 0 0 14px rgba(255,200,0,.35);transform:scale(1.04);" +
    "transition:transform .15s ease;}" +
    ".scan-selected{outline:8px solid #00b050;outline-offset:4px;" +
    "box-shadow:0 0 0 14px rgba(0,176,80,.35);}";

  // ---- state ---------------------------------------------------------------
  var frame = null; // the iframe holding the current screen (or null)
  var shellSelector = ".shell-selectable";
  var items = []; // the elements currently being scanned
  var index = -1; // which item is highlighted (-1 = none yet)
  var timer = null; // the "move to the next item" timer
  var refreshTimer = null;
  var observer = null; // watches the screen for changes
  var running = false;
  var paused = false;
  var manual = false; // true = look mode (eyes move the highlight)
  var scanMs = DEFAULT_SCAN_MS;
  var fourWay = true; // false = left/right only (previous / next)

  // keyboard state
  var keyDownAt = 0;
  var keyHoldTimer = null;
  var keyProgressTimer = null;
  var keyConsumed = false;

  // ---- small helpers -------------------------------------------------------

  function fire(name, detail) {
    window.dispatchEvent(new CustomEvent(name, { detail: detail || {} }));
  }

  function toArray(list) {
    return Array.prototype.slice.call(list);
  }

  function clamp(ms) {
    ms = Number(ms) || DEFAULT_SCAN_MS;
    return Math.max(MIN_SCAN_MS, Math.min(MAX_SCAN_MS, ms));
  }

  // The document inside the iframe (null if not reachable, e.g. a file:// page).
  function getFrameDoc() {
    try {
      return frame && frame.contentDocument ? frame.contentDocument : null;
    } catch (err) {
      return null;
    }
  }

  // Add our default highlight style at the very top of <head>.
  function injectStyle(doc) {
    if (!doc || !doc.head || doc.getElementById(STYLE_ID)) return;
    var style = doc.createElement("style");
    style.id = STYLE_ID;
    style.textContent = DEFAULT_CSS;
    doc.head.insertBefore(style, doc.head.firstChild);
  }

  // Is this element really visible and usable?
  function isVisible(el) {
    if (el.disabled) return false;
    var win = el.ownerDocument.defaultView;
    if (!win) return false;
    var style = win.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return false;
    var box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0;
  }

  // Build the list to scan: screen items first (in page order), shell items last.
  function collectItems() {
    var list = [];
    var screenDoc = getFrameDoc();
    if (screenDoc) {
      list = list.concat(toArray(screenDoc.querySelectorAll(".selectable")));
    } else if (!frame) {
      list = list.concat(toArray(document.querySelectorAll(".selectable")));
    }
    list = list.concat(toArray(document.querySelectorAll(shellSelector)));
    return list.filter(isVisible);
  }

  // ---- highlighting and scanning -------------------------------------------

  function clearFocus() {
    if (items[index]) items[index].classList.remove("scan-focus");
  }

  function setFocus(i) {
    clearFocus();
    index = i;
    var el = items[i];
    el.classList.add("scan-focus");
    try {
      el.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" });
    } catch (err) {
      /* old browsers: ignore */
    }
    fire("eyetalk:focus", { index: i, total: items.length, text: (el.textContent || "").trim().slice(0, 40) });
  }

  // Move the highlight to the next item (wraps around to the first).
  function advance() {
    if (!items.length) items = collectItems();
    if (!items.length) return;
    setFocus((index + 1) % items.length);
  }

  function tick() {
    if (!running || paused) return;
    advance();
    scheduleNext();
  }

  function scheduleNext() {
    clearTimeout(timer);
    if (manual) return; // in look mode only the eyes move the highlight
    timer = setTimeout(tick, scanMs);
  }

  // Start over from the top after "delay" milliseconds.
  function restart(delay) {
    clearTimeout(timer);
    clearFocus();
    items = [];
    index = -1;
    if (!running || paused) return;
    timer = setTimeout(function () {
      items = collectItems();
      advance();
      scheduleNext();
    }, delay === undefined ? 600 : delay);
  }

  // Centre of an item on the shell page (iframe items need the iframe's offset).
  function centreOf(el) {
    var r = el.getBoundingClientRect();
    var x = r.left + r.width / 2;
    var y = r.top + r.height / 2;
    if (frame && el.ownerDocument !== document) {
      var f = frame.getBoundingClientRect();
      x += f.left;
      y += f.top;
    }
    return { x: x, y: y };
  }

  // The closest item in that direction, or -1.
  function nearest(dir) {
    var from = centreOf(items[index]);
    var found = -1;
    var foundCost = Infinity;
    items.forEach(function (el, i) {
      if (i === index) return;
      var to = centreOf(el);
      var dx = to.x - from.x;
      var dy = to.y - from.y;
      var along = dir === "right" ? dx : dir === "left" ? -dx : dir === "down" ? dy : -dy;
      var across = dir === "left" || dir === "right" ? Math.abs(dy) : Math.abs(dx);
      if (along <= 10) return;
      var cost = along + 2 * across;
      if (cost < foundCost) {
        found = i;
        foundCost = cost;
      }
    });
    return found;
  }

  // Look mode: move the highlight.
  function move(dir) {
    if (!running || paused || !manual) return;
    var vertical = dir === "up" || dir === "down";
    if (vertical && !fourWay) return;
    if (!items.length) items = collectItems();
    if (!items.length) return;
    if (index < 0) return setFocus(0);

    var next = fourWay ? nearest(dir) : -1;
    if (next < 0) {
      if (vertical) return; // nothing above / below: stay
      // nothing beside: go to previous / next, so every button stays reachable
      next = (index + (dir === "right" ? 1 : -1) + items.length) % items.length;
    }
    setFocus(next);
  }

  function setManual(on) {
    manual = !!on;
    if (!running || paused) return;
    clearTimeout(timer);
    if (index < 0) {
      items = collectItems();
      advance();
    }
    scheduleNext(); // does nothing in look mode
  }

  // Re-read the list when the screen changes (a button appears or disappears).
  function refresh() {
    var fresh = collectItems();
    var same =
      fresh.length === items.length &&
      fresh.every(function (el, i) {
        return el === items[i];
      });
    if (same) return;
    var current = items[index];
    items = fresh;
    var newIndex = current ? fresh.indexOf(current) : -1;
    index = newIndex; // -1 means: the next tick starts from the first item
  }

  function selectCurrent() {
    if (!running || paused) return false;
    var el = items[index];
    if (!el || !el.isConnected) return false;

    clearTimeout(timer);
    el.classList.add("scan-selected");
    setTimeout(function () {
      el.classList.remove("scan-selected");
    }, 350);
    fire("eyetalk:clicked", { text: (el.textContent || "").trim().slice(0, 40) });

    try {
      if (typeof el.click === "function") el.click();
      else el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    } catch (err) {
      console.error("EyeTalkNav: clicking failed", err);
    }
    restart(AFTER_SELECT_DELAY_MS); // start scanning from the top again
    return true;
  }

  // ---- watching the screen -------------------------------------------------

  function watch(doc) {
    if (observer) observer.disconnect();
    var target = doc && (doc.body || doc.documentElement);
    if (!target) return;
    observer = new MutationObserver(function () {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(refresh, 120);
    });
    observer.observe(target, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["hidden", "style", "disabled", "class"],
    });
  }

  // Runs every time the iframe finishes loading a new screen.
  function onFrameLoad() {
    var doc = getFrameDoc();
    if (!doc) return;
    injectStyle(doc);
    attachKeys(doc);
    watch(doc);
    restart(AFTER_LOAD_DELAY_MS);
  }

  // ---- keyboard stand-in for the eyes --------------------------------------

  function isTyping(target) {
    var tag = target && target.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (target && target.isContentEditable);
  }

  function isSpace(e) {
    return e.code === "Space" || e.key === " ";
  }

  function closureEvent(ms, state) {
    fire("eyetalk:closure", { ms: ms, state: state });
  }

  function resetKey() {
    clearTimeout(keyHoldTimer);
    clearInterval(keyProgressTimer);
    if (keyDownAt) closureEvent(0, "open");
    keyDownAt = 0;
    keyConsumed = false;
  }

  function onKeyDown(e) {
    if ((e.key === "g" || e.key === "G") && !e.repeat && !isTyping(e.target)) {
      setManual(!manual);
      return;
    }
    if ((e.key === "v" || e.key === "V") && !e.repeat && !isTyping(e.target)) {
      fourWay = !fourWay;
      return;
    }
    if (manual && /^Arrow/.test(e.key) && !isTyping(e.target)) {
      e.preventDefault();
      if (!e.repeat) move(e.key.slice(5).toLowerCase());
      return;
    }
    if (!isSpace(e) || isTyping(e.target)) return;
    e.preventDefault(); // stop the page from scrolling or "pressing" a focused button
    if (e.repeat || keyDownAt) return;

    keyDownAt = Date.now();
    keyConsumed = false;

    // Still held after 3 seconds -> emergency.
    keyHoldTimer = setTimeout(function () {
      keyConsumed = true;
      clearInterval(keyProgressTimer);
      closureEvent(0, "open");
      fire("eyetalk:emergency", { source: "keyboard" });
    }, EMERGENCY_HOLD_MS);

    // Tell the interface how long the key has been held (for a progress ring).
    keyProgressTimer = setInterval(function () {
      var held = Date.now() - keyDownAt;
      if (held >= 800) closureEvent(held, "closing");
    }, 100);
  }

  function onKeyUp(e) {
    if (!isSpace(e) || isTyping(e.target)) return;
    e.preventDefault();
    if (!keyDownAt) return;

    var held = Date.now() - keyDownAt;
    var alreadyHandled = keyConsumed;
    resetKey();
    if (alreadyHandled) return; // it was an emergency, not a select
    if (held <= KEY_MAX_SELECT_MS) fire("eyetalk:select", { source: "keyboard" });
  }

  // Key presses can come from the shell page or from inside the iframe.
  function attachKeys(doc) {
    if (!doc || doc.__eyetalkKeys) return;
    doc.__eyetalkKeys = true;
    doc.addEventListener("keydown", onKeyDown, true);
    doc.addEventListener("keyup", onKeyUp, true);
  }

  // ---- public functions ----------------------------------------------------

  function init(options) {
    options = options || {};
    if (running) {
      console.warn("EyeTalkNav.init was already called");
      return;
    }

    var f = options.frame;
    frame = typeof f === "string" ? document.getElementById(f) : f || null;
    shellSelector = options.shellSelector || ".shell-selectable";

    var saved = window.EyeTalkStore ? window.EyeTalkStore.getSetting("scanMs", DEFAULT_SCAN_MS) : DEFAULT_SCAN_MS;
    scanMs = clamp(options.scanMs || saved);

    injectStyle(document);
    attachKeys(document);
    window.addEventListener("eyetalk:select", function () {
      selectCurrent();
    });
    window.addEventListener("eyetalk:look", function (e) {
      move(e.detail.dir);
    });
    window.addEventListener("blur", resetKey);

    running = true;
    paused = false;

    if (frame) {
      frame.addEventListener("load", onFrameLoad);
      var doc = getFrameDoc();
      if (doc && doc.readyState === "complete") onFrameLoad();
    } else {
      watch(document);
      restart(AFTER_LOAD_DELAY_MS);
    }
  }

  function start() {
    running = true;
    paused = false;
    restart(600);
  }

  function stop() {
    running = false;
    clearTimeout(timer);
    clearFocus();
    items = [];
    index = -1;
  }

  function pause() {
    paused = true;
    clearTimeout(timer);
    clearFocus();
  }

  function resume() {
    paused = false;
    restart(AFTER_LOAD_DELAY_MS);
  }

  function setScanMs(ms) {
    scanMs = clamp(ms);
    if (window.EyeTalkStore) window.EyeTalkStore.setSetting("scanMs", scanMs);
    return scanMs;
  }

  function getScanMs() {
    return scanMs;
  }

  function getCurrent() {
    return { index: index, total: items.length, element: items[index] || null };
  }

  window.EyeTalkNav = {
    init: init,
    start: start,
    stop: stop,
    pause: pause,
    resume: resume,
    refresh: refresh,
    selectCurrent: selectCurrent,
    setScanMs: setScanMs,
    getScanMs: getScanMs,
    getCurrent: getCurrent,
    setManual: setManual,
    isManual: function () {
      return manual;
    },
  };
})();