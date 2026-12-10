import { z } from "zod";

import { loadProjectEnv } from "./load-env";
import { durationToMs } from "../utils/duration";
import { isIP } from "node:net";

loadProjectEnv();

const rawEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  FRONTEND_URL: z.string().default("http://localhost:3000").refine(
    (value) => value.split(",").every((origin) => {
      try { return ["http:", "https:"].includes(new URL(origin.trim()).protocol); }
      catch { return false; }
    }),
    "FRONTEND_URL must contain HTTP(S) URLs separated by commas.",
  ),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),
  ENABLE_LOCAL_ADMIN_BOOTSTRAP: z.enum(["true", "false"]).default("false"),
  DATABASE_URL: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  MFA_ENCRYPTION_KEY: z.string().regex(/^[A-Za-z0-9+/]{43}=$/, "MFA_ENCRYPTION_KEY must be a separate 32-byte base64 key."),
  ACCESS_TOKEN_TTL: z.string().default("15m"),
  REFRESH_TOKEN_TTL: z.string().default("7d"),
  ACCESS_TOKEN_COOKIE_NAME: z.string().default("mu_access_token"),
  REFRESH_TOKEN_COOKIE_NAME: z.string().default("mu_refresh_token"),
  BCRYPT_SALT_ROUNDS: z.coerce.number().int().min(10).max(14).default(12),
  UPLOADS_ROOT: z.string().min(1).default("uploads"),
  UPLOAD_SCAN_REQUIRED: z.enum(["true", "false"]).default("false"),
  QUOTA_STORE: z.enum(["memory", "valkey"]).default("memory"),
  QUOTA_HOST: z.enum(["127.0.0.1", "quota"]).optional(),
  QUOTA_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  QUOTA_USERNAME: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/).optional(),
  QUOTA_PASSWORD: z.string().min(32).max(1024).optional(),
  QUOTA_NAMESPACE: z.string().regex(/^[a-z0-9][a-z0-9-]{7,63}(?::[a-z0-9][a-z0-9-]{0,63}){0,2}$/).optional(),
  QUOTA_HMAC_KEY: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  QUOTA_MAX_COUNTER_KEYS: z.coerce.number().int().min(1).max(1000000).optional(),
  QUOTA_COMMAND_MS: z.coerce.number().int().min(250).max(1000).optional(),
  QUOTA_CONNECT_MS: z.coerce.number().int().min(250).max(5000).optional(),
  QUOTA_MAX_IN_FLIGHT: z.coerce.number().int().min(1).max(256).optional(),
  CLAMD_HOST: z.string().trim().min(1).max(253).refine((host) => isIP(host) > 0 || /^[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?$/.test(host), "CLAMD_HOST must be a hostname or IP, not a URL.").optional(),
  CLAMD_PORT: z.coerce.number().int().min(1).max(65535).default(3310),
  CLAMD_TIMEOUT_MS: z.coerce.number().int().min(1000).max(15000).default(10000),
}).superRefine((config, context) => {
  const sharedKeys = ["QUOTA_HOST", "QUOTA_PORT", "QUOTA_USERNAME", "QUOTA_PASSWORD", "QUOTA_NAMESPACE", "QUOTA_HMAC_KEY", "QUOTA_MAX_COUNTER_KEYS"] as const;
  const sharedOptions = [...sharedKeys, "QUOTA_COMMAND_MS", "QUOTA_CONNECT_MS", "QUOTA_MAX_IN_FLIGHT"] as const;
  if (config.QUOTA_STORE === "valkey") {
    for (const key of sharedKeys) if (config[key] === undefined) context.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: "Shared quota configuration is incomplete." });
    if (config.QUOTA_HMAC_KEY && (
      [config.JWT_ACCESS_SECRET, config.JWT_REFRESH_SECRET, config.QUOTA_PASSWORD].includes(config.QUOTA_HMAC_KEY) ||
      Buffer.from(config.QUOTA_HMAC_KEY, "hex").equals(Buffer.from(config.MFA_ENCRYPTION_KEY, "base64"))
    )) context.addIssue({ code: z.ZodIssueCode.custom, path: ["QUOTA_HMAC_KEY"], message: "Quota identity hashing requires a separate key." });
  } else if (config.NODE_ENV === "production" || sharedOptions.some(key => config[key] !== undefined)) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["QUOTA_STORE"], message: "Production and configured shared quotas require QUOTA_STORE=valkey; memory is single-instance local mode." });
  }
  if ((config.NODE_ENV === "production" || config.UPLOAD_SCAN_REQUIRED === "true") && !config.CLAMD_HOST) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["CLAMD_HOST"], message: "Enforced upload scanning requires CLAMD_HOST; production cannot disable scanning." });
  }
});

const parsedEnv = rawEnvSchema.parse(process.env);
durationToMs(parsedEnv.ACCESS_TOKEN_TTL);
durationToMs(parsedEnv.REFRESH_TOKEN_TTL);

export const env = {
  ...parsedEnv,
  corsOrigins: parsedEnv.FRONTEND_URL.split(",")
    .map((origin) => new URL(origin.trim()).origin)
    .filter(Boolean),
} as const;
