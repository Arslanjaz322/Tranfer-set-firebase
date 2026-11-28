/**
 * Visitor accounts: Google sign-in + a login session kept in D1 (server only).
 *
 * - The browser holds a random token in an HttpOnly cookie; D1 stores only its SHA-256 hash.
 * - Google OAuth uses the authorization-code flow with PKCE and a signed-in "state" cookie.
 * - The owner panel (/admin) is separate and lives in admin-session.server.ts.
 */
import { getRequest } from "@tanstack/react-start/server";

import { getDB, getSetting, newId, nowIso } from "./db.server";

export const SESSION_COOKIE = "ts_session";
export const OAUTH_COOKIE = "ts_oauth";
export const SESSION_DAYS = 30;
export const SESSION_SECONDS = SESSION_DAYS * 24 * 60 * 60;

const enc = new TextEncoder();

export type AppUser = {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  created_at: string;
  last_sign_in_at: string | null;
};

/* ------------------------------------------------------------------ small helpers (unit tested) */

export function b64url(bytes: ArrayBuffer | Uint8Array) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (const b of arr) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function randomToken(bytes = 32) {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function sha256Hex(value: string) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(value)));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function pkceChallenge(verifier: string) {
  return b64url(await crypto.subtle.digest("SHA-256", enc.encode(verifier)));
}

export function readCookie(header: string | null | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

export function serializeCookie(name: string, value: string, opts: { maxAge: number; secure?: boolean }) {
  const parts = [`${name}=${encodeURIComponent(value)}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${opts.maxAge}`];
  if (opts.secure !== false) parts.push("Secure");
  return parts.join("; ");
}

/** Same-site relative paths only (mirrors safeRedirect in auth.tsx). */
export function safeNext(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/tool";
  if (value.startsWith("/auth") || value.startsWith("/admin") || value.startsWith("/api")) return "/tool";
  return value;
}

export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
    const bin = atob(b64);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export type GoogleIdentity = { sub: string; email: string; name: string | null; picture: string | null };

/**
 * Checks the claims of an ID token that Google's token endpoint returned over TLS for our own code exchange.
 * (Tokens received directly from Google's token endpoint do not need their signature re-verified.)
 */
export function identityFromIdToken(idToken: string, clientId: string, nowMs = Date.now()): GoogleIdentity | null {
  const c = decodeJwtPayload(idToken);
  if (!c) return null;
  const iss = c["iss"];
  if (iss !== "https://accounts.google.com" && iss !== "accounts.google.com") return null;
  const aud = c["aud"];
  if (aud !== clientId && !(Array.isArray(aud) && aud.includes(clientId))) return null;
  const exp = Number(c["exp"]);
  if (!Number.isFinite(exp) || exp * 1000 <= nowMs) return null;
  const sub = c["sub"];
  const email = c["email"];
  if (typeof sub !== "string" || !sub || typeof email !== "string" || !email) return null;
  if (c["email_verified"] === false || c["email_verified"] === "false") return null;
  const name = typeof c["name"] === "string" && c["name"] ? c["name"] : null;
  const picture = typeof c["picture"] === "string" && c["picture"] ? c["picture"] : null;
  return { sub, email: email.trim().toLowerCase(), name, picture };
}

/* ------------------------------------------------------------------ users + sessions (D1) */

const USER_COLUMNS = "id, email, full_name, avatar_url, created_at, last_sign_in_at";

/** Finds the user for a Google account (linking an older row with the same email) or creates one. */
export async function upsertGoogleUser(identity: GoogleIdentity): Promise<AppUser> {
  const db = await getDB();
  const now = nowIso();

  const bySub = await db.prepare(`SELECT id FROM users WHERE google_sub = ?1`).bind(identity.sub).first<{ id: string }>();
  const byEmail = bySub
    ? null
    : await db.prepare(`SELECT id FROM users WHERE lower(email) = ?1`).bind(identity.email).first<{ id: string }>();
  const existingId = bySub?.id ?? byEmail?.id;

  if (existingId) {
    await db
      .prepare(
        `UPDATE users SET google_sub = ?2, email = ?3, avatar_url = COALESCE(?4, avatar_url),
           full_name = COALESCE(full_name, ?5), last_sign_in_at = ?6 WHERE id = ?1`,
      )
      .bind(existingId, identity.sub, identity.email, identity.picture, identity.name, now)
      .run();
    const row = await db.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?1`).bind(existingId).first<AppUser>();
    if (!row) throw new Error("Could not load your account.");
    return row;
  }

  const id = newId();
  await db
    .prepare(
      `INSERT INTO users (id, google_sub, email, full_name, avatar_url, created_at, last_sign_in_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)`,
    )
    .bind(id, identity.sub, identity.email, identity.name, identity.picture, now)
    .run();
  return { id, email: identity.email, full_name: identity.name, avatar_url: identity.picture, created_at: now, last_sign_in_at: now };
}

/** Creates a login session and returns the raw token for the cookie. */
export async function createSession(userId: string): Promise<string> {
  const db = await getDB();
  const token = randomToken(32);
  const hash = await sha256Hex(token);
  const nowMs = Date.now();
  await db.batch([
    db.prepare(`DELETE FROM sessions WHERE expires_at < ?1`).bind(nowMs),
    db
      .prepare(`INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?1, ?2, ?3, ?4)`)
      .bind(hash, userId, nowMs + SESSION_SECONDS * 1000, nowIso()),
  ]);
  return token;
}

export async function userFromToken(token: string | undefined): Promise<AppUser | null> {
  if (!token || token.length < 20 || token.length > 200) return null;
  const db = await getDB();
  const hash = await sha256Hex(token);
  const row = await db
    .prepare(
      `SELECT u.id, u.email, u.full_name, u.avatar_url, u.created_at, u.last_sign_in_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?1 AND s.expires_at > ?2`,
    )
    .bind(hash, Date.now())
    .first<AppUser>();
  return row ?? null;
}

export async function destroySession(token: string | undefined) {
  if (!token) return;
  const db = await getDB();
  await db.prepare(`DELETE FROM sessions WHERE token_hash = ?1`).bind(await sha256Hex(token)).run();
}

/** The signed-in visitor for the current server-function request, or null. */
export async function currentUser(): Promise<AppUser | null> {
  const request = getRequest();
  return userFromToken(readCookie(request?.headers.get("cookie"), SESSION_COOKIE));
}

export async function requireUser(): Promise<AppUser> {
  const user = await currentUser();
  if (!user) throw new Error("Please sign in again.");
  return user;
}

/* ------------------------------------------------------------------ Google OAuth settings */

export async function googleConfig() {
  const clientId = (await getSetting("GOOGLE_CLIENT_ID")) || (import.meta.env["VITE_GOOGLE_CLIENT_ID"] as string | undefined) || "";
  const clientSecret = (await getSetting("GOOGLE_CLIENT_SECRET")) || "";
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

export const isSecureRequest = (request: Request) => new URL(request.url).protocol === "https:";
