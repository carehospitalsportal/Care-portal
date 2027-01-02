
/* =========================================================
   T&C LIFE LINE (SAFE ROUTE - PHASE 2.3)
   - Apple iOS Home Hub + 4 Tabs (Home · Map · Comms · SOS)
   - Top Bar Theme Toggle + Refresh Sync
   - Instant Share App Button (Native Web Share + Copy Fallback)
   - Unified Profile, Medical ICE & Backup PIN (1-Tap Save)
   - Full Account Recovery (Chats, Calls, Contacts, Medical & IDs)
   - Mobile Keyboard / Chat Input Visibility Fix
========================================================= */

const CONFIG = window.SAFE_ROUTE_CONFIG || {};

const SUPABASE_READY =
  Boolean(CONFIG.SUPABASE_URL) &&
  Boolean(CONFIG.SUPABASE_ANON_KEY) &&
  !CONFIG.SUPABASE_URL.includes("YOUR_") &&
  !CONFIG.SUPABASE_ANON_KEY.includes("YOUR_");

const supabaseClient = SUPABASE_READY
  ? window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY)
  : null;

const $ = (id) => document.getElementById(id);

function setStatus(text) {
  if ($("mapStatus")) $("mapStatus").textContent = text;
}

function setConnection(text, type = "") {
  if ($("connection")) {
    $("connection").textContent = text;
    $("connection").className = "badge " + type;
  }
}

