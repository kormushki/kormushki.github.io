const API_BASE = "https://kormushki-worker.kormushki.workers.dev";

// ---------- Карта ----------
const map = L.map("map").setView([55.7558, 37.6173], 12);

L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: "© OpenStreetMap contributors"
}).addTo(map);

// Кластеризация: на зуме 16+ кластеры отключаются, показываются отдельные точки
const clusterGroup = L.markerClusterGroup({
  spiderfyOnMaxZoom: true,
  disableClusteringAtZoom: 16,
  maxClusterRadius: 60,
  showCoverageOnHover: false
});

map.addLayer(clusterGroup);

// ---------- Загрузка кормушек по bbox ----------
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
    if (!res.ok) {
      console.error("loadFeeders failed:", res.status);
      return;
    }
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
    // Клик по точке — заглушка, на следующем этапе откроем карточку
    marker.on("click", () => {
      console.log("feeder clicked:", f.id);
    });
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

// Загружаем при перемещении/зуме с дебаунсом
function scheduleLoad() {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(loadFeeders, 300);
}

map.on("moveend", scheduleLoad);
map.on("zoomend", scheduleLoad);

// Первая загрузка
loadFeeders();

// ---------- Service worker ----------
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js")
      .catch(err => console.error("SW registration failed:", err));
  });
}

// ---------- Нижние вкладки ----------
document.querySelectorAll(".nav-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
  });
});
