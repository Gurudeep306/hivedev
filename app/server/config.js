// All settings come from environment variables, read once at start.
import crypto from "node:crypto";

export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === "production";
  const secret = env.HIVE_SECRET || (production ? "" : "hive-dev-only-secret-do-not-use-in-production");
  if (!secret) throw new Error("Set HIVE_SECRET (a long random string) before starting in production.");
  if (production && secret.length < 32) throw new Error("HIVE_SECRET must be at least 32 characters.");
  return {
    production,
    port: Number(env.PORT) || 3000,
    dataDir: env.DATA_DIR || "./data",
    dbPath: env.DB_PATH || "",
    // Encrypts stored API keys and tokens. Changing it makes them unreadable.
    secretKey: crypto.createHash("sha256").update(`hive:v1:${secret}`).digest(),
    // Needed once, to claim the owner account on a fresh install.
    setupCode: env.SETUP_CODE || "",
    trustProxy: env.TRUST_PROXY ? Number(env.TRUST_PROXY) || env.TRUST_PROXY : production ? 1 : 0,
    anthropicBaseURL: env.HIVE_ANTHROPIC_BASE_URL || undefined,
    githubAPI: (env.HIVE_GITHUB_API || "https://api.github.com").replace(/\/$/, ""),
    agentMaxSteps: Number(env.HIVE_AGENT_MAX_STEPS) || 60,
  };
}
