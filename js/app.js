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
  return token
    ? { ...extra, Authorization: `Bearer ${token}` }
    : extra;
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
    marker.on("click", () => console.log("feeder clicked:", f.id));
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
  QRCode.toDataURL(otpauthUrl, { width: 220, margin: 1 })
    .then(url => {
      const img = document.createElement("img");
      img.src = url;
      img.alt = "QR-код для Google Authenticator";
      authQr.appendChild(img);
    })
    .catch(() => showAuthError("Не удалось сгенерировать QR"));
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
const profileScreen = document.getElementById("profile-screen");
const profileContent = document.getElementById("profile-content");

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
      document.getElementById("profile-login-btn").addEventListener("click", () => openAuthModal("login"));
      return;
    }
    const user = await res.json();
    profileContent.innerHTML = `
      <p>Вы вошли как <strong>${escapeHtml(user.email)}</strong></p>
      <button id="profile-logout-btn" class="btn-secondary">Выйти</button>
    `;
    document.getElementById("profile-logout-btn").addEventListener("click", async () => {
      await fetch(`${API_BASE}/api/auth/logout`, {
        method: "POST",
        headers: authHeaders()
      });
      setToken(null);
      await refreshProfile();
    });
  } catch {
    profileContent.innerHTML = "<p>Ошибка сети</p>";
  }
}

// ---------- Нижние вкладки ----------
document.querySelectorAll(".nav-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");

    const section = btn.dataset.section;
    if (section === "profile") {
      profileScreen.classList.remove("hidden");
      refreshProfile();
    } else {
      profileScreen.classList.add("hidden");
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
