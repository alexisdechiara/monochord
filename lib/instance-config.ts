// Server-side only (reads DATA_DIR). No `import "server-only"`: the proxy
// imports this module and doesn't run with the react-server condition.
import { randomBytes, randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  CONFIG_ENV_KEYS,
  classifyConfigRead,
  envOverrides,
  type ConfigRead,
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

// Module state lives on globalThis: the instrumentation hook, the proxy
// and the route bundles can load separate copies of this module, and
// they must agree on which keys came from the real environment.
interface ConfigRuntime {
  /** Keys the real environment set before we touched process.env. */
  envKeys: Set<string> | null;
  cached: InstanceConfig | null;
  /** Why instance.json couldn't be read, when it exists but is broken. */
  unreadable: string | null;
  applied: boolean;
}
const KEY = Symbol.for("monochord.instance-config");
const g = globalThis as unknown as { [KEY]?: ConfigRuntime };
const rt: ConfigRuntime = (g[KEY] ??= { envKeys: null, cached: null, unreadable: null, applied: false });

// Captured once per process, by whichever copy runs first (the
// instrumentation hook at boot), so values copied from the file are
// never mistaken for env ones.
function realEnvKeys(): Set<string> {
  if (!rt.envKeys) {
    // ADMIN_USERNAME is accepted as another name for OWNER_USERNAME.
    const alias = process.env.ADMIN_USERNAME?.trim();
    if (alias && !process.env.OWNER_USERNAME?.trim()) process.env.OWNER_USERNAME = alias;
    rt.envKeys = new Set(CONFIG_ENV_KEYS.filter((k) => !!process.env[k]?.trim()));
  }
  return rt.envKeys;
}

export function readInstanceConfig(): InstanceConfig {
  if (rt.cached) return rt.cached;
  let read: ConfigRead;
  try {
    read = classifyConfigRead({ raw: readFileSync(configPath(), "utf8") });
  } catch (err) {
    read = classifyConfigRead({ error: err as { code?: string; message?: string } });
  }
  if (read.kind === "unreadable") {
    rt.unreadable = read.reason;
    // Never log the content: the file holds the owner's token.
    console.error(
      `[instance] ${configPath()} exists but can't be read (${read.reason}). ` +
        "Nothing will be written to it and setup stays closed: fix the file, then restart.",
    );
  }
  rt.cached = read.kind === "ok" ? read.config : {};
  return rt.cached;
}

/** Why `instance.json` couldn't be read, or null when it's fine or absent. */
export function instanceConfigProblem(): string | null {
  readInstanceConfig();
  return rt.unreadable;
}

function writeInstanceConfig(next: InstanceConfig): void {
  if (rt.unreadable) {
    throw new Error(`instance.json is unreadable (${rt.unreadable}); refusing to overwrite it`);
  }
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
  rt.cached = next;
}

/**
 * Copy the file's values into `process.env` for every key the real
 * environment left empty, generating the Auth.js secret on first run.
 * Idempotent and cheap after the first call; never throws.
 */
export function ensureInstanceEnv(): void {
  if (rt.applied) return;
  rt.applied = true;
  try {
    const env = realEnvKeys();
    let config = readInstanceConfig();
    if (!env.has("AUTH_SECRET") && !config.authSecret) {
      config = { ...config, authSecret: randomBytes(32).toString("base64url") };
      if (rt.unreadable) {
        // A broken file is never overwritten: keep the secret in memory.
        rt.cached = config;
      } else {
        try {
          writeInstanceConfig(config);
        } catch (err) {
          // Read-only volume: keep the secret for this process at least.
          console.warn("[instance] couldn't save the generated session secret:", err);
          rt.cached = config;
        }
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
  // A broken file means an instance that was set up: keep the wizard
  // closed until the owner fixes it, rather than handing the instance to
  // the first visitor.
  if (rt.unreadable) return true;
  if (readInstanceConfig().configuredAt) return true;
  const env = realEnvKeys();
  // Owner and password (or token) from the environment: nothing to ask,
  // the owner just signs in.
  return env.has("OWNER_USERNAME") && (env.has("LISTENBRAINZ_TOKEN") || env.has("ADMIN_PASSWORD"));
}

/** Whether the owner can sign in with a password (environment or wizard). */
export function hasOwnerPassword(): boolean {
  ensureInstanceEnv();
  return !!process.env.ADMIN_PASSWORD?.trim();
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
