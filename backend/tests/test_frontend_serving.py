"""
Serving the Next.js build from FastAPI (frontend.py): pages, prefetch files,
old-URL redirects, the 404 page, and that /api stays with the API.

Uses a small fake build folder, so it runs without building the frontend:
    pytest backend/tests/test_frontend_serving.py
"""

import os

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from frontend import OLD_PAGES, mount_frontend, segment_file_path


def _write(root, rel, text):
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


@pytest.fixture
def build(tmp_path):
    out = tmp_path / "out"
    _write(out, "index.html", "home page")
    _write(out, "404.html", "not found page")
    _write(out, "login/index.html", "login page")
    _write(out, "book/index.html", "book page")
    _write(out, "__next.__PAGE__.txt", "home prefetch")
    _write(out, "book/__next._tree.txt", "book tree")
    _write(out, "book/__next.book/__PAGE__.txt", "book prefetch")
    _write(out, "admin/users/index.html", "users page")
    _write(out, "admin/users/__next.admin/users/__PAGE__.txt", "users prefetch")
    _write(tmp_path, "secret.txt", "outside the build")
    return out


@pytest.fixture
def client(build):
    app = FastAPI()

    @app.get("/api/ping")
    async def ping():
        return {"ok": True}

    assert mount_frontend(app, build)
    return TestClient(app)


def test_pages_are_served(client):
    assert client.get("/").text == "home page"
    assert client.get("/login/").text == "login page"
    assert client.get("/book/?slug=programming-bitcoin").text == "book page"


def test_page_without_trailing_slash_redirects(client):
    res = client.get("/login", follow_redirects=False)
    assert res.status_code in (307, 308)
    assert res.headers["location"].endswith("/login/")


def test_prefetch_files_are_found(client):
    # Asked for with dots, stored in folders.
    res = client.get("/book/__next.book.__PAGE__.txt?_rsc=abc")
    assert res.status_code == 200
    assert res.text == "book prefetch"
    assert client.get("/admin/users/__next.admin.users.__PAGE__.txt").text == "users prefetch"
    # Files stored under the name asked for are served as they are.
    assert client.get("/__next.__PAGE__.txt").text == "home prefetch"
    assert client.get("/book/__next._tree.txt").text == "book tree"


def test_missing_path_gets_the_404_page(client):
    res = client.get("/no-such-page/")
    assert res.status_code == 404
    assert res.text == "not found page"
    assert client.get("/book/__next.nothing.__PAGE__.txt").status_code == 404


def test_old_urls_redirect_with_their_query(client):
    res = client.get("/problem.html?id=ch01_field_add", follow_redirects=False)
    assert res.status_code == 301
    assert res.headers["location"] == "/problem/?id=ch01_field_add"
    res = client.get("/admin/problem_edit.html", follow_redirects=False)
    assert res.headers["location"] == "/admin/problem/"
    for old, new in OLD_PAGES.items():
        assert client.get(old, follow_redirects=False).headers["location"] == new


def test_api_routes_still_answer(client):
    assert client.get("/api/ping").json() == {"ok": True}


def test_unknown_api_paths_get_the_apis_json_404(client):
    for path in ["/api/nope", "/api", "/api/ping/extra"]:
        res = client.get(path)
        assert res.status_code == 404
        assert res.json() == {"detail": "Not Found"}, path
    # Other methods keep the 405 they had before, and other paths the 404 page.
    assert client.post("/api/ping").status_code == 405
    assert client.get("/apidocs/").text == "not found page"


def test_prefetch_mapping_stays_inside_the_build(client):
    assert client.get("/__next..secret.txt").status_code == 404
    assert client.get("/%2E%2E/secret.txt").status_code == 404


def test_segment_file_path():
    j = os.path.join
    assert segment_file_path(j("admin", "users", "__next.admin.users.__PAGE__.txt")) == j(
        "admin", "users", "__next.admin", "users", "__PAGE__.txt"
    )
    assert segment_file_path("__next.__PAGE__.txt") is None  # nothing to map
    assert segment_file_path(j("book", "index.txt")) is None


def test_no_build_means_api_only(tmp_path):
    app = FastAPI()
    assert mount_frontend(app, tmp_path / "missing") is False
    assert TestClient(app).get("/").status_code == 404
