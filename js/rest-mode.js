// EyeTalk - js/rest-mode.js | Owner: Ishani
// REST MODE: blink 3 times fast to rest (no clicks), blink 3 times fast again to wake up.
//   - eyes.js sends "eyetalk:quickblink" for every quick natural blink (under 0.4 s).
//   - 3 quick blinks within 1.5 seconds switch rest mode on / off.
//   - While resting: blinks do NOT click and scanning stops.
//   - While resting, closing the eyes for 3 s does NOT start the emergency alarm
//     (a resting patient keeps their eyes closed). The EMERGENCY button still works by click.
//   - Testing without a camera: press R. A caregiver can also click the rest screen to wake it.
(function () {
  "use strict";

  var BLINKS_NEEDED = 3;

  var WINDOW_MS = 1500;

  var resting = false;

  var blinkTimes = [];

  var overlay = null;

  function buildOverlay() {
    overlay = document.createElement("div");

    overlay.id = "restOverlay";

    overlay.hidden = true;

    overlay.style.cssText =
      "position:fixed;inset:0;z-index:1400;background:rgba(5,10,30,0.92);color:#fff;" +
      "display:flex;flex-direction:column;align-items:center;justify-content:center;" +
      "text-align:center;font-family:Arial,sans-serif;padding:24px;cursor:pointer;";

    overlay.innerHTML =
      '<div style="font-size:90px;margin-bottom:10px">😴</div>' +
      '<div style="font-size:64px;font-weight:bold;margin-bottom:16px">Resting</div>' +
      '<div style="font-size:30px;max-width:900px">Blink 3 times fast to wake up.</div>' +
      '<div style="font-size:20px;opacity:0.7;margin-top:24px">Caregiver: click anywhere to wake.</div>';

    overlay.addEventListener("click", function () {
      setResting(false);
    });

    document.body.appendChild(overlay);
  }

  function say(text) {
    if (window.EyeTalkSpeech) window.EyeTalkSpeech.speak(text, "en");
  }

  function setResting(on) {
    if (on === resting) return;

    resting = on;

    if (!overlay) buildOverlay();

    overlay.hidden = !on;

    if (window.EyeTalkNav) {
      if (on) window.EyeTalkNav.pause();
      else window.EyeTalkNav.resume();
    }

    say(on ? "Resting" : "I'm back");

    if (window.EyeTalkStore) {
      window.EyeTalkStore.addEvent({
        type: "rest",

        text: on ? "Patient started resting" : "Patient is back from rest",

        urgent: false,
      });
    }
  }

  function toggle() {
    setResting(!resting);
  }

  // Count quick blinks

  window.addEventListener("eyetalk:quickblink", function () {
    var now = Date.now();

    blinkTimes.push(now);

    blinkTimes = blinkTimes.filter(function (t) {
      return now - t <= WINDOW_MS;
    });

    if (blinkTimes.length >= BLINKS_NEEDED) {
      blinkTimes = [];

      toggle();
    }
  });

  // While resting, stop every "click" blink before nav.js sees it.

  window.addEventListener(
    "eyetalk:select",
    function (e) {
      if (resting) e.stopImmediatePropagation();
    },
    true,
  );

  // While resting, ignore the eyes-closed emergency and the closure progress bar.

  window.addEventListener(
    "eyetalk:emergency",
    function (e) {
      if (resting) e.stopImmediatePropagation();
    },
    true,
  );

  window.addEventListener(
    "eyetalk:closure",
    function (e) {
      if (resting) e.stopImmediatePropagation();
    },
    true,
  );

  // The emergency overlay resumes nav.js when it closes. Keep it paused if still resting.

  setInterval(function () {
    var emergencyOpen = document.getElementById("emergencyOverlay");

    emergencyOpen = emergencyOpen && !emergencyOpen.hidden;

    if (resting && !emergencyOpen && window.EyeTalkNav)
      window.EyeTalkNav.pause();
  }, 500);

  // Press R to test without a camera.

  document.addEventListener("keydown", function (e) {
    var tag = e.target && e.target.tagName;

    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

    if ((e.key === "r" || e.key === "R") && !e.repeat) toggle();
  });

  window.EyeTalkRest = {
    isResting: function () {
      return resting;
    },
    set: setResting,
    toggle: toggle,
  };
})();
