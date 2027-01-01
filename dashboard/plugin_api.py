"""The backend of Optic's window in Hermes Desktop. Hermes imports this file on its own and mounts the router.

The routes live in ``backend/api.py``, shared with ``hermes optic serve``. They are loaded as a separate copy of
the package, because this file has no parent package to import from. ``__init__.py`` is not run in that copy: it
declares the plugin's tools, which Hermes has already loaded.
"""

from __future__ import annotations

import importlib
import sys
from pathlib import Path
from types import ModuleType
from typing import Any

from fastapi import APIRouter, Depends, HTTPException

_COPY = "_optic_window"


def _load(name: str) -> Any:
    return importlib.import_module(f"{_COPY}.{name}")


# Hermes imports this file again after an update, so drop the copy of the old version.
# list() first: other threads are often still importing, and looping over sys.modules itself would then fail.
for _name in [n for n in list(sys.modules) if n == _COPY or n.startswith(_COPY + ".")]:
    sys.modules.pop(_name, None)
_package = ModuleType(_COPY)
_package.__path__ = [str(Path(__file__).resolve().parent.parent)]
sys.modules[_COPY] = _package
_host, _api = _load("host"), _load("backend.api")


class _Backend:
    def build_router(self, window: Any) -> APIRouter:
        def lent() -> Any:
            """The folders, settings and AI model of the profile this request is for."""
            try:
                return _host.from_services(window.services)
            except RuntimeError as exc:
                raise HTTPException(409, "Optic is turned off in this Hermes profile. Turn it on in Hermes Market (Capabilities in the older layout).") from exc

        async def use(host: Any = Depends(lent)) -> None:
            _host.use(host)  # async, so the route handler that runs next still sees it

        router = APIRouter(dependencies=[Depends(use)])
        router.include_router(_api.router)
        return router


dashboard_backend = _Backend()
