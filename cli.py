"""The `hermes optic …` commands. ``__init__.py`` adds them to the plugin."""

from __future__ import annotations

import json
import threading
from concurrent.futures import Future, TimeoutError as NotYet
from contextvars import copy_context
from functools import wraps
from typing import Any, Callable, Mapping, Optional

from hermes_sdk import CliArgument, CliContext, CliResult, Plugin

from . import audit
from . import identity as prof
from . import steering as steer
from .analyzer import render_markdown_dossier
from .host import Stopped, current, lent
from .lenses import EXPORT_GUIDES
from .storage import wipe_all_data

commands = Plugin()

_YES = CliArgument("--yes", "I'm 18+ and auditing only myself", flag=True, aliases=("-y",))
_LENS = CliArgument("--lens", "career,founder,visa,privacy (default: all)", default="")


def _command(name: str, description: str, *arguments: CliArgument) -> Callable[..., Any]:
    """Declare one command that works in the folders of the Hermes profile it was started for."""
    def declare(fn: Callable[[CliContext, Mapping[str, Any]], Any]) -> Callable[..., Any]:
        @wraps(fn)
        def handler(ctx: CliContext, args: Mapping[str, Any]) -> Any:
            with lent(ctx.services):
                try:
                    return fn(ctx, args)
                except Stopped:
                    return CliResult("Stopped.", 130)
        return commands.cli_command(name, description, arguments=arguments)(handler)
    return declare


def _stoppable(ctx: CliContext, job: Callable[[], Any]) -> Any:
    """Run a long job so that Ctrl-C ends the command. Hermes tells the command about Ctrl-C through ``wait``."""
    done: Future = Future()

    def work() -> None:
        try:
            done.set_result(job())
        except BaseException as exc:  # noqa: BLE001 - raised again below, on the command's own thread
            done.set_exception(exc)

    threading.Thread(target=copy_context().run, args=(work,), name="optic-command", daemon=True).start()
    while True:
        try:
            return done.result(timeout=0.2)
        except NotYet:
            if done.done():
                raise  # the job itself timed out
            if ctx.wait(0):
                break
    current().stop.set()
    try:
        done.result(timeout=5)  # let it clear its working copies
    except BaseException:  # noqa: BLE001 - the command is ending either way
        pass
    raise Stopped


# ── hermes optic, hermes optic run ───────────────────────────────────────
def _ask_which_are_yours(ctx: CliContext) -> None:
    """Ask about each account and website found on this computer. Optic only looks up the ones confirmed here."""
    asks = audit.questions()
    if asks:
        ctx.echo("Which of these are yours? Optic only looks up the ones you say yes to. Press Enter to skip one.")
    for q in asks:
        answer = ctx.ui.ask(f"  {prof.platform_label(q['platform'])} {q['target']}  ({q['reason']}) [y/n]")
        if answer is None:
            raise Stopped
        answer = answer.strip().lower()
        if answer in ("y", "yes", "n", "no"):
            prof.decide(q["platform"], q["handle"], mine=answer[0] == "y")


def _run(ctx: CliContext, args: Mapping[str, Any]) -> Any:
    from .cli_scene import with_scene

    if not args.get("yes"):
        if not ctx.interactive:
            return CliResult("Optic is for adults auditing only themselves. If that's you, add --yes. Nothing was run.", 1)
        if not ctx.ui.confirm("Optic audits only you, and is for adults. Are you 18+ and checking yourself?"):
            return CliResult("Optic is for adults auditing only themselves. Nothing was run.", 1)
    as_json, offline = bool(args.get("json")), bool(args.get("offline"))
    if ctx.interactive and not (as_json or offline):
        _ask_which_are_yours(ctx)

    def job() -> Any:
        return audit.run(
            lenses=args.get("lens"), handles=args.get("handles"), website=args.get("website"), emails=args.get("email"),
            check_breaches=bool(args.get("breaches")), wider_search=bool(args.get("wider")), offline=offline,
            first_impressions=not args.get("no_impressions"), age_18_affirmed=True, first_party_consent=True)

    try:
        res = with_scene("Reading your footprint", lambda: _stoppable(ctx, job), enabled=ctx.interactive and not as_json)
    except ValueError as exc:
        return CliResult(str(exc), 1)
    if as_json:
        return json.dumps(audit.compact(res), indent=2, ensure_ascii=False)
    for rep in (res.get("reportsByLens") or {}).values():
        ctx.echo(render_markdown_dossier(rep))
        ctx.echo("─" * 72)
    cleared = "yes" if (res.get("purgeReceipt") or {}).get("verified") else "NO"
    return (f"Local working copies cleared before going online: {cleared}."
            f" Network requests: {(res.get('network') or {}).get('requests', 0)}.")


