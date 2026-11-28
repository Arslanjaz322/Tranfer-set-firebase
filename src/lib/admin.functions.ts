import { createServerFn } from "@tanstack/react-start";
import { deleteCookie, getRequest, setCookie } from "@tanstack/react-start/server";
import { z } from "zod";

import {
  ADMIN_COOKIE,
  LOCKOUT_MINUTES,
  adminCookieOptions,
  clientIp,
  createAdminToken,
  credentialsMatch,
  isLockedOut,
  readAdminEnv,
  requestIsAdmin,
} from "./admin-session.server";

export const adminStatus = createServerFn({ method: "GET" }).handler(async () => {
  return { configured: !!readAdminEnv(), authorized: await requestIsAdmin() };
});

export const adminLogin = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ username: z.string().min(1).max(200), password: z.string().min(1).max(500) }).parse(d))
  .handler(async ({ data }) => {
    const env = readAdminEnv();
    if (!env) return { ok: false as const, error: "Owner login isn't set up yet." };

    const { getDB, nowIso } = await import("./db.server");
    const db = await getDB();
    const ip = clientIp(getRequest().headers);
    const since = new Date(Date.now() - LOCKOUT_MINUTES * 60_000).toISOString();
    const recent = await db
      .prepare(`SELECT count(*) AS c FROM admin_login_attempts WHERE ip = ?1 AND success = 0 AND created_at >= ?2`)
      .bind(ip, since)
      .first<{ c: number }>();
    if (isLockedOut(recent?.c ?? 0)) {
      return { ok: false as const, error: `Too many attempts. Try again in ${LOCKOUT_MINUTES} minutes.` };
    }

    const ok = await credentialsMatch(env, data.username.trim(), data.password);
    await db.batch([
      db.prepare(`INSERT INTO admin_login_attempts (ip, success, created_at) VALUES (?1, ?2, ?3)`).bind(ip, ok ? 1 : 0, nowIso()),
      // Old attempts are no longer needed once the lockout window has passed.
      db.prepare(`DELETE FROM admin_login_attempts WHERE created_at < ?1`).bind(new Date(Date.now() - 24 * 60 * 60_000).toISOString()),
    ]);
    if (!ok) {
      await new Promise((r) => setTimeout(r, 500));
      return { ok: false as const, error: "Wrong username or password." };
    }
    setCookie(ADMIN_COOKIE, await createAdminToken(env), adminCookieOptions);
    return { ok: true as const };
  });

export const adminLogout = createServerFn({ method: "POST" }).handler(async () => {
  deleteCookie(ADMIN_COOKIE, { ...adminCookieOptions, maxAge: 0 });
  return { ok: true };
});

export const adminOverview = createServerFn({ method: "GET" }).handler(async () => {
  if (!(await requestIsAdmin())) throw new Error("Unauthorized");
  const { getDB } = await import("./db.server");
  const db = await getDB();
  const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString();

  const [users, files, recent, weekActs] = await Promise.all([
    db
      .prepare(
        `SELECT u.id, u.email, u.full_name, u.avatar_url, u.created_at AS joined_at, u.last_sign_in_at,
                (SELECT count(*) FROM documents d WHERE d.user_id = u.id) AS file_count,
                (SELECT max(a.created_at) FROM activity_log a WHERE a.user_id = u.id) AS last_activity_at
         FROM users u ORDER BY u.created_at DESC`,
      )
      .all<{
        id: string;
        email: string | null;
        full_name: string | null;
        avatar_url: string | null;
        joined_at: string;
        last_sign_in_at: string | null;
        file_count: number;
        last_activity_at: string | null;
      }>(),
    db.prepare(`SELECT count(*) AS c FROM documents`).first<{ c: number }>(),
    db
      .prepare(`SELECT id, user_id, document_name, action, created_at FROM activity_log ORDER BY created_at DESC LIMIT 30`)
      .all<{ id: string; user_id: string; document_name: string; action: "created" | "saved" | "renamed" | "deleted"; created_at: string }>(),
    db.prepare(`SELECT count(*) AS c FROM activity_log WHERE created_at >= ?1`).bind(weekAgo).first<{ c: number }>(),
  ]);
  const list = users.results ?? [];
  const emailOf = new Map(list.map((u) => [u.id, u.full_name || u.email || "Unknown user"]));
  return {
    totals: {
      users: list.length,
      newUsers: list.filter((u) => u.joined_at >= weekAgo).length,
      files: files?.c ?? 0,
      actionsThisWeek: weekActs?.c ?? 0,
    },
    users: list,
    recent: (recent.results ?? []).map((a) => ({ ...a, who: emailOf.get(a.user_id) ?? "Removed user" })),
  };
});
