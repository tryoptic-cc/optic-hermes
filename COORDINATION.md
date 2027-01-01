# Coordination

Only Claude edits this repository now (owner's decision, 31 December 2026). If another agent joins, agree who edits which files here first. Each phase gets its own branch from `main` and merges back through a pull request once the tests pass on Windows, macOS and Linux.

## What the integrations add

Open-source adapters wired into the existing three-phase audit:

- Step 1 still cannot open the network (socket guard that follows threads, and only `git` and `gitleaks` may be started, with git's transports off; `unshare -n` when the kernel allows it).
- Step 2 keeps working files as ciphertext under a one-time key (AES-GCM, or HMAC-SHA256 without `cryptography`) and the purge receipt says the key was destroyed. It does not claim an overwrite erased plaintext.
- Username questions from the WhatsMyName site list, only for a confirmed handle and only with `wider_search`.
- Secret rules from gitleaks plus Yelp detect-secrets; card-number redaction; optional Presidio and GLiNER.
- PDF/DOCX text and metadata via pypdf and python-docx.
- Photo GPS counts, perceptual hashes, X archive text and Google Takeout location presence. Coordinates and raw emails are not stored.
- Certificate transparency, a few lookalike domains (only with `wider_search`), and security headers, all through Optic's fetcher.
- HIBP Pwned Passwords k-anonymity when `execute_zero_input_sweep(hibp_password=...)` is passed. Not a CLI flag.
- Linkage paths, a topic list ("what you're known for"), Burrows' delta stylometry, and a remediation section (JustDeleteMe, the data-broker opt-out list, git-filter-repo guidance).
- Optional Ollama / MLX backends behind `OPTIC_LOCAL_BACKEND`.
- An interactive footprint map in the desktop plugin.
- Faker personas for tests.

`THIRD_PARTY.md` lists licenses, including what was skipped and why. Copyleft and share-alike data is only under `third_party/copyleft/` so it can be deleted later.

## Files they touch

Existing files (small hooks only; no renames and no reformatting):

- `pipeline.py` — encrypted temp files, honest receipt, child-process offline guard
- `detectors.py` — gitleaks / detect-secrets / optional GLiNER; separate wording for keys in local files and in public text
- `scrubber.py` — card numbers and optional Presidio
- `host.py` — the only place that reads what Hermes lends Optic (folders, settings, AI model). Nothing else may import Hermes except `__init__.py` and `cli.py`, through `hermes_sdk`
- `harvester.py` — pypdf / python-docx before the stdlib fallback; reads a LinkedIn export (ZIP or CSV); does not read `SOUL.md`, which describes the assistant
- `identity.py` — profile URLs for the extra username sites
- `sources.py` — username search, headers, mf2, crt.sh, lookalikes, HIBP
- `readout.py` — known-for line and remediation section
- `backend/runner.py` — calls `integrations.enrich`, accepts `hibp_password`, and returns `draftCheck` from `/simulate`
- `steering.py` — optional local backends; drops model sentences that report a mismatch the facts don't
- `audit.py` — those fields in the compact tool result
- `cli.py` — `hermes optic setup` and `run` open the terminal scene
- `desktop/plugin.js` — the window, in the look of tryoptic.cc (Results, Test a draft, Map, Privacy and setup), with its font embedded at the end of the file
- `plugin.yaml` — version 1.0.0

New files:

- `integrations/`
- `third_party/` (includes `third_party/copyleft/`)
- `tests/test_integrations.py` and `tests/personas.py` (Faker personas)
- `backend/draft_check.py` and `tests/test_draft_check.py` (Test a draft)
- `cli_scene.py` and `tests/test_cli_scene.py` (the carpet scene for `hermes optic setup`; stdlib only, plain lines when not a terminal)
- `desktop/preview/` (browser preview against the real backend)
- `tests/test_hermes_connection.py` (Hermes' own test kit) and `tests/test_real_hermes.py` (Optic inside a real Hermes, in both plugin modes)
- `requirements-dev.txt` (tests only; users get `python_dependencies` from `plugin.yaml`)
- `THIRD_PARTY.md`
- `AGENTS.md`
- `COORDINATION.md`
- `README.md` (short note at the end)

Do not move these hooks into other core files without checking this list.
