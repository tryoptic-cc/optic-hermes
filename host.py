"""What Hermes lends Optic while it answers one request: its folders, settings and AI model.

Tools, commands and the desktop window each receive the services of the Hermes profile they run for. They
pass them to ``lent()`` or ``use()``, and the rest of Optic asks ``current()``. Nothing else imports Hermes.
Code that starts a thread must run it in ``contextvars.copy_context()``, or the thread won't see the profile.
"""

from __future__ import annotations

import os
import threading
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING, Any, Iterator, Optional

if TYPE_CHECKING:
    from hermes_sdk import Services


class Stopped(BaseException):
    """The person pressed Ctrl-C. Like KeyboardInterrupt, it gets past ``except Exception``."""


@dataclass(frozen=True)
class Host:
    home: Path            # the profile's Hermes folder; Optic only reads its memory files
    data_dir: Path        # everything Optic saves
    llm: Any = None       # Hermes' own AI model, used only when the user asks for it
    region: str = "global"
    model: str = ""       # the on-device model chosen in settings
    stop: threading.Event = field(default_factory=threading.Event)  # set by Ctrl-C

    def check(self) -> None:
        """Called before each step and each web request, so nothing starts after Ctrl-C."""
        if self.stop.is_set():
            raise Stopped


_current: ContextVar[Optional[Host]] = ContextVar("optic_host", default=None)


def from_services(services: "Services") -> Host:
    """Read the folders and settings once, so an audit that is running keeps them if Hermes reloads Optic."""
    return Host(
        home=Path(services.profile_home),
        data_dir=Path(services.data_dir),
        llm=services.llm,
        region=str(services.settings.get("default_region") or "global"),
        model=str(services.settings.get("steering_model") or "").strip(),
    )


def _outside_hermes() -> Host:
    """The preview and the tests run without Hermes, so they look where Hermes keeps its files."""
    home = Path(os.environ.get("HERMES_HOME") or Path.home() / ".hermes").expanduser()
    return Host(home=home, data_dir=home / "plugin-data" / "optic")


def current() -> Host:
    return _current.get() or _outside_hermes()


def use(host: Host) -> None:
    """Keep ``host`` for the rest of this task."""
    _current.set(host)


@contextmanager
def lent(services: "Services") -> Iterator[Host]:
    host = from_services(services)
    token = _current.set(host)
    try:
        yield host
    finally:
        _current.reset(token)