function showMapToast(text, onClick) {
  const toast = $("mapToast");
  if (!toast) return;
  toast.textContent = text;
  toast.classList.remove("hidden");
  toast.onclick = onClick || (() => toast.classList.add("hidden"));
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function normalizeLookupKey(raw) {
  const t = String(raw || "").trim().toLowerCase();
  if (!t) return "";
  const digits = t.replace(/\D/g, "");
  if (digits.length >= 10 && /^[+\d\s()-]+$/.test(t)) {
    return digits.slice(-10);
  }
  return t.replace(/\s+/g, " ");
}

/* =========================================================
   REDUNDANT LOCAL ID HISTORY (localStorage + IndexedDB)
========================================================= */

const ID_HISTORY_KEY = "tc_lifeline_id_history_v1";

function openIdb() {
  return new Promise((resolve) => {
    if (!("indexedDB" in window)) return resolve(null);
    const req = indexedDB.open("tc_lifeline_idb", 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains("kv")) req.result.createObjectStore("kv");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

async function saveIdToHistory(safeId) {
  const clean = String(safeId || "").trim().toUpperCase();
  if (!clean) return;
  let list = [];
  try { list = JSON.parse(localStorage.getItem(ID_HISTORY_KEY) || "[]"); } catch {}
  if (!Array.isArray(list)) list = [];
  const next = [clean, ...list.filter((x) => x !== clean)].slice(0, 10);
  localStorage.setItem(ID_HISTORY_KEY, JSON.stringify(next));

  const idb = await openIdb();
  if (idb) {
    try {
      const tx = idb.transaction("kv", "readwrite");
      tx.objectStore("kv").put(next, ID_HISTORY_KEY);
    } catch {}
  }
}

async function getPreviousIdsOnDevice(excludeId) {
  let list = [];
  try { list = JSON.parse(localStorage.getItem(ID_HISTORY_KEY) || "[]"); } catch {}
  if (!Array.isArray(list)) list = [];

  const idb = await openIdb();
  if (idb) {
    try {
      const idbList = await new Promise((res) => {
        const tx = idb.transaction("kv", "readonly");
        const req = tx.objectStore("kv").get(ID_HISTORY_KEY);
        req.onsuccess = () => res(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => res([]);
      });
      list = [...new Set([...list, ...idbList])];
    } catch {}
  }
  return list.filter((id) => id && id !== excludeId);
}

/* =========================================================
   WEB AUDIO CHIMES, RINGTONE & HAPTIC VIBRATION
========================================================= */

let audioCtx = null;
let ringLoopTimer = null;

function ensureAudioContext() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
  return audioCtx;
}

["pointerdown", "keydown"].forEach((evt) => {
  window.addEventListener(evt, () => ensureAudioContext(), { once: true, passive: true });
});

function triggerHapticAlert(kind = "msg") {
  if (!("vibrate" in navigator)) return;
  try {
    if (kind === "call" || kind === "sos") navigator.vibrate([350, 120, 350, 120, 350]);
    else navigator.vibrate([220, 90, 220]);
  } catch {}
}

function playToneSequence(notes) {
  const ctx = ensureAudioContext();
  if (!ctx || ctx.state !== "running") return;
  let offset = ctx.currentTime;
  for (const [freq, dur, vol = 0.14] of notes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, offset);
    gain.gain.setValueAtTime(0.0001, offset);
    gain.gain.exponentialRampToValueAtTime(vol, offset + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, offset + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(offset);
    osc.stop(offset + dur + 0.02);
    offset += dur * 0.85;
  }
}

function playAlertTone(kind = "msg") {
  triggerHapticAlert(kind);
  if (kind === "sos") playToneSequence([[980, 0.16, 0.22], [740, 0.16, 0.22], [980, 0.22, 0.24]]);
  else if (kind === "call") playToneSequence([[659, 0.18, 0.18], [784, 0.18, 0.18], [988, 0.26, 0.18]]);
  else playToneSequence([[880, 0.11, 0.13], [1174, 0.18, 0.14]]);
}

function startCallRingLoop() {
  stopCallRingLoop();
  playAlertTone("call");
  ringLoopTimer = setInterval(() => {
    if (callState === "ringing") playAlertTone("call");
    else stopCallRingLoop();
  }, 2400);
}

function stopCallRingLoop() {
  if (ringLoopTimer) { clearInterval(ringLoopTimer); ringLoopTimer = null; }
}

/* =========================================================
   PREFERENCES, MEDICAL ID, RECOVERY & CONTACTS STORAGE
========================================================= */

const PREF_KEY = "tc_lifeline_prefs_v2";
const MED_KEY = "tc_lifeline_medical_v1";
const NAME_KEY = "safe_route_display_name";
const PROFILE_PROMPTED_KEY = "tc_lifeline_profile_prompted_v1";
const RECENT_KEY = "safe_route_recent_v2";
const SAVED_CONTACTS_KEY = "tc_lifeline_saved_contacts_v1";
const RECOVERY_PIN_SET_KEY = "tc_lifeline_rec_pin_set_v1";
const CALL_LOG_KEY = "tc_lifeline_calls_v1";

const DEFAULT_PREFS = {
  theme: "system",
  lang: "en",
  unit: "km",
  mapStyle: "auto",
  radius: 3000,
  autoLocate: true,
  includeMed: true,
  autoUpdate: true
};

const DEFAULT_MEDICAL = { name: "", blood: "", icePhone: "", notes: "" };

function loadPrefs() {
  try { return { ...DEFAULT_PREFS, ...(JSON.parse(localStorage.getItem(PREF_KEY) || "{}")) }; }
  catch { return { ...DEFAULT_PREFS }; }
}

function loadMedical() {
  try { return { ...DEFAULT_MEDICAL, ...(JSON.parse(localStorage.getItem(MED_KEY) || "{}")) }; }
  catch { return { ...DEFAULT_MEDICAL }; }
}

let prefs = loadPrefs();
let medical = loadMedical();
let myDisplayName = (localStorage.getItem(NAME_KEY) || "").trim();
let hasRecoveryPin = localStorage.getItem(RECOVERY_PIN_SET_KEY) === "1";

/* =========================================================
   6-LANGUAGE TRANSLATION DICTIONARY
========================================================= */

const I18N = {
  en: {
    brand_sub: "LIFE LINE", locate: "Locate", sos: "SOS", route_btn: "Route",
    hospital: "Hospital", pharmacy: "Pharmacy", police: "Police", metro: "Metro",
    bus: "Bus", fuel: "Fuel", atm: "ATM",
    tab_home: "Home", tab_map: "Map", tab_map_route: "Map & Route",
    tab_comms: "Comms", tab_sos: "SOS", settings_title: "Settings",
    connect_btn: "Connect", send_btn: "Send", sos_alert_btn: "Send Emergency GPS Alert Now"
  },
  te: {
    brand_sub: "లైఫ్ లైన్", locate: "గుర్తించు", sos: "అత్యవసర", route_btn: "మార్గం",
    hospital: "ఆసుపత్రి", pharmacy: "మెడికల్", police: "పోలీస్", metro: "మెట్రో",
    bus: "బస్సు", fuel: "పెట్రోల్", atm: "ఏటీఎం",
    tab_home: "హోమ్", tab_map: "మ్యాప్", tab_map_route: "మ్యాప్ & మార్గం",
    tab_comms: "చాట్", tab_sos: "అత్యవసర", settings_title: "సెట్టింగ్స్",
    connect_btn: "కనెక్ట్", send_btn: "పంపు", sos_alert_btn: "అత్యవసర GPS అలర్ట్ పంపు"
  },
  hi: {
    brand_sub: "लाइफ लाइन", locate: "लोकेशन", sos: "आपातकाल", route_btn: "रास्ता",
    hospital: "अस्पताल", pharmacy: "दवाखाना", police: "पुलिस", metro: "मेट्रो",
    bus: "बस", fuel: "ईंधन", atm: "एटीएम",
    tab_home: "होम", tab_map: "मैप", tab_map_route: "मैप और रास्ता",
    tab_comms: "चैट", tab_sos: "आपातकाल", settings_title: "सेटिंग्स",
    connect_btn: "जोड़ें", send_btn: "भेजें", sos_alert_btn: "आपातकालीन GPS अलर्ट भेजें"
  },
  kn: {
    brand_sub: "ಲೈಫ್ ಲೈನ್", locate: "ಸ್ಥಳ", sos: "ತುರ್ತು", route_btn: "ಮಾರ್ಗ",
    hospital: "ಆಸ್ಪತ್ರೆ", pharmacy: "ಔಷಧಿ", police: "ಪೊಲೀಸ್", metro: "ಮೆಟ್ರೋ",
    bus: "ಬಸ್", fuel: "ಇಂಧನ", atm: "ಎಟಿಎಂ",
    tab_home: "ಹೋಮ್", tab_map: "ನಕ್ಷೆ", tab_map_route: "ನಕ್ಷೆ & ಮಾರ್ಗ",
    tab_comms: "ಚಾಟ್", tab_sos: "ತುರ್ತು", settings_title: "ಸೆಟ್ಟಿಂಗ್‌ಗಳು",
    connect_btn: "ಸಂಪರ್ಕಿಸಿ", send_btn: "ಕಳುಹಿಸಿ", sos_alert_btn: "ತುರ್ತು GPS ಎಚ್ಚರಿಕೆ ಕಳುಹಿಸಿ"
  },
  ta: {
    brand_sub: "லைஃப் லைன்", locate: "இடம்", sos: "அவசரம்", route_btn: "பாதை",
    hospital: "மருத்துவமனை", pharmacy: "மருந்தகம்", police: "காவல்", metro: "மெட்ரோ",
    bus: "பேருந்து", fuel: "எரிபொருள்", atm: "ஏடிஎம்",
    tab_home: "முகப்பு", tab_map: "வரைபடம்", tab_map_route: "வரைபடம் & பாதை",
    tab_comms: "உரையாடல்", tab_sos: "அவசரம்", settings_title: "அமைப்புகள்",
    connect_btn: "இணை", send_btn: "அனுப்பு", sos_alert_btn: "அவசர GPS எச்சரிக்கை அனுப்பு"
  },
  ml: {
    brand_sub: "ലൈഫ് ലൈൻ", locate: "ലൊക്കേഷൻ", sos: "അടിയന്തരം", route_btn: "വഴി",
    hospital: "ആശുപത്രി", pharmacy: "ഫാർമസി", police: "പോലീസ്", metro: "മെട്രോ",
    bus: "ബസ്", fuel: "ഇന്ധനം", atm: "എടിഎം",
    tab_home: "ഹോം", tab_map: "മാപ്പ്", tab_map_route: "മാപ്പ് & വഴി",
    tab_comms: "ചాറ്റ്", tab_sos: "അടിയന്തരം", settings_title: "സെറ്റിംഗ്സ്",
    connect_btn: "ബന്ധിപ്പിക്കുക", send_btn: "അയക്കുക", sos_alert_btn: "അടിയന്തര GPS അലേർട്ട് അയക്കുക"
  }
};
I18N.ml.tab_comms = "ചാറ്റ്";

function applyLanguage(lang) {
  const dict = I18N[lang] || I18N.en;
  document.documentElement.lang = lang;
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.dataset.i18n;
    if (dict[key]) el.textContent = dict[key];
  });
}

function formatDistance(km) {
  if (prefs.unit === "mi") {
    const miles = km * 0.621371;
    return miles < 0.2 ? `${Math.round(miles * 5280)} ft` : `${miles.toFixed(1)} mi`;
  }
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`;
}

/* =========================================================
   TIME & DATE FORMATTERS
========================================================= */

function formatDayLabel(isoString) {
  const date = new Date(isoString || Date.now());
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return "Today";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
}

function formatShortTime(isoString) {
  return new Date(isoString || Date.now()).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatSmartTimestamp(isoString) {
  if (!isoString) return "";
  const date = new Date(isoString);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return formatShortTime(isoString);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday, " + formatShortTime(isoString);
  return date.toLocaleDateString([], { day: "numeric", month: "short" }) + ", " + formatShortTime(isoString);
}

/* =========================================================
   SAFE ROUTE ID, IDENTITY & CLOUD BACKUP SYNC
========================================================= */

function generateSafeId() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let result = "SR-";
  for (let i = 0; i < 5; i++) result += chars[Math.floor(Math.random() * chars.length)];
  return result;
}

function formatPeerLabel(userObj) {
  if (!userObj) return "Safe User";
  const name = (userObj.display_name || userObj.name || "").trim();
  const sid = userObj.safe_id || "";
  if (name && sid) return `${name} (${sid})`;
  return name || sid || "Safe User";
}

function formatLastSeen(isoString) {
  if (!isoString) return "Offline";
  const ts = new Date(isoString).getTime();
  if (!Number.isFinite(ts)) return "Offline";

  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec <= 75) return "🟢 Online";

  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Last seen ${diffMin} min ago`;

  const date = new Date(ts);
  const now = new Date();
  const timeStr = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (date.toDateString() === now.toDateString()) return `Last seen today at ${timeStr}`;

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return `Last seen yesterday at ${timeStr}`;

  const dayStr = date.toLocaleDateString([], { day: "numeric", month: "short" });
  return `Last seen ${dayStr}, ${timeStr}`;
}

function getContactLifecycleBadge(statusRow) {
  if (!statusRow) return { cls: "warn", text: "Checking", isReplaced: false };

  if (statusRow.replaced_by_safe_id) {
    return {
      cls: "moved",
      text: `Moved → ${statusRow.replaced_by_safe_id}`,
      isReplaced: true,
      newId: statusRow.replaced_by_safe_id
    };
  }

  if (statusRow.is_active === false || !statusRow.user_uuid) {
    return { cls: "dead", text: "Inactive", isReplaced: false };
  }

  if (!statusRow.last_seen) return { cls: "warn", text: "Idle", isReplaced: false };

  const ageMs = Date.now() - new Date(statusRow.last_seen).getTime();
  const ageSec = ageMs / 1000;
  const ageDays = ageMs / 86400000;

  if (ageSec <= 75) return { cls: "ok", text: "🟢 Online", isReplaced: false };
  if (ageDays <= 7) return { cls: "ok", text: "Active", isReplaced: false };
  if (ageDays <= 30) return { cls: "warn", text: `Idle (${Math.floor(ageDays)}d)`, isReplaced: false };
  return { cls: "dead", text: `Inactive (${Math.floor(ageDays)}d+)`, isReplaced: false };
}

function syncIdentityUI() {
  if ($("mySafeId")) $("mySafeId").textContent = mySafeId;
  if ($("homeSafeId")) $("homeSafeId").textContent = mySafeId;
  if ($("mobileSafeId")) $("mobileSafeId").textContent = mySafeId;
  if ($("recCurrentIdLabel")) $("recCurrentIdLabel").textContent = mySafeId;

  if ($("homeDisplayName")) $("homeDisplayName").textContent = myDisplayName || "Tap Setup to set Name";

  if ($("myDisplayNameBadge")) {
    if (myDisplayName) {
      $("myDisplayNameBadge").textContent = myDisplayName;
      $("myDisplayNameBadge").classList.remove("hidden");
    } else {
      $("myDisplayNameBadge").textContent = "";
      $("myDisplayNameBadge").classList.add("hidden");
    }
  }

  if ($("mobileMyName")) {
    $("mobileMyName").textContent = myDisplayName ? `Name: ${myDisplayName}` : "Tap ✏️ to set profile";
  }

  if ($("prefDisplayName")) $("prefDisplayName").value = myDisplayName;

  if ($("homeRecoveryBadge")) {
    $("homeRecoveryBadge").className = "lifecycle-pill " + (hasRecoveryPin ? "ok" : "warn");
    $("homeRecoveryBadge").textContent = hasRecoveryPin ? "🔒 Full Backup Protected" : "🔓 Backup Not Protected";
  }

  if ($("homeMedSummary")) {
    const parts = [
      medical.blood ? `Blood: ${medical.blood}` : "",
      medical.icePhone ? `ICE: ${medical.icePhone}` : ""
    ].filter(Boolean);
    $("homeMedSummary").textContent = parts.length
      ? parts.join(" • ")
      : "Tap to set Name, Blood Group, Phone & Recovery PIN";
  }
}

let mySafeId = localStorage.getItem("safe_route_id");
if (!mySafeId) {
  mySafeId = generateSafeId();
  localStorage.setItem("safe_route_id", mySafeId);
}
saveIdToHistory(mySafeId);
syncIdentityUI();

async function syncCloudBackupFields(extraFields = {}) {
  if (!supabaseClient || !myUserId) return;
  try {
    await supabaseClient
      .from("safe_users")
      .update({
        display_name: myDisplayName || null,
        medical_data: medical,
        saved_contacts: getSavedContacts(),
        prefs_data: prefs,
        last_seen: new Date().toISOString(),
        ...extraFields
      })
      .eq("id", myUserId);
  } catch {}
}

/* =========================================================
   UNIFIED PROFILE, MEDICAL & FULL RECOVERY MODAL
========================================================= */

function activateProfileTab(tabName) {
  document.querySelectorAll(".profile-tab").forEach((b) => {
    b.classList.toggle("active", b.dataset.profileTab === tabName);
  });
  document.querySelectorAll(".profile-pane").forEach((p) => {
    p.classList.toggle("hidden", p.id !== "ptab-" + tabName);
  });
}

document.querySelectorAll(".profile-tab").forEach((btn) => {
  btn.onclick = () => activateProfileTab(btn.dataset.profileTab);
});

async function openUnifiedProfileModal(defaultTab = "setup") {
  localStorage.setItem(PROFILE_PROMPTED_KEY, "1");
  activateProfileTab(defaultTab);
  if ($("recCurrentIdLabel")) $("recCurrentIdLabel").textContent = mySafeId;
  if ($("uniName")) $("uniName").value = myDisplayName;
  if ($("uniBlood")) $("uniBlood").value = medical.blood || "";
  if ($("uniPhone")) $("uniPhone").value = medical.icePhone || "";
  if ($("uniNotes")) $("uniNotes").value = medical.notes || "";
  if ($("uniIncludeMed")) $("uniIncludeMed").checked = Boolean(prefs.includeMed);
  if ($("saveRecoveryStatus")) $("saveRecoveryStatus").textContent = "";
  if ($("linkOldIdStatus")) $("linkOldIdStatus").textContent = "";

  // Auto-detect previous Safe IDs stored on this device
  const oldIds = await getPreviousIdsOnDevice(mySafeId);
  const wrap = $("detectedOldIdsWrap");
  const listEl = $("detectedOldIdsList");
  if (wrap && listEl) {
    listEl.innerHTML = "";
    if (oldIds.length) {
      oldIds.forEach((oldId) => {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "chip-btn";
        chip.textContent = oldId;
        chip.onclick = () => {
          if ($("restoreOldIdInput")) $("restoreOldIdInput").value = oldId;
        };
        listEl.appendChild(chip);
      });
      wrap.classList.remove("hidden");
    } else {
      wrap.classList.add("hidden");
    }
  }

  $("recoveryModal")?.classList.remove("hidden");
}

function closeRecoveryModal() {
  localStorage.setItem(PROFILE_PROMPTED_KEY, "1");
  $("recoveryModal")?.classList.add("hidden");
}

if ($("editMyNameBtn")) $("editMyNameBtn").onclick = () => openUnifiedProfileModal("setup");
if ($("homeEditNameBtn")) $("homeEditNameBtn").onclick = () => openUnifiedProfileModal("setup");
if ($("mobileEditNameBtn")) $("mobileEditNameBtn").onclick = () => openUnifiedProfileModal("setup");
if ($("homeMedicalCard")) $("homeMedicalCard").onclick = () => openUnifiedProfileModal("setup");
if ($("openRecoveryBtn")) $("openRecoveryBtn").onclick = () => openUnifiedProfileModal("restore");
if ($("openRecoveryFromSettingsBtn")) {
  $("openRecoveryFromSettingsBtn").onclick = () => {
    closeSettingsModal();
    openUnifiedProfileModal("setup");
  };
}
if ($("closeRecoveryBtn")) $("closeRecoveryBtn").onclick = closeRecoveryModal;
if ($("recoveryModal")) {
  $("recoveryModal").addEventListener("click", (e) => {
    if (e.target === $("recoveryModal")) closeRecoveryModal();
  });
}

if ($("saveUnifiedProfileBtn")) {
  $("saveUnifiedProfileBtn").onclick = async () => {
    const st = $("saveRecoveryStatus");
    const nameVal = ($("uniName")?.value || "").trim().slice(0, 32);
    const bloodVal = $("uniBlood")?.value || "";
    const phoneVal = ($("uniPhone")?.value || "").trim();
    const notesVal = ($("uniNotes")?.value || "").trim();
    const incMed = Boolean($("uniIncludeMed")?.checked);
    const lookupRaw = ($("uniSecretWord")?.value || "").trim() || phoneVal;
    const pinVal = ($("uniPin")?.value || "").trim();

    if (pinVal && !/^\d{4,6}$/.test(pinVal)) {
      st.textContent = "PIN must be 4 to 6 digits.";
      return;
    }
    if (pinVal && !normalizeLookupKey(lookupRaw)) {
      st.textContent = "Enter a Phone Number or Secret Word so you can restore without remembering your ID.";
      return;
    }

    myDisplayName = nameVal;
    localStorage.setItem(NAME_KEY, myDisplayName);

    medical = {
      name: nameVal || medical.name,
      blood: bloodVal,
      icePhone: phoneVal,
      notes: notesVal
    };
    localStorage.setItem(MED_KEY, JSON.stringify(medical));

    prefs.includeMed = incMed;
    localStorage.setItem(PREF_KEY, JSON.stringify(prefs));

    const extra = {};
    if (pinVal) {
      extra.recovery_hash = await sha256Hex(`pin:${pinVal}`);
      extra.recovery_lookup_hash = await sha256Hex(`lookup:${normalizeLookupKey(lookupRaw)}`);
      hasRecoveryPin = true;
      localStorage.setItem(RECOVERY_PIN_SET_KEY, "1");
    }

    st.textContent = "Saving...";
    await syncCloudBackupFields(extra);
    syncIdentityUI();
    populateSettingsUI();

    if ($("uniPin")) $("uniPin").value = "";
    st.textContent = pinVal
      ? "✓ Saved Profile, Medical ICE & Full Backup Protection!"
      : "✓ Saved Profile & Medical ICE Card!";
    setTimeout(closeRecoveryModal, 750);
  };
}

if ($("linkOldIdBtn")) {
  $("linkOldIdBtn").onclick = async () => {
    const lookupRaw = ($("restoreLookupInput")?.value || "").trim();
    const pinVal = ($("restorePinInput")?.value || "").trim();
    const oldIdVal = ($("restoreOldIdInput")?.value || "").trim().toUpperCase();
    const st = $("linkOldIdStatus");

    if (!/^\d{4,6}$/.test(pinVal)) {
      st.textContent = "Enter your 4–6 digit Recovery PIN.";
      return;
    }
    if (!lookupRaw && !oldIdVal) {
      st.textContent = "Enter your Phone Number / Secret Word (or select a detected Old ID).";
      return;
    }
    if (!supabaseClient || !myUserId) {
      st.textContent = "Session not ready yet.";
      return;
    }

    st.textContent = "Restoring chats, calls, contacts & profile...";
    const lookupHash = lookupRaw ? await sha256Hex(`lookup:${normalizeLookupKey(lookupRaw)}`) : null;
    const pinHash = await sha256Hex(`pin:${pinVal}`);

    const { data, error } = await supabaseClient.rpc("restore_full_account", {
      p_lookup_hash: lookupHash,
      p_pin_hash: pinHash,
      p_old_safe_id: oldIdVal || null
    });

    if (error || !data?.ok) {
      st.textContent = data?.error || error?.message || "Restore failed.";
      return;
    }

    if (data.display_name) {
      myDisplayName = String(data.display_name).trim();
      localStorage.setItem(NAME_KEY, myDisplayName);
    }
    if (data.medical_data && typeof data.medical_data === "object") {
      medical = { ...DEFAULT_MEDICAL, ...data.medical_data };
      localStorage.setItem(MED_KEY, JSON.stringify(medical));
    }
    if (Array.isArray(data.saved_contacts)) {
      localStorage.setItem(SAVED_CONTACTS_KEY, JSON.stringify(data.saved_contacts));
    }
    if (data.prefs_data && typeof data.prefs_data === "object") {
      applyPreferences({ ...prefs, ...data.prefs_data });
    }

    hasRecoveryPin = true;
    localStorage.setItem(RECOVERY_PIN_SET_KEY, "1");
    syncIdentityUI();

    await Promise.all([loadRecentActivity(), loadCallHistoryFromCloud()]);

    $("restorePinInput").value = "";
    st.textContent = `✓ Restored everything from ${data.old_safe_id} → ${mySafeId}!`;
    setTimeout(closeRecoveryModal, 1100);
  };
}

/* =========================================================
   SHARE APP BUTTON (WEB SHARE API + CLIPBOARD FALLBACK)
========================================================= */

async function shareAppAction(btnEl) {
  const shareUrl = `${location.origin}${location.pathname}?connect=${encodeURIComponent(mySafeId)}`;
  const shareText =
    `Use T&C Life Line (No-SIM calling, live GPS & SOS).\n` +
    `My Safe ID: ${mySafeId}${myDisplayName ? ` (${myDisplayName})` : ""}\n` +
    `Tap to open & connect:`;

  if (navigator.share) {
    try {
      await navigator.share({ title: "T&C Life Line", text: shareText, url: shareUrl });
      return;
    } catch (err) {
      if (err && err.name === "AbortError") return;
    }
  }

  try {
    await navigator.clipboard.writeText(`${shareText} ${shareUrl}`);
    if (btnEl) {
      const orig = btnEl.innerHTML;
      btnEl.innerHTML = "✓ App Share Link Copied!";
      setTimeout(() => { btnEl.innerHTML = orig; }, 2000);
    }
  } catch {
    alert(`${shareText}\n${shareUrl}`);
  }
}

if ($("homeShareAppBtn")) $("homeShareAppBtn").onclick = () => shareAppAction($("homeShareAppBtn"));
if ($("aboutShareAppBtn")) $("aboutShareAppBtn").onclick = () => shareAppAction($("aboutShareAppBtn"));

/* =========================================================
   SAVED CONTACTS + RECENT CHATS WITH ACTIVE/INACTIVE BADGES
========================================================= */

function getSavedContacts() {
  try {
    const raw = JSON.parse(localStorage.getItem(SAVED_CONTACTS_KEY) || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function toggleSavedContact(safeId, name = "") {
  const cleanId = String(safeId || "").trim().toUpperCase();
  if (!cleanId) return;
  const list = getSavedContacts();
  const exists = list.some((c) => c.safe_id === cleanId);
  const next = exists
    ? list.filter((c) => c.safe_id !== cleanId)
    : [{ safe_id: cleanId, name }, ...list].slice(0, 25);
  localStorage.setItem(SAVED_CONTACTS_KEY, JSON.stringify(next));
  syncCloudBackupFields();
  loadRecentActivity();
}

function replaceLocalContactId(oldId, newId, newName = "") {
  const oldClean = String(oldId || "").toUpperCase();
  const newClean = String(newId || "").toUpperCase();

  const saved = getSavedContacts();
  if (saved.some((c) => c.safe_id === oldClean)) {
    const updated = saved
      .filter((c) => c.safe_id !== oldClean && c.safe_id !== newClean)
      .concat([{ safe_id: newClean, name: newName }]);
    localStorage.setItem(SAVED_CONTACTS_KEY, JSON.stringify(updated));
    syncCloudBackupFields();
  }

  const recents = getRecentFriends().filter((c) => c.safe_id !== oldClean);
  localStorage.setItem(RECENT_KEY, JSON.stringify(recents));
}

function getRecentFriends() {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function saveRecentFriend(safeId, displayName = "", lastPreview = "", lastAt = "") {
  const cleanName = (displayName || "").trim();
  const prev = getRecentFriends().find((x) => x.safe_id === safeId);
  const existing = getRecentFriends().filter((x) => x.safe_id !== safeId);
  const item = {
    safe_id: safeId,
    name: cleanName || prev?.name || "",
    preview: lastPreview || prev?.preview || "",
    lastAt: lastAt || prev?.lastAt || ""
  };
  const list = [item, ...existing].slice(0, 10);
  localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  renderHomeContactsUI(list);
  renderRecentActivityUI(list);
}

function summarizeMessagePreview(msg) {
  if (!msg) return "";
  if (msg.message_type === "voice") return "🎙️ Voice message";
  if (msg.message_type === "file") return `📎 ${msg.content || "File"}`;
  if (msg.message_type === "location") return "📍 Shared location";
  if (typeof msg.content === "string" && (msg.content.startsWith("SOS ALERT") || msg.content.startsWith("🚨 SOS ALERT"))) {
    return "🚨 SOS Alert";
  }
  return String(msg.content || "");
}

const contactStatusMap = new Map();

function renderHomeContactsUI(items) {
  const box = $("homeContactsList");
  if (!box) return;

  const savedSet = new Set(getSavedContacts().map((c) => c.safe_id));
  const mergedMap = new Map();

  for (const sc of getSavedContacts()) {
    mergedMap.set(sc.safe_id, { safe_id: sc.safe_id, name: sc.name || "", preview: "Saved contact", lastAt: "" });
  }
  for (const item of items || []) {
    if (!item?.safe_id) continue;
    mergedMap.set(item.safe_id, item);
  }

  const combined = [...mergedMap.values()];
  box.innerHTML = "";

  if (!combined.length) {
    box.innerHTML = `<div class="muted" style="padding: 8px 4px; text-align: center;">No saved or recent contacts yet. Tap <strong>+ Connect ID</strong> to start.</div>`;
    return;
  }

  combined.forEach((entry) => {
    const statusRow = contactStatusMap.get(entry.safe_id);
    const badge = getContactLifecycleBadge(statusRow);
    const isStarred = savedSet.has(entry.safe_id);

    const row = document.createElement("div");
    row.className = "contact-row";

    const main = document.createElement("div");
    main.className = "contact-main";
    main.onclick = () => {
      if (badge.isReplaced && badge.newId) {
        replaceLocalContactId(entry.safe_id, badge.newId, statusRow?.new_display_name || entry.name);
        if ($("friendId")) $("friendId").value = badge.newId;
      } else {
        if ($("friendId")) $("friendId").value = entry.safe_id;
      }
      openWorkspace("comms");
      connectToUser();
    };

    const top = document.createElement("div");
    top.className = "contact-top";

    const nameEl = document.createElement("span");
    nameEl.className = "contact-name";
    nameEl.textContent = entry.name || statusRow?.display_name || "Safe User";

    const idEl = document.createElement("span");
    idEl.className = "contact-id";
    idEl.textContent = `(${entry.safe_id})`;

    const pill = document.createElement("span");
    pill.className = `lifecycle-pill ${badge.cls}`;
    pill.textContent = badge.text;

    top.append(nameEl, idEl, pill);

    const prev = document.createElement("div");
    prev.className = "contact-preview";
    prev.textContent = badge.isReplaced
      ? `Tap to switch to new ID ${badge.newId}`
      : (entry.preview || (entry.lastAt ? formatSmartTimestamp(entry.lastAt) : "Tap to open chat"));

    main.append(top, prev);

    const actions = document.createElement("div");
    actions.className = "contact-actions";

    if (badge.isReplaced && badge.newId) {
      const switchBtn = document.createElement("button");
      switchBtn.type = "button";
      switchBtn.className = "primary compact-btn";
      switchBtn.textContent = "Use New";
      switchBtn.onclick = (e) => {
        e.stopPropagation();
        replaceLocalContactId(entry.safe_id, badge.newId, statusRow?.new_display_name || entry.name);
        if ($("friendId")) $("friendId").value = badge.newId;
        openWorkspace("comms");
        connectToUser();
      };
      actions.appendChild(switchBtn);
    }

    const starBtn = document.createElement("button");
    starBtn.type = "button";
    starBtn.className = "chip-btn";
    starBtn.textContent = isStarred ? "★" : "☆";
    starBtn.title = isStarred ? "Remove from Saved Contacts" : "Save Contact";
    starBtn.onclick = (e) => {
      e.stopPropagation();
      toggleSavedContact(entry.safe_id, entry.name || statusRow?.display_name || "");
    };
    actions.appendChild(starBtn);

    row.append(main, actions);
    box.appendChild(row);
  });
}

function renderRecentActivityUI(items) {
  const box = $("recentFriends");
  const header = $("recentSectionHeader");
  if (!box) return;

  box.innerHTML = "";
  if (!items || !items.length) {
    box.classList.add("hidden");
    if (header) header.classList.add("hidden");
    return;
  }

  if (header) header.classList.remove("hidden");
  box.classList.remove("hidden");

  items.forEach((entry) => {
    const statusRow = contactStatusMap.get(entry.safe_id);
    const badge = getContactLifecycleBadge(statusRow);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "recent-item";

    const top = document.createElement("div");
    top.className = "recent-top";

    const nameEl = document.createElement("span");
    nameEl.className = "recent-name";
    nameEl.textContent = entry.name ? `👤 ${entry.name} (${entry.safe_id})` : `👤 ${entry.safe_id}`;

    const pill = document.createElement("span");
    pill.className = `lifecycle-pill ${badge.cls}`;
    pill.textContent = badge.text;

    top.append(nameEl, pill);
    btn.appendChild(top);

    const sub = document.createElement("div");
    sub.className = "recent-sub";

    const prevEl = document.createElement("span");
    prevEl.className = "recent-preview";
    prevEl.textContent = badge.isReplaced
      ? `Replaced by ${badge.newId} — tap to switch`
      : (entry.preview || "");

    const timeEl = document.createElement("span");
    timeEl.className = "recent-time";
    timeEl.textContent = entry.lastAt ? formatSmartTimestamp(entry.lastAt) : "";

    sub.append(prevEl);
    if (entry.ticks) {
      const tEl = document.createElement("span");
      tEl.className = "msg-ticks" + (entry.seen ? " seen" : "");
      tEl.textContent = entry.ticks;
      tEl.style.color = entry.seen ? "#38bdf8" : "var(--muted)";
      sub.append(tEl);
    }
    sub.append(timeEl);
    btn.appendChild(sub);

    btn.onclick = () => {
      const targetId = badge.isReplaced && badge.newId ? badge.newId : entry.safe_id;
      if (badge.isReplaced && badge.newId) {
        replaceLocalContactId(entry.safe_id, badge.newId, statusRow?.new_display_name || entry.name);
      }
      if ($("friendId")) $("friendId").value = targetId;
      connectToUser();
    };
    box.appendChild(btn);
  });
}

async function resolveStatusesForIds(safeIds) {
  if (!supabaseClient || !safeIds.length) return;
  try {
    const { data } = await supabaseClient.rpc("resolve_contact_statuses", { p_safe_ids: safeIds });
    (data || []).forEach((row) => contactStatusMap.set(row.query_safe_id, row));
  } catch {}
}

let myLinkedUids = new Set();

async function refreshMyUidChain() {
  myLinkedUids = new Set(myUserId ? [myUserId] : []);
  if (!supabaseClient || !myUserId) return;
  try {
    const { data } = await supabaseClient
      .from("safe_account_links")
      .select("current_uid,linked_uid")
      .or(`current_uid.eq.${myUserId},linked_uid.eq.${myUserId}`);
    (data || []).forEach((r) => {
      if (r.current_uid) myLinkedUids.add(r.current_uid);
      if (r.linked_uid) myLinkedUids.add(r.linked_uid);
    });
  } catch {}
}

async function loadRecentActivity() {
  const localRecents = getRecentFriends();
  const savedContacts = getSavedContacts();

  if (!supabaseClient || !myUserId) {
    renderHomeContactsUI(localRecents);
    renderRecentActivityUI(localRecents);
    return;
  }

  try {
    await refreshMyUidChain();
    let msgs = null;

    const rpcRes = await supabaseClient.rpc("fetch_my_recent_messages", { p_limit: 80 });
    if (!rpcRes.error && Array.isArray(rpcRes.data)) {
      msgs = rpcRes.data;
    } else {
      const fbRes = await supabaseClient
        .from("safe_messages")
        .select("id,sender_id,receiver_id,message_type,content,created_at,delivered_at,seen_at")
        .or(`sender_id.eq.${myUserId},receiver_id.eq.${myUserId}`)
        .order("created_at", { ascending: false })
        .limit(80);
      msgs = fbRes.data;
    }

    if (!msgs) {
      renderHomeContactsUI(localRecents);
      renderRecentActivityUI(localRecents);
      return;
    }

    const byPeer = new Map();
    for (const m of msgs) {
      const iSent = myLinkedUids.has(m.sender_id);
      const peerId = iSent ? m.receiver_id : m.sender_id;
      if (!peerId || myLinkedUids.has(peerId) || byPeer.has(peerId)) continue;
      byPeer.set(peerId, m);
    }

    const peerIds = [...byPeer.keys()];
    if (peerIds.length) {
      const { data: profiles } = await supabaseClient
        .from("safe_users")
        .select("id,safe_id,display_name,last_seen,is_active,replaced_by_safe_id")
        .in("id", peerIds);
      (profiles || []).forEach((p) => peerCache.set(p.id, p));
    }

    const activityItems = [];
    const seenSafeIds = new Set();

    for (const [peerId, lastMsg] of byPeer.entries()) {
      const p = peerCache.get(peerId);
      if (!p) continue;
      const latestSafeId = p.replaced_by_safe_id || p.safe_id;
      if (seenSafeIds.has(latestSafeId)) continue;
      seenSafeIds.add(latestSafeId);

      const isMine = myLinkedUids.has(lastMsg.sender_id);
      let ticks = "";
      let seen = false;
      if (isMine) {
        if (lastMsg.seen_at) { ticks = "✓✓"; seen = true; }
        else if (lastMsg.delivered_at) { ticks = "✓✓"; }
        else { ticks = "✓"; }
      }

      activityItems.push({
        safe_id: p.safe_id,
        name: p.display_name || "",
        preview: (isMine ? "You: " : "") + summarizeMessagePreview(lastMsg),
        lastAt: lastMsg.created_at,
        ticks,
        seen
      });
    }

    for (const localEntry of localRecents) {
      if (!seenSafeIds.has(localEntry.safe_id)) {
        activityItems.push(localEntry);
        seenSafeIds.add(localEntry.safe_id);
      }
    }

    const allIdsToResolve = [
      ...new Set([...activityItems.map((x) => x.safe_id), ...savedContacts.map((x) => x.safe_id)])
    ];
    await resolveStatusesForIds(allIdsToResolve);

    localStorage.setItem(RECENT_KEY, JSON.stringify(activityItems.slice(0, 10)));
    renderHomeContactsUI(activityItems.slice(0, 10));
    renderRecentActivityUI(activityItems.slice(0, 10));
  } catch {
    renderHomeContactsUI(localRecents);
    renderRecentActivityUI(localRecents);
  }
}

/* =========================================================
   CALL HISTORY LOG (LOCAL + CLOUD RESTORE)
========================================================= */

function getCallLog() {
  try { return JSON.parse(localStorage.getItem(CALL_LOG_KEY) || "[]"); }
  catch { return []; }
}

function addCallLogEntry(peerObj, statusLabel, icon = "📞") {
  const entry = {
    safe_id: peerObj?.safe_id || "",
    label: formatPeerLabel(peerObj),
    status: statusLabel,
    icon,
    at: new Date().toISOString()
  };
  localStorage.setItem(CALL_LOG_KEY, JSON.stringify([entry, ...getCallLog()].slice(0, 25)));
  renderCallLog();
}

async function loadCallHistoryFromCloud() {
  if (!supabaseClient || !myUserId) return renderCallLog();
  try {
    const rpc = await supabaseClient.rpc("fetch_my_call_logs", { p_limit: 30 });
    const rows = !rpc.error && Array.isArray(rpc.data) ? rpc.data : [];
    if (rows.length) {
      const mapped = rows.map((c) => {
        const iCalled = myLinkedUids.has(c.caller_id);
        const peerSafeId = iCalled ? c.callee_safe_id : c.caller_safe_id;
        return {
          safe_id: peerSafeId || "",
          label: peerSafeId || "Safe User",
          status: `${iCalled ? "Outgoing" : "Incoming"} (${c.status})`,
          icon: c.status === "missed" || c.status === "declined" ? "📵" : "📞",
          at: c.started_at
        };
      });
      localStorage.setItem(CALL_LOG_KEY, JSON.stringify(mapped.slice(0, 25)));
    }
  } catch {}
  renderCallLog();
}

function renderCallLog() {
  const box = $("recentCallsList");
  if (!box) return;
  const list = getCallLog();
  box.innerHTML = "";
  if (!list.length) {
    box.innerHTML = `<div class="muted">No recent calls yet.</div>`;
    return;
  }
  list.forEach((item) => {
    const row = document.createElement("div");
    row.className = "call-log-item";

    const left = document.createElement("div");
    left.className = "call-log-left";
    const who = document.createElement("b");
    who.textContent = `${item.icon || "📞"} ${item.label}`;
    const st = document.createElement("small");
    st.textContent = item.status;
    left.append(who, st);

    const time = document.createElement("span");
    time.className = "call-log-time";
    time.textContent = formatSmartTimestamp(item.at);
    row.append(left, time);
    box.appendChild(row);
  });
}

/* =========================================================
   4-TAB WORKSPACE NAVIGATION + TOPBAR THEME & REFRESH
========================================================= */

let activeWorkspace = "home";
let activeCommsSubTab = "chat";

function isChatTabActive() {
  return activeWorkspace === "comms" && activeCommsSubTab === "chat";
}

function openWorkspace(mode) {
  activeWorkspace = mode;
  document.body.dataset.tab = mode;

  document.querySelectorAll(".side-mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  document.querySelectorAll(".mobile-nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.mobileTab === mode));
  document.querySelectorAll(".mode-pane").forEach((pane) => {
    const active = pane.id === "mode-" + mode;
    pane.classList.toggle("active", active);
    pane.classList.toggle("hidden", !active);
  });

  if (mode === "map") setTimeout(() => map.invalidateSize(), 80);
  if (mode === "comms" && activeCommsSubTab === "chat" && friend?.id) {
    $("pairingForm")?.classList.add("hidden");
    markConversationSeen(friend.id);
    setTimeout(() => scrollChatToBottom(false), 60);
  }
}

document.querySelectorAll(".side-mode").forEach((btn) => { btn.onclick = () => openWorkspace(btn.dataset.mode); });
document.querySelectorAll(".mobile-nav-btn").forEach((btn) => { btn.onclick = () => openWorkspace(btn.dataset.mobileTab); });
document.querySelectorAll(".ios-tile[data-jump]").forEach((tile) => { tile.onclick = () => openWorkspace(tile.dataset.jump); });

if ($("sosQuickBtn")) $("sosQuickBtn").onclick = () => openWorkspace("sos");
if ($("homeSettingsBtn")) $("homeSettingsBtn").onclick = () => openSettingsModal();
if ($("homeQuickConnectBtn")) {
  $("homeQuickConnectBtn").onclick = () => {
    openWorkspace("comms");
    $("pairingForm")?.classList.remove("hidden");
    setTimeout(() => $("friendId")?.focus(), 80);
  };
}
if ($("toggleRouteDrawerBtn")) $("toggleRouteDrawerBtn").onclick = () => $("mapRouteDrawer")?.classList.toggle("open");
if ($("closeRouteDrawerBtn")) $("closeRouteDrawerBtn").onclick = () => $("mapRouteDrawer")?.classList.remove("open");

if ($("themeToggleBtn")) {
  $("themeToggleBtn").onclick = () => {
    const currentlyLight = document.body.classList.contains("light-mode");
    applyPreferences({ ...prefs, theme: currentlyLight ? "dark" : "light" });
    syncCloudBackupFields();
  };
}

if ($("topRefreshBtn")) {
  $("topRefreshBtn").onclick = async () => {
    const btn = $("topRefreshBtn");
    btn.classList.add("spin-anim");
    try {
      await Promise.allSettled([
        checkNetworkStatus(),
        touchMyLastSeen(),
        loadRecentActivity(),
        loadCallHistoryFromCloud(),
        friend?.id ? refreshFriendPresence() : Promise.resolve(),
        friend?.id ? loadMessages(false) : Promise.resolve()
      ]);
    } finally {
      setTimeout(() => btn.classList.remove("spin-anim"), 500);
    }
  };
}

// Keep chat scrolled & input visible when mobile soft keyboard opens
if (window.visualViewport) {
  window.visualViewport.addEventListener("resize", () => {
    if (isChatTabActive()) {
      requestAnimationFrame(() => scrollChatToBottom(false));
    }
  });
}

/* =========================================================
   STATE
========================================================= */

let myUserId = null;
let friend = null;
let myPosition = null;
let userMarker = null;
let userCircle = null;
let friendMarker = null;
let routeLayer = null;
let altRouteLayer = null;
let nearbyLayer = null;
let baseTileLayer = null;

let messageChannel = null;
let callChannel = null;
let presenceChannel = null;
let liveLocChannel = null;
let liveWatchId = null;
let myHeartbeatTimer = null;
let friendPresenceTimer = null;

let peer = null;
let localStream = null;
let pendingCallOffer = null;
let pendingIceCandidates = [];
let callState = "idle";
let currentCallLogId = null;
let callRingTimeout = null;
let isMuted = false;

let recorder = null;
let recordedChunks = [];
let voiceBlob = null;
let recordTimerId = null;
let recordSeconds = 0;

let messageLoadRunning = false;
let fileUploadRunning = false;
let pushSubscribed = false;
const signedUrlCache = new Map();
const peerCache = new Map();
const handledSignalIds = new Set();

/* =========================================================
   WEB PUSH NOTIFICATIONS
========================================================= */

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

function refreshPushUI() {
  const bar = $("pushEnableBar");
  const statusEl = $("settingsPushStatus");
  const btnEl = $("settingsPushBtn");

  if (!("Notification" in window) || !("PushManager" in window)) {
    if (bar) bar.classList.add("hidden");
    if (statusEl) statusEl.textContent = "Not supported on this browser";
    if (btnEl) btnEl.classList.add("hidden");
    return;
  }

  const perm = Notification.permission;
  if (perm === "granted" && pushSubscribed) {
    if (bar) bar.classList.add("hidden");
    if (statusEl) statusEl.textContent = "Active";
    if (btnEl) { btnEl.textContent = "✓ Active"; btnEl.disabled = true; }
  } else if (perm === "denied") {
    if (bar) bar.classList.add("hidden");
    if (statusEl) statusEl.textContent = "Blocked in browser settings";
    if (btnEl) { btnEl.textContent = "Blocked"; btnEl.disabled = true; }
  } else {
    if (bar) bar.classList.remove("hidden");
    if (statusEl) statusEl.textContent = "Off — tap Enable for alerts";
    if (btnEl) { btnEl.textContent = "🔔 Enable"; btnEl.disabled = false; }
  }
}

async function setupPushSubscription(interactive = false) {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    refreshPushUI();
    return false;
  }
  if (!supabaseClient || !myUserId) { refreshPushUI(); return false; }
  const vapidPublic = (CONFIG.VAPID_PUBLIC_KEY || "").trim();
  if (!vapidPublic || vapidPublic.includes("YOUR_")) { refreshPushUI(); return false; }

  let perm = Notification.permission;
  if (perm === "default" && interactive) perm = await Notification.requestPermission();
  if (perm !== "granted") {
    if (interactive && perm === "denied") alert("Please allow Notifications in browser Site Settings.");
    refreshPushUI();
    return false;
  }

  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublic)
      });
    }

    const { error } = await supabaseClient
      .from("safe_push_subscriptions")
      .upsert(
        { user_id: myUserId, endpoint: sub.endpoint, subscription: sub.toJSON(), updated_at: new Date().toISOString() },
        { onConflict: "endpoint" }
      );
    if (error) { refreshPushUI(); return false; }
    pushSubscribed = true;
    refreshPushUI();
    return true;
  } catch {
    refreshPushUI();
    return false;
  }
}

