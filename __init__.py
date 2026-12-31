"""Optic for Hermes: see how your public footprint reads to a recruiter, investor,
background check or stranger, and what to fix first.

One engine (``backend/runner.py``), four agent tools, one slash command, one CLI:

    optic_audit    run an audit: local read (offline) → cleanup → public check → first impressions
    optic_report   show the latest readout for an audience
    optic_profile  view / confirm / reject your saved accounts and websites
    optic_forget   delete everything Optic has stored

    /optic [career|founder|visa|privacy]          latest readout in chat
    hermes optic [run|report|profile|forget|setup|serve|export-guide]      (cli.py)
"""

from __future__ import annotations

import json
from functools import wraps
from typing import Any, Callable, List, Literal

from hermes_sdk import CommandContext, Plugin, ToolCall, ToolError, ToolParams
from pydantic import Field, model_validator

from . import audit, cli
from . import identity as prof
from .analyzer import render_markdown_dossier
from .host import lent
from .schemas import COMPLIANCE_NOTICE, normalize_lens
from .storage import wipe_all_data

plugin = Plugin()
plugin.include(cli.commands)

Lens = Literal["career", "founder", "visa", "privacy"]


def _ok(**payload: Any) -> str:
    return json.dumps({"ok": True, **payload}, ensure_ascii=False)


def _refuse(message: str, **details: Any) -> ToolError:
    return ToolError(message, {"ok": False, **details})


class _Inputs(ToolParams, extra="ignore"):
    """Models send unknown fields, and null for fields they leave out. Neither should fail the call."""

    @model_validator(mode="before")
    @classmethod
    def _drop_nulls(cls, data: Any) -> Any:
        return {k: v for k, v in data.items() if v is not None} if isinstance(data, dict) else data


def _tool(fn: Callable[..., Any]) -> Callable[..., Any]:
    """Add a tool that works in the folders of the Hermes profile it is called from."""
    @wraps(fn)
    def handler(ctx: ToolCall, args: Any) -> Any:
        with lent(ctx.services):
            return fn(ctx, args)
    return plugin.tool(toolset="optic")(handler)


# ── optic_audit ──────────────────────────────────────────────────────────
class AuditInputs(_Inputs):
    age_18_affirmed: bool = Field(description="User confirmed they are 18 or older.")
    first_party_consent: bool = Field(description="User confirmed they are auditing only themselves.")
    lenses: List[Lens] = Field([], description="Audiences to check. Default: all four.")
    handles: str = Field("", description="Accounts the user named in this chat as theirs, e.g. 'github:octocat, "
                                         "bluesky:me.bsky.social'. Never ones you found or guessed.")
    website: str = Field("", description="The user's website, only if they gave it in this chat.")
    emails: List[str] = Field([], description="Only if the user offers them: their own emails, for linked-account checks.")
    check_breaches: bool = Field(False, description="Only if the user agrees: check those emails against a public breach index.")
    wider_search: bool = Field(False, description="Only if the user asks: also try their username on other sites and open "
                                                  "domains that look like theirs.")
    offline: bool = Field(False, description="True = never use the network; local files only.")
    use_llm: bool = Field(False, description="Only if the user agrees: let the host model see public handles and a redacted summary.")


@_tool
def optic_audit(ctx: ToolCall, args: AuditInputs) -> str | ToolError:
    """Audit the user's OWN public footprint and report how it reads to a recruiter, investor, background check \
and stranger, with the few things to fix first. Reads local context with no network, clears its working \
copies, then checks the user's public accounts on free open sources. Needs no input beyond the two \
confirmations; it finds the user's accounts itself."""
    try:
        return _ok(**audit.compact(audit.run(**dict(args))))
    except ValueError as exc:
        return _refuse(str(exc), complianceNotice=COMPLIANCE_NOTICE)
    except Exception as exc:  # noqa: BLE001
        return _refuse(f"Audit failed: {type(exc).__name__}: {exc}")


# ── optic_report ─────────────────────────────────────────────────────────
class ReportInputs(_Inputs):
    lens: Lens = Field("career", description="Which audience's readout to show.")


@_tool
def optic_report(ctx: ToolCall, args: ReportInputs) -> str | ToolError:
    """Show the user's latest Optic readout for one audience (career, founder, visa, privacy) as markdown."""
    saved = audit.latest_reports()
    if not saved:
        return _refuse("No audit yet. Run optic_audit first.")
    rep = saved.get(normalize_lens(args.lens)) or next(iter(saved.values()))
    return _ok(lens=rep.get("lens"), generatedAt=rep.get("generatedAt"), phase=rep.get("phase"),
               markdown=render_markdown_dossier(rep), available=sorted(saved))


# ── optic_profile ────────────────────────────────────────────────────────
class ProfileInputs(_Inputs):
    action: Literal["show", "confirm", "reject", "add", "add_website", "remove_website"] = "show"
    platform: str = ""
    handle: str = ""
    website: str = ""


@_tool
def optic_profile(ctx: ToolCall, args: ProfileInputs) -> str | ToolError:
    """The user's saved public accounts and websites (no sensitive data). Use 'confirm' or 'reject' when the user \
answers whether an account Optic found is theirs, never on your own judgement: a confirmed one gets looked up online. \
Optic remembers and never checks rejected ones again."""
    if args.action in ("confirm", "reject", "add"):
        if not (args.platform and args.handle) or prof.decide(args.platform, args.handle, mine=args.action != "reject") is None:
            return _refuse("Give a platform and a valid handle, e.g. platform='bluesky', handle='me.bsky.social'.")
    elif args.action == "add_website":
        if not prof.add_website(args.website, source="you"):
            return _refuse("That doesn't look like a website address.")
    elif args.action == "remove_website":
        prof.remove_website(args.website)
    return _ok(profile=prof.load())


# ── optic_forget ─────────────────────────────────────────────────────────
class ForgetInputs(_Inputs):
    confirm: bool = Field(description="True only after the user said yes to deleting everything.")


@_tool
def optic_forget(ctx: ToolCall, args: ForgetInputs) -> str | ToolError:
    """Delete everything Optic has stored: reports, history and the saved profile. Requires confirm=true after asking the user."""
    if args.confirm is not True:
        return _refuse("Ask the user to confirm, then call again with confirm=true. This deletes all Optic reports and the saved profile.")
    return _ok(**wipe_all_data())


# ── /optic ───────────────────────────────────────────────────────────────
@plugin.command("optic", "Your latest Optic readout", args_hint="[career|founder|visa|privacy]")
def optic_command(ctx: CommandContext, raw_args: str) -> str:
    arg = (raw_args or "").strip().lower()
    if arg in ("help", "?"):
        return "/optic [career|founder|visa|privacy] shows your latest readout. Ask Hermes to “run an Optic audit” to refresh it."
    with lent(ctx.services):
        saved = audit.latest_reports()
    if not saved:
        return "No Optic audit yet. Ask Hermes: “run an Optic audit on me”, or run `hermes optic run` in a terminal."
    lens = normalize_lens(arg) if arg in ("career", "founder", "visa", "privacy", "shadow") else "career"
    return render_markdown_dossier(saved.get(lens) or next(iter(saved.values())))


plugin.skill("optic", "skills/optic/SKILL.md", "Audit the user's own public footprint with Optic.")

plugin.system_prompt_section(
    "optic",
    "Optic is installed. When the user asks how they come across online, what a recruiter/investor would find, or to "
    "check their footprint: confirm once that they're 18+ and asking about themselves, then call `optic_audit`. "
    "Optic finds their accounts and asks which are theirs. Never answer that for them, or run it on another person.",
    max_chars=400,
)
