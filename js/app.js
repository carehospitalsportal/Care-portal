
/* =========================================================
   T&C LIFE LINE (SAFE ROUTE - PHASE 1)
   - Pending Incoming Call Recovery (Answer calls when PWA was closed!)
   - 45s Call Ring Window + Answer/Decline Notification Actions
   - Delivered (✓✓) & Seen (✓✓ Blue) Live Read Receipts
   - Day Dividers + Exact Timestamps + Recent Chats & Calls Log
   - Haptic Vibration + Built-In Web Audio Chimes & Ringtone
   - Online / Last Seen Presence + Display Name + Web Push
   - Default System Mode + Zero-API-Key OSM Maps + Smart Search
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

/* =========================================================
   BUILT-IN WEB AUDIO CHIMES, RINGTONE & HAPTIC VIBRATION
========================================================= */

let audioCtx = null;
let ringLoopTimer = null;

function ensureAudioContext() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

["pointerdown", "keydown"].forEach((evt) => {
  window.addEventListener(evt, () => ensureAudioContext(), { once: true, passive: true });
});

function triggerHapticAlert(kind = "msg") {
  if (!("vibrate" in navigator)) return;
  try {
    if (kind === "call" || kind === "sos") {
      navigator.vibrate([350, 120, 350, 120, 350]);
    } else {
      navigator.vibrate([220, 90, 220]);
    }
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
  if (kind === "sos") {
    playToneSequence([
      [980, 0.16, 0.22],
      [740, 0.16, 0.22],
      [980, 0.22, 0.24]
    ]);
  } else if (kind === "call") {
    playToneSequence([
      [659, 0.18, 0.18],
      [784, 0.18, 0.18],
      [988, 0.26, 0.18]
    ]);
  } else {
    playToneSequence([
      [880, 0.11, 0.13],
      [1174, 0.18, 0.14]
    ]);
  }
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
  if (ringLoopTimer) {
    clearInterval(ringLoopTimer);
    ringLoopTimer = null;
  }
}

/* =========================================================
   PREFERENCES, MEDICAL ID & CALL LOG STORAGE
========================================================= */

const PREF_KEY = "tc_lifeline_prefs_v2";
const MED_KEY = "tc_lifeline_medical_v1";
const NAME_KEY = "safe_route_display_name";
const NAME_PROMPTED_KEY = "tc_lifeline_name_prompted";
const RECENT_KEY = "safe_route_recent_v2";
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

const DEFAULT_MEDICAL = {
  name: "",
  blood: "",
  icePhone: "",
  notes: ""
};

function loadPrefs() {
  try {
    return { ...DEFAULT_PREFS, ...(JSON.parse(localStorage.getItem(PREF_KEY) || "{}")) };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function loadMedical() {
  try {
    return { ...DEFAULT_MEDICAL, ...(JSON.parse(localStorage.getItem(MED_KEY) || "{}")) };
  } catch {
    return { ...DEFAULT_MEDICAL };
  }
}

let prefs = loadPrefs();
let medical = loadMedical();
let myDisplayName = (localStorage.getItem(NAME_KEY) || "").trim();

/* =========================================================
   6-LANGUAGE TRANSLATION DICTIONARY
========================================================= */

const I18N = {
  en: {
    brand_sub: "LIFE LINE",
    locate: "Locate",
    sos: "SOS",
    route_btn: "Route",
    hospital: "Hospital",
    pharmacy: "Pharmacy",
    police: "Police",
    metro: "Metro",
    bus: "Bus",
    fuel: "Fuel",
    atm: "ATM",
    tab_map: "Map",
    tab_comms: "Comms",
    tab_route: "Route",
    tab_sos: "SOS",
    connect_btn: "Connect",
    send_btn: "Send",
    sos_alert_btn: "Send Emergency GPS Alert Now"
  },
  te: {
    brand_sub: "లైఫ్ లైన్",
    locate: "గుర్తించు",
    sos: "అత్యవసర",
    route_btn: "మార్గం",
    hospital: "ఆసుపత్రి",
    pharmacy: "మెడికల్",
    police: "పోలీస్",
    metro: "మెట్రో",
    bus: "బస్సు",
    fuel: "పెట్రోల్",
    atm: "ఏటీఎం",
    tab_map: "మ్యాప్",
    tab_comms: "చాట్",
    tab_route: "మార్గం",
    tab_sos: "అత్యవసర",
    connect_btn: "కనెక్ట్",
    send_btn: "పంపు",
    sos_alert_btn: "అత్యవసర GPS అలర్ట్ పంపు"
  },
  hi: {
    brand_sub: "लाइफ लाइन",
    locate: "लोकेशन",
    sos: "आपातकाल",
    route_btn: "रास्ता",
    hospital: "अस्पताल",
    pharmacy: "दवाखाना",
    police: "पुलिस",
    metro: "मेट्रो",
    bus: "बस",
    fuel: "ईंधन",
    atm: "एटीएम",
    tab_map: "मैप",
    tab_comms: "चैट",
    tab_route: "रास्ता",
    tab_sos: "आपातकाल",
    connect_btn: "जोड़ें",
    send_btn: "भेजें",
    sos_alert_btn: "आपातकालीन GPS अलर्ट भेजें"
  },
  kn: {
    brand_sub: "ಲೈಫ್ ಲೈನ್",
    locate: "ಸ್ಥಳ",
    sos: "ತುರ್ತು",
    route_btn: "ಮಾರ್ಗ",
    hospital: "ಆಸ್ಪತ್ರೆ",
    pharmacy: "ಔಷಧಿ",
    police: "ಪೊಲೀಸ್",
    metro: "ಮೆಟ್ರೋ",
    bus: "ಬಸ್",
    fuel: "ಇಂಧನ",
    atm: "ಎಟಿಎಂ",
    tab_map: "ನಕ್ಷೆ",
    tab_comms: "ಚಾಟ್",
    tab_route: "ಮಾರ್ಗ",
    tab_sos: "ತುರ್ತು",
    connect_btn: "ಸಂಪರ್ಕಿಸಿ",
    send_btn: "ಕಳುಹಿಸಿ",
    sos_alert_btn: "ತುರ್ತು GPS ಎಚ್ಚರಿಕೆ ಕಳುಹಿಸಿ"
  },
  ta: {
    brand_sub: "லைஃப் லைன்",
    locate: "இடம்",
    sos: "அவசரம்",
    route_btn: "பாதை",
    hospital: "மருத்துவமனை",
    pharmacy: "மருந்தகம்",
    police: "காவல்",
    metro: "மெட்ரோ",
    bus: "பேருந்து",
    fuel: "எரிபொருள்",
    atm: "ஏடிஎம்",
    tab_map: "வரைபடம்",
    tab_comms: "உரையாடல்",
    tab_route: "பாதை",
    tab_sos: "அவசரம்",
    connect_btn: "இணை",
    send_btn: "அனுப்பு",
    sos_alert_btn: "அவசர GPS எச்சரிக்கை அனுப்பு"
  },
  ml: {
    brand_sub: "ലൈഫ് ലൈൻ",
    locate: "ലൊക്കേഷൻ",
    sos: "അടിയന്തരം",
    route_btn: "വഴി",
    hospital: "ആശുപത്രി",
    pharmacy: "ഫാർമസി",
    police: "പോലീസ്",
    metro: "മെട്രോ",
    bus: "ബസ്",
    fuel: "ഇന്ധനം",
    atm: "എടിഎം",
    tab_map: "മാപ്പ്",
    tab_comms: "ചാറ്റ്",
    tab_route: "വഴി",
    tab_sos: "അടിയന്തരം",
    connect_btn: "ബന്ധിപ്പിക്കുക",
    send_btn: "അയക്കുക",
    sos_alert_btn: "അടിയന്തര GPS അലേർട്ട് അയക്കുക"
  }
};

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
    return miles < 0.2
      ? `${Math.round(miles * 5280)} ft`
      : `${miles.toFixed(1)} mi`;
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
  return new Date(isoString || Date.now()).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit"
  });
}

function formatSmartTimestamp(isoString) {
  if (!isoString) return "";
  const date = new Date(isoString);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return formatShortTime(isoString);
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) {
    return "Yesterday, " + formatShortTime(isoString);
  }
  return (
    date.toLocaleDateString([], { day: "numeric", month: "short" }) +
    ", " +
    formatShortTime(isoString)
  );
}

/* =========================================================
   SAFE ROUTE ID, DISPLAY NAME & LAST SEEN FORMATTER
========================================================= */

function generateSafeId() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let result = "SR-";
  for (let i = 0; i < 5; i++) {
    result += chars[Math.floor(Math.random() * chars.length)];
  }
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

  if (date.toDateString() === now.toDateString()) {
    return `Last seen today at ${timeStr}`;
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) {
    return `Last seen yesterday at ${timeStr}`;
  }

  const dayStr = date.toLocaleDateString([], { day: "numeric", month: "short" });
  return `Last seen ${dayStr}, ${timeStr}`;
}

function syncIdentityUI() {
  if ($("mySafeId")) $("mySafeId").textContent = mySafeId;
  if ($("mobileSafeId")) $("mobileSafeId").textContent = mySafeId;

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
    $("mobileMyName").textContent = myDisplayName
      ? `Name: ${myDisplayName}`
      : "Tap ✏️ to set your name";
  }

  if ($("prefDisplayName")) {
    $("prefDisplayName").value = myDisplayName;
  }
}

let mySafeId = localStorage.getItem("safe_route_id");
if (!mySafeId) {
  mySafeId = generateSafeId();
  localStorage.setItem("safe_route_id", mySafeId);
}
syncIdentityUI();

async function saveUserDisplayName(rawName) {
  const cleanName = (rawName || "").trim().slice(0, 32);
  myDisplayName = cleanName;
  localStorage.setItem(NAME_KEY, cleanName);
  localStorage.setItem(NAME_PROMPTED_KEY, "1");

  if (cleanName && !medical.name) {
    medical.name = cleanName;
    localStorage.setItem(MED_KEY, JSON.stringify(medical));
  }

  syncIdentityUI();

  if (supabaseClient && myUserId) {
    await supabaseClient
      .from("safe_users")
      .update({
        display_name: cleanName || null,
        last_seen: new Date().toISOString()
      })
      .eq("id", myUserId);
  }
}

