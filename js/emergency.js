// OWNER: Sanvith | EyeTalkEmergency: emergency overlay, speech, saved alert, and the 2-second dwell trigger
// ---------------------------------------------------------------------------
// FOUR WAYS TO TRIGGER AN EMERGENCY (all lead to trigger())
//   1. Eye closed 3 seconds, or Space held 3 seconds -> event "eyetalk:emergency"
//   2. The pointer rests on the Emergency button for 2 seconds ("dwell")
//   3. The Emergency button is clicked, or highlighted by the scanner and selected
//   4. A select (Space tap / blink) happens while the pointer is on the Emergency button
//   Real gaze-based dwell is NOT built yet. startDwell()/stopDwell() are ready for it.
//
// WHAT HAPPENS ON AN EMERGENCY
//   - red flashing overlay with large text (works even if speech fails)
//   - the scanner is paused
//   - an urgent event is saved: {type:"emergency", urgent:true}
//   - speaks "Emergency. I need help." every 8 seconds
//   - a CAREGIVER cancels it: click the cancel button or press Esc (the patient cannot
//     cancel by accident, because the scanner is paused)
//
// PUBLIC FUNCTIONS (global object: EyeTalkEmergency)
//   init({button, fill, overlay, who, cancelButton})
//   trigger(source)   start the emergency, returns false if one is already active
//   cancel()          caregiver cancels
//   isActive()
//   startDwell() / stopDwell()
// ---------------------------------------------------------------------------

(function () {
  "use strict";

  var DWELL_MS = 2000; // pointer on the button this long = emergency
  var REPEAT_SPEECH_MS = 8000; // speak again every 8 seconds while active

  // What to say, per language. Have a native speaker check hi / kn / ml before the demo.
  var SAY = {
    en: "Emergency. I need help.",
    hi: "आपातकाल। मुझे मदद चाहिए।",
    kn: "ತುರ್ತು ಪರಿಸ್ಥಿತಿ. ನನಗೆ ಸಹಾಯ ಬೇಕು.",
    ml: "അടിയന്തരം. എനിക്ക് സഹായം വേണം.",
  };

  var els = {};
  var active = false;
  var hovering = false; // true while the pointer is on the Emergency button
  var repeatTimer = null;
  var dwellFrame = null;
  var dwellStart = 0;

  // ---- helpers -------------------------------------------------------------

  function getProfile() {
    return window.EyeTalkStore ? window.EyeTalkStore.getProfile() : null;
  }

  function patientName() {
    var profile = getProfile();
    return profile && profile.name ? profile.name : "The patient";
  }

  function patientLang() {
    var profile = getProfile();
    var lang = profile && profile.language ? profile.language : "en";
    return SAY[lang] ? lang : "en";
  }

  function setFill(fraction) {
    if (els.fill) els.fill.style.width = Math.max(0, Math.min(1, fraction)) * 100 + "%";
  }

  // Speak the emergency phrase. If the patient's language has no voice on this
  // laptop, speak the English version instead (an emergency must never be silent).
  function sayEmergency() {
    if (!window.EyeTalkSpeech) return;
    var lang = patientLang();
    window.EyeTalkSpeech.speak(SAY[lang], lang).then(function (result) {
      if (!result.spoken && result.reason === "no-voice" && lang !== "en" && active) {
        window.EyeTalkSpeech.speak(SAY.en, "en");
      }
    });
  }

  // ---- main functions ------------------------------------------------------

  function trigger(source) {
    if (active) return false;
    active = true;
    stopDwell();

    if (els.who) els.who.textContent = patientName() + " needs help now.";
    if (els.overlay) els.overlay.hidden = false;
    if (window.EyeTalkNav) window.EyeTalkNav.pause();

    if (window.EyeTalkStore) {
      window.EyeTalkStore.addEvent({
        type: "emergency",
        text: "EMERGENCY: " + patientName() + " needs help immediately",
        urgent: true,
        extra: { source: source || "unknown" },
      });
    }

    sayEmergency();
    clearInterval(repeatTimer);
    repeatTimer = setInterval(function () {
      if (active) sayEmergency();
    }, REPEAT_SPEECH_MS);

    console.warn("EMERGENCY triggered by: " + (source || "unknown"));
    return true;
  }

  function cancel() {
    if (!active) return;
    active = false;
    clearInterval(repeatTimer);
    if (window.EyeTalkSpeech) window.EyeTalkSpeech.stop();
    if (els.overlay) els.overlay.hidden = true;

    if (window.EyeTalkStore) {
      window.EyeTalkStore.addEvent({
        type: "emergency",
        text: "Emergency alarm cancelled by caregiver",
        urgent: false,
        extra: { source: "caregiver-cancel", cancelled: true },
      });
    }
    if (window.EyeTalkNav) window.EyeTalkNav.resume();
  }

  function isActive() {
    return active;
  }

  // ---- dwell: pointer (later: gaze) resting on the Emergency button ---------

  function startDwell() {
    if (active || dwellFrame) return;
    dwellStart = Date.now();
    (function step() {
      var fraction = (Date.now() - dwellStart) / DWELL_MS;
      setFill(fraction);
      if (fraction >= 1) {
        dwellFrame = null;
        setFill(0);
        trigger("dwell");
        return;
      }
      dwellFrame = requestAnimationFrame(step);
    })();
  }

  function stopDwell() {
    if (dwellFrame) {
      cancelAnimationFrame(dwellFrame);
      dwellFrame = null;
    }
    setFill(0);
  }

  // ---- setup ---------------------------------------------------------------

  function init(options) {
    els = options || {};

    // 1. The "eyetalk:emergency" event (eye closure or Space held 3 seconds).
    window.addEventListener("eyetalk:emergency", function (e) {
      trigger(e.detail && e.detail.source ? e.detail.source : "closure");
    });

    // 2. A select (Space tap or blink) while the pointer is on the Emergency button.
    //    This listener is added BEFORE nav.js adds its own, so it runs first and pauses
    //    the scanner before the scanner could click some other highlighted button.
    window.addEventListener("eyetalk:select", function () {
      if (hovering && !active) trigger("button-hover-select");
    });

    // 3. The Emergency button: clicked (mouse, or selected by the scanner) or dwelled on.
    if (els.button) {
      els.button.addEventListener("click", function () {
        trigger("button");
      });
      els.button.addEventListener("mouseenter", function () {
        hovering = true;
        startDwell();
      });
      els.button.addEventListener("mouseleave", function () {
        hovering = false;
        stopDwell();
      });
    }

    // 4. The caregiver cancels.
    if (els.cancelButton) els.cancelButton.addEventListener("click", cancel);
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") cancel();
    });
  }

  window.EyeTalkEmergency = {
    init: init,
    trigger: trigger,
    cancel: cancel,
    isActive: isActive,
    startDwell: startDwell,
    stopDwell: stopDwell,
  };
})();