if ($("enablePushBtn")) $("enablePushBtn").onclick = () => setupPushSubscription(true);
if ($("settingsPushBtn")) $("settingsPushBtn").onclick = () => setupPushSubscription(true);

function notifyWhileTabHidden(title, body, tag) {
  if (document.visibilityState === "visible" || pushSubscribed) return;
  if ("Notification" in window && Notification.permission === "granted") {
    const rawTitle = String(title || "").trim();
    const finalTitle = /t&c|life\s*line/i.test(rawTitle)
      ? rawTitle
      : rawTitle
        ? `T&C Life Line • ${rawTitle}`
        : "T&C Life Line";

    try {
      new Notification(finalTitle, {
        body,
        icon: "./android-chrome-192x192.png",
        tag: `${tag}-${Date.now()}`,
        silent: false,
        vibrate: [250, 100, 250]
      });
    } catch {}
  }
}

/* =========================================================
   CHAT SCROLL HELPERS
========================================================= */

function isChatNearBottom() {
  const box = $("messages");
  if (!box) return true;
  return box.scrollHeight - box.scrollTop - box.clientHeight < 120;
}

function scrollChatToBottom(smooth = false) {
  const box = $("messages");
  if (box) box.scrollTo({ top: box.scrollHeight, behavior: smooth ? "smooth" : "auto" });
}

