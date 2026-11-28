/**
 * Shared templates (the tool's pages + categories) in D1 (server only).
 * D1 limits one row to 2 MB, so each JSON text is stored in chunks of CHUNK_CHARS characters.
 */
import type { D1Db } from "./db.server";
import { nowIso } from "./db.server";

export const CHUNK_CHARS = 300_000;

export function splitChunks(text: string, size = CHUNK_CHARS): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < text.length) {
    let end = Math.min(i + size, text.length);
    // Never cut between the two halves of an emoji/surrogate pair: SQLite would store a broken character.
    const last = text.charCodeAt(end - 1);
    if (end < text.length && last >= 0xd800 && last <= 0xdbff) end -= 1;
    out.push(text.slice(i, end));
    i = end;
  }
  return out.length ? out : [""];
}

async function readKind(db: D1Db, kind: "pages" | "cats"): Promise<string> {
  const { results } = await db
    .prepare(`SELECT chunk FROM site_config_chunks WHERE kind = ?1 ORDER BY part ASC`)
    .bind(kind)
    .all<{ chunk: string }>();
  const text = (results ?? []).map((r) => r.chunk).join("");
  return text || "[]";
}

/** The exact JSON texts the tool sent, so its byte-for-byte read-back check keeps matching. */
export async function readTemplates(db: D1Db): Promise<{ rev: number; pages: string; cats: string }> {
  const row = await db.prepare(`SELECT rev FROM site_config WHERE id = 1`).first<{ rev: number }>();
  const [pages, cats] = await Promise.all([readKind(db, "pages"), readKind(db, "cats")]);
  return { rev: Number(row?.rev) || 0, pages, cats };
}

export async function currentRev(db: D1Db): Promise<number> {
  const row = await db.prepare(`SELECT rev FROM site_config WHERE id = 1`).first<{ rev: number }>();
  return Number(row?.rev) || 0;
}

/** Saves a new version if `expectedRev` is still current. Returns the new rev, or null when someone saved first. */
export async function saveTemplates(db: D1Db, expectedRev: number, pagesText: string, catsText: string): Promise<number | null> {
  const next = expectedRev + 1;
  // Make sure the single row exists (older databases), then claim the next revision atomically.
  await db.prepare(`INSERT OR IGNORE INTO site_config (id, rev, updated_at) VALUES (1, 0, ?1)`).bind(nowIso()).run();
  const claimed = await db
    .prepare(`UPDATE site_config SET rev = ?1, updated_at = ?2 WHERE id = 1 AND rev = ?3`)
    .bind(next, nowIso(), expectedRev)
    .run();
  if (!claimed.meta.changes) return null;

  const stmts = [
    db.prepare(`DELETE FROM site_config_chunks WHERE kind IN ('pages', 'cats')`),
    ...splitChunks(pagesText).map((c, i) => db.prepare(`INSERT INTO site_config_chunks (kind, part, chunk) VALUES ('pages', ?1, ?2)`).bind(i, c)),
    ...splitChunks(catsText).map((c, i) => db.prepare(`INSERT INTO site_config_chunks (kind, part, chunk) VALUES ('cats', ?1, ?2)`).bind(i, c)),
  ];
  await db.batch(stmts);
  return next;
}
