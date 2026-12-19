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

// GET /api/me/stats
export async function handleMeStats(request, env) {
  const user = await requireAuth(request, env);
  if (!user) return json({ error: "unauthorized" }, 401);

  const feedings = await env.DB
    .prepare("SELECT COUNT(*) AS count FROM feedings WHERE user_id = ?")
    .bind(user.id)
    .first();

  const uniqueFeeders = await env.DB
    .prepare("SELECT COUNT(DISTINCT feeder_id) AS count FROM feedings WHERE user_id = ?")
    .bind(user.id)
    .first();

  const createdFeeders = await env.DB
    .prepare("SELECT COUNT(*) AS count FROM feeders WHERE created_by = ?")
    .bind(user.id)
    .first();

  const comments = await env.DB
    .prepare("SELECT COUNT(*) AS count FROM comments WHERE user_id = ?")
    .bind(user.id)
    .first();

  return json({
    total_feedings: feedings.count,
    unique_feeders: uniqueFeeders.count,
    created_feeders: createdFeeders.count,
    comments_count: comments.count
  });
}

// GET /api/me/feeders
export async function handleMeFeeders(request, env) {
  const user = await requireAuth(request, env);
  if (!user) return json({ error: "unauthorized" }, 401);

  // Кормушки, где пользователь создатель, заправлял или комментировал
  const rows = await env.DB
    .prepare(
      `SELECT f.id, f.description, f.lat, f.lng, f.status, f.last_fed_at,
              MAX(
                CASE
                  WHEN f.created_by = ? THEN 'creator'
                  WHEN feed.user_id IS NOT NULL THEN 'feeder'
                  WHEN com.user_id IS NOT NULL THEN 'commenter'
                  ELSE 'other'
                END
              ) AS role,
              MAX(
                COALESCE(feed.last_feed, com.last_comment, f.created_at)
              ) AS last_interaction_at
       FROM feeders f
       LEFT JOIN (
         SELECT feeder_id, user_id, MAX(created_at) AS last_feed
         FROM feedings
         WHERE user_id = ?
         GROUP BY feeder_id, user_id
       ) feed ON feed.feeder_id = f.id
       LEFT JOIN (
         SELECT feeder_id, user_id, MAX(created_at) AS last_comment
         FROM comments
         WHERE user_id = ?
         GROUP BY feeder_id, user_id
       ) com ON com.feeder_id = f.id
       WHERE f.created_by = ?
          OR feed.user_id IS NOT NULL
          OR com.user_id IS NOT NULL
       GROUP BY f.id
       ORDER BY last_interaction_at DESC
       LIMIT 200`
    )
    .bind(user.id, user.id, user.id, user.id)
    .all();

  return json({ feeders: rows.results });
}

// GET /api/me/achievements
export async function handleMeAchievements(request, env) {
  const user = await requireAuth(request, env);
  if (!user) return json({ error: "unauthorized" }, 401);

  const rows = await env.DB
    .prepare(
      `SELECT id, type, metadata, created_at
       FROM achievements
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 100`
    )
    .bind(user.id)
    .all();

  return json({ achievements: rows.results });
}
