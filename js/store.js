// OWNER: Sanvith | EyeTalkStore: saves profile and events (localStorage now, Firebase later)
// OWNER: Sanvith | EyeTalkStore: saves the patient profile and the event log
// ---------------------------------------------------------------------------
// Everyone saves and reads data ONLY through this file. Right now it uses the
// browser's localStorage. Later (Step 2) the inside can switch to Firebase
// without changing any of the function names below.
//
// PUBLIC FUNCTIONS (global object: EyeTalkStore)
//   getProfile()               -> profile object, or null if none saved yet
//   saveProfile(profile)       -> saves the profile, returns what was saved
//   addEvent({type, text, urgent, extra}) -> saves one event, returns it
//   getEvents()                -> array of events (oldest first, newest last)
//   clearEvents()              -> deletes all events
//   onChange(callback)         -> callback runs when anything changes, even
//                                 from another tab. Returns a function that
//                                 stops listening.
//   getSetting(name, fallback) / setSetting(name, value) -> small settings
//                                 such as scan speed and eye calibration
//
// Event types: need, pain, talk, work, custom, emergency
// Profile fields: name, age, language (en|kn|hi|ml), condition, caregiverName,
//   caregiverPhone, occupation, responsibilities, commonProblems, notes
// ---------------------------------------------------------------------------

(function () {
  "use strict";

  // The names under which data is stored in the browser.
  var PROFILE_KEY = "eyetalk.profile";
  var EVENTS_KEY = "eyetalk.events";
  var SETTINGS_KEY = "eyetalk.settings";

  var MAX_EVENTS = 500; // keep only the newest 500 events so storage never fills up
  var VALID_TYPES = ["need", "pain", "talk", "work", "custom", "emergency"];

  // Functions that want to be told when data changes.
  var listeners = [];

  // ---- small helpers -------------------------------------------------------

  // Read JSON from localStorage. If anything goes wrong, return the fallback.
  function readJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (err) {
      console.warn("EyeTalkStore: could not read " + key, err);
      return fallback;
    }
  }

  // Write JSON to localStorage. Returns true if it worked.
  function writeJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (err) {
      console.warn("EyeTalkStore: could not write " + key, err);
      return false;
    }
  }

  // Tell every listener that something changed.
  function notify(change) {
    listeners.slice().forEach(function (callback) {
      try {
        callback(change);
      } catch (err) {
        console.error("EyeTalkStore: a listener crashed", err);
      }
    });
  }

  // A unique id for each event, for example "lq3k9x-a8f2zq".
  function makeId() {
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  }

  // ---- profile -------------------------------------------------------------

  function getProfile() {
    return readJSON(PROFILE_KEY, null);
  }

  function saveProfile(profile) {
    var toSave = Object.assign({}, profile, { updated: new Date().toISOString() });
    writeJSON(PROFILE_KEY, toSave);
    notify({ kind: "profile" });
    return toSave;
  }

  // ---- events --------------------------------------------------------------

  function getEvents() {
    return readJSON(EVENTS_KEY, []);
  }

  function addEvent(data) {
    data = data || {};
    var type = data.type;

    if (VALID_TYPES.indexOf(type) === -1) {
      console.warn(
        'EyeTalkStore: unknown event type "' + type + '". Saving it as "custom". Valid types: ' +
          VALID_TYPES.join(", ")
      );
      type = "custom";
    }

    var event = {
      id: makeId(),
      time: new Date().toISOString(),
      type: type,
      text: String(data.text || ""),
      urgent: !!data.urgent,
      extra: data.extra || {},
    };

    var events = getEvents();
    events.push(event);
    if (events.length > MAX_EVENTS) {
      events = events.slice(events.length - MAX_EVENTS);
    }
    writeJSON(EVENTS_KEY, events);
    notify({ kind: "events", event: event });
    return event;
  }

  function clearEvents() {
    try {
      localStorage.removeItem(EVENTS_KEY);
    } catch (err) {
      console.warn("EyeTalkStore: could not clear events", err);
    }
    notify({ kind: "events" });
  }

  // ---- settings (scan speed, calibration values, ...) ----------------------

  function getSetting(name, fallback) {
    var settings = readJSON(SETTINGS_KEY, {});
    return Object.prototype.hasOwnProperty.call(settings, name) ? settings[name] : fallback;
  }

  function setSetting(name, value) {
    var settings = readJSON(SETTINGS_KEY, {});
    settings[name] = value;
    writeJSON(SETTINGS_KEY, settings);
    notify({ kind: "settings", name: name });
  }

  // ---- listening for changes -----------------------------------------------

  function onChange(callback) {
    if (typeof callback !== "function") {
      console.warn("EyeTalkStore.onChange needs a function");
      return function () {};
    }
    listeners.push(callback);
    // Return a function that removes this listener again.
    return function stopListening() {
      var index = listeners.indexOf(callback);
      if (index !== -1) listeners.splice(index, 1);
    };
  }

  // The browser fires "storage" when ANOTHER tab or iframe changes localStorage.
  // This is how the caregiver tab learns about what the patient tab saved.
  window.addEventListener("storage", function (e) {
    if (e.key === PROFILE_KEY) notify({ kind: "profile" });
    else if (e.key === EVENTS_KEY) notify({ kind: "events" });
    else if (e.key === SETTINGS_KEY) notify({ kind: "settings" });
    else if (e.key === null) notify({ kind: "all" }); // storage was cleared completely
  });

  // ---- make it available to every page -------------------------------------

  window.EyeTalkStore = {
    getProfile: getProfile,
    saveProfile: saveProfile,
    addEvent: addEvent,
    getEvents: getEvents,
    clearEvents: clearEvents,
    onChange: onChange,
    getSetting: getSetting,
    setSetting: setSetting,
    EVENT_TYPES: VALID_TYPES,
  };
})();