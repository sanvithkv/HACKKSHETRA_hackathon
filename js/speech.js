// OWNER: Sanvith | EyeTalkSpeech: speak(text, langCode)
// OWNER: Sanvith | EyeTalkSpeech: speaks text aloud using the browser's built-in voices
// ---------------------------------------------------------------------------
// PUBLIC FUNCTIONS (global object: EyeTalkSpeech)
//   speak(text, langCode, options) -> Promise that ALWAYS resolves (never throws) with
//        { spoken: true/false, lang: "kn-IN", voiceName: "...", reason: "..." }
//        langCode: "en" | "hi" | "kn" | "ml" (or a full tag like "kn-IN").
//                  If left out, the patient's profile language is used, else English.
//        options (optional): { rate: 0.9, pitch: 1, volume: 1 }
//        If spoken is false, the screen MUST show the text in large letters instead.
//        reasons: "no-voice" | "blocked-until-user-click" | "interrupted" |
//                 "not-supported" | "empty-text" | "error" | "timeout"
//   stop()                    -> stops speaking immediately
//   unlock()                  -> call once from a real click/keypress so Chrome allows
//                                speech later (needed because blinks are not clicks)
//   getAvailableLanguages()   -> { en: true, hi: false, kn: false, ml: false }
//   listVoices()              -> [{ name, lang }, ...]  (for testing which voices exist)
// ---------------------------------------------------------------------------

(function () {
  "use strict";

  // Short codes used in our profile -> full language tags used by browser voices.
  var LANG_MAP = { en: "en-IN", hi: "hi-IN", kn: "kn-IN", ml: "ml-IN" };

  var supported = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
  var voices = [];

  // Chrome loads its voice list a moment AFTER the page opens, so we reload it
  // when the browser tells us the list has changed.
  function loadVoices() {
    if (!supported) return;
    voices = window.speechSynthesis.getVoices() || [];
  }
  if (supported) {
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
  }

  // ---- helpers -------------------------------------------------------------

  // Turn "kn", "KN", "kn_IN" or "kn-IN" into a full tag like "kn-IN".
  function normalizeLang(code) {
    if (!code) {
      var profile = window.EyeTalkStore ? window.EyeTalkStore.getProfile() : null;
      code = profile && profile.language ? profile.language : "en";
    }
    code = String(code).replace("_", "-");
    if (code.indexOf("-") !== -1) {
      var parts = code.split("-");
      return parts[0].toLowerCase() + "-" + parts[1].toUpperCase();
    }
    return LANG_MAP[code.toLowerCase()] || "en-IN";
  }

  // Find a voice for a language tag. First try an exact match (kn-IN),
  // then any voice of the same base language (kn-*).
  function findVoice(tag) {
    loadVoices();
    var wanted = tag.toLowerCase();
    var base = wanted.split("-")[0];
    var i;
    for (i = 0; i < voices.length; i++) {
      if (voices[i].lang.replace("_", "-").toLowerCase() === wanted) return voices[i];
    }
    for (i = 0; i < voices.length; i++) {
      if (voices[i].lang.replace("_", "-").toLowerCase().split("-")[0] === base) return voices[i];
    }
    return null;
  }

  // ---- public functions ----------------------------------------------------

  function speak(text, langCode, options) {
    return new Promise(function (resolve) {
      options = options || {};
      text = String(text || "").trim();
      var tag = normalizeLang(langCode);

      if (!supported) return resolve({ spoken: false, lang: tag, reason: "not-supported" });
      if (!text) return resolve({ spoken: false, lang: tag, reason: "empty-text" });

      var voice = findVoice(tag);
      if (!voice) {
        // No voice for this language on this laptop. Do NOT read it with an English
        // voice (that sounds like gibberish). The caller shows the text instead.
        console.warn("EyeTalkSpeech: no voice for " + tag + ". Show the text on screen.");
        return resolve({ spoken: false, lang: tag, reason: "no-voice" });
      }

      window.speechSynthesis.cancel(); // stop anything already being spoken

      var utterance = new SpeechSynthesisUtterance(text);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      utterance.rate = options.rate || 0.9; // slightly slower than normal = clearer
      utterance.pitch = options.pitch || 1;
      utterance.volume = options.volume === undefined ? 1 : options.volume;

      var finished = false;
      function finish(result) {
        if (finished) return;
        finished = true;
        clearTimeout(safetyTimer);
        resolve(result);
      }

      // Safety net: Chrome sometimes never reports that speech ended.
      var safetyTimer = setTimeout(function () {
        finish({ spoken: false, lang: tag, voiceName: voice.name, reason: "timeout" });
      }, Math.max(6000, text.length * 150));

      utterance.onend = function () {
        finish({ spoken: true, lang: voice.lang, voiceName: voice.name });
      };
      utterance.onerror = function (e) {
        var reason = "error";
        if (e.error === "not-allowed") reason = "blocked-until-user-click";
        else if (e.error === "interrupted" || e.error === "canceled") reason = "interrupted";
        finish({ spoken: false, lang: tag, voiceName: voice.name, reason: reason });
      };

      window.speechSynthesis.speak(utterance);
    });
  }

  function stop() {
    if (supported) window.speechSynthesis.cancel();
  }

  // Chrome only allows speech after the user has clicked or pressed a key on the
  // page at least once. A blink is not a click, so the patient screen will have a
  // "Start" button that calls unlock(). It speaks one silent space.
  function unlock() {
    if (!supported) return;
    var silent = new SpeechSynthesisUtterance(" ");
    silent.volume = 0;
    window.speechSynthesis.speak(silent);
  }

  function getAvailableLanguages() {
    var result = {};
    Object.keys(LANG_MAP).forEach(function (short) {
      result[short] = findVoice(LANG_MAP[short]) !== null;
    });
    return result;
  }

  function listVoices() {
    loadVoices();
    return voices.map(function (v) {
      return { name: v.name, lang: v.lang };
    });
  }

  window.EyeTalkSpeech = {
    speak: speak,
    stop: stop,
    unlock: unlock,
    getAvailableLanguages: getAvailableLanguages,
    listVoices: listVoices,
  };
})();