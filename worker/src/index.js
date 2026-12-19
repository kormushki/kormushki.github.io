export default {
  async fetch(request, env, ctx) {
    const result = await env.DB.prepare("SELECT COUNT(*) as count FROM users").first();
    return Response.json({ 
      status: "ok", 
      userCount: result.count 
    });
  }
};