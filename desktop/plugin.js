/**
 * Optic for Hermes: the desktop window.
 *
 * It looks like tryoptic.cc and has four pages:
 *  - Results: the verdict, how you read on a good and a sceptical day, what to fix, what already works.
 *  - Test a draft: how a headline or bio would read before it is posted.
 *  - Map: how your accounts and work connect.
 *  - Privacy: consent, accounts, folders, the clean-up receipt and saved data.
 * Setup asks one thing per page, and nothing runs until its last page.
 * The privacy order never changes: read offline, clear the working copies, then check what's public.
 *
 * Hermes loads this file as it is, with no build step, so the font sits at the end as text.
 */
import { useEffect, useRef, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'
import {
  PALETTE_AREA,
  ROUTES_AREA,
  SIDEBAR_NAV_AREA,
  host,
  useQuery,
  useQueryClient
} from '@hermes/plugin-sdk'

/* h(type, props, ...children): a small wrapper over the JSX runtime. */
function h(type, props, ...children) {
  const p = props ? { ...props } : {}
  const key = p.key
  if (key !== undefined) delete p.key
  if (children.length === 1) p.children = children[0]
  else if (children.length > 1) p.children = children
  return children.length > 1 ? jsxs(type, p, key) : jsx(type, p, key)
}
const kids = c => (Array.isArray(c) ? c : [c])
const plural = (n, one, many) => `${n} ${n === 1 ? one : many || `${one}s`}`
const lowerFirst = t => {
  const first = String(t || '').split(' ')[0]
  return first === 'A' || (/^[A-Z][a-z]/.test(first) && !/[A-Z]/.test(first.slice(1))) ? t[0].toLowerCase() + t.slice(1) : t
}

/* The saved headline is written at check time. Once items are marked done it can point
   at something already handled, so rebuild its first sentence from what is still open. */
function liveHeadline(headline, active, doneCount) {
  const m = String(headline || '').match(
    /^(?:\d+ things? could hurt how (.+?) reads you\. Start with: .+?\.|Mostly solid\. \d+ things? worth fixing before (.+?) looks\.)((?: \(Only your local files were checked\.\)| Couldn't check .+)?)$/
  )
  if (!m || !doneCount) return headline
  const who = m[1] || m[2]
  const high = active.filter(i => i.priority === 'high')
  const lead = high.length
    ? `${plural(high.length, 'thing')} could hurt how ${who} reads you. Start with: ${lowerFirst(high[0].title)}.`
    : active.length
      ? `Mostly solid. ${plural(active.length, 'thing')} worth fixing before ${who} looks.`
      : `Nothing left to fix before ${who} looks.`
  return lead + (m[3] || '')
}

const OVERVIEW_KEY = ['plugin-optic', 'overview']
const SETUP_KEY = 'optic.setup.v1'

const LENS_TABS = [
  {
    id: 'career',
    label: 'Recruiter',
    who: 'Recruiters & hiring managers',
    subtitle: 'Does your story hold together from resume to public profiles?',
    readHeading: 'How a recruiter reads you at a glance',
    goalHint: 'e.g. Backend engineer who ships reliable systems'
  },
  {
    id: 'founder',
    label: 'Investor',
    who: 'Investors, clients & partners',
    subtitle: 'Do you project one clear narrative backed by shipped work?',
    readHeading: 'How an investor or buyer reads you at a glance',
    goalHint: 'e.g. Founder with a clear product and real users'
  },
  {
    id: 'visa',
    label: 'Visa reviewer',
    who: 'Application & consistency reviewers',
    subtitle: 'Do your dates align and is your 5-year account list complete?',
    readHeading: 'How a consistency reviewer reads your timeline',
    goalHint: 'e.g. One consistent timeline, every account listed'
  },
  {
    id: 'shadow',
    label: 'Anyone online',
    who: 'A stranger with a search bar',
    subtitle: 'What personal details or separate accounts can someone connect?',
    readHeading: 'What a stranger can piece together quickly',
    goalHint: 'e.g. Work is easy to find, private life is not'
  }
]
const LENS_BY_ID = Object.fromEntries(LENS_TABS.map(t => [t.id, t]))
const REGIONS = [
  ['global', 'Anywhere'],
  ['us', 'United States'],
  ['india', 'India']
]
const REGION_IDS = REGIONS.map(r => r[0])
const VIEWS = [
  // id, name, shorter name for the bar at the bottom of a phone
  ['readout', 'Results'],
  ['simulator', 'Test a draft', 'Draft'],
  ['map', 'Map'],
  ['privacy', 'Privacy']
]
const PHASES = [
  ['local', 'Read what’s on your computer, offline'],
  ['purge', 'Clear working copies'],
  ['external', 'Check what’s public']
]

const SETUP_STEPS = [
  { id: 'welcome', nav: 'Welcome', title: 'Welcome to Optic' },
  { id: 'promise', nav: 'How it works', title: 'How it works' },
  { id: 'consent', nav: 'Before you start', title: 'Before you start' },
  { id: 'reader', nav: 'Reader', title: 'Who are you preparing for?' },
  { id: 'accounts', nav: 'Accounts', title: 'Your accounts' },
  { id: 'folders', nav: 'Folders', title: 'Folders to read' },
  { id: 'web', nav: 'Public check', title: 'What to check online' },
  { id: 'review', nav: 'Review', title: 'Ready to run' }
]
const RUN_STEP = SETUP_STEPS.length

function loadSetup() {
  try {
    const raw = globalThis.localStorage && globalThis.localStorage.getItem(SETUP_KEY)
    const v = raw ? JSON.parse(raw) : null
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}

function saveSetup(patch) {
  try {
    const next = { ...loadSetup(), ...patch, v: 1 }
    globalThis.localStorage && globalThis.localStorage.setItem(SETUP_KEY, JSON.stringify(next))
  } catch {
    /* storage can be unavailable; setup still works for this session */
  }
}


/* The Optic logo: 21 dots, largest in the middle. Same geometry as the website's.
   Ordered from the centre out, which is also the order they light up in. */
const LOGO_DOTS = [-2, -1, 0, 1, 2]
  .flatMap(y => [-2, -1, 0, 1, 2].map(x => ({ x, y, d: x * x + y * y })))
  .filter(p => p.d <= 5)
  .map(p => ({ cx: 27 + p.x * 11, cy: 27 + p.y * 11, r: { 0: 5.4, 1: 5, 2: 4.4, 4: 3.1, 5: 2.3 }[p.d], d: p.d, turn: Math.atan2(p.y, p.x) }))
  .sort((a, b) => a.d - b.d || a.turn - b.turn)

/* 20x20 line icons, one weight. */
const ICONS = {
  results: 'M3.5 5h13M3.5 10h13M3.5 15h8',
  draft: 'M4 16l.8-3.4L13.5 4a1.6 1.6 0 012.3 0l.2.2a1.6 1.6 0 010 2.3l-8.7 8.7L4 16zM12 5.5L14.5 8',
  map: 'M5 7.2a2 2 0 100-4 2 2 0 000 4zM15 12a2 2 0 100-4 2 2 0 000 4zM6 17a2 2 0 100-4 2 2 0 000 4zM6.8 6.1l6.4 3M7.8 14.1l5.4-3',
  privacy: 'M10 2.8l6 2.2v4.6c0 3.6-2.5 6.3-6 7.6-3.5-1.3-6-4-6-7.6V5l6-2.2zM7.3 10l2 2 3.5-3.8',
  check: 'M4 10.5l4 4 8-9',
  close: 'M5 5l10 10M15 5L5 15',
  chevron: 'M5.5 8l4.5 4.5L14.5 8',
  arrow: 'M4 10h11.5M11 5.5l4.5 4.5-4.5 4.5',
  back: 'M16 10H4.5M9 5.5L4.5 10 9 14.5',
  external: 'M8 5H5v10h10v-3M11 4.5h4.5V9M15 5l-6 6',
  warn: 'M10 3.2l7.3 13H2.7l7.3-13zM10 8.2v3.6M10 14v.1',
  error: 'M10 17a7 7 0 100-14 7 7 0 000 14zM10 6.5v4.2M10 13.4v.1',
  info: 'M10 17a7 7 0 100-14 7 7 0 000 14zM10 9.4v4.1M10 6.6v.1',
  dot: 'M10 13.4a3.4 3.4 0 100-6.8 3.4 3.4 0 000 6.8z',
  minus: 'M5.5 10h9'
}

const CHEVRON_URI = `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='20' height='20' fill='none' stroke='%23f7f6f2' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'><path d='${ICONS.chevron}'/></svg>")`
const TICK_URI = `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='%230e0e0f' stroke-width='2.6' stroke-linecap='round' stroke-linejoin='round'><path d='${ICONS.check}'/></svg>")`

/* The look is tryoptic.cc: near-black canvas, off-white type, sage for state, amber and red only
   for real findings. It stays dark in a light Hermes, as the website does.
   Under 760px the menu moves to the bottom; .ox-root is the container those rules measure. */
const OX_CSS = `
#optic-ox {
  --ox-bg: #0e0e0f;
  --ox-surface: #151517;
  --ox-raised: #1c1c1f;
  --ox-hover: #242428;
  --ox-text: #f7f6f2;
  --ox-dim: rgba(247, 246, 242, .7);
  --ox-line: rgba(231, 230, 225, .12);
  --ox-line-strong: rgba(231, 230, 225, .24);
  --ox-field: rgba(231, 230, 225, .42);
  --ox-sage: #6f8f7f;
  --ox-sage-soft: #a6c0b1;
  --ox-sage-ink: #4e6b5c;
  --ox-paper: #f7f6f2;
  --ox-ink: #171719;
  --ox-amber: #c89b54;
  --ox-red: #b85450;
  --ox-font: "Optic Inter", Inter, "Segoe UI", system-ui, -apple-system, Arial, sans-serif;
  --ox-mono: "IBM Plex Mono", "SFMono-Regular", Consolas, Menlo, monospace;
  --ox-ctl: 36px;
  --ox-ctl-sm: 30px;
  --ox-pad: 32px;
  --ox-ease: cubic-bezier(.22, 1, .36, 1);

  position: relative;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background: var(--ox-bg);
  color: var(--ox-text);
  color-scheme: dark;
  accent-color: var(--ox-sage);
  caret-color: var(--ox-sage-soft);
  font: 400 14px/1.55 var(--ox-font);
  letter-spacing: 0;
  text-align: left;
  -webkit-font-smoothing: antialiased;
}
#optic-ox *, #optic-ox *::before, #optic-ox *::after { box-sizing: border-box; }
#optic-ox, #optic-ox * { scrollbar-width: thin; scrollbar-color: #4a4a50 transparent; }
#optic-ox p, #optic-ox h1, #optic-ox h2, #optic-ox h3, #optic-ox ul, #optic-ox ol, #optic-ox dl, #optic-ox dd { margin: 0; padding: 0; }
#optic-ox ul, #optic-ox ol { list-style: none; }
#optic-ox b { font-weight: 600; }
#optic-ox svg { flex: none; display: block; }
#optic-ox ::selection { background: var(--ox-sage); color: var(--ox-bg); }
#optic-ox :focus { outline: none; }
#optic-ox :focus-visible { outline: 2px solid var(--ox-sage-soft); outline-offset: 2px; }
#optic-ox .ox-dim { color: var(--ox-dim); }
#optic-ox .ox-grow { flex: 1 1 auto; min-width: 0; }
#optic-ox .ox-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
#optic-ox .ox-stack { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
#optic-ox .ox-tight { gap: 4px; }
#optic-ox .ox-break { min-width: 0; overflow-wrap: anywhere; }
#optic-ox .ox-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

/* Frame: logo, menu and actions on top; the page below. */
#optic-ox .ox-root { height: 100%; container: ox / inline-size; }
#optic-ox .ox-app { height: 100%; display: grid; grid-template: "brand nav actions" auto "main main main" minmax(0, 1fr) / auto minmax(0, 1fr) auto; }
#optic-ox .ox-brand, #optic-ox .ox-nav, #optic-ox .ox-actions { min-height: 60px; border-bottom: 1px solid var(--ox-line); }
#optic-ox .ox-brand { grid-area: brand; display: flex; align-items: center; gap: 10px; padding-left: var(--ox-pad); font-size: 16px; font-weight: 600; letter-spacing: -.02em; }
#optic-ox .ox-nav { grid-area: nav; display: flex; gap: 4px; padding: 0 20px; }
#optic-ox .ox-nav-btn { appearance: none; position: relative; border: 0; background: none; margin: 0; padding: 0 12px; color: var(--ox-dim); font: 500 14px/1 var(--ox-font); white-space: nowrap; cursor: pointer; transition: color .15s; }
#optic-ox .ox-nav-btn:hover { color: var(--ox-text); }
#optic-ox .ox-nav-btn:focus-visible { outline-offset: -4px; border-radius: 8px; }
#optic-ox .ox-nav-btn[aria-current] { color: var(--ox-text); }
#optic-ox .ox-nav-btn[aria-current]::after { content: ""; position: absolute; left: 12px; right: 12px; bottom: -1px; height: 2px; background: var(--ox-sage-soft); }
#optic-ox .ox-nav-btn svg, #optic-ox .ox-nav-btn .ox-short { display: none; }
#optic-ox .ox-actions { grid-area: actions; display: flex; align-items: center; gap: 8px; padding-right: var(--ox-pad); }
#optic-ox .ox-reader { display: flex; align-items: center; gap: 8px; color: var(--ox-dim); min-width: 0; }
#optic-ox .ox-main { grid-area: main; position: relative; min-width: 0; min-height: 0; overflow: auto; scrollbar-gutter: stable; overscroll-behavior: contain; scroll-padding: 24px; }
#optic-ox .ox-page { max-width: 1120px; margin: 0 auto; padding: 32px var(--ox-pad) 64px; display: flex; flex-direction: column; gap: 32px; }
#optic-ox .ox-bar { height: 4px; border-radius: 2px; background: var(--ox-hover); overflow: hidden; }
#optic-ox .ox-bar > i { display: block; height: 100%; border-radius: 2px; background: var(--ox-sage-soft); transform-origin: left; transition: transform .4s var(--ox-ease); }

/* Type */
#optic-ox h1 { font-size: 30px; line-height: 1.2; font-weight: 500; letter-spacing: -.025em; text-wrap: balance; max-width: 26em; }
#optic-ox h2 { font-size: 18px; line-height: 1.35; font-weight: 500; letter-spacing: -.015em; }
#optic-ox h3 { font-size: 14px; line-height: 1.45; font-weight: 600; }
#optic-ox .ox-lede { font-size: 16px; line-height: 1.5; max-width: 38em; }
#optic-ox .ox-prose { max-width: 68ch; }
#optic-ox .ox-code { font: 13px/1.5 var(--ox-mono); background: var(--ox-hover); border-radius: 6px; padding: 5px 9px; }

/* Buttons */
#optic-ox .ox-btn { appearance: none; margin: 0; min-height: var(--ox-ctl); padding: 6px 14px; border: 1px solid var(--ox-line-strong); border-radius: 8px; background: var(--ox-raised); color: var(--ox-text); font: 500 14px/1.3 var(--ox-font); display: inline-flex; align-items: center; justify-content: center; gap: 8px; text-align: center; cursor: pointer; transition: background-color .15s, border-color .15s, color .15s; }
#optic-ox .ox-btn:hover:not(:disabled) { background: var(--ox-hover); border-color: var(--ox-field); }
#optic-ox .ox-btn:active:not(:disabled) { background: #2e2e33; }
#optic-ox .ox-btn:disabled { cursor: default; color: rgba(247, 246, 242, .5); background: transparent; border-color: var(--ox-line); }
#optic-ox .ox-btn-primary { background: var(--ox-paper); border-color: var(--ox-paper); color: var(--ox-ink); }
#optic-ox .ox-btn-primary:hover:not(:disabled) { background: #e7e6e1; border-color: #e7e6e1; }
#optic-ox .ox-btn-primary:active:not(:disabled) { background: #d8d7d1; }
#optic-ox .ox-btn-danger { background: transparent; border-color: var(--ox-red); }
#optic-ox .ox-btn-danger:hover:not(:disabled) { background: rgba(184, 84, 80, .24); border-color: var(--ox-red); }
#optic-ox .ox-btn-sm { min-height: var(--ox-ctl-sm); padding: 3px 11px; font-size: 13px; }
#optic-ox .ox-btn-quiet { background: transparent; border-color: transparent; }
#optic-ox .ox-btn-quiet:hover:not(:disabled) { border-color: transparent; }
#optic-ox .ox-btn-icon { width: var(--ox-ctl); padding: 0; }
#optic-ox .ox-btn[aria-pressed="true"] { background: var(--ox-sage-soft); border-color: var(--ox-sage-soft); color: var(--ox-bg); }
#optic-ox .ox-link { color: var(--ox-sage-soft); text-decoration: underline; text-underline-offset: 3px; text-decoration-thickness: 1px; display: inline-flex; align-items: center; gap: 4px; }
#optic-ox .ox-link:hover { color: var(--ox-text); }

/* Fields */
#optic-ox .ox-input, #optic-ox .ox-select, #optic-ox .ox-textarea { appearance: none; margin: 0; width: 100%; min-width: 0; min-height: var(--ox-ctl); padding: 6px 12px; border: 1px solid var(--ox-field); border-radius: 8px; background: var(--ox-surface); color: var(--ox-text); font: 400 14px/1.45 var(--ox-font); transition: border-color .15s; }
#optic-ox .ox-input:hover, #optic-ox .ox-select:hover, #optic-ox .ox-textarea:hover { border-color: rgba(231, 230, 225, .62); }
#optic-ox .ox-input:focus-visible, #optic-ox .ox-select:focus-visible, #optic-ox .ox-textarea:focus-visible { outline-offset: 0; }
#optic-ox .ox-input::placeholder, #optic-ox .ox-textarea::placeholder { color: rgba(247, 246, 242, .58); opacity: 1; }
#optic-ox .ox-textarea { display: block; resize: vertical; padding: 10px 12px; line-height: 1.55; }
#optic-ox .ox-select { padding-right: 34px; text-overflow: ellipsis; background-image: ${CHEVRON_URI}; background-repeat: no-repeat; background-position: right 8px center; cursor: pointer; }
#optic-ox .ox-select option { background: var(--ox-raised); color: var(--ox-text); }
#optic-ox .ox-field { display: grid; gap: 6px; }
#optic-ox .ox-field > label { font-weight: 500; }
#optic-ox .ox-combo { display: flex; gap: 8px; flex-wrap: wrap; }
#optic-ox .ox-combo .ox-input { flex: 1 1 200px; width: auto; }
#optic-ox .ox-check { display: flex; align-items: flex-start; gap: 10px; padding: 4px 0; cursor: pointer; }
#optic-ox .ox-check.is-disabled { color: var(--ox-dim); cursor: default; }
#optic-ox .ox-check input, #optic-ox .ox-choice input { appearance: none; flex: none; margin: 1px 0 0; width: 20px; height: 20px; border: 1px solid var(--ox-field); border-radius: 5px; background: var(--ox-surface) center / 16px no-repeat; cursor: inherit; }
#optic-ox .ox-check input:checked { background-color: var(--ox-sage-soft); border-color: var(--ox-sage-soft); background-image: ${TICK_URI}; }
#optic-ox .ox-check input:disabled { border-color: var(--ox-line-strong); }
#optic-ox .ox-choices { display: grid; gap: 8px; border: 0; margin: 0; padding: 0; min-width: 0; }
#optic-ox .ox-choice { display: flex; gap: 12px; align-items: flex-start; padding: 12px 14px; border: 1px solid var(--ox-line-strong); border-radius: 10px; cursor: pointer; transition: border-color .15s, background-color .15s; }
#optic-ox .ox-choice:hover { background: var(--ox-surface); }
#optic-ox .ox-choice:has(input:checked) { border-color: var(--ox-sage-soft); background: var(--ox-surface); }
#optic-ox .ox-choice:has(input:focus-visible) { outline: 2px solid var(--ox-sage-soft); outline-offset: 2px; }
#optic-ox .ox-choice input { border-radius: 50%; }
#optic-ox .ox-choice input:focus-visible { outline: none; }
#optic-ox .ox-choice input:checked { border: 6px solid var(--ox-sage-soft); background: var(--ox-bg); }
#optic-ox .ox-choice span { display: block; }

/* Sections: a hairline and space, no boxes inside boxes */
#optic-ox .ox-section { min-width: 0; display: flex; flex-direction: column; gap: 14px; padding-top: 20px; border-top: 1px solid var(--ox-line-strong); }
#optic-ox .ox-section-head { display: flex; align-items: center; justify-content: space-between; gap: 8px 16px; flex-wrap: wrap; min-height: 30px; }
#optic-ox .ox-cols { display: grid; grid-template-columns: minmax(0, 1fr); gap: 36px 48px; align-items: start; }
#optic-ox .ox-col { display: flex; flex-direction: column; gap: 36px; min-width: 0; }
#optic-ox .ox-alert { display: flex; gap: 10px; align-items: flex-start; padding: 12px 14px; border: 1px solid var(--ox-line-strong); border-radius: 10px; background: var(--ox-surface); }
#optic-ox .ox-alert > svg { margin-top: 1px; }
#optic-ox .ox-alert > .ox-grow { overflow-wrap: anywhere; }
#optic-ox .is-warn > svg, #optic-ox svg.is-warn { color: var(--ox-amber); }
#optic-ox .is-error > svg, #optic-ox svg.is-error { color: #d9756f; }
#optic-ox .is-good > svg, #optic-ox svg.is-good { color: var(--ox-sage-soft); }
#optic-ox .ox-note { font-size: 13px; }
#optic-ox .ox-note.is-err { color: #eba6a1; }

/* Results */
#optic-ox .ox-verdict { display: flex; flex-direction: column; gap: 12px; }
#optic-ox .ox-who { color: var(--ox-sage-soft); font-weight: 500; }
#optic-ox .ox-meta { display: flex; flex-wrap: wrap; gap: 2px 18px; color: var(--ox-dim); font-variant-numeric: tabular-nums; }
#optic-ox .ox-goal { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; }
/* Focus lands here when a page changes, so screen readers start at the top. They aren't controls: no ring. */
#optic-ox h1:focus, #optic-ox .ox-main:focus { outline: none; }
#optic-ox .ox-goal .ox-btn { min-height: 24px; padding: 0; color: var(--ox-sage-soft); font-size: 14px; text-decoration: underline; text-underline-offset: 3px; }
#optic-ox .ox-goal .ox-btn:hover:not(:disabled) { background: none; color: var(--ox-text); }
#optic-ox .ox-answer { margin: 0; border: 1px solid var(--ox-line-strong); border-radius: 10px; overflow: hidden; }
#optic-ox .ox-reads { display: grid; grid-template-columns: minmax(0, 1fr); }
#optic-ox .ox-read { padding: 22px 24px 26px; display: flex; flex-direction: column; gap: 10px; background: var(--ox-surface); }
#optic-ox .ox-read h2, #optic-ox .ox-read h3 { font-size: 14px; font-weight: 500; letter-spacing: 0; color: var(--ox-sage-soft); }
#optic-ox .ox-read p { font-size: 18px; line-height: 1.42; letter-spacing: -.012em; max-width: 34em; }
#optic-ox .ox-read.is-light { background: var(--ox-paper); color: var(--ox-ink); }
#optic-ox .ox-read.is-light h2, #optic-ox .ox-read.is-light h3 { color: var(--ox-sage-ink); }
#optic-ox .ox-read.is-note p { font-size: 14px; line-height: 1.55; letter-spacing: 0; }
#optic-ox .ox-first { padding: 20px 24px 22px; display: flex; flex-direction: column; gap: 8px; background: var(--ox-sage); color: var(--ox-bg); }
#optic-ox .ox-first h2 { font-weight: 600; }
#optic-ox .ox-first p { max-width: 68ch; }
#optic-ox .ox-first .ox-row { margin-top: 6px; }
#optic-ox .ox-first .ox-btn { background: transparent; border-color: rgba(14, 14, 15, .6); color: var(--ox-bg); }
#optic-ox .ox-first .ox-btn:hover:not(:disabled) { background: rgba(255, 255, 255, .16); border-color: var(--ox-bg); }
#optic-ox .ox-first .ox-btn-primary { background: var(--ox-bg); border-color: var(--ox-bg); color: var(--ox-text); }
#optic-ox .ox-first .ox-btn-primary:hover:not(:disabled) { background: #2a2a2e; }
#optic-ox .ox-first :focus-visible { outline-color: var(--ox-bg); }
#optic-ox .ox-fixes > li { border-bottom: 1px solid var(--ox-line); }
#optic-ox .ox-fix-btn { appearance: none; width: 100%; margin: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; padding: 14px 0; display: grid; grid-template-columns: 20px minmax(0, 1fr) 20px; gap: 12px; cursor: pointer; }
#optic-ox .ox-fix-btn:first-child { padding-top: 14px; }
#optic-ox .ox-fix-btn:hover .ox-fix-title { text-decoration: underline; text-decoration-color: var(--ox-dim); text-underline-offset: 3px; }
#optic-ox .ox-fix-title { display: block; font-weight: 500; overflow-wrap: anywhere; }
#optic-ox .ox-fix-btn > svg:last-child { color: var(--ox-dim); transition: transform .2s var(--ox-ease); }
#optic-ox .ox-fix-btn[aria-expanded="true"] > svg:last-child { transform: rotate(180deg); }
#optic-ox .ox-fix-body { padding: 0 0 18px 32px; display: flex; flex-direction: column; gap: 10px; overflow-wrap: anywhere; }
#optic-ox .ox-ticks { display: grid; gap: 10px; }
#optic-ox .ox-ticks li { display: grid; grid-template-columns: 20px minmax(0, 1fr); gap: 10px; overflow-wrap: anywhere; }
#optic-ox .ox-quote { background: var(--ox-surface); border: 1px solid var(--ox-line); border-radius: 10px; padding: 12px 14px; display: flex; flex-direction: column; align-items: flex-start; gap: 10px; }
#optic-ox .ox-chain { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
#optic-ox .ox-chain svg { color: var(--ox-dim); }
#optic-ox .ox-links { display: flex; flex-wrap: wrap; gap: 8px 18px; }

/* Lists of accounts, folders and finished items */
#optic-ox .ox-rows > li { display: flex; align-items: center; justify-content: space-between; gap: 6px 16px; padding: 9px 0; border-bottom: 1px solid var(--ox-line); }
#optic-ox .ox-rows > li:first-child { border-top: 1px solid var(--ox-line); }
#optic-ox .ox-rows.is-wrap > li { flex-wrap: wrap; }
#optic-ox .ox-rows .ox-sub { display: block; font-size: 13px; color: var(--ox-dim); }
#optic-ox .ox-rows .ox-path { font: 13px/1.5 var(--ox-mono); color: var(--ox-dim); }
#optic-ox .ox-none { padding: 12px 14px; border: 1px dashed var(--ox-line-strong); border-radius: 10px; color: var(--ox-dim); }
#optic-ox .ox-pending { display: grid; gap: 8px; }
#optic-ox .ox-pending .ox-select { width: 160px; }

/* A running check */
#optic-ox .ox-run { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 28px; align-items: center; padding: 24px; border: 1px solid var(--ox-line-strong); border-radius: 10px; background: var(--ox-surface); }
#optic-ox .ox-now { font: 13px/1.5 var(--ox-mono); color: var(--ox-dim); overflow-wrap: anywhere; min-height: 1.5em; }
#optic-ox .ox-phases { display: grid; gap: 8px; }
#optic-ox .ox-phases li { display: grid; grid-template-columns: 20px minmax(0, 1fr); gap: 10px; }
#optic-ox .ox-phases li.is-pending, #optic-ox .ox-phases li.is-skipped { color: var(--ox-dim); }
#optic-ox .ox-phases .ox-sub { display: block; font-size: 13px; color: var(--ox-dim); overflow-wrap: anywhere; }
#optic-ox .ox-iris circle { transition: fill .3s; }
#optic-ox .ox-iris.is-busy .is-next { animation: ox-pulse 1.1s ease-in-out infinite alternate; }
@keyframes ox-pulse { from { opacity: .35; } to { opacity: 1; } }
#optic-ox .ox-empty { display: flex; align-items: center; gap: 36px; padding: 40px 0; }
#optic-ox .ox-skel { display: grid; gap: 14px; }
#optic-ox .ox-skel i { display: block; border-radius: 8px; background: var(--ox-raised); animation: ox-pulse 1s ease-in-out infinite alternate; }

/* Map */
#optic-ox .ox-map-canvas { display: none; }
#optic-ox .ox-map-canvas svg { width: 100%; height: auto; font-family: var(--ox-font); }
#optic-ox .ox-node { cursor: pointer; transition: opacity .15s; }
#optic-ox .ox-node:focus-visible { outline: none; }
#optic-ox .ox-node:focus-visible rect { stroke: var(--ox-sage-soft); stroke-width: 2.5; }
#optic-ox .ox-lanes { display: grid; grid-template-columns: minmax(0, 1fr); gap: 32px 40px; }
#optic-ox .ox-lane-key { width: 10px; height: 10px; border-radius: 50%; display: inline-block; margin-right: 10px; }
#optic-ox .ox-lane-btn { appearance: none; width: 100%; margin: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; padding: 11px 0; display: flex; gap: 12px; justify-content: space-between; cursor: pointer; overflow-wrap: anywhere; }
#optic-ox .ox-lane-btn > svg { color: var(--ox-dim); transition: transform .2s var(--ox-ease); }
#optic-ox .ox-lane-btn[aria-expanded="true"] > svg { transform: rotate(180deg); }
#optic-ox .ox-lanes li { border-bottom: 1px solid var(--ox-line); }
#optic-ox .ox-lanes li .ox-map-detail { padding: 0 0 16px; }
#optic-ox .ox-map-detail { display: flex; flex-direction: column; align-items: flex-start; gap: 12px; }

/* Menu, messages and dialogs */
#optic-ox .ox-menu-wrap { position: relative; }
#optic-ox .ox-menu { position: absolute; right: 0; top: calc(100% + 6px); z-index: 40; width: 280px; max-height: min(70vh, 520px); overflow: auto; padding: 6px; border: 1px solid var(--ox-line-strong); border-radius: 12px; background: var(--ox-raised); box-shadow: 0 16px 40px rgba(0, 0, 0, .5); animation: ox-in .16s var(--ox-ease); }
#optic-ox .ox-menu-item { appearance: none; width: 100%; margin: 0; border: 0; border-radius: 8px; background: none; color: inherit; font: inherit; text-align: left; min-height: var(--ox-ctl); padding: 6px 10px; display: grid; grid-template-columns: minmax(0, 1fr) 20px; gap: 10px; align-items: center; cursor: pointer; }
#optic-ox .ox-menu-item:hover:not(:disabled), #optic-ox .ox-menu-item:focus-visible { background: #2e2e33; }
#optic-ox .ox-menu-item:focus-visible { outline-offset: -2px; }
#optic-ox .ox-menu-item:disabled { color: rgba(247, 246, 242, .5); cursor: default; }
#optic-ox .ox-menu-item svg { color: var(--ox-sage-soft); }
#optic-ox .ox-menu-sep { height: 1px; margin: 6px 10px; background: var(--ox-line-strong); }
#optic-ox .ox-menu-head { padding: 8px 10px 4px; font-size: 13px; color: var(--ox-dim); }
#optic-ox .ox-toasts { position: absolute; z-index: 90; left: 16px; right: 16px; bottom: 20px; display: grid; justify-items: center; gap: 8px; pointer-events: none; }
#optic-ox .ox-toast { pointer-events: auto; display: flex; align-items: flex-start; gap: 10px; max-width: min(560px, 100%); padding: 12px 14px; border: 1px solid var(--ox-field); border-radius: 10px; background: var(--ox-raised); box-shadow: 0 12px 32px rgba(0, 0, 0, .5); overflow-wrap: anywhere; animation: ox-in .2s var(--ox-ease); }
#optic-ox .ox-toast > svg { margin-top: 1px; }
#optic-ox .ox-toast .ox-btn { margin: -4px -4px -4px 4px; }
#optic-ox .ox-modal { position: absolute; inset: 0; z-index: 100; display: flex; align-items: center; justify-content: center; padding: 24px; background: rgba(0, 0, 0, .66); }
#optic-ox .ox-dialog { width: min(440px, 100%); max-height: 100%; overflow: auto; padding: 24px; border: 1px solid var(--ox-line-strong); border-radius: 14px; background: var(--ox-raised); box-shadow: 0 24px 64px rgba(0, 0, 0, .5); display: flex; flex-direction: column; gap: 12px; animation: ox-in .2s var(--ox-ease); }
#optic-ox .ox-dialog-actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
@keyframes ox-in { from { opacity: 0; transform: translateY(6px); } }

/* Setup */
#optic-ox .ox-setup { height: 100%; display: grid; grid-template: "side body" minmax(0, 1fr) "side foot" auto / 264px minmax(0, 1fr); }
#optic-ox .ox-setup-side { grid-area: side; min-height: 0; overflow: auto; padding: 28px 28px 28px var(--ox-pad); border-right: 1px solid var(--ox-line); background: var(--ox-surface); display: flex; flex-direction: column; gap: 28px; }
#optic-ox .ox-setup-steps { display: grid; gap: 12px; color: var(--ox-dim); }
#optic-ox .ox-setup-steps li { display: grid; grid-template-columns: 20px minmax(0, 1fr); gap: 10px; align-items: center; }
#optic-ox .ox-setup-steps li.is-current { color: var(--ox-text); font-weight: 500; }
#optic-ox .ox-setup-steps li:not(.is-done):not(.is-current) svg { color: var(--ox-field); }
#optic-ox .ox-setup-steps .is-done svg, #optic-ox .ox-setup-steps .is-current svg { color: var(--ox-sage-soft); }
#optic-ox .ox-setup-body { grid-area: body; min-width: 0; min-height: 0; overflow: auto; overscroll-behavior: contain; padding: 48px var(--ox-pad) 32px; }
#optic-ox .ox-setup-page { max-width: 620px; margin: 0 auto; display: flex; flex-direction: column; gap: 22px; }
#optic-ox .ox-setup-page h1 { font-size: 28px; }
#optic-ox .ox-setup-foot { grid-area: foot; border-top: 1px solid var(--ox-line); padding: 14px var(--ox-pad); }
#optic-ox .ox-setup-foot > div { max-width: 620px; margin: 0 auto; display: flex; align-items: center; gap: 8px; }
#optic-ox .ox-setup-top { display: none; }
#optic-ox .ox-promise { display: grid; gap: 18px; counter-reset: p; }
#optic-ox .ox-promise li { display: grid; grid-template-columns: 32px minmax(0, 1fr); gap: 14px; counter-increment: p; }
#optic-ox .ox-promise li::before { content: counter(p); width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center; background: var(--ox-sage-soft); color: var(--ox-bg); font-weight: 600; }
#optic-ox .ox-review { display: grid; }
#optic-ox .ox-review > div { display: grid; grid-template-columns: 130px minmax(0, 1fr); gap: 16px; padding: 10px 0; border-bottom: 1px solid var(--ox-line); }
#optic-ox .ox-review dt { color: var(--ox-dim); }
#optic-ox .ox-review dd { overflow-wrap: anywhere; }

@container ox (min-width: 620px) {
  #optic-ox .ox-reads.is-pair { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
}
@container ox (min-width: 700px) {
  #optic-ox .ox-lanes { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
}
@container ox (min-width: 900px) {
  #optic-ox .ox-cols { grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); }
  #optic-ox .ox-map-canvas { display: block; }
  #optic-ox .ox-lanes { display: none; }
}
@container ox (min-width: 760px) {
  #optic-ox .ox-setup-page .ox-iris { display: none; } /* the side panel already shows it */
}
@container ox (max-width: 899px) {
  #optic-ox .ox-app { --ox-pad: 24px; }
  #optic-ox .ox-reader > span { display: none; }
  #optic-ox .ox-nav { padding: 0 10px; }
  #optic-ox .ox-map-wide { display: none; }
}
@container ox (max-width: 759px) {
  #optic-ox .ox-app, #optic-ox .ox-setup { --ox-pad: 16px; --ox-ctl: 44px; --ox-ctl-sm: 44px; }
  #optic-ox .ox-app { grid-template: "brand actions" auto "main main" minmax(0, 1fr) "nav nav" auto / auto minmax(0, 1fr); }
  #optic-ox .ox-brand > span { display: none; }
  #optic-ox .ox-brand { padding-right: 4px; }
  #optic-ox .ox-actions { justify-content: flex-end; padding-left: 8px; }
  #optic-ox .ox-reader { flex: 0 1 150px; }
  #optic-ox .ox-long { display: none; }
  #optic-ox .ox-nav { min-height: 0; padding: 4px 4px calc(4px + env(safe-area-inset-bottom)); gap: 0; border-bottom: 0; border-top: 1px solid var(--ox-line-strong); background: var(--ox-surface); }
  #optic-ox .ox-nav-btn { flex: 1 1 0; min-width: 0; min-height: 52px; padding: 6px 2px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 5px; font-size: 12px; border-radius: 8px; }
  #optic-ox .ox-nav-btn svg, #optic-ox .ox-nav-btn .ox-short { display: block; }
  #optic-ox .ox-nav-btn[aria-current] { color: var(--ox-sage-soft); }
  #optic-ox .ox-nav-btn[aria-current]::after { top: -5px; bottom: auto; left: 25%; right: 25%; }
  #optic-ox .ox-page { padding-top: 24px; padding-bottom: 40px; gap: 26px; }
  #optic-ox h1, #optic-ox .ox-setup-page h1 { font-size: 24px; }
  #optic-ox .ox-read { padding: 18px 18px 22px; }
  #optic-ox .ox-read p { font-size: 17px; }
  #optic-ox .ox-first { padding: 18px; }
  #optic-ox .ox-goal .ox-btn { min-height: 44px; margin: -10px 0; }
  #optic-ox .ox-input, #optic-ox .ox-select, #optic-ox .ox-textarea { font-size: 16px; }
  #optic-ox .ox-check { min-height: 44px; padding: 10px 0; }
  #optic-ox .ox-link { min-height: 32px; }
  #optic-ox .ox-toasts { bottom: 84px; }
  #optic-ox .ox-empty { flex-direction: column; align-items: flex-start; gap: 24px; padding: 16px 0; }
  #optic-ox .ox-run { grid-template-columns: minmax(0, 1fr); gap: 18px; padding: 18px; }
  #optic-ox .ox-modal { align-items: flex-end; padding: 0; }
  #optic-ox .ox-dialog { --ox-ctl: 44px; width: 100%; border-radius: 14px 14px 0 0; border-width: 1px 0 0; padding: 22px 16px calc(16px + env(safe-area-inset-bottom)); }
  #optic-ox .ox-dialog-actions .ox-btn { flex: 1 1 0; }
  #optic-ox .ox-setup { grid-template: "top" auto "body" minmax(0, 1fr) "foot" auto / minmax(0, 1fr); }
  #optic-ox .ox-setup-side { display: none; }
  #optic-ox .ox-setup-top { grid-area: top; display: grid; gap: 10px; padding: 8px 6px 0 var(--ox-pad); }
  #optic-ox .ox-setup-top .ox-bar { margin-right: 10px; }
  #optic-ox .ox-setup-body { padding-top: 26px; }
  #optic-ox .ox-setup-foot { padding: 10px var(--ox-pad) calc(10px + env(safe-area-inset-bottom)); }
  #optic-ox .ox-setup-foot .ox-btn-primary { flex: 1 1 auto; }
  #optic-ox .ox-setup-foot .ox-grow, #optic-ox .ox-setup-foot .ox-dim, #optic-ox .ox-setup-foot .ox-btn-quiet { display: none; }
  #optic-ox .ox-review > div { grid-template-columns: 104px minmax(0, 1fr); }
}
@media (prefers-reduced-motion: reduce) {
  #optic-ox *, #optic-ox *::before, #optic-ox *::after { animation: none !important; transition: none !important; }
}
`

/* ── Building blocks ──────────────────────────────────────────────────── */

function Icon({ name, className, size = 20 }) {
  return h(
    'svg',
    {
      className,
      width: size,
      height: size,
      viewBox: '0 0 20 20',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.6,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true
    },
    h('path', { d: ICONS[name] })
  )
}

/* The logo. Given a value from 0 to 100, its dots light up from the centre out. */
function Iris({ size = 24, value, busy }) {
  const lit = value === undefined ? LOGO_DOTS.length : Math.round((Math.max(0, Math.min(100, value)) / 100) * LOGO_DOTS.length)
  return h(
    'svg',
    { className: `ox-iris${busy ? ' is-busy' : ''}`, width: size, height: size, viewBox: '0 0 54 54', 'aria-hidden': true },
    LOGO_DOTS.map((d, i) =>
      h('circle', {
        key: i,
        className: i === lit ? 'is-next' : undefined,
        cx: d.cx,
        cy: d.cy,
        r: d.r,
        fill: value === undefined ? '#f7f6f2' : i < lit ? '#a6c0b1' : i === lit && busy ? '#6f8f7f' : '#3a3a40'
      })
    )
  )
}

function Btn({ children, onClick, disabled, primary, small, quiet, danger, icon, title, pressed, label, keys, expanded }) {
  const kinds = [primary && 'primary', small && 'sm', quiet && 'quiet', danger && 'danger', icon && 'icon'].filter(Boolean)
  return h(
    'button',
    {
      type: 'button',
      className: ['ox-btn', ...kinds.map(k => `ox-btn-${k}`)].join(' '),
      onClick,
      disabled,
      title,
      'aria-label': label,
      'aria-keyshortcuts': keys,
      'aria-expanded': expanded,
      'aria-pressed': pressed === undefined ? undefined : Boolean(pressed)
    },
    children
  )
}

function Check({ checked, onChange, label, disabled }) {
  return h(
    'label',
    { className: `ox-check${disabled ? ' is-disabled' : ''}` },
    h('input', { type: 'checkbox', checked: Boolean(checked), disabled, onChange: e => onChange(e.target.checked) }),
    h('span', null, label)
  )
}

function Section({ title, right, children }) {
  return h(
    'section',
    { className: 'ox-section', 'aria-label': title },
    h('div', { className: 'ox-section-head' }, h('h2', null, title), right || null),
    ...kids(children)
  )
}

function Select({ id, value, onChange, options, label }) {
  return h(
    'select',
    { id, className: 'ox-select', value, onChange: e => onChange(e.target.value), 'aria-label': label },
    options.map(([v, text]) => h('option', { key: v, value: v }, text))
  )
}

function Alert({ kind = 'info', children, action }) {
  return h(
    'div',
    { className: `ox-alert is-${kind}`, role: kind === 'error' ? 'alert' : undefined },
    h(Icon, { name: kind === 'good' ? 'check' : kind }),
    h('div', { className: 'ox-grow' }, children),
    action || null
  )
}

function OutLink({ href, children }) {
  return h('a', { href, target: '_blank', rel: 'noopener noreferrer', className: 'ox-link' }, children, h(Icon, { name: 'external', size: 14 }))
}

function Progress({ value }) {
  const v = Math.round(Math.max(0, Math.min(100, Number(value) || 0)))
  return h(
    'div',
    { className: 'ox-bar', role: 'progressbar', 'aria-label': 'Check progress', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': v },
    h('i', { style: { transform: `scaleX(${v / 100})` } })
  )
}

const PHASE_ICON = { done: 'check', running: 'arrow', skipped: 'minus', failed: 'error', pending: 'dot' }

/* A check in progress: the logo fills in, with the current step and the three stages beside it. */
function RunView({ value, now, phaseStates, runExternal, plain }) {
  const ps = phaseStates || {}
  return h(
    'div',
    { className: plain ? 'ox-stack' : 'ox-run' },
    h(Iris, { size: 96, value, busy: true }),
    h(
      'div',
      { className: 'ox-stack' },
      plain ? null : h('h2', null, `Checking, ${Math.round(value)}%`),
      h(Progress, { value }),
      h('p', { className: 'ox-now' }, now || 'Starting…'),
      h(
        'ol',
        { className: 'ox-phases' },
        PHASES.map(([id, label]) => {
          const st = (ps[id] && ps[id].status) || (id === 'external' && !runExternal ? 'skipped' : 'pending')
          const detail = (ps[id] && ps[id].detail) || (st === 'skipped' ? 'Skipped, this is an offline check' : 'Waiting')
          return h(
            'li',
            { key: id, className: `is-${st}${st === 'done' || st === 'running' ? ' is-good' : ''}` },
            h(Icon, { name: PHASE_ICON[st] || 'dot' }),
            h('span', null, h('span', null, label), h('span', { className: 'ox-sub' }, detail))
          )
        })
      )
    )
  )
}

/* The same facts read twice: the light half is the generous reader, the dark half the sceptical one. */
function Reads({ reads, level = 'h2' }) {
  if (!reads.generous && !reads.skeptical) return h('div', { className: 'ox-read is-light' }, h('p', null, reads.text))
  return h(
    'div',
    { className: `ox-reads${reads.generous && reads.skeptical ? ' is-pair' : ''}` },
    reads.generous ? h('div', { className: 'ox-read is-light' }, h(level, null, 'On a good day'), h('p', null, reads.generous)) : null,
    reads.skeptical ? h('div', { className: 'ox-read' }, h(level, null, 'On a sceptical day'), h('p', null, reads.skeptical)) : null
  )
}

/* Loading: the shape of the results page. */
function Skeleton() {
  return h(
    'div',
    { className: 'ox-skel', role: 'status' },
    h('span', { className: 'ox-sr' }, 'Loading Optic…'),
    ...[['30%', 16], ['72%', 34], ['100%', 200], ['100%', 110], ['100%', 56], ['100%', 56]].map(([width, height], i) => h('i', { key: i, style: { width, height } }))
  )
}

function Menu({ items }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef(null)
  const options = () => Array.from(rootRef.current?.querySelectorAll('.ox-menu-item:not(:disabled)') || [])
  const trigger = () => rootRef.current?.querySelector('.ox-btn')

  useEffect(() => {
    if (!open) return undefined
    options()[0]?.focus()
    const onDown = e => {
      if (!rootRef.current?.contains(e.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [open])

  function close() {
    setOpen(false)
    trigger()?.focus()
  }
  function onKeyDown(e) {
    if (!open) return
    const list = options()
    const at = list.indexOf(document.activeElement)
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: list.length - 1 }[e.key]
    if (to !== undefined) {
      e.preventDefault()
      list[(to + list.length) % list.length]?.focus()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close()
    } else if (e.key === 'Tab') setOpen(false)
  }

  return h(
    'div',
    { className: 'ox-menu-wrap', ref: rootRef, onKeyDown },
    h(
      'button',
      { type: 'button', className: 'ox-btn ox-btn-icon', 'aria-label': 'More', title: 'More', 'aria-haspopup': 'menu', 'aria-expanded': open, onClick: () => setOpen(v => !v) },
      h('svg', { width: 20, height: 20, viewBox: '0 0 20 20', fill: 'currentColor', 'aria-hidden': true }, [4.5, 10, 15.5].map(x => h('circle', { key: x, cx: x, cy: 10, r: 1.6 })))
    ),
    open
      ? h(
          'div',
          { className: 'ox-menu', role: 'menu', 'aria-label': 'More' },
          items.map((it, i) => {
            if (it === '-') return h('div', { key: i, className: 'ox-menu-sep', role: 'separator' })
            if (it.header) return h('div', { key: i, className: 'ox-menu-head', role: 'presentation' }, it.header)
            return h(
              'button',
              {
                key: i,
                type: 'button',
                role: it.radio ? 'menuitemradio' : it.checkbox ? 'menuitemcheckbox' : 'menuitem',
                className: 'ox-menu-item',
                tabIndex: -1,
                disabled: it.disabled,
                'aria-checked': it.radio || it.checkbox ? Boolean(it.checked) : undefined,
                onClick: () => {
                  close()
                  it.onSelect()
                }
              },
              h('span', null, it.label),
              it.checked ? h(Icon, { name: 'check' }) : null
            )
          })
        )
      : null
  )
}

/* A question that has to be answered first. Centred on a computer, a sheet from the bottom on a phone. */
function Dialog({ title, children, buttons, onClose }) {
  const ref = useRef(null)
  useEffect(() => {
    const before = document.activeElement
    ref.current?.querySelector('[data-first]')?.focus()
    return () => before?.focus?.()
  }, [])
  function onKeyDown(e) {
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    } else if (e.key === 'Tab') {
      const list = Array.from(ref.current?.querySelectorAll('button') || [])
      const edge = e.shiftKey ? list[0] : list[list.length - 1]
      if (document.activeElement === edge) {
        e.preventDefault()
        ;(e.shiftKey ? list[list.length - 1] : list[0]).focus()
      }
    }
  }
  return h(
    'div',
    {
      className: 'ox-modal',
      onKeyDown,
      onPointerDown: e => {
        if (e.target === e.currentTarget) onClose()
      }
    },
    h(
      'div',
      { className: 'ox-dialog', role: 'alertdialog', 'aria-modal': true, 'aria-labelledby': 'ox-dialog-title', 'aria-describedby': 'ox-dialog-text', ref },
      h('h2', { id: 'ox-dialog-title' }, title),
      h('p', { id: 'ox-dialog-text', className: 'ox-dim' }, children),
      h(
        'div',
        { className: 'ox-dialog-actions' },
        buttons.map(b =>
          h(
            'button',
            { key: b.label, type: 'button', 'data-first': b.first || undefined, className: `ox-btn${b.primary ? ' ox-btn-primary' : ''}${b.danger ? ' ox-btn-danger' : ''}`, onClick: b.onClick },
            b.label
          )
        )
      )
    )
  )
}

/* Short messages. A notice leaves by itself; an error stays until it is dismissed. */
function Toasts({ notice, error, onDismiss }) {
  return h(
    'div',
    { className: 'ox-toasts' },
    h('div', { role: 'status' }, notice ? h('div', { className: 'ox-toast is-good' }, h(Icon, { name: 'check' }), h('span', null, notice)) : null),
    error
      ? h(
          'div',
          { className: 'ox-toast is-error', role: 'alert' },
          h(Icon, { name: 'error' }),
          h('span', { className: 'ox-grow' }, error),
          h(Btn, { small: true, quiet: true, onClick: onDismiss }, 'Dismiss')
        )
      : null
  )
}

/* ── Inline status line under an input ─────────────────────────────── */
function Note({ msg }) {
  if (!msg) return null
  const good = msg.good !== undefined ? msg.good : msg.ok ? msg.text : ''
  const bad = msg.bad !== undefined ? msg.bad : msg.ok ? '' : msg.text
  if (!good && !bad) return null
  return h(
    'div',
    { className: 'ox-stack ox-tight' },
    good ? h('p', { className: 'ox-note', role: 'status' }, good) : null,
    bad ? h('p', { className: 'ox-note is-err', role: 'alert' }, bad) : null
  )
}

/* ── Accounts & links: paste anything, Optic sorts it ─────────────────── */
/* "Is this yours?" rows. The name wraps instead of clipping: nobody should say yes to an account they can't see. */
function ProfileQuestions({ items, answered, onAnswer }) {
  return h(
    'ul',
    { className: 'ox-rows is-wrap' },
    items.slice(0, 8).map(p => {
      const key = `${p.platform}:${String(p.target || '').replace(/^@/, '')}`.toLowerCase()
      const ans = answered[key]
      const name = `${SITE_LABELS[p.platform] || p.platform} ${p.target}`
      return h(
        'li',
        { key },
        h('span', { className: 'ox-break ox-row' }, h('span', { className: 'ox-break' }, name), p.url ? h(OutLink, { href: p.url }, 'View') : null),
        ans
          ? h('span', { className: 'ox-dim' }, ans === 'yes' ? 'Yours' : 'Not you')
          : h(
              'span',
              { className: 'ox-row' },
              h(Btn, { small: true, label: `Yes, ${name} is mine`, onClick: () => onAnswer(p.platform, p.target, true) }, 'Yes, mine'),
              h(Btn, { small: true, label: `${name} is not me`, onClick: () => onAnswer(p.platform, p.target, false) }, 'Not me')
            )
      )
    })
  )
}

/* A finished check that had nothing confirmed to look up never went online. */
const stayedOffline = report => report.phase === 'local' || report.coverage?.attempted === 0

function AccountsEditor({ idPrefix, rows, onAdd, onRemove, hasEmail, checkBreaches, setCheckBreaches, footer }) {
  const [text, setText] = useState('')
  const [pending, setPending] = useState([]) // bare usernames waiting for a site
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)

  async function submit(entries, notes = [], problems = []) {
    setBusy(true)
    try {
      const res = await onAdd(entries)
      const n = res.added.length
      const good = [n === 0 ? '' : n <= 2 ? `Added ${res.added.join(' and ')}.` : `Added ${n}.`, ...notes].filter(Boolean).join(' ')
      const bad = [...problems, ...res.failed].join(' ')
      setMsg(good || bad ? { good, bad } : null)
      return res
    } finally {
      setBusy(false)
    }
  }

  async function addTyped() {
    const parsed = parseEntries(text)
    const usable = parsed.accounts.length + parsed.websites.length + parsed.emails.length + parsed.names.length
    if (!usable) {
      setMsg({ bad: parsed.bad.length ? `Couldn’t read “${parsed.bad[0]}”. Paste a profile link, a website or an email.` : 'Paste a profile link, a website or an email first.' })
      return
    }
    setText('')
    const fresh = parsed.names.filter(n => !pending.some(p => p.name.toLowerCase() === n.toLowerCase()))
    if (fresh.length) setPending(prev => [...prev, ...fresh.map(name => ({ name, site: '' }))])
    const notes = parsed.names.length ? [parsed.names.length === 1 ? `Pick a site for “${parsed.names[0]}”.` : 'Pick a site for each name.'] : []
    const problems = parsed.bad.length ? [`Skipped ${parsed.bad.map(b => `“${b}”`).join(', ')} — not a link, site or email.`] : []
    await submit({ accounts: parsed.accounts, websites: parsed.websites, emails: parsed.emails }, notes, problems)
  }

  async function addPending(p) {
    if (!p.site) return
    const res = await submit({ accounts: [{ platform: p.site, handle: p.name }], websites: [], emails: [] })
    if (res.added.length) setPending(prev => prev.filter(x => x.name !== p.name))
  }

  return h(
    'div',
    { className: 'ox-stack' },
    h(
      'div',
      { className: 'ox-combo' },
      h('input', {
        id: `${idPrefix}-links`,
        className: 'ox-input',
        'aria-label': 'Profile links, websites or emails',
        autoComplete: 'off',
        spellCheck: false,
        value: text,
        onChange: e => setText(e.target.value),
        onKeyDown: e => {
          if (e.key === 'Enter') {
            e.preventDefault()
            e.stopPropagation()
            if (!busy) addTyped()
          }
        },
        placeholder: 'Paste links, sites or emails'
      }),
      h(Btn, { onClick: addTyped, disabled: busy || !text.trim() }, 'Add')
    ),
    pending.length
      ? h(
          'div',
          { className: 'ox-pending' },
          pending.map(p =>
            h(
              'div',
              { key: p.name, className: 'ox-row' },
              h('span', { className: 'ox-grow ox-break' }, `“${p.name}” is on`),
              h(Select, {
                label: `Site for ${p.name}`,
                value: p.site,
                options: SITE_CHOICES,
                onChange: v => setPending(prev => prev.map(x => (x.name === p.name ? { ...x, site: v } : x)))
              }),
              h(Btn, { label: `Add ${p.name}`, disabled: busy || !p.site, onClick: () => addPending(p) }, 'Add'),
              h(Btn, { quiet: true, label: `Skip ${p.name}`, onClick: () => setPending(prev => prev.filter(x => x.name !== p.name)) }, 'Skip')
            )
          )
        )
      : null,
    h(Note, { msg }),
    rows.length
      ? h(
          'ul',
          { className: 'ox-rows', 'aria-label': 'Your accounts and links' },
          rows.map(r =>
            h(
              'li',
              { key: r.key },
              h('span', { className: 'ox-break' }, r.value, h('span', { className: 'ox-sub' }, `${r.site} · ${r.from}`)),
              r.removable
                ? h(
                    Btn,
                    {
                      small: true,
                      quiet: true,
                      label: `Remove ${r.site ? `${r.site} ` : ''}${r.value}`,
                      onClick: async () => {
                        const err = await onRemove(r)
                        setMsg(err ? { bad: err } : { good: `Removed ${r.value}.` })
                      }
                    },
                    'Remove'
                  )
                : null
            )
          )
        )
      : h('p', { className: 'ox-none' }, 'No accounts yet. Paste a profile link above to add one.'),
    h(Check, {
      checked: Boolean(checkBreaches && hasEmail),
      disabled: !hasEmail,
      onChange: setCheckBreaches,
      label: hasEmail ? 'Also check breach lists' : 'Also check breach lists (add an email first)'
    }),
    footer || null
  )
}

/* ── Folders: Hermes’ folder picker, or type a path ──────────── */
function FoldersEditor({ idPrefix, roots, extraSet, onAddPaths, onRemove, pickFolder, footer }) {
  const [text, setText] = useState('')
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)
  const browseOk = Boolean(pickFolder)

  async function add(paths, typed) {
    const list = paths.map(p => String(p || '').trim()).filter(Boolean)
    if (!list.length) return
    const known = new Set((roots || []).map(r => r.path))
    const already = list.filter(p => known.has(p))
    const todo = list.filter(p => !known.has(p))
    setBusy(true)
    try {
      const res = todo.length ? await onAddPaths(todo) : { added: [], failed: [] }
      const lines = []
      if (res.added.length) lines.push(res.added.length === 1 ? `Added ${baseName(res.added[0])}.` : `Added ${res.added.length} folders.`)
      if (already.length) lines.push(`Already reading ${already.map(baseName).join(', ')}.`)
      lines.push(...res.failed)
      setMsg({ ok: !res.failed.length, text: lines.join(' ') })
      if (typed && (res.added.length || already.length)) setText('')
    } finally {
      setBusy(false)
    }
  }

  async function browse() {
    try {
      const picked = await pickFolder()
      if (picked) await add([picked], false)
    } catch (e) {
      setMsg({ ok: false, text: errText(e) })
    }
  }

  return h(
    'div',
    { className: 'ox-stack' },
    h(
      'div',
      { className: 'ox-combo' },
      browseOk ? h(Btn, { onClick: browse, disabled: busy }, 'Choose a folder…') : null,
      h('input', {
        id: `${idPrefix}-folder-path`,
        className: 'ox-input',
        'aria-label': 'Folder path',
        autoComplete: 'off',
        spellCheck: false,
        value: text,
        onChange: e => setText(e.target.value),
        onKeyDown: e => {
          if (e.key === 'Enter') {
            e.preventDefault()
            e.stopPropagation()
            if (!busy) add([normalizeTypedPath(text)], true)
          }
        },
        placeholder: browseOk ? 'or type a path' : 'Folder path, e.g. ~/Documents/Career'
      }),
      h(Btn, { onClick: () => add([normalizeTypedPath(text)], true), disabled: busy || !text.trim() }, 'Add')
    ),
    h(Note, { msg }),
    (roots || []).length
      ? h(
          'ul',
          { className: 'ox-rows', 'aria-label': 'Folders read offline' },
          roots.map(r =>
            h(
              'li',
              { key: r.path },
              h('span', { className: 'ox-break' }, r.label, h('span', { className: 'ox-sub ox-path' }, tildePath(r.path))),
              extraSet.has(r.path)
                ? h(
                    Btn,
                    {
                      small: true,
                      quiet: true,
                      label: `Remove ${r.label}`,
                      onClick: async () => {
                        const err = await onRemove(r.path)
                        setMsg(err ? { ok: false, text: err } : { ok: true, text: `Removed ${baseName(r.path)}.` })
                      }
                    },
                    'Remove'
                  )
                : null
            )
          )
        )
      : h('p', { className: 'ox-none' }, 'No folders yet. Add one that holds your resume or an export of your accounts.'),
    footer || null
  )
}

/* ── Connection map (4 lanes, left to right) ─────────────────────────────────────────── */
const TOPOLOGY_LANES = [
  { id: 'identity', title: 'Your accounts', x: 2, w: 228, accent: '#a6c0b1' },
  { id: 'surface', title: 'Projects and profiles', x: 258, w: 228, accent: '#f7f6f2' },
  { id: 'signal', title: 'What shines through', x: 514, w: 228, accent: '#6f8f7f' },
  { id: 'exposure', title: 'Worth fixing', x: 770, w: 228, accent: '#c89b54' }
]

const REL_LABELS = {
  owns: 'connected to',
  same_handle: 'shares username with',
  links_to: 'links to',
  authored_by: 'created by',
  claims: 'mentions role',
  demonstrates: 'shows skill in',
  supports: 'backs up',
  contradicts: 'disagrees with',
  exposes: 'exposes',
  evidences: 'flagged'
}

function classifyMapLane(node) {
  if (node.lane && TOPOLOGY_LANES.some(l => l.id === node.lane)) return node.lane
  const t = String(node.type || '')
  if (t === 'Person' || t === 'Identity' || t === 'ContactPoint' || t === 'Location') return 'identity'
  if (t === 'Surface' || t === 'Artifact' || t === 'Claim' || t === 'Organization') return 'surface'
  if (t === 'Topic') return 'signal'
  return 'exposure'
}

function isNoisyMapNode(node) {
  if (!node) return true
  if (node.type === 'Credential' || node.type === 'Audience' || node.type === 'Signal') return true
  const lbl = String(node.label || '').trim()
  if (!lbl) return true
  if (/^Local Git Workspace item\b/i.test(lbl)) return true
  if (/^Hermes Memory \(Local\)( item\b|$)/i.test(lbl)) return true
  if (/\[REDACTED\] in [^\s]*\/tests?\b/i.test(lbl) || /in optic-hermes\/t/i.test(lbl)) return true
  return false
}

function cleanMapLabel(raw) {
  return String(raw || '')
    .replace(/\s+\(local\)$/i, '')
    .replace(/^Detected a /i, '')
    .replace(/,\s*$/, '')
    .trim()
}

function FootprintMap({ sketch, onDispatchPrompt, doneTitles }) {
  const [selectedId, setSelectedId] = useState(null)
  const [hoveredId, setHoveredId] = useState(null)
  const [filterMode, setFilterMode] = useState('all')

  const rawNodes = (sketch && sketch.nodes) || []
  const rawEdges = (sketch && sketch.edges) || []

  const droppedIds = new Set()
  const seenKeys = new Set()
  const baseNodes = []
  for (const n of rawNodes) {
    if (isNoisyMapNode(n)) {
      droppedIds.add(n.id)
      continue
    }
    const lane = classifyMapLane(n)
    const label = cleanMapLabel(n.label || n.type)
    if (lane === 'exposure' && doneTitles && doneTitles.has(label.trim().toLowerCase())) {
      droppedIds.add(n.id) // marked done on the results page
      continue
    }
    const dedupeKey = `${lane}:${label.toLowerCase()}`
    if (seenKeys.has(dedupeKey)) {
      droppedIds.add(n.id)
      continue
    }
    seenKeys.add(dedupeKey)
    baseNodes.push({ ...n, lane, cleanLabel: label })
  }

  const modeFiltered = baseNodes.filter(n => {
    if (filterMode === 'risk') return n.lane === 'identity' || n.lane === 'surface' || n.lane === 'exposure'
    if (filterMode === 'proof') return n.lane === 'identity' || n.lane === 'surface' || n.lane === 'signal'
    return true
  })

  const byLane = { identity: [], surface: [], signal: [], exposure: [] }
  for (const n of modeFiltered) {
    if (byLane[n.lane] && byLane[n.lane].length < 9) byLane[n.lane].push(n)
  }

  const keptNodes = [...byLane.identity, ...byLane.surface, ...byLane.signal, ...byLane.exposure]
  const keptSet = new Set(keptNodes.map(n => n.id))

  const inMap = {}
  const outMap = {}
  for (const e of rawEdges) {
    if (!outMap[e.src]) outMap[e.src] = []
    if (!inMap[e.dst]) inMap[e.dst] = []
    outMap[e.src].push(e)
    inMap[e.dst].push(e)
  }
  const edgeKeys = new Set()
  const edges = []
  for (const e of rawEdges) {
    if (keptSet.has(e.src) && keptSet.has(e.dst) && e.src !== e.dst) {
      const k = `${e.src}|${e.dst}|${e.rel}`
      if (!edgeKeys.has(k)) {
        edgeKeys.add(k)
        edges.push(e)
      }
    }
  }
  for (const mid of droppedIds) {
    const parents = (inMap[mid] || []).filter(e => keptSet.has(e.src))
    const children = (outMap[mid] || []).filter(e => keptSet.has(e.dst))
    for (const pe of parents.slice(0, 3)) {
      for (const ce of children.slice(0, 4)) {
        if (pe.src !== ce.dst) {
          const k = `${pe.src}|${ce.dst}|${ce.rel}`
          if (!edgeKeys.has(k)) {
            edgeKeys.add(k)
            edges.push({ src: pe.src, dst: ce.dst, rel: ce.rel })
          }
        }
      }
    }
  }

  const maxRows = Math.max(1, byLane.identity.length, byLane.surface.length, byLane.signal.length, byLane.exposure.length)
  const rowH = 40
  const topPad = 32
  const boxH = 30
  const svgW = 1000
  const svgH = Math.max(140, topPad + maxRows * rowH + 6)

  const laneMetaById = Object.fromEntries(TOPOLOGY_LANES.map((l, idx) => [l.id, { ...l, colIndex: idx }]))
  const placed = []
  for (const lane of TOPOLOGY_LANES) {
    const list = byLane[lane.id] || []
    list.forEach((n, rowIdx) => {
      placed.push({
        ...n,
        colIndex: laneMetaById[lane.id].colIndex,
        boxX: lane.x,
        boxY: topPad + rowIdx * rowH,
        boxW: lane.w,
        boxH,
        accent: lane.accent
      })
    })
  }
  const byId = Object.fromEntries(placed.map(n => [n.id, n]))

  const focusId = hoveredId || selectedId
  const connectedIds = new Set()
  if (focusId) {
    connectedIds.add(focusId)
    for (const e of edges) {
      if (e.src === focusId) connectedIds.add(e.dst)
      if (e.dst === focusId) connectedIds.add(e.src)
    }
  }

  const selectedNode = selectedId ? byId[selectedId] || null : null
  const selectedConnections = selectedNode
    ? edges
        .filter(e => e.src === selectedNode.id || e.dst === selectedNode.id)
        .map(e => {
          const otherId = e.src === selectedNode.id ? e.dst : e.src
          const other = byId[otherId]
          if (!other) return null
          return { dir: e.src === selectedNode.id ? 'out' : 'in', verb: REL_LABELS[e.rel] || e.rel, other }
        })
        .filter(Boolean)
    : []

  const edgeEls = edges.map((edge, i) => {
    const a = byId[edge.src]
    const b = byId[edge.dst]
    if (!a || !b) return null
    const isHot = focusId && (edge.src === focusId || edge.dst === focusId)
    const isDim = focusId && !isHot
    const y1 = a.boxY + a.boxH / 2
    const y2 = b.boxY + b.boxH / 2
    let dPath = ''
    if (a.colIndex === b.colIndex) {
      const xEdge = a.colIndex <= 1 ? a.boxX : a.boxX + a.boxW
      const arcOffset = a.colIndex <= 1 ? -14 : 14
      dPath = `M ${xEdge} ${y1} C ${xEdge + arcOffset} ${y1}, ${xEdge + arcOffset} ${y2}, ${xEdge} ${y2}`
    } else {
      const left = a.colIndex < b.colIndex ? a : b
      const right = a.colIndex < b.colIndex ? b : a
      const x1 = left.boxX + left.boxW
      const ly1 = left.boxY + left.boxH / 2
      const x2 = right.boxX
      const ry2 = right.boxY + right.boxH / 2
      const midX = (x1 + x2) / 2
      dPath = `M ${x1} ${ly1} C ${midX} ${ly1}, ${midX} ${ry2}, ${x2} ${ry2}`
    }
    const riskEdge = a.lane === 'exposure' || b.lane === 'exposure' || edge.rel === 'contradicts'
    const stroke = isHot ? (riskEdge ? '#c89b54' : '#a6c0b1') : riskEdge ? 'rgba(200,155,84,.45)' : 'rgba(231,230,225,.22)'
    return h('path', {
      key: `edge-${i}`,
      d: dPath,
      fill: 'none',
      stroke,
      strokeWidth: isHot ? 1.6 : 1,
      strokeOpacity: isDim ? 0.18 : 1
    })
  })

  const toggle = id => setSelectedId(prev => (prev === id ? null : id))
  const nodeEls = placed.map(node => {
    const isSelected = selectedId === node.id
    const isConnected = !focusId || connectedIds.has(node.id)
    const shortText = node.cleanLabel.length > 27 ? `${node.cleanLabel.slice(0, 26)}…` : node.cleanLabel
    return h(
      'g',
      {
        key: node.id,
        className: 'ox-node',
        tabIndex: 0,
        role: 'button',
        'aria-pressed': isSelected,
        'aria-label': node.cleanLabel,
        style: { opacity: isConnected ? 1 : 0.3 },
        onMouseEnter: () => setHoveredId(node.id),
        onMouseLeave: () => setHoveredId(prev => (prev === node.id ? null : prev)),
        onFocus: () => setHoveredId(node.id),
        onBlur: () => setHoveredId(prev => (prev === node.id ? null : prev)),
        onClick: () => toggle(node.id),
        onKeyDown: e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            toggle(node.id)
          }
        }
      },
      h('title', null, node.cleanLabel),
      h('rect', {
        x: node.boxX + 0.5,
        y: node.boxY + 0.5,
        width: node.boxW - 1,
        height: node.boxH - 1,
        rx: 7,
        fill: isSelected ? '#f7f6f2' : '#1c1c1f',
        stroke: isSelected ? '#f7f6f2' : 'rgba(231,230,225,.24)'
      }),
      h('circle', { cx: node.boxX + 14, cy: node.boxY + node.boxH / 2, r: 4, fill: isSelected && node.accent === '#f7f6f2' ? '#171719' : node.accent }),
      h('text', { x: node.boxX + 26, y: node.boxY + node.boxH / 2 + 4.5, fill: isSelected ? '#171719' : '#f7f6f2', fontSize: 13 }, shortText)
    )
  })

  const laneEls = TOPOLOGY_LANES.map(lane =>
    h('text', { key: lane.id, x: lane.x + 1, y: 15, fill: '#f7f6f2', fontSize: 14, fontWeight: 500 }, `${lane.title} (${byLane[lane.id].length})`)
  )

  const detail = selectedNode
    ? h(
        'div',
        { className: 'ox-map-detail' },
        selectedConnections.length > 0
          ? h(
              'div',
              { className: 'ox-row' },
              selectedConnections.map((c, idx) =>
                h(
                  Btn,
                  { key: `${c.other.id}-${idx}`, small: true, onClick: () => setSelectedId(c.other.id) },
                  c.dir === 'out' ? `${c.verb} ${c.other.cleanLabel}` : `${c.other.cleanLabel} ${c.verb} this`
                )
              )
            )
          : h('p', { className: 'ox-dim' }, 'Nothing connects to this one.'),
        h(
          Btn,
          {
            primary: true,
            small: true,
            onClick: () =>
              onDispatchPrompt(
                `Optic · ${selectedNode.cleanLabel.slice(0, 42)}`,
                `Look at "${selectedNode.cleanLabel}" in my Optic footprint and its connections (${selectedConnections
                  .map(c => `${c.verb} ${c.other.cleanLabel}`)
                  .join('; ')}). Explain how this comes across and help me fix or strengthen it.`
              )
          },
          selectedNode.lane === 'exposure' ? 'Fix with Hermes' : 'Ask Hermes about this'
        )
      )
    : null

  return h(
    'div',
    { className: 'ox-stack', style: { gap: 24 } },
    h(
      'div',
      { className: 'ox-row', role: 'group', 'aria-label': 'Show' },
      [
        ['all', 'Everything'],
        ['proof', 'Work and strengths'],
        ['risk', 'Worth fixing']
      ].map(([mId, mLabel]) =>
        h(
          Btn,
          {
            key: mId,
            small: true,
            pressed: filterMode === mId,
            onClick: () => {
              setFilterMode(mId)
              setSelectedId(null)
            }
          },
          mLabel
        )
      )
    ),
    /* Wide windows get the drawing. Narrow ones get the same items as a list, where the text stays readable. */
    h(
      'div',
      { className: 'ox-map-canvas' },
      h(
        'svg',
        { viewBox: `0 0 ${svgW} ${svgH}`, role: 'group', 'aria-label': 'How your accounts and work connect' },
        ...laneEls,
        ...edgeEls,
        ...nodeEls
      )
    ),
    selectedNode
      ? h(
          'div',
          { className: 'ox-map-wide' },
          h(Section, { title: selectedNode.cleanLabel, right: h(Btn, { small: true, quiet: true, onClick: () => setSelectedId(null) }, 'Close') }, detail)
        )
      : null,
    h(
      'div',
      { className: 'ox-lanes' },
      TOPOLOGY_LANES.filter(l => byLane[l.id].length).map(l =>
        h(
          'section',
          { key: l.id, 'aria-label': l.title },
          h('h2', null, h('i', { className: 'ox-lane-key', style: { background: l.accent } }), l.title),
          h(
            'ul',
            null,
            byLane[l.id].map(n =>
              h(
                'li',
                { key: n.id },
                h(
                  'button',
                  { type: 'button', className: 'ox-lane-btn', 'aria-expanded': selectedId === n.id, onClick: () => toggle(n.id) },
                  h('span', { className: 'ox-break' }, n.cleanLabel),
                  h(Icon, { name: 'chevron' })
                ),
                selectedId === n.id ? detail : null
              )
            )
          )
        )
      )
    )
  )
}

function RemediationPanel({ remediation, lens, onDispatchPrompt }) {
  const rem = remediation || {}
  const isPrivacyLens = lens === 'shadow' || lens === 'privacy'
  const closings = isPrivacyLens ? rem.accountDeletion || [] : []
  const brokers = isPrivacyLens ? rem.dataBrokers || [] : []
  if (!closings.length && !brokers.length) return null

  return h(
    Section,
    { title: 'Clean up' },
    brokers.length > 0
      ? h(
          'div',
          { className: 'ox-stack' },
          h('h3', null, 'Remove yourself from data-broker sites'),
          h('div', { className: 'ox-links' }, brokers.map((item, i) => h(OutLink, { key: i, href: item.url }, `${item.name} opt-out`))),
          rem.stateRequest?.url
            ? h('p', { className: 'ox-dim' }, rem.stateRequest.who, ' ', h(OutLink, { href: rem.stateRequest.url }, rem.stateRequest.name))
            : null,
          h(
            'div',
            null,
            h(
              Btn,
              {
                small: true,
                onClick: () =>
                  onDispatchPrompt(
                    'Optic · Data Broker Opt-Outs',
                    `Walk me through opting out of these data brokers step by step: ${brokers.map(b => `${b.name} (${b.url})`).join(', ')}.`
                  )
              },
              'Do this with Hermes'
            )
          )
        )
      : null,
    closings.length > 0
      ? h(
          'div',
          { className: 'ox-stack' },
          h('h3', null, 'Close old accounts you no longer want public'),
          h('div', { className: 'ox-links' }, closings.map((item, i) => h(OutLink, { key: i, href: item.url }, `Close ${item.name}`)))
        )
      : null
  )
}

/* ── Hermes dispatch ──────────────────────────────────────────────────── */
/* ── Accounts, links and folders: the user never has to format anything ── */
const SITE_LABELS = {
  github: 'GitHub',
  gitlab: 'GitLab',
  codeberg: 'Codeberg',
  x: 'X (Twitter)',
  linkedin: 'LinkedIn',
  bluesky: 'Bluesky',
  mastodon: 'Mastodon',
  reddit: 'Reddit',
  hackernews: 'Hacker News',
  instagram: 'Instagram',
  threads: 'Threads',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  medium: 'Medium',
  substack: 'Substack',
  devto: 'DEV',
  keybase: 'Keybase',
  pypi: 'PyPI',
  npm: 'npm',
  huggingface: 'Hugging Face',
  website: 'Website'
}
// A bare username can't be Mastodon (that needs name@server), so it isn't offered there.
const SITE_CHOICES = [['', 'Pick a site…'], ...Object.entries(SITE_LABELS).filter(([id]) => id !== 'mastodon' && id !== 'website')]
const SITE_ALIASES = {
  ...Object.fromEntries(Object.keys(SITE_LABELS).map(id => [id, id])),
  gh: 'github',
  twitter: 'x',
  hn: 'hackernews',
  ycombinator: 'hackernews',
  bsky: 'bluesky',
  li: 'linkedin',
  ig: 'instagram',
  'dev.to': 'devto'
}
const COMMON_TLDS = new Set(
  'com net org io dev app me co ai xyz info blog site tech page sh so gg tv fm us uk ca de fr in au nl eu ch se no es it jp br mx ie nz za be at dk fi pl pt cz kr sg hk tw il ar cl id ph vn ng ke edu gov biz online store cloud design studio art codes systems works email link live life world one pro name social digital media news ly to is la cc ws im'.split(
    ' '
  )
)
const NOT_A_USER = new Set(
  'home explore search settings login signup about privacy terms help intent share i topics features orgs sponsors marketplace pricing enterprise hashtag notifications messages models datasets spaces docs blog watch channel c user users r p reel in company'.split(
    ' '
  )
)
const HANDLE_RX = /^[A-Za-z0-9_.-]{1,80}$/
const HOST_RX = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,24}$/
const atName = seg => (String(seg || '').startsWith('@') ? String(seg).slice(1) : '')
const URL_RULES = {
  'github.com': ['github', s => s[0]],
  'gitlab.com': ['gitlab', s => s[0]],
  'codeberg.org': ['codeberg', s => s[0]],
  'x.com': ['x', s => s[0]],
  'twitter.com': ['x', s => s[0]],
  'linkedin.com': ['linkedin', s => (s[0] === 'in' ? s[1] : '')],
  'reddit.com': ['reddit', s => (s[0] === 'user' || s[0] === 'u' ? s[1] : '')],
  'instagram.com': ['instagram', s => s[0]],
  'threads.net': ['threads', s => atName(s[0])],
  'threads.com': ['threads', s => atName(s[0])],
  'tiktok.com': ['tiktok', s => atName(s[0])],
  'youtube.com': ['youtube', s => atName(s[0])],
  'medium.com': ['medium', s => atName(s[0])],
  'bsky.app': ['bluesky', s => (s[0] === 'profile' ? s[1] : '')],
  'dev.to': ['devto', s => s[0]],
  'keybase.io': ['keybase', s => s[0]],
  'pypi.org': ['pypi', s => (s[0] === 'user' ? s[1] : '')],
  'npmjs.com': ['npm', s => (String(s[0] || '').startsWith('~') ? s[0].slice(1) : '')],
  'huggingface.co': ['huggingface', s => s[0]]
}

function linkFromUrl(raw) {
  let u
  try {
    u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
  } catch {
    return null
  }
  const host = u.hostname.toLowerCase().replace(/^(www|m|mobile|old)\./, '')
  if (!HOST_RX.test(host)) return null
  const segs = u.pathname.split('/').filter(Boolean)
  const account = (platform, name) => {
    const handle = String(name || '').replace(/^@/, '')
    return handle && HANDLE_RX.test(handle) && !NOT_A_USER.has(handle.toLowerCase()) ? { kind: 'account', platform, handle } : null
  }
  let found = null
  if (URL_RULES[host]) found = account(URL_RULES[host][0], URL_RULES[host][1](segs))
  else if (host === 'news.ycombinator.com') found = account('hackernews', u.searchParams.get('id'))
  else if (/\.substack\.com$/.test(host)) found = account('substack', host.split('.')[0])
  else if (/\.medium\.com$/.test(host)) found = account('medium', host.split('.')[0])
  else if (segs.length === 1 && HANDLE_RX.test(atName(segs[0]))) found = { kind: 'account', platform: 'mastodon', handle: `${atName(segs[0])}@${host}`.toLowerCase() }
  if (found) return found
  if (URL_RULES[host] || host === 'news.ycombinator.com') {
    const ownPage = host === 'youtube.com' && ['channel', 'c', 'user'].includes(segs[0]) && segs[1]
    if (!ownPage) return null
  }
  return { kind: 'website', url: `${u.protocol}//${u.host.toLowerCase()}${u.pathname.replace(/\/+$/, '')}` }
}

function looksLikeDomain(tok) {
  const m = tok.match(/^(?:www\.)?[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.([A-Za-z]{2,24})(?:[/?#]\S*)?$/)
  return Boolean(m && (COMMON_TLDS.has(m[1].toLowerCase()) || /[/?#]/.test(tok)))
}

function classifyEntry(raw) {
  const tok = raw.replace(/^mailto:/i, '')
  if (/^@[A-Za-z0-9_.-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/.test(tok)) return { kind: 'account', platform: 'mastodon', handle: tok.slice(1).toLowerCase() }
  if (/^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/.test(tok)) return { kind: 'email', email: tok.toLowerCase() }
  const labelled = tok.match(/^([A-Za-z][A-Za-z.]{0,15}):(?!\/\/)@?(.+)$/)
  if (labelled && SITE_ALIASES[labelled[1].toLowerCase()]) {
    const platform = SITE_ALIASES[labelled[1].toLowerCase()]
    const handle = labelled[2]
    if (/^https?:\/\//i.test(handle) || /^www\./i.test(handle)) return linkFromUrl(handle) || { kind: 'bad' }
    if (platform === 'mastodon') {
      return /^[A-Za-z0-9_.-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(handle) ? { kind: 'account', platform, handle: handle.toLowerCase() } : { kind: 'bad' }
    }
    return HANDLE_RX.test(handle) ? { kind: 'account', platform, handle } : { kind: 'bad' }
  }
  if (/^https?:\/\//i.test(tok) || /^www\./i.test(tok) || looksLikeDomain(tok)) return linkFromUrl(tok) || { kind: 'bad' }
  if (/^@?[A-Za-z0-9_.-]{1,80}$/.test(tok) && /[A-Za-z0-9]/.test(tok)) return { kind: 'name', name: tok.replace(/^@/, '') }
  return { kind: 'bad' }
}

/* Any mix, any separator (or none): profile links, websites, "site: name", @name@server, emails, bare usernames. */
function parseEntries(text) {
  const out = { accounts: [], websites: [], emails: [], names: [], bad: [] }
  const seen = new Set()
  const once = (key, list, value) => {
    if (seen.has(key)) return
    seen.add(key)
    list.push(value)
  }
  // "GitHub: octocat" stays one entry.
  const glued = String(text || '').replace(/\b([A-Za-z][A-Za-z.]{0,15})\s*:\s+(?=[@A-Za-z0-9])(?![A-Za-z][A-Za-z0-9+.-]*:\/\/|www\.)/g, (m, label) => (SITE_ALIASES[label.toLowerCase()] ? `${label}:` : m))
  for (const piece of glued.split(/[\s,;|<>()[\]{}"'`]+/)) {
    if (/^[A-Za-z][\w./ -]{0,20}:$/.test(piece)) continue // a label such as "Website:"
    const tok = piece.replace(/^[.:]+/, '').replace(/[.,:;!?]+$/, '')
    if (!tok || !/[A-Za-z0-9]/.test(tok)) continue // bullets and punctuation
    const c = classifyEntry(tok)
    if (c.kind === 'account') once(`a:${c.platform}:${c.handle.toLowerCase()}`, out.accounts, { platform: c.platform, handle: c.handle })
    else if (c.kind === 'website') once(`w:${c.url.toLowerCase()}`, out.websites, c.url)
    else if (c.kind === 'email') once(`e:${c.email}`, out.emails, c.email)
    else if (c.kind === 'name') once(`n:${c.name.toLowerCase()}`, out.names, c.name)
    else out.bad.push(tok)
  }
  return out
}

function sourceLabel(src) {
  const v = String(src || '').trim()
  if (!v || /^you$/i.test(v)) return 'You'
  if (/^local/i.test(v)) return 'Your files'
  if (v === 'discovered') return 'Found by Optic'
  return v
}

function baseName(p) {
  return (
    String(p || '')
      .replace(/[\\/]+$/, '')
      .split(/[\\/]/)
      .pop() || String(p || '')
  )
}

function errText(e) {
  const m = String((e && e.message) || e || 'Something went wrong.')
  const detail = m.match(/"detail"\s*:\s*"([^"]+)"/)
  return (detail ? detail[1] : m).replace(/^Error:\s*/, '')
}

/* Ask for one folder with Hermes' own picker. Returns its path, or '' when the user cancels.
   Hermes also lets this window open the folder. Only Optic's backend reads it, so that is given back at once. */
async function requestFolderPath(files) {
  const res = await files.requestFolder()
  if (!res.ok) {
    if (res.error === 'protected') throw new Error('Hermes keeps its own files in that folder. Choose a different one.')
    throw new Error(`Couldn’t open the folder picker. Type the folder’s path instead.${res.message ? ` (${res.message})` : ''}`)
  }
  if (!res.folder) return ''
  await files.release(res.folder.id)
  return res.folder.path
}
function normalizeTypedPath(raw) {
  let p = String(raw || '').trim().replace(/^["']+|["']+$/g, '')
  if (/^file:\/\//i.test(p)) {
    try {
      p = decodeURIComponent(new URL(p).pathname).replace(/^\/(?=[A-Za-z]:)/, '')
    } catch {
      /* keep what was typed */
    }
  }
  if (!p) return ''
  if (p === '~' || /^(~[\\/]|\/|[A-Za-z]:[\\/]|\\\\)/.test(p)) return p
  return `~/${p.replace(/^\.[\\/]/, '')}`
}
const tildePath = p => String(p || '').replace(/^(?:\/private)?\/(?:Users|home)\/[^/]+(?=\/|$)|^[A-Za-z]:\\Users\\[^\\]+(?=\\|$)/, '~')

async function dispatchHermesSession(title, promptText) {
  const profile = host.state.profile.get()
  const connectionId = host.state.connectionId?.get() || 'local'
  const routes = await host.profileRoutes()
  const match = routes.find(r => r.profile === profile && r.connectionId === connectionId)
  if (!match) throw new Error('Select a connected Hermes profile first.')
  const created = await host.requestProfile(match, 'session.create', {
    profile: match.targetProfile,
    title
  })
  if (!created?.session_id || !created?.stored_session_id) throw new Error('Could not open a Hermes chat session.')
  await host.requestProfile(match, 'session.title', { session_id: created.session_id, title })
  await host.requestProfile(match, 'prompt.submit', {
    session_id: created.session_id,
    text: promptText
  })
  await host.openSession(created.stored_session_id, {
    profile: match.profile,
    route: match,
    intent: 'main'
  })
}

async function openRepairChatInHermes(report, openItems = [], doneItems = []) {
  const label = (LENS_BY_ID[report.lens] || LENS_TABS[0]).label
  const toolLens = report.lens === 'shadow' ? 'privacy' : report.lens
  const list = items => items.map((f, i) => `${i + 1}. ${f.title}`).join('\n')
  await dispatchHermesSession(
    `Optic · ${label} fixes`,
    `Optic finished a footprint check (${report.scanId}, lens=${toolLens}). ` +
      `Fetch the saved report with optic_report(lens="${toolLens}") ` +
      `and help me fix what's still open, one step at a time, in plain language.` +
      (openItems.length ? `\n\nStill open:\n${list(openItems)}` : '') +
      (doneItems.length ? `\n\nAlready done, skip these:\n${list(doneItems)}` : '')
  )
}

function findingKeyFor(item) {
  const base = String(item?.id || item?.title || item?.excerpt || '').trim().toLowerCase()
  return base.replace(/^(hyg-|ev-)/, '')
}

function cleanSignals(map) {
  const out = {}
  for (const [k, v] of Object.entries(map || {})) {
    const s = String(v || '').trim()
    if (s) out[k] = s
  }
  return Object.keys(out).length ? out : undefined
}

function formatWhen(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

function latestTraceLine(job) {
  const trace = (job && job.trace) || []
  const last = trace.length ? trace[trace.length - 1] : null
  return (last && last.detail) || (job && job.phase) || ''
}

/* ── Setup ────────────────────────────────────────────────────────────── */
function SetupWizard({ s }) {
  const step = s.step
  const isRun = step >= RUN_STEP
  const page = isRun ? null : SETUP_STEPS[step]
  const runState = s.runState
  const pageRef = useRef(null)
  const bodyRef = useRef(null)
  const keyRef = useRef(null)
  useEffect(() => {
    const onWindowKey = e => {
      if (!e.defaultPrevented && e.target === document.body && keyRef.current) keyRef.current(e)
    }
    window.addEventListener('keydown', onWindowKey)
    return () => window.removeEventListener('keydown', onWindowKey)
  }, [])
  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0
    pageRef.current?.focus({ preventScroll: true })
  }, [step, runState])
  const lens = LENS_BY_ID[s.lens] || LENS_TABS[0]

  function blocks() {
    if (isRun && runState === 'done') {
      return [
        h('p', { className: 'ox-lede' }, s.fixCount ? `Optic found ${plural(s.fixCount, 'thing')} to fix.` : 'Nothing urgent to fix.'),
        s.summary ? h('div', { className: 'ox-answer' }, h('div', { className: 'ox-read is-light' }, h('h2', null, lens.readHeading), h('p', null, s.summary))) : null
      ]
    }
    if (isRun && runState === 'failed') {
      return [
        h(Alert, { kind: 'error' }, s.runError || 'Something went wrong.'),
        h('p', { className: 'ox-dim' }, 'Your answers are kept. Go back to try again.')
      ]
    }
    if (isRun) return [h(RunView, { plain: true, value: s.progress, now: s.nowLine, phaseStates: s.phaseStates, runExternal: s.runExternal })]
    switch (page.id) {
      case 'welcome':
        return [
          h('p', { className: 'ox-lede' }, 'See how you come across to a recruiter, an investor, a visa reviewer or a stranger, and what to fix first.'),
          h('p', { className: 'ox-dim' }, 'Setup asks a few short questions. Nothing is read or looked up until you start the check at the end.')
        ]
      case 'promise':
        return [
          h(
            'ol',
            { className: 'ox-promise' },
            [
              ['It reads what’s on your computer', 'Only the folders you pick, with the internet off.'],
              ['It clears its working copies', 'Before anything goes online. Your own files aren’t touched.'],
              ['It checks what’s public', 'Only if you turn it on, and only accounts you’ve said are yours.']
            ].map(([t, d]) => h('li', { key: t }, h('div', null, h('h2', null, t), h('p', { className: 'ox-dim' }, d))))
          )
        ]
      case 'consent':
        return [
          h(
            'div',
            null,
            h(Check, { checked: s.age18, onChange: s.setAge18, label: 'I am 18 or older' }),
            h(Check, { checked: s.firstParty, onChange: s.setFirstParty, label: 'I am checking only myself' })
          ),
          s.age18 && s.firstParty ? null : h('p', { className: 'ox-dim' }, 'Tick both to continue.')
        ]
      case 'reader':
        return [
          h(
            'div',
            { className: 'ox-choices', role: 'radiogroup', 'aria-label': 'Reader' },
            LENS_TABS.map(t =>
              h(
                'label',
                { key: t.id, className: 'ox-choice' },
                h('input', { type: 'radio', name: 'ox-setup-lens', checked: Boolean(s.lensPicked && s.lens === t.id), onChange: () => s.pickLens(t.id) }),
                h('span', null, h('b', null, t.label), h('span', { className: 'ox-dim' }, t.who))
              )
            )
          ),
          h(
            'div',
            { className: 'ox-field' },
            h('label', { htmlFor: 'ox-setup-goal' }, 'How should they see you? (optional)'),
            h('input', { id: 'ox-setup-goal', className: 'ox-input', value: s.goal, onChange: e => s.setGoal(e.target.value), placeholder: lens.goalHint }),
            s.goalSuggestion && s.goalSuggestion !== s.goal.trim()
              ? h(
                  'div',
                  { className: 'ox-row' },
                  h('span', { className: 'ox-grow ox-dim' }, `Suggested: “${s.goalSuggestion}”`),
                  h(
                    Btn,
                    {
                      small: true,
                      onClick: () => {
                        s.setGoal(s.goalSuggestion)
                        setTimeout(() => document.getElementById('ox-setup-goal')?.focus(), 0)
                      }
                    },
                    'Use this'
                  )
                )
              : null
          )
        ]
      case 'accounts':
        return [
          s.candidates.length > 0
            ? h(
                'div',
                { className: 'ox-stack' },
                h('h2', null, 'Are these yours?'),
                h('p', { className: 'ox-dim' }, 'Optic only looks up the ones you say yes to.'),
                h(ProfileQuestions, { items: s.candidates, answered: s.answered, onAnswer: s.answerProfile })
              )
            : null,
          h(AccountsEditor, {
            idPrefix: 'ox-s',
            rows: s.linkRows,
            onAdd: s.addLinks,
            onRemove: s.removeLink,
            hasEmail: s.hasEmail,
            checkBreaches: s.checkBreaches,
            setCheckBreaches: s.setCheckBreaches
          })
        ]
      case 'folders': {
        const sc = s.scope || {}
        const found = [
          [(sc.resumes || []).length, 'resume'],
          [(sc.localRepos || []).length, 'git repo'],
          [(sc.hermesMemoryFiles || []).length, 'Hermes note']
        ]
          .filter(([n]) => n > 0)
          .map(([n, w]) => plural(n, w))
        return [
          h('p', { className: 'ox-lede' }, 'Add folders with your resume, LinkedIn export or social archives.'),
          h(FoldersEditor, {
            idPrefix: 'ox-s',
            roots: s.roots,
            extraSet: s.extraScopeSet,
            onAddPaths: s.addFolders,
            onRemove: s.onRemoveFolder,
            pickFolder: s.pickFolder
          }),
          h('p', { className: 'ox-dim' }, found.length ? `Found so far: ${found.join(', ')}.` : 'Nothing found in these folders yet.')
        ]
      }
      case 'web':
        return [
          h(
            'div',
            null,
            h(Check, { checked: s.runExternal, onChange: s.setRunExternal, label: 'Also check public sources' }),
            h(Check, { checked: s.runHostLlm, onChange: s.setRunHostLlm, label: 'Let Hermes polish the wording' })
          ),
          h('div', { className: 'ox-field' }, h('label', { htmlFor: 'ox-s-region' }, 'Where is your reader?'), h(Select, { id: 'ox-s-region', value: s.region, onChange: s.setRegion, options: REGIONS })),
          s.steeringReady
            ? null
            : h(
                Alert,
                { action: h(Btn, { small: true, onClick: () => s.copy('hermes optic setup', 'setup command') }, 'Copy') },
                h('p', null, 'First impressions need a small model. To install it, run this in a terminal:'),
                h('code', { className: 'ox-code', style: { display: 'inline-block', marginTop: 8 } }, 'hermes optic setup')
              )
        ]
      case 'review': {
        const accounts = s.linkRows.filter(r => r.kind === 'account').map(r => `${r.site} ${r.value}`)
        const sites = s.linkRows.filter(r => r.kind === 'website').map(r => r.value)
        const emails = s.linkRows.filter(r => r.kind === 'email').map(r => r.value)
        const rows = [
          ['Reader', lens.label],
          ['Goal', s.goal.trim() || 'Not set'],
          ['Accounts', accounts.length ? accounts.join(', ') : 'None'],
          ['Websites', sites.length ? sites.join(', ') : 'None'],
          ['Email', emails.length ? `${plural(emails.length, 'address', 'addresses')}${s.checkBreaches ? ', with breach lists' : ''}` : 'None'],
          ['Folders', plural(s.roots.length, 'folder')],
          ['Public check', s.runExternal ? 'Yes' : 'No'],
          ['Reader is in', (REGIONS.find(r => r[0] === s.region) || REGIONS[0])[1]],
          ['Wording by', s.runHostLlm ? 'Hermes' : 'This computer']
        ]
        return [
          h('dl', { className: 'ox-review' }, rows.map(([k, v]) => h('div', { key: k }, h('dt', null, k), h('dd', null, v)))),
          s.runExternal && !accounts.length && !sites.length && !emails.length
            ? h(Alert, null, 'You haven’t confirmed an account or website, so nothing will be looked up online.')
            : null,
          s.canRun ? null : h(Alert, { kind: 'warn' }, 'Go back to “Before you start” and tick both boxes.')
        ]
      }
      default:
        return []
    }
  }

  const gate = page ? (page.id === 'consent' ? s.age18 && s.firstParty : page.id === 'reader' ? s.lensPicked : true) : false
  const backDisabled = step === 0 || (isRun && runState !== 'failed')
  const cancelDisabled = isRun && (runState === 'running' || runState === 'done')
  const onBack = () => s.setStep(isRun ? RUN_STEP - 1 : Math.max(0, step - 1))
  let primary
  if (isRun) primary = { label: runState === 'done' ? 'See my results' : 'Checking…', disabled: runState !== 'done', onClick: s.onFinish }
  else if (page.id === 'review') primary = { label: 'Run my first check', disabled: !s.canRun, onClick: s.onRun }
  else primary = { label: 'Next', keys: 'Alt+N', disabled: !gate, onClick: () => s.setStep(step + 1) }

  const title = isRun ? { done: 'Your results are ready', failed: 'The check didn’t finish' }[runState] || 'Checking your footprint' : page.title
  const where = isRun ? (runState === 'running' ? `${Math.round(Number(s.progress) || 0)}% done` : '') : `Step ${step + 1} of ${SETUP_STEPS.length}`
  const irisValue = isRun ? (runState === 'done' ? 100 : runState === 'failed' ? 0 : s.progress) : ((step + 1) / SETUP_STEPS.length) * 100

  keyRef.current = onKeyDown
  function onKeyDown(e) {
    const tag = (e.target && e.target.tagName) || ''
    if (e.key === 'Escape' && !cancelDisabled) {
      e.preventDefault()
      s.onCancel()
    } else if (e.key === 'Enter' && !['BUTTON', 'TEXTAREA', 'A', 'SELECT'].includes(tag) && !primary.disabled) {
      e.preventDefault()
      primary.onClick()
    } else if (e.altKey && e.code === 'KeyN' && !primary.disabled && !isRun && page.id !== 'review') {
      e.preventDefault()
      primary.onClick()
    } else if (e.altKey && e.code === 'KeyB' && !backDisabled) {
      e.preventDefault()
      onBack()
    }
  }

  return h(
    'div',
    { className: 'ox-setup', role: 'region', 'aria-label': 'Optic setup', onKeyDown },
    h(
      'aside',
      { className: 'ox-setup-side' },
      h(Iris, { size: 72, value: irisValue, busy: isRun && runState === 'running' }),
      h(
        'ol',
        { className: 'ox-setup-steps' },
        SETUP_STEPS.map((st, i) =>
          h(
            'li',
            { key: st.id, className: i < step ? 'is-done' : i === step ? 'is-current' : undefined, 'aria-current': i === step ? 'step' : undefined },
            h(Icon, { name: i < step ? 'check' : 'dot' }),
            h('span', null, st.nav)
          )
        )
      )
    ),
    h(
      'div',
      { className: 'ox-setup-top' },
      h(
        'div',
        { className: 'ox-row' },
        h('span', { className: 'ox-grow ox-dim' }, where),
        h(Btn, { icon: true, quiet: true, label: 'Leave setup', disabled: cancelDisabled, onClick: s.onCancel }, h(Icon, { name: 'close' }))
      ),
      isRun ? null : h('div', { className: 'ox-bar', 'aria-hidden': true }, h('i', { style: { transform: `scaleX(${(step + 1) / SETUP_STEPS.length})` } }))
    ),
    h(
      'main',
      { className: 'ox-setup-body', ref: bodyRef },
      h('div', { className: 'ox-setup-page' }, h('h1', { tabIndex: -1, ref: pageRef }, title), ...blocks().filter(Boolean).map((b, i) => h('div', { key: `${step}-${runState}-${i}` }, b)))
    ),
    h(
      'footer',
      { className: 'ox-setup-foot' },
      h(
        'div',
        null,
        h('span', { className: 'ox-dim' }, where),
        h('span', { className: 'ox-grow' }),
        h(Btn, { quiet: true, onClick: s.onCancel, disabled: cancelDisabled }, 'Leave setup'),
        h(Btn, { onClick: onBack, disabled: backDisabled, keys: 'Alt+B' }, 'Back'),
        h(Btn, { primary: true, disabled: primary.disabled, onClick: primary.onClick, keys: primary.keys }, primary.label)
      )
    )
  )
}

/* ── Main window ──────────────────────────────────────────────────────── */
function OpticApp({ ctx }) {
  const qc = useQueryClient()
  const rest = ctx && typeof ctx.rest === 'function' ? ctx.rest : null
  const pickFolder = ctx?.files ? () => requestFolderPath(ctx.files) : null
  const [setupRec] = useState(() => loadSetup())

  const [activeLensId, setActiveLensId] = useState(LENS_BY_ID[setupRec.lens] ? setupRec.lens : 'career')
  const [subView, setSubView] = useState('readout') // 'readout' | 'simulator' | 'map' | 'privacy'
  const [region, setRegion] = useState(REGION_IDS.includes(setupRec.region) ? setupRec.region : 'global')
  const [regionTouched, setRegionTouched] = useState(REGION_IDS.includes(setupRec.region))
  const [age18, setAge18] = useState(setupRec.consented === true)
  const [firstParty, setFirstParty] = useState(setupRec.consented === true)
  const [runExternal, setRunExternal] = useState(setupRec.runExternal !== false)
  const [runHostLlm, setRunHostLlm] = useState(setupRec.runHostLlm === true)

  const [extraEmails, setExtraEmails] = useState([]) // this session only; never saved
  const [checkBreaches, setCheckBreaches] = useState(false)
  const [answered, setAnswered] = useState({})
  const [showResolved, setShowResolved] = useState(false)
  const [openFixId, setOpenFixId] = useState(null)

  const [simSignalByLens, setSimSignalByLens] = useState({})
  const [simDraftByLens, setSimDraftByLens] = useState({})
  const [simRunning, setSimRunning] = useState(false)
  const [simReading, setSimReading] = useState('') // the reader whose model impressions are being written
  const simTurn = useRef(0)
  const [simResultByLens, setSimResultByLens] = useState({})

  const [activeJobId, setActiveJobId] = useState(null)
  const [jobState, setJobState] = useState(null)
  const [jobError, setJobError] = useState('')
  const [pollIssue, setPollIssue] = useState('')
  const [notice, setNotice] = useState('')
  const [errorMsg, setErrorMsg] = useState('')
  const [dialog, setDialog] = useState(null) // 'wipe' | 'about' | 'quitSetup'

  const [wizOpen, setWizOpen] = useState(false)
  const [wizStep, setWizStep] = useState(0)
  const [lensPicked, setLensPicked] = useState(Boolean(setupRec.done))
  const [setupGoal, setSetupGoal] = useState('')
  const [wizStarted, setWizStarted] = useState(false)
  const [wizError, setWizError] = useState('')
  const autoOpened = useRef(false)
  const mainRef = useRef(null)

  const overviewQuery = useQuery({
    queryKey: OVERVIEW_KEY,
    queryFn: async () => (rest ? rest('/overview') : { scope: null, reports: [], jobs: [] }),
    retry: 1,
    staleTime: 10000
  })

  useEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0
  }, [subView, activeLensId])

  const scope = overviewQuery.data?.scope || null
  const savedProfile = overviewQuery.data?.profile || null
  const resolutions = overviewQuery.data?.resolutions || {}
  const driftByLens = overviewQuery.data?.driftByLens || {}
  const savedReports = overviewQuery.data?.reports || []
  const steering = overviewQuery.data?.steering || null
  const latestSavedJob = overviewQuery.data?.latestJob || null
  const effectiveJob = jobState || latestSavedJob || null

  // First visit: open Setup when nothing has been checked yet. People who already
  // ran checks before Setup existed keep their consent and are not interrupted.
  useEffect(() => {
    if (autoOpened.current || !overviewQuery.isSuccess) return
    autoOpened.current = true
    const hasReports = (overviewQuery.data?.reports || []).length > 0
    if (hasReports) {
      if (setupRec.consented === undefined) {
        setAge18(true)
        setFirstParty(true)
      }
      return
    }
    if (!setupRec.done) {
      setWizStep(Math.min(Number(setupRec.step) || 0, RUN_STEP - 1))
      setWizOpen(true)
    }
  }, [overviewQuery.isSuccess])

  useEffect(() => {
    if (regionTouched) return
    const savedRegion = latestSavedJob?.region
    if (REGION_IDS.includes(savedRegion)) setRegion(savedRegion)
  }, [latestSavedJob?.region, regionTouched])

  useEffect(() => {
    if (!activeJobId || !rest) return undefined
    let cancelled = false
    const timer = setInterval(async () => {
      try {
        const res = await rest(`/jobs/${encodeURIComponent(activeJobId)}`)
        if (cancelled || !res?.job) return
        setPollIssue('')
        setJobState(res.job)
        if (res.job.status === 'completed' || res.job.status === 'failed') {
          clearInterval(timer)
          setActiveJobId(null)
          await qc.invalidateQueries({ queryKey: OVERVIEW_KEY })
          if (res.job.status === 'completed') {
            setJobError('')
            setNotice('Your results are ready.')
            setSubView('readout')
          } else {
            setJobError(res.job.error || 'The check did not finish.')
          }
        }
      } catch (e) {
        if (!cancelled) setPollIssue(`Lost contact with Optic: ${e?.message || String(e)}`)
      }
    }, 1000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [activeJobId, rest, qc])

  useEffect(() => {
    if (!notice) return undefined
    const t = setTimeout(() => setNotice(''), 4200)
    return () => clearTimeout(t)
  }, [notice])

  const latestByLens = {}
  for (const r of savedReports) {
    if (
      !latestByLens[r.lens] ||
      (latestByLens[r.lens].phase === 'local' && r.phase === 'final' && r.localScanId === latestByLens[r.lens].scanId)
    ) {
      latestByLens[r.lens] = r
    }
  }
  const jobReportsByLens = effectiveJob?.reportsByLens || {}
  const jobMarkdownByLens = effectiveJob?.markdownByLens || {}
  const activeLensMeta = LENS_BY_ID[activeLensId] || LENS_TABS[0]
  const activeSavedSummary = latestByLens[activeLensId] || null
  const activeScanId =
    (jobReportsByLens[activeLensId] && jobReportsByLens[activeLensId].scanId) || (activeSavedSummary && activeSavedSummary.scanId) || null

  const reportDetailQuery = useQuery({
    queryKey: ['plugin-optic', 'report', activeScanId],
    enabled: Boolean(activeScanId && rest && (!jobReportsByLens[activeLensId] || !jobMarkdownByLens[activeLensId])),
    queryFn: async () => rest(`/reports/${encodeURIComponent(activeScanId)}`),
    retry: 1
  })

  const currentReport = jobReportsByLens[activeLensId] || reportDetailQuery.data?.report || null
  const isRunning = Boolean(activeJobId) || jobState?.status === 'running'
  const purgeReceipt = effectiveJob?.purgeReceipt || null
  const coverage = effectiveJob?.coverage || null
  const progress = Math.max(4, Number(jobState?.progress) || 6)

  // Accounts and websites Optic found but may not look up until the user says yes. The backend keeps this list.
  const possibleProfiles = overviewQuery.data?.questions || []

  const savedConfirmedHandles = (savedProfile?.accounts || [])
    .filter(a => a.status === 'confirmed')
    .map(a => ({ platform: a.platform, handle: a.handle, url: a.url, source: a.source === 'you' ? 'You' : a.source || '' }))
  const extraScopeSet = new Set(scope?.extraRoots || [])
  const roots = scope?.allowedRoots || []

  const savedWebsiteEntries = (savedProfile?.websites || []).filter(w => w && w.url)
  const linkRows = [
    ...savedConfirmedHandles.map(a => ({
      key: `a:${a.platform}:${a.handle}`,
      kind: 'account',
      platform: a.platform,
      handle: a.handle,
      site: SITE_LABELS[a.platform] || a.platform,
      value: `@${a.handle}`,
      from: sourceLabel(a.source),
      removable: true
    })),
    ...savedWebsiteEntries.map(w => ({ key: `w:${w.url}`, kind: 'website', site: 'Website', value: w.url, from: sourceLabel(w.source), removable: true })),
    ...extraEmails.map(e => ({ key: `e:${e}`, kind: 'email', site: 'Email', value: e, from: 'This session', removable: true }))
  ]

  const activeAudienceRead =
    (effectiveJob?.steeredPerspectives?.perspectives && effectiveJob.steeredPerspectives.perspectives[activeLensId]) ||
    currentReport?.steeredPerspectives?.perspective ||
    (currentReport?.steeredPerspectives?.perspectives && currentReport.steeredPerspectives.perspectives[activeLensId]) ||
    currentReport?.readout?.audienceRead ||
    null

  async function startAudit(extraSignals) {
    if (!rest) return 'Optic backend is unavailable. Restart Hermes Desktop and try again.'
    if (!age18 || !firstParty) return 'Please confirm that you are 18+ and checking only yourself.'
    setJobError('')
    setPollIssue('')
    try {
      const res = await rest('/jobs/auto', {
        method: 'POST',
        body: {
          region,
          age_18_affirmed: age18,
          first_party_consent: firstParty,
          emails: extraEmails.length ? extraEmails : undefined,
          check_breaches: Boolean(checkBreaches && extraEmails.length),
          external: runExternal,
          probe_public_urls: runExternal,
          signal_overrides: cleanSignals({ ...simSignalByLens, ...(extraSignals || {}) }),
          use_llm: runHostLlm,
          use_steering: true
        }
      })
      if (res?.job?.jobId) {
        setJobState(res.job)
        setActiveJobId(res.job.jobId)
        return ''
      }
      return 'Optic did not start the check.'
    } catch (e) {
      return e?.message || String(e)
    }
  }

  async function handleStartAudit() {
    const err = await startAudit()
    if (err) setErrorMsg(err)
  }

  async function addScopePaths(paths) {
    const added = []
    const failed = []
    if (!rest) return { added, failed: ['Optic backend is unavailable. Restart Hermes Desktop and try again.'] }
    for (const p of paths) {
      try {
        await rest('/scope', { method: 'POST', body: { action: 'add', path: p } })
        added.push(p)
      } catch (e) {
        failed.push(errText(e).replace(/(?:\/private)?\/(?:Users|home)\/[^/\s]+(?=\/)/g, '~'))
      }
    }
    if (added.length) await qc.invalidateQueries({ queryKey: OVERVIEW_KEY })
    return { added, failed }
  }

  async function removeScopePath(path) {
    if (!rest) return 'Optic backend is unavailable.'
    try {
      await rest('/scope', { method: 'POST', body: { action: 'remove', path } })
      await qc.invalidateQueries({ queryKey: OVERVIEW_KEY })
      return ''
    } catch (e) {
      return errText(e)
    }
  }

  /* Accounts and websites are saved to your Optic profile; emails stay in this session only. */
  async function addLinks({ accounts = [], websites = [], emails = [] }) {
    const added = []
    const failed = []
    if ((accounts.length || websites.length) && !rest) return { added, failed: ['Optic backend is unavailable. Restart Hermes Desktop and try again.'] }
    for (const a of accounts) {
      const name = `${SITE_LABELS[a.platform] || a.platform} @${a.handle}`
      try {
        await rest('/profile', { method: 'POST', body: { action: 'add', platform: a.platform, handle: a.handle } })
        added.push(name)
      } catch (e) {
        failed.push(`${name}: ${errText(e)}`)
      }
    }
    for (const url of websites) {
      try {
        await rest('/profile', { method: 'POST', body: { action: 'add_website', url } })
        added.push(url.replace(/^https?:\/\//, ''))
      } catch (e) {
        failed.push(`${url}: ${errText(e)}`)
      }
    }
    const newEmails = emails.filter(e => !extraEmails.includes(e))
    if (newEmails.length) {
      setExtraEmails(prev => [...prev, ...newEmails.filter(e => !prev.includes(e))])
      added.push(...newEmails)
    }
    if (accounts.length || websites.length) await qc.invalidateQueries({ queryKey: OVERVIEW_KEY })
    return { added, failed }
  }

  async function removeLink(row) {
    if (row.kind === 'email') {
      setExtraEmails(prev => prev.filter(e => e !== row.value))
      return ''
    }
    if (!rest) return 'Optic backend is unavailable.'
    try {
      if (row.kind === 'account') await rest('/profile', { method: 'POST', body: { action: 'reject', platform: row.platform, handle: row.handle } })
      else await rest('/profile', { method: 'POST', body: { action: 'remove_website', url: row.value } })
      await qc.invalidateQueries({ queryKey: OVERVIEW_KEY })
      return ''
    } catch (e) {
      return errText(e)
    }
  }

  async function addFoldersFromMenu() {
    setSubView('privacy')
    if (!pickFolder) {
      setTimeout(() => {
        const el = document.getElementById('ox-p-folder-path')
        if (el) el.focus()
      }, 0)
      return
    }
    try {
      const picked = await pickFolder()
      if (!picked) return
      const res = await addScopePaths([picked])
      if (res.failed.length) setErrorMsg(res.failed.join(' '))
      else setNotice(`Added ${baseName(picked)}.`)
    } catch (e) {
      setErrorMsg(errText(e))
    }
  }

  async function installModelWithHermes() {
    try {
      await dispatchHermesSession(
        'Optic · Install first impressions',
        'Please run `hermes optic setup` in a terminal on this machine. It installs the small on-device model Optic uses to write first impressions (a one-time download). Tell me when it has finished.'
      )
    } catch (e) {
      setErrorMsg(errText(e))
    }
  }

  async function handleSetResolution(item, status) {
    if (!rest) return
    const fkey = findingKeyFor(item)
    if (!fkey) return
    try {
      await rest('/resolutions', {
        method: 'POST',
        body: { finding_key: fkey, status, title: item?.title || item?.excerpt || '' }
      })
      await qc.invalidateQueries({ queryKey: OVERVIEW_KEY })
      setNotice(status === 'fixed' ? 'Marked done.' : status === 'ignored' ? 'Dismissed.' : 'Moved back to your list.')
    } catch (e) {
      setErrorMsg(e?.message || String(e))
    }
  }

  async function handleRunSimulation() {
    if (!rest || !currentReport || simRunning) return
    const turn = (simTurn.current += 1) // a slow answer about an older draft must not replace this one
    setSimReading('')
    setSimRunning(true)
    const draftSignal =
      simSignalByLens[activeLensId] !== undefined ? simSignalByLens[activeLensId] : currentReport.intendedSignal || ''
    const draftText = simDraftByLens[activeLensId] || ''
    const resolvedKeys = Object.values(resolutions)
      .filter(r => r && (r.status === 'fixed' || r.status === 'ignored'))
      .flatMap(r => [r.key, r.title].filter(Boolean))
    const lens = activeLensId
    const body = { lens, region, base_scan_id: currentReport.scanId, intended_signal: draftSignal, draft_text: draftText, resolved_keys: resolvedKeys }
    const show = res => res?.simulatedReport && setSimResultByLens(prev => ({ ...prev, [lens]: { ...res, forDraft: draftText, forGoal: draftSignal } }))
    try {
      show(await rest('/simulate', { method: 'POST', body: { ...body, use_steering: false } }))
    } catch (e) {
      setErrorMsg(e?.message || String(e))
      setSimRunning(false)
      return
    }
    setSimRunning(false)
    if (!steering?.available) return
    // The result above is complete. The local model can need a minute to load, longer than Hermes lets a request
    // wait by default, so its impressions are added when they arrive and left out if they don't.
    setSimReading(lens)
    try {
      const res = await rest('/simulate', { method: 'POST', body: { ...body, use_steering: true }, timeoutMs: 250000 }) // just over the model's own limit
      if (simTurn.current === turn) show(res)
    } catch {
      /* the first result stands */
    } finally {
      if (simTurn.current === turn) setSimReading('')
    }
  }

  function dispatch(title, prompt) {
    dispatchHermesSession(title, prompt).catch(e => setErrorMsg(e?.message || String(e)))
  }

  function handleDispatchFindingToHermes(item, sourcePlatform) {
    const title = item?.title || item?.excerpt || 'Footprint item'
    const detail = item?.why || item?.fix || item?.rationale || item?.inferenceNote || ''
    const toolLens = activeLensId === 'shadow' ? 'privacy' : activeLensId
    dispatch(
      `Optic · ${String(title).slice(0, 48)}`,
      `Help me fix this item from my Optic check (lens=${toolLens}${sourcePlatform ? `, source=${sourcePlatform}` : ''}):\n\n` +
        `What showed up: ${title}\n` +
        (detail ? `Context: ${detail}\n\n` : '\n') +
        `Check any relevant local files or draft the exact wording I should paste, and walk me through it simply.`
    )
  }

  async function answerProfile(platform, target, mine) {
    if (!rest) return
    const handle = String(target || '').replace(/^@/, '')
    const key = `${platform}:${handle}`.toLowerCase()
    try {
      await rest('/profile', { method: 'POST', body: { action: mine ? 'confirm' : 'reject', platform, handle } })
      setAnswered(prev => ({ ...prev, [key]: mine ? 'yes' : 'no' }))
      await qc.invalidateQueries({ queryKey: OVERVIEW_KEY })
      const what = platform === 'website' ? handle : `@${handle} (${SITE_LABELS[platform] || platform})`
      setNotice(mine ? `Added ${what}. Run the check again to include it.` : `Noted. Optic won't ask about ${what} again.`)
    } catch (e) {
      setErrorMsg(e?.message || String(e))
    }
  }

  async function handleWipe() {
    setDialog(null)
    if (!rest) return
    try {
      await rest('/wipe', { method: 'POST', body: {} })
      setJobState(null)
      setActiveJobId(null)
      setSimResultByLens({})
      await qc.invalidateQueries({ queryKey: OVERVIEW_KEY })
      setNotice('Saved data erased.')
    } catch (e) {
      setErrorMsg(e?.message || String(e))
    }
  }

  async function copyToClipboard(text, label) {
    try {
      const copied = ctx?.os ? await ctx.os.writeClipboard(String(text)) : false
      if (!copied) await navigator.clipboard.writeText(text)
      setNotice(`Copied ${label}.`)
    } catch {
      setErrorMsg(`Could not copy ${label}.`)
    }
  }

  function chooseLens(id) {
    setActiveLensId(id)
    saveSetup({ lens: id })
  }
  function chooseRegion(id) {
    setRegionTouched(true)
    setRegion(id)
    saveSetup({ region: id })
  }
  function toggleExternal(v) {
    setRunExternal(v)
    saveSetup({ runExternal: v })
  }
  function toggleHostLlm(v) {
    setRunHostLlm(v)
    saveSetup({ runHostLlm: v })
  }
  function setConsent(which, v) {
    const a = which === 'age' ? v : age18
    const f = which === 'self' ? v : firstParty
    if (which === 'age') setAge18(v)
    else setFirstParty(v)
    saveSetup({ consented: Boolean(a && f) })
  }

  function openSetup() {
    const rec = loadSetup()
    setWizError('')
    setWizStarted(false)
    setWizStep(rec.done ? 0 : Math.min(Number(rec.step) || 0, RUN_STEP - 1))
    setWizOpen(true)
  }
  function goSetupStep(n) {
    setWizStep(n)
    if (n < RUN_STEP) saveSetup({ step: n })
  }
  async function runFromSetup() {
    setWizError('')
    setWizStarted(true)
    setWizStep(RUN_STEP)
    saveSetup({ consented: true, lens: activeLensId, region, runExternal, runHostLlm, step: RUN_STEP - 1 })
    const goal = setupGoal.trim()
    if (goal) setSimSignalByLens(prev => ({ ...prev, [activeLensId]: goal }))
    const err = await startAudit(goal ? { [activeLensId]: goal } : undefined)
    if (err) setWizError(err)
  }
  function finishSetup() {
    saveSetup({ done: true, step: 0, consented: true, lens: activeLensId, region, runExternal, runHostLlm })
    setWizOpen(false)
    setWizStarted(false)
    setSubView('readout')
  }
  function quitSetup() {
    saveSetup({ step: Math.min(wizStep, RUN_STEP - 1) })
    setDialog(null)
    setWizOpen(false)
  }

  const wizRunState = wizError
    ? 'failed'
    : !wizStarted
      ? 'idle'
      : jobState?.status === 'failed'
        ? 'failed'
        : jobState?.status === 'completed' && !activeJobId
          ? 'done'
          : 'running'

  const queryErrorText = overviewQuery.isError ? overviewQuery.error?.message || 'Check that Hermes Desktop is running.' : ''

  /* Fix list: prefer readout.fixFirst, then non-safe evidence cards. A card whose id
     shares its stem with a fix item (ev-X / fix-X) repeats that fix, so it is folded in. */
  const ro = currentReport?.readout || {}
  const stemOf = (id, prefix) => String(id || '').replace(prefix, '')
  const cardByStem = {}
  for (const card of currentReport?.evidenceCards || []) cardByStem[stemOf(card.id, /^ev-/)] = card
  const fixStems = new Set()
  const rawFixItems = []
  const seenFixTitles = new Set()
  /* Older reports can repeat an id (one git-history scan per repo used the same prefix).
     Rows are keyed and marked done by id, so make each one unique. */
  const seenFixIds = new Set()
  const uniqueId = id => {
    let out = id
    for (let n = 2; seenFixIds.has(out); n++) out = `${id}~${n}`
    seenFixIds.add(out)
    return out
  }
  for (const fx of ro.fixFirst || []) {
    const k = String(fx.title || '').trim().toLowerCase()
    if (!k || seenFixTitles.has(k)) continue
    seenFixTitles.add(k)
    const stem = stemOf(fx.id, /^fix-/)
    if (stem) fixStems.add(stem)
    rawFixItems.push({
      id: uniqueId(fx.id || k),
      title: fx.title,
      why: fx.why || '',
      how: fx.fix || '',
      platform: fx.platform || fx.where || (cardByStem[stem] && cardByStem[stem].platform) || '',
      priority: fx.priority || 'medium'
    })
  }
  /* The consistency scan reports a date or title mismatch under its own id; when a fix
     already names the same employer it is the same problem. */
  const repeatsFix = card => {
    if (!/mismatch/i.test(String(card.verdict || ''))) return false
    const subject = (String(card.excerpt || '').match(/'([^']+)'/) || [])[1] || ''
    const org = subject.split(/\s+at\s+/i).pop().trim().toLowerCase()
    return org.length > 2 && rawFixItems.some(f => String(f.title || '').toLowerCase().includes(org))
  }
  for (const card of currentReport?.evidenceCards || []) {
    if (card.verdict === 'Keep / Safe') continue
    if (fixStems.has(stemOf(card.id, /^ev-/))) continue
    if (repeatsFix(card)) continue
    const k = String(card.excerpt || '').trim().toLowerCase()
    if (!k || seenFixTitles.has(k)) continue
    seenFixTitles.add(k)
    rawFixItems.push({
      id: uniqueId(card.id || k),
      title: card.excerpt,
      why: card.inferenceNote || '',
      how: '',
      platform: card.platform || '',
      priority: card.verdict === 'Escalate to Licensed Professional' ? 'high' : 'medium'
    })
  }
  const activeFixItems = rawFixItems.filter(item => {
    const st = resolutions[findingKeyFor(item)]?.status
    return st !== 'fixed' && st !== 'ignored'
  })
  const completedFixItems = rawFixItems.filter(item => {
    const st = resolutions[findingKeyFor(item)]?.status
    return st === 'fixed' || st === 'ignored'
  })
  const canRun = Boolean(rest) && age18 && firstParty && !isRunning

  /* "Copy results as text" copies what the Results page shows now, without items marked done. */
  function readoutText() {
    if (!currentReport) return ''
    const out = [`# Optic results: ${activeLensMeta.label}`, '', liveHeadline(currentReport.inferredSummary, activeFixItems, completedFixItems.length)]
    if ((ro.knownFor || []).length) out.push('', `Comes across strongest in: ${ro.knownFor.slice(0, 4).join(', ')}.`)
    if (currentReport.intendedSignal) out.push(`Goal: ${currentReport.intendedSignal}`)
    out.push('', '## What to fix first')
    if (activeFixItems.length) {
      activeFixItems.forEach((f, i) => {
        out.push(`${i + 1}. ${f.title}`)
        if (f.why) out.push(`   ${f.why}`)
        if (f.how) out.push(`   Next step: ${f.how}`)
      })
    } else out.push(completedFixItems.length ? 'Everything on your list is done.' : 'Nothing urgent.')
    const section = (title, lines) => {
      if (lines.length) out.push('', `## ${title}`, ...lines)
    }
    const reads = activeAudienceRead || {}
    section(
      activeLensMeta.readHeading,
      reads.generous || reads.skeptical
        ? [reads.generous ? `- On a good day: ${reads.generous}` : '', reads.skeptical ? `- On a sceptical day: ${reads.skeptical}` : ''].filter(Boolean)
        : reads.text ? [reads.text] : []
    )
    section('What already works', (ro.working || []).map(w => `- ${w}`))
    section('Easy ways to strengthen your story', (currentReport.signalUpgrades || []).map(u => `- ${String(u.title || '').replace(/\.$/, '')}. ${u.rationale || ''}`.trim()))
    section('How someone could connect the dots', (ro.connectable || []).map(c => `- ${(c.steps || []).join(' → ')}`))
    section('Accounts for your 5-year checklist', (ro.accountsToList || []).map(a => `- ${a.platform}: ${a.handle}`))
    section('Couldn’t check', (ro.unchecked || []).map(u => `- ${u}`))
    return out.join('\n') + '\n'
  }

  /* ── Pieces ── */
  const consentMissing = !age18 || !firstParty
  const fixAll = () => openRepairChatInHermes(currentReport, activeFixItems, completedFixItems).catch(e => setErrorMsg(e?.message || String(e)))

  function fixActions(item, primary) {
    return h(
      'div',
      { className: 'ox-row' },
      h(Btn, { small: true, primary, onClick: () => handleDispatchFindingToHermes(item, item.platform) }, 'Fix with Hermes'),
      h(Btn, { small: true, onClick: () => handleSetResolution(item, 'fixed') }, 'Mark done'),
      h(Btn, { small: true, onClick: () => handleSetResolution(item, 'ignored') }, 'Dismiss')
    )
  }

  function renderEmpty() {
    return h(
      'div',
      { className: 'ox-empty' },
      h(Iris, { size: 120, value: 0 }),
      h(
        'div',
        { className: 'ox-stack' },
        h('h1', null, `See how you look to ${{ career: 'a recruiter', founder: 'an investor', visa: 'a visa reviewer', shadow: 'a stranger' }[activeLensId]}`),
        h('p', { className: 'ox-dim ox-prose' }, 'Run a check and Optic shows how you come across, and what to fix first.'),
        consentMissing
          ? h(
              Alert,
              { kind: 'warn', action: h(Btn, { small: true, onClick: () => setSubView('privacy') }, 'Open Privacy') },
              'Tick both consent boxes under Privacy before your first check.'
            )
          : null,
        h(
          'div',
          { className: 'ox-row' },
          h(Btn, { primary: true, disabled: !canRun, onClick: handleStartAudit }, runExternal ? 'Run check' : 'Run offline check'),
          h(Btn, { onClick: openSetup }, 'Go through setup')
        )
      )
    )
  }

  /* What stands in for a page while its report is missing: loading, unreachable, or never run. */
  function renderNoReport() {
    if (reportDetailQuery.isError) {
      return h(
        Alert,
        { kind: 'error', action: h(Btn, { small: true, onClick: () => reportDetailQuery.refetch() }, 'Try again') },
        `Couldn’t open your saved results: ${errText(reportDetailQuery.error)}`
      )
    }
    if (overviewQuery.isLoading || reportDetailQuery.isLoading) return h(Skeleton)
    return isRunning || queryErrorText ? null : renderEmpty()
  }

  function renderReadout() {
    const top = [
      queryErrorText
        ? h(
            Alert,
            { key: 'qerr', kind: 'error', action: h(Btn, { small: true, onClick: () => overviewQuery.refetch() }, 'Try again') },
            `Can’t reach Optic: ${queryErrorText}`
          )
        : null,
      isRunning
        ? h(RunView, { key: 'run', value: progress, now: latestTraceLine(jobState), phaseStates: jobState?.phaseStates, runExternal })
        : null,
      isRunning && pollIssue ? h(Alert, { key: 'poll', kind: 'warn' }, pollIssue) : null,
      jobError && !isRunning ? h(Alert, { key: 'jerr', kind: 'error' }, `The last check didn’t finish: ${jobError}`) : null
    ].filter(Boolean)
    if (!currentReport) return [...top, renderNoReport()]

    const drift = driftByLens[activeLensId]
    const newCount = ((drift && drift.newFindings) || []).length
    const resolvedCount = ((drift && drift.resolvedFindings) || []).length
    const reads = activeAudienceRead
    const hasReads = reads && (reads.generous || reads.skeptical || reads.text)
    const [first, ...rest_] = activeFixItems
    const when = formatWhen(currentReport.generatedAt)
    const verdict = liveHeadline(currentReport.inferredSummary, activeFixItems, completedFixItems.length) || ''
    const caveat = (verdict.match(/ (?:\(Only your local files were checked\.\)|Couldn't check .+)$/) || [''])[0]

    const left = [
      rest_.length
        ? h(
            Section,
            { title: `Then fix (${rest_.length})`, right: h(Btn, { small: true, onClick: fixAll }, 'Fix them all with Hermes') },
            h(
              'ul',
              { className: 'ox-fixes' },
              rest_.map(item => {
                const open = openFixId === item.id
                return h(
                  'li',
                  { key: item.id },
                  h(
                    'button',
                    { type: 'button', className: 'ox-fix-btn', 'aria-expanded': open, onClick: () => setOpenFixId(open ? null : item.id) },
                    item.priority === 'high' ? h(Icon, { name: 'warn', className: 'is-error' }) : h(Icon, { name: 'dot', className: 'is-warn' }),
                    h(
                      'span',
                      null,
                      h('span', { className: 'ox-fix-title' }, item.title),
                      h('span', { className: 'ox-dim' }, [item.priority === 'high' ? 'Important' : 'Worth a look', item.platform].filter(Boolean).join(' · '))
                    ),
                    h(Icon, { name: 'chevron' })
                  ),
                  open
                    ? h(
                        'div',
                        { className: 'ox-fix-body' },
                        item.why ? h('p', { className: 'ox-prose' }, item.why) : null,
                        item.how ? h('p', { className: 'ox-prose' }, h('b', null, 'Next step: '), item.how) : null,
                        fixActions(item, true)
                      )
                    : null
                )
              })
            )
          )
        : null,
      completedFixItems.length
        ? h(
            Section,
            {
              title: `Done (${completedFixItems.length})`,
              right: h(Btn, { small: true, quiet: true, expanded: showResolved, onClick: () => setShowResolved(v => !v) }, showResolved ? 'Hide' : 'Show')
            },
            showResolved
              ? h(
                  'ul',
                  { className: 'ox-rows' },
                  completedFixItems.map(item =>
                    h(
                      'li',
                      { key: item.id },
                      h('span', { className: 'ox-break' }, item.title),
                      h(Btn, { small: true, quiet: true, label: `Move back: ${item.title}`, onClick: () => handleSetResolution(item, 'open') }, 'Undo')
                    )
                  )
                )
              : null
          )
        : null,
      (currentReport.signalUpgrades || []).length > 0
        ? h(
            Section,
            { title: 'Easy ways to strengthen your story' },
            ...currentReport.signalUpgrades.map(item =>
              h(
                'div',
                { key: item.id, className: 'ox-stack ox-tight' },
                h('h3', { className: 'ox-break' }, item.title),
                h('p', { className: 'ox-dim ox-prose' }, item.rationale),
                item.suggestedRewrite
                  ? h(
                      'div',
                      { className: 'ox-quote', style: { marginTop: 8 } },
                      h('p', { className: 'ox-break' }, item.suggestedRewrite),
                      h(Btn, { small: true, onClick: () => copyToClipboard(item.suggestedRewrite, 'draft wording') }, 'Copy wording')
                    )
                  : null
              )
            )
          )
        : null
    ].filter(Boolean)
    const right = [
      possibleProfiles.length > 0
        ? h(
            Section,
            { title: 'Are any of these yours?' },
            h('p', { className: 'ox-dim' }, 'Optic only looks up the ones you say yes to.'),
            h(ProfileQuestions, { items: possibleProfiles, answered, onAnswer: answerProfile })
          )
        : null,
      (ro.working || []).length > 0
        ? h(
            Section,
            { title: 'What already works' },
            h('ul', { className: 'ox-ticks' }, ro.working.map((w, i) => h('li', { key: i, className: 'is-good' }, h(Icon, { name: 'check' }), h('span', null, w))))
          )
        : null,
      (ro.connectable || []).length > 0
        ? h(
            Section,
            { title: 'How someone could connect the dots' },
            ...ro.connectable.map((c, i) =>
              h(
                'p',
                { key: i, className: 'ox-chain' },
                (c.steps || []).flatMap((s, j) => [j ? h(Icon, { key: `a${j}`, name: 'arrow', size: 16 }) : null, h('span', { key: j, className: 'ox-break' }, s)])
              )
            )
          )
        : null,
      (ro.accountsToList || []).length > 0
        ? h(
            Section,
            {
              title: 'Accounts for your 5-year checklist',
              right: h(
                Btn,
                { small: true, onClick: () => copyToClipboard(ro.accountsToList.map(a => `${a.platform}: ${a.handle}`).join('\n'), 'account list') },
                'Copy list'
              )
            },
            h('p', { className: 'ox-dim' }, 'DS-160 asks for every handle you used in the last 5 years. Check this list is complete.'),
            h(
              'ul',
              { className: 'ox-rows' },
              ro.accountsToList.map((a, i) => h('li', { key: i }, h('span', { className: 'ox-break' }, a.handle), h('span', { className: 'ox-dim' }, a.platform)))
            )
          )
        : null,
      (ro.unchecked || []).length > 0
        ? h(
            Section,
            { title: 'Couldn’t check' },
            h('ul', { className: 'ox-ticks' }, ro.unchecked.map((u, i) => h('li', { key: i }, h(Icon, { name: 'minus' }), h('span', null, u))))
          )
        : null,
      ro.remediation ? h(RemediationPanel, { remediation: ro.remediation, lens: activeLensId, onDispatchPrompt: dispatch }) : null
    ].filter(Boolean)
    // Never leave one side empty.
    if (!left.length && right.length > 1) left.push(right.shift())

    return [
      ...top,
      h(
        'header',
        { key: 'verdict', className: 'ox-verdict' },
        h('p', { className: 'ox-who' }, `To ${{ career: 'a recruiter', founder: 'an investor or client', visa: 'a visa reviewer', shadow: 'anyone online' }[activeLensId]}`),
        // The first fix has its own panel right below, so the headline leaves it out.
        h('h1', null, verdict.slice(0, verdict.length - caveat.length).replace(/ Start with: .+\.$/, '')),
        caveat ? h('p', { className: 'ox-dim' }, caveat.trim().replace(/^\(|\)$/g, '')) : null,
        ro.knownFor && ro.knownFor.length ? h('p', { className: 'ox-prose' }, `Comes across strongest in ${ro.knownFor.slice(0, 4).join(', ')}.`) : null,
        h(
          'div',
          { className: 'ox-goal' },
          h('span', { className: 'ox-dim' }, 'Your goal:'),
          h('span', { className: 'ox-break' }, currentReport.intendedSignal || 'not set'),
          h(Btn, { small: true, quiet: true, label: 'Change your goal', onClick: () => setSubView('simulator') }, 'Change')
        ),
        h(
          'div',
          { className: 'ox-meta' },
          when ? h('span', null, `Checked ${when}`) : null,
          h('span', null, stayedOffline(currentReport) ? 'Offline only' : 'Offline and public web'),
          h('span', null, `${activeFixItems.length} to fix, ${completedFixItems.length} done`),
          resolvedCount ? h('span', null, `${resolvedCount} resolved since last check`) : null,
          newCount ? h('span', null, `${newCount} new since last check`) : null
        )
      ),
      h(
        'div',
        { key: 'answer', className: 'ox-answer' },
        hasReads
          ? h(Reads, { reads })
          : h(
              'div',
              { className: 'ox-read is-note' },
              h('h2', null, activeLensMeta.readHeading),
              steering && !steering.available
                ? [
                    h('p', { key: 'p' }, 'First impressions need a small model on this computer. It’s a one-time download.'),
                    h(
                      'div',
                      { key: 'b', className: 'ox-row' },
                      h(Btn, { small: true, onClick: installModelWithHermes }, 'Install with Hermes'),
                      h(Btn, { small: true, onClick: () => copyToClipboard('hermes optic setup', 'setup command') }, 'Copy command')
                    )
                  ]
                : h(
                    'p',
                    null,
                    (ro.fixFirst || []).length || (ro.working || []).length
                      ? 'No first impressions in this check. Run it again to get them.'
                      : 'There wasn’t enough here to form an impression. Add a resume, a LinkedIn export or an account, then run it again.'
                  )
            ),
        h(
          'section',
          { className: 'ox-first', 'aria-label': 'Fix first' },
          first
            ? [
                h('h2', { key: 't', className: 'ox-break' }, `Fix first: ${lowerFirst(first.title)}`),
                first.why ? h('p', { key: 'w', className: 'ox-break' }, first.why) : null,
                first.how ? h('p', { key: 'h', className: 'ox-break' }, h('b', null, 'Next step: '), first.how) : null,
                h('div', { key: 'a' }, fixActions(first, true))
              ]
            : [
                h('h2', { key: 't' }, completedFixItems.length ? 'Everything on your list is done' : 'Nothing urgent to fix'),
                h('p', { key: 'p' }, completedFixItems.length ? 'Run the check again to see how you look now.' : 'Optic found nothing that needs attention.')
              ]
        )
      ),
      left.length || right.length
        ? h(
            'div',
            { key: 'cols', className: right.length && left.length ? 'ox-cols' : 'ox-stack' },
            left.length ? h('div', { className: 'ox-col' }, ...left) : null,
            right.length ? h('div', { className: 'ox-col' }, ...right) : null
          )
        : null,
      h('div', { key: 'copy' }, h(Btn, { onClick: () => copyToClipboard(readoutText(), 'results') }, 'Copy results as text'))
    ]
  }

  function renderSimulator() {
    if (!currentReport) return renderNoReport() || h('p', { className: 'ox-dim' }, 'You can test a draft once your first check is done.')
    const simVal = simSignalByLens[activeLensId] !== undefined ? simSignalByLens[activeLensId] : currentReport.intendedSignal || ''
    const draftVal = simDraftByLens[activeLensId] || ''
    const simRes = simResultByLens[activeLensId] || null
    const check = simRes?.draftCheck || null
    const modelRead = simRes?.audienceRead && (simRes.audienceRead.generous || simRes.audienceRead.skeptical) ? simRes.audienceRead : null
    const reads = modelRead || check?.reads || null
    const stale = Boolean(simRes) && (simRes.forDraft !== draftVal || simRes.forGoal !== simVal)
    const flagged = (check?.checks || []).filter(c => c.level === 'bad' || c.level === 'warn').map(c => `- ${c.text}`)
    const toolLens = activeLensId === 'shadow' ? 'privacy' : activeLensId
    const polishPrompt = [
      `Help me rewrite this draft so it reads well to ${LENS_BY_ID[activeLensId]?.who?.toLowerCase() || 'readers'} and matches my real work.`,
      `Goal: ${simVal || '(not set)'}`,
      `Draft:\n${draftVal}`,
      flagged.length ? `Optic flagged:\n${flagged.join('\n')}` : '',
      `Check what my files back up with optic_report(lens="${toolLens}"), then give me a headline under 160 characters and a short bio.`
    ]
      .filter(Boolean)
      .join('\n\n')
    const MARK = { good: ['check', 'is-good'], warn: ['warn', 'is-warn'], bad: ['error', 'is-error'] }
    return [
      h('header', { key: 'h', className: 'ox-verdict' }, h('h1', null, 'Test a draft before you post it'), h('p', { className: 'ox-dim' }, `Read as ${activeLensMeta.who.toLowerCase()} would.`)),
      h(
        'div',
        { key: 'f', className: 'ox-stack', style: { gap: 18, maxWidth: 720 } },
        h(
          'div',
          { className: 'ox-field' },
          h('label', { htmlFor: 'ox-sim-goal' }, 'How do you want to come across?'),
          h('input', {
            id: 'ox-sim-goal',
            className: 'ox-input',
            value: simVal,
            onChange: e => setSimSignalByLens(prev => ({ ...prev, [activeLensId]: e.target.value })),
            placeholder: activeLensMeta.goalHint
          })
        ),
        h(
          'div',
          { className: 'ox-field' },
          h('label', { htmlFor: 'ox-sim-draft' }, 'Your draft'),
          h('textarea', {
            id: 'ox-sim-draft',
            className: 'ox-textarea',
            rows: 5,
            value: draftVal,
            onChange: e => setSimDraftByLens(prev => ({ ...prev, [activeLensId]: e.target.value })),
            onKeyDown: e => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && draftVal.trim()) handleRunSimulation()
            },
            placeholder: 'Paste a headline, bio or summary'
          })
        ),
        h(
          'div',
          { className: 'ox-row' },
          h(Btn, { primary: true, disabled: simRunning || !draftVal.trim(), onClick: handleRunSimulation, keys: 'Control+Enter Meta+Enter' }, simRunning ? 'Checking draft…' : 'Check draft'),
          draftVal.trim() ? h(Btn, { onClick: () => dispatch(`Optic · Polish ${activeLensMeta.label} draft`, polishPrompt) }, 'Polish with Hermes') : null
        )
      ),
      check
        ? h(
            'div',
            { key: 'r', 'aria-live': 'polite' },
            h(
              Section,
              { title: 'Result' },
              stale ? h(Alert, { kind: 'warn' }, 'You’ve changed the draft or goal since this result. Check it again.') : null,
              h('p', { className: 'ox-lede' }, check.headline),
              simReading === activeLensId ? h('p', { className: 'ox-dim' }, 'Writing first impressions on this computer. The first time can take a minute.') : null,
              reads && (reads.generous || reads.skeptical) ? h('div', { className: 'ox-answer' }, h(Reads, { reads, level: 'h3' })) : null,
              (check.checks || []).length
                ? h(
                    'ul',
                    { className: 'ox-ticks' },
                    check.checks.map((c, i) => {
                      const [name, cls] = MARK[c.level] || ['info', '']
                      return h('li', { key: i }, h(Icon, { name, className: cls }), h('span', null, c.text))
                    })
                  )
                : null
            )
          )
        : null
    ]
  }

  function renderMap() {
    const hasMap = (currentReport?.footprintSketch?.nodes || []).length > 0
    if (!currentReport) return renderNoReport() || h('p', { className: 'ox-dim' }, 'The map appears once your first check is done.')
    return [
      h(
        'header',
        { key: 'h', className: 'ox-verdict' },
        h('h1', null, 'How your accounts and work connect'),
        h('p', { className: 'ox-dim' }, hasMap ? 'Select an item to see what it links to.' : 'This check found nothing to connect yet. Add an account or folder under Privacy, then run it again.')
      ),
      hasMap
        ? h(FootprintMap, {
            key: 'm',
            sketch: currentReport.footprintSketch,
            onDispatchPrompt: dispatch,
            doneTitles: new Set(completedFixItems.map(i => String(i.title || '').trim().toLowerCase()))
          })
        : null
    ]
  }

  function renderPrivacy() {
    return [
      h('header', { key: 'h', className: 'ox-verdict' }, h('h1', null, 'What Optic may read and look up')),
      h(
        'div',
        { key: 'c', className: 'ox-cols' },
        h(
          'div',
          { className: 'ox-col' },
          h(
            Section,
            { title: 'Your accounts and links' },
            h(AccountsEditor, {
              idPrefix: 'ox-p',
              rows: linkRows,
              onAdd: addLinks,
              onRemove: removeLink,
              hasEmail: extraEmails.length > 0,
              checkBreaches,
              setCheckBreaches,
              footer: coverage
                ? h('p', { className: 'ox-dim' }, `Last check: ${coverage.ok} answered, ${coverage.notFound} not found, ${coverage.unavailable} unavailable.`)
                : null
            })
          ),
          h(
            Section,
            { title: 'Folders read offline' },
            h('p', { className: 'ox-dim' }, 'Add folders with your resume, LinkedIn export or social archives.'),
            h(FoldersEditor, { idPrefix: 'ox-p', roots, extraSet: extraScopeSet, onAddPaths: addScopePaths, onRemove: removeScopePath, pickFolder })
          )
        ),
        h(
          'div',
          { className: 'ox-col' },
          h(
            Section,
            { title: 'Consent' },
            h(
              'div',
              null,
              h(Check, { checked: age18, onChange: v => setConsent('age', v), label: 'I am 18 or older' }),
              h(Check, { checked: firstParty, onChange: v => setConsent('self', v), label: 'I am checking only myself' })
            ),
            consentMissing ? h(Alert, { kind: 'warn' }, 'Tick both to run a check.') : null
          ),
          h(
            Section,
            { title: 'How checks run' },
            h(
              'div',
              null,
              h(Check, { checked: runExternal, onChange: toggleExternal, label: 'Check public sources' }),
              h(Check, { checked: runHostLlm, onChange: toggleHostLlm, label: 'Let Hermes polish the wording' })
            ),
            h('div', { className: 'ox-field' }, h('label', { htmlFor: 'ox-p-region' }, 'Where is your reader?'), h(Select, { id: 'ox-p-region', value: region, onChange: chooseRegion, options: REGIONS }))
          ),
          h(
            Section,
            { title: 'Privacy receipt' },
            purgeReceipt
              ? h(
                  Alert,
                  { kind: purgeReceipt.verified ? 'good' : 'info' },
                  purgeReceipt.verified ? 'Working copies erased.' : 'Clean-up ran.',
                  ' ',
                  h('span', { className: 'ox-dim' }, [purgeReceipt.keyDestroyed ? 'Key destroyed' : '', formatWhen(purgeReceipt.purgedAt)].filter(Boolean).join(', '))
                )
              : h('p', { className: 'ox-dim' }, 'Appears after your first check.')
          ),
          h(
            Section,
            { title: 'Saved data' },
            h(
              'div',
              { className: 'ox-row' },
              h(Btn, { disabled: isRunning, onClick: openSetup }, 'Go through setup again'),
              h(Btn, { danger: true, disabled: isRunning, onClick: () => setDialog('wipe') }, 'Erase saved data…')
            )
          )
        )
      )
    ]
  }

  const menuItems = [
    { label: 'Fix everything with Hermes', disabled: !currentReport, onSelect: fixAll },
    { label: 'Copy results as text', disabled: !currentReport, onSelect: () => copyToClipboard(readoutText(), 'results') },
    { label: 'Add a folder…', onSelect: addFoldersFromMenu },
    ...(steering && !steering.available ? [{ label: 'Install first impressions…', onSelect: installModelWithHermes }] : []),
    '-',
    { label: 'Check public sources', checkbox: true, checked: runExternal, onSelect: () => toggleExternal(!runExternal) },
    { header: 'Where your reader is' },
    ...REGIONS.map(([id, label]) => ({ label, radio: true, checked: region === id, onSelect: () => chooseRegion(id) })),
    '-',
    { label: 'Go through setup', disabled: isRunning, onSelect: openSetup },
    { label: 'Erase saved data…', disabled: isRunning, onSelect: () => setDialog('wipe') },
    { label: 'About Optic', onSelect: () => setDialog('about') }
  ]

  const wizard = wizOpen
    ? h(SetupWizard, {
        s: {
          step: wizStep,
          setStep: goSetupStep,
          runState: wizRunState,
          runError: wizError || jobError,
          progress,
          phaseStates: jobState?.phaseStates,
          nowLine: latestTraceLine(jobState),
          summary: currentReport?.inferredSummary || '',
          fixCount: activeFixItems.length,
          lens: activeLensId,
          lensPicked,
          pickLens: id => {
            setLensPicked(true)
            chooseLens(id)
          },
          goal: setupGoal,
          setGoal: setSetupGoal,
          age18,
          firstParty,
          setAge18: v => setConsent('age', v),
          setFirstParty: v => setConsent('self', v),
          candidates: possibleProfiles,
          answered,
          answerProfile,
          linkRows,
          addLinks,
          removeLink,
          hasEmail: extraEmails.length > 0,
          checkBreaches,
          setCheckBreaches,
          scope,
          roots,
          extraScopeSet,
          pickFolder,
          addFolders: addScopePaths,
          onRemoveFolder: removeScopePath,
          goalSuggestion: lensPicked ? scope?.inferredSignals?.[activeLensId] || '' : '',
          runExternal,
          setRunExternal: toggleExternal,
          region,
          setRegion: chooseRegion,
          runHostLlm,
          setRunHostLlm: toggleHostLlm,
          steeringReady: Boolean(steering && steering.available),
          copy: copyToClipboard,
          canRun: Boolean(rest) && age18 && firstParty,
          onRun: runFromSetup,
          onFinish: finishSetup,
          onCancel: () => setDialog('quitSetup')
        }
      })
    : null

  const body = { readout: renderReadout, simulator: renderSimulator, map: renderMap, privacy: renderPrivacy }[subView] || renderReadout
  const runLabel = isRunning
    ? h('span', null, h('span', { className: 'ox-long' }, 'Checking '), `${Math.round(progress)}%`)
    : h('span', null, 'Run ', runExternal ? null : h('span', { className: 'ox-long' }, 'offline '), 'check')

  return h(
    'div',
    { id: 'optic-ox' },
    h('style', null, OX_FONT + OX_CSS),
    h(
      'div',
      { className: 'ox-root' },
      wizard ||
        h(
          'div',
          { className: 'ox-app' },
          h('div', { className: 'ox-brand' }, h(Iris, { size: 24 }), h('span', null, 'Optic')),
          h(
            'nav',
            { className: 'ox-nav', 'aria-label': 'Optic' },
            VIEWS.map(([id, label, short]) =>
              h(
                'button',
                { key: id, type: 'button', className: 'ox-nav-btn', 'aria-label': label, 'aria-current': subView === id ? 'page' : undefined, onClick: () => setSubView(id) },
                h(Icon, { name: { readout: 'results', simulator: 'draft', map: 'map', privacy: 'privacy' }[id] }),
                short ? [h('span', { key: 'l', className: 'ox-long' }, label), h('span', { key: 's', className: 'ox-short' }, short)] : label
              )
            )
          ),
          h(
            'div',
            { className: 'ox-actions' },
            h(
              'label',
              { className: 'ox-reader' },
              h('span', null, 'Reader'),
              h(Select, { value: activeLensId, onChange: chooseLens, options: LENS_TABS.map(t => [t.id, t.label]), label: 'Reader' })
            ),
            h(Btn, { primary: true, disabled: !canRun, onClick: handleStartAudit, title: consentMissing ? 'Tick both consent boxes under Privacy first' : undefined }, runLabel),
            h(Menu, { items: menuItems })
          ),
          h('main', { className: 'ox-main', ref: mainRef, tabIndex: -1 }, h('div', { className: 'ox-page' }, ...kids(body()).filter(Boolean)))
        ),
      h(Toasts, { notice, error: errorMsg, onDismiss: () => setErrorMsg('') }),
      dialog === 'wipe'
        ? h(
            Dialog,
            {
              title: 'Erase all saved Optic data?',
              onClose: () => setDialog(null),
              buttons: [
                { label: 'Cancel', first: true, onClick: () => setDialog(null) }, // Enter cancels; erasing takes a deliberate click
                { label: 'Erase everything', danger: true, onClick: handleWipe }
              ]
            },
            'Your results, accounts and history will be deleted. This can’t be undone.'
          )
        : null,
      dialog === 'quitSetup'
        ? h(
            Dialog,
            {
              title: 'Leave setup?',
              onClose: () => setDialog(null),
              buttons: [
                { label: 'Leave', onClick: quitSetup },
                { label: 'Keep going', first: true, primary: true, onClick: () => setDialog(null) }
              ]
            },
            'Your answers are kept, and you can carry on later.'
          )
        : null,
      dialog === 'about'
        ? h(
            Dialog,
            {
              title: overviewQuery.data?.version ? `Optic ${overviewQuery.data.version}` : 'Optic',
              onClose: () => setDialog(null),
              buttons: [{ label: 'Close', first: true, primary: true, onClick: () => setDialog(null) }]
            },
            'Shows how you look to recruiters, investors, visa reviewers and strangers.'
          )
        : null
    )
  )
}

export default {
  id: 'optic',
  name: 'Optic',
  description: 'See how your digital footprint reads to recruiters, investors, visa reviewers, and strangers.',
  defaultEnabled: true,
  register(ctx) {
    ctx.register({
      id: 'page',
      area: ROUTES_AREA,
      data: { path: '/optic' },
      render: () => jsx(OpticApp, { ctx })
    })
    ctx.register({
      id: 'navigation',
      area: SIDEBAR_NAV_AREA,
      data: { path: '/optic', label: 'Optic', codicon: 'eye' }
    })
    ctx.register({
      id: 'open',
      area: PALETTE_AREA,
      data: {
        id: 'optic.open',
        label: 'Open Optic — Personal Footprint Mirror',
        keywords: ['optic', 'footprint', 'audit', 'privacy', 'career', 'founder', 'visa'],
        run: () => host.navigate('/optic')
      }
    })
  }
}

/* Inter, the website's typeface (variable, Latin; SIL Open Font License, third_party/inter/LICENSE).
   It is embedded so that opening the window never contacts a font server. Used only at render time. */
const OX_FONT = `@font-face { font-family: "Optic Inter"; font-weight: 100 900; font-display: block; src: url(data:font/woff2;base64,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) format("woff2"); }
`
