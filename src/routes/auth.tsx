import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Lock } from "lucide-react";
import { toast } from "sonner";

import { BrandMark } from "@/components/app/BrandMark";
import { GoogleButton } from "@/components/app/GoogleButton";
import { Button } from "@/components/ui/button";
import { safeRedirect, useAuth } from "@/lib/auth";

const REDIRECT_KEY = "pdt_after_login";

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => {
    const r = safeRedirect(search["redirect"]);
    return r ? { redirect: r } : {};
  },
  head: () => ({
    meta: [
      { title: "Sign in — Transfer Set" },
      { name: "description", content: "Sign in with Google to save and manage your property documents." },
      { property: "og:title", content: "Sign in — Transfer Set" },
      { property: "og:description", content: "Sign in with Google to save and manage your property documents." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const { redirect } = Route.useSearch();
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  // Once a session exists (including after returning from Google), go to the intended page.
  useEffect(() => {
    if (loading || !user) return;
    let target = redirect;
    try {
      target = target ?? safeRedirect(sessionStorage.getItem(REDIRECT_KEY));
      sessionStorage.removeItem(REDIRECT_KEY);
    } catch {
      /* storage unavailable */
    }
    navigate({ to: target ?? "/tool", replace: true });
  }, [user, loading, redirect, navigate]);

  // If Google sends the person back with a problem, show the reason instead of failing silently.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const message = params.get("error");
    if (message) {
      toast.error(message);
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  function google() {
    setBusy(true);
    try {
      if (redirect) sessionStorage.setItem(REDIRECT_KEY, redirect);
    } catch {
      /* storage unavailable */
    }
    // The server sends the browser to Google, then back to /api/auth/google/callback, then to the page below.
    const next = redirect ?? (() => {
      try {
        return safeRedirect(sessionStorage.getItem(REDIRECT_KEY));
      } catch {
        return undefined;
      }
    })();
    window.location.href = `/api/auth/google/start${next ? `?redirect=${encodeURIComponent(next)}` : ""}`;
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-5">
        <Button asChild variant="ghost" size="sm" className="rounded-full">
          <Link to="/"><ArrowLeft /> Back</Link>
        </Button>
      </header>

      <main className="flex flex-1 items-start justify-center px-5 pt-6 pb-16 sm:items-center sm:pt-0">
        <div className="w-full max-w-[350px] animate-rise">
          <div className="mb-8 flex flex-col items-center text-center">
            <BrandMark compact />
            <h1 className="mt-6 text-2xl font-semibold tracking-tight">Sign in to your account</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Save your documents and open them again on any device.
            </p>
          </div>

          <GoogleButton onClick={google} loading={busy} />

          <Button asChild variant="pill" size="xl" className="mt-6 w-full">
            <Link to="/tool">Continue as guest</Link>
          </Button>

          <p className="mt-5 flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
            <Lock className="size-3.5" /> We only use your name and email.
          </p>
          <p className="mt-6 text-center text-xs leading-relaxed text-muted-foreground">
            By signing in, you agree to our{" "}
            <Link to="/terms" className="font-medium text-foreground underline">Terms of Service</Link> and{" "}
            <Link to="/privacy" className="font-medium text-foreground underline">Privacy Policy</Link>.
          </p>
        </div>
      </main>
    </div>
  );
}
