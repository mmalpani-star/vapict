"""AuthService: optional accounts, so a profile's data follows the user across devices.

Profiles start anonymous (a random id kept on the device). Creating an account
attaches a username + password to that same profile, so nothing is lost. Logging
in on another device hands that device the profile id and a bearer token.

Once a profile has an account, every request for it must carry a valid token.
Anonymous profiles keep working with just their (unguessable) id.

Passwords: scrypt (n=2^14, r=8, p=1) with a 16-byte salt. Tokens: 32 random
bytes; only their SHA-256 is stored, so a database leak doesn't leak sessions.
"""
from __future__ import annotations

import hashlib
import hmac
import re
import secrets
from typing import Optional

from sqlalchemy.orm import Session

from core.clock import Clock, utcnow
from core.database import Account, AuthSession, NotificationSettings, User
from domain.errors import Conflict, InvalidInput, Unauthorized
from schemas import AuthOut

_USERNAME = re.compile(r"^[a-z0-9_.-]{3,32}$")
_N, _R, _P = 2**14, 8, 1
MIN_PASSWORD = 8


def hash_password(password: str, salt: Optional[bytes] = None) -> str:
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=_N, r=_R, p=_P, dklen=32)
    return f"scrypt${_N}${_R}${_P}${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        _, n, r, p, salt, digest = stored.split("$")
        got = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=int(n), r=int(r), p=int(p), dklen=32)
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(got.hex(), digest)


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


# A real hash to compare against when the username doesn't exist, so a wrong username
# takes as long as a wrong password (no username probing by timing).
_DUMMY_HASH = hash_password("not-a-real-password", b"\0" * 16)


class AuthService:
    def __init__(self, session: Session, clock: Clock = utcnow):
        self._session = session
        self._now = clock

    # ---- commands -------------------------------------------------------------
    def register(self, user_id: str, username: str, password: str, token: Optional[str]) -> AuthOut:
        """Attach a login to this device's profile (creating an empty profile if needed)."""
        name = self._clean_username(username)
        if len(password) < MIN_PASSWORD:
            raise InvalidInput(f"Use a password of at least {MIN_PASSWORD} characters.")
        user = self._session.get(User, user_id)
        if user is None:
            user = User(id=user_id, created_at=self._now())
            self._session.add(user)
            self._session.flush()  # the user row must exist before rows that reference it
            self._session.add(NotificationSettings(user_id=user_id, changed_at=self._now()))
            self._session.flush()
        elif self._session.get(Account, user_id) is not None:
            # already has an account: only its owner may get here, and they can't make a second one
            self.require_access(user_id, token)
            raise Conflict("This profile already has an account. Log in instead.")
        if self._session.query(Account).filter(Account.username == name).first() is not None:
            raise Conflict("That username is taken. Try another.")
        self._session.add(Account(user_id=user_id, username=name, password_hash=hash_password(password), created_at=self._now()))
        self._session.flush()
        out = self._new_session(user_id, name)
        self._session.commit()
        return out

    def login(self, username: str, password: str) -> AuthOut:
        name = username.strip().lower()
        acct = self._session.query(Account).filter(Account.username == name).first()
        ok = verify_password(password, acct.password_hash if acct else _DUMMY_HASH)
        if acct is None or not ok:
            raise Unauthorized("Wrong username or password.")
        out = self._new_session(acct.user_id, acct.username)
        self._session.commit()
        return out

    def logout(self, token: Optional[str]) -> None:
        if token:
            self._session.query(AuthSession).filter(AuthSession.token_hash == _token_hash(token)).delete()
            self._session.commit()

    # ---- queries --------------------------------------------------------------
    def change_password(self, token: Optional[str], current: str, new: str) -> None:
        """Change this login's password (needs the current one). Signed-in devices stay signed in."""
        sess = self._session_for(token)
        if sess is None:
            raise Unauthorized("Not logged in.")
        acct = self._session.get(Account, sess.user_id)
        if acct is None or not verify_password(current, acct.password_hash):
            raise Unauthorized("Your current password is wrong.")
        if len(new) < MIN_PASSWORD:
            raise InvalidInput(f"Use a password of at least {MIN_PASSWORD} characters.")
        acct.password_hash = hash_password(new)
        self._session.commit()

    def me(self, token: Optional[str]) -> AuthOut:
        sess = self._session_for(token)
        if sess is None:
            raise Unauthorized("Not logged in.")
        acct = self._session.get(Account, sess.user_id)
        return AuthOut(user_id=sess.user_id, username=acct.username if acct else "", token=None)

    def require_access(self, user_id: str, token: Optional[str]) -> None:
        """Profiles with an account need a token for that same profile."""
        if self._session.get(Account, user_id) is None:
            return
        sess = self._session_for(token)
        if sess is None or sess.user_id != user_id:
            raise Unauthorized("Please log in again.")

    # ---- internals ------------------------------------------------------------
    def _new_session(self, user_id: str, username: str) -> AuthOut:
        token = secrets.token_urlsafe(32)
        now = self._now()
        self._session.add(AuthSession(token_hash=_token_hash(token), user_id=user_id, created_at=now, last_used_at=now))
        return AuthOut(user_id=user_id, username=username, token=token)

    def _session_for(self, token: Optional[str]) -> Optional[AuthSession]:
        if not token:
            return None
        sess = self._session.get(AuthSession, _token_hash(token))
        if sess is not None:
            now = self._now()
            if (now - sess.last_used_at).total_seconds() > 3600:  # touch at most hourly
                sess.last_used_at = now
                self._session.commit()
        return sess

    @staticmethod
    def _clean_username(username: str) -> str:
        name = username.strip().lower()
        if not _USERNAME.match(name):
            raise InvalidInput("Pick a username of 3–32 letters, numbers, dots, dashes or underscores.")
        return name
