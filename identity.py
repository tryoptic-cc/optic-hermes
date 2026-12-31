"""Your saved public identity: the accounts, websites and links Optic should check.

This is the one thing Optic keeps between runs on purpose, so the next audit
needs no input at all. It holds only public identifiers you would put on a
business card: platform handles, website URLs and public profile links.
It never holds emails, phone numbers, documents, posts or secrets.

Every entry has a status:

* ``confirmed`` - you said it's yours, or the evidence is unambiguous
  (your own Hermes notes, your git/gh login, your website links to it).
  Confirmed accounts are checked and scored.
* ``candidate`` - Optic found an account with the same name but can't tell
  if it's you. Shown for you to confirm; never scored.
* ``rejected`` - you said "not me". Never checked again.
"""

from __future__ import annotations

import json
import re
import threading
from datetime import datetime, timezone
from typing import Any, Dict, Iterable, List, Optional

from .storage import get_optic_data_dir

CONFIRMED = "confirmed"
CANDIDATE = "candidate"
REJECTED = "rejected"
_STATUSES = (CONFIRMED, CANDIDATE, REJECTED)

PLATFORM_ALIASES = {
    "gh": "github", "github": "github",
    "x": "x", "twitter": "x", "x (twitter)": "x",
    "hn": "hackernews", "hacker news": "hackernews", "hackernews": "hackernews", "ycombinator": "hackernews",
    "reddit": "reddit", "bluesky": "bluesky", "bsky": "bluesky",
    "mastodon": "mastodon", "linkedin": "linkedin", "li": "linkedin",
    "instagram": "instagram", "ig": "instagram", "youtube": "youtube",
    "medium": "medium", "substack": "substack", "gitlab": "gitlab",
    "threads": "threads", "tiktok": "tiktok", "devto": "devto", "dev.to": "devto",
    "keybase": "keybase", "pypi": "pypi", "huggingface": "huggingface", "npm": "npm",
    "codeberg": "codeberg",
}

PROFILE_URLS = {
    "github": "https://github.com/{h}",
    "x": "https://x.com/{h}",
    "hackernews": "https://news.ycombinator.com/user?id={h}",
    "reddit": "https://www.reddit.com/user/{h}",
    "bluesky": "https://bsky.app/profile/{h}",
    "linkedin": "https://www.linkedin.com/in/{h}",
    "instagram": "https://www.instagram.com/{h}",
    "youtube": "https://www.youtube.com/@{h}",
    "medium": "https://medium.com/@{h}",
    "substack": "https://{h}.substack.com",
    "gitlab": "https://gitlab.com/{h}",
    "threads": "https://www.threads.net/@{h}",
    "tiktok": "https://www.tiktok.com/@{h}",
    "devto": "https://dev.to/{h}",
    "keybase": "https://keybase.io/{h}",
    "pypi": "https://pypi.org/user/{h}/",
    "huggingface": "https://huggingface.co/{h}",
    "npm": "https://www.npmjs.com/~{h}",
    "codeberg": "https://codeberg.org/{h}",
}

_LABELS = {
    "github": "GitHub", "x": "X", "hackernews": "Hacker News", "linkedin": "LinkedIn", "youtube": "YouTube",
    "gitlab": "GitLab", "tiktok": "TikTok", "devto": "DEV", "pypi": "PyPI", "huggingface": "Hugging Face", "npm": "npm",
}

_HANDLE_OK = re.compile(r"^[A-Za-z0-9_.@-]{1,80}$")
_LOCK = threading.RLock()


def norm_platform(p: str) -> str:
    low = (p or "").strip().lower()
    return PLATFORM_ALIASES.get(low, low)


def platform_label(p: str) -> str:
    n = norm_platform(p)
    return _LABELS.get(n) or n.capitalize()


def norm_handle(platform: str, handle: str) -> str:
    h = (handle or "").strip()
    if platform == "mastodon":
        return h.lstrip("@").lower()
    return h.lstrip("@").strip("/").strip()


def profile_url(platform: str, handle: str) -> Optional[str]:
    p = norm_platform(platform)
    if p == "mastodon" and "@" in handle:
        user, _, inst = handle.lstrip("@").partition("@")
        return f"https://{inst}/@{user}" if inst else None
    tpl = PROFILE_URLS.get(p)
    return tpl.format(h=handle) if tpl else None


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _path():
    return get_optic_data_dir() / "profile.json"


def _empty() -> Dict[str, Any]:
    return {"version": 2, "accounts": [], "websites": [], "websiteCandidates": [], "updatedAt": None}


