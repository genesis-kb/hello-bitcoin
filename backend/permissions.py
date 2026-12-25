"""
Roles and permissions (genesis-kb/hello-bitcoin#30).

Four fixed roles. The map lives in code, not in the database: the roles don't
change at runtime, and a code change gets reviewed.

  user      solves problems, sees own submissions
  author    also writes problems: creates them and edits them while unpublished
  reviewer  also edits and publishes any problem, manages books, chapters and
            conferences, sees all submissions
  admin     also deletes content and manages users and roles

Authors run code on the judge: a problem's wrapper and checker run next to every
submission (services/judging.py). So the sandbox hardening (#7, #9) now also
protects against partly trusted people, and two rules keep review meaningful:
an author can't publish, and an author can't change a problem once it is
published (only a reviewer or admin can, or unpublish it first).
"""

from fastapi import Depends, HTTPException
from sqlalchemy import or_

from auth import get_current_user
from models import Problem, User

ROLES = ("user", "author", "reviewer", "admin")

_AUTHOR = frozenset({
    "problems.create",           # create problems, edit own unpublished ones and their test cases
})
_REVIEWER = _AUTHOR | {
    "problems.edit_any",         # edit any problem and its test cases, published or not
    "problems.publish",          # publish or unpublish
    "content.view_unpublished",  # see unpublished books, conferences and problems
    "content.manage",            # create and edit books, chapters, conferences
    "submissions.view_all",      # see every submission, source included
    "stats.view",                # admin dashboard figures
}
_ADMIN = _REVIEWER | {
    "content.delete",            # delete problems, books, chapters, conferences
    "users.manage",              # see users and emails, change roles
}

PERMISSIONS: dict[str, frozenset[str]] = {
    "user": frozenset(),
    "author": _AUTHOR,
    "reviewer": frozenset(_REVIEWER),
    "admin": frozenset(_ADMIN),
}


def permissions_of(user: User | None) -> frozenset[str]:
    return PERMISSIONS.get(user.role, frozenset()) if user is not None else frozenset()


def has_permission(user: User | None, permission: str) -> bool:
    return permission in permissions_of(user)


def require_permission(permission: str):
    """Dependency: the signed-in user, or 403 without `permission`."""

    async def dependency(user: User = Depends(get_current_user)) -> User:
        if not has_permission(user, permission):
            raise HTTPException(403, "You don't have permission to do this.")
        return user

    return dependency


# ── Problems: ownership and visibility ────────────────────────────────────────
# A problem without created_by (made before it was recorded) belongs to no author,
# so only reviewers and admins can change it.

def owns(user: User | None, problem: Problem) -> bool:
    return (
        user is not None
        and problem.created_by is not None
        and problem.created_by == user.id
        and has_permission(user, "problems.create")
    )


def can_view_problem(user: User | None, problem: Problem) -> bool:
    """Published, or unpublished but the user may see it (reviewers, admins, its author)."""
    return problem.is_published or has_permission(user, "content.view_unpublished") or owns(user, problem)


def visible_problems(user: User | None):
    """SQL condition for the problems `user` may see in a list, or None for all of them."""
    if has_permission(user, "content.view_unpublished"):
        return None
    if has_permission(user, "problems.create"):
        return or_(Problem.is_published.is_(True), Problem.created_by == user.id)
    return Problem.is_published.is_(True)


def can_edit_problem(user: User | None, problem: Problem) -> bool:
    """Reviewers and admins: any problem. Authors: their own, while unpublished."""
    return has_permission(user, "problems.edit_any") or (owns(user, problem) and not problem.is_published)


def can_view_submissions_for(user: User | None, problem: Problem | None) -> bool:
    """Other people's submissions: reviewers and admins for any problem, authors for their own."""
    if has_permission(user, "submissions.view_all"):
        return True
    return problem is not None and owns(user, problem)
