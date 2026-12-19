const API_BASE = "https://kormushki-worker.kormushki.workers.dev";
const TOKEN_KEY = "kormushki_token";

function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

function authHeaders(extra = {}) {
  const token = getToken();
  return token ? { ...extra, Authorization: `Bearer ${token}` } : extra;
}

// ---------- Карта ----------
const map = L.map("map").setView([55.7558, 37.6173], 12);

L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: "© OpenStreetMap contributors"
}).addTo(map);

const clusterGroup = L.markerClusterGroup({
  spiderfyOnMaxZoom: true,
  disableClusteringAtZoom: 16,
  maxClusterRadius: 60,
  showCoverageOnHover: false
});
map.addLayer(clusterGroup);

let debounceTimer = null;

async function loadFeeders() {
  const bounds = map.getBounds();
  const params = new URLSearchParams({
    sw_lat: bounds.getSouth(),
    sw_lng: bounds.getWest(),
    ne_lat: bounds.getNorth(),
    ne_lng: bounds.getEast()
  });

  try {
    const res = await fetch(`${API_BASE}/api/feeders?${params}`);
    if (!res.ok) return;
    const data = await res.json();
    renderFeeders(data.feeders || []);
  } catch (err) {
    console.error("loadFeeders error:", err);
  }
}

