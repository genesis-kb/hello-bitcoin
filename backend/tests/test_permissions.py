"""
Roles and permissions (#30): each route gives each role the right answer.

Runs against an in-memory SQLite database with the real app and routes, so it
needs no Postgres, Redis or Docker:
    pytest backend/tests/test_permissions.py
"""

import os

os.environ.setdefault("APP_ENV", "test")

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from auth import create_access_token, hash_password
from db import Base, get_db
from limiter import limiter
from main import app
from models import Book, BookChapter, Conference, Problem, Submission, TestCase, User

ROLES = ["user", "author", "author2", "reviewer", "admin"]


class _FakeQueue:
    """Stands in for the ARQ Redis pool: submissions are accepted, never judged."""

    async def enqueue_job(self, *args, **kwargs):
        return None

    async def set(self, *args, **kwargs):  # stream tickets
        return True


@pytest.fixture
async def env():
    engine = create_async_engine(
        "sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False}
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    Session = async_sessionmaker(engine, expire_on_commit=False)

    async def override_db():
        async with Session() as session:
            yield session

    ids = {}
    async with Session() as db:
        pw = hash_password("x-password")
        for name, role in [("user", "user"), ("author", "author"), ("author2", "author"),
                           ("reviewer", "reviewer"), ("admin", "admin"), ("admin2", "admin")]:
            u = User(username=name, email=f"{name}@example.com", password_hash=pw, role=role)
            db.add(u)
            await db.flush()
            ids[name] = u.id
        pub_book = Book(title="Pub Book", slug="pub-book", author="", description="", is_published=True)
        draft_book = Book(title="Draft Book", slug="draft-book", author="", description="", is_published=False)
        db.add_all([pub_book, draft_book])
        await db.flush()
        ch = BookChapter(book_id=pub_book.id, number=1, title="One", description="")
        draft_ch = BookChapter(book_id=draft_book.id, number=1, title="One", description="")
        db.add_all([ch, draft_ch])
        db.add_all([
            Conference(name="Pub Conf", slug="pub-conf", description="", year=2024, is_published=True),
            Conference(name="Draft Conf", slug="draft-conf", description="", year=2024, is_published=False),
        ])
        await db.flush()
        ids["pub_book"], ids["draft_book"], ids["chapter"], ids["draft_chapter"] = (
            pub_book.id, draft_book.id, ch.id, draft_ch.id)

        def problem(pid, published, owner):
            return Problem(id=pid, title=pid, source_type="book", book_chapter_id=ch.id, description="",
                           starter_code={}, wrapper_code={}, checker_code="", time_limit=1.0,
                           memory_limit=256, is_published=published,
                           created_by=ids[owner] if owner else None)

        db.add_all([
            problem("pub", True, "admin"),
            problem("author-draft", False, "author"),
            problem("author-live", True, "author"),
            problem("other-draft", False, "author2"),
            problem("legacy-draft", False, None),
        ])
        # A problem in the draft book's chapter, with a submission, for the delete checks.
        db.add(Problem(id="in-draft-book", title="x", source_type="book", book_chapter_id=draft_ch.id,
                       description="", starter_code={}, wrapper_code={}, checker_code="", time_limit=1.0,
                       memory_limit=256, is_published=False, created_by=ids["admin"]))
        await db.flush()
        for pid in ["pub", "author-draft", "author-live", "other-draft", "legacy-draft"]:
            tc = TestCase(problem_id=pid, input="1", expected_output="1", is_sample=False, points=1, order_index=0)
            db.add(tc)
            await db.flush()
            ids[f"tc:{pid}"] = tc.id
        for key, pid in [("sub_live", "author-live"), ("sub_pub", "pub"), ("sub_draft_book", "in-draft-book")]:
            s = Submission(user_id=ids["user"], problem_id=pid, language="python3", source="print(1)",
                           status="DONE")
            db.add(s)
            await db.flush()
            ids[key] = s.id
        await db.commit()

    app.dependency_overrides[get_db] = override_db
    limiter.enabled = False
    app.state.redis_pool = _FakeQueue()
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://test/api") as client:

        def headers(role):
            if role == "anon":
                return {}
            return {"Authorization": f"Bearer {create_access_token(ids[role], 'ignored')}"}

        async def call(role, method, path, json=None):
            return await client.request(method, path, headers=headers(role), json=json)

        yield {"call": call, "ids": ids, "Session": Session}

    app.dependency_overrides.pop(get_db, None)
    limiter.enabled = True
    await engine.dispose()


async def _statuses(env, method, path, json=None, roles=ROLES):
    return {role: (await env["call"](role, method, path, json)).status_code for role in roles}


async def _problem_ids(env, role, path):
    res = await env["call"](role, "GET", path)
    assert res.status_code == 200, res.text
    items = res.json()
    items = items["problems"] if isinstance(items, dict) else items
    return {p["id"] for p in items}


# ── Seeing problems ───────────────────────────────────────────────────────────

async def test_problem_lists_show_unpublished_only_to_reviewers_admins_and_their_author(env):
    published = {"pub", "author-live"}
    every = published | {"author-draft", "other-draft", "legacy-draft", "in-draft-book"}
    assert await _problem_ids(env, "anon", "/problems") == published
    assert await _problem_ids(env, "user", "/problems") == published
    assert await _problem_ids(env, "author", "/problems") == published | {"author-draft"}
    assert await _problem_ids(env, "author2", "/problems") == published | {"other-draft"}
    assert await _problem_ids(env, "reviewer", "/problems") == every
    assert await _problem_ids(env, "admin", "/problems") == every


async def test_book_problem_lists_and_chapter_detail_follow_the_same_rule(env):
    # The chapter page was a 500 for everyone but admins before #30.
    for path in ["/books/pub-book/problems", "/books/pub-book/chapters/1"]:
        assert await _problem_ids(env, "anon", path) == {"pub", "author-live"}
        assert await _problem_ids(env, "user", path) == {"pub", "author-live"}
        assert await _problem_ids(env, "author", path) == {"pub", "author-live", "author-draft"}
        assert "legacy-draft" in await _problem_ids(env, "reviewer", path)


async def test_an_author_can_open_and_submit_to_their_own_draft(env):
    assert await _statuses(env, "GET", "/problems/author-draft") == {
        "user": 404, "author": 200, "author2": 404, "reviewer": 200, "admin": 200}
    body = {"problem_id": "author-draft", "language": "python3", "source": "print(1)"}
    assert await _statuses(env, "POST", "/submissions", body) == {
        "user": 404, "author": 201, "author2": 404, "reviewer": 201, "admin": 201}


async def test_unpublished_books_and_conferences_only_for_reviewers_and_admins(env):
    statuses = await _statuses(env, "GET", "/books/draft-book")
    assert statuses == {"user": 404, "author": 404, "author2": 404, "reviewer": 200, "admin": 200}
    statuses = await _statuses(env, "GET", "/conferences/draft-conf")
    assert statuses == {"user": 404, "author": 404, "author2": 404, "reviewer": 200, "admin": 200}
    books = (await env["call"]("reviewer", "GET", "/books")).json()
    assert {b["slug"] for b in books} == {"pub-book", "draft-book"}
    books = (await env["call"]("author", "GET", "/books")).json()
    assert {b["slug"] for b in books} == {"pub-book"}


# ── Seeing submissions ────────────────────────────────────────────────────────

async def test_authors_see_submissions_to_their_own_problems_only(env):
    ids = env["ids"]
    # The user's submission to the author's problem.
    assert await _statuses(env, "GET", f"/submissions/{ids['sub_live']}") == {
        "user": 200, "author": 200, "author2": 403, "reviewer": 200, "admin": 200}
    # The user's submission to the admin's problem.
    assert await _statuses(env, "GET", f"/submissions/{ids['sub_pub']}") == {
        "user": 200, "author": 403, "author2": 403, "reviewer": 200, "admin": 200}
    assert (await env["call"]("author", "POST", f"/submissions/{ids['sub_live']}/stream-ticket")).status_code == 201
    assert (await env["call"]("author2", "POST", f"/submissions/{ids['sub_live']}/stream-ticket")).status_code == 403


async def test_all_submissions_list(env):
    assert await _statuses(env, "GET", "/admin/submissions", roles=["user"]) == {"user": 403}
    mine = (await env["call"]("author", "GET", "/admin/submissions")).json()
    assert {s["problem_id"] for s in mine} == {"author-live"}
    every = (await env["call"]("reviewer", "GET", "/admin/submissions")).json()
    assert {s["problem_id"] for s in every} == {"author-live", "pub", "in-draft-book"}


# ── Admin pages ───────────────────────────────────────────────────────────────

async def test_dashboard_users_and_roles(env):
    ids = env["ids"]
    assert (await env["call"]("anon", "GET", "/admin/stats")).status_code in (401, 403)
    assert await _statuses(env, "GET", "/admin/stats") == {
        "user": 403, "author": 403, "author2": 403, "reviewer": 200, "admin": 200}
    assert await _statuses(env, "GET", "/admin/users") == {
        "user": 403, "author": 403, "author2": 403, "reviewer": 403, "admin": 200}
    path = f"/admin/users/{ids['user']}/role"
    assert (await env["call"]("reviewer", "PUT", path, {"role": "author"})).status_code == 403
    for role in ["author", "reviewer", "admin", "user"]:
        res = await env["call"]("admin", "PUT", path, {"role": role})
        assert res.status_code == 200 and res.json()["role"] == role
    assert (await env["call"]("admin", "PUT", path, {"role": "superuser"})).status_code == 422
    assert (await env["call"]("admin", "PUT", f"/admin/users/{ids['admin']}/role", {"role": "user"})).status_code == 400


async def test_me_lists_the_users_permissions(env):
    me = (await env["call"]("author", "GET", "/auth/me")).json()
    assert me["role"] == "author" and me["permissions"] == ["problems.create"]
    me = (await env["call"]("user", "GET", "/auth/me")).json()
    assert me["permissions"] == []
    me = (await env["call"]("admin", "GET", "/auth/me")).json()
    assert {"users.manage", "content.delete", "problems.publish"} <= set(me["permissions"])


async def test_books_chapters_and_conferences(env):
    ids = env["ids"]
    book = {"title": "New", "slug": "new-book", "author": "", "description": "", "is_published": False}
    assert await _statuses(env, "POST", "/admin/books", book, roles=["user", "author", "reviewer"]) == {
        "user": 403, "author": 403, "reviewer": 201}
    conf = {"name": "New", "slug": "new-conf", "description": "", "year": 2025, "is_published": False}
    assert await _statuses(env, "POST", "/admin/conferences", conf, roles=["author", "reviewer"]) == {
        "author": 403, "reviewer": 201}
    chapter = {"number": 2, "title": "Two", "description": ""}
    assert await _statuses(env, "POST", f"/admin/books/{ids['pub_book']}/chapters", chapter,
                           roles=["author", "reviewer"]) == {"author": 403, "reviewer": 201}
    assert (await env["call"]("reviewer", "PUT", f"/admin/books/{ids['pub_book']}", {"title": "Renamed"})).status_code == 200
    # Deleting is for admins only.
    new_book = (await env["call"]("admin", "GET", "/books/new-book")).json()
    assert (await env["call"]("reviewer", "DELETE", f"/admin/books/{new_book['id']}")).status_code == 403
    assert (await env["call"]("admin", "DELETE", f"/admin/books/{new_book['id']}")).status_code == 204


async def test_deleting_a_book_or_chapter_whose_problems_have_submissions_is_refused(env):
    ids = env["ids"]
    res = await env["call"]("admin", "DELETE", f"/admin/books/{ids['draft_book']}")
    assert res.status_code == 409, res.text
    res = await env["call"]("admin", "DELETE", f"/admin/chapters/{ids['draft_chapter']}")
    assert res.status_code == 409, res.text
    async with env["Session"]() as db:
        assert await db.get(Book, ids["draft_book"]) is not None
        assert await db.get(Problem, "in-draft-book") is not None


async def test_deleting_a_conference_whose_problems_have_submissions_is_refused(env):
    ids = env["ids"]
    async with env["Session"]() as db:
        conf = (await db.execute(select(Conference).where(Conference.slug == "pub-conf"))).scalar_one()
        db.add(Problem(id="talk", title="talk", source_type="conference", conference_id=conf.id,
                       description="", starter_code={}, wrapper_code={}, checker_code="", time_limit=1.0,
                       memory_limit=256, is_published=True, created_by=ids["admin"]))
        db.add(Submission(user_id=ids["user"], problem_id="talk", language="python3", source="x", status="DONE"))
        await db.commit()
        conf_id = conf.id
    res = await env["call"]("admin", "DELETE", f"/admin/conferences/{conf_id}")
    assert res.status_code == 409, res.text


# ── Writing problems ──────────────────────────────────────────────────────────

def _new_problem(title, published=False):
    return {"title": title, "source_type": "book", "book_chapter_id": None, "is_published": published}


async def test_authors_create_problems_but_cannot_publish_them(env):
    assert (await env["call"]("user", "POST", "/admin/problems", _new_problem("By User"))).status_code == 403
    res = await env["call"]("author", "POST", "/admin/problems", _new_problem("By Author"))
    assert res.status_code == 201 and res.json()["is_published"] is False
    async with env["Session"]() as db:
        assert (await db.get(Problem, "by-author")).created_by == env["ids"]["author"]
    res = await env["call"]("author", "POST", "/admin/problems", _new_problem("Author Publishes", True))
    assert res.status_code == 403
    res = await env["call"]("reviewer", "POST", "/admin/problems", _new_problem("Reviewer Publishes", True))
    assert res.status_code == 201 and res.json()["is_published"] is True


async def test_admin_problem_list_shows_authors_their_own(env):
    assert await _problem_ids(env, "author", "/admin/problems") == {"author-draft", "author-live"}
    assert "legacy-draft" in await _problem_ids(env, "reviewer", "/admin/problems")
    assert (await env["call"]("user", "GET", "/admin/problems")).status_code == 403


async def test_who_can_open_a_problem_in_the_editor(env):
    assert await _statuses(env, "GET", "/admin/problems/author-draft") == {
        "user": 403, "author": 200, "author2": 404, "reviewer": 200, "admin": 200}
    # Published: the author can still look at it, but not change it (next test).
    assert (await env["call"]("author", "GET", "/admin/problems/author-live")).status_code == 200
    # No created_by: reviewers and admins only.
    assert await _statuses(env, "GET", "/admin/problems/legacy-draft", roles=["author", "reviewer"]) == {
        "author": 404, "reviewer": 200}


async def test_authors_edit_their_drafts_but_not_published_problems(env):
    edit = {"description": "changed"}
    assert await _statuses(env, "PUT", "/admin/problems/author-draft", edit) == {
        "user": 403, "author": 200, "author2": 404, "reviewer": 200, "admin": 200}
    # Sending is_published: false (as the editor always does) is fine; true is refused.
    assert (await env["call"]("author", "PUT", "/admin/problems/author-draft",
                              {"description": "x", "is_published": False})).status_code == 200
    assert (await env["call"]("author", "PUT", "/admin/problems/author-draft",
                              {"is_published": True})).status_code == 403
    # Once published, only reviewers and admins change it, checker and wrapper included.
    assert (await env["call"]("author", "PUT", "/admin/problems/author-live", edit)).status_code == 403
    assert (await env["call"]("author", "PUT", "/admin/problems/author-live",
                              {"checker_code": "def check(i, e, a):\n    return True\n"})).status_code == 403
    assert (await env["call"]("reviewer", "PUT", "/admin/problems/author-draft",
                              {"is_published": True})).status_code == 200
    # Now published: the author is locked out of it too.
    assert (await env["call"]("author", "PUT", "/admin/problems/author-draft", edit)).status_code == 403


async def test_test_cases_follow_the_problem(env):
    ids = env["ids"]
    tc = {"input": "2", "expected_output": "2", "is_sample": False, "points": 1, "order_index": 1}
    assert await _statuses(env, "POST", "/admin/problems/author-draft/testcases", tc) == {
        "user": 403, "author": 201, "author2": 404, "reviewer": 201, "admin": 201}
    assert (await env["call"]("author", "POST", "/admin/problems/author-live/testcases", tc)).status_code == 403
    assert (await env["call"]("author", "PUT", f"/admin/testcases/{ids['tc:author-draft']}", tc)).status_code == 200
    assert (await env["call"]("author", "PUT", f"/admin/testcases/{ids['tc:author-live']}", tc)).status_code == 403
    assert (await env["call"]("author2", "PUT", f"/admin/testcases/{ids['tc:author-draft']}", tc)).status_code == 404
    assert (await env["call"]("author", "DELETE", f"/admin/testcases/{ids['tc:author-live']}")).status_code == 403
    assert (await env["call"]("author", "DELETE", f"/admin/testcases/{ids['tc:author-draft']}")).status_code == 204


async def test_only_admins_delete_problems(env):
    assert await _statuses(env, "DELETE", "/admin/problems/author-draft", roles=["author", "reviewer"]) == {
        "author": 403, "reviewer": 403}
    assert (await env["call"]("admin", "DELETE", "/admin/problems/author-draft")).status_code == 204


# ── Last admin ────────────────────────────────────────────────────────────────

async def test_the_last_active_admin_cannot_be_demoted(env):
    from routes.admin import _is_last_active_admin

    ids = env["ids"]
    async with env["Session"]() as db:
        admin2 = await db.get(User, ids["admin2"])
        assert not await _is_last_active_admin(db, admin2)
        (await db.get(User, ids["admin"])).is_active = False
        await db.commit()
        assert await _is_last_active_admin(db, admin2)
        assert not await _is_last_active_admin(db, await db.get(User, ids["reviewer"]))


def test_the_last_admin_check_locks_the_admin_rows_on_postgres():
    # Two admins demoting each other at once: the second must wait for the first.
    from sqlalchemy.dialects import postgresql

    from routes.admin import _ACTIVE_ADMIN_IDS

    sql = str(_ACTIVE_ADMIN_IDS.compile(dialect=postgresql.dialect()))
    assert sql.rstrip().endswith("ORDER BY users.id FOR UPDATE"), sql