def _migrate(data: Dict[str, Any]) -> Dict[str, Any]:
    """Version 1 confirmed accounts and websites it found by itself. Keep only what the user said yes to."""
    data.setdefault("websites", [])
    data.setdefault("websiteCandidates", [])
    if data.get("version") == 2:
        return data
    for a in data["accounts"]:
        if a.get("status") == CONFIRMED and a.get("source") != "you":
            a["status"] = CANDIDATE
    for w in [w for w in data["websites"] if w.get("source") != "you"]:
        data["websites"].remove(w)
        data["websiteCandidates"].append({**w, "status": CANDIDATE, "reason": "Found in an earlier check."})
    data["version"] = 2
    return data


def load() -> Dict[str, Any]:
    p = _path()
    if not p.is_file():
        return _empty()
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
        if not isinstance(data, dict) or not isinstance(data.get("accounts"), list):
            return _empty()
        return _migrate(data)
    except (OSError, ValueError):
        return _empty()


def _save(data: Dict[str, Any]) -> Dict[str, Any]:
    data["updatedAt"] = _now()
    p = _path()
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    tmp.replace(p)
    return data


def _find(data: Dict[str, Any], platform: str, handle: str) -> Optional[Dict[str, Any]]:
    for a in data["accounts"]:
        if a["platform"] == platform and a["handle"].lower() == handle.lower():
            return a
    return None


def upsert_account(platform: str, handle: str, *, status: str, source: str, reason: str = "",
                   force: bool = False, data: Optional[Dict[str, Any]] = None) -> Optional[Dict[str, Any]]:
    """Add or update one account. A user's own decision (force=True) always wins;
    automatic discovery never overrides a confirmation or a rejection."""
    p = norm_platform(platform)
    h = norm_handle(p, handle)
    if not p or not h or not _HANDLE_OK.match(h) or status not in _STATUSES:
        return None
    own = data is None
    with _LOCK:
        d = load() if own else data
        cur = _find(d, p, h)
        if cur is None:
            cur = {"platform": p, "handle": h, "url": profile_url(p, h), "status": status,
                   "source": source, "reason": reason, "addedAt": _now()}
            d["accounts"].append(cur)
        elif force or (cur["status"] == CANDIDATE and status == CONFIRMED):
            cur.update(status=status, source=source, reason=reason or cur.get("reason", ""))
        if own:
            _save(d)
    return cur


def _clean_website(url: str) -> Optional[str]:
    u = (url or "").strip()
    if not u:
        return None
    if not u.startswith(("http://", "https://")):
        u = "https://" + u
    return u if re.match(r"^https?://[A-Za-z0-9.-]+\.[A-Za-z]{2,}(/[^\s]*)?$", u) else None


def website_key(url: str) -> str:
    """The same site however it was written: scheme, ``www.``, case and trailing slash don't matter."""
    host, _, path = re.sub(r"^https?://", "", (url or "").strip(), flags=re.I).partition("/")
    return (re.sub(r"^www\.", "", host.lower()) + "/" + path).rstrip("/")


def add_website(url: str, *, source: str = "you", data: Optional[Dict[str, Any]] = None) -> Optional[str]:
    """Save a website as the user's. Only the user (source="you") can undo their own "not mine"."""
    u = _clean_website(url)
    if not u:
        return None
    key = website_key(u)
    own = data is None
    with _LOCK:
        d = load() if own else data
        if source != "you" and any(website_key(w["url"]) == key and w["status"] == REJECTED for w in d["websiteCandidates"]):
            return None
        d["websiteCandidates"] = [w for w in d["websiteCandidates"] if website_key(w["url"]) != key]
        cur = next((w for w in d["websites"] if website_key(w["url"]) == key), None)
        if cur is None:
            d["websites"].append({"url": u, "source": source, "addedAt": _now()})
        elif source == "you":
            cur["source"] = "you"
        if own:
            _save(d)
    return u


def suggest_website(url: str, *, source: str, reason: str = "", data: Optional[Dict[str, Any]] = None) -> Optional[str]:
    """Remember a website as a question. Never changes one the user already answered."""
    u = _clean_website(url)
    if not u:
        return None
    key = website_key(u)
    own = data is None
    with _LOCK:
        d = load() if own else data
        if not any(website_key(w["url"]) == key for w in d["websites"] + d["websiteCandidates"]):
            d["websiteCandidates"].append({"url": u, "status": CANDIDATE, "source": source, "reason": reason, "addedAt": _now()})
        if own:
            _save(d)
    return u


def remove_website(url: str) -> bool:
    """The user says this site isn't theirs. Remembered, so finding it again in a file doesn't bring it back."""
    u = _clean_website(url)
    if not u:
        return False
    key = website_key(u)
    with _LOCK:
        d = load()
        before = len(d["websites"])
        d["websites"] = [w for w in d["websites"] if website_key(w["url"]) != key]
        d["websiteCandidates"] = [w for w in d["websiteCandidates"] if website_key(w["url"]) != key]
        d["websiteCandidates"].append({"url": u, "status": REJECTED, "source": "you",
                                       "reason": "You said this isn't yours.", "addedAt": _now()})
        _save(d)
        return len(d["websites"]) < before


