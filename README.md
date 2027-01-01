# Optic for Hermes

See how your public footprint reads to a **recruiter**, an **investor**, a **background check** and a **stranger**, and what to fix first.

Ask Hermes *"how do I come across online?"*. Optic finds your accounts, asks which are yours, reads what's public, and answers in plain language:

Real output for a test persona, run with `--wider` (the small model's reads are shown unedited, imperfections included):

```
# How you read to a recruiter

1 thing could hurt how a recruiter reads you. Start with: your resume and LinkedIn
export disagree on when you started at Acme Cloud.

## First impression   (written by a small model on your computer)
- On a good day: You seem to have a solid track record in distributed systems
  development using Rust.
- On a skeptical day: There appears to be an inconsistency between your self-reported
  start date on your resume/LinkedIn compared to what was exported from your GitHub
  account. This discrepancy could indicate potential issues with data
  synchronization or misrepresentation.

## Fix first
1. Your resume and LinkedIn export disagree on when you started at Acme Cloud
   Resume: Jan 2022–Present. LinkedIn export: Mar 2022–Present. …
   How: Check an offer letter or first payslip for the real month, then make both say the same thing.

## Already working
- raftlet is real, shipped proof of distributed systems and Rust.
- Your resume and LinkedIn agree on a role (Globex Systems).

## Are these you?
- Bluesky @octocat https://bsky.app/profile/octocat.bsky.social
- Hacker News @octocat https://news.ycombinator.com/user?id=octocat
```

Optic is for adults checking **themselves**. It never looks anyone else up.

## Use it

In Hermes chat, just ask. Or:

```bash
hermes optic run            # audit (asks you to confirm you're 18+ and checking yourself)
hermes optic run --wider    # also try your username on other sites, and open domains that look like yours
hermes optic report         # show the latest readout again
hermes optic profile        # your saved accounts; answer "is this you?" with: yes|no platform:handle (or website:address)
hermes optic setup          # one time: install the on-device model for first impressions
hermes optic forget         # delete everything Optic stored
/optic [career|founder|visa|privacy]   # latest readout, in any Hermes chat
```

The Hermes Desktop window (sidebar → Optic) does the same with buttons. It has four pages: Results, Test a draft, Map and Privacy.

## What happens during an audit

1. **Read locally, offline.** Your Hermes `USER.md` and `MEMORY.md`, git identity, local repos, resume, LinkedIn export (the ZIP works as it is) and any social media archive ZIP. While it reads, any network call from Optic's Python code, including threads it starts, raises an error. The only programs it may start are `git` and `gitleaks`, with git's network transports switched off. The rest of Hermes stays online.
2. **Clear working copies.** Raw documents are held in memory and dropped. Any working file is encrypted with a one-time key, and that key is destroyed. A signed receipt records it. Optic doesn't claim to overwrite anything, because modern drives don't guarantee that. Your own files are never touched. Step 3 refuses to start without the receipt.
3. **Check what's public.** Only your confirmed accounts and website, on free, key-less sources. Confirmed means you said yes or typed it in yourself. Accounts Optic finds in your files, your GitHub CLI login or on your own pages are questions, and aren't looked up until you answer. So a first check in chat reads only your files, then asks:

   | Source | What it tells you |
   | :-- | :-- |
   | GitHub | profile, repos, secrets in READMEs, **your real email in public commits** |
   | Hacker News, Bluesky, Mastodon, Reddit | profile and recent posts |
   | Your website | contact details in plain text, linked accounts (`rel="me"`), HTTPS. Respects robots.txt |
   | Internet Archive | whether old versions of your pages are saved forever |
   | RDAP | whether your domain lists your name and address |
   | Gravatar, XposedOrNot (only if you give an email) | accounts tied to it; known breaches (opt-in) |

4. **First impressions, on your machine.** A small open model (Qwen2.5-1.5B) writes each audience's gut reaction twice: once steered toward generous and once toward skeptical, by adding activation vectors inside the model rather than by changing the prompt. Any sentence that names something not in your facts, or accuses you of anything, is dropped. If the model isn't installed, the readout is complete without it.

## What Optic keeps

* **Your profile:** platform handles and website URLs, each marked *yours*, *is this you?* or *not you*. That's why the next audit doesn't need to ask. Answer "not you" once and it's never checked again, for accounts and websites alike.
* **Readouts:** findings point to *where* something is. Health details, beliefs, addresses and travel plans are never copied; emails and keys are masked.
* **Never:** documents, posts, DMs, emails, phone numbers or secrets.

`hermes optic forget` deletes all of it.

## What it isn't

Not a background check service, not legal advice, and it never predicts visa outcomes. For visa forms, Optic lists the accounts it knows so you can check your list is complete; it never suggests leaving one out. It also never suggests mass-deleting posts.

## Install

Optic needs Hermes 1.1.0 or later. Run `hermes update` if yours is older.

```bash
hermes plugins install https://github.com/tryoptic-cc/optic-hermes
hermes plugins enable optic
hermes optic setup                             # optional: on-device first impressions (~4 GB download, one time)
```

**In Hermes Desktop, turn the window on once.** Hermes keeps a plugin's window off until you say so: open **Hermes Market** (**Capabilities** in the older layout), choose **Installed**, and switch **Optic** on. It then appears in the sidebar. Chat and the commands work without this.

After you update Optic, run `hermes gateway restart`. Hermes keeps a background process with the old version even when its window is closed.

To remove Optic, choose **More > Erase saved data** in its window first, then run `hermes plugins remove optic` and `hermes gateway restart`. If you set up the on-device model, its files stay behind. Delete `plugin-data/optic` in your Hermes folder, and `models--Qwen--Qwen2.5-1.5B-Instruct` in `~/.cache/huggingface/hub` if no other program uses that model.

Settings: `default_region` (`india`, `us`, `global`) tunes slang so harmless banter isn't flagged. `steering_model` picks the on-device model. `Qwen/Qwen2.5-0.5B-Instruct` fits in less memory, but its reads are noticeably worse.

## Run the backend on its own

`hermes optic serve` is for building another front end; Hermes Desktop doesn't need it. It only listens on this computer, and prints a new token each time that every request must send as `Authorization: Bearer <token>`.

## Develop

```bash
git clone --depth 1 --branch v1.1.2 https://github.com/NousResearch/hermes-agent ../hermes-agent
pip install -r requirements-dev.txt -e ../hermes-agent
pytest tests/          # no test touches the real network
```

`tests/test_real_hermes.py` starts a real Hermes in a throwaway folder, so it takes a few minutes. GitHub runs everything on Windows, macOS and Linux for every pull request, and checks the plugin against the Hermes catalog rules (`hermes plugins validate . --require-sdk`).

Code map: `backend/runner.py` is the engine. `harvester.py` reads local context, `identity.py` holds the saved profile, `sources.py` covers public sources, and `ontology.py` is the footprint graph (claims, accounts and the links between them). `readout.py` writes what you read, and `steering.py` / `steering_worker.py` handle first impressions. `pipeline.py` provides the offline guard and the purge receipt.

## Adapters

`integrations/` adds optional checks (username questions from the WhatsMyName list with `--wider`, extra secret and document parsers, photo GPS counts, certificate checks, lookalike domains with `--wider`, a remediation section, the links a stranger could follow). Working files are encrypted with a one-time key; the purge receipt says that key was destroyed and does not claim an overwrite erased anything. Licenses, and what was left out, are in `THIRD_PARTY.md`. Copyleft and share-alike data sits in `third_party/copyleft/` so it can be removed.