function openNamePromptModal() {
  if ($("promptUserName")) $("promptUserName").value = myDisplayName;
  if ($("namePromptModal")) {
    $("namePromptModal").classList.remove("hidden");
    setTimeout(() => $("promptUserName")?.focus(), 80);
  }
}

function closeNamePromptModal() {
  localStorage.setItem(NAME_PROMPTED_KEY, "1");
  if ($("namePromptModal")) $("namePromptModal").classList.add("hidden");
}

if ($("editMyNameBtn")) $("editMyNameBtn").onclick = openNamePromptModal;
if ($("mobileEditNameBtn")) $("mobileEditNameBtn").onclick = openNamePromptModal;
if ($("skipUserNameBtn")) $("skipUserNameBtn").onclick = closeNamePromptModal;

if ($("saveUserNameBtn")) {
  $("saveUserNameBtn").onclick = async () => {
    await saveUserDisplayName($("promptUserName")?.value || "");
    closeNamePromptModal();
  };
}

if ($("promptUserName")) {
  $("promptUserName").addEventListener("keydown", async (e) => {
    if (e.key === "Enter") {
      await saveUserDisplayName($("promptUserName").value || "");
      closeNamePromptModal();
    }
  });
}

/* =========================================================
   RECENT CHATS & ACTIVITY LIST + CALL LOG
========================================================= */

function getRecentFriends() {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    if (Array.isArray(raw)) return raw;
    return [];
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
  const list = [item, ...existing].slice(0, 8);
  localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  renderRecentActivityUI(list);
}

function summarizeMessagePreview(msg) {
  if (!msg) return "";
  if (msg.message_type === "voice") return "🎙️ Voice message";
  if (msg.message_type === "file") return `📎 ${msg.content || "File"}`;
  if (msg.message_type === "location") return "📍 Shared location";
  if (typeof msg.content === "string" && msg.content.startsWith("🚨 SOS ALERT")) {
    return "🚨 SOS Alert";
  }
  return String(msg.content || "");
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
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "recent-item";

    const top = document.createElement("div");
    top.className = "recent-top";

    const nameEl = document.createElement("span");
    nameEl.className = "recent-name";
    nameEl.textContent = entry.name ? `👤 ${entry.name} (${entry.safe_id})` : `👤 ${entry.safe_id}`;

    const timeEl = document.createElement("span");
    timeEl.className = "recent-time";
    timeEl.textContent = entry.lastAt ? formatSmartTimestamp(entry.lastAt) : "";

    top.append(nameEl, timeEl);
    btn.appendChild(top);

    if (entry.preview || entry.ticks) {
      const sub = document.createElement("div");
      sub.className = "recent-sub";

      const prevEl = document.createElement("span");
      prevEl.className = "recent-preview";
      prevEl.textContent = entry.preview || "";

      sub.appendChild(prevEl);

      if (entry.ticks) {
        const tEl = document.createElement("span");
        tEl.className = "msg-ticks" + (entry.seen ? " seen" : "");
        tEl.textContent = entry.ticks;
        tEl.style.color = entry.seen ? "#38bdf8" : "var(--muted)";
        sub.appendChild(tEl);
      }

      btn.appendChild(sub);
    }

    btn.onclick = () => {
      if ($("friendId")) $("friendId").value = entry.safe_id;
      connectToUser();
    };
    box.appendChild(btn);
  });
}

async function loadRecentActivity() {
  if (!supabaseClient || !myUserId) {
    renderRecentActivityUI(getRecentFriends());
    return;
  }

  try {
    const { data: msgs, error } = await supabaseClient
      .from("safe_messages")
      .select("id,sender_id,receiver_id,message_type,content,created_at,delivered_at,seen_at")
      .or(`sender_id.eq.${myUserId},receiver_id.eq.${myUserId}`)
      .order("created_at", { ascending: false })
      .limit(80);

    if (error || !msgs) {
      renderRecentActivityUI(getRecentFriends());
      return;
    }

    const byPeer = new Map();
    for (const m of msgs) {
      const peerId = m.sender_id === myUserId ? m.receiver_id : m.sender_id;
      if (!peerId || byPeer.has(peerId)) continue;
      byPeer.set(peerId, m);
    }

    const peerIds = [...byPeer.keys()];
    if (peerIds.length) {
      const { data: profiles } = await supabaseClient
        .from("safe_users")
        .select("id,safe_id,display_name,last_seen")
        .in("id", peerIds);

      (profiles || []).forEach((p) => peerCache.set(p.id, p));
    }

    const activityItems = [];
    const seenSafeIds = new Set();

    for (const [peerId, lastMsg] of byPeer.entries()) {
      const p = peerCache.get(peerId);
      if (!p) continue;
      seenSafeIds.add(p.safe_id);

      const isMine = lastMsg.sender_id === myUserId;
      let ticks = "";
      let seen = false;
      if (isMine) {
        if (lastMsg.seen_at) {
          ticks = "✓✓";
          seen = true;
        } else if (lastMsg.delivered_at) {
          ticks = "✓✓";
        } else {
          ticks = "✓";
        }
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

    for (const localEntry of getRecentFriends()) {
      if (!seenSafeIds.has(localEntry.safe_id)) {
        activityItems.push(localEntry);
      }
    }

    localStorage.setItem(RECENT_KEY, JSON.stringify(activityItems.slice(0, 8)));
    renderRecentActivityUI(activityItems.slice(0, 8));
  } catch {
    renderRecentActivityUI(getRecentFriends());
  }
}

/* =========================================================
   CALL HISTORY LOG
========================================================= */

function getCallLog() {
  try {
    return JSON.parse(localStorage.getItem(CALL_LOG_KEY) || "[]");
  } catch {
    return [];
  }
}

function addCallLogEntry(peerObj, statusLabel, icon = "📞") {
  const entry = {
    safe_id: peerObj?.safe_id || "",
    label: formatPeerLabel(peerObj),
    status: statusLabel,
    icon,
    at: new Date().toISOString()
  };
  const next = [entry, ...getCallLog()].slice(0, 20);
  localStorage.setItem(CALL_LOG_KEY, JSON.stringify(next));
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
   NAVIGATION (DESKTOP MODES + MOBILE TABS)
========================================================= */

let activeCommsSubTab = "chat";

function isChatTabActive() {
  const isCommsVisible =
    window.innerWidth <= 950
      ? document.body.dataset.mobileTab === "comms"
      : !$("mode-comms")?.classList.contains("hidden");
  return isCommsVisible && activeCommsSubTab === "chat";
}

function setSideMode(mode) {
  document.querySelectorAll(".side-mode").forEach((b) => {
    b.classList.toggle("active", b.dataset.mode === mode);
  });

  document.querySelectorAll(".mode-pane").forEach((pane) => {
    const active = pane.id === "mode-" + mode;
    pane.classList.toggle("active", active);
    pane.classList.toggle("hidden", !active);
  });

  if (mode === "comms" && activeCommsSubTab === "chat" && friend?.id) {
    markConversationSeen(friend.id);
  }
}

function setMobileTab(tab) {
  document.body.dataset.mobileTab = tab;

  document.querySelectorAll(".mobile-nav-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.mobileTab === tab);
  });

  if (tab === "comms" || tab === "route" || tab === "sos") {
    setSideMode(tab);
  }

  if (tab === "map") {
    setTimeout(() => map.invalidateSize(), 60);
  }
}

function openWorkspace(mode) {
  setSideMode(mode);
  if (window.innerWidth <= 950) {
    setMobileTab(mode);
  }
}

document.querySelectorAll(".side-mode").forEach((btn) => {
  btn.onclick = () => setSideMode(btn.dataset.mode);
});

document.querySelectorAll(".mobile-nav-btn").forEach((btn) => {
  btn.onclick = () => setMobileTab(btn.dataset.mobileTab);
});

if ($("sosQuickBtn")) {
  $("sosQuickBtn").onclick = () => openWorkspace("sos");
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
   WEB PUSH NOTIFICATIONS (BACKGROUND / CLOSED SUPPORT)
========================================================= */

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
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
    if (statusEl) statusEl.textContent = "🟢 Active (even when closed)";
    if (btnEl) {
      btnEl.textContent = "✓ Active";
      btnEl.disabled = true;
    }
  } else if (perm === "denied") {
    if (bar) bar.classList.add("hidden");
    if (statusEl) statusEl.textContent = "🔴 Blocked in browser settings";
    if (btnEl) {
      btnEl.textContent = "Blocked";
      btnEl.disabled = true;
    }
  } else {
    if (bar) bar.classList.remove("hidden");
    if (statusEl) statusEl.textContent = "Off — tap Enable for background alerts";
    if (btnEl) {
      btnEl.textContent = "🔔 Enable";
      btnEl.disabled = false;
    }
  }
}

async function setupPushSubscription(interactive = false) {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    refreshPushUI();
    return false;
  }
  if (!supabaseClient || !myUserId) {
    refreshPushUI();
    return false;
  }

  const vapidPublic = (CONFIG.VAPID_PUBLIC_KEY || "").trim();
  if (!vapidPublic || vapidPublic.includes("YOUR_")) {
    refreshPushUI();
    return false;
  }

  let perm = Notification.permission;
  if (perm === "default" && interactive) {
    perm = await Notification.requestPermission();
  }

  if (perm !== "granted") {
    if (interactive && perm === "denied") {
      alert("Notifications are blocked. Please enable Notifications in your browser Site Settings.");
    }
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

    const subJson = sub.toJSON();
    const { error } = await supabaseClient
      .from("safe_push_subscriptions")
      .upsert(
        {
          user_id: myUserId,
          endpoint: sub.endpoint,
          subscription: subJson,
          updated_at: new Date().toISOString()
        },
        { onConflict: "endpoint" }
      );

    if (error) {
      console.error("PUSH SUB SAVE ERROR:", error);
      refreshPushUI();
      return false;
    }

    pushSubscribed = true;
    refreshPushUI();
    return true;
  } catch (err) {
    console.error("PUSH SUBSCRIBE ERROR:", err);
    refreshPushUI();
    return false;
  }
}

