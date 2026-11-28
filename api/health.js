"use strict";

const { resolveAIProvider } = require("../lib/ai-provider.js");

module.exports = function handler(req, res) {
  const provider = resolveAIProvider(req);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.statusCode = 200;
  res.end(JSON.stringify({
    ok: true,
    // Configuration presence is not a live inference or a credit check.
    aiConfigured: provider.configured,
    provider: provider.provider,
    model: provider.model,
    modes: ["food", "label"]
  }));
};