@_command("optic", "Optic: how your public footprint reads, and what to fix first")
def _default(ctx: CliContext, args: Mapping[str, Any]) -> Any:
    return _run(ctx, args)


@_command(
    "optic run", "Run an audit (default)",
    _LENS,
    CliArgument("--handles", "Extra accounts, e.g. 'github:me, bluesky:me.bsky.social'", default=""),
    CliArgument("--website", "Your website", default=""),
    CliArgument("--email", "Your own email, for linked-account checks", repeat=True),
    CliArgument("--breaches", "Also check those emails against a public breach index", flag=True),
    CliArgument("--wider", "Also try your username on other sites, and open domains that look like yours", flag=True),
    CliArgument("--offline", "Local files only; no network", flag=True),
    CliArgument("--no-impressions", "Skip the local model's first impressions", flag=True),
    CliArgument("--json", "Print the result as JSON", flag=True),
    _YES,
)
def _run_command(ctx: CliContext, args: Mapping[str, Any]) -> Any:
    return _run(ctx, args)


# ── the short commands ───────────────────────────────────────────────────
@_command("optic report", "Show the latest readout", _LENS)
def _report(ctx: CliContext, args: Mapping[str, Any]) -> Any:
    saved = audit.latest_reports()
    if not saved:
        return CliResult("No audit yet. Run: hermes optic run", 1)
    try:
        wanted = audit.pick_lenses(args["lens"], list(saved))
    except ValueError as exc:
        return CliResult(str(exc), 1)
    return "\n".join(render_markdown_dossier(saved[lens]) for lens in wanted if lens in saved)


@_command(
    "optic profile", "Your saved accounts: show | yes|no|add platform:handle | site URL",
    CliArgument("verb", "show, yes, no, add or site", optional=True, default="show"),
    CliArgument("target", "platform:handle, website:address or a website", optional=True, default=""),
)
def _profile(ctx: CliContext, args: Mapping[str, Any]) -> Any:
    verb, target = args["verb"], args["target"]
    if verb in ("yes", "no", "add"):
        named = ([{"platform": "website", "handle": target[8:]}] if target.lower().startswith("website:")
                 else prof.parse_handles(target))
        if not named:
            return CliResult("Use platform:handle, e.g. hermes optic profile yes bluesky:me.bsky.social", 1)
        for h in named:
            if prof.decide(h["platform"], h["handle"], mine=verb != "no") is None:
                return CliResult("That doesn't look like a valid account or website.", 1)
    elif verb == "site":
        if not prof.add_website(target):
            return CliResult("That doesn't look like a website.", 1)
        ctx.echo("Saved.")
    elif verb != "show":
        return CliResult(f"Optic doesn't know '{verb}'. Use show, yes, no, add or site.", 1)
    p, lines = prof.load(), []
    for status, label in ((prof.CONFIRMED, "Yours"), (prof.CANDIDATE, "Is this you?"), (prof.REJECTED, "Not you")):
        rows = [a for a in p["accounts"] if a["status"] == status]
        if rows:
            lines += [f"\n{label}:"]
            lines += [f"  {a['platform']}:{a['handle']}  {a.get('url') or ''}  ({a.get('reason') or a.get('source')})" for a in rows]
    if p["websites"]:
        lines += ["\nWebsites:", *(f"  {w['url']}" for w in p["websites"])]
    asks = [w for w in p["websiteCandidates"] if w["status"] == prof.CANDIDATE]
    if asks:
        lines += ["\nIs this website yours?", *(f"  website:{w['url']}  ({w.get('reason') or w.get('source')})" for w in asks)]
    lines += ["\nAnswer with: hermes optic profile yes|no platform:handle (or website:address)"]
    return "\n".join(lines)


