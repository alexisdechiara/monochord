// Server-side only (reads DATA_DIR). No `import "server-only"`: the proxy
// imports this module and doesn't run with the react-server condition.
import { randomBytes, randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  CONFIG_ENV_KEYS,
  envOverrides,
  parseInstanceConfig,
  type InstanceConfig,
} from "@/lib/instance-config-core";

/**
 * Settings chosen in the setup wizard, kept in `DATA_DIR/instance.json`
 * (the owner, their ListenBrainz token, time zone, default language,
 * fanart.tv key, and a generated Auth.js secret).
 *
 * Environment variables always win: an instance configured through
 * `OWNER_USERNAME`, `LISTENBRAINZ_TOKEN`… never sees the wizard and the
 * file only fills the gaps. The values are copied into `process.env`
 * (only for keys the environment left empty), so the rest of the code
 * keeps reading `process.env.X` as before.
 */

function dataDir(): string {
  return process.env.DATA_DIR || path.join(process.cwd(), ".data");
}

function configPath(): string {
  return path.join(dataDir(), "instance.json");
}

// Keys the real environment set before we touched process.env. Captured
// once, so values copied from the file are never mistaken for env ones.
let envKeys: Set<string> | null = null;
function realEnvKeys(): Set<string> {
  if (!envKeys) {
    envKeys = new Set(CONFIG_ENV_KEYS.filter((k) => !!process.env[k]?.trim()));
  }
  return envKeys;
}

let cached: InstanceConfig | null = null;

export function readInstanceConfig(): InstanceConfig {
  if (cached) return cached;
  try {
    cached = parseInstanceConfig(readFileSync(configPath(), "utf8"));
  } catch {
    cached = {};
  }
  return cached;
}

function writeInstanceConfig(next: InstanceConfig): void {
  const target = configPath();
  mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.${randomUUID()}.tmp`;
  // 0600: the file holds the owner's ListenBrainz token.
  writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
  renameSync(tmp, target);
  try {
    chmodSync(target, 0o600);
  } catch {
    /* best effort on filesystems without POSIX modes */
  }
  cached = next;
}

/**
 * Copy the file's values into `process.env` for every key the real
 * environment left empty, generating the Auth.js secret on first run.
 * Idempotent and cheap after the first call; never throws.
 */
let applied = false;
export function ensureInstanceEnv(): void {
  if (applied) return;
  applied = true;
  try {
    const env = realEnvKeys();
    let config = readInstanceConfig();
    if (!env.has("AUTH_SECRET") && !config.authSecret) {
      config = { ...config, authSecret: randomBytes(32).toString("base64url") };
      try {
        writeInstanceConfig(config);
      } catch (err) {
        // Read-only volume: keep the secret for this process at least.
        console.warn("[instance] couldn't save the generated session secret:", err);
        cached = config;
      }
    }
    for (const [key, value] of Object.entries(envOverrides(config))) {
      if (!env.has(key) && value) process.env[key] = value;
    }
  } catch (err) {
    console.warn("[instance] couldn't load instance.json:", err);
  }
}

/**
 * True once the wizard has been completed, or when the environment
 * already provides both the owner and their ListenBrainz token (nothing
 * left for the wizard to ask).
 */
export function isSetupFinished(): boolean {
  ensureInstanceEnv();
  if (readInstanceConfig().configuredAt) return true;
  const env = realEnvKeys();
  return env.has("OWNER_USERNAME") && env.has("LISTENBRAINZ_TOKEN");
}

/** True once an owner is known, from the environment or the wizard. */
export function isInstanceConfigured(): boolean {
  ensureInstanceEnv();
  return !!process.env.OWNER_USERNAME?.trim();
}

/** Whether a setting comes from the environment (the wizard can't change it). */
export function isSetByEnv(key: (typeof CONFIG_ENV_KEYS)[number]): boolean {
  return realEnvKeys().has(key);
}

/**
 * Save wizard values and apply them to this process right away. Keys set
 * by the environment are left alone.
 */
export function saveInstanceConfig(patch: Partial<InstanceConfig>): void {
  ensureInstanceEnv();
  const next: InstanceConfig = { ...readInstanceConfig(), ...patch };
  writeInstanceConfig(next);
  const env = realEnvKeys();
  for (const [key, value] of Object.entries(envOverrides(next))) {
    if (env.has(key)) continue;
    if (value) process.env[key] = value;
    else delete process.env[key];
  }
}
