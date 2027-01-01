"""How Optic plugs into Hermes: the tools, commands and window routes, run with Hermes' own offline test kit."""

from __future__ import annotations

import importlib.util
import json
import sys
import threading
import time

import pytest

sys.path.insert(0, __file__.rsplit("test_", 1)[0])
from hermes_sdk import CliContext, CliResult, Completion, ToolError  # noqa: E402
from hermes_sdk.commands import CliUI  # noqa: E402
from hermes_sdk.testing import FakeLlm, FakeServices, TestHost  # noqa: E402
from test_engine import PLUGIN_DIR, ROUTES, _pkg, fake_fetcher, mod, person  # noqa: F401, E402 - person is a fixture


@pytest.fixture(autouse=True)
def wrong_folder(tmp_path, monkeypatch):
    """Everything must use the profile Hermes lends, never a folder Optic works out for itself."""
    yield
    assert not (tmp_path / "wrong").exists()


def _services(person, monkeypatch, **kw):
    monkeypatch.setenv("HERMES_HOME", str(person / "wrong"))
    return FakeServices(profile_home=person / "hermes", **kw)


def _ui(answers=(), yes=True, interactive=True):
    asked = []

    def ask(prompt, default, secret):
        asked.append(prompt)
        return next((a for h, a in dict(answers).items() if h in prompt), "")

    ui = CliUI(lambda *a: None, lambda *a: None, ask, lambda p, d: asked.append(p) or yes, lambda *a: None, interactive=interactive)
    return ui, asked


def _host(person, monkeypatch, ui=None, **kw):
    # interrupt_after: the kit reports Ctrl-C on the first wait unless told otherwise
    return TestHost(_pkg().plugin, services=_services(person, monkeypatch, **kw), plugin_id="optic", ui=ui, interrupt_after=5000)


ME = {"age_18_affirmed": True, "first_party_consent": True}


# ── tools ────────────────────────────────────────────────────────────────
def test_four_tools_and_gate(person, monkeypatch):
    with _host(person, monkeypatch) as h:
        assert {t.name for t in h.plugin.tools} == {"optic_audit", "optic_report", "optic_profile", "optic_forget"}
        assert {t.toolset for t in h.plugin.tools} == {"optic"}
        gate = h.call_tool("optic_audit", {"age_18_affirmed": False, "first_party_consent": True, "offline": True})
        assert isinstance(gate, ToolError) and gate.details["ok"] is False
        assert isinstance(h.call_tool("optic_report"), ToolError)
        assert isinstance(h.call_tool("optic_forget", {"confirm": False}), ToolError)
        out = json.loads(h.call_tool("optic_audit", {**ME, "offline": True, "lenses": ["career"]}))
        assert out["ok"] and out["readouts"]["career"]["headline"]
        rep = json.loads(h.call_tool("optic_report", {"lens": "career"}))
        assert rep["ok"] and "# How you read" in rep["markdown"]
        assert "How you read" in h.run_command("/optic", "")
        prof = json.loads(h.call_tool("optic_profile", {"action": "reject", "platform": "github", "handle": "bobbuilder"}))
        assert any(a["handle"] == "bobbuilder" and a["status"] == "rejected" for a in prof["profile"]["accounts"])
        assert (h.services.data_dir / "profile.json").is_file()
        assert json.loads(h.call_tool("optic_forget", {"confirm": True}))["ok"]
        assert json.loads(h.call_tool("optic_profile"))["profile"]["accounts"] == []


def test_tools_forgive_null_and_unknown_fields(person, monkeypatch):
    with _host(person, monkeypatch) as h:
        out = h.call_tool("optic_audit", {**ME, "offline": True, "lenses": ["career"], "handles": None, "emails": None, "note": "hi"})
        assert json.loads(out)["ok"]


def test_every_field_the_model_sees_is_explained(person):
    for tool in _pkg().plugin.tools:
        assert tool.description and "\n" not in tool.description
        if tool.name == "optic_audit":
            assert set(tool.schema["parameters"]["required"]) == set(ME)
            assert all(f.get("description") for f in tool.schema["parameters"]["properties"].values())


def test_settings_reach_the_audit(person, monkeypatch):
    seen = {}
    audit = mod("audit")
    monkeypatch.setattr(audit, "execute_zero_input_sweep",
                        lambda **kw: seen.update(kw, model=mod("steering").default_model()) or {})
    with _host(person, monkeypatch, settings={"default_region": "india", "steering_model": "me/tiny"}) as h:
        h.call_tool("optic_audit", ME)
    assert (seen["region"], seen["model"], seen["use_llm"]) == ("india", "me/tiny", False)