@_command("optic forget", "Delete all Optic data", CliArgument("--yes", "Don't ask first", flag=True, aliases=("-y",)))
def _forget(ctx: CliContext, args: Mapping[str, Any]) -> Any:
    if not args["yes"]:
        if not ctx.interactive:
            return CliResult("This deletes all Optic reports and your saved profile. Add --yes to confirm. Nothing was deleted.", 1)
        if not ctx.ui.confirm("Delete all Optic reports and your saved profile?"):
            return "Nothing was deleted."
    return f"Deleted {wipe_all_data()['reportsRemoved']} report(s) and your saved profile."


@_command("optic setup", "One-time: install the local first-impressions model",
          CliArgument("--model", "A different model from Hugging Face", default=""))
def _setup(ctx: CliContext, args: Mapping[str, Any]) -> Any:
    from .cli_scene import run_setup

    try:
        ok = run_setup(steer, args["model"] or None, say=ctx.echo, work=lambda job: _stoppable(ctx, job))
    except Stopped:
        return CliResult("Stopped. Run it again to pick up where it left off.", 130)
    return CliResult("", 0 if ok else 1)


@_command("optic serve", "Run the backend for another front end",
          CliArgument("--host", "Only this computer: 127.0.0.1, localhost or ::1", default="127.0.0.1"),
          CliArgument("--port", "Port to listen on", kind=int, default=8787))
def _serve(ctx: CliContext, args: Mapping[str, Any]) -> Optional[CliResult]:
    import secrets
    import time

    import uvicorn

    from .backend.api import LOOPBACK_HOSTS, create_app

    host, port = args["host"], args["port"]
    if host not in LOOPBACK_HOSTS:
        return CliResult("Optic holds private data, so it only serves this computer. Use --host 127.0.0.1.", 1)
    token = secrets.token_urlsafe(32)
    server = uvicorn.Server(uvicorn.Config(create_app(token), host=host, port=port, log_level="warning"))
    # The server runs beside the command, so this thread can hear Ctrl-C.
    thread = threading.Thread(target=copy_context().run, args=(server.run,), name="optic-serve", daemon=True)
    thread.start()
    while thread.is_alive() and not server.started:
        time.sleep(0.05)
    if not server.started:
        return CliResult(f"Optic could not listen on port {port}. Another program may be using it; try --port.", 1)
    ctx.echo(f"Optic backend: http://{'[::1]' if host == '::1' else host}:{port}/api/plugins/optic\n"
             f"Send this header with every request (new each time you start it):\n  Authorization: Bearer {token}\n"
             "Press Ctrl-C to stop.")
    while thread.is_alive() and not ctx.wait(1):
        pass
    server.should_exit = True
    thread.join(5)
    return None


@_command("optic export-guide", "How to download your social media archive",
          CliArgument("platform", "x, linkedin, instagram, …", optional=True, default=""))
def _export_guide(ctx: CliContext, args: Mapping[str, Any]) -> str:
    p = args["platform"].strip().lower()
    p = "x" if p in ("twitter", "x (twitter)") else p
    lines = ["Download your archive so Optic can read your old posts (on this device only):"]
    for key in ([p] if p in EXPORT_GUIDES else list(EXPORT_GUIDES)):
        g = EXPORT_GUIDES[key]
        lines += [f"\n{g['platform']} (ready in {g['estimated_wait']}): {g['deep_link']}"]
        lines += [f"  {i}. {s}" for i, s in enumerate(g["steps"], 1)]
    lines.append("\nSave the ZIP in Downloads; the next `hermes optic run` picks it up.")
    return "\n".join(lines)
