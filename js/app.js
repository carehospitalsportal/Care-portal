/* =========================================================
   T&C LIFELINE (SAFE ROUTE - PHASE 1)
   - Incremental Realtime chat (no full reload per message)
   - Parallel + cached Signed URLs
   - Fixed File picker + #sendFile workflow
   - Live MM:SS voice recording timer (2 min cap)
   - WebRTC Incoming Call prompt, Mute, Hangup sync, ICE queue
   - Live GPS tracking via Supabase Realtime Broadcast
   - Hospital/Pharmacy/Police Nearby + OSRM Alternatives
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
   SAFE ROUTE ID & RECENT CONTACTS
========================================================= */

function generateSafeId() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let result = "SR-";
  for (let i = 0; i < 5; i++) {
    result += chars[Math.floor(Math.random() * chars.length)];
  }
  return result;
}

let mySafeId = localStorage.getItem("safe_route_id");
if (!mySafeId) {
  mySafeId = generateSafeId();
  localStorage.setItem("safe_route_id", mySafeId);
}
if ($("mySafeId")) $("mySafeId").textContent = mySafeId;

function getRecentFriends() {
  try {
    return JSON.parse(localStorage.getItem("safe_route_recent") || "[]");
  } catch {
    return [];
  }
}

function saveRecentFriend(safeId) {
  const list = [safeId, ...getRecentFriends().filter((x) => x !== safeId)].slice(0, 4);
  localStorage.setItem("safe_route_recent", JSON.stringify(list));
  renderRecentFriends();
}

function renderRecentFriends() {
  const box = $("recentFriends");
  if (!box) return;
  const list = getRecentFriends();
  box.innerHTML = "";
  if (!list.length) {
    box.classList.add("hidden");
    return;
  }
  box.classList.remove("hidden");
  list.forEach((id) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "recent-chip";
    btn.textContent = id;
    btn.onclick = () => {
      if ($("friendId")) $("friendId").value = id;
      connectToUser();
    };
    box.appendChild(btn);
  });
}

/* =========================================================
   NAVIGATION (DESKTOP MODES + MOBILE TABS)
========================================================= */

let currentSideMode = "comms";

function setSideMode(mode) {
  currentSideMode = mode;

  document.querySelectorAll(".side-mode").forEach((b) => {
    b.classList.toggle("active", b.dataset.mode === mode);
  });

  document.querySelectorAll(".mode-pane").forEach((pane) => {
    const active = pane.id === "mode-" + mode;
    pane.classList.toggle("active", active);
    pane.classList.toggle("hidden", !active);
  });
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

let messageChannel = null;
let callChannel = null;
let liveLocChannel = null;
let liveWatchId = null;

let peer = null;
let localStream = null;
let pendingCallOffer = null;
let pendingIceCandidates = [];
let isMuted = false;

let recorder = null;
let recordedChunks = [];
let voiceBlob = null;
let recordTimerId = null;
let recordSeconds = 0;

let messageLoadRunning = false;
let fileUploadRunning = false;
const signedUrlCache = new Map();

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
  box.scrollTo({
    top: box.scrollHeight,
    behavior: smooth ? "smooth" : "auto"
  });
}

/* =========================================================
   MAP
========================================================= */

const map = L.map("map").setView([17.385, 78.4867], 12);

L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution:
    '&copy; OpenStreetMap contributors &middot; <a href="https://tastyandcomfort.github.io/T-C/" target="_blank" rel="noopener">T&amp;C</a>'
}).addTo(map);

nearbyLayer = L.layerGroup().addTo(map);

window.addEventListener("resize", () => map.invalidateSize());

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
      color: "#55a5ff",
      fillOpacity: 0.08
    }).addTo(map);
  }

  if (panTo) {
    map.setView([lat, lon], 15);
  }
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

if ($("copyId")) {
  $("copyId").onclick = async () => {
    try {
      await navigator.clipboard.writeText(mySafeId);
      $("copyId").textContent = "✓ Copied";
      setTimeout(() => ($("copyId").textContent = "📋 Copy"), 1500);
    } catch {
      alert("Your Safe Route ID: " + mySafeId);
    }
  };
}

if ($("copyInvite")) {
  $("copyInvite").onclick = async () => {
    const url = `${location.origin}${location.pathname}?connect=${encodeURIComponent(mySafeId)}`;
    try {
      await navigator.clipboard.writeText(url);
      $("copyInvite").textContent = "✓ Link Copied";
      setTimeout(() => ($("copyInvite").textContent = "🔗 Invite"), 1500);
    } catch {
      alert("Share this link:\n" + url);
    }
  };
}

