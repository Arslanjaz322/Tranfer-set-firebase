import { describe, expect, it } from "vitest";

import { cleanName, countFilled, prepareData } from "@/lib/files.server";
import { MAX_DATA_BYTES, MAX_FILES } from "@/lib/limits";
import { identityFromIdToken, readCookie, safeNext, serializeCookie } from "@/lib/session.server";
import { splitChunks } from "@/lib/templates.server";

describe("saved file rules (replace the old database triggers)", () => {
  it("counts only non-empty details", () => {
    expect(countFilled({ form: { a: "x", b: "  ", c: null, d: 5, e: "" } })).toBe(2);
    expect(countFilled({})).toBe(0);
  });

  it("drops generated pages and refuses files over 2 MB", () => {
    const saved = prepareData({ v: 1, form: { plot_no: "1" }, doc: { pages: [1, 2] } });
    expect(JSON.parse(saved.text)).toEqual({ v: 1, form: { plot_no: "1" } });
    expect(saved.filled).toBe(1);
    expect(() => prepareData({ form: { a: "x".repeat(MAX_DATA_BYTES + 10) } })).toThrow(/over 2 MB/);
  });

  it("validates names and keeps the 10-file limit", () => {
    expect(cleanName("  Plot 12  ")).toBe("Plot 12");
    expect(() => cleanName("   ")).toThrow();
    expect(() => cleanName("a".repeat(121))).toThrow();
    expect(MAX_FILES).toBe(10);
  });
});

describe("login helpers", () => {
  it("only returns to same-site pages", () => {
    expect(safeNext("/files")).toBe("/files");
    expect(safeNext("//evil.example")).toBe("/tool");
    expect(safeNext("/admin")).toBe("/tool");
    expect(safeNext("/api/auth/logout")).toBe("/tool");
    expect(safeNext(null)).toBe("/tool");
  });

  it("reads and writes cookies", () => {
    expect(readCookie("a=1; ts_session=abc%20d", "ts_session")).toBe("abc d");
    expect(readCookie("a=1", "ts_session")).toBeUndefined();
    expect(serializeCookie("n", "v", { maxAge: 5 })).toBe("n=v; Path=/; HttpOnly; SameSite=Lax; Max-Age=5; Secure");
  });

  it("accepts only a valid Google ID token for our client", () => {
    const token = (c: object) => `h.${btoa(JSON.stringify(c)).replace(/=+$/, "")}.s`;
    const ok = {
      iss: "https://accounts.google.com",
      aud: "CID",
      exp: Math.floor(Date.now() / 1000) + 600,
      sub: "1",
      email: "Ali@Gmail.com",
      email_verified: true,
      name: "Ali",
    };
    expect(identityFromIdToken(token(ok), "CID")?.email).toBe("ali@gmail.com");
    expect(identityFromIdToken(token({ ...ok, aud: "OTHER" }), "CID")).toBeNull();
    expect(identityFromIdToken(token({ ...ok, exp: 1 }), "CID")).toBeNull();
    expect(identityFromIdToken(token({ ...ok, email_verified: false }), "CID")).toBeNull();
  });
});

describe("template chunks", () => {
  it("rejoins exactly and never cuts an emoji in half", () => {
    const big = "a".repeat(299_999) + "😀" + "b".repeat(400_000);
    const parts = splitChunks(big);
    expect(parts.join("")).toBe(big);
    expect(parts.every((p) => !/[\ud800-\udbff]$/.test(p))).toBe(true);
  });
});
