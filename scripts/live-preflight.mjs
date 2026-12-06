import "dotenv/config";
/** @param {Record<string,string|undefined>} env @param {string} profile */
export function preflight(env = process.env, profile = "web-demo") {
  const checks = {
    serverApiKey: Boolean(env.LLM_API_KEY),
    realtimeModel: Boolean(env.VOICE_REALTIME_MODEL),
    liveBrowserVoice: env.VOICE_MODE === "live",
    secureBrowserOrigin: (() => {
      try {
        const u = new URL(env.APP_BASE_URL);
        return (
          u.protocol === "https:" ||
          ["127.0.0.1", "localhost"].includes(u.hostname)
        );
      } catch {
        return false;
      }
    })(),
  };
  if (profile === "vs01-live")
    Object.assign(checks, {
      allLiveMode: env.MODE === "live",
      extractionModel: Boolean(env.LLM_MODEL),
      scanner: Boolean(env.CLAMSCAN_PATH),
      emailKey: Boolean(env.EMAIL_API_KEY),
      emailWebhookSecret: Boolean(env.EMAIL_WEBHOOK_SECRET),
      verifiedSender: Boolean(env.EMAIL_FROM),
      exactEmailAllowlist: Boolean(env.TEST_EMAIL_ALLOWLIST),
      httpsInvitations: env.APP_BASE_URL?.startsWith("https://") === true,
    });
  return {
    profile,
    status: Object.values(checks).every(Boolean)
      ? "READY_FOR_OPERATOR_SMOKE"
      : "BLOCKED",
    checks,
    observedAt: new Date().toISOString(),
    evidence:
      "Configuration presence only. No call, extraction or email has been performed.",
    originalPstnGate:
      "Outside the explicitly approved web-demo transport; not a physical-ring pass.",
  };
}
if (process.argv[1]?.endsWith("live-preflight.mjs")) {
  const result = preflight(
    process.env,
    process.argv.includes("--vs01-live") ? "vs01-live" : "web-demo",
  );
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.status === "BLOCKED" ? 2 : 0;
}