def decide(platform: str, handle: str, *, mine: bool) -> Optional[Dict[str, Any]]:
    """The user's answer to 'is this you?'. For a website, platform is "website" and handle is its address."""
    if norm_platform(platform) == "website":
        u = _clean_website(handle)
        if not u:
            return None
        add_website(u) if mine else remove_website(u)
        return {"platform": "website", "handle": u, "status": CONFIRMED if mine else REJECTED}
    return upsert_account(platform, handle, status=CONFIRMED if mine else REJECTED, source="you",
                          reason="You confirmed this is you." if mine else "You said this isn't you.", force=True)


def merge_discovered(entries: Iterable[Dict[str, Any]]) -> Dict[str, Any]:
    """Fold one run's discoveries in, in a single write."""
    with _LOCK:
        d = load()
        for e in entries:
            if e.get("website") and e.get("status") == CANDIDATE:
                suggest_website(e["website"], source=e.get("source", "discovered"), reason=e.get("reason", ""), data=d)
            elif e.get("website"):
                add_website(e["website"], source=e.get("source", "discovered"), data=d)
            else:
                upsert_account(e.get("platform", ""), e.get("handle", ""), status=e.get("status", CANDIDATE),
                               source=e.get("source", "discovered"), reason=e.get("reason", ""), data=d)
        return _save(d)


def accounts(status: Optional[str] = None) -> List[Dict[str, Any]]:
    return [a for a in load()["accounts"] if status is None or a["status"] == status]


def open_questions(found: Dict[str, Any], data: Optional[Dict[str, Any]] = None) -> List[Dict[str, Any]]:
    """Every account and website the user hasn't answered yet, likeliest theirs first.

    ``found`` is the harvester's ``identity``. Finding something in the user's own files is
    never a yes: only the user's answer lets Optic look it up online.
    """
    d = load() if data is None else data
    seen = {(a["platform"], a["handle"].lower()) for a in d["accounts"] if a["status"] != CANDIDATE}
    seen |= {("website", website_key(w["url"])) for w in d["websites"]}
    seen |= {("website", website_key(w["url"])) for w in d["websiteCandidates"] if w["status"] != CANDIDATE}
    out: List[Dict[str, Any]] = []

    def ask(platform: str, handle: str, source: str, reason: str) -> None:
        p = norm_platform(platform)
        site = p == "website"
        h = _clean_website(handle) if site else norm_handle(p, handle)
        key = (p, website_key(h) if site else h.lower()) if h else None
        if key is None or key in seen:
            return
        seen.add(key)
        out.append({"platform": p, "handle": h, "target": h if site else f"@{h}", "source": source, "reason": reason,
                    "url": h if site else profile_url(p, h) or ""})

    for h in found.get("handles") or []:
        ask(h["platform"], h["handle"], h.get("source", "local"), h.get("reason", ""))
    for u in found.get("websites") or []:
        ask("website", u, "local", "Written in your Hermes USER.md.")
    for h in (found.get("candidateHandles") or []) + [a for a in d["accounts"] if a["status"] == CANDIDATE]:
        ask(h["platform"], h["handle"], h.get("source", "local"), h.get("reason", ""))
    for u in found.get("candidateWebsites") or []:
        ask("website", u, "local", "Mentioned in your files; could be someone else's.")
    for w in d["websiteCandidates"]:
        ask("website", w["url"], w.get("source", "local"), w.get("reason", ""))
    return out


def websites() -> List[str]:
    return [w["url"] for w in load()["websites"]]


def is_rejected(platform: str, handle: str) -> bool:
    a = _find(load(), norm_platform(platform), norm_handle(norm_platform(platform), handle))
    return bool(a and a["status"] == REJECTED)


def parse_handles(raw: Any) -> List[Dict[str, str]]:
    """Accept 'github:octocat, x:@jane', '@mona@hachyderm.io', or [{platform, handle}]."""
    items: List[Any]
    if isinstance(raw, str):
        items = [t.strip() for t in re.split(r"[,\n;]+", raw) if t.strip()]
    elif isinstance(raw, list):
        items = raw
    else:
        return []
    out: List[Dict[str, str]] = []
    for it in items:
        if isinstance(it, dict):
            p, h = norm_platform(str(it.get("platform") or "")), str(it.get("handle") or "")
        else:
            s = str(it).strip()
            if re.match(r"^@?[A-Za-z0-9_]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$", s):
                p, h = "mastodon", s
            elif s.startswith(("http://", "https://")):
                found = handles_from_urls(s)
                out.extend(found)
                continue
            elif ":" in s:
                p, h = s.split(":", 1)
                p = norm_platform(p)
            else:
                p, h = "github", s
        h = norm_handle(p, h)
        if p and h and _HANDLE_OK.match(h):
            out.append({"platform": p, "handle": h})
    return out


