// js/emergency-alert.js - Ishani
// When an emergency happens, sends a WhatsApp alert to the caregiver.
// Watches the red emergency overlay in patient.html, so emergency.js needs no change.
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
// Run automatically whenever the red emergency screen appears.
// We watch the overlay instead of one event, so EVERY trigger works:
// eye closure, Space held, button click, and dwell.
const emergencyOverlay = document.getElementById("emergencyOverlay");
if (emergencyOverlay) {
  new MutationObserver(function () {
    if (!emergencyOverlay.hidden) sendEmergencyAlert();
  }).observe(emergencyOverlay, {
    attributes: true,
    attributeFilter: ["hidden"],
  });
}