function renderFeeders(feeders) {
  clusterGroup.clearLayers();
  for (const f of feeders) {
    const marker = L.marker([f.lat, f.lng]);
    marker.bindPopup(`
      <strong>${escapeHtml(f.description || "Без описания")}</strong><br>
      <small>ID: ${f.id}</small>
    `);
    marker.on("click", () => openFeederModal(f.id));
    clusterGroup.addLayer(marker);
  }
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function scheduleLoad() {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(loadFeeders, 300);
}

map.on("moveend", scheduleLoad);
map.on("zoomend", scheduleLoad);
loadFeeders();

// ---------- Аутентификация ----------
const authModal = document.getElementById("auth-modal");
const authStepEmail = document.getElementById("auth-step-email");
const authStepCode = document.getElementById("auth-step-code");
const authError = document.getElementById("auth-error");
const authTitle = document.getElementById("auth-title");
const authInstruction = document.getElementById("auth-instruction");
const authQr = document.getElementById("auth-qr");
const authEmailInput = document.getElementById("auth-email");
const authCodeInput = document.getElementById("auth-code");

let authMode = null;

function showAuthError(msg) {
  authError.textContent = msg;
  authError.classList.remove("hidden");
}

function clearAuthError() {
  authError.classList.add("hidden");
}

function openAuthModal(mode) {
  authMode = mode;
  clearAuthError();
  authModal.classList.remove("hidden");
  authStepEmail.classList.remove("hidden");
  authStepCode.classList.add("hidden");
  authTitle.textContent = mode === "login" ? "Вход" : "Регистрация";
}

function closeAuthModal() {
  authModal.classList.add("hidden");
}

document.getElementById("auth-close").addEventListener("click", closeAuthModal);

document.getElementById("auth-login-btn").addEventListener("click", () => {
  authMode = "login";
  clearAuthError();
  authStepEmail.classList.add("hidden");
  authStepCode.classList.remove("hidden");
  authTitle.textContent = "Вход";
  authInstruction.textContent = "Введите 6-значный код из приложения-аутентификатора.";
  authQr.classList.add("hidden");
});

document.getElementById("auth-register-btn").addEventListener("click", () => {
  authMode = "register";
  clearAuthError();
  authStepEmail.classList.add("hidden");
  authStepCode.classList.remove("hidden");
  authTitle.textContent = "Регистрация";
  authInstruction.textContent = "Отсканируйте QR-код в Google Authenticator, затем введите 6-значный код.";
  authQr.classList.remove("hidden");

  const email = authEmailInput.value.trim().toLowerCase();
  if (!email) {
    showAuthError("Введите email");
    return;
  }

  fetch(`${API_BASE}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email })
  })
    .then(res => res.json().then(data => ({ ok: res.ok, data })))
    .then(({ ok, data }) => {
      if (!ok) {
        showAuthError(data.error || "Ошибка регистрации");
        return;
      }
      renderQr(data.otpauth_url);
    })
    .catch(() => showAuthError("Ошибка сети"));
});

function renderQr(otpauthUrl) {
  authQr.innerHTML = "";
  new QRCode(authQr, {
    text: otpauthUrl,
    width: 220,
    height: 220,
    correctLevel: QRCode.CorrectLevel.M
  });
}

document.getElementById("auth-back-btn").addEventListener("click", () => {
  authStepCode.classList.add("hidden");
  authStepEmail.classList.remove("hidden");
  clearAuthError();
});

document.getElementById("auth-confirm-btn").addEventListener("click", async () => {
  clearAuthError();
  const email = authEmailInput.value.trim().toLowerCase();
  const code = authCodeInput.value.trim();

  if (!email) { showAuthError("Введите email"); return; }
  if (!/^\d{6}$/.test(code)) { showAuthError("Код должен быть 6 цифр"); return; }

  const endpoint = authMode === "register"
    ? `${API_BASE}/api/auth/confirm`
    : `${API_BASE}/api/auth/login`;

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, code })
    });
    const data = await res.json();
    if (!res.ok) {
      showAuthError(data.error || "Ошибка");
      return;
    }
    if (data.token) setToken(data.token);
    closeAuthModal();
    authCodeInput.value = "";
    await refreshProfile();
  } catch {
    showAuthError("Ошибка сети");
  }
});

// ---------- Профиль ----------
const profileModal = document.getElementById("profile-modal");
const profileContent = document.getElementById("profile-content");
const profileStats = document.getElementById("profile-stats");
const profileFeeders = document.getElementById("profile-feeders");
const profileAchievements = document.getElementById("profile-achievements");
const profileFeedersList = document.getElementById("profile-feeders-list");
const profileAchievementsList = document.getElementById("profile-achievements-list");

document.getElementById("profile-close").addEventListener("click", () => {
  profileModal.classList.add("hidden");
});

async function refreshProfile() {
  try {
    const res = await fetch(`${API_BASE}/api/auth/me`, {
      headers: authHeaders()
    });
    if (!res.ok) {
      profileContent.innerHTML = `
        <p>Вы не вошли.</p>
        <button id="profile-login-btn" class="btn-primary">Войти</button>
      `;
      profileStats.classList.add("hidden");
      profileFeeders.classList.add("hidden");
      profileAchievements.classList.add("hidden");
      document.getElementById("profile-login-btn").addEventListener("click", () => {
        profileModal.classList.add("hidden");
        openAuthModal("login");
      });
      return;
    }

    const user = await res.json();
    profileContent.innerHTML = `
      <p>Вы вошли как <strong>${escapeHtml(user.email)}</strong></p>
      <button id="profile-logout-btn" class="btn-secondary" style="margin-top:12px;">Выйти</button>
    `;
    document.getElementById("profile-logout-btn").addEventListener("click", async () => {
      await fetch(`${API_BASE}/api/auth/logout`, {
        method: "POST",
        headers: authHeaders()
      });
      setToken(null);
      await refreshProfile();
    });

    profileStats.classList.remove("hidden");
    profileFeeders.classList.remove("hidden");
    profileAchievements.classList.remove("hidden");

    await Promise.all([
      loadMeStats(),
      loadMeFeeders(),
      loadMeAchievements()
    ]);
  } catch {
    profileContent.innerHTML = "<p>Ошибка сети</p>";
  }
}

async function loadMeStats() {
  try {
    const res = await fetch(`${API_BASE}/api/me/stats`, {
      headers: authHeaders()
    });
    if (!res.ok) return;
    const s = await res.json();
    document.getElementById("stat-total-feedings").textContent = s.total_feedings ?? 0;
    document.getElementById("stat-unique-feeders").textContent = s.unique_feeders ?? 0;
    document.getElementById("stat-created-feeders").textContent = s.created_feeders ?? 0;
    document.getElementById("stat-comments").textContent = s.comments_count ?? 0;
  } catch { /* ignore */ }
}

async function loadMeFeeders() {
  try {
    const res = await fetch(`${API_BASE}/api/me/feeders`, {
      headers: authHeaders()
    });
    if (!res.ok) return;
    const data = await res.json();
    const list = data.feeders || [];
    if (!list.length) {
      profileFeedersList.innerHTML = "<p style='font-size:13px;color:#888;'>Пока нет кормушек.</p>";
      return;
    }
    profileFeedersList.innerHTML = list.map(f => `
      <div class="profile-list-item" data-feeder-id="${f.id}">
        <div class="profile-list-item-title">${escapeHtml(f.description || "Без описания")}</div>
        <div class="profile-list-item-meta">
          ${roleLabel(f.role)} · ${f.last_fed_at ? "заправлена " + formatDateTime(f.last_fed_at) : "нет заправок"}
        </div>
      </div>
    `).join("");

    profileFeedersList.querySelectorAll(".profile-list-item").forEach(el => {
      el.addEventListener("click", () => {
        const id = Number(el.dataset.feederId);
        profileModal.classList.add("hidden");
        openFeederModal(id);
      });
    });
  } catch { /* ignore */ }
}

function roleLabel(role) {
  if (role === "creator") return "создана вами";
  if (role === "feeder") return "вы заправляли";
  if (role === "commenter") return "вы комментировали";
  return "";
}

async function loadMeAchievements() {
  try {
    const res = await fetch(`${API_BASE}/api/me/achievements`, {
      headers: authHeaders()
    });
    if (!res.ok) return;
    const data = await res.json();
    const list = data.achievements || [];
    if (!list.length) {
      profileAchievementsList.innerHTML = "<p style='font-size:13px;color:#888;'>Пока нет достижений.</p>";
      return;
    }
    profileAchievementsList.innerHTML = list.map(a => `
      <div class="profile-list-item">
        <div class="profile-list-item-title">${escapeHtml(a.type)}</div>
        <div class="profile-list-item-meta">${formatDateTime(a.created_at)}</div>
      </div>
    `).join("");
  } catch { /* ignore */ }
}

// ---------- Карточка кормушки ----------
const feederModal = document.getElementById("feeder-modal");
const feederTitle = document.getElementById("feeder-title");
const feederPhoto = document.getElementById("feeder-photo");
const feederDescription = document.getElementById("feeder-description");
const feederTotalFeedings = document.getElementById("feeder-total-feedings");
const feederUniqueFeeders = document.getElementById("feeder-unique-feeders");
const feederLastFed = document.getElementById("feeder-last-fed");
const feederFeedBtn = document.getElementById("feeder-feed-btn");
const feederFeedMsg = document.getElementById("feeder-feed-msg");
const feederComments = document.getElementById("feeder-comments");
const feederCommentInput = document.getElementById("feeder-comment-input");
const feederCommentBtn = document.getElementById("feeder-comment-btn");

let currentFeederId = null;

function openFeederModal(feederId) {
  currentFeederId = feederId;
  feederModal.classList.remove("hidden");
  feederFeedMsg.classList.add("hidden");
  loadFeeder(feederId);
}

function closeFeederModal() {
  feederModal.classList.add("hidden");
  currentFeederId = null;
}

document.getElementById("feeder-close").addEventListener("click", closeFeederModal);

async function loadFeeder(feederId) {
  try {
    const res = await fetch(`${API_BASE}/api/feeders/${feederId}`);
    if (!res.ok) {
      feederTitle.textContent = "Ошибка загрузки";
      return;
    }
    const f = await res.json();

    feederTitle.textContent = f.description || `Кормушка #${f.id}`;
    feederDescription.textContent = f.description || "";

    if (f.photo_url) {
      feederPhoto.innerHTML = `<img src="${escapeHtml(f.photo_url)}" alt="Фото кормушки">`;
      feederPhoto.classList.remove("hidden");
    } else {
      feederPhoto.innerHTML = "";
      feederPhoto.classList.add("hidden");
    }

    feederTotalFeedings.textContent = f.total_feedings ?? 0;
    feederUniqueFeeders.textContent = f.unique_feeders ?? 0;
    feederLastFed.textContent = f.last_fed_at ? formatDateTime(f.last_fed_at) : "—";

    renderComments(f.comments || []);
  } catch {
    feederTitle.textContent = "Ошибка сети";
  }
}

function formatDateTime(str) {
  if (!str) return "—";
  const d = new Date(str.endsWith("Z") ? str : str + "Z");
  if (isNaN(d)) return str;
  return d.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function renderComments(comments) {
  if (!comments.length) {
    feederComments.innerHTML = "<p style='font-size:13px;color:#888;'>Комментариев пока нет.</p>";
    return;
  }
  feederComments.innerHTML = comments.map(c => `
    <div class="comment-item">
      <span class="comment-author">${escapeHtml(c.email)}</span>
      <span class="comment-date">${formatDateTime(c.created_at)}</span>
      <div class="comment-text">${escapeHtml(c.text)}</div>
    </div>
  `).join("");
}

function showFeederMsg(msg) {
  feederFeedMsg.textContent = msg;
  feederFeedMsg.classList.remove("hidden");
}

function handleUnauthorized(actionText) {
  showFeederMsg(`Войдите, чтобы ${actionText}.`);
}

feederFeedBtn.addEventListener("click", async () => {
  if (!currentFeederId) return;
  feederFeedMsg.classList.add("hidden");

  try {
    const res = await fetch(`${API_BASE}/api/feeders/${currentFeederId}/feed`, {
      method: "POST",
      headers: authHeaders()
    });
    const data = await res.json().catch(() => ({}));

    if (res.status === 401) {
      handleUnauthorized("покормить");
      return;
    }
    if (res.status === 429) {
      const minutes = Math.ceil((data.retry_after_seconds || 0) / 60);
      showFeederMsg(`Слишком часто. Повторите через ${minutes} мин.`);
      return;
    }
    if (!res.ok) {
      showFeederMsg(data.error || "Ошибка");
      return;
    }

    await loadFeeder(currentFeederId);
  } catch {
    showFeederMsg("Ошибка сети");
  }
});

feederCommentBtn.addEventListener("click", async () => {
  if (!currentFeederId) return;
  const text = feederCommentInput.value.trim();
  if (!text) return;

  try {
    const res = await fetch(`${API_BASE}/api/feeders/${currentFeederId}/comments`, {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ text })
    });
    const data = await res.json().catch(() => ({}));

    if (res.status === 401) {
      handleUnauthorized("оставить комментарий");
      return;
    }
    if (!res.ok) {
      showFeederMsg(data.error || "Ошибка отправки комментария");
      return;
    }
    feederCommentInput.value = "";
    await loadFeeder(currentFeederId);
  } catch {
    showFeederMsg("Ошибка сети");
  }
});

// ---------- Создание кормушки ----------
const addFeederBtn = document.getElementById("add-feeder-btn");
const createFeederModal = document.getElementById("create-feeder-modal");
const createFeederDescription = document.getElementById("create-feeder-description");
const createFeederSubmit = document.getElementById("create-feeder-submit");
const createFeederCancel = document.getElementById("create-feeder-cancel");
const createFeederError = document.getElementById("create-feeder-error");
const createFeederClose = document.getElementById("create-feeder-close");

let pickingMode = false;
let pickedLatLng = null;
let tempMarker = null;

function setPickingMode(on) {
  pickingMode = on;
  addFeederBtn.classList.toggle("active", on);
  document.getElementById("map").classList.toggle("picking", on);
}

function clearTempMarker() {
  if (tempMarker) {
    map.removeLayer(tempMarker);
    tempMarker = null;
  }
  pickedLatLng = null;
}

function openCreateFeederModal() {
  createFeederError.classList.add("hidden");
  createFeederDescription.value = "";
  createFeederModal.classList.remove("hidden");
}

function closeCreateFeederModal() {
  createFeederModal.classList.add("hidden");
}

function showCreateFeederError(msg) {
  createFeederError.textContent = msg;
  createFeederError.classList.remove("hidden");
}

addFeederBtn.addEventListener("click", () => {
  if (!getToken()) {
    openAuthModal("login");
    return;
  }
  setPickingMode(!pickingMode);
});

map.on("click", (e) => {
  if (!pickingMode) return;
  pickedLatLng = e.latlng;
  if (tempMarker) map.removeLayer(tempMarker);
  tempMarker = L.marker(e.latlng).addTo(map);
  setPickingMode(false);
  openCreateFeederModal();
});

createFeederClose.addEventListener("click", () => {
  closeCreateFeederModal();
  clearTempMarker();
});

createFeederCancel.addEventListener("click", () => {
  closeCreateFeederModal();
  clearTempMarker();
});

createFeederSubmit.addEventListener("click", async () => {
  if (!pickedLatLng) {
    showCreateFeederError("Сначала укажите точку на карте.");
    return;
  }
  const description = createFeederDescription.value.trim();
  if (description.length > 500) {
    showCreateFeederError("Описание слишком длинное (макс. 500 символов).");
    return;
  }

  try {
    const res = await fetch(`${API_BASE}/api/feeders`, {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        lat: pickedLatLng.lat,
        lng: pickedLatLng.lng,
        description
      })
    });
    const data = await res.json().catch(() => ({}));

    if (res.status === 401) {
      showCreateFeederError("Войдите, чтобы добавить кормушку.");
      return;
    }
    if (!res.ok) {
      showCreateFeederError(data.error || "Ошибка создания");
      return;
    }

    closeCreateFeederModal();
    clearTempMarker();
    await loadFeeders();
  } catch {
    showCreateFeederError("Ошибка сети");
  }
});

// ---------- Нижние вкладки ----------
document.querySelectorAll(".nav-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");

    const section = btn.dataset.section;
    if (section === "profile") {
      profileModal.classList.remove("hidden");
      refreshProfile();
    } else {
      profileModal.classList.add("hidden");
    }
  });
});

// ---------- Service worker ----------
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js")
      .catch(err => console.error("SW registration failed:", err));
  });
}