_URL_PATTERNS = (
    ("github", re.compile(r"github\.com/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))(?=[/\s)\]\"'>,]|$)", re.I)),
    ("x", re.compile(r"(?:twitter|x)\.com/([A-Za-z0-9_]{2,15})(?=[/\s)\]\"'>,?]|$)", re.I)),
    ("linkedin", re.compile(r"linkedin\.com/in/([A-Za-z0-9_-]{2,60})", re.I)),
    ("reddit", re.compile(r"reddit\.com/(?:u|user)/([A-Za-z0-9_-]{2,30})", re.I)),
    ("instagram", re.compile(r"instagram\.com/([A-Za-z0-9_.]{2,30})(?=[/\s)\]\"'>,?]|$)", re.I)),
    ("youtube", re.compile(r"youtube\.com/@([A-Za-z0-9_.-]{2,40})", re.I)),
    ("medium", re.compile(r"medium\.com/@([A-Za-z0-9_.-]{2,40})", re.I)),
    ("substack", re.compile(r"\b([A-Za-z0-9_-]{2,40})\.substack\.com", re.I)),
    ("bluesky", re.compile(r"bsky\.app/profile/([A-Za-z0-9_.-]{2,60})", re.I)),
    ("hackernews", re.compile(r"news\.ycombinator\.com/user\?id=([A-Za-z0-9_-]{2,30})", re.I)),
    ("gitlab", re.compile(r"gitlab\.com/([A-Za-z0-9_.-]{2,40})(?=[/\s)\]\"'>,]|$)", re.I)),
)
_IGNORED_SLUGS = {
    "home", "explore", "search", "settings", "login", "signup", "about", "privacy", "terms", "help", "intent",
    "share", "status", "i", "topics", "features", "orgs", "sponsors", "marketplace", "pricing", "enterprise",
    "nousresearch", "anthropics", "openai", "google", "vercel", "facebook", "microsoft", "apple", "www",
}


def handles_from_urls(text: str) -> List[Dict[str, str]]:
    out: List[Dict[str, str]] = []
    seen = set()
    for plat, rx in _URL_PATTERNS:
        for m in rx.finditer(text or ""):
            h = m.group(1).rstrip(".")
            if h.lower() in _IGNORED_SLUGS or (plat, h.lower()) in seen:
                continue
            seen.add((plat, h.lower()))
            out.append({"platform": plat, "handle": h})
    return out


# "GitHub: octocat", "my twitter is @jane", "HN - mona", "Bluesky: mona.bsky.social"
_LABELLED = re.compile(
    r"\b(github|gh|twitter|x|hacker\s*news|hn|reddit|bluesky|bsky|mastodon|linkedin|instagram|ig|youtube|medium|"
    r"substack|gitlab|threads|tiktok|dev\.to)\b"
    r"(?:\s+(?:handle|username|user|account|profile|id))?\s*(?:is|=|:|-|–)\s*"
    r"(@?[A-Za-z0-9_][A-Za-z0-9_.-]{0,60}(?:@[A-Za-z0-9.-]+\.[A-Za-z]{2,})?)",
    re.I,
)


def handles_from_text(text: str) -> List[Dict[str, str]]:
    """Handles written out in the user's own notes or resume, labelled or as URLs."""
    found = handles_from_urls(text)
    seen = {(f["platform"], f["handle"].lower()) for f in found}
    for m in _LABELLED.finditer(text or ""):
        p = norm_platform(re.sub(r"\s+", " ", m.group(1).lower()))
        h = norm_handle(p, m.group(2).rstrip(".,;:"))
        if p == "x" and m.group(1).lower() == "x" and not m.group(2).startswith("@"):
            continue  # a bare "x: 5" is not a handle
        if not h or h.lower() in _IGNORED_SLUGS or (p, h.lower()) in seen:
            continue
        if p == "reddit":
            h = re.sub(r"^u/", "", h)
        seen.add((p, h.lower()))
        found.append({"platform": p, "handle": h})
    return found


_NAME_RX = re.compile(r"(?:^|\n)[ \t]*(?:[-*][ \t]*)?(?:name|full name)[ \t]*[:=-][ \t]*([A-Z][\w'’-]+(?:[ \t]+[A-Z][\w'’-]+){0,3})", re.I)
_MY_NAME_RX = re.compile(r"\bmy name is ([A-Z][\w'’-]+(?:[ \t]+[A-Z][\w'’-]+){0,3})")


def name_from_text(text: str) -> Optional[str]:
    m = _NAME_RX.search(text or "") or _MY_NAME_RX.search(text or "")
    return m.group(1).strip() if m else None
