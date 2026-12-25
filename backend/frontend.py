"""
Serves the Next.js frontend (frontend-next/, built with `npm run build` to plain
files in frontend-next/out/) from FastAPI, on the same origin as the API.

Two things on top of plain static files:

- Prefetch files. When a link comes into view, Next.js asks for a small file per
  page segment, such as /admin/users/__next.admin.users.__PAGE__.txt, but the
  static export writes it as /admin/users/__next.admin/users/__PAGE__.txt. Hosts
  built for Next.js map one to the other; here NextStaticFiles does. Without it
  every link in view causes a failed (404) request, and prefetching never
  works, so each click waits for the page's data instead of using what was
  fetched ahead.
- Old page URLs. The previous frontend used /problem.html?id=…, /book.html?slug=…
  and so on. Those redirect to the new pages with the same query string, so
  bookmarks and shared links keep working.
"""

import logging
import os
import re
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import RedirectResponse, Response
from starlette.staticfiles import StaticFiles

logger = logging.getLogger(__name__)

# The old frontend's pages and the routes that replaced them. The query parameters
# (id, slug, problem, page, next) are the same on both.
OLD_PAGES = {
    "/login.html": "/login/",
    "/books.html": "/books/",
    "/book.html": "/book/",
    "/conferences.html": "/conferences/",
    "/conference.html": "/conference/",
    "/problem.html": "/problem/",
    "/submissions.html": "/submissions/",
    "/submission.html": "/submission/",
    "/admin/problem_edit.html": "/admin/problem/",
    "/admin/submissions.html": "/admin/submissions/",
    "/admin/users.html": "/admin/users/",
}

# __next.<segment>.<segment>….txt, the name a prefetch request asks for.
_SEGMENT_FILE = re.compile(r"__next\.(.+)\.txt")


def segment_file_path(path: str) -> str | None:
    """
    The path the static export uses for a prefetch file, or None if `path` isn't
    one that needs mapping. The first segment stays in the folder name and the
    rest become folders: __next.admin.users.__PAGE__.txt is stored as
    __next.admin/users/__PAGE__.txt. Splitting on dots can't produce "..", and
    StaticFiles still checks the result stays inside the build folder.
    """
    head, name = os.path.split(path)
    match = _SEGMENT_FILE.fullmatch(name)
    if not match or "." not in match.group(1):
        return None
    first, *rest = match.group(1).split(".")
    return os.path.join(head, f"__next.{first}", *rest) + ".txt"


class NextStaticFiles(StaticFiles):
    """
    StaticFiles that also finds Next.js prefetch files (see segment_file_path), and
    leaves /api/… paths no API route matched to the API's own JSON 404.
    """

    async def get_response(self, path: str, scope) -> Response:
        # Only GET and HEAD: other methods keep StaticFiles' 405, as before the Next.js build.
        if scope["method"] in ("GET", "HEAD") and path.replace(os.sep, "/").split("/", 1)[0] == "api":
            raise HTTPException(status_code=404)
        return await super().get_response(path, scope)

    def lookup_path(self, path: str) -> tuple[str, os.stat_result | None]:
        full_path, stat_result = super().lookup_path(path)
        if stat_result is None:
            mapped = segment_file_path(path)
            if mapped is not None:
                return super().lookup_path(mapped)
        return full_path, stat_result


def _redirect_to(target: str):
    async def redirect(request: Request) -> RedirectResponse:
        query = request.url.query
        return RedirectResponse(f"{target}?{query}" if query else target, status_code=301)

    return redirect


def mount_frontend(app: FastAPI, directory: Path) -> bool:
    """
    Adds the old-URL redirects and serves `directory` at /. Call after the API
    routes, so /api/… is matched first. Returns False (API-only mode) if the
    build folder doesn't exist.
    """
    if not (directory / "index.html").is_file():
        logger.warning(
            "Frontend build not found at %s; API-only mode. "
            "Build it with: cd frontend-next && npm ci && npm run build",
            directory,
        )
        return False
    for old, new in OLD_PAGES.items():
        app.add_api_route(old, _redirect_to(new), methods=["GET", "HEAD"], include_in_schema=False)
    # html=True serves index.html for folders (/login/) and 404.html for missing paths.
    app.mount("/", NextStaticFiles(directory=str(directory), html=True), name="frontend")
    logger.info("Serving frontend from %s", directory)
    return True
