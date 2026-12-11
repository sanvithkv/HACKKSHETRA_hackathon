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