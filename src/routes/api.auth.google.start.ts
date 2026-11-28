import { createFileRoute } from "@tanstack/react-router";

/**
 * Step 1 of "Continue with Google": sends the browser to Google's sign-in page.
 * Remembers a random `state` + PKCE verifier (and the page to return to) in a short-lived HttpOnly cookie.
 */
export const Route = createFileRoute("/api/auth/google/start")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { OAUTH_COOKIE, googleConfig, isSecureRequest, pkceChallenge, randomToken, safeNext, serializeCookie } =
          await import("@/lib/session.server");
        const url = new URL(request.url);
        const back = (message: string) => Response.redirect(`${url.origin}/auth?error=${encodeURIComponent(message)}`, 302);

        const cfg = await googleConfig();
        if (!cfg) return back("Google sign-in is not set up yet. The site owner needs to add the Google client ID and secret.");

        const state = randomToken(24);
        const verifier = randomToken(48);
        const next = safeNext(url.searchParams.get("redirect"));

        const google = new URL("https://accounts.google.com/o/oauth2/v2/auth");
        google.searchParams.set("client_id", cfg.clientId);
        google.searchParams.set("redirect_uri", `${url.origin}/api/auth/google/callback`);
        google.searchParams.set("response_type", "code");
        google.searchParams.set("scope", "openid email profile");
        google.searchParams.set("state", state);
        google.searchParams.set("code_challenge", await pkceChallenge(verifier));
        google.searchParams.set("code_challenge_method", "S256");
        google.searchParams.set("prompt", "select_account");

        const headers = new Headers({ location: google.toString(), "cache-control": "no-store" });
        headers.append(
          "set-cookie",
          serializeCookie(OAUTH_COOKIE, JSON.stringify({ s: state, v: verifier, n: next }), {
            maxAge: 600,
            secure: isSecureRequest(request),
          }),
        );
        return new Response(null, { status: 302, headers });
      },
    },
  },
});
