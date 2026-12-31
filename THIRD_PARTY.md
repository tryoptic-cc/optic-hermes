# Third-party code and data

Optic stays MIT. Everything below is either a declared dependency (installed, not copied) or a file under `third_party/` with its own license. Share-alike data lives only in `third_party/copyleft/` so that folder can be deleted without touching Optic's own code. Adapters in `integrations/` read those files at runtime and do nothing if the folder is gone.

Removing `third_party/copyleft/` disables WhatsMyName username questions. The rest of the audit still runs.

## Vendored in this repository

| Project | License | Where | How Optic uses it |
| --- | --- | --- | --- |
| [WebBreacher/WhatsMyName](https://github.com/WebBreacher/WhatsMyName) `wmn-data.json` | CC BY-SA 4.0 | `third_party/copyleft/whatsmyname/` | "Are these you?" for one confirmed username, capped at 8 allowlisted sites. A hit is a question, not a confirmation. |
| [jdm-contrib/jdm](https://github.com/jdm-contrib/jdm) sites | MIT | `third_party/jdm/` | Deletion URLs for accounts the user already confirmed. Field subset (name, url, difficulty, domains); translation notes and the ngrok entry dropped (Hermes's install scanner reads ngrok as a tunnelling tool). |
| [gitleaks/gitleaks](https://github.com/gitleaks/gitleaks) rule regexes | MIT | `third_party/gitleaks/rules.json` | A subset of rule ids applied to text Optic has already read. The gitleaks binary is not included. |
| [rsms/inter](https://github.com/rsms/inter) variable font, Latin | OFL-1.1 | `desktop/plugin.js` (license in `third_party/inter/`) | The window's typeface, copied unchanged from `@fontsource-variable/inter` 6.0.2 and embedded so that opening the window never contacts a font server. |

The data-broker links are Optic's own list (`integrations/remediation.py`), checked against each broker's own page or its filing in [California's public registry](https://cppa.ca.gov/data_broker_registry).

## Python packages

Hermes installs pypdf, python-docx and detect-secrets from `python_dependencies` in `plugin.yaml`, after asking. Pillow and cryptography come with Hermes. Each audit still runs if one is missing: that check is skipped or uses a simpler built-in version.

| Package | License | How Optic uses it |
| --- | --- | --- |
| cryptography | Apache-2.0 OR BSD-3-Clause | AES-GCM encryption for working files, with a one-time key. |
| detect-secrets | Apache-2.0 | Extra credential plugins on text already in memory. Matches are masked. High-entropy plugins are not enabled. |
| Pillow | MIT-CMU | EXIF GPS presence on photos inside the user's own archives. Coordinates are not stored. |
| ImageHash | BSD-2-Clause | Optional, not installed for you. Counts duplicate photos without keeping the images. It brings in scipy. |
| pypdf | BSD-3-Clause | PDF text and the author field. |
| python-docx | MIT | DOCX text and core properties. |
| Faker | MIT | Synthetic personas in `tests/personas.py`, used by `tests/test_integrations.py`. |

Optional, not installed by default, and not downloaded unless you opt in:

| Package | When it runs |
| --- | --- |
| presidio-analyzer | First redact tries it; if the package or spaCy model is missing, Optic remembers that and keeps the regex redactor. Set `OPTIC_PRESIDIO=0` to skip the try. |
| gliner | Only if `OPTIC_GLINER=1`. It loads a model, so it is off by default. |
| bertopic, sentence-transformers | Only if `OPTIC_USE_BERTOPIC=1`. Otherwise "what you're known for" is a count of topics already on the graph. |
| mlx, mlx-lm | Only if `OPTIC_LOCAL_BACKEND=mlx` and `OPTIC_MLX_MODEL` is a local folder. |
| repeng | Detected for status only. The built-in worker already applies activation vectors; Optic does not load a second steering stack. |

Ollama is not a Python dependency. `OPTIC_LOCAL_BACKEND=ollama` talks only to `127.0.0.1:11434`.

## Skipped, and why

| Project | Why it is not in this branch |
| --- | --- |
| Sherlock, Maigret, Blackbird | They walk the same kind of site list as WhatsMyName, often hundreds of hosts. Optic uses the WMN data with an 8-site cap on a confirmed handle. |
| TruffleHog | Go binary, AGPL-3.0. It scans git history on its own. Credential coverage here is the gitleaks rule subset plus detect-secrets. |
| SpiderFoot | Its modules look up other people and unrelated hosts. That breaks the first-party-only rule. |
| theHarvester | GPL. A domain search returns other people's addresses, not only the user's. |
| Lissy93/web-check | AGPL Next.js app. Optic asks the same header questions (HSTS, CSP, `X-Content-Type-Options`, Referrer-Policy) in its own code, through its own fetcher. |
| SearXNG | A name search returns pages about other people. |
| GHunt | Needs the user's Google session cookies and is built to look up arbitrary Google accounts. |
| PhoneInfoga | Sends the raw phone number to third-party scanners. Optic does not store phone numbers. |
| holehe | GPL-3.0, and it sends the raw email to many sites. Gravatar (hash only) and opt-in XposedOrNot already cover email exposure. |
| karlicoss/HPI, Dogsheep (`twitter-to-sqlite`, `github-to-sqlite`, `google-takeout-to-sqlite`) | Those tools want API tokens and write their own databases. Optic reads the local export shapes (tweet.js, Takeout location JSON) in memory. |
| twitter-archive-parser | The CLI writes a second unpacked archive. Optic parses `tweet.js` in memory and redacts emails before the text is used. |
| ExifTool | Perl binary. Pillow reads GPS presence. |
| atproto, Mastodon.py | `sources.py` already calls the public Bluesky and Mastodon APIs for the user's own accounts. |
| waybackpy, whoisit | The CDX and RDAP clients in `sources.py` already do those lookups. |
| dnstwist | It performs its own DNS, outside the fetcher's SSRF guard and deadline. Optic generates a few lookalikes and fetches them itself, capped at 4. |
| faststylometry | It pulls NLTK corpora. Optic runs Burrows' delta locally on the user's own samples. |
| git-filter-repo | GPL-2.0 and it rewrites history. The readout only describes the steps, and only after a credential finding. Optic never runs it. |
| Cytoscape.js, Sigma.js | The desktop plugin is one sandbox module that imports React and `@hermes/plugin-sdk`. The footprint map is an interactive SVG over the same nodes and edges. |
| llama.cpp control vectors | The built-in steering worker is already the on-device activation-vector path. A second runtime is not started. |

## License notes that matter

- **CC BY-SA (WhatsMyName).** The JSON is an adaptation kept under that license in `third_party/copyleft/whatsmyname/`. Optic's Python does not copy the site strings into the MIT modules.
- **Working files.** They are only ever written encrypted. The receipt's `eraseMethod` is `one-time-key-destroyed`, `overwriteReliable` is false, and `keyDestroyed` must be true or Phase 3 does not start.
- **HIBP range API.** Only the first 5 hex characters of the SHA-1 of a password are sent, and only when a caller passes `hibp_password` to `execute_zero_input_sweep`. The CLI does not accept a password (it would land in shell history). The password and the full hash are not stored.