/* =========================================================
   SUPABASE SESSION & REGISTRATION
========================================================= */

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
    console.error("SUPABASE EXCEPTION:", error);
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
    .select("id,safe_id")
    .eq("id", myUserId)
    .maybeSingle();

  if (existingUser) {
    mySafeId = existingUser.safe_id;
    localStorage.setItem("safe_route_id", mySafeId);
    if ($("mySafeId")) $("mySafeId").textContent = mySafeId;
  } else {
    const { error: insertError } = await supabaseClient
      .from("safe_users")
      .insert({ id: myUserId, safe_id: mySafeId, last_seen: new Date().toISOString() });

    if (insertError?.code === "23505") {
      mySafeId = generateSafeId();
      localStorage.setItem("safe_route_id", mySafeId);
      if ($("mySafeId")) $("mySafeId").textContent = mySafeId;
      await supabaseClient
        .from("safe_users")
        .insert({ id: myUserId, safe_id: mySafeId, last_seen: new Date().toISOString() });
    }
  }

  await supabaseClient
    .from("safe_users")
    .update({ last_seen: new Date().toISOString() })
    .eq("id", myUserId);

  subscribeMessages();
  subscribeCalls();

  // Auto-connect from ?connect=SR-XXXXX invite link
  const params = new URLSearchParams(location.search);
  const inviteId = params.get("connect");
  if (inviteId && $("friendId")) {
    $("friendId").value = inviteId.trim().toUpperCase();
    await connectToUser();
  }
}

/* =========================================================
   CONNECT TO USER (COLLAPSIBLE PAIRING)
========================================================= */

if ($("toggleConnectBtn")) {
  $("toggleConnectBtn").onclick = () => {
    $("pairingForm").classList.toggle("hidden");
  };
}

if ($("connectBtn")) $("connectBtn").onclick = connectToUser;

if ($("friendId")) {
  $("friendId").addEventListener("keydown", (e) => {
    if (e.key === "Enter") connectToUser();
  });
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
    .select("id,safe_id")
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

  friend = { id: data.id, safe_id: data.safe_id };
  saveRecentFriend(friend.safe_id);

  if ($("chatName")) $("chatName").textContent = "Connected to " + friend.safe_id;
  if ($("connectedLabel")) $("connectedLabel").textContent = "● Connected: " + friend.safe_id;
  $("pairingSummary").classList.remove("hidden");
  $("pairingForm").classList.add("hidden");
  $("connectStatus").textContent = "";

  subscribeLiveLocation();
  await loadMessages(true);
}

/* =========================================================
   SIGNED URL CACHE
========================================================= */

async function getSignedUrlCached(bucket, path) {
  if (!path || !supabaseClient) return null;
  const key = `${bucket}:${path}`;
  const cached = signedUrlCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.url;
  }
  const { data, error } = await supabaseClient.storage.from(bucket).createSignedUrl(path, 3600);
  if (error || !data?.signedUrl) return null;
  signedUrlCache.set(key, { url: data.signedUrl, expiresAt: Date.now() + 50 * 60 * 1000 });
  return data.signedUrl;
}

/* =========================================================
   SEND & LOAD MESSAGES (INCREMENTAL)
========================================================= */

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

  if (data) await appendSingleMessage(data, true);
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

    // Resolve all media signed URLs in parallel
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
    for (const msg of ordered) {
      const node = await buildMessageElement(msg);
      fragment.appendChild(node);
    }

    messagesBox.innerHTML = "";
    messagesBox.appendChild(fragment);

    if (forceBottom || isChatNearBottom()) {
      requestAnimationFrame(() => scrollChatToBottom(false));
    }
  } finally {
    messageLoadRunning = false;
  }
}

async function appendSingleMessage(message, forceScroll = false) {
  const box = $("messages");
  if (!box) return;

  if (message.id && box.querySelector(`[data-message-id="${CSS.escape(message.id)}"]`)) {
    return;
  }

  const placeholder = box.querySelector(".muted");
  if (placeholder && box.children.length === 1) {
    box.innerHTML = "";
  }

  const wasBottom = forceScroll || isChatNearBottom();
  const node = await buildMessageElement(message);
  box.appendChild(node);

  if (wasBottom) {
    requestAnimationFrame(() => scrollChatToBottom(true));
  }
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
            .bindPopup(isMine ? "Your shared pin" : `${friend?.safe_id || "Friend"}'s pin`)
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
      dl.style.cssText = "display:inline-block;margin-top:6px;color:#fff;font-size:12px;text-decoration:underline;";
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

  const time = document.createElement("time");
  const date = new Date(message.created_at || Date.now());
  time.textContent = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  div.appendChild(time);

  return div;
}

