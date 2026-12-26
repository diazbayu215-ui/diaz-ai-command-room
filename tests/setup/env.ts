// Tests must never reach a real provider: drop every credential and endpoint
// that the surrounding shell may define before any module reads the environment.
for (const name of Object.keys(process.env)) {
  if (/^(ANTHROPIC|CLAUDE|GEMINI|GOOGLE|UPSTASH|KV_REST|APP_|SESSION_|DEMO_|DAILY_|MONTHLY_|MODEL_|USAGE_)/.test(name)) {
    delete process.env[name];
  }
}