if ($("enablePushBtn")) $("enablePushBtn").onclick = () => setupPushSubscription(true);
if ($("settingsPushBtn")) $("settingsPushBtn").onclick = () => setupPushSubscription(true);

function notifyWhileTabHidden(title, body, tag) {
  if (document.visibilityState === "visible") return;
  if (pushSubscribed) return;
  if ("Notification" in window && Notification.permission === "granted") {
    try {
      new Notification(title, {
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
  if (!box) return;
  box.scrollTo({ top: box.scrollHeight, behavior: smooth ? "smooth" : "auto" });
}

/* =========================================================
   MAP & TILE STYLE (100% OPENSTREETMAP, ZERO API KEYS)
========================================================= */

const map = L.map("map").setView([17.385, 78.4867], 12);

function applyMapTiles(style, isLight) {
  const useDarkTiles = style === "dark" || (style === "auto" && !isLight);
  const mapEl = $("map");
  if (mapEl) {
    mapEl.classList.toggle("dark-tiles", useDarkTiles);
  }

  if (!baseTileLayer) {
    baseTileLayer = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '&copy; OpenStreetMap contributors &middot; <a href="https://tastyandcomfort.github.io/T-C/" target="_blank" rel="noopener">T&amp;C</a>'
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

  const isLight =
    prefs.theme === "light" ||
    (prefs.theme === "system" && systemLightQuery.matches);

  document.body.classList.toggle("light-mode", isLight);

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute("content", isLight ? "#f1f5f9" : "#07111f");

  applyMapTiles(prefs.mapStyle, isLight);
  applyLanguage(prefs.lang);
}

systemLightQuery.addEventListener("change", () => {
  if (prefs.theme === "system") {
    applyPreferences(prefs);
  }
});

/* =========================================================
   LIVE NETWORK SPEED CHECKER
========================================================= */

async function checkNetworkStatus() {
  const badge = $("netBadge");
  const readout = $("settingsNetReadout");

  if (!navigator.onLine) {
    if (badge) {
      badge.textContent = "Offline";
      badge.className = "badge net-badge net-off";
    }
    if (readout) readout.textContent = "🔴 Offline (No internet)";
    return;
  }

  try {
    const start = performance.now();
    await fetch("./manifest.json?ping=" + Date.now(), {
      method: "HEAD",
      cache: "no-store"
    });
    const rtt = Math.round(performance.now() - start);

    if (rtt > 900) {
      if (badge) {
        badge.innerHTML = `Slow<span class="net-ms"> (${rtt}ms)</span>`;
        badge.className = "badge net-badge net-slow";
      }
      if (readout) readout.textContent = `🟡 Slow (${rtt} ms) — use text/SMS`;
    } else if (rtt > 350) {
      if (badge) {
        badge.innerHTML = `Normal<span class="net-ms"> (${rtt}ms)</span>`;
        badge.className = "badge net-badge net-normal";
      }
      if (readout) readout.textContent = `🔵 Normal (${rtt} ms)`;
    } else {
      if (badge) {
        badge.innerHTML = `Speed<span class="net-ms"> (${rtt}ms)</span>`;
        badge.className = "badge net-badge net-speed";
      }
      if (readout) readout.textContent = `🟢 Fast (${rtt} ms)`;
    }
  } catch {
    if (badge) {
      badge.textContent = "Offline";
      badge.className = "badge net-badge net-off";
    }
    if (readout) readout.textContent = "🔴 Network unreachable";
  }
}

if ($("netBadge")) $("netBadge").onclick = checkNetworkStatus;
if ($("testNetBtn")) $("testNetBtn").onclick = checkNetworkStatus;
window.addEventListener("online", checkNetworkStatus);
window.addEventListener("offline", checkNetworkStatus);

/* =========================================================
   PWA AUTO-UPDATE ENGINE (SAFE DURING CALLS/RECORDING)
========================================================= */

let lastKnownVersionToken = null;

function isBusyInLiveSession() {
  return Boolean(peer) || callState !== "idle" || recorder?.state === "recording" || liveWatchId !== null;
}

async function checkForAppUpdate(manual = false) {
  if (!navigator.onLine) {
    if (manual && $("swCacheStatus")) {
      $("swCacheStatus").textContent = "Offline — cannot check updates right now.";
    }
    return;
  }

  try {
    const res = await fetch("./index.html?vcheck=" + Date.now(), {
      method: "HEAD",
      cache: "no-store"
    });
    const token = res.headers.get("etag") || res.headers.get("last-modified");
    if (!token) return;

    if (!lastKnownVersionToken) {
      lastKnownVersionToken = token;
      if (manual && $("swCacheStatus")) {
        $("swCacheStatus").textContent = "✓ You are on the latest version.";
      }
      return;
    }

    if (token !== lastKnownVersionToken) {
      if (isBusyInLiveSession()) {
        if ($("swCacheStatus")) {
          $("swCacheStatus").textContent = "Update ready (will apply after call/recording).";
        }
        return;
      }

      if (manual || prefs.autoUpdate) {
        if ("serviceWorker" in navigator) {
          const reg = await navigator.serviceWorker.getRegistration();
          if (reg) await reg.update();
        }
        location.reload();
      }
    } else if (manual && $("swCacheStatus")) {
      $("swCacheStatus").textContent = "✓ Already up to date.";
    }
  } catch (err) {
    if (manual && $("swCacheStatus")) {
      $("swCacheStatus").textContent = "Update check failed: " + err.message;
    }
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    touchMyLastSeen();
    if (friend?.id) {
      refreshFriendPresence();
      if (isChatTabActive()) markConversationSeen(friend.id);
    }
    if (myUserId && callState === "idle") {
      checkPendingIncomingCalls(null);
    }
    if (prefs.autoUpdate) checkForAppUpdate(false);
    checkNetworkStatus();
  }
});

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
  $("settingsModal").classList.remove("hidden");
}

function closeSettingsModal() {
  $("settingsModal").classList.add("hidden");
}

if ($("settingsBtn")) $("settingsBtn").onclick = openSettingsModal;
if ($("closeSettingsBtn")) $("closeSettingsBtn").onclick = closeSettingsModal;

if ($("settingsModal")) {
  $("settingsModal").addEventListener("click", (e) => {
    if (e.target === $("settingsModal")) closeSettingsModal();
  });
}

document.querySelectorAll(".settings-tab").forEach((btn) => {
  btn.onclick = () => {
    const target = btn.dataset.settingsTab;
    document.querySelectorAll(".settings-tab").forEach((b) => {
      b.classList.toggle("active", b.dataset.settingsTab === target);
    });
    document.querySelectorAll(".settings-pane").forEach((pane) => {
      pane.classList.toggle("hidden", pane.id !== "stab-" + target);
    });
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

    medical = {
      name: $("medName").value.trim(),
      blood: $("medBlood").value,
      icePhone: $("medIcePhone").value.trim(),
      notes: $("medNotes").value.trim()
    };
    localStorage.setItem(MED_KEY, JSON.stringify(medical));

    if ($("prefDisplayName")) {
      await saveUserDisplayName($("prefDisplayName").value);
    }

    applyPreferences(updatedPrefs);
    if ($("settingsSaveStatus")) $("settingsSaveStatus").textContent = "✓ Preferences saved";
    setTimeout(closeSettingsModal, 450);
  };
}

if ($("regenIdBtn")) {
  $("regenIdBtn").onclick = async () => {
    const newId = generateSafeId();
    mySafeId = newId;
    localStorage.setItem("safe_route_id", newId);
    syncIdentityUI();

    if (supabaseClient && myUserId) {
      await supabaseClient
        .from("safe_users")
        .update({ safe_id: newId, last_seen: new Date().toISOString() })
        .eq("id", myUserId);
    }
    if ($("settingsSaveStatus")) $("settingsSaveStatus").textContent = "✓ New Safe ID: " + newId;
  };
}

if ($("clearRecentBtn")) {
  $("clearRecentBtn").onclick = () => {
    localStorage.removeItem(RECENT_KEY);
    localStorage.removeItem("safe_route_recent");
    localStorage.removeItem(CALL_LOG_KEY);
    renderRecentActivityUI([]);
    renderCallLog();
    if ($("settingsSaveStatus")) $("settingsSaveStatus").textContent = "✓ Recent history cleared";
  };
}

if ($("checkUpdateBtn")) {
  $("checkUpdateBtn").onclick = () => checkForAppUpdate(true);
}

if ($("clearCacheBtn")) {
  $("clearCacheBtn").onclick = async () => {
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
    location.reload();
  };
}

/* =========================================================
   GPS
========================================================= */

function updateMyMapPosition(lat, lon, accuracy = 30, panTo = false) {
  myPosition = { lat, lon };

  if (userMarker) {
    userMarker.setLatLng([lat, lon]);
  } else {
    userMarker = L.marker([lat, lon]).addTo(map).bindPopup("You are here");
  }

  if (userCircle) {
    userCircle.setLatLng([lat, lon]).setRadius(accuracy);
  } else {
    userCircle = L.circle([lat, lon], {
      radius: accuracy,
      color: "#0071e3",
      fillOpacity: 0.08
    }).addTo(map);
  }

  if (panTo) map.setView([lat, lon], 15);
}

function locate() {
  if (!navigator.geolocation) {
    setStatus("GPS is not supported.");
    return;
  }

  setStatus("Requesting location...");

  navigator.geolocation.getCurrentPosition(
    (position) => {
      updateMyMapPosition(
        position.coords.latitude,
        position.coords.longitude,
        position.coords.accuracy || 30,
        true
      );
      setStatus("Location found");
    },
    (error) => {
      console.error("GPS ERROR:", error);
      setStatus("Location permission denied or unavailable.");
    },
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 }
  );
}

if ($("locateBtn")) {
  $("locateBtn").onclick = () => {
    if (window.innerWidth <= 950) setMobileTab("map");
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

if ($("copyId")) $("copyId").onclick = () => copySafeIdAction($("copyId"), "📋 Copy");
if ($("mobileCopyId")) $("mobileCopyId").onclick = () => copySafeIdAction($("mobileCopyId"), "📋 Copy");
if ($("copyInvite")) $("copyInvite").onclick = () => copyInviteAction($("copyInvite"), "🔗 Invite");
if ($("mobileCopyInvite")) $("mobileCopyInvite").onclick = () => copyInviteAction($("mobileCopyInvite"), "🔗 Invite");

/* =========================================================
   SUPABASE SESSION, REGISTRATION, HEARTBEAT & PRESENCE
========================================================= */

async function touchMyLastSeen() {
  if (!supabaseClient || !myUserId || document.visibilityState !== "visible") return;
  await supabaseClient
    .from("safe_users")
    .update({ last_seen: new Date().toISOString() })
    .eq("id", myUserId);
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
    .select("id,safe_id,display_name,last_seen")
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
    const { data: sessionData, error: sessionError } = await supabaseClient.auth.getSession();
    if (sessionError) console.error("SESSION ERROR:", sessionError);

    if (sessionData?.session?.user) {
      myUserId = sessionData.session.user.id;
      localStorage.setItem("safe_route_user_id", myUserId);
      setConnection("Online", "ok");
      return sessionData.session.user;
    }

    const { data, error } = await supabaseClient.auth.signInAnonymously();
    if (error || !data?.user) {
      setConnection("Backend error", "warn");
      if ($("connectStatus")) {
        $("connectStatus").textContent = "Supabase: " + (error?.message || "No user returned");
      }
      return null;
    }

    myUserId = data.user.id;
    localStorage.setItem("safe_route_user_id", myUserId);
    setConnection("Online", "ok");
    return data.user;
  } catch (error) {
    setConnection("Backend error", "warn");
    if ($("connectStatus")) $("connectStatus").textContent = "Supabase: " + error.message;
    return null;
  }
}

async function registerSafeId() {
  if (!supabaseClient) return;
  const user = await startAnonymousSession();
  if (!user) return;
  myUserId = user.id;

  const { data: existingUser } = await supabaseClient
    .from("safe_users")
    .select("id,safe_id,display_name")
    .eq("id", myUserId)
    .maybeSingle();

  if (existingUser) {
    mySafeId = existingUser.safe_id;
    localStorage.setItem("safe_route_id", mySafeId);
    if (!myDisplayName && existingUser.display_name) {
      myDisplayName = existingUser.display_name.trim();
      localStorage.setItem(NAME_KEY, myDisplayName);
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
      syncIdentityUI();
      await supabaseClient.from("safe_users").insert({
        id: myUserId,
        safe_id: mySafeId,
        display_name: myDisplayName || null,
        last_seen: new Date().toISOString()
      });
    }
  }

  await supabaseClient
    .from("safe_users")
    .update({
      display_name: myDisplayName || null,
      last_seen: new Date().toISOString()
    })
    .eq("id", myUserId);

  startPresenceHeartbeat();
  subscribeMessages();
  subscribeCalls();
  setupPushSubscription(false);
  loadRecentActivity();

  if (!myDisplayName && !localStorage.getItem(NAME_PROMPTED_KEY)) {
    openNamePromptModal();
  }

  const params = new URLSearchParams(location.search);
  const inviteId = params.get("connect");
  const tabParam = params.get("tab");
  const actionParam = params.get("action");

  if (inviteId && $("friendId")) {
    $("friendId").value = inviteId.trim().toUpperCase();
    await connectToUser();
    if (window.innerWidth <= 950) setMobileTab("comms");
  }

  if (tabParam === "call") {
    openWorkspace("comms");
    activateCommsTab("call");
  }

  // Recover any active call offer sent while the PWA was closed!
  await checkPendingIncomingCalls(actionParam);

  if (actionParam && history.replaceState) {
    const cleanUrl = inviteId
      ? `${location.pathname}?connect=${encodeURIComponent(inviteId)}`
      : location.pathname;
    history.replaceState(null, "", cleanUrl);
  }
}

/* =========================================================
   CONNECT TO USER (DISPLAYS NAME + ID + ONLINE/LAST SEEN)
========================================================= */

if ($("toggleConnectBtn")) {
  $("toggleConnectBtn").onclick = () => {
    $("pairingForm").classList.toggle("hidden");
    if (!$("pairingForm").classList.contains("hidden")) {
      loadRecentActivity();
    }
  };
}

if ($("connectBtn")) $("connectBtn").onclick = connectToUser;

if ($("friendId")) {
  $("friendId").addEventListener("keydown", (e) => {
    if (e.key === "Enter") connectToUser();
  });
}

function updateConnectedPeerHeaders() {
  if (!friend) return;
  const label = formatPeerLabel(friend);
  const seenText = formatLastSeen(friend.last_seen);
  if ($("chatName")) $("chatName").textContent = `${label} • ${seenText}`;
  if ($("connectedLabel")) $("connectedLabel").textContent = `● ${label} (${seenText})`;
}

async function connectToUser() {
  const id = $("friendId").value.trim().toUpperCase();
  if (!id) {
    $("connectStatus").textContent = "Enter a Safe Route ID.";
    return;
  }
  if (id === mySafeId) {
    $("connectStatus").textContent = "You cannot connect to your own ID.";
    return;
  }
  if (!supabaseClient) {
    $("connectStatus").textContent = "Configure Supabase first.";
    return;
  }
  if (!myUserId) {
    const user = await startAnonymousSession();
    if (!user) return;
  }

  $("connectStatus").textContent = "Connecting...";

  const { data, error } = await supabaseClient
    .from("safe_users")
    .select("id,safe_id,display_name,last_seen")
    .eq("safe_id", id)
    .maybeSingle();

  if (error) {
    $("connectStatus").textContent = "Connect error: " + error.message;
    return;
  }
  if (!data) {
    $("connectStatus").textContent = "User not found or not registered.";
    return;
  }

  friend = {
    id: data.id,
    safe_id: data.safe_id,
    display_name: data.display_name || "",
    last_seen: data.last_seen || null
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
  if (msg.seen_at) {
    return { text: "✓✓", seen: true, title: "Seen " + formatSmartTimestamp(msg.seen_at) };
  }
  if (msg.delivered_at) {
    return { text: "✓✓", seen: false, title: "Delivered " + formatSmartTimestamp(msg.delivered_at) };
  }
  return { text: "✓", seen: false, title: "Sent " + formatSmartTimestamp(msg.created_at) };
}

function updateBubbleReceiptDOM(msg) {
  if (!msg?.id || msg.sender_id !== myUserId) return;
  const box = $("messages");
  if (!box) return;
  const bubble = box.querySelector(`[data-message-id="${CSS.escape(msg.id)}"]`);
  if (!bubble) return;
  const ticksEl = bubble.querySelector(".msg-ticks");
  if (!ticksEl) return;

  const info = getReceiptInfo(msg);
  ticksEl.textContent = info.text;
  ticksEl.title = info.title;
  ticksEl.classList.toggle("seen", info.seen);
}

async function markMessageReceipt(msgId, markSeen) {
  if (!supabaseClient || !myUserId || !msgId) return;
  const now = new Date().toISOString();
  const patch = markSeen ? { delivered_at: now, seen_at: now } : { delivered_at: now };

  await supabaseClient
    .from("safe_messages")
    .update(patch)
    .eq("id", msgId)
    .eq("receiver_id", myUserId);
}

async function markConversationSeen(peerId) {
  if (!supabaseClient || !myUserId || !peerId) return;
  const now = new Date().toISOString();

  await supabaseClient
    .from("safe_messages")
    .update({ delivered_at: now })
    .eq("sender_id", peerId)
    .eq("receiver_id", myUserId)
    .is("delivered_at", null);

  await supabaseClient
    .from("safe_messages")
    .update({ seen_at: now })
    .eq("sender_id", peerId)
    .eq("receiver_id", myUserId)
    .is("seen_at", null);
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
  $("message").addEventListener("keydown", (e) => {
    if (e.key === "Enter") sendMessage();
  });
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
    .insert({
      sender_id: myUserId,
      receiver_id: friend.id,
      message_type: "text",
      content: message
    })
    .select()
    .single();

  if (error) {
    input.value = message;
    if ($("connectStatus")) $("connectStatus").textContent = "Send error: " + error.message;
    return;
  }

  if (data) {
    await appendSingleMessage(data, true);
    loadRecentActivity();
  }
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
    const { data, error } = await supabaseClient
      .from("safe_messages")
      .select("*")
      .or(
        `and(sender_id.eq.${myUserId},receiver_id.eq.${friend.id}),and(sender_id.eq.${friend.id},receiver_id.eq.${myUserId})`
      )
      .order("created_at", { ascending: false })
      .limit(60);

    if (error) {
      if ($("connectStatus")) $("connectStatus").textContent = "Message error: " + error.message;
      return;
    }

    const messagesBox = $("messages");
    if (!messagesBox) return;

    const ordered = (data || []).reverse();
    if (!ordered.length) {
      messagesBox.innerHTML = `<div class="muted">No messages yet.</div>`;
      return;
    }

    await Promise.all(
      ordered.map((msg) => {
        if (msg.message_type === "voice" && msg.media_path) {
          return getSignedUrlCached("voice-messages", msg.media_path);
        }
        if (msg.message_type === "file" && msg.media_path) {
          return getSignedUrlCached("shared-files", msg.media_path);
        }
        return null;
      })
    );

    const fragment = document.createDocumentFragment();
    let lastDay = null;
    for (const msg of ordered) {
      const dayLabel = formatDayLabel(msg.created_at);
      if (dayLabel !== lastDay) {
        fragment.appendChild(createDayDivider(dayLabel));
        lastDay = dayLabel;
      }
      fragment.appendChild(await buildMessageElement(msg));
    }

    messagesBox.innerHTML = "";
    messagesBox.appendChild(fragment);

    if (forceBottom || isChatNearBottom()) {
      requestAnimationFrame(() => scrollChatToBottom(false));
    }

    if (document.visibilityState === "visible") {
      markConversationSeen(friend.id);
    }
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
  if (!lastDivider || lastDivider.dataset.dayLabel !== dayLabel) {
    box.appendChild(createDayDivider(dayLabel));
  }

  const wasBottom = forceScroll || isChatNearBottom();
  box.appendChild(await buildMessageElement(message));

  if (wasBottom) requestAnimationFrame(() => scrollChatToBottom(true));
}

async function buildMessageElement(message) {
  const div = document.createElement("div");
  const isMine = message.sender_id === myUserId;
  const isSosText =
    message.message_type === "text" &&
    typeof message.content === "string" &&
    message.content.startsWith("🚨 SOS ALERT");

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
      btn.textContent = "🗺️ Show on Map";
      btn.onclick = () => {
        if (window.innerWidth <= 950) setMobileTab("map");
        setTimeout(() => {
          map.invalidateSize();
          map.setView([message.latitude, message.longitude], 16);
          L.marker([message.latitude, message.longitude])
            .addTo(nearbyLayer)
            .bindPopup(isMine ? "Your shared pin" : `${formatPeerLabel(friend)}'s pin`)
            .openPopup();
        }, 80);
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
      audio.controls = true;
      audio.preload = "metadata";
      audio.style.width = "100%";
      audio.src = signedUrl;
      div.appendChild(audio);
    } else {
      const err = document.createElement("small");
      err.textContent = "⚠️ Voice unavailable";
      div.appendChild(err);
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
        img.src = signedUrl;
        img.alt = message.content || "Shared image";
        img.loading = "lazy";
        img.style.cssText = "max-width:100%;max-height:220px;border-radius:8px;margin-top:6px;display:block;";
        div.appendChild(img);
      } else if (/\.(mp4|webm|mov|m4v)$/i.test(lower)) {
        const vid = document.createElement("video");
        vid.src = signedUrl;
        vid.controls = true;
        vid.preload = "metadata";
        vid.playsInline = true;
        vid.style.cssText = "width:100%;max-height:220px;margin-top:6px;border-radius:8px;";
        div.appendChild(vid);
      } else if (/\.(mp3|wav|ogg|m4a|aac)$/i.test(lower)) {
        const aud = document.createElement("audio");
        aud.src = signedUrl;
        aud.controls = true;
        aud.preload = "metadata";
        aud.style.cssText = "width:100%;margin-top:6px;";
        div.appendChild(aud);
      }

      const dl = document.createElement("a");
      dl.href = signedUrl;
      dl.target = "_blank";
      dl.rel = "noopener";
      dl.textContent = "⬇️ Open / Download";
      dl.style.cssText = "display:inline-block;margin-top:6px;color:inherit;font-size:12px;text-decoration:underline;";
      div.appendChild(dl);
    } else {
      const err = document.createElement("small");
      err.textContent = "⚠️ File unavailable";
      div.appendChild(err);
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
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "safe_messages" },
      async (payload) => {
        const msg = payload.new;
        if (!msg) return;
        if (msg.receiver_id !== myUserId && msg.sender_id !== myUserId) return;

        if (msg.receiver_id === myUserId && msg.sender_id !== myUserId) {
          const viewingSender = friend?.id === msg.sender_id && isChatTabActive() && document.visibilityState === "visible";
          markMessageReceipt(msg.id, viewingSender);

          const sender = await fetchPeerProfile(msg.sender_id, true);
          const senderLabel = formatPeerLabel(sender);
          if (sender) {
            saveRecentFriend(sender.safe_id, sender.display_name, summarizeMessagePreview(msg), msg.created_at);
          }

          if (friend?.id === msg.sender_id) {
            friend.last_seen = new Date().toISOString();
            updateConnectedPeerHeaders();
          }

          const isSos =
            typeof msg.content === "string" && msg.content.startsWith("🚨 SOS ALERT");
          playAlertTone(isSos ? "sos" : "msg");

          notifyWhileTabHidden(senderLabel, summarizeMessagePreview(msg), `msg-${msg.sender_id}`);
        }

        if (
          friend &&
          ((msg.sender_id === friend.id && msg.receiver_id === myUserId) ||
            (msg.sender_id === myUserId && msg.receiver_id === friend.id))
        ) {
          await appendSingleMessage(msg, false);
        }

        loadRecentActivity();
      }
    )
    .on(
      "postgres_changes",
      { event: "UPDATE", schema: "public", table: "safe_messages" },
      (payload) => {
        const updated = payload.new;
        if (!updated || updated.sender_id !== myUserId) return;
        updateBubbleReceiptDOM(updated);
        loadRecentActivity();
      }
    )
    .subscribe();
}

/* =========================================================
   LOCATION SHARE + LIVE TRACKING BROADCAST
========================================================= */

if ($("shareLocation")) {
  $("shareLocation").onclick = async () => {
    if (!friend) return alert("Connect to a user first.");
    if (!myPosition) {
      locate();
      return alert("Please allow GPS and try again.");
    }

    const { data, error } = await supabaseClient
      .from("safe_messages")
      .insert({
        sender_id: myUserId,
        receiver_id: friend.id,
        message_type: "location",
        latitude: myPosition.lat,
        longitude: myPosition.lon
      })
      .select()
      .single();

    if (error) {
      if ($("shareStatus")) $("shareStatus").textContent = error.message;
      return;
    }

    if (data) {
      await appendSingleMessage(data, true);
      loadRecentActivity();
    }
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
      if (friendMarker) {
        friendMarker.setLatLng([lat, lon]);
      } else {
        friendMarker = L.circleMarker([lat, lon], {
          radius: 9,
          color: "#38d399",
          fillColor: "#38d399",
          fillOpacity: 0.9
        })
          .addTo(map)
          .bindPopup(`${label} (Live)`);
      }

      if (myPosition) {
        const km = calculateDistance(myPosition, { lat, lon });
        setStatus(`${label} live: ${formatDistance(km)} away`);
      }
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

        if (liveLocChannel) {
          liveLocChannel.send({
            type: "broadcast",
            event: "pos",
            payload: { sender_id: myUserId, lat, lon }
          });
        }
        if ($("shareStatus")) {
          $("shareStatus").textContent = "🛰️ Live location streaming to " + formatPeerLabel(friend);
        }
      },
      (err) => {
        if ($("shareStatus")) $("shareStatus").textContent = "GPS watch error: " + err.message;
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );

    $("toggleLiveShare").textContent = "⏹ Stop Live Tracking";
  };
}

/* =========================================================
   SOS BEACON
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

    let batteryNote = "";
    try {
      if (navigator.getBattery) {
        const b = await navigator.getBattery();
        batteryNote = `\nBattery: ${Math.round(b.level * 100)}%`;
      }
    } catch {}

    let medicalBlock = "";
    if (prefs.includeMed) {
      const lines = [];
      if (medical.name || myDisplayName) lines.push(`Name: ${medical.name || myDisplayName}`);
      if (medical.blood) lines.push(`Blood Group: ${medical.blood}`);
      if (medical.notes) lines.push(`Notes: ${medical.notes}`);
      if (medical.icePhone) lines.push(`ICE Contact: ${medical.icePhone}`);
      if (lines.length) medicalBlock = "\n\n🩺 Medical ID:\n" + lines.join("\n");
    }

    const senderIdentity = myDisplayName ? `${myDisplayName} (${mySafeId})` : mySafeId;
    const sosText =
      `🚨 SOS ALERT from ${senderIdentity}\n` +
      `Need urgent assistance!\n` +
      `Location: https://www.openstreetmap.org/?mlat=${myPosition.lat}&mlon=${myPosition.lon}` +
      batteryNote +
      medicalBlock;

    const { data, error } = await supabaseClient
      .from("safe_messages")
      .insert({
        sender_id: myUserId,
        receiver_id: friend.id,
        message_type: "text",
        content: sosText
      })
      .select()
      .single();

    if (error) {
      $("sosAlertStatus").textContent = "Failed: " + error.message;
      return;
    }

    await supabaseClient.from("safe_messages").insert({
      sender_id: myUserId,
      receiver_id: friend.id,
      message_type: "location",
      latitude: myPosition.lat,
      longitude: myPosition.lon
    });

    if (data) {
      await appendSingleMessage(data, true);
      loadRecentActivity();
    }
    $("sosAlertStatus").textContent = "✓ Emergency SOS + GPS sent to " + formatPeerLabel(friend);
  };
}

/* =========================================================
   VOICE RECORDING + LIVE TIMER
========================================================= */

function stopRecordTimer() {
  if (recordTimerId) {
    clearInterval(recordTimerId);
    recordTimerId = null;
  }
}

function formatMMSS(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, "0");
  const s = String(sec % 60).padStart(2, "0");
  return `${m}:${s}`;
}

if ($("record")) {
  $("record").onclick = async () => {
    if (!friend) return alert("Connect to a user first.");

    if (recorder && recorder.state === "recording") {
      recorder.stop();
      return;
    }

    try {
      const microphone = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordedChunks = [];
      recorder = new MediaRecorder(microphone);

      recorder.ondataavailable = (event) => {
        if (event.data.size) recordedChunks.push(event.data);
      };

      recorder.onstop = () => {
        stopRecordTimer();
        microphone.getTracks().forEach((t) => t.stop());
        voiceBlob = new Blob(recordedChunks, { type: recorder.mimeType });

        if ($("preview")) {
          $("preview").src = URL.createObjectURL(voiceBlob);
          $("preview").classList.remove("hidden");
        }
        if ($("sendVoice")) $("sendVoice").classList.remove("hidden");
        $("record").textContent = "🎙️ Start recording";
        $("record").classList.remove("recording");
      };

      recorder.start();
      recordSeconds = 0;
      if ($("timer")) $("timer").textContent = "00:00";
      stopRecordTimer();
      recordTimerId = setInterval(() => {
        recordSeconds += 1;
        if ($("timer")) $("timer").textContent = formatMMSS(recordSeconds);
        if (recordSeconds >= 120 && recorder?.state === "recording") recorder.stop();
      }, 1000);

      $("record").textContent = "⏹ Stop recording";
      $("record").classList.add("recording");
    } catch (error) {
      alert(error.message);
    }
  };
}

if ($("sendVoice")) {
  $("sendVoice").onclick = async () => {
    if (!voiceBlob || !friend || !supabaseClient || !myUserId) return;
    const sendBtn = $("sendVoice");
    sendBtn.disabled = true;

    try {
      const mime = voiceBlob.type || "audio/webm";
      const ext = mime.includes("mp4") ? "mp4" : mime.includes("ogg") ? "ogg" : "webm";
      const filename = `${myUserId}/${crypto.randomUUID()}.${ext}`;

      const upload = await supabaseClient.storage
        .from("voice-messages")
        .upload(filename, voiceBlob, { contentType: mime, upsert: false });

      if (upload.error) throw upload.error;

      const { data, error } = await supabaseClient
        .from("safe_messages")
        .insert({
          sender_id: myUserId,
          receiver_id: friend.id,
          message_type: "voice",
          media_path: filename
        })
        .select()
        .single();

      if (error) {
        await supabaseClient.storage.from("voice-messages").remove([filename]);
        throw error;
      }

      voiceBlob = null;
      if ($("preview")) {
        $("preview").classList.add("hidden");
        $("preview").src = "";
      }
      sendBtn.classList.add("hidden");
      if ($("timer")) $("timer").textContent = "00:00";
      if (data) {
        await appendSingleMessage(data, true);
        loadRecentActivity();
      }
    } catch (error) {
      alert("Voice send failed: " + error.message);
    } finally {
      sendBtn.disabled = false;
    }
  };
}

/* =========================================================
   FILE SELECTION + UPLOAD
========================================================= */

let selectedFile = null;

if ($("fileInput")) {
  $("fileInput").addEventListener("change", () => {
    const file = $("fileInput").files?.[0] || null;
    selectedFile = file;

    if (!file) {
      if ($("fileInfo")) $("fileInfo").textContent = "No file selected.";
      if ($("sendFile")) $("sendFile").disabled = true;
      return;
    }

    const sizeMB = (file.size / (1024 * 1024)).toFixed(2);
    if ($("fileInfo")) $("fileInfo").textContent = `${file.name} (${sizeMB} MB)`;
    if ($("fileStatus")) $("fileStatus").textContent = "";
    if ($("sendFile")) $("sendFile").disabled = false;
  });
}

if ($("sendFile")) {
  $("sendFile").onclick = async () => {
    if (fileUploadRunning || !selectedFile) return;
    if (!friend) return alert("Connect to a Safe Route user first.");
    if (!supabaseClient || !myUserId) return alert("Supabase session is not ready.");

    const maxSize = 25 * 1024 * 1024;
    if (selectedFile.size > maxSize) return alert("File is too large. Maximum size is 25 MB.");

    fileUploadRunning = true;
    $("sendFile").disabled = true;
    if ($("fileStatus")) $("fileStatus").textContent = `Uploading ${selectedFile.name}...`;

    try {
      const safeName =
        selectedFile.name
          .normalize("NFKC")
          .replace(/[^a-zA-Z0-9._-]/g, "_")
          .replace(/_+/g, "_")
          .substring(0, 180) || "shared-file";

      const filePath = `${myUserId}/${crypto.randomUUID()}-${safeName}`;

      const upload = await supabaseClient.storage
        .from("shared-files")
        .upload(filePath, selectedFile, {
          contentType: selectedFile.type || "application/octet-stream",
          cacheControl: "3600",
          upsert: false
        });

      if (upload.error) throw new Error("Storage upload failed: " + upload.error.message);

      const { data: msgData, error: msgError } = await supabaseClient
        .from("safe_messages")
        .insert({
          sender_id: myUserId,
          receiver_id: friend.id,
          message_type: "file",
          content: selectedFile.name,
          media_path: filePath
        })
        .select()
        .single();

      if (msgError) {
        await supabaseClient.storage.from("shared-files").remove([filePath]);
        throw new Error(msgError.message);
      }

      if (msgData) {
        await appendSingleMessage(msgData, true);
        loadRecentActivity();
      }

      selectedFile = null;
      if ($("fileInput")) $("fileInput").value = "";
      if ($("fileInfo")) $("fileInfo").textContent = "No file selected.";
      if ($("fileStatus")) $("fileStatus").textContent = "✓ File shared";
    } catch (error) {
      if ($("fileStatus")) $("fileStatus").textContent = "Error: " + error.message;
      if ($("sendFile")) $("sendFile").disabled = false;
    } finally {
      fileUploadRunning = false;
    }
  };
}

/* =========================================================
   WEBRTC VOICE CALL (45s RING + CLOSED-APP CALL RECOVERY)
========================================================= */

function clearCallRingTimer() {
  if (callRingTimeout) {
    clearTimeout(callRingTimeout);
    callRingTimeout = null;
  }
}

function createPeerConnection(targetUserId) {
  const pc = new RTCPeerConnection({
    iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
  });

  localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));

  pc.ontrack = (event) => {
    if ($("remoteAudio")) $("remoteAudio").srcObject = event.streams[0];
  };

  pc.onicecandidate = (event) => {
    if (event.candidate) {
      sendCallSignal({ type: "ice", candidate: event.candidate }, targetUserId);
    }
  };

  pc.onconnectionstatechange = () => {
    if ($("callStatus")) {
      if (pc.connectionState === "connected") {
        callState = "connected";
        clearCallRingTimer();
        stopCallRingLoop();
        $("callStatus").textContent = "🟢 Call connected.";
      } else if (pc.connectionState === "disconnected" || pc.connectionState === "failed") {
        $("callStatus").textContent = "Call disconnected.";
      }
    }
  };

  return pc;
}