/* =========================================================
   REALTIME SUBSCRIPTION (MESSAGES)
========================================================= */

function subscribeMessages() {
  if (!supabaseClient || !myUserId) return;

  if (messageChannel) {
    supabaseClient.removeChannel(messageChannel);
  }

  messageChannel = supabaseClient
    .channel("messages-" + myUserId)
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "safe_messages" },
      async (payload) => {
        const msg = payload.new;
        if (!msg) return;
        if (msg.receiver_id !== myUserId && msg.sender_id !== myUserId) return;

        if (
          friend &&
          ((msg.sender_id === friend.id && msg.receiver_id === myUserId) ||
            (msg.sender_id === myUserId && msg.receiver_id === friend.id))
        ) {
          await appendSingleMessage(msg, false);
        }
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

    if (data) await appendSingleMessage(data, true);
    if ($("shareStatus")) $("shareStatus").textContent = "✓ Location pin sent in chat.";
  };
}

function subscribeLiveLocation() {
  if (!supabaseClient || !myUserId || !friend) return;
  if (liveLocChannel) {
    supabaseClient.removeChannel(liveLocChannel);
  }

  const pairKey = [myUserId, friend.id].sort().join("_");
  liveLocChannel = supabaseClient.channel("live-loc-" + pairKey);

  liveLocChannel
    .on("broadcast", { event: "pos" }, ({ payload }) => {
      if (!payload || payload.sender_id === myUserId) return;
      const { lat, lon } = payload;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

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
          .bindPopup(`${friend.safe_id} (Live)`);
      }

      if (myPosition) {
        const km = calculateDistance(myPosition, { lat, lon });
        const distLabel = km < 1 ? `${Math.round(km * 1000)} m away` : `${km.toFixed(1)} km away`;
        setStatus(`${friend.safe_id} live: ${distLabel}`);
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
          $("shareStatus").textContent = "🛰️ Live location streaming to " + friend.safe_id;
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

    const sosText =
      `🚨 SOS ALERT from ${mySafeId}\n` +
      `Need urgent assistance!\n` +
      `Location: https://www.openstreetmap.org/?mlat=${myPosition.lat}&mlon=${myPosition.lon}` +
      batteryNote;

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

    if (data) await appendSingleMessage(data, true);
    $("sosAlertStatus").textContent = "✓ Emergency SOS + GPS sent to " + friend.safe_id;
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
        if (recordSeconds >= 120 && recorder?.state === "recording") {
          recorder.stop();
        }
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
      if (data) await appendSingleMessage(data, true);
    } catch (error) {
      alert("Voice send failed: " + error.message);
    } finally {
      sendBtn.disabled = false;
    }
  };
}

/* =========================================================
   FILE SELECTION + UPLOAD (#fileInput -> #fileInfo -> #sendFile)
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
    if (selectedFile.size > maxSize) {
      return alert("File is too large. Maximum size is 25 MB.");
    }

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

      if (msgData) await appendSingleMessage(msgData, true);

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
   WEBRTC VOICE CALL (ACCEPT/DECLINE, MUTE, HANGUP SYNC)
========================================================= */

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
      if (pc.connectionState === "connected") $("callStatus").textContent = "🟢 Call connected.";
      else if (pc.connectionState === "disconnected" || pc.connectionState === "failed") {
        $("callStatus").textContent = "Call disconnected.";
      }
    }
  };

  return pc;
}

function resetCallUI(statusText = "No active call.") {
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

async function startCall() {
  if (!friend) return alert("Connect to a user first.");

  try {
    localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    pendingIceCandidates = [];
    peer = createPeerConnection(friend.id);

    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    await sendCallSignal({ type: "offer", sdp: offer.sdp }, friend.id);

    if ($("callStatus")) $("callStatus").textContent = "📞 Calling " + friend.safe_id + "...";
    if ($("muteCall")) $("muteCall").classList.remove("hidden");
  } catch (error) {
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
    if (friend?.id) {
      await sendCallSignal({ type: "hangup" }, friend.id);
    }
    resetCallUI("Call ended.");
  };
}

if ($("acceptCall")) {
  $("acceptCall").onclick = async () => {
    if (!pendingCallOffer) return;
    const { sdp, senderId } = pendingCallOffer;
    pendingCallOffer = null;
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
    if (senderId) {
      await sendCallSignal({ type: "hangup" }, senderId);
    }
    resetCallUI("Call declined.");
  };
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
        await handleCallSignal(row.signal, row.sender_id);
      }
    )
    .subscribe();
}

