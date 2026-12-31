"""What the chat tools and the terminal commands both need: start an audit, find the latest one, shorten it."""

from __future__ import annotations

from typing import Any, Dict, List

from . import identity as prof
from .backend.runner import execute_zero_input_sweep
from .host import current
from .schemas import COMPLIANCE_NOTICE, normalize_lens
from .storage import list_reports, load_report

_ALL_LENSES = ["career", "founder", "visa", "shadow"]


def pick_lenses(raw: Any, default: List[str]) -> List[str]:
    items = raw.split(",") if isinstance(raw, str) else list(raw or [])
    return [normalize_lens(str(x).strip()) for x in items if str(x).strip()] or default


def run(*, lenses: Any = None, handles: Any = None, website: Any = "", emails: Any = None, check_breaches: bool = False,
        wider_search: bool = False, offline: bool = False, use_llm: bool = False, first_impressions: bool = True,
        age_18_affirmed: bool = False, first_party_consent: bool = False) -> Dict[str, Any]:
    return execute_zero_input_sweep(
        lenses=pick_lenses(lenses, _ALL_LENSES),
        region=current().region,
        age_18_affirmed=age_18_affirmed,
        first_party_consent=first_party_consent,
        extra_handles=handles,
        extra_website=str(website or ""),
        emails=list(emails or []),
        check_breaches=check_breaches,
        wider_search=wider_search,
        probe_public_urls=not offline,
        use_llm=use_llm,
        use_steering=first_impressions,
    )


def questions() -> List[Dict[str, Any]]:
    """Accounts and websites found on this computer that nobody has said yes or no to. Nothing goes online."""
    from .backend.store import get_extra_scope_paths
    from .harvester import harvest_hermes_scope
    from .pipeline import no_network

    with no_network():
        return prof.open_questions(harvest_hermes_scope(extra_roots=get_extra_scope_paths())["identity"])


def latest_reports() -> Dict[str, Dict[str, Any]]:
    """Newest saved report per audience, preferring final (after the public check) over local-only."""
    best: Dict[str, Dict[str, Any]] = {}
    for summary in list_reports(limit=40):
        lens = summary.get("lens")
        if not lens or lens in best and best[lens].get("phase") == "final":
            continue
        rep = load_report(summary["scanId"])
        if rep and (lens not in best or rep.get("phase") == "final"):
            best[lens] = rep
    return best


def compact(result: Dict[str, Any]) -> Dict[str, Any]:
    """What the agent needs to answer the user, without the raw graph or traces."""
    reads = {}
    for lens, rep in (result.get("reportsByLens") or {}).items():
        r = rep.get("readout") or {}
        reads[lens] = {k: r.get(k) for k in ("audience", "headline", "fixFirst", "working", "connectable", "improve",
                                              "unchecked", "audienceRead", "accountsToList", "knownFor", "remediation")}
    hs = result.get("harvestSummary") or {}
    pr = result.get("purgeReceipt") or {}
    cov = result.get("coverage") or {}
    return {
        "readouts": reads,
        "accountsChecked": hs.get("accounts") or [],
        "isThisYou": [*(hs.get("candidates") or []), *(result.get("possibleProfiles") or [])][:12],
        "nothingLookedUp": bool(cov) and not cov.get("attempted"),
        "localCleanup": {
            "verified": pr.get("verified"),
            "documentsCleared": pr.get("buffersCleared"),
            "keyDestroyed": pr.get("keyDestroyed"),
            "plaintextOnDisk": pr.get("plaintextOnDisk"),
            "eraseMethod": pr.get("eraseMethod"),
        },
        "publicCheck": {k: cov.get(k) for k in ("attempted", "ok", "notFound", "unavailable")} if cov else None,
        "network": result.get("network"),
        "note": COMPLIANCE_NOTICE,
    }