/* =========================================================
   MAP & TILE STYLE (100% OPENSTREETMAP)
========================================================= */

const map = L.map("map").setView([17.385, 78.4867], 12);

function applyMapTiles(style, isLight) {
  const useDarkTiles = style === "dark" || (style === "auto" && !isLight);
  $("map")?.classList.toggle("dark-tiles", useDarkTiles);
  if (!baseTileLayer) {
    baseTileLayer = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors &middot; <a href="https://tastyandcomfort.github.io/T-C/" target="_blank" rel="noopener">T&amp;C</a>'
    }).addTo(map);
  }
}

nearbyLayer = L.layerGroup().addTo(map);
window.addEventListener("resize", () => map.invalidateSize());

/* =========================================================
   SYSTEM / LIGHT / DARK THEME + PREFERENCES
========================================================= */

const systemLightQuery = window.matchMedia("(prefers-color-scheme: light)");

function applyPreferences(nextPrefs) {
  prefs = { ...DEFAULT_PREFS, ...nextPrefs };
  localStorage.setItem(PREF_KEY, JSON.stringify(prefs));

  const isLight = prefs.theme === "light" || (prefs.theme === "system" && systemLightQuery.matches);
  document.body.classList.toggle("light-mode", isLight);

  if ($("themeToggleBtn")) {
    $("themeToggleBtn").textContent = isLight ? "☀️" : "🌙";
  }

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute("content", isLight ? "#f2f2f7" : "#07111f");

  applyMapTiles(prefs.mapStyle, isLight);
  applyLanguage(prefs.lang);
}

systemLightQuery.addEventListener("change", () => {
  if (prefs.theme === "system") applyPreferences(prefs);
});

/* =========================================================
   LIVE NETWORK SPEED CHECKER
========================================================= */

async function checkNetworkStatus() {
  const badge = $("netBadge");
  const readout = $("settingsNetReadout");

  if (!navigator.onLine) {
    if (badge) { badge.textContent = "Offline"; badge.className = "badge net-badge net-off"; }
    if (readout) readout.textContent = "Offline (No internet)";
    return;
  }

  try {
    const start = performance.now();
    await fetch("./manifest.json?ping=" + Date.now(), { method: "HEAD", cache: "no-store" });
    const rtt = Math.round(performance.now() - start);

    if (rtt > 900) {
      if (badge) { badge.innerHTML = `Slow<span class="net-ms"> (${rtt}ms)</span>`; badge.className = "badge net-badge net-slow"; }
      if (readout) readout.textContent = `Slow (${rtt} ms) — use text/SMS`;
    } else if (rtt > 350) {
      if (badge) { badge.innerHTML = `Normal<span class="net-ms"> (${rtt}ms)</span>`; badge.className = "badge net-badge net-normal"; }
      if (readout) readout.textContent = `Normal (${rtt} ms)`;
    } else {
      if (badge) { badge.innerHTML = `Speed<span class="net-ms"> (${rtt}ms)</span>`; badge.className = "badge net-badge net-speed"; }
      if (readout) readout.textContent = `Fast (${rtt} ms)`;
    }
  } catch {
    if (badge) { badge.textContent = "Offline"; badge.className = "badge net-badge net-off"; }
    if (readout) readout.textContent = "Network unreachable";
  }
}

if ($("netBadge")) $("netBadge").onclick = checkNetworkStatus;
if ($("testNetBtn")) $("testNetBtn").onclick = checkNetworkStatus;
window.addEventListener("online", checkNetworkStatus);
window.addEventListener("offline", checkNetworkStatus);

/* =========================================================
   SILENT BACKGROUND UPDATER & SMART CACHE CLEANER
   (Never interrupts active user sessions with forced reloads)
========================================================= */

let lastKnownVersionToken = null;
const LAST_CACHE_CLEAN_KEY = "tc_lifeline_last_clean_v1";

function isBusyInLiveSession() {
  return Boolean(peer) || callState !== "idle" || recorder?.state === "recording" || liveWatchId !== null;
}

async function checkForAppUpdate(manual = false) {
  const statusEl = $("swCacheStatus");
  if (!navigator.onLine) {
    if (manual && statusEl) statusEl.textContent = "Offline — cannot check updates.";
    return;
  }

  try {
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.update().catch(() => {});
        if (reg.waiting && manual) {
          reg.waiting.postMessage({ type: "SKIP_WAITING" });
          if (statusEl) statusEl.textContent = "✓ Update ready! Reopen or refresh when convenient.";
          return;
        }
      }
    }

    const res = await fetch("./index.html?vcheck=" + Date.now(), { method: "HEAD", cache: "no-store" });
    const token = res.headers.get("etag") || res.headers.get("last-modified");
    if (!token) return;

    if (!lastKnownVersionToken) {
      lastKnownVersionToken = token;
      if (manual && statusEl) statusEl.textContent = "✓ You are on the latest version.";
      return;
    }

    if (token !== lastKnownVersionToken) {
      lastKnownVersionToken = token;
      // Quietly pre-warm shell cache in background without reloading the screen
      if ("serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) await reg.update().catch(() => {});
      }
      if (statusEl) {
        statusEl.textContent = "✨ Update cached silently — applies automatically on next launch.";
      }
    } else if (manual && statusEl) {
      statusEl.textContent = "✓ Already up to date.";
    }
  } catch (err) {
    if (manual && statusEl) statusEl.textContent = "Update check failed: " + err.message;
  }
}

async function cleanUnwantedCache(silent = false) {
  const statusEl = $("swCacheStatus");
  let removedCount = 0;

  try {
    // 1. Prune expired signed URLs from memory
    const now = Date.now();
    for (const [k, v] of signedUrlCache.entries()) {
      if (!v || v.expiresAt <= now) {
        signedUrlCache.delete(k);
        removedCount++;
      }
    }

    // 2. Remove legacy unused localStorage keys ONLY (never touch ID, Name, Medical, Contacts, or PIN)
    const obsoleteKeys = ["safe_route_recent", "tc_lifeline_prefs_v1"];
    obsoleteKeys.forEach((k) => {
      if (localStorage.getItem(k) !== null) {
        localStorage.removeItem(k);
        removedCount++;
      }
    });

    // 3. Remove outdated Service Worker shell caches & trim excess map tiles (> 80)
    if ("caches" in window) {
      const keys = await caches.keys();
      const shellCaches = keys.filter((k) => k.startsWith("tc-lifeline-shell-"));
      // Keep only the newest shell cache + tile cache
      shellCaches.sort();
      const latestShell = shellCaches[shellCaches.length - 1];

      for (const key of keys) {
        if (key.startsWith("tc-lifeline-shell-") && key !== latestShell) {
          await caches.delete(key);
          removedCount++;
        } else if (key.startsWith("tc-lifeline-tiles-")) {
          const tileCache = await caches.open(key);
          const tileReqs = await tileCache.keys();
          if (tileReqs.length > 80) {
            const excess = tileReqs.slice(0, tileReqs.length - 80);
            await Promise.all(excess.map((req) => tileCache.delete(req)));
            removedCount += excess.length;
          }
        }
      }
    }

    localStorage.setItem(LAST_CACHE_CLEAN_KEY, String(Date.now()));
    if (!silent && statusEl) {
      statusEl.textContent = removedCount > 0
        ? `✓ Cleaned ${removedCount} unwanted cache item(s). Your ID, chats & medical data are safe.`
        : "✓ Cache is already clean. No unwanted data found.";
    }
  } catch (err) {
    if (!silent && statusEl) statusEl.textContent = "Cleanup error: " + err.message;
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    touchMyLastSeen();
    if (friend?.id) {
      refreshFriendPresence();
      if (isChatTabActive()) markConversationSeen(friend.id);
    }
    if (myUserId && callState === "idle") checkPendingIncomingCalls(null);
    // Silent background update check only (no reload!)
    if (prefs.autoUpdate && !isBusyInLiveSession()) checkForAppUpdate(false);
    checkNetworkStatus();
  }
});

// Automatic silent cache cleanup once every 24h when idle
setTimeout(() => {
  const lastClean = Number(localStorage.getItem(LAST_CACHE_CLEAN_KEY) || 0);
  if (!isBusyInLiveSession() && Date.now() - lastClean > 24 * 60 * 60 * 1000) {
    cleanUnwantedCache(true);
  }
}, 8000);

/* =========================================================
   SETTINGS MODAL CONTROLLER
========================================================= */

function populateSettingsUI() {
  if ($("prefTheme")) $("prefTheme").value = prefs.theme;
  if ($("prefLang")) $("prefLang").value = prefs.lang;
  if ($("prefUnit")) $("prefUnit").value = prefs.unit;
  if ($("prefMapStyle")) $("prefMapStyle").value = prefs.mapStyle;
  if ($("prefRadius")) $("prefRadius").value = String(prefs.radius);
  if ($("prefAutoLocate")) $("prefAutoLocate").checked = Boolean(prefs.autoLocate);
  if ($("prefIncludeMed")) $("prefIncludeMed").checked = Boolean(prefs.includeMed);
  if ($("prefAutoUpdate")) $("prefAutoUpdate").checked = Boolean(prefs.autoUpdate);

  if ($("prefDisplayName")) $("prefDisplayName").value = myDisplayName;
  if ($("medName")) $("medName").value = medical.name;
  if ($("medBlood")) $("medBlood").value = medical.blood;
  if ($("medIcePhone")) $("medIcePhone").value = medical.icePhone;
  if ($("medNotes")) $("medNotes").value = medical.notes;
}

function openSettingsModal() {
  populateSettingsUI();
  checkNetworkStatus();
  refreshPushUI();
  if ($("settingsSaveStatus")) $("settingsSaveStatus").textContent = "";
  $("settingsModal")?.classList.remove("hidden");
}

function closeSettingsModal() { $("settingsModal")?.classList.add("hidden"); }

if ($("closeSettingsBtn")) $("closeSettingsBtn").onclick = closeSettingsModal;
if ($("settingsModal")) {
  $("settingsModal").addEventListener("click", (e) => { if (e.target === $("settingsModal")) closeSettingsModal(); });
}

document.querySelectorAll(".settings-tab").forEach((btn) => {
  btn.onclick = () => {
    const target = btn.dataset.settingsTab;
    document.querySelectorAll(".settings-tab").forEach((b) => b.classList.toggle("active", b.dataset.settingsTab === target));
    document.querySelectorAll(".settings-pane").forEach((pane) => pane.classList.toggle("hidden", pane.id !== "stab-" + target));
  };
});

if ($("savePrefsBtn")) {
  $("savePrefsBtn").onclick = async () => {
    const updatedPrefs = {
      theme: $("prefTheme").value,
      lang: $("prefLang").value,
      unit: $("prefUnit").value,
      mapStyle: $("prefMapStyle").value,
      radius: Number($("prefRadius").value) || 3000,
      autoLocate: $("prefAutoLocate").checked,
      includeMed: $("prefIncludeMed").checked,
      autoUpdate: $("prefAutoUpdate").checked
    };

    myDisplayName = ($("prefDisplayName")?.value || "").trim().slice(0, 32);
    localStorage.setItem(NAME_KEY, myDisplayName);

    medical = {
      name: $("medName").value.trim() || myDisplayName,
      blood: $("medBlood").value,
      icePhone: $("medIcePhone").value.trim(),
      notes: $("medNotes").value.trim()
    };
    localStorage.setItem(MED_KEY, JSON.stringify(medical));

    applyPreferences(updatedPrefs);
    syncIdentityUI();
    await syncCloudBackupFields();
    if ($("settingsSaveStatus")) $("settingsSaveStatus").textContent = "✓ Preferences saved";
    setTimeout(closeSettingsModal, 450);
  };
}

if ($("regenIdBtn")) {
  $("regenIdBtn").onclick = async () => {
    if (!supabaseClient || !myUserId) return;
    const newId = generateSafeId();
    const { data, error } = await supabaseClient.rpc("rotate_safe_id", { p_new_safe_id: newId });

    if (error || !data?.ok) {
      alert(data?.error || error?.message || "Could not rotate Safe ID.");
      return;
    }

    mySafeId = data.new_safe_id;
    localStorage.setItem("safe_route_id", mySafeId);
    saveIdToHistory(mySafeId);
    syncIdentityUI();
    if ($("settingsSaveStatus")) $("settingsSaveStatus").textContent = "✓ New Safe ID: " + mySafeId;
  };
}

if ($("clearRecentBtn")) {
  $("clearRecentBtn").onclick = () => {
    localStorage.removeItem(RECENT_KEY);
    localStorage.removeItem(SAVED_CONTACTS_KEY);
    localStorage.removeItem("safe_route_recent");
    localStorage.removeItem(CALL_LOG_KEY);
    renderHomeContactsUI([]);
    renderRecentActivityUI([]);
    renderCallLog();
    if ($("settingsSaveStatus")) $("settingsSaveStatus").textContent = "✓ Local history cleared";
  };
}

if ($("checkUpdateBtn")) $("checkUpdateBtn").onclick = () => checkForAppUpdate(true);
if ($("clearCacheBtn")) {
  $("clearCacheBtn").onclick = () => cleanUnwantedCache(false);
}

/* =========================================================
   GPS
========================================================= */

function updateMyMapPosition(lat, lon, accuracy = 30, panTo = false) {
  myPosition = { lat, lon };
  if (userMarker) userMarker.setLatLng([lat, lon]);
  else userMarker = L.marker([lat, lon]).addTo(map).bindPopup("You are here");

  if (userCircle) userCircle.setLatLng([lat, lon]).setRadius(accuracy);
  else userCircle = L.circle([lat, lon], { radius: accuracy, color: "#0071e3", fillOpacity: 0.08 }).addTo(map);

  if (panTo) map.setView([lat, lon], 15);
}

function locate() {
  if (!navigator.geolocation) { setStatus("GPS is not supported."); return; }
  setStatus("Requesting location...");
  navigator.geolocation.getCurrentPosition(
    (position) => {
      updateMyMapPosition(position.coords.latitude, position.coords.longitude, position.coords.accuracy || 30, true);
      setStatus("Location found");
    },
    () => setStatus("Location permission denied or unavailable."),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 }
  );
}

