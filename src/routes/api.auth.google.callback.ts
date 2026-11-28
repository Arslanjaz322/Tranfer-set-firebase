import { createFileRoute } from "@tanstack/react-router";

/**
 * Step 2 of "Continue with Google": Google sends the person back here with a one-time code.
 * We swap it for the person's name/email, create (or find) their account in D1, start a login session
 * and send them on to the page they wanted.
 */
export const Route = createFileRoute("/api/auth/google/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const S = await import("@/lib/session.server");
        const url = new URL(request.url);
        const secure = S.isSecureRequest(request);
        const clear = S.serializeCookie(S.OAUTH_COOKIE, "", { maxAge: 0, secure });

        const fail = (message: string) => {
          const headers = new Headers({
            location: `${url.origin}/auth?error=${encodeURIComponent(message)}`,
            "cache-control": "no-store",
          });
          headers.append("set-cookie", clear);
          return new Response(null, { status: 302, headers });
        };

        const googleError = url.searchParams.get("error");
        if (googleError) {
          return fail(googleError === "access_denied" ? "Google sign-in was cancelled." : "Google sign-in didn't complete. Please try again.");
        }

        const code = url.searchParams.get("code");
        const state = url.searchParams.get("state");
        let saved: { s?: string; v?: string; n?: string } = {};
        try {
          saved = JSON.parse(S.readCookie(request.headers.get("cookie"), S.OAUTH_COOKIE) ?? "{}");
        } catch {
          /* ignore: handled below */
        }
        if (!code || !state || !saved.s || !saved.v || state !== saved.s) {
          return fail("The sign-in link expired. Please try again.");
        }

        const cfg = await S.googleConfig();
        if (!cfg) return fail("Google sign-in is not set up yet.");

        let identity: ReturnType<typeof S.identityFromIdToken> = null;
        try {
          const res = await fetch("https://oauth2.googleapis.com/token", {
            method: "POST",
            headers: { "content-type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
              code,
              client_id: cfg.clientId,
              client_secret: cfg.clientSecret,
              redirect_uri: `${url.origin}/api/auth/google/callback`,
              grant_type: "authorization_code",
              code_verifier: saved.v,
            }),
          });
          if (!res.ok) return fail("Google didn't accept the sign-in. Please try again.");
          const tokens = (await res.json()) as { id_token?: string };
          identity = tokens.id_token ? S.identityFromIdToken(tokens.id_token, cfg.clientId) : null;
        } catch {
          return fail("Couldn't reach Google. Please try again.");
        }
        if (!identity) return fail("Google sign-in didn't return a verified email address.");

        let token: string;
        try {
          const user = await S.upsertGoogleUser(identity);
          token = await S.createSession(user.id);
        } catch (e) {
          console.error(e);
          return fail("Couldn't save your account. Please try again in a moment.");
        }

        const headers = new Headers({
          location: `${url.origin}${S.safeNext(saved.n)}`,
          "cache-control": "no-store",
        });
        headers.append("set-cookie", S.serializeCookie(S.SESSION_COOKIE, token, { maxAge: S.SESSION_SECONDS, secure }));
        headers.append("set-cookie", clear);
        return new Response(null, { status: 302, headers });
      },
    },
  },
});
