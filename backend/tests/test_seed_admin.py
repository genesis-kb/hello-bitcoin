"""
The seed admin's password (#30): which ADMIN_PASSWORD values seed.py accepts, and
what it does with an admin that an earlier seed left on the old default password.

Runs against an in-memory SQLite database, so it needs no Postgres or Docker:
    pytest backend/tests/test_seed_admin.py
"""

import os

os.environ.setdefault("APP_ENV", "test")

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from auth import hash_password, verify_password
from config import ADMIN_EMAIL, DEFAULT_ADMIN_PASSWORD
from db import Base
from models import User
from scripts.seed import MIN_ADMIN_PASSWORD_LENGTH, admin_password_problem, ensure_admin

STRONG = "a-long-enough-password"


@pytest.fixture
async def sessions():
    engine = create_async_engine(
        "sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False}
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield async_sessionmaker(engine, expire_on_commit=False)
    await engine.dispose()


async def _stored_hash(sessions):
    async with sessions() as db:
        return (await db.execute(select(User.password_hash).where(User.email == ADMIN_EMAIL))).scalar_one()


def test_which_passwords_the_seed_accepts():
    assert admin_password_problem(DEFAULT_ADMIN_PASSWORD, is_dev=True) is None
    assert admin_password_problem("short", is_dev=True) is None
    assert admin_password_problem("x" * MIN_ADMIN_PASSWORD_LENGTH, is_dev=False) is None
    assert admin_password_problem(STRONG, is_dev=False) is None
    for refused in ["", DEFAULT_ADMIN_PASSWORD, "password", "x" * (MIN_ADMIN_PASSWORD_LENGTH - 1)]:
        assert admin_password_problem(refused, is_dev=False), refused
    assert admin_password_problem("", is_dev=True)


async def test_the_seed_creates_the_admin_with_the_given_password(sessions):
    async with sessions() as db:
        admin = await ensure_admin(db, STRONG, is_dev=False)
        assert admin.role == "admin"
    assert verify_password(STRONG, await _stored_hash(sessions))


async def test_outside_development_an_old_default_password_is_replaced(sessions):
    async with sessions() as db:
        await ensure_admin(db, DEFAULT_ADMIN_PASSWORD, is_dev=True)
    async with sessions() as db:
        await ensure_admin(db, STRONG, is_dev=False)
    stored = await _stored_hash(sessions)
    assert verify_password(STRONG, stored)
    assert not verify_password(DEFAULT_ADMIN_PASSWORD, stored)


async def test_development_and_a_changed_password_are_left_alone(sessions):
    async with sessions() as db:
        await ensure_admin(db, DEFAULT_ADMIN_PASSWORD, is_dev=True)
    async with sessions() as db:
        await ensure_admin(db, STRONG, is_dev=True)
    assert verify_password(DEFAULT_ADMIN_PASSWORD, await _stored_hash(sessions))

    async with sessions() as db:
        admin = (await db.execute(select(User).where(User.email == ADMIN_EMAIL))).scalar_one()
        admin.password_hash = hash_password("the-admins-own-password")
        await db.commit()
    async with sessions() as db:
        await ensure_admin(db, STRONG, is_dev=False)
    assert verify_password("the-admins-own-password", await _stored_hash(sessions))


async def test_a_non_admin_account_at_the_admin_email_is_left_alone(sessions):
    async with sessions() as db:
        db.add(User(username="someone", email=ADMIN_EMAIL, password_hash=hash_password(DEFAULT_ADMIN_PASSWORD),
                    role="user"))
        await db.commit()
    async with sessions() as db:
        account = await ensure_admin(db, STRONG, is_dev=False)
        assert account.role == "user"
    assert verify_password(DEFAULT_ADMIN_PASSWORD, await _stored_hash(sessions))
