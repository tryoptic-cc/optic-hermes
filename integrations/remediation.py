"""Remediation links for the readout. Optic does not delete anything.

* JustDeleteMe (MIT) — deletion URLs for accounts the user already confirmed.
* Data brokers — Optic's own short list, shown on the privacy lens. Each link is
  the broker's own page, checked against the page itself or against what the
  broker filed in California's public registry.
* git-filter-repo — guidance only, and only when a credential was found.
  The tool is GPL-2.0 and is not bundled. Optic never rewrites git history.
"""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, List

_JDM = Path(__file__).resolve().parent.parent / "third_party" / "jdm" / "sites.json"

# Checked 2026-12-31. "Opened" means the page was read; "filed" means it is the privacy page the broker
# registered with California (https://cppa.ca.gov/data_broker_registry), for sites that turn scripts away.
_BROKERS = (
    ("Spokeo", "https://www.spokeo.com/optout"),  # opened
    ("Whitepages", "https://www.whitepages.com/suppression-requests"),  # opened
    ("BeenVerified", "https://www.beenverified.com/svc/optout/search/comprehensive_optouts"),  # filed
    ("Intelius", "https://www.intelius.com/privacy-center"),  # filed, and linked from its home page
    ("TruthFinder", "https://www.truthfinder.com/privacy-center/"),  # filed
    ("Instant Checkmate", "https://www.instantcheckmate.com/privacy-center"),  # filed
    ("TruePeopleSearch", "https://www.truepeoplesearch.com/privacy"),  # filed
    ("FastPeopleSearch", "https://www.fastpeoplesearch.com/privacy"),  # filed
    ("PeopleFinders", "https://www.peoplefinders.com/about/privacy"),  # filed
    ("Acxiom", "https://www.acxiom.com/optout/"),  # opened
    ("LexisNexis", "https://optout.lexisnexis.com/"),  # opened
    ("Epsilon", "https://legal.epsilon.com/dsr/"),  # opened and filed
)

# One request to every broker registered with the state. California residents only.
_STATE_REQUEST = {
    "name": "California's DROP tool",
    "url": "https://privacy.ca.gov/drop/",
    "who": "California residents: one request reaches every registered data broker.",
}

_NAMES = {
    "github": ("GitHub",),
    "x": ("Twitter", "X"),
    "hackernews": ("Hacker News",),
    "reddit": ("Reddit",),
    "linkedin": ("LinkedIn",),
    "instagram": ("Instagram",),
    "facebook": ("Facebook",),
    "bluesky": ("Bluesky",),
    "mastodon": ("Mastodon.social", "Mastodon"),
    "gitlab": ("GitLab",),
    "medium": ("Medium",),
    "youtube": ("YouTube",),
    "tiktok": ("TikTok",),
    "devto": ("DEV", "dev.to"),
}

_HISTORY = (
    "A credential showed up in what Optic read. Deleting the copy you can see does not remove it from git history. "
    "Optic will not rewrite your repositories. Rotate the credential first. If it was committed, git-filter-repo "
    "(a separate GPL-2.0 tool you install yourself) is the usual way to strip it from history you control. "
    "Force-pushing rewrites history for everyone who cloned the repo. This is not a suggestion to delete posts in bulk."
)


@lru_cache(maxsize=1)
def _jdm_index() -> Dict[str, Dict[str, Any]]:
    try:
        rows = json.loads(_JDM.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return {str(row.get("name") or "").lower(): row for row in rows if isinstance(row, dict)}


def deletion_links(accounts: List[Dict[str, Any]], limit: int = 6) -> List[Dict[str, str]]:
    index = _jdm_index()
    out: List[Dict[str, str]] = []
    seen = set()
    for account in accounts or []:
        plat = str(account.get("platform") or "").lower()
        for name in _NAMES.get(plat, ()):
            row = index.get(name.lower())
            if not row or name.lower() in seen:
                continue
            seen.add(name.lower())
            out.append({
                "name": str(row.get("name") or name),
                "url": str(row.get("url") or ""),
                "difficulty": str(row.get("difficulty") or ""),
                "platform": plat,
            })
            break
        if len(out) >= limit:
            break
    return [row for row in out if row["url"]]


def broker_opt_outs() -> List[Dict[str, str]]:
    return [{"name": name, "url": url} for name, url in _BROKERS]


def build(*, lens: str, findings: List[Any], accounts: List[Dict[str, Any]]) -> Dict[str, Any]:
    privacy = lens in ("shadow", "privacy")
    secrets = any(getattr(f, "kind", "") == "secret" or (isinstance(f, dict) and f.get("kind") == "secret") for f in findings or [])
    block: Dict[str, Any] = {
        "accountDeletion": deletion_links(accounts),
        "dataBrokers": broker_opt_outs() if privacy else [],
        "stateRequest": dict(_STATE_REQUEST) if privacy else {},
        "history": _HISTORY if secrets else "",
        "note": "Optic does not close accounts, opt you out, or rewrite git history. These are links and steps for you to use if you want them.",
    }
    if not block["accountDeletion"] and not block["dataBrokers"] and not block["history"]:
        return {}
    return block