async function handleCallSignal(signal, senderId) {
  if (signal.type === "offer") {
    pendingCallOffer = { sdp: signal.sdp, senderId };
    pendingIceCandidates = [];

    if (!friend || friend.id !== senderId) {
      const { data } = await supabaseClient
        .from("safe_users")
        .select("id,safe_id")
        .eq("id", senderId)
        .maybeSingle();
      if (data) friend = data;
    }

    // Bring Call tab into focus so user sees Accept/Decline
    openWorkspace("comms");
    activateCommsTab("call");

    if ($("incomingCaller")) {
      $("incomingCaller").textContent = `📞 Incoming call from ${friend?.safe_id || "Safe User"}`;
    }
    if ($("incomingCallBox")) $("incomingCallBox").classList.remove("hidden");
    if ($("callStatus")) $("callStatus").textContent = "Ringing...";
  } else if (signal.type === "answer" && peer) {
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
  } else if (signal.type === "hangup") {
    resetCallUI("Other user ended the call.");
  }
}

/* =========================================================
   COMMUNICATION SUB-TABS
========================================================= */

function activateCommsTab(tabName) {
  document.querySelectorAll(".tab").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tabName);
  });
  document.querySelectorAll(".panel").forEach((panel) => {
    panel.classList.toggle("hidden", panel.id !== tabName + "Panel");
  });
}

document.querySelectorAll(".tab").forEach((button) => {
  button.onclick = () => activateCommsTab(button.dataset.tab);
});

/* =========================================================
   ROUTE ADVISORY (OSRM + ALTERNATIVES)
========================================================= */

async function geocode(query) {
  const response = await fetch(
    "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=" +
      encodeURIComponent(query)
  );
  const results = await response.json();
  if (!results.length) throw new Error("Destination not found.");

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
  if (!destination) return;

  if ($("routeState")) $("routeState").textContent = "Planning...";

  try {
    const place = await geocode(destination);
    const url = `https://router.project-osrm.org/route/v1/driving/${myPosition.lon},${myPosition.lat};${place.lon},${place.lat}?overview=full&geometries=geojson&alternatives=true`;
    const response = await fetch(url);
    const data = await response.json();

    if (!data.routes?.length) throw new Error("Route not found.");

    if (routeLayer) map.removeLayer(routeLayer);
    if (altRouteLayer) map.removeLayer(altRouteLayer);

    if (data.routes[1]) {
      altRouteLayer = L.geoJSON(data.routes[1].geometry, {
        style: { color: "#8b9eb7", weight: 4, dashArray: "6 8", opacity: 0.75 }
      }).addTo(map);
    }

    const route = data.routes[0];
    routeLayer = L.geoJSON(route.geometry, {
      style: { color: "#55a5ff", weight: 6 }
    }).addTo(map);

    map.fitBounds(routeLayer.getBounds(), { padding: [40, 40] });

    const km = route.distance / 1000;
    const minutes = Math.round(route.duration / 60);
    const timeText =
      minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} hr ${minutes % 60} min`;

    // Safe DOM construction for Route Info
    const infoBox = $("routeInfo");
    infoBox.innerHTML = "";
    infoBox.classList.remove("muted");

    const stats = document.createElement("div");
    stats.className = "stats";

    const s1 = document.createElement("div");
    s1.className = "stat";
    s1.innerHTML = `<b>${km.toFixed(1)} km</b><span>Distance</span>`;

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
      showMapToast(`${km.toFixed(1)} km • ${timeText} — View Details`, () => openWorkspace("route"));
    } else {
      setSideMode("route");
    }
  } catch (error) {
    $("routeInfo").textContent = error.message;
    if ($("routeState")) $("routeState").textContent = "Error";
  }
}

if ($("route")) $("route").onclick = planRoute;
if ($("destination")) {
  $("destination").addEventListener("keydown", (e) => {
    if (e.key === "Enter") planRoute();
  });
}

/* =========================================================
   NEARBY SERVICES (HOSPITAL, PHARMACY, POLICE, METRO, BUS, FUEL, ATM)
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
  $("nearbyResults").textContent = `Searching nearby ${name.toLowerCase()}...`;

  const query = `[out:json][timeout:15];
    (
      node(around:3000,${myPosition.lat},${myPosition.lon})${filter};
      way(around:3000,${myPosition.lat},${myPosition.lon})${filter};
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
      resultsBox.textContent = `No ${name.toLowerCase()} found within 3 km.`;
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
      dist.textContent =
        place.distance < 1
          ? `${Math.round(place.distance * 1000)} m`
          : `${place.distance.toFixed(1)} km`;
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

renderRecentFriends();
locate();
registerSafeId();
