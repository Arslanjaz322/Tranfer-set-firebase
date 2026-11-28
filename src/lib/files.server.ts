/**
 * Saved files, activity history and profile, stored in D1 (server only).
 *
 * This replaces what the old Postgres triggers did: strip the generated pages, cap the size, count the
 * filled-in details, enforce the per-account file limit and write the activity history.
 * Every function takes the signed-in user's id and only ever touches that user's rows.
 */
import type { D1Db } from "./db.server";
import { newId, nowIso } from "./db.server";
import { MAX_DATA_BYTES, MAX_FILE_NAME, MAX_FILES, MAX_PROFILE_NAME } from "./limits";

export type FileSummaryRow = { id: string; name: string; filled_count: number; created_at: string; updated_at: string };
export type ActivityRow = {
  id: string;
  document_id: string | null;
  document_name: string;
  action: "created" | "saved" | "renamed" | "deleted";
  details: string | null;
  created_at: string;
};
export type ProfileRow = { id: string; email: string; full_name: string | null; avatar_url: string | null; created_at: string };

/* ------------------------------------------------------------------ pure helpers (unit tested) */

/** Number of non-empty values in data.form ("3 details filled"). */
export function countFilled(data: unknown): number {
  if (!data || typeof data !== "object") return 0;
  const form = (data as Record<string, unknown>)["form"];
  if (!form || typeof form !== "object" || Array.isArray(form)) return 0;
  let n = 0;
  for (const v of Object.values(form as Record<string, unknown>)) {
    if (v === null || v === undefined) continue;
    if (String(v).trim() !== "") n++;
  }
  return n;
}

/** Drops generated pages (`doc`), enforces the size limit and returns the JSON text to store. */
export function prepareData(data: unknown): { text: string; filled: number } {
  let value = data;
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const { doc: _doc, ...rest } = value as Record<string, unknown>;
    void _doc;
    value = rest;
  }
  const text = JSON.stringify(value ?? {});
  if (new TextEncoder().encode(text).length > MAX_DATA_BYTES) throw new Error("File is too large to save (over 2 MB)");
  return { text, filled: countFilled(value) };
}

export function cleanName(name: unknown): string {
  const n = typeof name === "string" ? name.trim() : "";
  if (!n) throw new Error("Please enter a file name.");
  if (n.length > MAX_FILE_NAME) throw new Error(`File names can be at most ${MAX_FILE_NAME} characters.`);
  return n;
}

/* ------------------------------------------------------------------ files */

export async function listFiles(db: D1Db, userId: string): Promise<FileSummaryRow[]> {
  const { results } = await db
    .prepare(`SELECT id, name, filled_count, created_at, updated_at FROM documents WHERE user_id = ?1 ORDER BY updated_at DESC`)
    .bind(userId)
    .all<FileSummaryRow>();
  return results ?? [];
}

export async function getFile(db: D1Db, userId: string, id: string) {
  const row = await db
    .prepare(`SELECT id, name, data, filled_count, updated_at FROM documents WHERE id = ?1 AND user_id = ?2`)
    .bind(id, userId)
    .first<{ id: string; name: string; data: string; filled_count: number; updated_at: string }>();
  if (!row) return null;
  let data: unknown = {};
  try {
    data = JSON.parse(row.data);
  } catch {
    /* damaged row: open it empty instead of failing */
  }
  return { id: row.id, name: row.name, data, filled_count: row.filled_count, updated_at: row.updated_at };
}

export async function createFile(db: D1Db, userId: string, name: unknown, data: unknown) {
  const clean = cleanName(name);
  const { text, filled } = prepareData(data);
  const id = newId();
  const now = nowIso();
  // One atomic statement: insert only while the account is under its limit (no race between two saves).
  const [inserted] = await db.batch([
    db
      .prepare(
        `INSERT INTO documents (id, user_id, name, data, filled_count, page_count, created_at, updated_at)
         SELECT ?1, ?2, ?3, ?4, ?5, 0, ?6, ?6
         WHERE (SELECT count(*) FROM documents WHERE user_id = ?2) < ?7`,
      )
      .bind(id, userId, clean, text, filled, now, MAX_FILES),
    db
      .prepare(
        `INSERT INTO activity_log (id, user_id, document_id, document_name, action, created_at)
         SELECT ?1, ?2, ?3, ?4, 'created', ?5 WHERE EXISTS (SELECT 1 FROM documents WHERE id = ?3 AND user_id = ?2)`,
      )
      .bind(newId(), userId, id, clean, now),
  ]);
  if (!inserted || !inserted.meta.changes) throw new Error(`You can save up to ${MAX_FILES} files. Delete a file to save a new one.`);
  return { id, name: clean };
}