def test_hermes_model_is_only_used_when_asked(person, monkeypatch):
    monkeypatch.setattr(mod("backend.runner"), "make_default_fetcher", lambda **kw: fake_fetcher(ROUTES))
    llm = FakeLlm(structured=lambda **_: Completion("", "m"))
    with _host(person, monkeypatch, llm=llm) as h:
        args = {**ME, "lenses": ["career"], "handles": "github:monadev", "first_impressions": False}
        h.call_tool("optic_audit", args)
        assert not llm.calls
        h.call_tool("optic_audit", {**args, "use_llm": True})
        assert llm.calls


def test_the_note_to_the_model_fits_its_limit():
    (section,) = _pkg().plugin.surfaces
    assert len(section.content) <= section.max_chars


# ── commands ─────────────────────────────────────────────────────────────
def test_cli_asks_and_only_yes_confirms(person, monkeypatch):
    monkeypatch.setattr(mod("audit"), "execute_zero_input_sweep", lambda **kw: {})
    ui, asked = _ui({"@monadev": "y", "@bobbuilder": "n"})
    with _host(person, monkeypatch, ui) as h:
        h.run_command("optic")
        saved = json.loads((h.services.data_dir / "profile.json").read_text(encoding="utf-8"))
    assert {a["handle"]: a["status"] for a in saved["accounts"]} == {"monadev": "confirmed", "bobbuilder": "rejected"}
    assert "18+" in asked[0]


@pytest.mark.parametrize("interactive", [True, False])
def test_cli_runs_nothing_without_the_18_and_self_answer(person, monkeypatch, interactive):
    monkeypatch.setattr(mod("audit"), "execute_zero_input_sweep", lambda **kw: pytest.fail("ran"))
    ui, _ = _ui(yes=False, interactive=interactive)
    with _host(person, monkeypatch, ui) as h:
        assert h.run_command("optic run", ["--offline"]).status == 1


def test_cancelling_a_question_stops_before_the_audit(person, monkeypatch):
    monkeypatch.setattr(mod("audit"), "execute_zero_input_sweep", lambda **kw: pytest.fail("ran"))
    ui, _ = _ui({"@monadev": None})
    with _host(person, monkeypatch, ui) as h:
        assert h.run_command("optic run") == CliResult("Stopped.", 130)


def test_ctrl_c_stops_a_running_audit(person, monkeypatch):
    fetcher, runner = fake_fetcher(ROUTES), mod("backend.runner")
    pressed, first = threading.Event(), threading.Event()
    ask = fetcher._transport

    def slow(*request):
        if not first.is_set():
            first.set()
            pressed.wait(20)
        return ask(*request)

    fetcher._transport = slow

    def make(**kw):
        fetcher._host = mod("host").current()  # what a new fetcher does
        return fetcher

    monkeypatch.setattr(runner, "make_default_fetcher", make)
    monkeypatch.setattr(CliContext, "wait", lambda self, seconds: first.is_set())
    with _host(person, monkeypatch) as h:
        threading.Thread(target=lambda: (first.wait(20), time.sleep(1), pressed.set())).start()
        assert h.run_command("optic run", ["--yes", "--json", "--handles", "github:monadev"]) == CliResult("Stopped.", 130)
        asked = len(fetcher.calls)
        time.sleep(1)
        assert first.is_set() and len(fetcher.calls) == asked <= 8  # only what was already on its way
        assert not [p for p in (h.services.data_dir / "work").rglob("*") if p.is_file()]


def test_a_failed_audit_still_clears_its_working_copies(person, monkeypatch):
    runner, kept = mod("backend.runner"), []
    monkeypatch.setattr(runner, "_sweep", lambda ws, **kw: kept.append(ws) or ws.tmp_file("a", b"private") and 1 / 0)
    with pytest.raises(ZeroDivisionError):
        runner.execute_zero_input_sweep(**ME)
    assert kept[0].purged and not kept[0].work_dir.exists()


def test_cli_commands_end_to_end(person, monkeypatch):
    ui, _ = _ui(interactive=False)
    with _host(person, monkeypatch, ui) as h:
        assert h.run_command("optic report").status == 1
        out = json.loads(h.run_command("optic run", ["--yes", "--offline", "--json", "--lens", "career,visa"]))
        assert set(out["readouts"]) == {"career", "visa"}
        assert "How you read" in h.run_command("optic report", ["--lens", "career"])
        assert h.run_command("optic report", ["--lens", "nonsense"]).status == 1
        assert "github:monadev" in h.run_command("optic profile", ["yes", "github:monadev"])
        assert h.run_command("optic profile", ["maybe"]).status == 1
        assert h.run_command("optic forget").status == 1  # nobody there to say yes
        assert "Deleted" in h.run_command("optic forget", ["--yes"])
        assert "linkedin.com" in h.run_command("optic export-guide", ["linkedin"])
        assert h.run_command("optic serve", ["--host", "0.0.0.0"]).status == 1