if ($("locateBtn")) {
  $("locateBtn").onclick = () => {
    openWorkspace("map");
    locate();
  };
}

/* =========================================================
   COPY ID & INVITE LINK
========================================================= */

async function copySafeIdAction(btn, defaultLabel) {
  try {
    await navigator.clipboard.writeText(mySafeId);
    btn.textContent = "✓ Copied";
    setTimeout(() => (btn.textContent = defaultLabel), 1500);
  } catch {
    alert("Your Safe Route ID: " + mySafeId);
  }
}

async function copyInviteAction(btn, defaultLabel) {
  const url = `${location.origin}${location.pathname}?connect=${encodeURIComponent(mySafeId)}`;
  try {
    await navigator.clipboard.writeText(url);
    btn.textContent = "✓ Link Copied";
    setTimeout(() => (btn.textContent = defaultLabel), 1500);
  } catch {
    alert("Share this link:\n" + url);
  }
}

if ($("copyId")) $("copyId").onclick = () => copySafeIdAction($("copyId"), "Copy ID");
if ($("homeCopyId")) $("homeCopyId").onclick = () => copySafeIdAction($("homeCopyId"), "📋 Copy");
if ($("mobileCopyId")) $("mobileCopyId").onclick = () => copySafeIdAction($("mobileCopyId"), "📋 Copy");
if ($("copyInvite")) $("copyInvite").onclick = () => copyInviteAction($("copyInvite"), "Invite");
if ($("homeCopyInvite")) $("homeCopyInvite").onclick = () => copyInviteAction($("homeCopyInvite"), "🔗 Invite");
if ($("mobileCopyInvite")) $("mobileCopyInvite").onclick = () => copyInviteAction($("mobileCopyInvite"), "🔗 Invite");

/* =========================================================
   SUPABASE SESSION, REGISTRATION, COMPLIANCE LOG & PRESENCE
========================================================= */

async function logComplianceSession(sessionJwt) {
  if (!supabaseClient || !myUserId) return;
  try {
    const fnUrl = `${CONFIG.SUPABASE_URL}/functions/v1/admin-report`;
    if (fnUrl && sessionJwt) {
      const res = await fetch(fnUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${sessionJwt}`,
          "apikey": CONFIG.SUPABASE_ANON_KEY
        },
        body: JSON.stringify({ action: "ping_session", safeId: mySafeId, platform: navigator.platform || "" })
      }).catch(() => null);
      if (res && res.ok) return;
    }

    await supabaseClient.from("safe_user_sessions").insert({
      user_id: myUserId,
      safe_id: mySafeId,
      user_agent: navigator.userAgent.slice(0, 220),
      platform: (navigator.platform || "").slice(0, 80)
    });
  } catch {}
}

async function touchMyLastSeen() {
  if (!supabaseClient || !myUserId || document.visibilityState !== "visible") return;
  await supabaseClient.from("safe_users").update({ last_seen: new Date().toISOString() }).eq("id", myUserId);
}

function startPresenceHeartbeat() {
  if (myHeartbeatTimer) clearInterval(myHeartbeatTimer);
  myHeartbeatTimer = setInterval(touchMyLastSeen, 45000);
}

async function fetchPeerProfile(userId, bypassCache = false) {
  if (!userId || !supabaseClient) return null;
  if (!bypassCache && peerCache.has(userId)) return peerCache.get(userId);
  const { data } = await supabaseClient
    .from("safe_users")
    .select("id,safe_id,display_name,last_seen,is_active,replaced_by_safe_id")
    .eq("id", userId)
    .maybeSingle();
  if (data) peerCache.set(userId, data);
  return data;
}

async function refreshFriendPresence() {
  if (!friend?.id || !supabaseClient) return;
  const fresh = await fetchPeerProfile(friend.id, true);
  if (fresh) {
    friend = { ...friend, ...fresh };
    updateConnectedPeerHeaders();
  }
}

function subscribeFriendPresence() {
  if (!supabaseClient || !friend?.id) return;
  if (presenceChannel) supabaseClient.removeChannel(presenceChannel);
  if (friendPresenceTimer) clearInterval(friendPresenceTimer);

  presenceChannel = supabaseClient
    .channel("presence-" + friend.id)
    .on(
      "postgres_changes",
      { event: "UPDATE", schema: "public", table: "safe_users", filter: `id=eq.${friend.id}` },
      (payload) => {
        if (!payload?.new) return;
        friend = { ...friend, ...payload.new };
        peerCache.set(friend.id, friend);
        updateConnectedPeerHeaders();
      }
    )
    .subscribe();

  friendPresenceTimer = setInterval(() => {
    if (document.visibilityState === "visible") refreshFriendPresence();
  }, 20000);
}

async function startAnonymousSession() {
  if (!supabaseClient) {
    setConnection("Backend needed", "warn");
    if ($("connectStatus")) $("connectStatus").textContent = "Supabase client was not created.";
    return null;
  }

  try {
    const { data: sessionData } = await supabaseClient.auth.getSession();
    if (sessionData?.session?.user) {
      myUserId = sessionData.session.user.id;
      localStorage.setItem("safe_route_user_id", myUserId);
      setConnection("Online", "ok");
      return { user: sessionData.session.user, token: sessionData.session.access_token };
    }

    const { data, error } = await supabaseClient.auth.signInAnonymously();
    if (error || !data?.user) {
      setConnection("Backend error", "warn");
      if ($("connectStatus")) $("connectStatus").textContent = "Supabase: " + (error?.message || "No user returned");
      return null;
    }

    myUserId = data.user.id;
    localStorage.setItem("safe_route_user_id", myUserId);
    setConnection("Online", "ok");
    return { user: data.user, token: data.session?.access_token };
  } catch (error) {
    setConnection("Backend error", "warn");
    if ($("connectStatus")) $("connectStatus").textContent = "Supabase: " + error.message;
    return null;
  }
}

async function registerSafeId() {
  if (!supabaseClient) return;
  const sess = await startAnonymousSession();
  if (!sess?.user) return;
  myUserId = sess.user.id;

  const { data: existingUser } = await supabaseClient
    .from("safe_users")
    .select("id,safe_id,display_name,recovery_hash,medical_data,saved_contacts,prefs_data")
    .eq("id", myUserId)
    .maybeSingle();

  if (existingUser) {
    mySafeId = existingUser.safe_id;
    localStorage.setItem("safe_route_id", mySafeId);
    saveIdToHistory(mySafeId);
    if (!myDisplayName && existingUser.display_name) {
      myDisplayName = existingUser.display_name.trim();
      localStorage.setItem(NAME_KEY, myDisplayName);
    }
    if (existingUser.medical_data && !medical.blood && !medical.icePhone) {
      medical = { ...DEFAULT_MEDICAL, ...existingUser.medical_data };
      localStorage.setItem(MED_KEY, JSON.stringify(medical));
    }
    if (Array.isArray(existingUser.saved_contacts) && !getSavedContacts().length) {
      localStorage.setItem(SAVED_CONTACTS_KEY, JSON.stringify(existingUser.saved_contacts));
    }
    if (existingUser.recovery_hash) {
      hasRecoveryPin = true;
      localStorage.setItem(RECOVERY_PIN_SET_KEY, "1");
    }
    syncIdentityUI();
  } else {
    const { error: insertError } = await supabaseClient.from("safe_users").insert({
      id: myUserId,
      safe_id: mySafeId,
      display_name: myDisplayName || null,
      last_seen: new Date().toISOString()
    });
    if (insertError?.code === "23505") {
      mySafeId = generateSafeId();
      localStorage.setItem("safe_route_id", mySafeId);
      saveIdToHistory(mySafeId);
      syncIdentityUI();
      await supabaseClient.from("safe_users").insert({
        id: myUserId,
        safe_id: mySafeId,
        display_name: myDisplayName || null,
        last_seen: new Date().toISOString()
      });
    }
  }

  await syncCloudBackupFields();
  logComplianceSession(sess.token);
  startPresenceHeartbeat();
  subscribeMessages();
  subscribeCalls();
  setupPushSubscription(false);
  await Promise.all([loadRecentActivity(), loadCallHistoryFromCloud()]);

  if (!myDisplayName && !localStorage.getItem(PROFILE_PROMPTED_KEY)) {
    openUnifiedProfileModal("setup");
  }

  const params = new URLSearchParams(location.search);
  const inviteId = params.get("connect");
  const tabParam = params.get("tab");
  const actionParam = params.get("action");

  if (inviteId && $("friendId")) {
    $("friendId").value = inviteId.trim().toUpperCase();
    await connectToUser();
    openWorkspace("comms");
  }

  if (tabParam === "call") {
    openWorkspace("comms");
    activateCommsTab("call");
  }

  await checkPendingIncomingCalls(actionParam);

  if (actionParam && history.replaceState) {
    const cleanUrl = inviteId ? `${location.pathname}?connect=${encodeURIComponent(inviteId)}` : location.pathname;
    history.replaceState(null, "", cleanUrl);
  }
}

/* =========================================================
   CONNECT TO USER (WITH INACTIVE / REPLACED ID DETECTION)
========================================================= */

if ($("toggleConnectBtn")) {
  $("toggleConnectBtn").onclick = () => {
    $("pairingForm").classList.toggle("hidden");
    if (!$("pairingForm").classList.contains("hidden")) loadRecentActivity();
  };
}
if ($("connectBtn")) $("connectBtn").onclick = connectToUser;
if ($("friendId")) {
  $("friendId").addEventListener("keydown", (e) => { if (e.key === "Enter") connectToUser(); });
}

function updateConnectedPeerHeaders() {
  if (!friend) return;
  const label = formatPeerLabel(friend);
  const seenText = formatLastSeen(friend.last_seen);
  if ($("chatName")) $("chatName").textContent = `${label} • ${seenText}`;
  if ($("connectedLabel")) $("connectedLabel").textContent = `● ${label} (${seenText})`;
  if ($("homeCommsSub")) $("homeCommsSub").textContent = label;

  const movedBanner = $("peerMovedBanner");
  if (movedBanner) {
    if (friend.replaced_by_safe_id) {
      $("peerMovedMsg").textContent = `${friend.safe_id} is inactive. New ID: ${friend.replaced_by_safe_id}`;
      movedBanner.classList.remove("hidden");
      $("switchPeerNewIdBtn").onclick = () => {
        replaceLocalContactId(friend.safe_id, friend.replaced_by_safe_id, friend.display_name);
        $("friendId").value = friend.replaced_by_safe_id;
        connectToUser();
      };
    } else {
      movedBanner.classList.add("hidden");
    }
  }
}

async function connectToUser() {
  const id = $("friendId").value.trim().toUpperCase();
  if (!id) { $("connectStatus").textContent = "Enter a Safe Route ID."; return; }
  if (id === mySafeId) { $("connectStatus").textContent = "You cannot connect to your own ID."; return; }
  if (!supabaseClient) { $("connectStatus").textContent = "Configure Supabase first."; return; }
  if (!myUserId) {
    const sess = await startAnonymousSession();
    if (!sess) return;
  }

  $("connectStatus").textContent = "Connecting...";

  await resolveStatusesForIds([id]);
  const resolved = contactStatusMap.get(id);

  if (resolved?.replaced_by_safe_id) {
    $("connectStatus").innerHTML = `<b>${id}</b> is inactive — moved to <b>${resolved.replaced_by_safe_id}</b>. Switching…`;
    replaceLocalContactId(id, resolved.replaced_by_safe_id, resolved.new_display_name || resolved.display_name || "");
    $("friendId").value = resolved.replaced_by_safe_id;
    return connectToUser();
  }

  const { data, error } = await supabaseClient
    .from("safe_users")
    .select("id,safe_id,display_name,last_seen,is_active,replaced_by_safe_id")
    .eq("safe_id", id)
    .maybeSingle();

  if (error) { $("connectStatus").textContent = "Connect error: " + error.message; return; }
  if (!data) { $("connectStatus").textContent = "User not found or not registered."; return; }

  friend = {
    id: data.id,
    safe_id: data.safe_id,
    display_name: data.display_name || "",
    last_seen: data.last_seen || null,
    is_active: data.is_active !== false,
    replaced_by_safe_id: data.replaced_by_safe_id || null
  };
  peerCache.set(friend.id, friend);
  saveRecentFriend(friend.safe_id, friend.display_name);

  updateConnectedPeerHeaders();
  $("pairingSummary").classList.remove("hidden");
  $("pairingForm").classList.add("hidden");
  $("connectStatus").textContent = "";

  subscribeFriendPresence();
  subscribeLiveLocation();
  await loadMessages(true);
}

/* =========================================================
   READ RECEIPTS (DELIVERED & SEEN) + CHAT STREAM
========================================================= */

function getReceiptInfo(msg) {
  if (msg.seen_at) return { text: "✓✓", seen: true, title: "Seen " + formatSmartTimestamp(msg.seen_at) };
  if (msg.delivered_at) return { text: "✓✓", seen: false, title: "Delivered " + formatSmartTimestamp(msg.delivered_at) };
  return { text: "✓", seen: false, title: "Sent " + formatSmartTimestamp(msg.created_at) };
}

function updateBubbleReceiptDOM(msg) {
  if (!msg?.id || !myLinkedUids.has(msg.sender_id)) return;
  const bubble = $("messages")?.querySelector(`[data-message-id="${CSS.escape(msg.id)}"]`);
  const ticksEl = bubble?.querySelector(".msg-ticks");
  if (!ticksEl) return;
  const info = getReceiptInfo(msg);
  ticksEl.textContent = info.text;
  ticksEl.title = info.title;
  ticksEl.classList.toggle("seen", info.seen);
}

async function markMessageReceipt(msgId, markSeen) {
  if (!supabaseClient || !myUserId || !msgId) return;
  const now = new Date().toISOString();
  await supabaseClient
    .from("safe_messages")
    .update(markSeen ? { delivered_at: now, seen_at: now } : { delivered_at: now })
    .eq("id", msgId)
    .eq("receiver_id", myUserId);
}

async function markConversationSeen(peerId) {
  if (!supabaseClient || !myUserId || !peerId) return;
  const now = new Date().toISOString();
  await supabaseClient.from("safe_messages").update({ delivered_at: now }).eq("sender_id", peerId).eq("receiver_id", myUserId).is("delivered_at", null);
  await supabaseClient.from("safe_messages").update({ seen_at: now }).eq("sender_id", peerId).eq("receiver_id", myUserId).is("seen_at", null);
}

async function getSignedUrlCached(bucket, path) {
  if (!path || !supabaseClient) return null;
  const key = `${bucket}:${path}`;
  const cached = signedUrlCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.url;
  const { data, error } = await supabaseClient.storage.from(bucket).createSignedUrl(path, 3600);
  if (error || !data?.signedUrl) return null;
  signedUrlCache.set(key, { url: data.signedUrl, expiresAt: Date.now() + 50 * 60 * 1000 });
  return data.signedUrl;
}

if ($("send")) $("send").onclick = sendMessage;
if ($("message")) {
  $("message").addEventListener("keydown", (e) => { if (e.key === "Enter") sendMessage(); });
}

async function sendMessage() {
  if (!friend) return alert("Connect to a Safe Route user first.");
  if (!myUserId) return alert("Supabase user session is not ready.");

  const input = $("message");
  const message = input.value.trim();
  if (!message) return;
  input.value = "";

  const { data, error } = await supabaseClient
    .from("safe_messages")
    .insert({ sender_id: myUserId, receiver_id: friend.id, message_type: "text", content: message })
    .select().single();

  if (error) {
    input.value = message;
    if ($("connectStatus")) $("connectStatus").textContent = "Send error: " + error.message;
    return;
  }
  if (data) { await appendSingleMessage(data, true); loadRecentActivity(); }
}

function createDayDivider(dayLabel) {
  const div = document.createElement("div");
  div.className = "date-divider";
  div.dataset.dayLabel = dayLabel;
  const span = document.createElement("span");
  span.textContent = dayLabel;
  div.appendChild(span);
  return div;
}

async function loadMessages(forceBottom = false) {
  if (messageLoadRunning || !friend || !supabaseClient || !myUserId) return;
  messageLoadRunning = true;

  try {
    let rows = null;
    const rpcRes = await supabaseClient.rpc("fetch_conversation_messages", { p_peer_uid: friend.id, p_limit: 60 });
    if (!rpcRes.error && Array.isArray(rpcRes.data)) {
      rows = rpcRes.data;
    } else {
      const fbRes = await supabaseClient
        .from("safe_messages")
        .select("*")
        .or(`and(sender_id.eq.${myUserId},receiver_id.eq.${friend.id}),and(sender_id.eq.${friend.id},receiver_id.eq.${myUserId})`)
        .order("created_at", { ascending: false })
        .limit(60);
      if (fbRes.error) {
        if ($("connectStatus")) $("connectStatus").textContent = "Message error: " + fbRes.error.message;
        return;
      }
      rows = fbRes.data;
    }

    const messagesBox = $("messages");
    if (!messagesBox) return;

    const ordered = (rows || []).reverse();
    if (!ordered.length) {
      messagesBox.innerHTML = `<div class="muted">No messages yet.</div>`;
      return;
    }

    await Promise.all(ordered.map((msg) => {
      if (msg.message_type === "voice" && msg.media_path) return getSignedUrlCached("voice-messages", msg.media_path);
      if (msg.message_type === "file" && msg.media_path) return getSignedUrlCached("shared-files", msg.media_path);
      return null;
    }));

    const fragment = document.createDocumentFragment();
    let lastDay = null;
    for (const msg of ordered) {
      const dayLabel = formatDayLabel(msg.created_at);
      if (dayLabel !== lastDay) { fragment.appendChild(createDayDivider(dayLabel)); lastDay = dayLabel; }
      fragment.appendChild(await buildMessageElement(msg));
    }

    messagesBox.innerHTML = "";
    messagesBox.appendChild(fragment);
    if (forceBottom || isChatNearBottom()) requestAnimationFrame(() => scrollChatToBottom(false));
    if (document.visibilityState === "visible") markConversationSeen(friend.id);
  } finally {
    messageLoadRunning = false;
  }
}

async function appendSingleMessage(message, forceScroll = false) {
  const box = $("messages");
  if (!box) return;
  if (message.id && box.querySelector(`[data-message-id="${CSS.escape(message.id)}"]`)) return;

  const placeholder = box.querySelector(".muted");
  if (placeholder && box.children.length === 1) box.innerHTML = "";

  const dayLabel = formatDayLabel(message.created_at);
  const dividers = box.querySelectorAll(".date-divider");
  const lastDivider = dividers.length ? dividers[dividers.length - 1] : null;
  if (!lastDivider || lastDivider.dataset.dayLabel !== dayLabel) box.appendChild(createDayDivider(dayLabel));

  const wasBottom = forceScroll || isChatNearBottom();
  box.appendChild(await buildMessageElement(message));
  if (wasBottom) requestAnimationFrame(() => scrollChatToBottom(true));
}

async function buildMessageElement(message) {
  const div = document.createElement("div");
  const isMine = myLinkedUids.has(message.sender_id) || message.sender_id === myUserId;
  const isSosText = message.message_type === "text" && typeof message.content === "string" &&
    (message.content.startsWith("SOS ALERT") || message.content.startsWith("🚨 SOS ALERT"));

  div.className = "bubble " + (isMine ? "me" : "them") + (isSosText ? " sos-bubble" : "");
  if (message.id) div.dataset.messageId = message.id;

  if (message.message_type === "location") {
    const title = document.createElement("div");
    title.textContent = "📍 Shared GPS Location";
    title.style.fontWeight = "700";
    div.appendChild(title);

    if (Number.isFinite(message.latitude) && Number.isFinite(message.longitude)) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "loc-btn";
      btn.textContent = "Show on Map";
      btn.onclick = () => {
        openWorkspace("map");
        setTimeout(() => {
          map.invalidateSize();
          map.setView([message.latitude, message.longitude], 16);
          L.marker([message.latitude, message.longitude])
            .addTo(nearbyLayer)
            .bindPopup(isMine ? "Your shared pin" : `${formatPeerLabel(friend)}'s pin`)
            .openPopup();
        }, 100);
      };
      div.appendChild(btn);
    }
  } else if (message.message_type === "voice") {
    const title = document.createElement("div");
    title.textContent = "🎙️ Voice message";
    title.style.fontWeight = "700";
    title.style.marginBottom = "6px";
    div.appendChild(title);

    const signedUrl = await getSignedUrlCached("voice-messages", message.media_path);
    if (signedUrl) {
      const audio = document.createElement("audio");
      audio.controls = true; audio.preload = "metadata"; audio.style.width = "100%"; audio.src = signedUrl;
      div.appendChild(audio);
    } else {
      const err = document.createElement("small"); err.textContent = "Voice unavailable"; div.appendChild(err);
    }
  } else if (message.message_type === "file") {
    const fileName = document.createElement("div");
    fileName.textContent = "📎 " + (message.content || "Shared file");
    fileName.style.fontWeight = "700";
    fileName.style.wordBreak = "break-word";
    div.appendChild(fileName);

    const signedUrl = await getSignedUrlCached("shared-files", message.media_path);
    if (signedUrl) {
      const lower = (message.content || "").toLowerCase();
      if (/\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(lower)) {
        const img = document.createElement("img");
        img.src = signedUrl; img.alt = message.content || "Shared image"; img.loading = "lazy";
        img.style.cssText = "max-width:100%;max-height:220px;border-radius:8px;margin-top:6px;display:block;";
        div.appendChild(img);
      } else if (/\.(mp4|webm|mov|m4v)$/i.test(lower)) {
        const vid = document.createElement("video");
        vid.src = signedUrl; vid.controls = true; vid.preload = "metadata"; vid.playsInline = true;
        vid.style.cssText = "width:100%;max-height:220px;margin-top:6px;border-radius:8px;";
        div.appendChild(vid);
      } else if (/\.(mp3|wav|ogg|m4a|aac)$/i.test(lower)) {
        const aud = document.createElement("audio");
        aud.src = signedUrl; aud.controls = true; aud.preload = "metadata";
        aud.style.cssText = "width:100%;margin-top:6px;";
        div.appendChild(aud);
      }

      const dl = document.createElement("a");
      dl.href = signedUrl; dl.target = "_blank"; dl.rel = "noopener"; dl.textContent = "Open / Download";
      dl.style.cssText = "display:inline-block;margin-top:6px;color:inherit;font-size:12px;text-decoration:underline;";
      div.appendChild(dl);
    } else {
      const err = document.createElement("small"); err.textContent = "File unavailable"; div.appendChild(err);
    }
  } else {
    const textNode = document.createElement("div");
    textNode.textContent = message.content || "";
    textNode.style.whiteSpace = "pre-wrap";
    div.appendChild(textNode);
  }

  const meta = document.createElement("div");
  meta.className = "bubble-meta";
  const time = document.createElement("time");
  time.textContent = formatShortTime(message.created_at);
  time.title = formatSmartTimestamp(message.created_at);
  meta.appendChild(time);

  if (isMine) {
    const info = getReceiptInfo(message);
    const ticks = document.createElement("span");
    ticks.className = "msg-ticks" + (info.seen ? " seen" : "");
    ticks.textContent = info.text;
    ticks.title = info.title;
    meta.appendChild(ticks);
  }

  div.appendChild(meta);
  return div;
}

