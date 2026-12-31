"""Extra offline enforcement for Step 1.

``pipeline.no_network`` already blocks ``create_connection``, ``getaddrinfo``
and ``connect`` on the auditing thread. This module closes the other ways out.
Everything here is scoped to work started by Step 1, so the rest of Hermes keeps
its network while an audit reads files:

* ``connect_ex`` and ``sendto`` (UDP DNS) on that same thread.
* Threads started by a blocked thread are blocked for their whole life, and work
  it hands to a thread pool is blocked while that work runs.
* The only programs Step 1 may start are ``git`` and ``gitleaks``. Anything else
  (including ``os.system`` and ``multiprocessing``) is refused, because a socket
  guard inside this process can't see what another program does.
* ``git`` has every transport switched off, so a partial clone can't quietly
  fetch missing history. Children also get a dead proxy.
* Where the kernel allows it, children are started with ``unshare -n`` (a
  network namespace with no interfaces). The Optic process itself is not moved
  into a namespace, because that cannot be undone without restarting Hermes.

This guards against Optic and its libraries going online by accident. It is not
a sandbox against hostile native code running in the same process.
"""

from __future__ import annotations

import functools
import multiprocessing.process
import os
import re
import socket
import subprocess
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from typing import Any, List, Optional, Tuple

from ..pipeline import NetworkBlockedError, _tls

_INSTALLED = False
_UNSHARE: Optional[bool] = None
_ALLOWED_PROGRAMS = ("git", "gitleaks")
# Python's own names for "about to start another program".
_PROCESS_EVENTS = frozenset({
    "os.system", "os.exec", "os.posix_spawn", "os.spawn", "os.startfile", "os.startfile/2",
    "os.fork", "os.forkpty", "pty.spawn", "_winapi.CreateProcess",
})


class ProgramBlockedError(NetworkBlockedError, PermissionError):
    """Also a PermissionError, so a library probing for an optional tool treats it as unavailable."""


def _blocked() -> bool:
    return bool(getattr(_tls, "blocked", 0))


def _deny(what: str) -> None:
    raise NetworkBlockedError(f"{what} attempted during Optic's local-only phase")


def _deny_program(what: str) -> None:
    raise ProgramBlockedError(f"starting {what} attempted during Optic's local-only phase")


def _unshare_ok() -> bool:
    global _UNSHARE
    if _UNSHARE is not None:
        return _UNSHARE
    if os.environ.get("OPTIC_DISABLE_NETNS") == "1" or not sys.platform.startswith("linux"):
        _UNSHARE = False
        return False
    try:
        proc = subprocess.run(["unshare", "-n", "true"], capture_output=True, timeout=2)
        _UNSHARE = proc.returncode == 0
    except Exception:
        _UNSHARE = False
    return _UNSHARE


def enforcement_mode() -> str:
    if _unshare_ok():
        return "socket-guard+child-allowlist+child-netns"
    return "socket-guard+child-allowlist"


def _program(arg: Any) -> str:
    name = re.split(r"[\\/]", os.fsdecode(arg))[-1].lower()
    return name[:-4] if name.endswith(".exe") else name


def prepare_child(args: Any, env: Optional[dict]) -> Tuple[List[Any], dict]:
    """Return args/env that cannot reach the network, or refuse. Used only while Step 1 is active."""
    if not isinstance(args, (list, tuple)) or not args or _program(args[0]) not in _ALLOWED_PROGRAMS:
        shown = args[0] if isinstance(args, (list, tuple)) and args else "a shell command"
        _deny_program(str(shown))
    merged = dict(os.environ if env is None else env)
    dead = "http://127.0.0.1:1"
    for key in ("ALL_PROXY", "HTTP_PROXY", "HTTPS_PROXY"):
        merged[key] = merged[key.lower()] = dead
    # gitleaks runs git itself, so these go in the environment rather than on git's command line.
    merged["GIT_ALLOW_PROTOCOL"] = "none"
    merged["GIT_NO_LAZY_FETCH"] = "1"
    merged["GIT_TERMINAL_PROMPT"] = "0"
    cmd = list(args)
    if _program(cmd[0]) == "git":
        cmd = [cmd[0], "-c", f"http.proxy={dead}", *cmd[1:]]
    if _unshare_ok():
        cmd = ["unshare", "-n", *cmd]
    return cmd, merged


