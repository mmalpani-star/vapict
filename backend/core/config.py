"""Runtime configuration (paths + database URL), read once from the environment."""
from __future__ import annotations

import os
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent

# On Vercel (serverless) only /tmp is writable.
_default_data = Path("/tmp/vapict") if os.environ.get("VERCEL") else BACKEND_DIR / "data"
DATA_DIR = Path(os.environ.get("VAPICT_DATA_DIR") or _default_data)
MODEL_DIR = DATA_DIR / "models"


def _database_url() -> str:
    """DATABASE_URL (e.g. Postgres) for durable hosting; local SQLite otherwise."""
    url = os.environ.get("DATABASE_URL", "").strip()
    if not url:
        return f"sqlite:///{DATA_DIR / 'vapict_v3.db'}"
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://") :]
    if url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url[len("postgresql://") :]
    return url


DATABASE_URL = _database_url()

# Web Push (VAPID). Without keys the push routes report "not configured" and nothing is sent.
VAPID_PUBLIC_KEY = os.environ.get("VAPID_PUBLIC_KEY", "").strip()
VAPID_PRIVATE_KEY = os.environ.get("VAPID_PRIVATE_KEY", "").strip()
VAPID_SUBJECT = os.environ.get("VAPID_SUBJECT", "https://vapict-app.vercel.app").strip()

# Enables POST /api/admin/test-profile (seeds a ready-to-test profile). Unset = route disabled.
ADMIN_KEY = os.environ.get("ADMIN_KEY", "").strip()