function resetCallUI(statusText = "No active call.") {
  clearCallRingTimer();
  stopCallRingLoop();
  callState = "idle";
  if (peer) {
    peer.close();
    peer = null;
  }
  if (localStream) {
    localStream.getTracks().forEach((t) => t.stop());
    localStream = null;
  }
  pendingCallOffer = null;
  pendingIceCandidates = [];
  isMuted = false;

  if ($("remoteAudio")) $("remoteAudio").srcObject = null;
  if ($("incomingCallBox")) $("incomingCallBox").classList.add("hidden");
  if ($("muteCall")) {
    $("muteCall").classList.add("hidden");
    $("muteCall").textContent = "🔇 Mute";
  }
  if ($("callStatus")) $("callStatus").textContent = statusText;
}

async function logMissedCallToPeer(targetUserId, targetPeer) {
  if (!targetUserId || !supabaseClient || !myUserId) return;
  await sendCallSignal({ type: "missed" }, targetUserId);
  const { data } = await supabaseClient
    .from("safe_messages")
    .insert({
      sender_id: myUserId,
      receiver_id: targetUserId,
      message_type: "text",
      content: "📞 Missed voice call"
    })
    .select()
    .single();
  if (data && friend?.id === targetUserId) {
    await appendSingleMessage(data, true);
  }
  addCallLogEntry(targetPeer || friend, "Outgoing (Unanswered)", "↗️");
  loadRecentActivity();
}

