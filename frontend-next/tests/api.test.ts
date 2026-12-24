// Tests for the session handling in lib/api.ts: renewing the access token on a 401, sharing one
// renewal between requests and tabs, and never reusing or overwriting another user's session.
// Run with `npm test` (Node's built-in test runner; Node 22 runs TypeScript files directly).
//
// There is no browser here, so localStorage, window.location, fetch and navigator.locks are small
// fakes. "Another tab" is simulated by changing the stored tokens while a request is in flight,
// which is exactly what a second tab sharing localStorage does.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { apiFetch, errorDetail, safeNext, SessionExpired } from "../lib/api.ts";

// ── Fakes ────────────────────────────────────────────────────────────────────

const store = new Map<string, string>();
globalThis.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: () => null,
  length: 0,
} as Storage;

const location = { href: "", pathname: "/submissions/", search: "", origin: "http://localhost" };
globalThis.window = { location } as unknown as Window & typeof globalThis;

type Handler = (path: string, auth: string | null, init: RequestInit) => Response | Promise<Response>;
let handler: Handler;
let refreshCalls = 0;
globalThis.fetch = async (input: RequestInfo | URL, init: RequestInit = {}) => {
  const path = String(input);
  if (path === "/api/auth/refresh") refreshCalls++;
  const auth = new Headers(init.headers).get("Authorization")?.replace("Bearer ", "") ?? null;
  return handler(path, auth, init);
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A token the code can read the user from, like the backend's JWTs (signature not checked here). */
const jwt = (sub: number, n: number) =>
  ["e30", Buffer.from(JSON.stringify({ sub: String(sub), n })).toString("base64url"), "sig"].join(".");
const A1 = jwt(5, 1); // user 5, expired
const A2 = jwt(5, 2); // user 5, renewed
const A3 = jwt(5, 3); // user 5, renewed by another tab
const B1 = jwt(9, 1); // user 9

function signIn(access: string | null, refresh: string | null) {
  store.clear();
  if (access) store.set("access_token", access);
  if (refresh) store.set("refresh_token", refresh);
}

/** Web Locks with one queue, as browsers do per origin. */
function withLocks(on: boolean) {
  let tail: Promise<unknown> = Promise.resolve();
  const locks = on
    ? {
        request: (_name: string, fn: () => Promise<unknown>) => {
          const run = tail.then(() => fn());
          tail = run.catch(() => {});
          return run;
        },
      }
    : undefined;
  Object.defineProperty(navigator, "locks", { configurable: true, value: locks });
}

beforeEach(() => {
  store.clear();
  location.href = "";
  refreshCalls = 0;
  withLocks(true);
});

// ── Renewing on a 401 ────────────────────────────────────────────────────────

test("a 401 renews the token once and retries the request", async () => {
  signIn(A1, "R1");
  handler = (path, auth) => {
    if (path === "/api/auth/refresh") return json(200, { access_token: A2, refresh_token: "R2", token_type: "bearer" });
    return auth === A2 ? json(200, []) : json(401, {});
  };
  const res = await apiFetch("/books");
  assert.equal(res.status, 200);
  assert.equal(refreshCalls, 1);
  assert.equal(store.get("access_token"), A2);
  assert.equal(store.get("refresh_token"), "R2");
});

test("requests that get a 401 together share one renewal (refresh tokens are single-use)", async () => {
  signIn(A1, "R1");
  handler = async (path, auth) => {
    if (path === "/api/auth/refresh") {
      await sleep(20);
      return json(200, { access_token: A2, refresh_token: "R2", token_type: "bearer" });
    }
    return auth === A2 ? json(200, []) : json(401, {});
  };
  const results = await Promise.all([apiFetch("/a"), apiFetch("/b"), apiFetch("/c")]);
  assert.deepEqual(results.map((r) => r.status), [200, 200, 200]);
  assert.equal(refreshCalls, 1);
});

test("a rejected renewal ends the session: tokens cleared, sent to login", async () => {
  signIn(A1, "R1");
  handler = (path) => (path === "/api/auth/refresh" ? json(401, {}) : json(401, {}));
  await assert.rejects(apiFetch("/books"), SessionExpired);
  assert.equal(store.size, 0);
  assert.equal(location.href, "/login/?next=%2Fsubmissions%2F");
});

test("a server error while renewing keeps the session (no logout on a backend restart)", async () => {
  signIn(A1, "R1");
  handler = (path) => (path === "/api/auth/refresh" ? json(503, {}) : json(401, {}));
  await assert.rejects(apiFetch("/books"), (e: Error) => !(e instanceof SessionExpired));
  assert.equal(store.get("refresh_token"), "R1");
  assert.equal(location.href, "");
});

test("a missing access token is renewed from the refresh token", async () => {
  signIn(null, "R1");
  handler = (path, auth) => {
    if (path === "/api/auth/refresh") return json(200, { access_token: A2, refresh_token: "R2", token_type: "bearer" });
    return auth === A2 ? json(200, []) : json(401, {});
  };
  assert.equal((await apiFetch("/me")).status, 200);
});

// ── Other tabs ───────────────────────────────────────────────────────────────

test("another tab already renewed the session: its token is used, no second renewal", async () => {
  signIn(A1, "R1");
  handler = (path, auth) => {
    if (auth === A1) {
      signIn(A3, "R3"); // the other tab finished renewing while this request was out
      return json(401, {});
    }
    return auth === A3 ? json(200, []) : json(500, {});
  };
  assert.equal((await apiFetch("/books")).status, 200);
  assert.equal(refreshCalls, 0);
});

test("someone else signed in meanwhile: not retried as them, their session left alone", async () => {
  signIn(A1, "R1");
  handler = (_path, auth) => {
    if (auth === A1) signIn(B1, "RB");
    return json(401, {});
  };
  await assert.rejects(apiFetch("/books"), /signed in again in another tab/);
  assert.equal(refreshCalls, 0);
  assert.equal(store.get("access_token"), B1);
  assert.equal(store.get("refresh_token"), "RB");
});

test("the session changes while the renewal is out (same user): the other tab's tokens win", async () => {
  signIn(A1, "R1");
  handler = (path, auth) => {
    if (path === "/api/auth/refresh") {
      signIn(A3, "R3"); // another tab stored a fresh pair meanwhile
      return json(200, { access_token: A2, refresh_token: "R2", token_type: "bearer" });
    }
    return auth === A3 ? json(200, []) : json(401, {});
  };
  assert.equal((await apiFetch("/books")).status, 200);
  assert.equal(store.get("access_token"), A3, "the other tab's session must not be overwritten");
  assert.equal(store.get("refresh_token"), "R3");
});

test("someone else signs in while the renewal is out: no request continues under either account", async () => {
  signIn(A1, "R1");
  handler = async (path, auth) => {
    if (path === "/api/auth/refresh") {
      signIn(B1, "RB");
      return json(200, { access_token: A2, refresh_token: "R2", token_type: "bearer" });
    }
    return auth === A1 ? json(401, {}) : json(200, []);
  };
  await assert.rejects(apiFetch("/books"), /signed in again in another tab/);
  assert.equal(store.get("access_token"), B1);
  assert.equal(store.get("refresh_token"), "RB");
});

test("a request that joins a renewal checks the new token is for its own user", async () => {
  signIn(A1, "R1");
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  handler = async (path, auth) => {
    if (path === "/api/auth/refresh") {
      await gate;
      return json(200, { access_token: A2, refresh_token: "R2", token_type: "bearer" });
    }
    return auth === A2 ? json(200, []) : json(401, {});
  };
  const first = apiFetch("/a"); // user 5's request starts the renewal
  await sleep(5);
  store.set("access_token", B1); // user 9's token is in storage when the next request starts
  const second = apiFetch("/b"); // 401 with B1, joins the renewal under way for user 5
  await sleep(5);
  release();
  assert.equal((await first).status, 200);
  await assert.rejects(second, /signed in again in another tab/);
});

test("logged out in another tab during the renewal: the normal logged-out path", async () => {
  signIn(A1, "R1");
  handler = (path) => {
    if (path === "/api/auth/refresh") {
      store.clear(); // the other tab logged out
      return json(401, {});
    }
    return json(401, {});
  };
  await assert.rejects(apiFetch("/books"), SessionExpired);
  assert.equal(location.href, "/login/?next=%2Fsubmissions%2F");
});

test("without Web Locks, a tab that loses the renewal race uses the winner's token", async () => {
  withLocks(false);
  signIn(A1, "R1");
  handler = (path, auth) => {
    if (path === "/api/auth/refresh") {
      // The single-use token was just spent by the other tab, which stores its new pair a moment later.
      setTimeout(() => signIn(A3, "R3"), 100);
      return json(401, {});
    }
    return auth === A3 ? json(200, []) : json(401, {});
  };
  assert.equal((await apiFetch("/books")).status, 200);
  assert.equal(location.href, "", "must not be sent to login");
});

// ── Two real tabs ────────────────────────────────────────────────────────────
// Each tab is its own copy of lib/api.ts (its own in-memory state), sharing only localStorage and
// navigator.locks, as two browser tabs do. The server spends each refresh token once.

const openTab = () => import(`../lib/api.ts?tab=${Math.random()}`) as Promise<typeof import("../lib/api.ts")>;

function singleUseRefreshServer() {
  const valid = new Set(["R1"]);
  let issued = 0;
  handler = async (path, auth, init) => {
    if (path === "/api/auth/refresh") {
      const { refresh_token } = JSON.parse(String(init.body));
      await sleep(20);
      if (!valid.delete(refresh_token)) return json(401, {}); // already used
      issued++;
      valid.add(`R${issued + 1}`);
      return json(200, { access_token: jwt(5, 10 + issued), refresh_token: `R${issued + 1}`, token_type: "bearer" });
    }
    return auth && auth !== A1 ? json(200, []) : json(401, {});
  };
}

test("two tabs renewing at once: the lock lets only one spend the refresh token, both carry on", async () => {
  signIn(A1, "R1");
  singleUseRefreshServer();
  const [tab1, tab2] = await Promise.all([openTab(), openTab()]);
  const results = await Promise.all([tab1.apiFetch("/a"), tab2.apiFetch("/b")]);
  assert.deepEqual(results.map((r) => r.status), [200, 200]);
  assert.equal(refreshCalls, 1, "the second tab must wait for the lock and reuse the new token");
  assert.equal(location.href, "");
});

test("two tabs renewing at once without Web Locks: the losing tab uses the winner's token, nobody is logged out", async () => {
  withLocks(false);
  signIn(A1, "R1");
  singleUseRefreshServer();
  const [tab1, tab2] = await Promise.all([openTab(), openTab()]);
  const results = await Promise.all([tab1.apiFetch("/a"), tab2.apiFetch("/b")]);
  assert.deepEqual(results.map((r) => r.status), [200, 200]);
  assert.equal(location.href, "", "must not be sent to login");
  assert.ok(store.get("refresh_token"), "the session must survive");
});

// ── Smaller helpers ──────────────────────────────────────────────────────────

test("a caller's Content-Type is kept", async () => {
  signIn(A1, "R1");
  let seen: string | null = null;
  handler = (_path, _auth, init) => {
    seen = new Headers(init.headers).get("Content-Type");
    return json(200, {});
  };
  await apiFetch("/upload", { method: "POST", headers: { "Content-Type": "text/plain" }, body: "x" });
  assert.equal(seen, "text/plain");
});

test("errorDetail reads FastAPI's message, and explains a 429", async () => {
  assert.equal(await errorDetail(json(400, { detail: "Bad title." })), "Bad title.");
  assert.equal(await errorDetail(json(422, { detail: [{ msg: "field required" }] })), "field required");
  assert.match(await errorDetail(json(429, { error: "Rate limit exceeded" })), /Too many requests/);
});

test("safeNext only allows paths on this site", () => {
  assert.equal(safeNext("/books/?x=1#top"), "/books/?x=1#top");
  for (const bad of [null, "", "books", "//evil.example", "/\\evil.example", "/\t/evil.example", "https://evil.example/"]) {
    assert.equal(safeNext(bad), "/", String(bad));
  }
});