def _guard_sockets() -> None:
    orig_sendto = socket.socket.sendto
    orig_connect_ex = socket.socket.connect_ex

    def sendto(self: socket.socket, *a: Any, **kw: Any) -> Any:
        if _blocked() and self.family in (socket.AF_INET, socket.AF_INET6):
            _deny("socket sendto")
        return orig_sendto(self, *a, **kw)

    def connect_ex(self: socket.socket, *a: Any, **kw: Any) -> Any:
        if _blocked() and self.family in (socket.AF_INET, socket.AF_INET6):
            _deny("socket connect_ex")
        return orig_connect_ex(self, *a, **kw)

    socket.socket.sendto = sendto  # type: ignore[method-assign]
    socket.socket.connect_ex = connect_ex  # type: ignore[method-assign]


def _guard_threads() -> None:
    orig_start = threading.Thread.start
    orig_submit = ThreadPoolExecutor.submit

    @functools.wraps(orig_start)
    def start(self: threading.Thread) -> None:
        if _blocked() and not getattr(_tls, "pool_submit", False):
            orig_run = self.run

            def run() -> None:
                _tls.blocked = 1
                orig_run()

            self.run = run  # type: ignore[method-assign]
        orig_start(self)

    @functools.wraps(orig_submit)
    def submit(self: ThreadPoolExecutor, fn: Any, /, *a: Any, **kw: Any) -> Any:
        if not _blocked():
            return orig_submit(self, fn, *a, **kw)

        def guarded(*ga: Any, **gkw: Any) -> Any:
            _tls.blocked = getattr(_tls, "blocked", 0) + 1
            try:
                return fn(*ga, **gkw)
            finally:
                _tls.blocked -= 1

        # The pool may belong to Hermes: block this piece of work, not the pool's new worker thread.
        _tls.pool_submit = True
        try:
            return orig_submit(self, guarded, *a, **kw)
        finally:
            _tls.pool_submit = False

    threading.Thread.start = start  # type: ignore[method-assign]
    ThreadPoolExecutor.submit = submit  # type: ignore[method-assign]


def _guard_programs() -> None:
    orig_init = subprocess.Popen.__init__
    orig_mp_start = multiprocessing.process.BaseProcess.start

    # Patch __init__, not the class: Hermes and other libraries subclass Popen and use isinstance on it.
    @functools.wraps(orig_init)
    def __init__(self: Any, args: Any, *a: Any, **kw: Any) -> None:
        if not _blocked():
            orig_init(self, args, *a, **kw)
            return
        # Positional extras could carry shell=, executable= or env= past the checks below.
        if a or kw.get("shell") or kw.get("executable"):
            _deny_program("a program with unchecked options")
        args, kw["env"] = prepare_child(args, kw.get("env"))
        _tls.child_ok = True
        try:
            orig_init(self, args, **kw)
        finally:
            _tls.child_ok = False

    @functools.wraps(orig_mp_start)
    def mp_start(self: Any) -> None:
        if _blocked():
            _deny_program("a multiprocessing worker")
        orig_mp_start(self)

    def audit(event: str, _args: Any) -> None:
        if event in _PROCESS_EVENTS and _blocked() and not getattr(_tls, "child_ok", False):
            _deny_program(event)

    subprocess.Popen.__init__ = __init__  # type: ignore[method-assign]
    multiprocessing.process.BaseProcess.start = mp_start  # type: ignore[method-assign]
    sys.addaudithook(audit)


def install_child_guard() -> None:
    """Idempotent. Patches are global; they only act on work started by Step 1."""
    global _INSTALLED
    if _INSTALLED:
        return
    _unshare_ok()  # probe before the thread is blocked
    _guard_sockets()
    _guard_threads()
    _guard_programs()
    _INSTALLED = True