async function startCall() {
  if (!friend) return alert("Connect to a user first.");

  try {
    localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    pendingIceCandidates = [];
    callState = "calling";
    peer = createPeerConnection(friend.id);

    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    await sendCallSignal({ type: "offer", sdp: offer.sdp }, friend.id);

    addCallLogEntry(friend, "Outgoing call", "↗️");
    if ($("callStatus")) $("callStatus").textContent = "📞 Calling " + formatPeerLabel(friend) + "...";
    if ($("muteCall")) $("muteCall").classList.remove("hidden");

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
    if ($("callStatus")) $("callStatus").textContent = error.message;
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
      else await sendCallSignal({ type: "hangup" }, targetId);
    }
    resetCallUI("Call ended.");
  };
}

if ($("acceptCall")) {
  $("acceptCall").onclick = async () => {
    if (!pendingCallOffer) return;
    const { sdp, senderId, callerObj } = pendingCallOffer;
    pendingCallOffer = null;
    callState = "connected";
    stopCallRingLoop();
    $("incomingCallBox").classList.add("hidden");

    try {
      localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      peer = createPeerConnection(senderId);

      await peer.setRemoteDescription({ type: "offer", sdp });
      for (const c of pendingIceCandidates) {
        await peer.addIceCandidate(c).catch(() => {});
      }
      pendingIceCandidates = [];

      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      await sendCallSignal({ type: "answer", sdp: answer.sdp }, senderId);

      addCallLogEntry(callerObj || friend, "Incoming (Answered)", "↙️");
      if ($("muteCall")) $("muteCall").classList.remove("hidden");
      if ($("callStatus")) $("callStatus").textContent = "Connecting audio...";
    } catch (error) {
      resetCallUI("Microphone error: " + error.message);
    }
  };
}

