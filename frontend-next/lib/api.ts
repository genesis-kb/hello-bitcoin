// Port of frontend/app.js: token storage, authenticated fetch with refresh on 401, and login redirects.
// Same localStorage keys as the old frontend, so a session carries over between the two during the migration.

export const API = "/api";

export type User = {
  id: number;
  username: string;
  email: string;
  role: string;
  created_at: string;
};

export type TokenResponse = {
  access_token: string;
  refresh_token: string;
  token_type: string;
};

export const Auth = {
  getAccess: () => localStorage.getItem("access_token"),
  getRefresh: () => localStorage.getItem("refresh_token"),
  set(access: string, refresh?: string) {
    localStorage.setItem("access_token", access);
    if (refresh) localStorage.setItem("refresh_token", refresh);
  },
  clear() {
    localStorage.removeItem("access_token");
    localStorage.removeItem("refresh_token");
    localStorage.removeItem("current_user");
  },
  isLoggedIn: () => !!localStorage.getItem("access_token"),
  getUser(): User | null {
    const raw = localStorage.getItem("current_user");
    try {
      return raw ? (JSON.parse(raw) as User) : null;
    } catch {
      return null; // a damaged copy counts as no copy; the server is asked instead
    }
  },
  setUser(u: User) {
    localStorage.setItem("current_user", JSON.stringify(u));
  },
  /** Drops the saved profile, e.g. on signing in, so a previous user's name and role never show. */
  forgetUser() {
    localStorage.removeItem("current_user");
  },
};

// One refresh at a time. Refresh tokens are single-use, so requests that get a 401 together share one
// refresh call, and the Web Locks API extends that to other tabs, which share these tokens.
let refreshing: Promise<string | null> | null = null;

async function withRefreshLock<T>(fn: () => Promise<T>): Promise<T> {
  return navigator.locks ? await navigator.locks.request("hello-bitcoin-refresh", fn) : fn();
}

/** The user id in an access token (the JWT's "sub"), or null if it can't be read. */
function tokenUser(token: string | null): string | null {
  try {
    const payload = token!.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return String(JSON.parse(atob(payload)).sub ?? "") || null;
  } catch {
    return null;
  }
}

/**
 * The stored access token, if it changed since `failed` was sent but belongs to the same user: another
 * tab refreshed the session. A token for someone else (signed in meanwhile) is never reused.
 */
function newerTokenForSameUser(failed: string | null): string | null {
  const current = Auth.getAccess();
  const user = tokenUser(failed);
  return current && current !== failed && user && tokenUser(current) === user ? current : null;
}

const SIGNED_IN_ELSEWHERE = "You signed in again in another tab. Reload the page.";
const RENEWAL_TOO_SLOW = "Renewing your session took too long. Try again.";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The stored session changed while this tab was renewing it. Same user (another tab refreshed): use
 * their token. Signed out in another tab: null, so the normal logged-out path runs. Someone else signed
 * in: throw, and leave their session alone.
 */
function afterSessionChange(failed: string | null): string | null {
  const theirs = newerTokenForSameUser(failed);
  if (theirs) return theirs;
  // Logged out only when both tokens are gone (a sign-in in another tab stores them one after the other).
  if (!Auth.getAccess() && !Auth.getRefresh()) return null;
  throw new Error(SIGNED_IN_ELSEWHERE);
}

/** Thrown by apiFetch after it has sent the browser to the login page. */
export class SessionExpired extends Error {
  constructor() {
    super("Session expired");
  }
}

/**
 * A new access token, or null when the session is over (the refresh token expired, was revoked or was
 * already used). Throws if the server couldn't answer, so a backend restart doesn't log anyone out.
 * `failed` is the access token the server just rejected.
 */
