// OWNER: Shamitha | EyeTalkPhrases: needs and quick phrases in en/kn/hi/ml
// Owner: Shamitha
// Purpose: needs + quick phrases for EyeTalk.
// English first. Other languages are added later.

function makeNeed(id, icon, label, sentence) {
  return {
    id: id,
    icon: icon,
    en: label, kn: label, hi: label, ml: label,
    say: { en: sentence, kn: sentence, hi: sentence, ml: sentence }
  };
}

const EyeTalkPhrases = {
  needs: [
    makeNeed("water",    "💧", "Water",         "I need water."),
    makeNeed("food",     "🍚", "Food",          "I am hungry. I need food."),
    makeNeed("washroom", "🚻", "Washroom",      "I need to use the washroom."),
    makeNeed("blanket",  "🛏️", "Blanket",       "I need a blanket."),
    makeNeed("bed",      "🔧", "Adjust my bed", "Please adjust my bed."),
    makeNeed("medicine", "💊", "Medicine",      "I need my medicine."),
    makeNeed("family",   "👪", "Call family",   "Please call my family.")
  ],
  quick: [
    makeNeed("thanks", "🙏", "Thank you",   "Thank you."),
    makeNeed("wait",   "✋", "Please wait", "Please wait."),
    makeNeed("love",   "❤️", "I love you",  "I love you."),
    makeNeed("yes",    "✅", "Yes",         "Yes."),
    makeNeed("no",     "❌", "No",          "No."),
    makeNeed("tired",  "😴", "I am tired",  "I am tired.")
  ]
};
// ---------------------------------------------------------------
// KANNADA (kn): UNCHECKED. Must be read by a native speaker before the demo.
// Fills in kn labels and spoken sentences over the English fallback.
// ---------------------------------------------------------------
var KN = {
  // needs
  water:    { label: "ನೀರು",               say: "ನನಗೆ ನೀರು ಬೇಕು." },
  food:     { label: "ಆಹಾರ",               say: "ನನಗೆ ಹಸಿವಾಗಿದೆ. ಆಹಾರ ಬೇಕು." },
  washroom: { label: "ಶೌಚಾಲಯ",            say: "ನನಗೆ ಶೌಚಾಲಯಕ್ಕೆ ಹೋಗಬೇಕು." },
  blanket:  { label: "ಹೊದಿಕೆ",             say: "ನನಗೆ ಹೊದಿಕೆ ಬೇಕು." },
  bed:      { label: "ಹಾಸಿಗೆ ಸರಿಪಡಿಸಿ",     say: "ದಯವಿಟ್ಟು ನನ್ನ ಹಾಸಿಗೆಯನ್ನು ಸರಿಪಡಿಸಿ." },
  medicine: { label: "ಔಷಧಿ",              say: "ನನಗೆ ಔಷಧಿ ಬೇಕು." },
  family:   { label: "ಕುಟುಂಬಕ್ಕೆ ಕರೆ ಮಾಡಿ",  say: "ದಯವಿಟ್ಟು ನನ್ನ ಕುಟುಂಬಕ್ಕೆ ಕರೆ ಮಾಡಿ." },
  // quick phrases
  thanks:   { label: "ಧನ್ಯವಾದಗಳು",         say: "ಧನ್ಯವಾದಗಳು." },
  wait:     { label: "ದಯವಿಟ್ಟು ಕಾಯಿರಿ",      say: "ದಯವಿಟ್ಟು ಕಾಯಿರಿ." },
  love:     { label: "ನಾನು ನಿನ್ನನ್ನು ಪ್ರೀತಿಸುತ್ತೇನೆ", say: "ನಾನು ನಿನ್ನನ್ನು ಪ್ರೀತಿಸುತ್ತೇನೆ." },
  yes:      { label: "ಹೌದು",               say: "ಹೌದು." },
  no:       { label: "ಇಲ್ಲ",                say: "ಇಲ್ಲ." },
  tired:    { label: "ಆಯಾಸ",               say: "ನನಗೆ ಆಯಾಸವಾಗಿದೆ." }
};

// Merge Kannada over the English fallback.
EyeTalkPhrases.needs.concat(EyeTalkPhrases.quick).forEach(function (item) {
  var t = KN[item.id];
  if (!t) return;
  item.kn = t.label;
  item.say.kn = t.say;
});