if ($("rejectCall")) {
  $("rejectCall").onclick = async () => {
    const senderId = pendingCallOffer?.senderId;
    const callerObj = pendingCallOffer?.callerObj;
    if (senderId) await sendCallSignal({ type: "hangup" }, senderId);
    addCallLogEntry(callerObj || friend, "Declined", "✖️");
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
      if (sigType === "offer") {
        activeOffers.set(row.sender_id, { offerRow: row, candidates: [] });
      } else if (sigType === "ice" && activeOffers.has(row.sender_id)) {
        activeOffers.get(row.sender_id).candidates.push(row.signal.candidate);
      } else if (sigType === "hangup" || sigType === "missed") {
        activeOffers.delete(row.sender_id);
      }
    } else if (row.sender_id === myUserId) {
      if (sigType === "answer" || sigType === "hangup") {
        activeOffers.delete(row.receiver_id);
      }
    }
  }

  if (!activeOffers.size) return;

  const latest = [...activeOffers.values()].pop();
  const senderId = latest.offerRow.sender_id;
  const caller = await fetchPeerProfile(senderId, true);

  pendingCallOffer = {
    sdp: latest.offerRow.signal.sdp,
    senderId,
    callerObj: caller
  };
  pendingIceCandidates = latest.candidates || [];
  callState = "ringing";

  if (caller) {
    friend = {
      id: caller.id,
      safe_id: caller.safe_id,
      display_name: caller.display_name || "",
      last_seen: caller.last_seen || new Date().toISOString()
    };
    saveRecentFriend(friend.safe_id, friend.display_name);
    updateConnectedPeerHeaders();
    $("pairingSummary").classList.remove("hidden");
    $("pairingForm").classList.add("hidden");
    subscribeFriendPresence();
  }

  const callerLabel = formatPeerLabel(caller || friend);
  openWorkspace("comms");
  activateCommsTab("call");

  if ($("incomingCaller")) {
    $("incomingCaller").textContent = `📞 Incoming call from ${callerLabel}`;
  }
  if ($("incomingCallBox")) $("incomingCallBox").classList.remove("hidden");
  if ($("callStatus")) $("callStatus").textContent = `Ringing from ${callerLabel}...`;

  if (autoAction === "answer" && $("acceptCall")) {
    $("acceptCall").click();
  } else if (autoAction === "decline" && $("rejectCall")) {
    $("rejectCall").click();
  } else {
    startCallRingLoop();
  }
}

