/**
 * Cloudflare D1 access (server only).
 *
 * The D1 binding is named `DB` in wrangler.jsonc. `src/server.ts` stores the Worker `env` for every
 * request, so server functions and server routes can reach the binding without any other plumbing.
 */

export type D1Result<T = unknown> = {
  results?: T[];
  success: boolean;
  meta: { changes?: number; last_row_id?: number; [k: string]: unknown };
};

export interface D1Stmt {
  bind(...values: unknown[]): D1Stmt;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}

export interface D1Db {
  prepare(query: string): D1Stmt;
  batch(statements: D1Stmt[]): Promise<D1Result[]>;
}

type WorkerEnv = Record<string, unknown> & { DB?: D1Db };

const ENV_KEY = "__TS_WORKER_ENV__";

/** Called from src/server.ts on every request. */
export function rememberWorkerEnv(env: unknown) {
  if (env && typeof env === "object") (globalThis as Record<string, unknown>)[ENV_KEY] = env;
}

async function workerEnv(): Promise<WorkerEnv | undefined> {
  const stored = (globalThis as Record<string, unknown>)[ENV_KEY] as WorkerEnv | undefined;
  if (stored?.DB) return stored;
  try {
    // Fallback for runtimes that expose the env through the built-in module. The specifier is built at
    // run time so the bundler leaves it alone (it only exists inside the Workers runtime).
    const spec = ["cloudflare", "workers"].join(":");
    const mod = (await import(/* @vite-ignore */ spec)) as { env?: WorkerEnv };
    if (mod.env?.DB) return mod.env;
  } catch {
    /* not running inside Cloudflare Workers */
  }
  return stored;
}

export async function getDB(): Promise<D1Db> {
  const env = await workerEnv();
  if (!env?.DB) {
    throw new Error(
      "The D1 database is not connected. Add a d1_databases binding named DB in wrangler.jsonc (see DEPLOY-CLOUDFLARE.md).",
    );
  }
  return env.DB;
}

/** Reads a setting: Worker variable/secret first, then process.env. */
export async function getSetting(name: string): Promise<string | undefined> {
  const env = (globalThis as Record<string, unknown>)[ENV_KEY] as WorkerEnv | undefined;
  const fromEnv = env?.[name];
  if (typeof fromEnv === "string" && fromEnv) return fromEnv;
  const fromProcess = typeof process !== "undefined" ? process.env?.[name] : undefined;
  return fromProcess || undefined;
}

export const nowIso = () => new Date().toISOString();
export const newId = () => crypto.randomUUID();
