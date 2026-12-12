// OWNER: Sanvith | EyeTalkEyes: webcam + MediaPipe Face Landmarker -> blink events + gaze ZONE
// ---------------------------------------------------------------------------
// WHAT IT DOES
//   Opens the webcam, runs MediaPipe Face Landmarker and turns the eyes into window events.
//
//   BLINKS (unchanged; the SAME events the Space key fires in nav.js)
//     closed 0.4 - 1.5 s, then reopened  -> "eyetalk:select" {zone}   (deliberate blink)
//     closed under 0.4 s                 -> "eyetalk:quickblink"       (natural blink, used by rest-mode.js)
//     closed 1.5 - 3 s                   -> ignored                    (unclear)
//     closed 3 s or more                 -> "eyetalk:emergency"        (fires immediately)
//     while closed over 0.8 s            -> "eyetalk:closure" {ms, state:"closing"}
//     when the eyes reopen               -> "eyetalk:closure" {ms:0, state:"open"}
//
//   GAZE ZONE (new). Only three directions: left, right, up. Down is NOT used.
//     "eyetalk:gaze" {zone}  fires whenever the steady zone changes:
//        "left" | "right" | "centre" | "up"
//     A zone only changes after the gaze has been HELD (left/right 250 ms, up 500 ms,
//     back to centre 150 ms), so a quick glance does nothing.
//     While the eyelids are closing or closed the zone is FROZEN (eyes roll upward
//     during a blink), so a blink while looking at the right arrow still counts as "right".
//     Every "eyetalk:select" from the camera carries the zone it happened in.
//
//   All numbers are STARTING VALUES that must be tuned on real faces (calibrate!).
//
// FILES IT LOADS (offline copies first, internet copies as a backup)
//   models/mediapipe/vision_bundle.mjs, models/mediapipe/wasm/*, models/face_landmarker.task
//
// PUBLIC FUNCTIONS (global object: EyeTalkEyes)
//   start()            -> Promise {ok, reason, message}. Call from a click (START button).
//                         When the camera works it switches nav.js to arrow mode.
//   stop()             -> turn the camera off (nav.js goes back to automatic scanning)
//   calibrate()        -> Promise {ok, ...}. About 25 seconds. Blink + left + right + up.
//   isRunning()
//   getState()         -> {running, faceSeen, left, right, score, closed, closedMs, zone, thresholds}
//   getZone()          -> "left" | "right" | "centre" | "up"
//   setTimings({blinkMinMs, blinkMaxMs})
//   showPanel(true/false)   the small camera panel (press D to toggle as well)
// ---------------------------------------------------------------------------
(function () {
  "use strict";

  // ---- settings you may tune -------------------------------------------------

  var TASKS_VERSION = "0.10.35";

  var DEFAULT_CLOSE_TH = 0.5; // average blink score at or above this = eyes closed

  var DEFAULT_OPEN_TH = 0.35; // below this = eyes open again (a gap prevents flicker)

  var DEFAULT_BLINK_MIN_MS = 600; // shorter closures are natural blinks

  var DEFAULT_BLINK_MAX_MS = 1500; // longer closures are not a "select"

  var EMERGENCY_MS = 3000; // closed this long = emergency

  var LOOK_RIGHT_TH = 0.22; // (right - left) at or above this = looking right

  var LOOK_LEFT_TH = -0.18; // at or below this = looking left

  var ZONE_HOLD_MS = 250; // left / right must be held this long before the arrow lights

  var ZONE_UP_HOLD_MS = 500; // looking up (emergency target) needs a longer, deliberate hold

  var ZONE_CENTRE_HOLD_MS = 150; // coming back to the centre

  var ZONE_LEAVE = 0.6; // once in a zone, stay there until the look weakens below this (x threshold)

  var CLOSURE_EVENT_FROM_MS = 800; // start sending progress events after this

  var FACE_LOST_MS = 300; // ignore face-detection drops shorter than this

  var MIN_FRAME_MS = 30; // at most about 30 detections per second

  // Where the files come from.

  function abs(path) {
    return new URL(path, document.baseURI).href; // import() needs a full address
  }

  var CDN =
    "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@" + TASKS_VERSION;

  var MODEL_CDN =
    "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

  // ---- state -----------------------------------------------------------------

  var running = false;

  var starting = null; // a Promise while start() is in progress

  var stream = null;

  var video = null;

  var landmarker = null;

  var rafId = null;

  var audioCtx = null;

  var sourceUsed = "";

  var delegateUsed = "";

  var errorCount = 0;

  var th = {
    closeTh: DEFAULT_CLOSE_TH,

    openTh: DEFAULT_OPEN_TH,

    blinkMinMs: DEFAULT_BLINK_MIN_MS,

    blinkMaxMs: DEFAULT_BLINK_MAX_MS,
  };

  var lastVideoTime = -1;

  var lastRun = 0;

  var lastFaceAt = 0;

  var closedSince = 0; // timestamp when the current closure began (0 = eyes open)

  var consumed = false; // the current closure already caused an emergency

  var lastClosureEventAt = 0;

  var faceSeen = false;

  var left = 0;

  var right = 0;

  var score = 0;

  var lastNote = "";

  var calibrating = false;

  var calStage = null; // "open" | "closed" | null

  var calSamples = { open: [], closed: [] };

  var panel = null;

  var infoEl = null;

  var lastInfoAt = 0;

  // ---- small helpers -----------------------------------------------------------

  function fire(name, detail) {
    window.dispatchEvent(new CustomEvent(name, { detail: detail || {} }));
  }

  function sleep(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  function median(list) {
    if (!list.length) return 0;

    var sorted = list.slice().sort(function (a, b) {
      return a - b;
    });

    return sorted[Math.floor(sorted.length / 2)];
  }

  // Update the camera light in patient.html (if we are inside the shell).

  function setStatus(state, text) {
    if (
      window.EyeTalkShell &&
      typeof window.EyeTalkShell.setCameraStatus === "function"
    ) {
      window.EyeTalkShell.setCameraStatus(state, text);
    }
  }

  function loadThresholds() {
    var store = window.EyeTalkStore;

    if (!store) return;

    var cal = store.getSetting("eyeCalibration", null);

    if (cal && cal.closeTh && cal.openTh) {
      th.closeTh = cal.closeTh;

      th.openTh = cal.openTh;
    }

    var savedLook = store.getSetting("eyeLookCal", null);

    if (savedLook)
      lookCal = Object.assign(
        { h: 0, v: 0, left: null, right: null, up: null },
        savedLook,
      );

    th.blinkMinMs = store.getSetting("blinkMinMs", DEFAULT_BLINK_MIN_MS);

    th.blinkMaxMs = store.getSetting("blinkMaxMs", DEFAULT_BLINK_MAX_MS);
  }

  // A short beep (used in calibration so a person with closed eyes hears the cue).

  function beep(freq, ms) {
    if (!audioCtx) return;

    try {
      var osc = audioCtx.createOscillator();

      var gain = audioCtx.createGain();

      osc.frequency.value = freq;

      gain.gain.value = 0.2;

      osc.connect(gain);

      gain.connect(audioCtx.destination);

      osc.start();

      osc.stop(audioCtx.currentTime + ms / 1000);
    } catch (err) {
      /* beep is optional */
    }
  }

  // ---- loading MediaPipe -------------------------------------------------------

  // Try the offline copy first, then the internet copy.

  async function loadLandmarker() {
    var sets = [
      {
        name: "offline files",

        bundle: abs("models/mediapipe/vision_bundle.mjs"),

        wasm: abs("models/mediapipe/wasm"),

        model: abs("models/face_landmarker.task"),
      },

      {
        name: "internet (CDN)",

        bundle: CDN + "/vision_bundle.mjs",

        wasm: CDN + "/wasm",

        model: MODEL_CDN,
      },
    ];

    var lastError = null;

    for (var i = 0; i < sets.length; i++) {
      var set = sets[i];

      try {
        var mod = await import(set.bundle);

        var vision = await mod.FilesetResolver.forVisionTasks(set.wasm);

        var make = function (delegate) {
          return mod.FaceLandmarker.createFromOptions(vision, {
            baseOptions: { modelAssetPath: set.model, delegate: delegate },

            runningMode: "VIDEO",

            numFaces: 1,

            outputFaceBlendshapes: true,
          });
        };

        var created;

        try {
          created = await make("GPU");

          delegateUsed = "GPU";
        } catch (gpuError) {
          console.warn("EyeTalkEyes: GPU failed, using CPU", gpuError);

          created = await make("CPU");

          delegateUsed = "CPU";
        }

        sourceUsed = set.name;

        return created;
      } catch (err) {
        console.warn("EyeTalkEyes: loading from " + set.name + " failed", err);

        lastError = err;
      }
    }

    var failure = new Error(
      "Could not load the face model: " + (lastError && lastError.message),
    );

    failure.eyetalkReason = "model";

    throw failure;
  }

  function explainError(err) {
    var name = err && err.name;

    if (err && err.eyetalkReason === "model") {
      return {
        reason: "model",
        text: "Face model could not load. Check files in models/ or the internet.",
      };
    }

    if (name === "NotAllowedError" || name === "SecurityError") {
      return {
        reason: "blocked",
        text: "Camera blocked. Click the camera icon in the address bar, choose Allow, reload.",
      };
    }

    if (name === "NotFoundError" || name === "OverconstrainedError") {
      return { reason: "no-camera", text: "No camera found." };
    }

    if (name === "NotReadableError") {
      return {
        reason: "in-use",
        text: "Camera is used by another app. Close Zoom, Teams or other tabs.",
      };
    }

    if (err && err.eyetalkReason === "insecure") {
      return { reason: "insecure", text: "Camera needs https or localhost." };
    }

    return {
      reason: "error",
      text: "Camera problem: " + ((err && err.message) || name || "unknown"),
    };
  }

  // ---- the blink logic (one call per camera frame) -----------------------------

  function resetClosure() {
    if (closedSince) fire("eyetalk:closure", { ms: 0, state: "open" });

    closedSince = 0;

    consumed = false;
  }

  function processFrame(seen, l, r, now) {
    if (!seen) {
      // A face can drop out for a frame or two. Only treat it as lost after a moment.

      if (faceSeen && now - lastFaceAt > FACE_LOST_MS) {
        faceSeen = false;

        resetClosure();

        setZone("centre");
      }

      return;
    }

    faceSeen = true;

    lastFaceAt = now;

    left = l;

    right = r;

    score = (l + r) / 2;

    if (calibrating) {
      if (calStage) calSamples[calStage].push(score);

      return;
    }

    if (!closedSince) {
      // Eyes were open. Did they just close?

      if (score >= th.closeTh) {
        closedSince = now;

        consumed = false;
      }

      return;
    }

    // Eyes have been closed since closedSince.

    var ms = now - closedSince;

    if (score < th.openTh) {
      // They just reopened.

      var wasConsumed = consumed;

      closedSince = 0;

      consumed = false;

      fire("eyetalk:closure", { ms: 0, state: "open" });

      if (wasConsumed) {
        lastNote = "emergency closure ended";
      } else if (ms >= th.blinkMinMs && ms <= th.blinkMaxMs) {
        lastNote = "SELECT (" + Math.round(ms) + " ms)";

        fire("eyetalk:select", {
          source: "camera",
          ms: Math.round(ms),
          zone: zone,
        });
      } else if (ms < th.blinkMinMs) {
        lastNote = "ignored: natural blink (" + Math.round(ms) + " ms)";

        // NEW (Ishani): rest-mode.js counts these. 3 quick blinks = rest mode on / off.

        fire("eyetalk:quickblink", { ms: Math.round(ms) });
      } else {
        lastNote = "ignored: too long (" + Math.round(ms) + " ms)";
      }

      return;
    }

    // Still closed.

    if (!consumed && ms >= EMERGENCY_MS) {
      consumed = true;

      lastNote = "EMERGENCY (" + Math.round(ms) + " ms)";

      fire("eyetalk:closure", { ms: 0, state: "open" });

      fire("eyetalk:emergency", { source: "eye-closure", ms: Math.round(ms) });
    } else if (
      !consumed &&
      ms >= CLOSURE_EVENT_FROM_MS &&
      now - lastClosureEventAt >= 100
    ) {
      lastClosureEventAt = now;

      fire("eyetalk:closure", { ms: ms, state: "closing" });
    }
  }

  // ---- gaze zone: left / centre / right / up ------------------------------------

  // The zone is a STEADY state (not a one-shot event). nav.js lights the arrows from

  // "eyetalk:gaze", and a blink carries the zone it happened in.

  var DIRS = ["left", "right", "up"];

  var zone = "centre";

  var pendingZone = null; // a zone we are considering, waiting for the hold time

  var pendingSince = 0;

  var lookH = 0; // + right, - left

  var lookV = 0; // + up, - down

  var lookStage = null; // used by calibration

  var lookSamples = {};

  // h, v = this person's resting values. left / right / up = how far from rest counts as

  // a look. null = that direction is switched off. Calibration replaces these defaults.

  // "up" starts OFF until it has been calibrated, so nobody gets a surprise emergency target.

  var lookCal = {
    h: 0,
    v: 0,
    left: -LOOK_LEFT_TH,
    right: LOOK_RIGHT_TH,
    up: null,
  };

  function setZone(z) {
    pendingZone = null;

    if (z === zone) return;

    zone = z;

    lastNote = "GAZE " + z;

    fire("eyetalk:gaze", { zone: z });
  }

  function processLook(categories, now) {
    var s = {};

    categories.forEach(function (c) {
      s[c.categoryName] = c.score;
    });

    lookH =
      (s.eyeLookInLeft +
        s.eyeLookOutRight -
        s.eyeLookOutLeft -
        s.eyeLookInRight) /
      2;

    lookV =
      (s.eyeLookUpLeft +
        s.eyeLookUpRight -
        s.eyeLookDownLeft -
        s.eyeLookDownRight) /
      2;

    if (calibrating) {
      if (lookStage)
        lookSamples[lookStage].push({ h: lookH, v: lookV, blink: score });

      return;
    }

    // While the eyelids are closing or closed the gaze reading is unreliable (the eyes

    // roll upward). Keep the last zone, so a blink keeps the zone it started in.

    if (closedSince || score >= th.openTh) {
      pendingZone = null;

      return;
    }

    var dx = lookH - lookCal.h;

    var dy = lookV - lookCal.v;

    var moved = { left: -dx, right: dx, up: dy };

    var strength = {}; // 1.0 means "exactly at the threshold"

    var best = "centre";

    var bestStrength = 0;

    DIRS.forEach(function (k) {
      strength[k] = lookCal[k] ? moved[k] / lookCal[k] : 0;

      if (strength[k] > bestStrength) {
        best = k;

        bestStrength = strength[k];
      }
    });

    // Which zone does this frame vote for?

    var candidate;

    if (
      zone !== "centre" &&
      strength[zone] >= ZONE_LEAVE &&
      !(best !== zone && bestStrength >= 1)
    ) {
      candidate = zone; // still holding the current look
    } else if (bestStrength >= 1) {
      candidate = best;
    } else {
      candidate = "centre";
    }

    // "Up" must be a clean up, not a diagonal glance (it leads to the emergency button).

    if (candidate === "up" && Math.max(strength.left, strength.right) >= 0.7)
      candidate = "centre";

    if (candidate === zone) {
      pendingZone = null;

      return;
    }

    if (candidate !== pendingZone) {
      pendingZone = candidate;

      pendingSince = now;

      return;
    }

    var need =
      candidate === "up"
        ? ZONE_UP_HOLD_MS
        : candidate === "centre"
          ? ZONE_CENTRE_HOLD_MS
          : ZONE_HOLD_MS;

    if (now - pendingSince >= need) setZone(candidate);
  }

  // Record one calibration pose.

  async function sampleLook(name, ms) {
    lookSamples[name] = [];

    lookStage = name;

    await sleep(ms);

    lookStage = null;
  }

  async function calibrateLook(ui, openMed, closedMed) {
    var rest = lookSamples.centre || [];

    if (rest.length < 10) return "none";

    function mid(list, key) {
      return median(
        list.map(function (x) {
          return x[key];
        }),
      );
    }

    var cal = {
      h: mid(rest, "h"),
      v: mid(rest, "v"),
      left: null,
      right: null,
      up: null,
    };

    for (var i = 0; i < DIRS.length; i++) {
      var k = DIRS[i];

      ui.set(
        "Look " + k.toUpperCase(),

        k === "up"
          ? "Look UP at the top of the screen. Move only your eyes. Hold until the beep."
          : "Look at the " +
              k +
              " arrow. Move only your eyes. Hold until the beep.",
      );

      say("Look " + k + " and hold.");

      await sleep(2000);

      await sampleLook(k, 2000);

      beep(880, 250);

      var list = lookSamples[k];

      var sideways = k === "left" || k === "right";

      var sign = k === "right" || k === "up" ? 1 : -1;

      var moved =
        list.length < 10
          ? 0
          : sign *
            (mid(list, sideways ? "h" : "v") - cal[sideways ? "h" : "v"]);

      var needed = sideways ? 0.12 : 0.1; // smaller movements are too noisy (up is stricter: it triggers emergency)

      cal[k] = moved >= needed ? moved * 0.6 : null;

      ui.set("Now look at the CENTRE", "");

      say("Centre.");

      await sleep(1500);
    }

    lookCal = cal;

    setZone("centre");

    if (window.EyeTalkStore) window.EyeTalkStore.setSetting("eyeLookCal", cal);

    return (
      DIRS.filter(function (k) {
        return cal[k];
      }).join(", ") || "none"
    );
  }

  // ---- the camera loop ---------------------------------------------------------

  function loop() {
    if (!running) return;

    rafId = requestAnimationFrame(loop);

    if (document.hidden) return; // browsers slow down hidden tabs, so we pause

    var now = performance.now();

    if (video.readyState < 2 || video.currentTime === lastVideoTime) return;

    if (now - lastRun < MIN_FRAME_MS) return;

    lastVideoTime = video.currentTime;

    lastRun = now;

    var result;

    try {
      result = landmarker.detectForVideo(video, now);

      errorCount = 0;
    } catch (err) {
      errorCount++;

      console.warn("EyeTalkEyes: detection error", err);

      if (errorCount > 30) {
        stop();

        setStatus(
          "error",
          "Camera stopped (errors). Keyboard mode: Space = blink",
        );
      }

      return;
    }

    var shapes = result && result.faceBlendshapes && result.faceBlendshapes[0];

    var l = null;

    var r = null;

    if (shapes && shapes.categories) {
      for (var i = 0; i < shapes.categories.length; i++) {
        var c = shapes.categories[i];

        if (c.categoryName === "eyeBlinkLeft") l = c.score;
        else if (c.categoryName === "eyeBlinkRight") r = c.score;
      }
    }

    processFrame(l !== null && r !== null, l, r, now);

    if (shapes && shapes.categories) processLook(shapes.categories, now);

    updatePanel(now);
  }

  // ---- start / stop ------------------------------------------------------------

  function start() {
    if (running) return Promise.resolve({ ok: true });

    if (starting) return starting;

    // Create the audio system NOW, while we are inside the user's click.

    try {
      var AC = window.AudioContext || window.webkitAudioContext;

      if (AC && !audioCtx) audioCtx = new AC();

      if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
    } catch (err) {
      /* optional */
    }

    setStatus("loading");

    starting = (async function () {
      try {
        if (
          !window.isSecureContext ||
          !navigator.mediaDevices ||
          !navigator.mediaDevices.getUserMedia
        ) {
          var insecure = new Error("insecure");

          insecure.eyetalkReason = "insecure";

          throw insecure;
        }

        buildPanel();

        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 30 },
            facingMode: "user",
          },

          audio: false,
        });

        video.srcObject = stream;

        await video.play();

        landmarker = await loadLandmarker();

        loadThresholds();

        running = true;

        errorCount = 0;

        lastVideoTime = -1;

        setStatus("on");

        // Camera works -> arrow mode (look at an arrow + blink). If the camera fails,

        // this line is never reached and nav.js keeps its automatic scanning.

        if (window.EyeTalkNav && window.EyeTalkNav.setManual)
          window.EyeTalkNav.setManual(true);

        loop();

        return { ok: true };
      } catch (err) {
        var info = explainError(err);

        console.warn("EyeTalkEyes: start failed", err);

        teardown();

        setStatus("error", info.text + " (Keyboard: Space = blink)");

        return { ok: false, reason: info.reason, message: info.text };
      } finally {
        starting = null;
      }
    })();

    return starting;
  }

  function teardown() {
    running = false;

    setZone("centre");

    if (window.EyeTalkNav && window.EyeTalkNav.setManual)
      window.EyeTalkNav.setManual(false);

    cancelAnimationFrame(rafId);

    if (stream) {
      stream.getTracks().forEach(function (t) {
        t.stop();
      });

      stream = null;
    }

    if (video) video.srcObject = null;

    if (landmarker && typeof landmarker.close === "function") {
      try {
        landmarker.close();
      } catch (err) {
        /* ignore */
      }
    }

    landmarker = null;

    closedSince = 0;

    consumed = false;

    faceSeen = false;

    if (panel) panel.style.display = "none";
  }

  function stop() {
    var wasRunning = running;

    teardown();

    fire("eyetalk:closure", { ms: 0, state: "open" });

    if (wasRunning) setStatus("keyboard");
  }

  // ---- calibration ---------------------------------------------------------------

  function showCalOverlay() {
    var box = document.createElement("div");

    box.style.cssText =
      "position:fixed;inset:0;background:#0b3d6b;color:#fff;z-index:1500;display:flex;" +
      "flex-direction:column;align-items:center;justify-content:center;text-align:center;" +
      "font-family:Arial,sans-serif;padding:24px;";

    var head = document.createElement("div");

    head.style.cssText = "font-size:64px;font-weight:bold;margin-bottom:16px;";

    var sub = document.createElement("div");

    sub.style.cssText = "font-size:32px;max-width:900px;";

    box.appendChild(head);

    box.appendChild(sub);

    document.body.appendChild(box);

    return {
      box: box,

      set: function (h, s) {
        head.textContent = h;

        sub.textContent = s || "";
      },

      remove: function () {
        box.remove();
      },
    };
  }

  function say(text) {
    if (window.EyeTalkSpeech) window.EyeTalkSpeech.speak(text, "en");
  }

  async function countdown(ui, headText, ms) {
    var end = Date.now() + ms;

    while (Date.now() < end) {
      ui.set(headText, Math.ceil((end - Date.now()) / 1000) + " ...");

      await sleep(200);
    }
  }

  function calibrate() {
    if (!running)
      return Promise.resolve({ ok: false, reason: "camera-not-running" });

    if (calibrating)
      return Promise.resolve({ ok: false, reason: "already-calibrating" });

    calibrating = true;

    setZone("centre");

    if (window.EyeTalkNav) window.EyeTalkNav.pause();

    resetClosure();

    calSamples = { open: [], closed: [] };

    var ui = showCalOverlay();

    return (async function () {
      try {
        ui.set("Calibration", "Sit comfortably and look at the screen.");

        say("Calibration. Look at the screen and keep your eyes open.");

        await sleep(3000);

        calStage = "open";

        lookSamples.centre = [];

        lookStage = "centre";

        await countdown(ui, "Keep your eyes OPEN", 3000);

        calStage = null;

        lookStage = null;

        beep(660, 150);

        ui.set(
          "Now CLOSE your eyes",
          "Keep them closed until you hear a long beep.",
        );

        say("Close your eyes now.");

        await sleep(1400); // time to speak and to close the eyes

        calStage = "closed";

        await sleep(2200);

        calStage = null;

        beep(880, 500);

        var openMed = median(calSamples.open);

        var closedMed = median(calSamples.closed);

        var gap = closedMed - openMed;

        if (calSamples.open.length < 15 || calSamples.closed.length < 15) {
          ui.set(
            "Calibration failed",
            "The face was not seen clearly. Check light and camera position.",
          );

          await sleep(3500);

          return { ok: false, reason: "no-face" };
        }

        if (gap < 0.25) {
          ui.set(
            "Calibration failed",
            "Open and closed eyes looked too similar (gap " +
              gap.toFixed(2) +
              "). Try better light.",
          );

          await sleep(4000);

          return {
            ok: false,
            reason: "small-gap",
            openMed: openMed,
            closedMed: closedMed,
          };
        }

        var closeTh = Math.max(0.25, Math.min(0.85, openMed + 0.6 * gap));

        var openTh = Math.max(
          0.1,
          Math.min(closeTh - 0.05, openMed + 0.4 * gap),
        );

        th.closeTh = closeTh;

        th.openTh = openTh;

        say("Open your eyes.");

        await sleep(1500);

        var working = await calibrateLook(ui, openMed, closedMed);

        if (window.EyeTalkStore) {
          window.EyeTalkStore.setSetting("eyeCalibration", {
            closeTh: closeTh,

            openTh: openTh,

            openMed: openMed,

            closedMed: closedMed,

            at: new Date().toISOString(),
          });
        }

        var upOk = working.indexOf("up") >= 0;

        ui.set(
          "Calibration done",

          "Working: " +
            working +
            (upOk
              ? ""
              : ". Look-up emergency is OFF (closing the eyes 3 seconds still works)."),
        );

        await sleep(upOk ? 3000 : 4500);

        return {
          ok: true,
          openMed: openMed,
          closedMed: closedMed,
          closeTh: closeTh,
          openTh: openTh,
        };
      } finally {
        lookStage = null;

        calStage = null;

        calibrating = false;

        ui.remove();

        if (window.EyeTalkNav) window.EyeTalkNav.resume();
      }
    })();
  }

  // ---- small camera panel (for the nurse / for debugging) --------------------------

  function buildPanel() {
    if (panel) {
      panel.style.display = "block";

      return;
    }

    panel = document.createElement("div");

    panel.style.cssText =
      "position:fixed;right:10px;bottom:10px;width:230px;background:#111;color:#fff;" +
      "font:12px/1.45 Arial,sans-serif;border-radius:10px;padding:8px;z-index:900;" +
      "box-shadow:0 2px 10px rgba(0,0,0,.5);";

    video = document.createElement("video");

    video.muted = true;

    video.playsInline = true;

    video.style.cssText =
      "width:100%;border-radius:6px;background:#000;transform:scaleX(-1);display:block;";

    panel.appendChild(video);

    infoEl = document.createElement("div");

    infoEl.style.cssText = "margin:6px 0;white-space:pre-line;";

    infoEl.textContent = "Starting...";

    panel.appendChild(infoEl);

    function makeButton(label, onClick) {
      var b = document.createElement("button");

      b.textContent = label;

      b.style.cssText =
        "font-size:12px;padding:5px 8px;margin-right:4px;cursor:pointer;";

      b.addEventListener("click", onClick);

      panel.appendChild(b);
    }

    makeButton("Calibrate", function () {
      calibrate();
    });

    makeButton("Hide (D)", function () {
      showPanel(false);
    });

    makeButton("Camera off", function () {
      stop();
    });

    makeButton("Arrow mode (G)", function () {
      if (window.EyeTalkNav)
        window.EyeTalkNav.setManual(!window.EyeTalkNav.isManual());
    });

    document.body.appendChild(panel);

    // Press D to show or hide the panel.

    document.addEventListener("keydown", function (e) {
      var tag = e.target && e.target.tagName;

      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if ((e.key === "d" || e.key === "D") && panel) {
        showPanel(panel.style.display === "none");
      }
    });
  }

  function showPanel(visible) {
    if (panel) panel.style.display = visible ? "block" : "none";
  }

  function updatePanel(now) {
    if (!infoEl || panel.style.display === "none" || now - lastInfoAt < 100)
      return;

    lastInfoAt = now;

    var state = !faceSeen
      ? "NO FACE SEEN"
      : closedSince
        ? "CLOSED " + Math.round(now - closedSince) + " ms"
        : "open";

    infoEl.textContent =
      "Face: " +
      (faceSeen ? "yes" : "NO") +
      "   Eyes: " +
      state +
      "\n" +
      "L " +
      left.toFixed(2) +
      "  R " +
      right.toFixed(2) +
      "  avg " +
      score.toFixed(2) +
      "\n" +
      "close >= " +
      th.closeTh.toFixed(2) +
      "   open < " +
      th.openTh.toFixed(2) +
      "\n" +
      "blink " +
      th.blinkMinMs +
      "-" +
      th.blinkMaxMs +
      " ms   " +
      (delegateUsed || "?") +
      "\n" +
      "H " +
      lookH.toFixed(2) +
      "  V " +
      lookV.toFixed(2) +
      "\n" +
      "zone: " +
      zone.toUpperCase() +
      "   dirs: " +
      DIRS.filter(function (k) {
        return lookCal[k];
      }).join(" ") +
      "\n" +
      "mode: " +
      (window.EyeTalkNav && window.EyeTalkNav.isManual()
        ? "LOOK"
        : "auto scan") +
      "\n" +
      "last: " +
      (lastNote || "-");
  }

  // ---- other public functions -----------------------------------------------------

  function setTimings(options) {
    options = options || {};

    if (options.blinkMinMs) th.blinkMinMs = options.blinkMinMs;

    if (options.blinkMaxMs) th.blinkMaxMs = options.blinkMaxMs;

    if (window.EyeTalkStore) {
      window.EyeTalkStore.setSetting("blinkMinMs", th.blinkMinMs);

      window.EyeTalkStore.setSetting("blinkMaxMs", th.blinkMaxMs);
    }
  }

  function getState() {
    return {
      running: running,

      faceSeen: faceSeen,

      left: left,

      right: right,

      score: score,

      closed: !!closedSince,

      closedMs: closedSince ? Math.round(performance.now() - closedSince) : 0,

      zone: zone,

      thresholds: Object.assign({}, th),

      source: sourceUsed,

      delegate: delegateUsed,
    };
  }

  // When the tab is hidden, forget any half-finished closure.

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) resetClosure();
  });

  window.EyeTalkEyes = {
    start: start,

    stop: stop,

    calibrate: calibrate,

    isRunning: function () {
      return running;
    },

    getState: getState,

    getZone: function () {
      return zone;
    },

    setTimings: setTimings,

    showPanel: showPanel,
  };
})();
