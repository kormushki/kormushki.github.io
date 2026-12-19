import { requireAuth } from "./auth.js";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" }
  });

// ---------- POST /api/feeders — создать кормушку ----------
export async function handleCreateFeeder(request, env) {
  const user = await requireAuth(request, env);
  if (!user) return json({ error: "unauthorized" }, 401);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const lat = Number(body.lat);
  const lng = Number(body.lng);
  const description = (body.description || "").trim();

  // Валидация координат
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return json({ error: "invalid_coordinates" }, 400);
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return json({ error: "coordinates_out_of_range" }, 400);
  }
  if (description.length > 500) {
    return json({ error: "description_too_long" }, 400);
  }

  const result = await env.DB
    .prepare(
      "INSERT INTO feeders (created_by, lat, lng, description) VALUES (?, ?, ?, ?)"
    )
    .bind(user.id, lat, lng, description)
    .run();

  const feederId = result.meta.last_row_id;

  return json(
    {
      id: feederId,
      lat,
      lng,
      description,
      status: "active"
    },
    201
  );
}

// ---------- GET /api/feeders — выборка по bbox ----------
// Параметры: sw_lat, sw_lng, ne_lat, ne_lng (юго-западный и северо-восточный углы)
export async function handleListFeeders(request, env) {
  const url = new URL(request.url);
  const swLat = Number(url.searchParams.get("sw_lat"));
  const swLng = Number(url.searchParams.get("sw_lng"));
  const neLat = Number(url.searchParams.get("ne_lat"));
  const neLng = Number(url.searchParams.get("ne_lng"));

  if (
    !Number.isFinite(swLat) || !Number.isFinite(swLng) ||
    !Number.isFinite(neLat) || !Number.isFinite(neLng)
  ) {
    return json({ error: "invalid_bbox" }, 400);
  }

  // Ограничиваем размер области, чтобы не выгрузить всю базу
  if (Math.abs(neLat - swLat) > 5 || Math.abs(neLng - swLng) > 5) {
    return json({ error: "bbox_too_large" }, 400);
  }

  const rows = await env.DB
    .prepare(
      `SELECT id, lat, lng, description, photo_url, status, created_at, last_fed_at
       FROM feeders
       WHERE status = 'active'
         AND lat BETWEEN ? AND ?
         AND lng BETWEEN ? AND ?
       LIMIT 500`
    )
    .bind(swLat, neLat, swLng, neLng)
    .all();

  return json({ feeders: rows.results });
}
