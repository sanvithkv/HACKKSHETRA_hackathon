// OWNER: Sanvith (backend sync added by Ishani) | EyeTalkStore: profile + events, per patient
// ---------------------------------------------------------------------------
// Everyone saves and reads data ONLY through this file.
// NEW: data is saved per PATIENT and synced to the backend (netlify/functions/data.mjs),
// so the caregiver can see it from any device. localStorage is kept as a fast copy,
// so all the old functions still work exactly the same way.
//
// OLD PUBLIC FUNCTIONS (unchanged)
//   getProfile() / saveProfile(profile)
//   addEvent({type, text, urgent, extra}) / getEvents() / clearEvents()
//   onChange(callback) / getSetting(name, fallback) / setSetting(name, value)
//
// NEW PUBLIC FUNCTIONS
//   listPatients()            -> Promise of [{id, name}]
//   createPatient(profile)    -> Promise of the new id
//   setCurrentPatient(id)     -> this browser now saves data for that patient
//   getCurrentPatient()       -> id or null
//   loadPatient(id)           -> Promise of {profile, events} (caregiver view, any patient)
//
// If no patient is chosen (or the backend is not running, e.g. Live Server),
// everything still works locally like before.
// ---------------------------------------------------------------------------
(function () {
  "use strict";

  var API = "/.netlify/functions/data";

  var CURRENT_KEY = "eyetalk.currentPatient";

  var SETTINGS_KEY = "eyetalk.settings";

  var MAX_EVENTS = 500;

  var POLL_MS = 3000; // check the backend for new data every 3 seconds

  var VALID_TYPES = ["need", "pain", "talk", "work", "custom", "emergency"];

  var listeners = [];

  // Keys depend on the current patient, e.g. "eyetalk.events.lq3k9x-a8f2"

  // The caregiver page sets window.EYETALK_TAB_PATIENT = true before loading this file,

  // so its choice stays in that tab only and never changes the patient laptop's patient.

  function currentStorage() {
    return window.EYETALK_TAB_PATIENT ? sessionStorage : localStorage;
  }

  function getCurrentPatient() {
    try {
      return currentStorage().getItem(CURRENT_KEY) || null;
    } catch (e) {
      return null;
    }
  }

  function profileKey() {
    var p = getCurrentPatient();
    return p ? "eyetalk.profile." + p : "eyetalk.profile";
  }

  function eventsKey() {
    var p = getCurrentPatient();
    return p ? "eyetalk.events." + p : "eyetalk.events";
  }

  // ---- small helpers -------------------------------------------------------

  function readJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);

      return raw ? JSON.parse(raw) : fallback;
    } catch (err) {
      console.warn("EyeTalkStore: could not read " + key, err);

      return fallback;
    }
  }

  function writeJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));

      return true;
    } catch (err) {
      console.warn("EyeTalkStore: could not write " + key, err);

      return false;
    }
  }

  function notify(change) {
    listeners.slice().forEach(function (callback) {
      try {
        callback(change);
      } catch (err) {
        console.error("EyeTalkStore: a listener crashed", err);
      }
    });
  }

  function makeId() {
    return (
      Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8)
    );
  }

  // Send something to the backend. Never throws: if it fails we keep the local copy.

  function post(body) {
    return fetch(API, { method: "POST", body: JSON.stringify(body) })
      .then(function (r) {
        return r.json();
      })

      .catch(function (err) {
        console.warn("EyeTalkStore: backend not reachable", err);
        return null;
      });
  }

  function get(query) {
    return fetch(API + "?" + query)
      .then(function (r) {
        return r.ok ? r.json() : null;
      })

      .catch(function () {
        return null;
      });
  }

  // ---- profile -------------------------------------------------------------

  function getProfile() {
    return readJSON(profileKey(), null);
  }

  function saveProfile(profile) {
    var toSave = Object.assign({}, profile, {
      updated: new Date().toISOString(),
    });

    writeJSON(profileKey(), toSave);

    var p = getCurrentPatient();

    if (p) post({ action: "saveProfile", id: p, profile: toSave });

    notify({ kind: "profile" });

    return toSave;
  }

  // ---- events --------------------------------------------------------------

  function getEvents() {
    return readJSON(eventsKey(), []);
  }

  function addEvent(data) {
    data = data || {};

    var type = data.type;

    if (VALID_TYPES.indexOf(type) === -1) {
      console.warn(
        'EyeTalkStore: unknown event type "' +
          type +
          '". Saving it as "custom".',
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

    if (events.length > MAX_EVENTS)
      events = events.slice(events.length - MAX_EVENTS);

    writeJSON(eventsKey(), events);

    var p = getCurrentPatient();

    if (p) post({ action: "addEvent", id: p, event: event });

    notify({ kind: "events", event: event });

    return event;
  }

  function clearEvents() {
    try {
      localStorage.removeItem(eventsKey());
    } catch (err) {
      /* ignore */
    }

    var p = getCurrentPatient();

    if (p) post({ action: "clearEvents", id: p });

    notify({ kind: "events" });
  }

  // ---- settings (stay on this device only) ---------------------------------

  function getSetting(name, fallback) {
    var settings = readJSON(SETTINGS_KEY, {});

    return Object.prototype.hasOwnProperty.call(settings, name)
      ? settings[name]
      : fallback;
  }

  function setSetting(name, value) {
    var settings = readJSON(SETTINGS_KEY, {});

    settings[name] = value;

    writeJSON(SETTINGS_KEY, settings);

    notify({ kind: "settings", name: name });
  }

  // ---- patients (NEW) ------------------------------------------------------

  function listPatients() {
    return get("action=patients").then(function (list) {
      return list || [];
    });
  }

  function createPatient(profile) {
    return post({ action: "createPatient", profile: profile }).then(
      function (res) {
        return res && res.id ? res.id : null;
      },
    );
  }

  function setCurrentPatient(id) {
    try {
      if (id) currentStorage().setItem(CURRENT_KEY, id);
      else currentStorage().removeItem(CURRENT_KEY);
    } catch (e) {
      /* ignore */
    }

    notify({ kind: "all" });

    syncNow();
  }

  function loadPatient(id) {
    return get("action=get&id=" + encodeURIComponent(id)).then(function (data) {
      return data || { profile: null, events: [] };
    });
  }

  // ---- syncing with the backend --------------------------------------------

  // Every few seconds: download the current patient's data. Events are merged by id,

  // so an event that is still on its way to the server is never lost.

  function syncNow() {
    var p = getCurrentPatient();

    if (!p) return;

    loadPatient(p).then(function (data) {
      if (!data || getCurrentPatient() !== p) return;

      if (
        data.profile &&
        JSON.stringify(data.profile) !== JSON.stringify(getProfile())
      ) {
        writeJSON(profileKey(), data.profile);

        notify({ kind: "profile" });
      }

      var local = getEvents();

      var byId = {};

      (data.events || []).concat(local).forEach(function (e) {
        if (e && e.id) byId[e.id] = e;
      });

      var merged = Object.keys(byId)
        .map(function (k) {
          return byId[k];
        })

        .sort(function (a, b) {
          return a.time < b.time ? -1 : 1;
        })

        .slice(-MAX_EVENTS);

      if (merged.length !== local.length) {
        writeJSON(eventsKey(), merged);

        notify({ kind: "events", event: merged[merged.length - 1] });
      }
    });
  }

  // Only the top page polls (not every iframe screen)

  if (window.top === window) {
    setInterval(syncNow, POLL_MS);

    syncNow();
  }

  // ---- listening for changes -----------------------------------------------

  function onChange(callback) {
    if (typeof callback !== "function") {
      console.warn("EyeTalkStore.onChange needs a function");

      return function () {};
    }

    listeners.push(callback);

    return function stopListening() {
      var index = listeners.indexOf(callback);

      if (index !== -1) listeners.splice(index, 1);
    };
  }

  // Another tab or iframe changed localStorage

  window.addEventListener("storage", function (e) {
    if (e.key === profileKey()) notify({ kind: "profile" });
    else if (e.key === eventsKey()) notify({ kind: "events" });
    else if (e.key === SETTINGS_KEY) notify({ kind: "settings" });
    else if (e.key === CURRENT_KEY || e.key === null) notify({ kind: "all" });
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

    listPatients: listPatients,

    createPatient: createPatient,

    setCurrentPatient: setCurrentPatient,

    getCurrentPatient: getCurrentPatient,

    loadPatient: loadPatient,

    EVENT_TYPES: VALID_TYPES,
  };
})();