async function sendCallSignal(signal, receiverId = friend?.id) {
  if (!receiverId || !supabaseClient || !myUserId) return;
  const { error } = await supabaseClient.from("safe_call_signals").insert({
    sender_id: myUserId,
    receiver_id: receiverId,
    signal
  });
  if (error) console.error("CALL SIGNAL ERROR:", error);
}

function subscribeCalls() {
  if (!supabaseClient || !myUserId) return;
  if (callChannel) supabaseClient.removeChannel(callChannel);

  callChannel = supabaseClient
    .channel("safe-calls-" + myUserId + "-" + Date.now())
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "safe_call_signals" },
      async (payload) => {
        const row = payload.new;
        if (!row || row.receiver_id !== myUserId) return;
        if (row.id && handledSignalIds.has(row.id)) return;
        if (row.id) handledSignalIds.add(row.id);
        await handleCallSignal(row.signal, row.sender_id);
      }
    )
    .subscribe();
}

async function handleCallSignal(signal, senderId) {
  if (signal.type === "offer") {
    const caller = await fetchPeerProfile(senderId, true);
    pendingCallOffer = { sdp: signal.sdp, senderId, callerObj: caller };
    pendingIceCandidates = [];
    callState = "ringing";

    if (caller) {
      friend = {
        id: caller.id,
        safe_id: caller.safe_id,
        display_name: caller.display_name || "",
        last_seen: caller.last_seen || new Date().toISOString()
      };
      saveRecentFriend(friend.safe_id, friend.display_name);
      updateConnectedPeerHeaders();
      $("pairingSummary").classList.remove("hidden");
      $("pairingForm").classList.add("hidden");
      subscribeFriendPresence();
    }

    const callerLabel = formatPeerLabel(caller || friend);
    openWorkspace("comms");
    activateCommsTab("call");

    if ($("incomingCaller")) {
      $("incomingCaller").textContent = `📞 Incoming call from ${callerLabel}`;
    }
    if ($("incomingCallBox")) $("incomingCallBox").classList.remove("hidden");
    if ($("callStatus")) $("callStatus").textContent = `Ringing from ${callerLabel}...`;

    startCallRingLoop();
    notifyWhileTabHidden("📞 Incoming Call", `${callerLabel} is calling you`, `call-${senderId}`);
  } else if (signal.type === "answer" && peer) {
    clearCallRingTimer();
    callState = "connected";
    await peer.setRemoteDescription({ type: "answer", sdp: signal.sdp });
    for (const c of pendingIceCandidates) {
      await peer.addIceCandidate(c).catch(() => {});
    }
    pendingIceCandidates = [];
  } else if (signal.type === "ice") {
    if (peer && peer.remoteDescription) {
      await peer.addIceCandidate(signal.candidate).catch(() => {});
    } else {
      pendingIceCandidates.push(signal.candidate);
    }
  } else if (signal.type === "missed") {
    const caller = await fetchPeerProfile(senderId, true);
    const callerLabel = formatPeerLabel(caller || friend);
    triggerHapticAlert("call");
    addCallLogEntry(caller || friend, "Missed call", "📵");
    resetCallUI(`📞 Missed call from ${callerLabel}`);
    notifyWhileTabHidden("📞 Missed Call", `Missed voice call from ${callerLabel}`, `missed-${senderId}`);
  } else if (signal.type === "hangup") {
    resetCallUI("Other user ended the call.");
  }
}

/* =========================================================
   COMMUNICATION SUB-TABS
========================================================= */

function activateCommsTab(tabName) {
  activeCommsSubTab = tabName;
  document.querySelectorAll(".tab").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tabName);
  });
  document.querySelectorAll(".panel").forEach((panel) => {
    panel.classList.toggle("hidden", panel.id !== tabName + "Panel");
  });

  if (tabName === "chat" && friend?.id && document.visibilityState === "visible") {
    markConversationSeen(friend.id);
  }
  if (tabName === "call") {
    renderCallLog();
  }
}

document.querySelectorAll(".tab").forEach((button) => {
  button.onclick = () => activateCommsTab(button.dataset.tab);
});

/* =========================================================
   SMART PLACE SUGGESTIONS + ROUTE ADVISORY (iOS SPINNER)
========================================================= */

let selectedPlace = null;
let suggestTimer = null;
let suggestController = null;
let suggestSeq = 0;
let activeSuggestIndex = -1;
let currentSuggestions = [];

function setSearchLoading(loading) {
  if ($("searchSpinner")) {
    $("searchSpinner").classList.toggle("hidden", !loading);
  }
}

