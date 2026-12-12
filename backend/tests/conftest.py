import os
import sys
import tempfile
from datetime import datetime, timedelta
from pathlib import Path

os.environ["VAPICT_DATA_DIR"] = tempfile.mkdtemp(prefix="vapict-test-")
os.environ["VAPICT_OFFLINE"] = "1"
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from core.bootstrap import ensure_ready  # noqa: E402
from main import app  # noqa: E402
from routers.deps import get_clock  # noqa: E402


class FakeClock:
    def __init__(self, start: datetime):
        self.now = start

    def __call__(self) -> datetime:
        return self.now

    def set(self, t: datetime) -> None:
        self.now = t

    def advance(self, **kw) -> None:
        self.now += timedelta(**kw)


@pytest.fixture(scope="session", autouse=True)
def _ready():
    ensure_ready(fetch_news=False)


@pytest.fixture
def clock():
    c = FakeClock(datetime(2026, 3, 2, 7, 0))  # naive UTC, a Monday
    app.dependency_overrides[get_clock] = lambda: c
    yield c
    app.dependency_overrides.clear()


@pytest.fixture
def client(clock):
    return TestClient(app)