function subscribeMessages() {
  if (!supabaseClient || !myUserId) return;
  if (messageChannel) supabaseClient.removeChannel(messageChannel);

  messageChannel = supabaseClient
    .channel("messages-" + myUserId)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "safe_messages" }, async (payload) => {
      const msg = payload.new;
      if (!msg || (msg.receiver_id !== myUserId && msg.sender_id !== myUserId)) return;

      if (msg.receiver_id === myUserId && msg.sender_id !== myUserId) {
        const viewingSender = friend?.id === msg.sender_id && isChatTabActive() && document.visibilityState === "visible";
        markMessageReceipt(msg.id, viewingSender);

        const sender = await fetchPeerProfile(msg.sender_id, true);
        const senderLabel = formatPeerLabel(sender);
        if (sender) saveRecentFriend(sender.safe_id, sender.display_name, summarizeMessagePreview(msg), msg.created_at);

        if (friend?.id === msg.sender_id) {
          friend.last_seen = new Date().toISOString();
          updateConnectedPeerHeaders();
        }

        const isSos = typeof msg.content === "string" && (msg.content.startsWith("SOS ALERT") || msg.content.startsWith("🚨 SOS ALERT"));
        playAlertTone(isSos ? "sos" : "msg");
        notifyWhileTabHidden(senderLabel, summarizeMessagePreview(msg), `msg-${msg.sender_id}`);
      }

      if (friend && ((msg.sender_id === friend.id && msg.receiver_id === myUserId) || (msg.sender_id === myUserId && msg.receiver_id === friend.id))) {
        await appendSingleMessage(msg, false);
      }
      loadRecentActivity();
    })
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "safe_messages" }, (payload) => {
      if (payload.new?.sender_id === myUserId) {
        updateBubbleReceiptDOM(payload.new);
        loadRecentActivity();
      }
    })
    .subscribe();
}

/* =========================================================
   LOCATION SHARE + LIVE TRACKING BROADCAST
========================================================= */

if ($("shareLocation")) {
  $("shareLocation").onclick = async () => {
    if (!friend) return alert("Connect to a user first.");
    if (!myPosition) { locate(); return alert("Please allow GPS and try again."); }

    const { data, error } = await supabaseClient
      .from("safe_messages")
      .insert({
        sender_id: myUserId, receiver_id: friend.id, message_type: "location",
        latitude: myPosition.lat, longitude: myPosition.lon
      })
      .select().single();

    if (error) { if ($("shareStatus")) $("shareStatus").textContent = error.message; return; }
    if (data) { await appendSingleMessage(data, true); loadRecentActivity(); }
    if ($("shareStatus")) $("shareStatus").textContent = "✓ Location pin sent in chat.";
  };
}

function subscribeLiveLocation() {
  if (!supabaseClient || !myUserId || !friend) return;
  if (liveLocChannel) supabaseClient.removeChannel(liveLocChannel);
  const pairKey = [myUserId, friend.id].sort().join("_");
  liveLocChannel = supabaseClient.channel("live-loc-" + pairKey);

  liveLocChannel
    .on("broadcast", { event: "pos" }, ({ payload }) => {
      if (!payload || payload.sender_id === myUserId) return;
      const { lat, lon } = payload;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

      friend.last_seen = new Date().toISOString();
      updateConnectedPeerHeaders();

      const label = formatPeerLabel(friend);
      if (friendMarker) friendMarker.setLatLng([lat, lon]);
      else {
        friendMarker = L.circleMarker([lat, lon], {
          radius: 9, color: "#38d399", fillColor: "#38d399", fillOpacity: 0.9
        }).addTo(map).bindPopup(`${label} (Live)`);
      }

      if (myPosition) setStatus(`${label} live: ${formatDistance(calculateDistance(myPosition, { lat, lon }))} away`);
    })
    .subscribe();
}

if ($("toggleLiveShare")) {
  $("toggleLiveShare").onclick = () => {
    if (!friend) return alert("Connect to a user first.");
    if (!navigator.geolocation) return alert("GPS not supported.");

    if (liveWatchId !== null) {
      navigator.geolocation.clearWatch(liveWatchId);
      liveWatchId = null;
      $("toggleLiveShare").textContent = "🛰️ Start Live Tracking";
      if ($("shareStatus")) $("shareStatus").textContent = "Live tracking stopped.";
      return;
    }

    liveWatchId = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        updateMyMapPosition(lat, lon, pos.coords.accuracy || 25, false);
        liveLocChannel?.send({ type: "broadcast", event: "pos", payload: { sender_id: myUserId, lat, lon } });
        if ($("shareStatus")) $("shareStatus").textContent = "Live location streaming to " + formatPeerLabel(friend);
      },
      (err) => { if ($("shareStatus")) $("shareStatus").textContent = "GPS watch error: " + err.message; },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );
    $("toggleLiveShare").textContent = "⏹ Stop Live Tracking";
  };
}

/* =========================================================
   SOS BEACON + COMPLIANCE LOGGING
========================================================= */

if ($("sosSendBtn")) {
  $("sosSendBtn").onclick = async () => {
    if (!friend) {
      $("sosAlertStatus").textContent = "Connect to a Safe Route ID in Comms first, or dial 112 / 108 below.";
      return;
    }
    if (!myPosition) {
      locate();
      $("sosAlertStatus").textContent = "Fetching GPS... tap again once location is ready.";
      return;
    }

    let batteryPct = null;
    try {
      if (navigator.getBattery) {
        const b = await navigator.getBattery();
        batteryPct = Math.round(b.level * 100);
      }
    } catch {}

    let medicalBlock = "";
    if (prefs.includeMed) {
      const lines = [];
      if (medical.name || myDisplayName) lines.push(`Name: ${medical.name || myDisplayName}`);
      if (medical.blood) lines.push(`Blood Group: ${medical.blood}`);
      if (medical.notes) lines.push(`Notes: ${medical.notes}`);
      if (medical.icePhone) lines.push(`ICE Contact: ${medical.icePhone}`);
      if (lines.length) medicalBlock = lines.join(" | ");
    }

    const senderIdentity = myDisplayName ? `${myDisplayName} (${mySafeId})` : mySafeId;
    const sosText =
      `🚨 SOS ALERT from ${senderIdentity}\n` +
      `Need urgent assistance!\n` +
      `Location: https://www.openstreetmap.org/?mlat=${myPosition.lat}&mlon=${myPosition.lon}` +
      (batteryPct !== null ? `\nBattery: ${batteryPct}%` : "") +
      (medicalBlock ? `\n\nMedical ID:\n${medicalBlock}` : "");

    const { data, error } = await supabaseClient
      .from("safe_messages")
      .insert({ sender_id: myUserId, receiver_id: friend.id, message_type: "text", content: sosText })
      .select().single();

    if (error) { $("sosAlertStatus").textContent = "Failed: " + error.message; return; }

    await Promise.allSettled([
      supabaseClient.from("safe_messages").insert({
        sender_id: myUserId, receiver_id: friend.id, message_type: "location",
        latitude: myPosition.lat, longitude: myPosition.lon
      }),
      supabaseClient.from("safe_sos_logs").insert({
        sender_id: myUserId, sender_safe_id: mySafeId,
        receiver_id: friend.id, receiver_safe_id: friend.safe_id,
        latitude: myPosition.lat, longitude: myPosition.lon,
        battery_pct: batteryPct, medical_snapshot: medicalBlock || null
      })
    ]);

    if (data) { await appendSingleMessage(data, true); loadRecentActivity(); }
    $("sosAlertStatus").textContent = "✓ Emergency SOS + GPS sent to " + formatPeerLabel(friend);
  };
}

/* =========================================================
   VOICE RECORDING & FILE SHARING
========================================================= */

function stopRecordTimer() { if (recordTimerId) { clearInterval(recordTimerId); recordTimerId = null; } }
function formatMMSS(sec) { return `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`; }

if ($("record")) {
  $("record").onclick = async () => {
    if (!friend) return alert("Connect to a user first.");
    if (recorder && recorder.state === "recording") { recorder.stop(); return; }

    try {
      const microphone = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordedChunks = [];
      recorder = new MediaRecorder(microphone);
      recorder.ondataavailable = (event) => { if (event.data.size) recordedChunks.push(event.data); };
      recorder.onstop = () => {
        stopRecordTimer();
        microphone.getTracks().forEach((t) => t.stop());
        voiceBlob = new Blob(recordedChunks, { type: recorder.mimeType });
        $("preview").src = URL.createObjectURL(voiceBlob);
        $("preview").classList.remove("hidden");
        $("sendVoice").classList.remove("hidden");
        $("record").textContent = "🎙️ Start recording";
        $("record").classList.remove("recording");
      };

      recorder.start();
      recordSeconds = 0;
      $("timer").textContent = "00:00";
      stopRecordTimer();
      recordTimerId = setInterval(() => {
        recordSeconds += 1;
        $("timer").textContent = formatMMSS(recordSeconds);
        if (recordSeconds >= 120 && recorder?.state === "recording") recorder.stop();
      }, 1000);

      $("record").textContent = "⏹ Stop recording";
      $("record").classList.add("recording");
    } catch (error) { alert(error.message); }
  };
}

