"""Keep every test away from the real person at this computer, on every OS."""

import os
import pathlib

import pytest

if os.name == "nt":  # Path.home() ignores HOME on Windows, and the tests set HOME
    pathlib.Path.home = classmethod(lambda cls: cls(os.environ.get("HOME") or os.environ["USERPROFILE"]))


@pytest.fixture(autouse=True)
def no_real_logins(tmp_path, monkeypatch):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path / "hermes"))
    monkeypatch.setenv("GH_CONFIG_DIR", str(tmp_path / "gh"))
    monkeypatch.setenv("GIT_CONFIG_GLOBAL", str(tmp_path / "gitconfig"))
