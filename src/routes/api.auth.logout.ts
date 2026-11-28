import { createFileRoute } from "@tanstack/react-router";

/** Ends the login session: removes it from D1 and clears the cookie. */
export const Route = createFileRoute("/api/auth/logout")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const origin = request.headers.get("origin");
        if (origin && new URL(origin).host !== new URL(request.url).host) {
          return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403, headers: { "content-type": "application/json" } });
        }
        const S = await import("@/lib/session.server");
        try {
          await S.destroySession(S.readCookie(request.headers.get("cookie"), S.SESSION_COOKIE));
        } catch (e) {
          console.error(e);
        }
        const headers = new Headers({ "content-type": "application/json", "cache-control": "no-store" });
        headers.append("set-cookie", S.serializeCookie(S.SESSION_COOKIE, "", { maxAge: 0, secure: S.isSecureRequest(request) }));
        return new Response(JSON.stringify({ ok: true }), { headers });
      },
    },
  },
});
