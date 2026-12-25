"use client";

import { useEffect, useState, type FormEvent, type KeyboardEvent } from "react";
import { CurveArt } from "@/components/Covers";
import { Logo } from "@/components/Icons";
import { apiFetch, Auth, errorDetail, LOAD_TIMEOUT_MS, postWithoutSession, safeNext, SessionExpired, type TokenResponse, type User, withDeadline } from "@/lib/api";

type Mode = "login" | "register";

// Read ?next= directly (not useSearchParams) so this page needs no Suspense boundary in a static export.
const nextTarget = () => safeNext(new URLSearchParams(window.location.search).get("next"));

const LABEL = "text-[15px] font-bold";
const INPUT =
  "min-h-12 rounded-[10px] border-2 border-ink bg-white px-3.5 text-base text-ink placeholder:text-num";

function Field(props: {
  id: string;
  label: string;
  type: string;
  placeholder: string;
  autoComplete: string;
  minLength?: number;
}) {
  const { id, label, ...input } = props;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <input id={id} name={id} required className={INPUT} {...input} />
    </div>
  );
}

export default function LoginPage() {
  const [mode, setMode] = useState<Mode>("login");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (Auth.isLoggedIn()) window.location.href = nextTarget();
  }, []);

  function switchTo(m: Mode) {
    setMode(m);
    setError("");
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const value = (k: string) => String(form.get(k) ?? "");
    const [path, body] =
      mode === "login"
        ? ["/auth/login", { email: value("email"), password: value("password") }]
        : ["/auth/register", { username: value("username"), email: value("email"), password: value("password") }];

    setError("");
    setBusy(true);
    try {
      const res = await postWithoutSession(path, body);
      if (!res.ok) {
        setError(await errorDetail(res));
        return;
      }
      const data = (await res.json()) as TokenResponse;
      Auth.forgetUser(); // any saved profile belongs to whoever was signed in before
      Auth.set(data.access_token, data.refresh_token);
      // Signed in already; if this fails, the next page loads the user instead.
      try {
        const me = await withDeadline(LOAD_TIMEOUT_MS, async (signal) => {
          const res = await apiFetch("/auth/me", { signal });
          return res.ok ? ((await res.json()) as User) : null;
        });
        if (me) Auth.setUser(me);
      } catch (err) {
        // The session already ended and apiFetch is on its way to the login page: don't override it.
        if (err instanceof SessionExpired) return;
        // Any other failure (no connection, the session couldn't be renewed): the tokens are saved, so
        // go on to the redirect and let the next page load the user.
      }
      window.location.href = nextTarget();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  }

  // Tabs keyboard pattern: arrow keys, Home and End move between the two tabs.
  function onTabKey(e: KeyboardEvent<HTMLDivElement>) {
    const target: Mode | null =
      e.key === "ArrowLeft" || e.key === "ArrowRight"
        ? mode === "login"
          ? "register"
          : "login"
        : e.key === "Home"
          ? "login"
          : e.key === "End"
            ? "register"
            : null;
    if (!target || busy) return;
    e.preventDefault();
    switchTo(target);
    document.getElementById(`tab-${target}`)?.focus();
  }

  const tab = (m: Mode, label: string) => (
    <button
      type="button"
      role="tab"
      id={`tab-${m}`}
      aria-selected={mode === m}
      aria-controls="auth-panel"
      tabIndex={mode === m ? 0 : -1}
      // Locked while a request runs, so the form can't change under it.
      disabled={busy}
      onClick={() => switchTo(m)}
      className={`min-h-[46px] text-base ${mode === m ? "bg-ink font-extrabold text-white" : "bg-white font-semibold text-ink"}`}
    >
      {label}
    </button>
  );

  return (
    <div className="flex min-h-screen flex-wrap content-start bg-white text-ink">
      <section
        aria-labelledby="brand-h"
        className="flex min-w-0 flex-[1_1_560px] flex-col gap-7 bg-btc px-[max(18px,3.5%)] pb-11 pt-10 lg:sticky lg:top-0 lg:h-screen"
      >
        <div className="flex items-center gap-3">
          <Logo />
          <h1 id="brand-h" className="m-0 text-[22px] font-extrabold tracking-[-0.02em]">
            Hello Bitcoin
          </h1>
        </div>
        {/* min-h-0 lets the art shrink to the space left, so the headline stays on screen */}
        <CurveArt color="#000000" width={3.2} className="hidden min-h-[200px] w-full flex-1 sm:block lg:min-h-0" />
        <div>
          <p className="m-0 max-w-[22ch] text-[clamp(26px,2.5vw,36px)] font-extrabold leading-[1.08] tracking-[-0.025em]">
            Learn Bitcoin cryptography through coding exercises from the book.
          </p>
          <p className="mb-0 mt-3 text-base text-railtext">
            Inspired by <em>Programming Bitcoin</em>. Practice ECC, keys &amp; scripts.
          </p>
        </div>
      </section>

      <main className="flex min-w-0 flex-[1_1_440px] items-center justify-center px-[max(18px,5%)] py-12">
        <div className="flex min-w-0 max-w-[400px] flex-1 flex-col gap-7">
          <div
            role="tablist"
            aria-label="Account"
            onKeyDown={onTabKey}
            className="grid grid-cols-2 overflow-hidden rounded-xl border-2 border-ink"
          >
            {tab("login", "Log in")}
            {tab("register", "Register")}
          </div>

          {/* key={mode} gives each tab a fresh form, so fields don't carry over between them */}
          <form
            key={mode}
            id="auth-panel"
            role="tabpanel"
            aria-labelledby={`tab-${mode}`}
            onSubmit={submit}
            className="flex flex-col gap-[18px]"
          >
            {mode === "register" && (
              <Field id="username" label="Username" type="text" placeholder="satoshi" autoComplete="username" minLength={3} />
            )}
            <Field id="email" label="Email" type="email" placeholder="you@example.com" autoComplete="email" />
            {mode === "login" ? (
              <Field id="password" label="Password" type="password" placeholder="••••••••" autoComplete="current-password" />
            ) : (
              <Field
                id="password"
                label="Password"
                type="password"
                placeholder="Min 6 characters"
                autoComplete="new-password"
                minLength={6}
              />
            )}
            <button
              type="submit"
              disabled={busy}
              className="mt-1.5 min-h-[50px] rounded-[10px] border-2 border-ink bg-btc text-[17px] font-extrabold text-ink disabled:opacity-50"
            >
              {busy ? "Please wait…" : mode === "login" ? "Log in" : "Create account"}
            </button>
            <p role="alert" className="m-0 min-h-5 text-sm font-semibold text-fail">
              {error}
            </p>
          </form>
        </div>
      </main>
    </div>
  );
}
