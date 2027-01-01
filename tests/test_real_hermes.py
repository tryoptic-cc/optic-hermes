"""Optic inside a real Hermes, in both places Hermes can run a plugin: its own process, and a separate one."""

from __future__ import annotations

import json
import os
import shutil
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

import pytest

PLUGIN_DIR = Path(__file__).resolve().parent.parent
HERMES = shutil.which("hermes", path=str(Path(sys.executable).parent)) or shutil.which("hermes")
pytestmark = pytest.mark.skipif(not HERMES, reason="the hermes command is not installed")


@pytest.fixture(params=["in_process", "host"])
def hermes(request, tmp_path):
    """A throwaway Hermes with Optic switched on, for a made-up person."""
    home, profile = tmp_path / "home", tmp_path / "hermes"
    (home / "Documents").mkdir(parents=True)
    (profile / "memories").mkdir(parents=True)
    (profile / "memories" / "USER.md").write_text("Name: Mona Octavia\nGitHub: monadev\n")
    (home / "Documents" / "resume.txt").write_text("Mona Octavia\nStaff Software Engineer at Acme Cloud   Jan 2022 - Present\n")
    shutil.copytree(PLUGIN_DIR, profile / "plugins" / "optic",
                    ignore=shutil.ignore_patterns(".*", "__pycache__", "node_modules", "tests"))
    (profile / "config.yaml").write_text(f"plugins:\n  enabled: [optic]\n  isolation: {request.param}\n")
    env = {k: v for k, v in os.environ.items() if k not in ("GH_CONFIG_DIR", "XDG_CONFIG_HOME")}
    env.update(HERMES_HOME=str(profile), HOME=str(home), USERPROFILE=str(home), APPDATA=str(home / "AppData"),
               PYTHONUTF8="1", NO_COLOR="1", OPTIC_STEERING_ALLOW_GLOBAL_VENV="0",
               HERMES_DISABLE_LAZY_INSTALLS="1")  # or it goes on installing its default plugins after the test

    def command(*args):
        return [HERMES, *args], {"env": env, "cwd": str(home)}

    yield command, profile
    _stop_everything_started_for(profile)


def _stop_everything_started_for(profile):
    """Hermes leaves a gateway running in the background. Stop only what uses this throwaway folder."""
    import psutil  # comes with Hermes
    left = []
    for p in psutil.process_iter():
        try:
            if p.pid != os.getpid() and Path(p.environ().get("HERMES_HOME") or os.sep) == profile:  # conftest sets it here too
                left.append(p)
                p.kill()
        except (psutil.Error, OSError):
            continue
    psutil.wait_procs(left, timeout=10)


def _run(command, *args):
    argv, kw = command(*args)
    return subprocess.run(argv, **kw, stdin=subprocess.DEVNULL, capture_output=True, text=True, encoding="utf-8", timeout=120)


def test_installs_without_a_security_warning(tmp_path):
    """Hermes scans a plugin before installing it, and one serious finding makes it warn people off."""
    scan = pytest.importorskip("hermes_cli.plugins_install_scan")
    clone = tmp_path / "optic"
    shutil.copytree(PLUGIN_DIR, clone, ignore=shutil.ignore_patterns(".git", ".venv", "venv", "__pycache__", "node_modules", ".pytest_cache"))
    result = scan.scan_plugin(clone)
    assert result.verdict == "safe", [(f.severity, f.file, f.line) for f in result.findings if f.severity in ("high", "critical")]


def test_commands(hermes):
    command, profile = hermes
    refused = _run(command, "optic")
    assert refused.returncode == 1 and "Nothing was run" in refused.stdout + refused.stderr
    out = _run(command, "optic", "run", "--yes", "--offline", "--json", "--lens", "career")
    assert out.returncode == 0, out.stderr
    assert [q["handle"] for q in json.loads(out.stdout)["isThisYou"]] == ["monadev"]
    assert (profile / "plugin-data" / "optic" / "optic.db").is_file()
    assert "How you read" in _run(command, "optic", "report").stdout


def test_window_backend(hermes, tmp_path):
    command, _ = hermes
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    argv, kw = command("serve", "--port", str(port))
    kw["env"] = {**kw["env"], "HERMES_DASHBOARD_SESSION_TOKEN": "test-only-token"}
    log = open(tmp_path / "serve.log", "w+", encoding="utf-8")

    def call(path, body=None):
        req = urllib.request.Request(f"http://127.0.0.1:{port}/api/plugins/optic{path}",
                                     data=None if body is None else json.dumps(body).encode(),
                                     headers={"Authorization": "Bearer test-only-token", "Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read())

    server = subprocess.Popen(argv, **kw, stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT)
    try:
        for deadline in [time.monotonic() + 90]:
            while True:
                try:
                    overview = call("/overview")
                    break
                except (urllib.error.URLError, ConnectionError, TimeoutError) as exc:
                    if time.monotonic() > deadline or server.poll() is not None:
                        log.seek(0)
                        pytest.fail(f"{exc}\n{log.read()[-3000:]}")
                    time.sleep(0.5)
        assert [q["target"] for q in overview["questions"]] == ["@monadev"]
        job = call("/jobs/auto", {"age_18_affirmed": True, "first_party_consent": True, "external": False,
                                  "lenses": ["career"], "use_steering": False})["job"]
        for _ in range(120):
            state = call(f"/jobs/{job['jobId']}")["job"]
            if state["status"] in ("completed", "failed"):
                break
            time.sleep(0.5)
        assert state["status"] == "completed", state
        assert call("/reports")["reports"]
    finally:
        if os.name == "nt":  # hermes.exe starts a second process; stop both
            subprocess.run(["taskkill", "/T", "/F", "/PID", str(server.pid)], capture_output=True)
        else:
            server.terminate()
        server.wait(20)
        log.close()