function hideSuggestions() {
  const box = $("searchSuggestions");
  if (!box) return;
  box.classList.add("hidden");
  activeSuggestIndex = -1;
}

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
  const center = myPosition
    ? { lat: myPosition.lat, lng: myPosition.lon }
    : map.getCenter();

  const box = $("searchSuggestions");
  setSearchLoading(true);

  if (box && box.classList.contains("hidden")) {
    box.innerHTML = "";
    const loadingRow = document.createElement("div");
    loadingRow.className = "suggest-state";
    loadingRow.textContent = "Searching relevant places...";
    box.appendChild(loadingRow);
    box.classList.remove("hidden");
  }

  try {
    let places = [];

    try {
      const photonUrl =
        `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}` +
        `&limit=10&lang=en&lat=${center.lat}&lon=${center.lng}`;
      const res = await fetch(photonUrl, { signal: suggestController.signal });
      if (!res.ok) throw new Error("Photon HTTP " + res.status);
      const json = await res.json();

      places = (json.features || [])
        .map((f) => {
          const p = f.properties || {};
          const coords = f.geometry?.coordinates || [];
          const lon = Number(coords[0]);
          const lat = Number(coords[1]);
          const title = p.name || p.street || p.city || p.town || p.village;
          if (!title || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;

          const subParts = [p.street, p.district || p.suburb, p.city || p.town || p.village, p.state, p.country]
            .filter((val, idx, arr) => val && val !== title && arr.indexOf(val) === idx);

          return {
            name: title,
            subtitle: subParts.join(", "),
            fullLabel: [title, ...subParts].join(", "),
            lat,
            lon,
            countrycode: (p.countrycode || "").toUpperCase(),
            icon: getPlaceIcon(p.osm_key, p.osm_value),
            distance: myPosition ? calculateDistance(myPosition, { lat, lon }) : null
          };
        })
        .filter(Boolean);
    } catch (photonErr) {
      if (photonErr.name === "AbortError") throw photonErr;

      const nomUrl =
        `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1` +
        `&countrycodes=in&limit=6&q=${encodeURIComponent(query)}`;
      const res = await fetch(nomUrl, { signal: suggestController.signal });
      if (!res.ok) throw new Error("Search service error (" + res.status + ")");
      const rows = await res.json();

      places = (rows || [])
        .map((r) => {
          const lat = Number(r.lat);
          const lon = Number(r.lon);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
          const parts = (r.display_name || "").split(",").map((s) => s.trim());
          const title = r.name || parts[0];
          const subtitle = parts.slice(1, 5).join(", ");
          return {
            name: title,
            subtitle,
            fullLabel: r.display_name,
            lat,
            lon,
            countrycode: "IN",
            icon: getPlaceIcon(r.category, r.type),
            distance: myPosition ? calculateDistance(myPosition, { lat, lon }) : null
          };
        })
        .filter(Boolean);
    }

    clearTimeout(timerId);
    if (seq !== suggestSeq) return;

    const seen = new Set();
    const filtered = places
      .filter((p) => {
        const key = `${p.name}|${p.subtitle}`.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => {
        const aIn = a.countrycode === "IN" ? 0 : 1;
        const bIn = b.countrycode === "IN" ? 0 : 1;
        if (aIn !== bIn) return aIn - bIn;
        if (a.distance !== null && b.distance !== null) return a.distance - b.distance;
        return 0;
      })
      .slice(0, 6);

    renderSuggestions(filtered, query);
  } catch (err) {
    clearTimeout(timerId);
    if (err.name === "AbortError") {
      if (seq === suggestSeq) renderSuggestionError("Search timed out. Please retry.", query);
      return;
    }
    if (seq === suggestSeq) {
      renderSuggestionError(
        navigator.onLine ? "Could not load suggestions. Try again." : "You are offline.",
        query
      );
    }
  } finally {
    if (seq === suggestSeq) setSearchLoading(false);
  }
}

function renderSuggestions(list, query) {
  const box = $("searchSuggestions");
  if (!box) return;
  box.innerHTML = "";
  currentSuggestions = list;
  activeSuggestIndex = -1;

  if (!list.length) {
    const empty = document.createElement("div");
    empty.className = "suggest-state";
    empty.textContent = `No matching places found for "${query}".`;
    box.appendChild(empty);
    box.classList.remove("hidden");
    return;
  }

  list.forEach((place, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "suggest-item";
    btn.setAttribute("role", "option");

    const left = document.createElement("div");
    left.className = "suggest-left";

    const icon = document.createElement("span");
    icon.className = "suggest-icon";
    icon.textContent = place.icon;

    const text = document.createElement("div");
    text.className = "suggest-text";

    const title = document.createElement("div");
    title.className = "suggest-title";
    title.textContent = place.name;

    const sub = document.createElement("div");
    sub.className = "suggest-sub";
    sub.textContent = place.subtitle || "OpenStreetMap Place";

    text.append(title, sub);
    left.append(icon, text);
    btn.appendChild(left);

    if (place.distance !== null) {
      const dist = document.createElement("span");
      dist.className = "suggest-dist";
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
  box.innerHTML = "";
  currentSuggestions = [];

  const row = document.createElement("div");
  row.className = "suggest-state";

  const msg = document.createElement("span");
  msg.className = "suggest-error";
  msg.textContent = "⚠️ " + message;

  const retry = document.createElement("button");
  retry.type = "button";
  retry.className = "chip-btn";
  retry.textContent = "Retry";
  retry.onclick = () => {
    if (query) fetchPlaceSuggestions(query);
    else hideSuggestions();
  };

  row.append(msg, retry);
  box.appendChild(row);
  box.classList.remove("hidden");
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
  const response = await fetch(
    "https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=in&limit=1&q=" +
      encodeURIComponent(query)
  );
  if (!response.ok) throw new Error("Location lookup failed.");
  const results = await response.json();
  if (!results.length) throw new Error("Place not found. Try choosing a suggestion.");

  return {
    lat: Number(results[0].lat),
    lon: Number(results[0].lon),
    name: results[0].display_name
  };
}

async function planRoute() {
  if (!myPosition) {
    locate();
    setStatus("Waiting for your GPS position...");
    return;
  }

  const destination = $("destination").value.trim();
  if (!destination) {
    renderSuggestionError("Enter a destination name first.", "");
    return;
  }

  hideSuggestions();
  setSearchLoading(true);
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
      altRouteLayer = L.geoJSON(data.routes[1].geometry, {
        style: { color: "#8b9eb7", weight: 4, dashArray: "6 8", opacity: 0.75 }
      }).addTo(map);
    }

    const route = data.routes[0];
    routeLayer = L.geoJSON(route.geometry, {
      style: { color: "#0071e3", weight: 6 }
    }).addTo(map);

    map.fitBounds(routeLayer.getBounds(), { padding: [40, 40] });

    const km = route.distance / 1000;
    const distStr = formatDistance(km);
    const minutes = Math.round(route.duration / 60);
    const timeText =
      minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} hr ${minutes % 60} min`;

    const infoBox = $("routeInfo");
    infoBox.innerHTML = "";
    infoBox.classList.remove("muted");

    const stats = document.createElement("div");
    stats.className = "stats";

    const s1 = document.createElement("div");
    s1.className = "stat";
    s1.innerHTML = `<b>${distStr}</b><span>Distance</span>`;

    const s2 = document.createElement("div");
    s2.className = "stat";
    s2.innerHTML = `<b>${timeText}</b><span>Est. drive time</span>`;

    stats.append(s1, s2);

    const advice = document.createElement("div");
    advice.className = "advice";
    const destLabel = document.createElement("div");
    destLabel.textContent = "Destination: " + place.name;
    destLabel.style.marginBottom = "4px";
    destLabel.style.fontWeight = "600";

    const tip = document.createElement("div");
    tip.textContent =
      (data.routes[1] ? "Alternate dashed route also plotted. " : "") +
      "Tap Hospital, Police or Fuel chips to inspect services near you.";

    advice.append(destLabel, tip);

    const gmaps = document.createElement("a");
    gmaps.className = "gmaps-link";
    gmaps.href = `https://www.google.com/maps/dir/?api=1&origin=${myPosition.lat},${myPosition.lon}&destination=${place.lat},${place.lon}`;
    gmaps.target = "_blank";
    gmaps.rel = "noopener";
    gmaps.textContent = "🗺️ Open Turn-by-Turn in Google Maps";

    infoBox.append(stats, advice, gmaps);

    if ($("routeState")) $("routeState").textContent = "Ready";

    if (window.innerWidth <= 950) {
      showMapToast(`${distStr} • ${timeText} — View Details`, () => openWorkspace("route"));
    } else {
      setSideMode("route");
    }
  } catch (error) {
    const errMsg = error.message || "Could not plan route.";
    $("routeInfo").textContent = errMsg;
    if ($("routeState")) $("routeState").textContent = "Error";
    setStatus("⚠️ " + errMsg);
    renderSuggestionError(errMsg, destination);
  } finally {
    setSearchLoading(false);
  }
}

if ($("route")) $("route").onclick = planRoute;

if ($("clearSearchBtn")) {
  $("clearSearchBtn").onclick = () => {
    $("destination").value = "";
    selectedPlace = null;
    $("clearSearchBtn").classList.add("hidden");
    hideSuggestions();
    $("destination").focus();
  };
}

if ($("destination")) {
  $("destination").addEventListener("input", () => {
    const q = $("destination").value.trim();
    selectedPlace = null;

    if ($("clearSearchBtn")) {
      $("clearSearchBtn").classList.toggle("hidden", !q);
    }

    clearTimeout(suggestTimer);
    if (q.length < 2) {
      if (suggestController) suggestController.abort();
      setSearchLoading(false);
      hideSuggestions();
      return;
    }

    suggestTimer = setTimeout(() => fetchPlaceSuggestions(q), 280);
  });

  $("destination").addEventListener("keydown", (e) => {
    const items = $("searchSuggestions")?.querySelectorAll(".suggest-item") || [];
    if (e.key === "ArrowDown" && items.length) {
      e.preventDefault();
      activeSuggestIndex = (activeSuggestIndex + 1) % items.length;
      items.forEach((el, i) => el.classList.toggle("active", i === activeSuggestIndex));
    } else if (e.key === "ArrowUp" && items.length) {
      e.preventDefault();
      activeSuggestIndex = (activeSuggestIndex - 1 + items.length) % items.length;
      items.forEach((el, i) => el.classList.toggle("active", i === activeSuggestIndex));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (activeSuggestIndex >= 0 && currentSuggestions[activeSuggestIndex]) {
        selectSuggestion(activeSuggestIndex);
      } else {
        planRoute();
      }
    } else if (e.key === "Escape") {
      hideSuggestions();
    }
  });
}

document.addEventListener("click", (e) => {
  if (!e.target.closest(".map-search-wrap")) {
    hideSuggestions();
  }
});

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
  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) *
      Math.cos((b.lat * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

function syncNearbyButtons(activeType) {
  document.querySelectorAll(".nearby button, .nearby-chips button").forEach((b) => {
    b.classList.toggle("active", b.dataset.kind === activeType);
  });
}

async function findNearby(type) {
  if (!myPosition) {
    locate();
    setStatus("Allow GPS first, then select a category.");
    return;
  }

  syncNearbyButtons(type);
  const [icon, name, filter] = nearbyTypes[type];
  const radius = prefs.radius || 3000;
  $("nearbyResults").textContent = `Searching nearby ${name.toLowerCase()}...`;

  const query = `[out:json][timeout:15];
    (
      node(around:${radius},${myPosition.lat},${myPosition.lon})${filter};
      way(around:${radius},${myPosition.lat},${myPosition.lon})${filter};
    );
    out center tags;`;

  try {
    const response = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      body: query
    });
    const data = await response.json();

    nearbyLayer.clearLayers();

    const places = (data.elements || [])
      .map((element) => {
        const lat = element.lat || element.center?.lat;
        const lon = element.lon || element.center?.lon;
        const tags = element.tags || {};
        return {
          lat,
          lon,
          name: tags.name || tags.brand || name,
          distance: calculateDistance(myPosition, { lat, lon })
        };
      })
      .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 12);

    const resultsBox = $("nearbyResults");
    resultsBox.innerHTML = "";

    if (!places.length) {
      resultsBox.textContent = `No ${name.toLowerCase()} found within ${formatDistance(radius / 1000)}.`;
      return;
    }

    places.forEach((place) => {
      const marker = L.marker([place.lat, place.lon]).bindPopup(`${icon} ${place.name}`);
      nearbyLayer.addLayer(marker);

      const row = document.createElement("div");
      row.className = "place";

      const info = document.createElement("div");
      const title = document.createElement("b");
      title.textContent = `${icon} ${place.name}`;
      const dist = document.createElement("small");
      dist.textContent = formatDistance(place.distance);
      info.append(title, dist);

      const actions = document.createElement("div");
      actions.className = "place-actions";

      const showBtn = document.createElement("button");
      showBtn.type = "button";
      showBtn.textContent = "Show";
      showBtn.onclick = () => {
        if (window.innerWidth <= 950) setMobileTab("map");
        setTimeout(() => {
          map.invalidateSize();
          map.setView([place.lat, place.lon], 17);
          marker.openPopup();
        }, 80);
      };

      actions.appendChild(showBtn);
      row.append(info, actions);
      resultsBox.appendChild(row);
    });

    if (window.innerWidth <= 950) {
      showMapToast(`${places.length} ${name}(s) found — View List`, () => openWorkspace("route"));
    } else {
      setSideMode("route");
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
renderRecentActivityUI(getRecentFriends());
renderCallLog();
checkNetworkStatus();
refreshPushUI();
if (prefs.autoLocate) locate();
registerSafeId();
if (prefs.autoUpdate) setTimeout(() => checkForAppUpdate(false), 3000);