def test_serve_answers_with_the_profile_it_was_started_for(person, monkeypatch):
    pytest.importorskip("uvicorn")
    import re
    import socket
    import urllib.request

    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    answers = []
    with TestHost(_pkg().plugin, services=_services(person, monkeypatch), interrupt_after=1) as h:
        class Echo(list):
            def append(self, text):
                token = re.search(r"Bearer (\S+)", text)[1]
                req = urllib.request.Request(f"http://127.0.0.1:{port}/api/plugins/optic/overview",
                                             headers={"Authorization": f"Bearer {token}"})
                answers.append(json.loads(urllib.request.urlopen(req, timeout=20).read()))
        h.echoed = Echo()
        assert h.run_command("optic serve", ["--port", str(port)]) is None
        assert [q["target"] for q in answers[0]["questions"]] == ["@monadev", "@bobbuilder"]
        with socket.socket() as busy:
            busy.bind(("127.0.0.1", 0))
            busy.listen()
            assert h.run_command("optic serve", ["--port", str(busy.getsockname()[1])]).status == 1


# ── the desktop window's backend ─────────────────────────────────────────
def _window(services):
    fastapi = pytest.importorskip("fastapi")
    from fastapi.testclient import TestClient

    spec = importlib.util.spec_from_file_location("window_under_test", PLUGIN_DIR / "dashboard" / "plugin_api.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)

    class Window:
        @property
        def services(self):
            if services[0] is None:
                raise RuntimeError("not active in this profile")
            return services[0].to_services()

    app = fastapi.FastAPI()
    app.include_router(module.dashboard_backend.build_router(Window()), prefix="/api/plugins/optic")
    return TestClient(app)


def test_window_follows_the_profile_of_each_request(person, monkeypatch, tmp_path):
    with _services(person, monkeypatch) as mine, FakeServices(profile_home=tmp_path / "other") as other:
        now = [mine]
        client = _window(now)
        base = "/api/plugins/optic"
        client.post(base + "/profile", json={"action": "confirm", "platform": "github", "handle": "monadev"})
        job = client.post(base + "/jobs/auto", json={**ME, "external": False, "lenses": ["career"], "use_steering": False}).json()["job"]
        now[0] = other  # the background audit must stay in the profile it was started for
        assert client.get(f"{base}/overview").json()["profile"]["accounts"] == []
        now[0] = mine
        for _ in range(300):
            state = client.get(f"{base}/jobs/{job['jobId']}").json()["job"]
            if state["status"] in ("completed", "failed"):
                break
            time.sleep(0.1)
        assert state["status"] == "completed", state
        assert client.get(base + "/reports").json()["reports"]
        with client.stream("GET", f"{base}/jobs/{job['jobId']}/stream") as r:
            assert "completed" in "".join(r.iter_text())
        now[0] = other
        assert client.get(base + "/reports").json()["reports"] == []
        now[0] = None
        r = client.get(base + "/overview")
        assert r.status_code == 409 and "turned off" in r.json()["detail"]


def test_an_updated_window_backend_replaces_the_old_copy(person, monkeypatch):
    with _services(person, monkeypatch) as s:
        _window([s])
        old = sys.modules["_optic_window.backend.api"]
        _window([s])
        assert sys.modules["_optic_window.backend.api"] is not old


def test_window_backend_loads_while_hermes_is_still_importing():
    """Hermes loads this file as other threads import modules. Losing that race left the window dead until a restart."""
    import threading
    import types
    done = threading.Event()

    def keep_importing():
        n = 0
        while not done.is_set():
            n += 1
            sys.modules[f"_busy_{n % 5000}"] = types.ModuleType("busy")
            if n % 5000 == 0:
                for i in range(5000):
                    sys.modules.pop(f"_busy_{i}", None)

    busy = threading.Thread(target=keep_importing, daemon=True)
    pause = sys.getswitchinterval()
    sys.setswitchinterval(1e-6)
    busy.start()
    try:
        for _ in range(40):
            spec = importlib.util.spec_from_file_location("window_under_load", PLUGIN_DIR / "dashboard" / "plugin_api.py")
            spec.loader.exec_module(importlib.util.module_from_spec(spec))
    finally:
        done.set()
        busy.join(10)
        sys.setswitchinterval(pause)
        for name in [n for n in list(sys.modules) if n.startswith("_busy_")]:
            del sys.modules[name]
