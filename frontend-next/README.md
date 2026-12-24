# Hello Bitcoin frontend (Next.js)

The new frontend, replacing the plain HTML pages in `../frontend/` one page at a time.
Built with Next.js (App Router, TypeScript) and Tailwind CSS, as a **static export**: `npm run build`
writes plain files to `out/`, which FastAPI (or any static host) can serve. No Node server in production.
Until the switch-over (#23), FastAPI and Docker still serve the old `../frontend/`.

The design follows the redesign mocks: an orange rail on the left, Schibsted Grotesk and Fragment Mono.

## Run it locally

1. Start the backend on port 8001 (see the main README), for example `docker compose up`.
2. In this folder:

   ```bash
   npm install
   npm run dev
   ```

3. Open http://localhost:3000. In dev, requests to `/api/*` are forwarded to `http://localhost:8001`
   (set `API_ORIGIN` to point somewhere else).

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server on port 3000, with `/api` forwarded to FastAPI |
| `npm run lint` | ESLint |
| `npm run build` | Type-check and build the static site into `out/` |
| `npm test` | Tests for the session handling in `lib/api.ts` (Node's built-in test runner, no extra packages; needs Node 22.18+) |

## Layout

| Path | What it holds |
| --- | --- |
| `app/` | One folder per page. URLs end in `/` (`/login/`), and pages read ids from the query string (`/book/?slug=…`), since a static export can't serve unknown dynamic paths |
| `components/AppShell.tsx` | Page frame: the rail plus the login and admin guards |
| `components/Rail.tsx` | The orange rail, and the top bar and menu on phones |
| `components/Covers.tsx` | Book covers and conference badges |
| `components/CodeEditor.tsx` | CodeMirror 6 editor, keeping each language's code separately (read-only on the submission page; reports edits in the admin problem editor) |
| `components/Markdown.tsx` | Problem descriptions, rendered as React elements (no raw HTML) |
| `components/AdminSubmissionsTable.tsx` | Everyone's submissions, for the admin dashboard and the all-submissions page |
| `components/Verdict.tsx` | Verdict labels, languages, scores and date formats |
| `components/ui.tsx` | Page titles, back links, filter chips, buttons, table styles, problem rows with Solved / Attempted / Not started |
| `lib/api.ts` | API client: tokens, fetch with refresh on 401, login redirects (port of `frontend/app.js`) |

## Pages ported so far

- [x] Log in / Register (`/login/`)
- [x] Dashboard (`/`)
- [x] Books, book, conferences, conference (`/books/`, `/book/?slug=`, `/conferences/`, `/conference/?slug=`)
- [x] Problem page, split layout (`/problem/?id=`)
- [x] My submissions, submission (`/submissions/?problem=`, `/submission/?id=`); the submission page follows the verdict live
- [x] Admin dashboard, user management, all submissions (`/admin/`, `/admin/users/`, `/admin/submissions/?page=`)
- [x] Admin problem editor, in General / Code editors / Test cases tabs (`/admin/problem/?id=`, new problem without `id`)
