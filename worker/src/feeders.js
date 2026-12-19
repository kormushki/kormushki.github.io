import { requireAuth } from "./auth.js";

const ALLOWED_ORIGIN = "https://kormushki.github.io";
const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Credentials": "true",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization"
};

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", ...corsHeaders }
  });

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
    .prepare("INSERT INTO feeders (created_by, lat, lng, description) VALUES (?, ?, ?, ?)")
    .bind(user.id, lat, lng, description)
    .run();

  return json(
    {
      id: result.meta.last_row_id,
      lat,
      lng,
      description,
      status: "active"
    },
    201
  );
}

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

export async function handleGetFeeder(request, env, feederId) {
  const feeder = await env.DB
    .prepare(
      `SELECT id, created_by, lat, lng, description, photo_url, status,
              created_at, last_fed_at, closed_at
       FROM feeders WHERE id = ?`
    )
    .bind(feederId)
    .first();

  if (!feeder) return json({ error: "not_found" }, 404);

  const stats = await env.DB
    .prepare(
      `SELECT COUNT(*) AS total_feedings,
              COUNT(DISTINCT user_id) AS unique_feeders
       FROM feedings WHERE feeder_id = ?`
    )
    .bind(feederId)
    .first();

  const comments = await env.DB
    .prepare(
      `SELECT c.id, c.user_id, c.text, c.created_at, u.email
       FROM comments c
       JOIN users u ON u.id = c.user_id
       WHERE c.feeder_id = ?
       ORDER BY c.created_at DESC
       LIMIT 20`
    )
    .bind(feederId)
    .all();

  return json({
    ...feeder,
    total_feedings: stats.total_feedings,
    unique_feeders: stats.unique_feeders,
    comments: comments.results
  });
}

export async function handleFeedFeeder(request, env, feederId) {
  const user = await requireAuth(request, env);
  if (!user) return json({ error: "unauthorized" }, 401);

  const feeder = await env.DB
    .prepare("SELECT id, status FROM feeders WHERE id = ?")
    .bind(feederId)
    .first();

  if (!feeder) return json({ error: "not_found" }, 404);
  if (feeder.status !== "active") return json({ error: "feeder_closed" }, 409);

  const last = await env.DB
    .prepare(
      `SELECT created_at FROM feedings
       WHERE feeder_id = ? AND user_id = ?
       ORDER BY created_at DESC LIMIT 1`
    )
    .bind(feederId, user.id)
    .first();

  if (last) {
    const lastTime = new Date(last.created_at + "Z").getTime();
    const sixHours = 6 * 60 * 60 * 1000;
    const elapsed = Date.now() - lastTime;
    if (elapsed < sixHours) {
      const retryAfter = Math.ceil((sixHours - elapsed) / 1000);
      return new Response(
        JSON.stringify({ error: "cooldown", retry_after_seconds: retryAfter }),
        {
          status: 429,
          headers: {
            "content-type": "application/json",
            "retry-after": String(retryAfter),
            ...corsHeaders
          }
        }
      );
    }
  }

  await env.DB
    .prepare("INSERT INTO feedings (feeder_id, user_id) VALUES (?, ?)")
    .bind(feederId, user.id)
    .run();

  await env.DB
    .prepare("UPDATE feeders SET last_fed_at = datetime('now') WHERE id = ?")
    .bind(feederId)
    .run();

  return json({ ok: true }, 201);
}

export async function handleAddComment(request, env, feederId) {
  const user = await requireAuth(request, env);
  if (!user) return json({ error: "unauthorized" }, 401);

  const feeder = await env.DB
    .prepare("SELECT id, status FROM feeders WHERE id = ?")
    .bind(feederId)
    .first();

  if (!feeder) return json({ error: "not_found" }, 404);
  if (feeder.status !== "active") return json({ error: "feeder_closed" }, 409);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const text = (body.text || "").trim();
  if (!text) return json({ error: "empty_text" }, 400);
  if (text.length > 1000) return json({ error: "text_too_long" }, 400);

  const result = await env.DB
    .prepare("INSERT INTO comments (feeder_id, user_id, text) VALUES (?, ?, ?)")
    .bind(feederId, user.id, text)
    .run();

  return json(
    {
      id: result.meta.last_row_id,
      feeder_id: feederId,
      user_id: user.id,
      email: user.email,
      text,
      created_at: new Date().toISOString()
    },
    201
  );
}