if ($("sendVoice")) {
  $("sendVoice").onclick = async () => {
    if (!voiceBlob || !friend || !supabaseClient || !myUserId) return;
    $("sendVoice").disabled = true;
    try {
      const mime = voiceBlob.type || "audio/webm";
      const ext = mime.includes("mp4") ? "mp4" : mime.includes("ogg") ? "ogg" : "webm";
      const filename = `${myUserId}/${crypto.randomUUID()}.${ext}`;
      const upload = await supabaseClient.storage.from("voice-messages").upload(filename, voiceBlob, { contentType: mime });
      if (upload.error) throw upload.error;

      const { data, error } = await supabaseClient
        .from("safe_messages")
        .insert({ sender_id: myUserId, receiver_id: friend.id, message_type: "voice", media_path: filename })
        .select().single();
      if (error) {
        await supabaseClient.storage.from("voice-messages").remove([filename]);
        throw error;
      }

      voiceBlob = null;
      $("preview").classList.add("hidden");
      $("preview").src = "";
      $("sendVoice").classList.add("hidden");
      $("timer").textContent = "00:00";
      if (data) { await appendSingleMessage(data, true); loadRecentActivity(); }
    } catch (error) {
      alert("Voice send failed: " + error.message);
    } finally {
      $("sendVoice").disabled = false;
    }
  };
}

let selectedFile = null;
if ($("fileInput")) {
  $("fileInput").addEventListener("change", () => {
    const file = $("fileInput").files?.[0] || null;
    selectedFile = file;
    if (!file) { $("fileInfo").textContent = "No file selected."; $("sendFile").disabled = true; return; }
    $("fileInfo").textContent = `${file.name} (${(file.size / 1048576).toFixed(2)} MB)`;
    $("fileStatus").textContent = "";
    $("sendFile").disabled = false;
  });
}

if ($("sendFile")) {
  $("sendFile").onclick = async () => {
    if (fileUploadRunning || !selectedFile) return;
    if (!friend) return alert("Connect to a Safe Route user first.");
    if (!supabaseClient || !myUserId) return alert("Supabase session is not ready.");
    if (selectedFile.size > 25 * 1048576) return alert("File is too large. Maximum size is 25 MB.");

    fileUploadRunning = true;
    $("sendFile").disabled = true;
    $("fileStatus").textContent = `Uploading ${selectedFile.name}...`;

    try {
      const safeName = selectedFile.name.normalize("NFKC").replace(/[^a-zA-Z0-9._-]/g, "_").replace(/_+/g, "_").substring(0, 180) || "shared-file";
      const filePath = `${myUserId}/${crypto.randomUUID()}-${safeName}`;
      const upload = await supabaseClient.storage.from("shared-files").upload(filePath, selectedFile, {
        contentType: selectedFile.type || "application/octet-stream", cacheControl: "3600", upsert: false
      });
      if (upload.error) throw new Error("Storage upload failed: " + upload.error.message);

      const { data: msgData, error: msgError } = await supabaseClient
        .from("safe_messages")
        .insert({ sender_id: myUserId, receiver_id: friend.id, message_type: "file", content: selectedFile.name, media_path: filePath })
        .select().single();
      if (msgError) {
        await supabaseClient.storage.from("shared-files").remove([filePath]);
        throw new Error(msgError.message);
      }

      if (msgData) { await appendSingleMessage(msgData, true); loadRecentActivity(); }
      selectedFile = null;
      $("fileInput").value = "";
      $("fileInfo").textContent = "No file selected.";
      $("fileStatus").textContent = "✓ File shared";
    } catch (error) {
      $("fileStatus").textContent = "Error: " + error.message;
      $("sendFile").disabled = false;
    } finally {
      fileUploadRunning = false;
    }
  };
}

/* =========================================================
   WEBRTC VOICE CALLS + COMPLIANCE CALL LOGS
========================================================= */

function clearCallRingTimer() { if (callRingTimeout) { clearTimeout(callRingTimeout); callRingTimeout = null; } }

async function recordServerCallLog(status, callerId, callerSafeId, calleeId, calleeSafeId) {
  if (!supabaseClient) return;
  try {
    if (!currentCallLogId && callerId) {
      const { data } = await supabaseClient
        .from("safe_call_logs")
        .insert({
          caller_id: callerId, caller_safe_id: callerSafeId || null,
          callee_id: calleeId || null, callee_safe_id: calleeSafeId || null, status
        })
        .select("id").single();
      if (data?.id) currentCallLogId = data.id;
    } else if (currentCallLogId) {
      const patch = { status };
      if (["missed", "declined", "ended"].includes(status)) patch.ended_at = new Date().toISOString();
      await supabaseClient.from("safe_call_logs").update(patch).eq("id", currentCallLogId);
    }
  } catch {}
}

function createPeerConnection(targetUserId) {
  const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
  localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
  pc.ontrack = (event) => { if ($("remoteAudio")) $("remoteAudio").srcObject = event.streams[0]; };
  pc.onicecandidate = (event) => { if (event.candidate) sendCallSignal({ type: "ice", candidate: event.candidate }, targetUserId); };
  pc.onconnectionstatechange = () => {
    if ($("callStatus")) {
      if (pc.connectionState === "connected") {
        callState = "connected"; clearCallRingTimer(); stopCallRingLoop();
        $("callStatus").textContent = "Call connected.";
      } else if (pc.connectionState === "disconnected" || pc.connectionState === "failed") {
        $("callStatus").textContent = "Call disconnected.";
      }
    }
  };
  return pc;
}

function resetCallUI(statusText = "No active call.") {
  clearCallRingTimer(); stopCallRingLoop();
  callState = "idle"; currentCallLogId = null;
  if (peer) { peer.close(); peer = null; }
  if (localStream) { localStream.getTracks().forEach((t) => t.stop()); localStream = null; }
  pendingCallOffer = null; pendingIceCandidates = []; isMuted = false;
  if ($("remoteAudio")) $("remoteAudio").srcObject = null;
  $("incomingCallBox")?.classList.add("hidden");
  $("muteCall")?.classList.add("hidden");
  if ($("muteCall")) $("muteCall").textContent = "🔇 Mute";
  if ($("callStatus")) $("callStatus").textContent = statusText;
}

async function logMissedCallToPeer(targetUserId, targetPeer) {
  if (!targetUserId || !supabaseClient || !myUserId) return;
  await sendCallSignal({ type: "missed" }, targetUserId);
  await recordServerCallLog("missed", myUserId, mySafeId, targetUserId, targetPeer?.safe_id);
  const { data } = await supabaseClient
    .from("safe_messages")
    .insert({ sender_id: myUserId, receiver_id: targetUserId, message_type: "text", content: "Missed voice call" })
    .select().single();
  if (data && friend?.id === targetUserId) await appendSingleMessage(data, true);
  addCallLogEntry(targetPeer || friend, "Outgoing (Unanswered)", "📞");
  loadRecentActivity();
}

async function startCall() {
  if (!friend) return alert("Connect to a user first.");
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    pendingIceCandidates = []; callState = "calling"; currentCallLogId = null;
    peer = createPeerConnection(friend.id);

    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    await sendCallSignal({ type: "offer", sdp: offer.sdp }, friend.id);
    recordServerCallLog("initiated", myUserId, mySafeId, friend.id, friend.safe_id);

    addCallLogEntry(friend, "Outgoing call", "📞");
    $("callStatus").textContent = "Calling " + formatPeerLabel(friend) + "...";
    $("muteCall").classList.remove("hidden");

    const targetId = friend.id;
    const targetPeer = { ...friend };
    clearCallRingTimer();
    callRingTimeout = setTimeout(async () => {
      if (callState === "calling") {
        await logMissedCallToPeer(targetId, targetPeer);
        resetCallUI("No answer — missed call sent.");
      }
    }, 45000);
  } catch (error) {
    callState = "idle";
    $("callStatus").textContent = error.message;
  }
}

if ($("call")) $("call").onclick = startCall;
if ($("muteCall")) {
  $("muteCall").onclick = () => {
    if (!localStream) return;
    isMuted = !isMuted;
    localStream.getAudioTracks().forEach((t) => (t.enabled = !isMuted));
    $("muteCall").textContent = isMuted ? "🔊 Unmute" : "🔇 Mute";
  };
}
if ($("hangup")) {
  $("hangup").onclick = async () => {
    const wasCalling = callState === "calling";
    const targetId = friend?.id;
    if (targetId) {
      if (wasCalling) await logMissedCallToPeer(targetId, friend);
      else {
        await recordServerCallLog("ended");
        await sendCallSignal({ type: "hangup" }, targetId);
      }
    }
    resetCallUI("Call ended.");
  };
}
if ($("acceptCall")) {
  $("acceptCall").onclick = async () => {
    if (!pendingCallOffer) return;
    const { sdp, senderId, callerObj } = pendingCallOffer;
    pendingCallOffer = null; callState = "connected"; stopCallRingLoop();
    $("incomingCallBox").classList.add("hidden");

    try {
      localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      peer = createPeerConnection(senderId);
      await peer.setRemoteDescription({ type: "offer", sdp });
      for (const c of pendingIceCandidates) await peer.addIceCandidate(c).catch(() => {});
      pendingIceCandidates = [];
      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      await sendCallSignal({ type: "answer", sdp: answer.sdp }, senderId);
      recordServerCallLog("answered", senderId, callerObj?.safe_id, myUserId, mySafeId);
      addCallLogEntry(callerObj || friend, "Incoming (Answered)", "📞");
      $("muteCall").classList.remove("hidden");
      $("callStatus").textContent = "Connecting audio...";
    } catch (error) { resetCallUI("Microphone error: " + error.message); }
  };
}
if ($("rejectCall")) {
  $("rejectCall").onclick = async () => {
    const senderId = pendingCallOffer?.senderId;
    const callerObj = pendingCallOffer?.callerObj;
    if (senderId) {
      await sendCallSignal({ type: "hangup" }, senderId);
      recordServerCallLog("declined", senderId, callerObj?.safe_id, myUserId, mySafeId);
    }
    addCallLogEntry(callerObj || friend, "Declined", "📵");
    resetCallUI("Call declined.");
  };
}

async function checkPendingIncomingCalls(autoAction = null) {
  if (!supabaseClient || !myUserId || callState !== "idle") return;
  const sinceIso = new Date(Date.now() - 55000).toISOString();
  const { data: rows, error } = await supabaseClient
    .from("safe_call_signals")
    .select("id,sender_id,receiver_id,signal,created_at")
    .or(`receiver_id.eq.${myUserId},sender_id.eq.${myUserId}`)
    .gte("created_at", sinceIso)
    .order("created_at", { ascending: true });

  if (error || !rows?.length) return;
  const activeOffers = new Map();

  for (const row of rows) {
    if (row.id) handledSignalIds.add(row.id);
    const sigType = row.signal?.type;
    if (row.receiver_id === myUserId) {
      if (sigType === "offer") activeOffers.set(row.sender_id, { offerRow: row, candidates: [] });
      else if (sigType === "ice" && activeOffers.has(row.sender_id)) activeOffers.get(row.sender_id).candidates.push(row.signal.candidate);
      else if (sigType === "hangup" || sigType === "missed") activeOffers.delete(row.sender_id);
    } else if (row.sender_id === myUserId && (sigType === "answer" || sigType === "hangup")) {
      activeOffers.delete(row.receiver_id);
    }
  }
  if (!activeOffers.size) return;

  const latest = [...activeOffers.values()].pop();
  const senderId = latest.offerRow.sender_id;
  const caller = await fetchPeerProfile(senderId, true);

  pendingCallOffer = { sdp: latest.offerRow.signal.sdp, senderId, callerObj: caller };
  pendingIceCandidates = latest.candidates || [];
  callState = "ringing";

  if (caller) {
    friend = { ...caller };
    saveRecentFriend(friend.safe_id, friend.display_name);
    updateConnectedPeerHeaders();
    $("pairingSummary").classList.remove("hidden");
    $("pairingForm").classList.add("hidden");
    subscribeFriendPresence();
  }

  const callerLabel = formatPeerLabel(caller || friend);
  openWorkspace("comms");
  activateCommsTab("call");
  $("incomingCaller").textContent = `Incoming call from ${callerLabel}`;
  $("incomingCallBox").classList.remove("hidden");
  $("callStatus").textContent = `Ringing from ${callerLabel}...`;

  if (autoAction === "answer") $("acceptCall").click();
  else if (autoAction === "decline") $("rejectCall").click();
  else startCallRingLoop();
}

async function sendCallSignal(signal, receiverId = friend?.id) {
  if (!receiverId || !supabaseClient || !myUserId) return;
  await supabaseClient.from("safe_call_signals").insert({ sender_id: myUserId, receiver_id: receiverId, signal });
}

function subscribeCalls() {
  if (!supabaseClient || !myUserId) return;
  if (callChannel) supabaseClient.removeChannel(callChannel);

  callChannel = supabaseClient
    .channel("safe-calls-" + myUserId + "-" + Date.now())
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "safe_call_signals" }, async (payload) => {
      const row = payload.new;
      if (!row || row.receiver_id !== myUserId) return;
      if (row.id && handledSignalIds.has(row.id)) return;
      if (row.id) handledSignalIds.add(row.id);
      await handleCallSignal(row.signal, row.sender_id);
    })
    .subscribe();
}

async function handleCallSignal(signal, senderId) {
  if (signal.type === "offer") {
    const caller = await fetchPeerProfile(senderId, true);
    pendingCallOffer = { sdp: signal.sdp, senderId, callerObj: caller };
    pendingIceCandidates = []; callState = "ringing";

    if (caller) {
      friend = { ...caller };
      saveRecentFriend(friend.safe_id, friend.display_name);
      updateConnectedPeerHeaders();
      $("pairingSummary").classList.remove("hidden");
      $("pairingForm").classList.add("hidden");
      subscribeFriendPresence();
    }

    const callerLabel = formatPeerLabel(caller || friend);
    openWorkspace("comms");
    activateCommsTab("call");
    $("incomingCaller").textContent = `Incoming call from ${callerLabel}`;
    $("incomingCallBox").classList.remove("hidden");
    $("callStatus").textContent = `Ringing from ${callerLabel}...`;
    startCallRingLoop();
    notifyWhileTabHidden("Incoming Call", `${callerLabel} is calling you`, `call-${senderId}`);
  } else if (signal.type === "answer" && peer) {
    clearCallRingTimer(); callState = "connected";
    recordServerCallLog("answered");
    await peer.setRemoteDescription({ type: "answer", sdp: signal.sdp });
    for (const c of pendingIceCandidates) await peer.addIceCandidate(c).catch(() => {});
    pendingIceCandidates = [];
  } else if (signal.type === "ice") {
    if (peer && peer.remoteDescription) await peer.addIceCandidate(signal.candidate).catch(() => {});
    else pendingIceCandidates.push(signal.candidate);
  } else if (signal.type === "missed") {
    const caller = await fetchPeerProfile(senderId, true);
    triggerHapticAlert("call");
    addCallLogEntry(caller || friend, "Missed call", "📵");
    resetCallUI(`Missed call from ${formatPeerLabel(caller || friend)}`);
    notifyWhileTabHidden("Missed Call", `Missed voice call from ${formatPeerLabel(caller || friend)}`, `missed-${senderId}`);
  } else if (signal.type === "hangup") {
    resetCallUI("Other user ended the call.");
  }
}

/* =========================================================
   5 COMMUNICATION SUB-TABS
========================================================= */

function activateCommsTab(tabName) {
  activeCommsSubTab = tabName;
  document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tabName));
  document.querySelectorAll(".panel").forEach((panel) => panel.classList.toggle("hidden", panel.id !== tabName + "Panel"));
  if (tabName === "chat" && friend?.id) {
    $("pairingForm")?.classList.add("hidden");
    if (document.visibilityState === "visible") markConversationSeen(friend.id);
    setTimeout(() => scrollChatToBottom(false), 60);
  }
  if (tabName === "call") renderCallLog();
}

document.querySelectorAll(".tab").forEach((button) => {
  button.onclick = () => activateCommsTab(button.dataset.tab);
});

/* =========================================================
   SMART PLACE SUGGESTIONS + ROUTE ADVISORY (INSIDE MAP TAB)
========================================================= */

let selectedPlace = null;
let suggestTimer = null;
let suggestController = null;
let suggestSeq = 0;
let activeSuggestIndex = -1;
let currentSuggestions = [];

