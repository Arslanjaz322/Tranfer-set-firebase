import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { QueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";

import { getCurrentUser } from "@/lib/auth.functions";

/** The signed-in visitor, as stored in the D1 `users` table. */
export type AppUser = {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  created_at: string;
  last_sign_in_at: string | null;
};

type AuthState = { user: AppUser | null; loading: boolean };

const AuthContext = createContext<AuthState>({ user: null, loading: true });

/** Fired after sign-in/sign-out so the single app-wide provider re-reads the login cookie. */
const AUTH_EVENT = "ts-auth-changed";

/** Single app-wide session reader. The login lasts 30 days and lives in an HttpOnly cookie. */
export function AuthProvider({ children, queryClient }: { children: ReactNode; queryClient: QueryClient }) {
  const router = useRouter();
  const [state, setState] = useState<AuthState>({ user: null, loading: true });

  const load = useCallback(async () => {
    try {
      const user = (await getCurrentUser()) as AppUser | null;
      setState({ user, loading: false });
    } catch {
      setState({ user: null, loading: false });
    }
  }, []);

  useEffect(() => {
    void load();
    const onChange = () => {
      void load().then(() => {
        router.invalidate();
        queryClient.invalidateQueries();
      });
    };
    window.addEventListener(AUTH_EVENT, onChange);
    return () => window.removeEventListener(AUTH_EVENT, onChange);
  }, [load, router, queryClient]);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}

export function displayName(user: AppUser | null | undefined, profileName?: string | null) {
  if (profileName) return profileName;
  return user?.full_name || user?.email?.split("@")[0] || "there";
}

export function avatarUrl(user: AppUser | null | undefined) {
  return user?.avatar_url ?? "";
}

/** Only allow same-origin relative paths as post-login destinations. */
export function safeRedirect(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return undefined;
  if (value.startsWith("/auth") || value.startsWith("/admin")) return undefined;
  return value;
}

export async function signOut(queryClient: QueryClient) {
  await queryClient.cancelQueries();
  queryClient.clear();
  try {
    // The tool keeps an unsaved working copy in this browser; drop it so the next person starts clean.
    localStorage.removeItem("pdt_doc");
  } catch {
    /* storage unavailable */
  }
  try {
    await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
  } catch {
    /* offline: the cookie simply expires later */
  }
  window.dispatchEvent(new Event(AUTH_EVENT));
}
