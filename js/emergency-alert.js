// js/emergency-alert.js - Ishani
// When an emergency happens, sends a WhatsApp alert to the caregiver.
// Listens for the "eyetalk:emergency" event (Contract 7), so emergency.js needs no change.
const ALERT_FALLBACK_PHONE = "+919539032584"; // used if the profile has no caregiver phone
let lastAlertTime = 0; // stops repeat alerts within 60 seconds
async function sendEmergencyAlert() {
  const now = Date.now();

  if (now - lastAlertTime < 60000) return; // already sent recently

  lastAlertTime = now;

  const profile = (window.EyeTalkStore && EyeTalkStore.getProfile()) || {};

  let phone = String(profile.caregiverPhone || ALERT_FALLBACK_PHONE).replace(
    /\s/g,
    "",
  );

  if (!phone.startsWith("+")) phone = "+91" + phone; // add India code if missing

  const name = profile.name || "The patient";

  try {
    const res = await fetch("/.netlify/functions/send-whatsapp", {
      method: "POST",

      body: JSON.stringify({
        to: phone,
        message: "EMERGENCY: " + name + " needs help now.",
      }),
    });

    console.log("WhatsApp alert:", await res.json());
  } catch (e) {
    console.log("WhatsApp alert failed", e);
  }
}
// Run automatically whenever anything raises an emergency
window.addEventListener("eyetalk:emergency", sendEmergencyAlert);