function setSearchLoading(loading) { $("searchSpinner")?.classList.toggle("hidden", !loading); }
function hideSuggestions() { $("searchSuggestions")?.classList.add("hidden"); activeSuggestIndex = -1; }

function getPlaceIcon(osmKey, osmVal) {
  const v = (osmVal || "").toLowerCase();
  const k = (osmKey || "").toLowerCase();
  if (["hospital", "clinic", "doctors"].includes(v)) return "🏥";
  if (["pharmacy", "chemist"].includes(v)) return "💊";
  if (v === "police") return "🚓";
  if (["subway", "station", "halt", "tram_stop"].includes(v) || k === "railway") return "🚇";
  if (["bus_stop", "bus_station"].includes(v)) return "🚌";
  if (v === "fuel") return "⛽";
  if (["atm", "bank"].includes(v)) return "🏧";
  if (["aerodrome", "airport"].includes(v) || k === "aeroway") return "✈️";
  if (["restaurant", "cafe", "fast_food"].includes(v)) return "🍽️";
  if (["school", "college", "university"].includes(v)) return "🎓";
  return "📍";
}

async function fetchPlaceSuggestions(query) {
  const seq = ++suggestSeq;
  if (suggestController) suggestController.abort();
  suggestController = new AbortController();
  const timerId = setTimeout(() => suggestController.abort(), 6000);
  const center = myPosition ? { lat: myPosition.lat, lng: myPosition.lon } : map.getCenter();
  const box = $("searchSuggestions");
  setSearchLoading(true);

  if (box && box.classList.contains("hidden")) {
    box.innerHTML = `<div class="suggest-state">Searching relevant places...</div>`;
    box.classList.remove("hidden");
  }

  try {
    let places = [];
    try {
      const photonUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=10&lang=en&lat=${center.lat}&lon=${center.lng}`;
      const res = await fetch(photonUrl, { signal: suggestController.signal });
      if (!res.ok) throw new Error("Photon HTTP " + res.status);
      const json = await res.json();
      places = (json.features || []).map((f) => {
        const p = f.properties || {};
        const coords = f.geometry?.coordinates || [];
        const lon = Number(coords[0]); const lat = Number(coords[1]);
        const title = p.name || p.street || p.city || p.town || p.village;
        if (!title || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
        const subParts = [p.street, p.district || p.suburb, p.city || p.town || p.village, p.state, p.country]
          .filter((val, idx, arr) => val && val !== title && arr.indexOf(val) === idx);
        return {
          name: title, subtitle: subParts.join(", "), fullLabel: [title, ...subParts].join(", "),
          lat, lon, countrycode: (p.countrycode || "").toUpperCase(),
          icon: getPlaceIcon(p.osm_key, p.osm_value),
          distance: myPosition ? calculateDistance(myPosition, { lat, lon }) : null
        };
      }).filter(Boolean);
    } catch (photonErr) {
      if (photonErr.name === "AbortError") throw photonErr;
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=in&limit=6&q=${encodeURIComponent(query)}`, { signal: suggestController.signal });
      if (!res.ok) throw new Error("Search service error (" + res.status + ")");
      const rows = await res.json();
      places = (rows || []).map((r) => {
        const lat = Number(r.lat); const lon = Number(r.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
        const parts = (r.display_name || "").split(",").map((s) => s.trim());
        return {
          name: r.name || parts[0], subtitle: parts.slice(1, 5).join(", "), fullLabel: r.display_name,
          lat, lon, countrycode: "IN", icon: getPlaceIcon(r.category, r.type),
          distance: myPosition ? calculateDistance(myPosition, { lat, lon }) : null
        };
      }).filter(Boolean);
    }

    clearTimeout(timerId);
    if (seq !== suggestSeq) return;
    const seen = new Set();
    const filtered = places.filter((p) => {
      const key = `${p.name}|${p.subtitle}`.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key); return true;
    }).sort((a, b) => {
      const aIn = a.countrycode === "IN" ? 0 : 1;
      const bIn = b.countrycode === "IN" ? 0 : 1;
      if (aIn !== bIn) return aIn - bIn;
      if (a.distance !== null && b.distance !== null) return a.distance - b.distance;
      return 0;
    }).slice(0, 6);
    renderSuggestions(filtered, query);
  } catch (err) {
    clearTimeout(timerId);
    if (seq === suggestSeq) {
      renderSuggestionError(err.name === "AbortError" ? "Search timed out. Please retry." : "Could not load suggestions.", query);
    }
  } finally {
    if (seq === suggestSeq) setSearchLoading(false);
  }
}

function renderSuggestions(list, query) {
  const box = $("searchSuggestions");
  if (!box) return;
  box.innerHTML = "";
  currentSuggestions = list; activeSuggestIndex = -1;

  if (!list.length) {
    box.innerHTML = `<div class="suggest-state">No matching places found for "${query}".</div>`;
    box.classList.remove("hidden");
    return;
  }

  list.forEach((place, idx) => {
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "suggest-item"; btn.setAttribute("role", "option");

    const left = document.createElement("div"); left.className = "suggest-left";
    const icon = document.createElement("span"); icon.className = "suggest-icon"; icon.textContent = place.icon;
    const text = document.createElement("div"); text.className = "suggest-text";
    const title = document.createElement("div"); title.className = "suggest-title"; title.textContent = place.name;
    const sub = document.createElement("div"); sub.className = "suggest-sub"; sub.textContent = place.subtitle || "OpenStreetMap Place";
    text.append(title, sub); left.append(icon, text); btn.appendChild(left);

    if (place.distance !== null) {
      const dist = document.createElement("span"); dist.className = "suggest-dist";
      dist.textContent = formatDistance(place.distance);
      btn.appendChild(dist);
    }

    btn.onclick = () => selectSuggestion(idx);
    box.appendChild(btn);
  });
  box.classList.remove("hidden");
}

function renderSuggestionError(message, query) {
  const box = $("searchSuggestions");
  if (!box) return;
  box.innerHTML = ""; currentSuggestions = [];
  const row = document.createElement("div"); row.className = "suggest-state";
  const msg = document.createElement("span"); msg.className = "suggest-error"; msg.textContent = message;
  const retry = document.createElement("button"); retry.type = "button"; retry.className = "chip-btn"; retry.textContent = "Retry";
  retry.onclick = () => { if (query) fetchPlaceSuggestions(query); else hideSuggestions(); };
  row.append(msg, retry); box.appendChild(row); box.classList.remove("hidden");
}

function selectSuggestion(index) {
  const place = currentSuggestions[index];
  if (!place) return;
  selectedPlace = { lat: place.lat, lon: place.lon, name: place.fullLabel || place.name };
  if ($("destination")) $("destination").value = place.name;
  hideSuggestions();
  planRoute();
}

async function geocode(query) {
  const response = await fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=in&limit=1&q=" + encodeURIComponent(query));
  if (!response.ok) throw new Error("Location lookup failed.");
  const results = await response.json();
  if (!results.length) throw new Error("Place not found. Try choosing a suggestion.");
  return { lat: Number(results[0].lat), lon: Number(results[0].lon), name: results[0].display_name };
}

async function planRoute() {
  if (!myPosition) { locate(); setStatus("Waiting for your GPS position..."); return; }
  const destination = $("destination").value.trim();
  if (!destination) { renderSuggestionError("Enter a destination name first.", ""); return; }

  hideSuggestions(); setSearchLoading(true);
  if ($("routeState")) $("routeState").textContent = "Planning...";

  try {
    const place = selectedPlace || (await geocode(destination));
    const url = `https://router.project-osrm.org/route/v1/driving/${myPosition.lon},${myPosition.lat};${place.lon},${place.lat}?overview=full&geometries=geojson&alternatives=true`;
    const response = await fetch(url);
    if (!response.ok) throw new Error("Routing service unavailable.");
    const data = await response.json();
    if (!data.routes?.length) throw new Error("No driving route found to this place.");

    if (routeLayer) map.removeLayer(routeLayer);
    if (altRouteLayer) map.removeLayer(altRouteLayer);
    if (data.routes[1]) {
      altRouteLayer = L.geoJSON(data.routes[1].geometry, { style: { color: "#8b9eb7", weight: 4, dashArray: "6 8", opacity: 0.75 } }).addTo(map);
    }

    const route = data.routes[0];
    routeLayer = L.geoJSON(route.geometry, { style: { color: "#0071e3", weight: 6 } }).addTo(map);
    map.fitBounds(routeLayer.getBounds(), { padding: [40, 40] });

    const distStr = formatDistance(route.distance / 1000);
    const minutes = Math.round(route.duration / 60);
    const timeText = minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} hr ${minutes % 60} min`;

    const infoBox = $("routeInfo");
    infoBox.innerHTML = "";
    infoBox.classList.remove("muted");

    const stats = document.createElement("div"); stats.className = "stats";
    stats.innerHTML = `<div class="stat"><b>${distStr}</b><span>Distance</span></div><div class="stat"><b>${timeText}</b><span>Est. drive time</span></div>`;

    const advice = document.createElement("div"); advice.className = "advice";
    const destLabel = document.createElement("div"); destLabel.textContent = "Destination: " + place.name;
    destLabel.style.marginBottom = "4px"; destLabel.style.fontWeight = "600";
    const tip = document.createElement("div");
    tip.textContent = (data.routes[1] ? "Alternate dashed route also plotted. " : "") + "Tap Hospital, Police or Fuel chips to inspect services near you.";
    advice.append(destLabel, tip);

    const gmaps = document.createElement("a");
    gmaps.className = "gmaps-link";
    gmaps.href = `https://www.google.com/maps/dir/?api=1&origin=${myPosition.lat},${myPosition.lon}&destination=${place.lat},${place.lon}`;
    gmaps.target = "_blank"; gmaps.rel = "noopener";
    gmaps.textContent = "Open Turn-by-Turn in Google Maps";

    infoBox.append(stats, advice, gmaps);
    if ($("routeState")) $("routeState").textContent = "Ready";

    if (window.innerWidth <= 950) {
      showMapToast(`${distStr} • ${timeText} — View Details`, () => $("mapRouteDrawer")?.classList.add("open"));
    }
  } catch (error) {
    const errMsg = error.message || "Could not plan route.";
    $("routeInfo").textContent = errMsg;
    if ($("routeState")) $("routeState").textContent = "Error";
    setStatus(errMsg);
    renderSuggestionError(errMsg, destination);
  } finally {
    setSearchLoading(false);
  }
}

if ($("route")) $("route").onclick = planRoute;
if ($("clearSearchBtn")) {
  $("clearSearchBtn").onclick = () => {
    $("destination").value = ""; selectedPlace = null;
    $("clearSearchBtn").classList.add("hidden"); hideSuggestions(); $("destination").focus();
  };
}
if ($("destination")) {
  $("destination").addEventListener("input", () => {
    const q = $("destination").value.trim(); selectedPlace = null;
    $("clearSearchBtn")?.classList.toggle("hidden", !q);
    clearTimeout(suggestTimer);
    if (q.length < 2) { suggestController?.abort(); setSearchLoading(false); hideSuggestions(); return; }
    suggestTimer = setTimeout(() => fetchPlaceSuggestions(q), 280);
  });
  $("destination").addEventListener("keydown", (e) => {
    const items = $("searchSuggestions")?.querySelectorAll(".suggest-item") || [];
    if (e.key === "ArrowDown" && items.length) {
      e.preventDefault(); activeSuggestIndex = (activeSuggestIndex + 1) % items.length;
      items.forEach((el, i) => el.classList.toggle("active", i === activeSuggestIndex));
    } else if (e.key === "ArrowUp" && items.length) {
      e.preventDefault(); activeSuggestIndex = (activeSuggestIndex - 1 + items.length) % items.length;
      items.forEach((el, i) => el.classList.toggle("active", i === activeSuggestIndex));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (activeSuggestIndex >= 0 && currentSuggestions[activeSuggestIndex]) selectSuggestion(activeSuggestIndex);
      else planRoute();
    } else if (e.key === "Escape") hideSuggestions();
  });
}
document.addEventListener("click", (e) => { if (!e.target.closest(".map-search-wrap")) hideSuggestions(); });

/* =========================================================
   NEARBY SERVICES
========================================================= */

const nearbyTypes = {
  hospital: ["🏥", "Hospital", `["amenity"="hospital"]`],
  pharmacy: ["💊", "Pharmacy", `["amenity"="pharmacy"]`],
  police: ["🚓", "Police", `["amenity"="police"]`],
  metro: ["🚇", "Metro", `["railway"="station"]["station"="subway"]`],
  bus: ["🚌", "Bus", `["highway"="bus_stop"]`],
  fuel: ["⛽", "Fuel", `["amenity"="fuel"]`],
  atm: ["🏧", "ATM", `["amenity"="atm"]`]
};

function calculateDistance(a, b) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

function syncNearbyButtons(activeType) {
  document.querySelectorAll(".nearby button, .nearby-chips button").forEach((b) => b.classList.toggle("active", b.dataset.kind === activeType));
}

async function findNearby(type) {
  if (!myPosition) { locate(); setStatus("Allow GPS first, then select a category."); return; }
  syncNearbyButtons(type);
  const [icon, name, filter] = nearbyTypes[type];
  const radius = prefs.radius || 3000;
  $("nearbyResults").textContent = `Searching nearby ${name.toLowerCase()}...`;

  const query = `[out:json][timeout:15];(node(around:${radius},${myPosition.lat},${myPosition.lon})${filter};way(around:${radius},${myPosition.lat},${myPosition.lon})${filter};);out center tags;`;
  try {
    const response = await fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: query });
    const data = await response.json();
    nearbyLayer.clearLayers();

    const places = (data.elements || []).map((el) => {
      const lat = el.lat || el.center?.lat; const lon = el.lon || el.center?.lon;
      return { lat, lon, name: el.tags?.name || el.tags?.brand || name, distance: calculateDistance(myPosition, { lat, lon }) };
    }).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon)).sort((a, b) => a.distance - b.distance).slice(0, 12);

    const resultsBox = $("nearbyResults"); resultsBox.innerHTML = "";
    if (!places.length) { resultsBox.textContent = `No ${name.toLowerCase()} found within ${formatDistance(radius / 1000)}.`; return; }

    places.forEach((place) => {
      const marker = L.marker([place.lat, place.lon]).bindPopup(`${icon} ${place.name}`);
      nearbyLayer.addLayer(marker);

      const row = document.createElement("div"); row.className = "place";
      const info = document.createElement("div");
      const title = document.createElement("b"); title.textContent = `${icon} ${place.name}`;
      const dist = document.createElement("small"); dist.textContent = formatDistance(place.distance);
      info.append(title, dist);

      const actions = document.createElement("div"); actions.className = "place-actions";
      const showBtn = document.createElement("button"); showBtn.type = "button"; showBtn.textContent = "Show";
      showBtn.onclick = () => {
        $("mapRouteDrawer")?.classList.remove("open");
        openWorkspace("map");
        setTimeout(() => { map.invalidateSize(); map.setView([place.lat, place.lon], 17); marker.openPopup(); }, 80);
      };
      actions.appendChild(showBtn); row.append(info, actions); resultsBox.appendChild(row);
    });

    if (window.innerWidth <= 950) {
      showMapToast(`${places.length} ${name}(s) found — View List`, () => $("mapRouteDrawer")?.classList.add("open"));
    }
  } catch (error) {
    console.error("NEARBY ERROR:", error);
    $("nearbyResults").textContent = "Nearby search failed. Try again.";
  }
}

document.querySelectorAll(".nearby button, .nearby-chips button").forEach((button) => {
  button.onclick = () => findNearby(button.dataset.kind);
});
if ($("refresh")) {
  $("refresh").onclick = () => {
    const active = document.querySelector(".nearby button.active, .nearby-chips button.active");
    if (active) findNearby(active.dataset.kind);
  };
}

/* =========================================================
   START APPLICATION
========================================================= */

applyPreferences(prefs);
syncIdentityUI();
renderHomeContactsUI(getRecentFriends());
renderRecentActivityUI(getRecentFriends());
renderCallLog();
checkNetworkStatus();
refreshPushUI();
if (prefs.autoLocate) locate();
registerSafeId();
if (prefs.autoUpdate) setTimeout(() => checkForAppUpdate(false), 3000);
