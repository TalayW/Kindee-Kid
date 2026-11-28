"use strict";

const setting = (env, key) => typeof env[key] === "string" ? env[key].trim() : "";

// Resolve credentials on every invocation. Vercel rotates the OIDC token in the
// request header; caching it at module load can leave a warm Function expired.
// https://vercel.com/docs/ai-gateway/authentication-and-byok/oidc
function resolveAIProvider(req = {}, env = process.env) {
  const provider = setting(env, "AI_PROVIDER") || "openai";
  if (!["openai", "vercel"].includes(provider)) {
    return { provider: null, model: null, endpoint: null, token: "", configured: false, valid: false };
  }
  if (provider === "openai") {
    const token = setting(env, "OPENAI_API_KEY");
    return { provider, model: setting(env, "OPENAI_MODEL") || "gpt-5.4-mini", endpoint: "https://api.openai.com/v1/responses", token, configured: Boolean(token), valid: true };
  }
  // Only trust the platform-injected header inside a Vercel runtime. A local
  // server may instead use the uncommitted token produced by `vercel env pull`.
  const requestToken = env.VERCEL === "1" && typeof req.headers?.["x-vercel-oidc-token"] === "string" ? req.headers["x-vercel-oidc-token"].trim() : "";
  const token = setting(env, "AI_GATEWAY_API_KEY") || requestToken || setting(env, "VERCEL_OIDC_TOKEN");
  return { provider, model: setting(env, "AI_GATEWAY_MODEL") || "openai/gpt-5.4-mini", endpoint: "https://ai-gateway.vercel.sh/v1/responses", token, configured: Boolean(token), valid: true };
}

module.exports = { resolveAIProvider };
