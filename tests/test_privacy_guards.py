"""The privacy promises, tested as an attacker or an accident would break them.

Local servers on 127.0.0.1 stand in for the internet; nothing leaves this computer.
"""

from __future__ import annotations

import http.server
import json
import multiprocessing
import os
import re
import socket
import subprocess
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

from test_engine import ROUTES, fake_fetcher, mod, person, run  # noqa: F401 - person is a fixture


@pytest.fixture()
def server():
    """A real local web server that records what reached it."""
    hits = []

    class H(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            hits.append(self.path)
            if self.path.startswith("/to?"):
                self.send_response(302)
                self.send_header("Location", self.path[4:])
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            self.send_response(200)
            self.send_header("Content-Length", "7")
            self.end_headers()
            self.wfile.write(b"PRIVATE")

        def log_message(self, *a):
            pass

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    srv.hits = hits
    yield srv
    srv.shutdown()
    srv.server_close()


# ── only confirmed accounts and websites ─────────────────────────────────
def test_nothing_is_looked_up_before_the_first_yes(person):
    """Accounts in the user's own files, GitHub login and repos are questions too."""
    (person / "hermes" / "memories" / "USER.md").write_text("Name: Mona Octavia\nGitHub: monadev\nBlog: https://mona.dev\n")
    (person / "gh").mkdir()
    (person / "gh" / "hosts.yml").write_text("github.com:\n    user: monalogin\n")
    with open(person / "home" / "Documents" / "resume.txt", "a") as fh:
        fh.write("https://www.linkedin.com/in/mona-octavia\n")
    f = fake_fetcher(ROUTES)
    out = run(f, confirm=False, wider_search=True)
    assert f.calls == [] and out["network"]["requests"] == 0
    r = out["reportsByLens"]["career"]["readout"]
    assert "Only your local files were checked" in r["headline"]
    asked = {(p["platform"], p["target"]) for p in r["possibleProfiles"]}
    assert {("github", "@monadev"), ("github", "@monalogin"), ("linkedin", "@mona-octavia"), ("website", "https://mona.dev")} <= asked
    saved = mod("identity").load()
    assert not saved["websites"] and not any(a["status"] == "confirmed" for a in saved["accounts"])
    assert run(f, confirm=False)["network"]["requests"] == 0  # asking once is not a yes the second time


def test_typed_in_accounts_count_as_a_yes(person):
    f = fake_fetcher(ROUTES)
    run(f, confirm=False, extra_handles="github:monadev", extra_website="mona.dev")
    assert {"api.github.com", "mona.dev"} <= _hosts(f.calls)
    idn = mod("identity")
    assert [(a["handle"], a["source"]) for a in idn.accounts("confirmed")] == [("monadev", "you")]
    assert idn.websites() == ["https://mona.dev"]


def test_cli_asks_and_only_yes_confirms(person, monkeypatch):
    pkg = mod("identity").__name__.rsplit(".", 1)[0]
    main, idn = sys.modules[pkg], mod("identity")
    monkeypatch.setattr(main.os, "isatty", lambda fd: True)
    answers = {"@monadev": "y", "@bobbuilder": "n"}
    monkeypatch.setattr("builtins.input", lambda q: next((a for h, a in answers.items() if h in q), ""))
    main._ask_cli()
    assert {a["handle"]: a["status"] for a in idn.load()["accounts"]} == {"monadev": "confirmed", "bobbuilder": "rejected"}


def _hosts(calls):
    return {u.split("/")[2] for u in calls}


def test_one_confirmed_account_is_the_only_one_looked_up(person):
    f = fake_fetcher(ROUTES)
    out = run(f)
    assert _hosts(f.calls) <= {"api.github.com", "raw.githubusercontent.com", "web.archive.org"}
    asked = {(p["platform"], p["target"]) for p in out["possibleProfiles"]}
    assert asked == {("x", "@mona_x"), ("website", "https://mona.dev")}
    saved = mod("identity").load()
    assert {(a["platform"], a["status"]) for a in saved["accounts"] if a["handle"] == "mona_x"} == {("x", "candidate")}
    assert saved["websites"] == []
    assert [h["handle"] for h in out["publicFootprint"]["handles"]] == ["monadev"]
    assert out["publicFootprint"]["websites"] == []


def test_a_confirmed_website_is_checked_and_its_links_are_asked_about(person):
    run()
    idn = mod("identity")
    assert idn.decide("website", "https://mona.dev", mine=True)
    f = fake_fetcher(ROUTES)
    out = run(f)
    assert "mona.dev" in _hosts(f.calls)
    assert not {"public.api.bsky.app", "m0na.dev", "rnona.dev", "mona.com"} & _hosts(f.calls)
    assert ("bluesky", "@mona.bsky.social") in {(p["platform"], p["target"]) for p in out["possibleProfiles"]}
    assert not any(p["platform"] == "website" for p in out["possibleProfiles"])


def test_not_my_website_is_never_opened_or_asked_again(person):
    (person / "hermes" / "memories" / "USER.md").write_text("GitHub: monadev\nBlog: https://mona.dev\n")
    mod("identity").decide("website", "mona.dev", mine=False)
    f = fake_fetcher(ROUTES)
    out = run(f)
    assert "mona.dev" not in _hosts(f.calls)
    assert not any(p["platform"] == "website" for p in out["possibleProfiles"])


def test_a_site_from_other_notes_or_a_resume_is_a_question(person):
    (person / "hermes" / "memories" / "MEMORY.md").write_text("My cofounder's site is https://bobbuilder.dev\n")
    with open(person / "home" / "Documents" / "resume.txt", "a") as fh:
        fh.write("Employer: https://acmecloud.example.com\n")
    f = fake_fetcher(ROUTES)
    out = run(f)
    assert not {"bobbuilder.dev", "acmecloud.example.com"} & _hosts(f.calls)
    assert "https://bobbuilder.dev" in {p["target"] for p in out["possibleProfiles"]}


def test_old_profiles_lose_what_was_confirmed_without_asking(person):
    idn = mod("identity")
    idn._path().write_text(json.dumps({"version": 1, "accounts": [
        {"platform": "x", "handle": "someone_else", "status": "confirmed", "source": "discovered",
         "reason": "Linked from one of your own profiles or your website."},
        {"platform": "github", "handle": "monadev", "status": "confirmed", "source": "you", "reason": ""},
        {"platform": "github", "handle": "fromfile", "status": "confirmed", "source": "resume", "reason": "Listed on your resume."},
    ], "websites": [{"url": "https://linked.dev", "source": "linked"}, {"url": "https://typed.dev", "source": "you"}]}))
    d = idn.load()
    assert {a["handle"]: a["status"] for a in d["accounts"]} == {"someone_else": "candidate", "monadev": "confirmed", "fromfile": "candidate"}
    assert [w["url"] for w in d["websites"]] == ["https://typed.dev"]
    assert [w["url"] for w in d["websiteCandidates"]] == ["https://linked.dev"]


# ── the offline step ─────────────────────────────────────────────────────
def test_threads_started_offline_cannot_connect(server):
    pl = mod("pipeline")
    result = []

    def attempt():
        try:
            socket.create_connection(server.server_address, timeout=2).close()
            result.append("connected")
        except pl.NetworkBlockedError:
            result.append("blocked")

    nested = threading.Thread(target=lambda: _run(attempt))
    with ThreadPoolExecutor(1) as pool:
        pool.submit(int).result()
        with pl.no_network():
            _run(attempt)
            nested.start()
            nested.join()
            pool.submit(attempt).result()
        pool.submit(attempt).result()  # the pool itself still works afterwards
    with ThreadPoolExecutor(1) as fresh:
        with pl.no_network():
            fresh.submit(attempt).result()
        fresh.submit(attempt).result()
    assert result == ["blocked", "blocked", "blocked", "connected", "blocked", "connected"]


def _run(fn):
    t = threading.Thread(target=fn)
    t.start()
    t.join()


def test_other_threads_keep_their_network_during_the_offline_step(server):
    pl = mod("pipeline")
    ready, go, out = threading.Event(), threading.Event(), []

    def hermes():
        ready.set()
        go.wait(5)
        socket.create_connection(server.server_address, timeout=2).close()
        out.append(subprocess.run([sys.executable, "-c", "print(1)"], capture_output=True, text=True).stdout.strip())

    t = threading.Thread(target=hermes)
    t.start()
    ready.wait(5)
    with pl.no_network():
        go.set()
        t.join()
    assert out == ["1"]


def test_only_git_can_be_started_offline(server):
    pl = mod("pipeline")
    code = f"import socket; socket.create_connection({server.server_address!r}, timeout=2)"
    with pl.no_network():
        for start in (
            lambda: subprocess.run([sys.executable, "-c", code]),
            lambda: subprocess.run("git --version", shell=True),
            lambda: subprocess.Popen(["git"], 0, sys.executable),
            lambda: os.system("git --version"),
            lambda: multiprocessing.Process(target=int).start(),
        ):
            with pytest.raises(pl.NetworkBlockedError):
                start()
        assert subprocess.check_output(["git", "--version"], text=True).startswith("git version")
    assert issubclass(subprocess.Popen, object) and isinstance(subprocess.Popen, type)


def test_git_has_no_network_offline(server):
    pl = mod("pipeline")
    host, port = server.server_address
    with pl.no_network():
        r = subprocess.run(["git", "-c", "http.proxy=", "ls-remote", f"http://{host}:{port}/x.git"], capture_output=True, text=True)
    assert r.returncode != 0 and "not allowed" in r.stderr
    assert server.hits == []


# ── redirects to private addresses ───────────────────────────────────────
def test_redirect_to_a_private_address_is_blocked():
    nu = mod("netutil")
    calls = []

    def tr(url, h, t, m):
        calls.append(url)
        return (302, {"location": "http://192.168.1.1/admin"}, b"") if "site.example" in url else (200, {}, b"PRIVATE")

    f = nu.Fetcher(transport=tr, sleep=lambda s: None, host_check=lambda h: h == "site.example")
    res = f.get("https://site.example/")
    assert res.status == nu.BLOCKED and res.body == b"" and res.url == "https://site.example/"
    assert calls == ["https://site.example/"]


def test_public_redirects_still_work_and_loops_stop():
    nu = mod("netutil")
    hops = {"https://a.example/": "/b", "https://a.example/b": "https://c.example/", "https://loop.example/": "https://loop.example/"}

    def tr(url, h, t, m):
        return (301, {"location": hops[url]}, b"") if url in hops else (200, {}, b"home")

    f = nu.Fetcher(transport=tr, sleep=lambda s: None, host_check=lambda h: True)
    assert f.get("https://a.example/").body == b"home"
    assert f.get("https://loop.example/").detail == "too many redirects"


def test_dns_that_changes_its_answer_is_blocked(server, monkeypatch):
    """The name looked public when checked, then resolves to this computer when connecting."""
    nu = mod("netutil")
    for k in ("http_proxy", "HTTP_PROXY", "all_proxy", "ALL_PROXY"):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setattr(nu, "_uses_proxy", lambda url: False)
    f = nu.Fetcher(sleep=lambda s: None, host_check=lambda h: True)
    res = f.get(f"http://127.0.0.1:{server.server_address[1]}/admin", guard_ssrf=True)
    assert res.status == nu.BLOCKED and server.hits == []


@pytest.mark.parametrize("ip,public", [
    ("8.8.8.8", True), ("2606:4700:4700::1111", True), ("64:ff9b::808:808", True),
    ("127.0.0.1", False), ("10.1.2.3", False), ("169.254.169.254", False), ("100.64.0.1", False), ("0.0.0.0", False),
    ("::1", False), ("fe80::1%eth0", False), ("::ffff:127.0.0.1", False), ("64:ff9b::a01:203", False), ("nonsense", False),
])
def test_public_address(ip, public):
    assert mod("netutil").is_public_address(ip) is public


# ── the standalone server ────────────────────────────────────────────────
def test_serve_needs_the_token_and_a_local_caller(person):
    pytest.importorskip("fastapi")
    from fastapi.testclient import TestClient

    client = TestClient(mod("backend.api").create_app("s3cret"), base_url="http://127.0.0.1:8787")
    wipe, ok = "/api/plugins/optic/wipe", {"Authorization": "Bearer s3cret"}
    mod("identity").decide("github", "monadev", mine=True)
    assert client.post(wipe).status_code == 401
    assert client.post(wipe, headers={"Authorization": "Bearer nope"}).status_code == 401
    assert client.get("/api/plugins/optic/overview").status_code == 401
    assert client.post(wipe, headers={**ok, "Origin": "https://evil.example"}).status_code == 403
    assert client.post(wipe, headers={**ok, "Host": "evil.example"}).status_code == 403
    assert client.post(wipe, headers={**ok, "Host": "127.0.0.1.evil.example"}).status_code == 403
    assert mod("identity").load()["accounts"]
    pre = client.options(wipe, headers={"Origin": "http://localhost:9119", "Access-Control-Request-Method": "POST",
                                        "Access-Control-Request-Headers": "authorization"})
    assert pre.status_code == 200
    assert client.post(wipe, headers={**ok, "Origin": "http://localhost:9119"}).status_code == 200
    assert mod("identity").load()["accounts"] == []


def test_preview_app_refuses_other_origins(person):
    pytest.importorskip("fastapi")
    from fastapi.testclient import TestClient

    client = TestClient(mod("backend.api").create_app(), base_url="http://127.0.0.1:8796")
    wipe = "/api/plugins/optic/wipe"
    assert client.post(wipe, headers={"Origin": "http://localhost:3000"}).status_code == 403
    assert client.post(wipe, headers={"Origin": "null"}).status_code == 403
    assert client.post(wipe, headers={"Origin": "http://127.0.0.1:8796"}).status_code == 200


def test_website_answers_through_the_api(person):
    pytest.importorskip("fastapi")
    from fastapi.testclient import TestClient

    client = TestClient(mod("backend.api").create_app(), base_url="http://127.0.0.1")
    asked = [q["target"] for q in client.get("/api/plugins/optic/overview").json()["questions"]]
    assert asked == ["@monadev", "@bobbuilder"]  # the panel's questions, the user's own first
    r = client.post("/api/plugins/optic/profile", json={"action": "confirm", "platform": "website", "handle": "https://mona.dev"})
    assert [w["url"] for w in r.json()["profile"]["websites"]] == ["https://mona.dev"]
    r = client.post("/api/plugins/optic/profile", json={"action": "remove_website", "url": "https://mona.dev/"})
    assert r.json()["profile"]["websites"] == [] and r.json()["profile"]["websiteCandidates"][0]["status"] == "rejected"


# ── Windows ──────────────────────────────────────────────────────────────
def test_model_python_is_found_where_this_os_puts_it(tmp_path):
    steer = mod("steering")
    subprocess.run([sys.executable, "-m", "venv", "--without-pip", str(tmp_path / "v")], check=True)
    assert steer._venv_python(tmp_path / "v").is_file()


def test_github_cli_login_is_found_per_os(tmp_path, monkeypatch):
    h = mod("harvester")
    monkeypatch.delenv("GH_CONFIG_DIR")
    monkeypatch.delenv("XDG_CONFIG_HOME", raising=False)
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("APPDATA", str(tmp_path / "AppData"))
    want = tmp_path / "AppData" / "GitHub CLI" if os.name == "nt" else tmp_path / ".config" / "gh"
    assert h._gh_config_dir() == want
    want.mkdir(parents=True)
    (want / "hosts.yml").write_text("github.com:\n    user: monadev\n    oauth_token: gho_secret\n")
    got = h._harvest_git_and_gh()
    assert got["ghUser"] == "monadev" and "gho_secret" not in json.dumps(got)


def test_panel_wording_is_not_mac_only():
    src = (Path(__file__).resolve().parent.parent / "desktop" / "plugin.js").read_text(encoding="utf-8")
    assert not re.search(r"\bthis mac\b", src, re.I) and "from Finder'" not in src
