"use client";

// Page frame for signed-in pages: the orange rail plus the page. Replaces the nav markup and the
// requireAuth()/requireAdmin() calls that every old HTML page repeated.
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Auth, loadCurrentUser, redirectToLogin, SessionExpired, type User } from "@/lib/api";
import { Rail, type NavKey } from "./Rail";

/** `failed` means the server couldn't say who is signed in (not the same as signed out). */
export function useCurrentUser(fresh = false) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    loadCurrentUser(fresh).then(
      (u) => {
        if (!live) return;
        setUser(u);
        setReady(true);
      },
      (e) => {
        // An expired session is already on its way to the login page: no error to show.
        if (!live || e instanceof SessionExpired) return;
        setUser(Auth.getUser());
        setFailed(true);
        setReady(true);
      },
    );
    return () => {
      live = false;
    };
  }, [fresh]);
  return { user, ready, failed };
}

type Props = {
  active?: NavKey;
  /** Send logged-out visitors to the login page (like the old requireAuth()). */
  requireAuth?: boolean;
  /** Send non-admins to the dashboard (like the old requireAdmin()). */
  requireAdmin?: boolean;
  /** Icons-only rail and an unpadded, full-height page (the problem page lays itself out). */
  compact?: boolean;
  children: ReactNode;
};

export function AppShell({ active, requireAuth = false, requireAdmin = false, compact = false, children }: Props) {
  const guarded = requireAuth || requireAdmin;
  // Guarded pages check the session with the server; other pages use the copy saved at login.
  const { user, ready, failed } = useCurrentUser(guarded);
  const router = useRouter();

  const needsLogin = guarded && ready && !failed && !user;
  const notAdmin = requireAdmin && ready && !failed && !!user && user.role !== "admin";

  useEffect(() => {
    if (needsLogin) redirectToLogin(window.location.pathname + window.location.search);
    else if (notAdmin) router.replace("/");
  }, [needsLogin, notAdmin, router]);

  const blocked = guarded && (!ready || failed || needsLogin || notAdmin);

  return (
    <div className="flex min-h-screen flex-col bg-white text-ink lg:flex-row">
      <Rail active={active} user={user} ready={ready} compact={compact} />
      <main
        className={
          compact
            ? "flex min-w-0 flex-1 flex-col lg:h-screen lg:overflow-hidden"
            : "min-w-0 flex-1 px-4 pb-16 pt-6 sm:px-[max(18px,4.5%)] lg:pt-14"
        }
      >
        {guarded && failed ? (
          <p role="alert" className={`m-0 font-semibold text-fail ${compact ? "p-6" : ""}`}>
            Couldn&apos;t reach the server. Reload the page to try again.
          </p>
        ) : blocked ? null : (
          children
        )}
      </main>
    </div>
  );
}
