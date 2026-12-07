/** Validate the hosted demo before any migration, seed or child process starts. */
/** @param {Record<string, string | undefined>} env */
export function railwayConfig(env = process.env) {
  if (env.DEPLOYMENT_TARGET !== "railway-demo")
    throw new Error("DEPLOYMENT_TARGET must be railway-demo.");
  if (!env.APP_BASE_URL) throw new Error("APP_BASE_URL is required.");
  const origin = new URL(env.APP_BASE_URL);
  if (origin.protocol !== "https:" || origin.username || origin.password ||
      origin.pathname !== "/" || origin.search || origin.hash)
    throw new Error("APP_BASE_URL must be the public HTTPS origin without a path.");
  const database = new URL(env.DATABASE_URL ?? "");
  if (!["postgres:", "postgresql:"].includes(database.protocol))
    throw new Error("DATABASE_URL must reference PostgreSQL.");
  if ((database.hostname.endsWith(".pooler.supabase.com") || database.hostname.endsWith(".supabase.co")) &&
      env.DATABASE_PROVIDER !== "supabase")
    throw new Error("Set DATABASE_PROVIDER=supabase to enable the dedicated-project API lockdown.");
  if (env.DATABASE_PROVIDER === "supabase") {
    if (env.SUPABASE_DEDICATED_DEMO !== "1")
      throw new Error("Use a dedicated Supabase demo project and set SUPABASE_DEDICATED_DEMO=1.");
    for (const raw of [env.DATABASE_URL, env.DIRECT_URL || env.DATABASE_URL]) {
      const url = new URL(raw);
      if (!["postgres:", "postgresql:"].includes(url.protocol) ||
          !(url.hostname.endsWith(".pooler.supabase.com") || /^db\.[a-z0-9-]+\.supabase\.co$/.test(url.hostname)) ||
          url.port !== "5432" || url.pathname !== "/postgres" ||
          url.searchParams.get("sslmode") !== "verify-full")
        throw new Error("Supabase requires a session-mode/direct port 5432 postgres URL with sslmode=verify-full; transaction mode is unsupported.");
    }
    const a = new URL(env.DATABASE_URL), b = new URL(env.DIRECT_URL || env.DATABASE_URL);
    if (a.hostname !== b.hostname || a.username !== b.username)
      throw new Error("For this demo use the same Supabase session endpoint and owner for runtime and migrations.");
  } else if (env.DATABASE_PROVIDER && env.DATABASE_PROVIDER !== "postgres") {
    throw new Error("DATABASE_PROVIDER must be supabase or postgres.");
  }
  const secretNames = ["SESSION_SECRET", "OTP_SECRET"];
  const values = secretNames.map(name => env[name]);
  if (values.some(value => !value || value.length < 32) || new Set(values).size !== values.length)
    throw new Error("Configure separate signing secrets of at least 32 characters: " + secretNames.join(", "));
  if (typeof env.ADMIN_PASSWORD !== "string" || typeof env.ANALYST_PASSWORD !== "string")
    throw new Error("Set ADMIN_PASSWORD and ANALYST_PASSWORD in the environment.");
  if (!["replay", "live"].includes(env.MODE ?? "replay") ||
      !["replay", "live"].includes(env.VOICE_MODE ?? "replay"))
    throw new Error("MODE and VOICE_MODE must be replay or live.");
  if (env.MODE === "live" && (!env.LLM_API_KEY || !env.LLM_MODEL))
    throw new Error("Live document mode requires LLM_API_KEY and LLM_MODEL.");
  if (env.VOICE_MODE === "live" && (!env.LLM_API_KEY || !env.VOICE_REALTIME_MODEL))
    throw new Error("Live browser audio requires LLM_API_KEY and VOICE_REALTIME_MODEL.");
  if (env.RAILWAY_VOLUME_MOUNT_PATH !== "/data" || env.STORAGE_ROOT !== "/data/private" ||
      env.REPLAY_EXTRACTION_DIR !== "/data/replay/extraction" || env.REPLAY_CAM_DIR !== "/data/replay/cam" ||
      env.WORKER_HEARTBEAT_PATH !== "/tmp/creditos-worker-heartbeat.json")
    throw new Error("Attach the Railway volume at /data and retain the image's private storage/heartbeat paths.");
  const port = Number(env.PORT ?? "3000");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT.");
  if (!["0", "1"].includes(env.DEMO_BOOTSTRAP ?? "0")) throw new Error("DEMO_BOOTSTRAP must be 0 or 1.");
  return { port, bootstrap: env.DEMO_BOOTSTRAP === "1" };
}