function refreshAccessToken(failed: string | null): Promise<string | null> {
  refreshing ??= withRefreshLock(async () => {
    // Another tab may have refreshed while this one waited: use its new token.
    const newer = newerTokenForSameUser(failed);
    if (newer) return newer;
    // Someone else signed in meanwhile: don't spend their refresh token on this request.
    const current = Auth.getAccess();
    if (current && current !== failed) throw new Error(SIGNED_IN_ELSEWHERE);
    // A missing access token is fine: the refresh token can still renew the session.
    const refreshToken = Auth.getRefresh();
    if (!refreshToken) return null;
    // Its own time limit, whatever the deadline of the request that started it: every request (and,
    // through the lock, every tab) waits on this one renewal, so a server that never answers mustn't
    // hold it forever. A deadline that runs out on one request leaves the renewal running for the others.
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), RENEWAL_TIMEOUT_MS);
    try {
      const res = await fetch(`${API}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
        signal: ctrl.signal,
      });
      // If the stored session changed while the request was out, it wins: never overwrite it.
      if (Auth.getRefresh() !== refreshToken) return afterSessionChange(failed);
      if (res.status === 401) {
        // A tab that doesn't take the lock can win the race for the single-use token, and store its new
        // one a moment after this 401 arrives: a browser without Web Locks, or a page of the old
        // frontend, which shares these tokens during the move. Wait briefly for it before giving up.
        for (let i = 0; i < 5; i++) {
          await sleep(200);
          if (Auth.getRefresh() !== refreshToken) return afterSessionChange(failed);
        }
        return null;
      }
      if (!res.ok) throw new Error("Couldn't renew your session. Try again.");
      const data = (await res.json()) as TokenResponse;
      Auth.set(data.access_token, data.refresh_token);
      return data.access_token;
    } catch (e) {
      // Too slow is an error, not a logout: the session may still be fine.
      if (ctrl.signal.aborted && e instanceof Error && e.name === "AbortError") throw new Error(RENEWAL_TOO_SLOW);
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

export async function apiFetch(path: string, opts: RequestInit = {}): Promise<Response> {
  const headers = new Headers(opts.headers);
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const token = Auth.getAccess();
  if (token) headers.set("Authorization", `Bearer ${token}`);

  let res = await fetch(API + path, { ...opts, headers });

  if (res.status === 401 && Auth.getRefresh()) {
    const fresh = await refreshAccessToken(token);
    // Requests that joined a refresh already under way check the result is for their own user too.
    if (fresh && token && tokenUser(fresh) !== tokenUser(token)) throw new Error(SIGNED_IN_ELSEWHERE);
    if (!fresh) {
      Auth.clear();
      redirectToLogin(currentPath());
      throw new SessionExpired();
    }
    headers.set("Authorization", `Bearer ${fresh}`);
    res = await fetch(API + path, { ...opts, headers });
  }
  return res;
}

/**
 * POST without the stored session, for signing in and registering. A 401 there means wrong details,
 * not an expired session: nothing is renewed or cleared, and the signed-in account's token isn't sent.
 */
export const postWithoutSession = (path: string, body: unknown) =>
  withDeadline(LOAD_TIMEOUT_MS, async (signal) => {
    const res = await fetch(API + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    // The body is read within the deadline too; the caller gets a copy that is already in memory.
    const text = await res.text();
    return new Response(text === "" ? null : text, { status: res.status, statusText: res.statusText, headers: res.headers });
  });

/**
 * A save, create or delete from a page (apiFetch with `method`), with a deadline over the request,
 * any token renewal and reading the body, so a server that never answers can't leave the page waiting
 * with its controls locked. The caller gets a copy of the response that is already in memory. On
 * TimedOut the change may still have been made.
 */
export const apiSend = (method: "POST" | "PUT" | "DELETE", path: string, body?: unknown, timeoutMs = LOAD_TIMEOUT_MS) =>
  withDeadline(timeoutMs, async (signal) => {
    const res = await apiFetch(path, { method, body: body === undefined ? undefined : JSON.stringify(body), signal });
    const text = await res.text();
    return new Response(text === "" ? null : text, { status: res.status, statusText: res.statusText, headers: res.headers });
  });

export const apiGet = (path: string) => apiFetch(path);
export const apiPost = (path: string, body: unknown) =>
  apiFetch(path, { method: "POST", body: JSON.stringify(body) });
export const apiPut = (path: string, body: unknown) =>
  apiFetch(path, { method: "PUT", body: JSON.stringify(body) });
export const apiDelete = (path: string) => apiFetch(path, { method: "DELETE" });

/** Reads FastAPI's error message from a failed response. */
export async function errorDetail(res: Response, fallback = "Error"): Promise<string> {
  // The rate limiter's reply has no `detail`.
  if (res.status === 429) return "Too many requests. Wait a minute and try again.";
  try {
    const data = await res.json();
    if (typeof data.detail === "string") return data.detail;
    if (Array.isArray(data.detail) && data.detail[0]?.msg) return data.detail[0].msg;
  } catch {
    // not JSON
  }
  return fallback;
}

/** A failed API request, with its HTTP status, so pages can tell "not found" from "couldn't load". */
export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** GET a JSON response. Throws ApiError for an error status, or a plain Error if the server can't be reached. */
/**
 * GET JSON; throws ApiError for an error status. With `timeoutMs`, the request (body included) is
 * cancelled and throws once that time is up, so a check that never answers can't stall a polling loop.
 */
export function getJson<T>(path: string, timeoutMs = LOAD_TIMEOUT_MS): Promise<T> {
  return withDeadline(timeoutMs, async (signal) => {
    const res = await apiFetch(path, { signal });
    if (!res.ok) throw new ApiError(res.status, await errorDetail(res));
    return (await res.json()) as T;
  });
}

/**
 * Runs a request that must finish within `ms`, reading the body and any token renewal included. Past
 * that the promise rejects (and the request is aborted), so a server that never answers ends in an
 * error instead of waiting forever. A renewal under way carries on for the other requests sharing it.
 */
export function withDeadline<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ctrl = new AbortController();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      ctrl.abort();
      reject(new TimedOut());
    }, ms);
    run(ctrl.signal).then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/** A request that didn't finish within its deadline (see withDeadline). */
export class TimedOut extends Error {
  constructor() {
    super("The server took too long to answer.");
  }
}

/** How long loading a page's data may take before the page shows its load error. */
export const LOAD_TIMEOUT_MS = 20_000;

/**
 * How long one status check may take before it counts as a failed check. Short, because a page gives
 * up only after several failed checks in a row, and the person is waiting on the verdict meanwhile.
 */
export const CHECK_TIMEOUT_MS = 5_000;

/** How long renewing the session may take (see refreshAccessToken). */
export const RENEWAL_TIMEOUT_MS = 15_000;

/**
 * The signed-in user, or null when signed out. With `fresh`, asks the server instead of using the copy
 * saved at login, so an invalid session or a changed role shows up. Throws if the server can't answer.
 */
export async function loadCurrentUser(fresh = false): Promise<User | null> {
  if (!Auth.isLoggedIn()) return null;
  const cached = Auth.getUser();
  if (cached && !fresh) return cached;
  const res = await apiGet("/auth/me");
  if (res.status === 401) {
    // The token is no good and there was no refresh token to renew it.
    Auth.clear();
    return null;
  }
  if (!res.ok) throw new Error(await errorDetail(res, "Couldn't load your account."));
  const user = (await res.json()) as User;
  Auth.setUser(user);
  return user;
}

export async function logout() {
  // Revoke the refresh token server-side so it can't be reused after logout.
  const refreshToken = Auth.getRefresh();
  if (refreshToken) {
    try {
      await fetch(`${API}/auth/logout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
    } catch {
      // Log out locally even if the server call fails.
    }
  }
  Auth.clear();
  // A full page load on purpose: it drops every bit of in-memory state from the signed-in session.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.href = "/login/";
}

function currentPath() {
  return window.location.pathname + window.location.search;
}

export function redirectToLogin(next = "") {
  // A full page load on purpose: this also runs outside React (from apiFetch), after the session is cleared.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.href = `/login/${next ? "?next=" + encodeURIComponent(next) : ""}`;
}

/** Only a path on this site is allowed as a redirect target after login. */
export function safeNext(next: string | null): string {
  const n = next ?? "";
  if (!n.startsWith("/")) return "/";
  // Let the browser's URL parser decide where it really goes: it reads "\" as "/" and drops tabs and
  // newlines, so "/\evil.example" or "/\t/evil.example" would otherwise leave the site.
  try {
    const url = new URL(n, window.location.origin);
    return url.origin === window.location.origin ? url.pathname + url.search + url.hash : "/";
  } catch {
    return "/";
  }
}
