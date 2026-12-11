// EyeTalk - js/keyboard.js | Owner: Amogha
// Use: EyeKeyboard.open({ title, grid, key, heading, onDone })
(function () {
  const GROUPS = [
    ["A – F", "abcdef"],
    ["G – L", "ghijkl"],
    ["M – R", "mnopqr"],

    ["S – X", "stuvwx"],
    ["Y Z . Space", ["y", "z", ".", "Space"]],
  ];

  const STARTERS = (
    "i am feeling better today. i want to write about my family. " +
    "my recovery is slow but i am not giving up. thank you for your help and support. " +
    "this is a report about my work. the project is going well. i love my family. " +
    "how can we learn more about health. what is the best way to do this."
  ).split(".");

  const count = {},
    next = {};

  function learn(sentence, weight) {
    let before = "^";

    (sentence.toLowerCase().match(/[a-z']+/g) || []).forEach(function (word) {
      count[word] = (count[word] || 0) + weight;

      next[before] = next[before] || {};

      next[before][word] = (next[before][word] || 0) + weight;

      before = word;
    });
  }

  STARTERS.forEach(function (s) {
    learn(s, 1);
  });

  EyeTalkStore.getEvents()

    .filter(function (e) {
      return e.type === "custom";
    })

    .forEach(function (e) {
      learn(e.text, 3);
    });

  function distance(a, b) {
    // number of typing mistakes between two words

    const d = [];

    for (let i = 0; i <= a.length; i++) {
      d[i] = [i];

      for (let j = 1; j <= b.length; j++) {
        if (i === 0) {
          d[0][j] = j;
          continue;
        }

        d[i][j] = Math.min(
          d[i - 1][j] + 1,
          d[i][j - 1] + 1,

          d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
        );

        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
        }
      }
    }

    return d[a.length][b.length];
  }

  let options, typed, history;

  function currentWord() {
    return typed.split(/[\s.]/).pop().toLowerCase();
  }

  function suggestions() {
    const part = currentWord();

    const sentence = typed
      .slice(0, typed.length - part.length)
      .split(".")
      .pop();

    const done = sentence.toLowerCase().match(/[a-z']+/g) || [];

    const before = done.length ? done[done.length - 1] : "^";

    function score(w) {
      return count[w] + 20 * ((next[before] || {})[w] || 0);
    }

    const ranked = Object.keys(count).sort(function (a, b) {
      return score(b) - score(a);
    });

    const found = ranked
      .filter(function (w) {
        return w.startsWith(part);
      })
      .slice(0, 7);

    if (part.length < 3 || count[part]) return found;

    const fixes = ranked
      .filter(function (w) {
        return (
          !found.includes(w) && distance(part, w) <= (part.length >= 5 ? 2 : 1)
        );
      })
      .slice(0, 3);

    return found.slice(0, 7 - fixes.length).concat(fixes);
  }

  function show(heading, items) {
    options.title.textContent =
      heading.length > 90 ? "…" + heading.slice(-90) : heading;

    options.grid.innerHTML = "";

    items.forEach(function (item) {
      const button = document.createElement("button");

      button.className = "tile selectable";

      button.innerHTML = item[0];

      button.onclick = item[1];

      options.grid.appendChild(button);
    });
  }

  function change(value) {
    history.push(typed);

    typed = value;

    EyeTalkStore.setSetting(options.key, typed); // keeps the draft safe

    main();
  }

  function main() {
    const preview = suggestions().slice(0, 3).join(", ");

    const items = [["💡 Suggestions<small>" + preview + "</small>", words]];

    GROUPS.forEach(function (g) {
      items.push([
        g[0],
        function () {
          letters(g[1]);
        },
      ]);
    });

    items.push(["Undo", undo]);

    items.push(["✅ Done", done]);

    show(typed || options.heading, items);
  }

  function letters(group) {
    const items = Array.from(group).map(function (key) {
      return [
        key.length === 1 ? key.toUpperCase() : key,
        function () {
          if (key === ".") change(typed.trimEnd() + ". ");
          else change(typed + (key === "Space" ? " " : key));
        },
      ];
    });

    items.push(["⬅ Letters", main]);

    show(typed || "Pick a letter", items);
  }

  function words() {
    const items = suggestions().map(function (word) {
      return [
        word,
        function () {
          change(
            typed.slice(0, typed.length - currentWord().length) + word + " ",
          );
        },
      ];
    });

    items.push(["⬅ Letters", main]);

    show(typed || "Pick a word", items);
  }

  function undo() {
    typed = history.length
      ? history.pop()
      : typed.trimEnd().replace(/\S+$/, "");

    EyeTalkStore.setSetting(options.key, typed);

    main();
  }

  function done() {
    // Capital letters for "I" and the start of each sentence

    const text = typed
      .trim()
      .replace(/\bi\b/g, "I")

      .replace(/(^|\. )([a-z])/g, function (m, a, b) {
        return a + b.toUpperCase();
      });

    learn(text, 3);

    // NEW (backend step 5): save what the patient typed under the current patient,

    // so the caregiver sees it and the suggestions learn from this patient's own words.

    if (text) {
      EyeTalkStore.addEvent({
        type: "custom",
        text: text,
        extra: { from: "keyboard" },
      });
    }

    options.grid.innerHTML = "";

    options.onDone(text);
  }

  window.EyeKeyboard = {
    open: function (settings) {
      options = settings;

      typed = EyeTalkStore.getSetting(options.key, "");

      history = [];

      main();
    },
  };
})();