export async function updateFileContent(db: D1Db, userId: string, id: string, data: unknown) {
  const cur = await db
    .prepare(`SELECT name, data FROM documents WHERE id = ?1 AND user_id = ?2`)
    .bind(id, userId)
    .first<{ name: string; data: string }>();
  if (!cur) throw new Error("That file could not be found in your account.");
  const { text, filled } = prepareData(data);
  const now = nowIso();
  const stmts = [
    db
      .prepare(`UPDATE documents SET data = ?3, filled_count = ?4, page_count = 0, updated_at = ?5 WHERE id = ?1 AND user_id = ?2`)
      .bind(id, userId, text, filled, now),
  ];
  if (cur.data !== text) {
    stmts.push(
      db
        .prepare(`INSERT INTO activity_log (id, user_id, document_id, document_name, action, created_at) VALUES (?1, ?2, ?3, ?4, 'saved', ?5)`)
        .bind(newId(), userId, id, cur.name, now),
    );
  }
  await db.batch(stmts);
}

export async function renameFile(db: D1Db, userId: string, id: string, name: unknown) {
  const clean = cleanName(name);
  const cur = await db
    .prepare(`SELECT name FROM documents WHERE id = ?1 AND user_id = ?2`)
    .bind(id, userId)
    .first<{ name: string }>();
  if (!cur) throw new Error("That file could not be found in your account.");
  const now = nowIso();
  const stmts = [
    db.prepare(`UPDATE documents SET name = ?3, updated_at = ?4 WHERE id = ?1 AND user_id = ?2`).bind(id, userId, clean, now),
  ];
  if (cur.name !== clean) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO activity_log (id, user_id, document_id, document_name, action, details, created_at)
           VALUES (?1, ?2, ?3, ?4, 'renamed', ?5, ?6)`,
        )
        .bind(newId(), userId, id, clean, `Renamed from "${cur.name}"`, now),
    );
  }
  await db.batch(stmts);
}

export async function deleteFile(db: D1Db, userId: string, id: string) {
  const cur = await db
    .prepare(`SELECT name FROM documents WHERE id = ?1 AND user_id = ?2`)
    .bind(id, userId)
    .first<{ name: string }>();
  if (!cur) return; // already gone
  await db.batch([
    db
      .prepare(`INSERT INTO activity_log (id, user_id, document_id, document_name, action, created_at) VALUES (?1, ?2, ?3, ?4, 'deleted', ?5)`)
      .bind(newId(), userId, id, cur.name, nowIso()),
    db.prepare(`DELETE FROM documents WHERE id = ?1 AND user_id = ?2`).bind(id, userId),
  ]);
}

/* ------------------------------------------------------------------ activity + profile */

export async function listActivity(db: D1Db, userId: string, limit: number): Promise<ActivityRow[]> {
  const { results } = await db
    .prepare(
      `SELECT id, document_id, document_name, action, details, created_at FROM activity_log
       WHERE user_id = ?1 ORDER BY created_at DESC LIMIT ?2`,
    )
    .bind(userId, Math.max(1, Math.min(500, Math.floor(limit))))
    .all<ActivityRow>();
  return results ?? [];
}

export async function getProfile(db: D1Db, userId: string): Promise<ProfileRow | null> {
  return db
    .prepare(`SELECT id, email, full_name, avatar_url, created_at FROM users WHERE id = ?1`)
    .bind(userId)
    .first<ProfileRow>();
}

export async function updateProfileName(db: D1Db, userId: string, fullName: unknown) {
  const n = typeof fullName === "string" ? fullName.trim() : "";
  if (n.length > MAX_PROFILE_NAME) throw new Error(`Display name can be at most ${MAX_PROFILE_NAME} characters.`);
  await db.prepare(`UPDATE users SET full_name = ?2 WHERE id = ?1`).bind(userId, n || null).run();
}
