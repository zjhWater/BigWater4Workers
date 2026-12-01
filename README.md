# dsh-stand-reminder

English | [中文](README.zh.md)

**A stand-up and hydration reminder for the DSH (DeepSeek Harness) desktop profile.** A pixel-art worker sits at a desk: stand-up reminders default to every 30 minutes, while a separate glass fills with desk time. Collapse it into a mini cup row when you want less visual clutter.

> Repository: <https://github.com/zjhWater/BigWater4Workers> · npm: <https://www.npmjs.com/package/dsh-stand-reminder> · MIT
>
> **Version note:** This README describes **1.1.0**. Removing fixed work hours, filling one glass per hour, not persisting mini mode, and the concurrency/hidden-page repairs below are included **since 1.1.0**; 1.0.1 and earlier do not contain these changes.

## Features and scope

- **Stand-up reminders:** an animated stretch, an in-page card, and chimes; acknowledge, snooze for 5 minutes, pause for today, or resume manually.
- **Hydration:** a configurable daily goal of 1–20 cups, default 8. One glass fills per 60 minutes of desk time, independently of the stand-up interval and cup goal.
- **Desk state:** click the monitor to start or finish, the worker to leave, and the empty chair to return. Work time counts powered-on, non-away time.
- **Mini cup row:** hides the worker and keeps hydration reminders. A full cup grows and gently pulses.
- **Appearance and language:** dragging, edge snapping, mirroring, wheel zoom, Chinese/English, and styles for dark mode and reduced-motion preferences.
- **Local storage:** settings, positions, and today's progress stay on the machine. No model calls, chat messages, or token usage.

This is an **in-page reminder, not an OS alarm or health monitor**. It does not detect human presence, OS idle time, or actual drinking. The page must remain running; closing the client stops reminders. Desktop notifications, historical reports, and cloud sync are not provided.

## Installation and updates

Ask the host's `plugin_manager` in a DSH session to install the npm bundle:

```text
plugin_manager install_bundle  target = dsh-stand-reminder
```

This illustrates a **host tool call, not a shell command**. Running `npm install` in an ordinary directory does not register a DSH widget. Search visibility depends on your enabled marketplace indexes; an absent search result does not mean the npm package is unavailable.

**Fully quit and reopen DSH** after installation, updates, or removal. Use the host plugin manager for updates. Installing from npm does not track local source edits.

To try the local working-tree source, link your local repository, replacing the path:

```text
plugin_manager install_bundle  target = link:D:\path\to\BigWater4Workers
```

Remove the `dsh-stand-reminder` bundle through the host plugin manager's `remove_bundle` operation. Uninstallation does not imply deletion of saved data.

The declared compatibility range is `engines.dsh >= 0.2.0`, for the **desktop profile**. Earlier submission notes report Windows 11 / DSH 0.2.2-rc.1 testing; this is not certification of every newer release, operating system, or host.

## First use

1. **Start:** the worker initially has their legs up, the monitor is dark, and the badge says "Off". Click the monitor to start timing. This controls the widget, not the computer's power.
2. **Stretch:** when the card appears, choose "I stood up!" to restart the interval or "In 5 minutes" to snooze.
3. **Leave:** click the worker. Click the empty chair when back; a full stand-up interval starts again. Glass progress is retained but does not increase while away.
4. **Drink:** click the glass to record a cup and empty it. Recording before it is full is allowed; the count is manual, not measured fluid intake.
5. **Finish:** click the monitor again. Progress is retained while off, but **starting again after finishing resets it even on the same day**.

A new local calendar day resets today's progress and returns the full widget to its not-started state. There is no automatic detection of working hours or fixed work window.

## Interaction reference

| Action | Result |
| --- | --- |
| Click monitor | Start / finish |
| Click worker / empty chair | Leave / return |
| Click desk glass | Count +1 and restart filling; full mode permits exceeding the goal |
| Hover, then three-line button | Open settings |
| Hover, then `—` | Collapse into mini mode; unavailable when hydration is off |
| Drag worker | Move; snapping is determined by its center entering the left/right 10% or bottom 15% zones |
| Hover worker + wheel | Zoom 5% per notch |
| Esc | Close card or settings; dismissing a card is not acknowledgement |
| Card: "Not today" | Pause stand-up reminders; **hydration and work-time accumulation continue** |

The badge has three states: "Working / Away / Off". A pause also uses the legs-up "Off" pose although the monitor remains powered on; check the tooltip or settings for pause status. The next reminder and cup count appear in the tooltip and panel rather than the badge.

## Settings and timing

| Setting | Default | Range / behavior |
| --- | --- | --- |
| Language | Follow system | Reads browser `navigator.language`: `zh*` selects Chinese, otherwise English; manual override available |
| Stand-up interval | 30 min | 5–180 min; restarted by starting, returning, or acknowledging |
| Sound / volume | On / 70% | 0–100%; browser audio permission may require prior interaction |
| Hydration / goal | On / 8 cups | 1–20 cups; goal controls display and cup-row length, not the hourly filling rate |
| Work log | Shown | Turning it off hides the statistic, not accumulation |
| Scene size | 100% | 50%–300%; base width is `clamp(160px, min(viewport width, height) × 26%, 320px)` |
| Badge size | 32px | 20–48px; card/panel use the host body font, independently of scene zoom |

- A normal reminder card stays for 60 seconds. Without acknowledgement, it retries once after 10 minutes, then starts another regular cycle.
- Snoozing affects only stand-up timing. Changing language or the cup goal does not reset the stand-up timer.
- A full glass chimes, with one further notification after 10 ignored minutes per cup. Retries remain silent while away and may sound on return.
- Stand-up timing is checked every 15 seconds, not at exact second precision. Background throttling can delay it.
- A stand-up deadline missed by more than 5 minutes is quietly rescheduled. An interval of 2 minutes or more between checks is excluded from work time and filling, so background/sleep behavior affects accuracy.
- The cup goal is a habit aid, not medical advice. No cup volume is configured, and counts are not converted to milliliters; adapt use to your circumstances.

## Mini mode

`—` collapses the worker and `+` expands it. Mini mode assumes desk presence and starts timing even if the monitor was not started. **Stand-up cards are disabled**; absence is not detected automatically.

- Grey cups are upcoming cups; blue water marks the current one. A full cup grows from 1× to 2× over 5 minutes.
- Clicking the current cup records drinking. **Clicking later cup N also counts earlier unrecorded cups as drunk.** Recorded cups cannot be undone.
- At the goal, all cups fade and mini mode stops full-cup notifications for new cups. Full mode still permits further records.
- Hover to reveal settings and `+`. Movement beyond 4px starts dragging; double-click to follow the composer again.
- If no composer is found, the row falls back near the lower-right viewport. Drag it away from content or send controls as needed.
- **Mini mode is not persisted:** refresh/reopen brings back the worker. The dragged cup-row position is persisted.

## Data and privacy

The reminder does not contact external services, send telemetry, or invoke models. **Saving uses local HTTP requests**, so "no network requests at all" would be inaccurate. npm installation and the host's own activity are outside this scope.

| Storage | Contents | Restore boundary |
| --- | --- | --- |
| `localStorage`: `dsh-stand-reminder:v1` | Settings, positions, today's progress, deadlines, pause and powered/away state | Same browser origin; a different port cannot directly reuse it |
| `~/.dsh/dsh-stand-reminder.json` | Settings, worker/cup-row positions, today's work time and hydration progress | Restored across ports; excludes mini mode, deadlines, pause and powered/away state |

`DSH_HOME` can override the host data directory. Every method on `/dsh-stand-reminder/state` is admitted through the host Connection service before body or disk access. The route supports GET / HEAD reads and PUT / POST writes, capped at 256 KiB per request body. Writes replace the file through a temporary file, but abnormal exits are not guaranteed lossless; routine accumulation is saved roughly every minute and user actions also trigger saving.

Same-origin tabs elect one timing owner with Web Locks, falling back to a short `localStorage` lease when Web Locks are unavailable. Other tabs render synchronized snapshots and queue user actions with their original timestamps; they do not add elapsed time or write the host file independently. Mini shape remains per-page. This does **not** provide live synchronization across different ports. Do not manually store secrets in this data. Back up before troubleshooting or resetting; a full reset must address both the browser state and host file rather than only one copy.

## Functionality and stability assessment (2026-12-01)

The twelve targeted repair items are implemented in 1.1.0. This is regression evidence, **not a stable-release or real-DSH certification**.

| Repair | Implemented behavior | Regression evidence |
| --- | --- | --- |
| Hydration failure | Four failed reads never authorize host writeback; a 30-second background retry continues until a valid 200 or 204 is accepted | Network failure, HTTP 500, invalid JSON and invalid schema each fail four times with zero PUTs, then recover safely |
| Slow hydration | Same-day remote work/water baselines are restored plus legitimate local elapsed time; explicit drink/reset intent and local settings/position win | Delayed-read tests cover local edits, drinking, reset, drag and a 45-second elapsed delta |
| Same-origin tabs | One timing owner accumulates time; followers synchronize state and queue timestamped actions without duplicate accounting or host writes | Independent-window tests cover asynchronous storage events, overlapping ticks, settings/cups/pause, mini shape and hide/close handoff, with and without Web Locks |
| Web Locks admission | A failed `ifAvailable` request still invokes its callback with `null`; only a real Lock creates an owner, and acquisition/release state is tracked | Spec-compliant mock asserts null callbacks never become owners; Node 24 native Web Locks verify one owner and handoff |
| Hidden pages | A sole hidden page, or one owner when every page is hidden, keeps 15-second timing and reminders; a visible peer can take over without unconditional release | Forty hidden minutes, all-pages-hidden ownership, hide/close/reopen handoff and the 120000 ms sleep boundary |
| Staggered successful reads | A shared host snapshot is marked as authoritative and is not merged again as local elapsed time when another page's older GET completes | Both GET completion orders, 15/45-second deltas, follower drink/settings/reset and hydrate-time hide/close handoff |
| User-intent handoff | Pending-hydration snapshots carry the earliest local baseline plus explicit settings, position and day intent across hide/close/restart; metadata is day-scoped and removed after successful hydration | Owner/follower drink, reset, settings and drag across hide/close; late-opened follower 15/45-second deltas; pre-hydration restart; stale next-load/day rejection; failure recovery |
| Page-exit lock handoff | `pagehide` settles local state and releases the timing lock even before hydration; an inactive page cannot reacquire through lock-promise completion or presence events, and `pageshow` resumes it | Pending-GET tests cover spec/native/lease × owner/follower × hide/close reset handoff; Node native locks verify frozen-page release/restore, zero pre-hydration PUTs, correct post-read PUTs and no delayed exited-owner write |
| Midnight in mini mode | Rollover clears daily progress and mini/pause/card/panel/animation state, shows the full not-started widget and waits for explicit start | 23:59 rollover, next tick and refresh restoration |
| Action-boundary timing | Power, away/return, drink and reset settle the old state first; only positive gaps below 120 seconds accumulate | Non-tick-aligned actions, pause/mini transitions and the 119999/120000 ms boundary; one save per measured action |
| Floating UI | Cards/panels prefer above/below placement and clamp to the viewport; resizing does not mirror text or make an open panel flash | Four corners, 50/100/300% scale, Chinese/English, 14/28 px host fonts and a 320×240 viewport |
| State-route admission | Every method calls the real SDK's `connection.requestRejection(req)` before body or disk access; missing service, exceptions and invalid decisions fail closed | Authorized and rejected GET/HEAD/PUT/POST/DELETE, missing/throwing verifier, body limits and existing HTTP boundaries |

Verification on 2026-12-01 used Windows, Node.js 24.13.0 / npm 11.6.2 and jsdom. All four `npm test` scripts pass with no skipped tests: 105 DOM checks, the host-route suite, 14 hydration scenarios and 71 behavior scenarios. Four temporary mutations for the user-intent handoff repair removed pending metadata, reverted to a per-page baseline, dropped startup intent adoption, or retained stale post-hydration intent; each made its targeted regression fail. A fifth mutation restored the conditional `pagehide` branch and failed both native close regressions and the frozen-page regression. `node --check` passed for the source and test scripts, `git diff --check` passed, and `npm pack --dry-run` contains exactly the expected 9 files: entry, client, patch, license, both READMEs, package metadata and two reference images. Tests and development tooling are excluded. The Node native-lock result demonstrates explicit client release and bfcache-style restore in this harness; Node does not auto-release locks on document destruction, so it is not evidence that every real-browser close leaks without this fix, nor a substitute for browser and DSH lifecycle acceptance. Package and lock versions are both 1.1.0.

The host contract was checked against `@deepseek-ai/dsh-client-connection@0.2.0-rc.1`: `requestRejection` returns `401 | 403 | undefined`, so the declared `engines.dsh >= 0.2.0` range was retained. A fresh isolated loopback run on 2026-12-01 used the actual `lib/index.js` routes, a Connection-compatible verifier and a new temporary `DSH_HOME`; every rejected method returned 401 or 403 before disk access, and authenticated GET/HEAD/PUT/POST/DELETE behaved as specified. The in-app Browser loaded the actual-route preview, exposed the expected Shadow DOM and reported no console errors; native pointer acceptance remains incomplete because the conversation's Browser viewport is unavailable. No preview is represented as real DSH integration.

Still unverified: installation/update/removal in the current DSH desktop profile, audible playback, every pointer/keyboard path, all platforms and long-running reliability. No production profile or real saved progress was modified. Native-browser and real-DSH checks remain incomplete.

## Troubleshooting

| Symptom | Check first |
| --- | --- |
| No widget after installation | Bundle enabled, full client restart, desktop profile |
| Worker stays "Off" | Click monitor; for a pause, use Resume in settings |
| Hydration only, no stand-up reminders | Mini mode; expand with `+` |
| Reminder card is missing/cropped | Resize the window or reopen the card; current cards/panels clamp to the viewport. If the host itself is unresponsive, check the desktop profile and client restart |
| No sound | Interact with the page; check sound, volume and system mute. Visual cards remain available |
| Timing does not resume after leaving | Click the empty chair; return is not detected automatically |
| Position/progress lost on restart | Host-file read/write availability, successful hydration, and whether the page has a real host state interface |
| State requests return 401/403 | Reopen the host-authenticated URL; do not bypass authentication with Host/Origin/loopback checks |
| State requests keep failing after four reads | Host writeback is intentionally disabled to protect the unknown saved file; restore the route and wait for background hydration retry |
| Cup row overlaps controls | Drag it; double-click to follow the composer again; large goals need more space |

## Development and verification

```text
BigWater4Workers/
├─ package.json          npm metadata, test command, bundle declaration
├─ cordis.patch.yml      host mounting patch
├─ lib/index.js          injection, front-end resource, state routes
├─ assets/client.js      Shadow DOM UI, animation, timing, persistence
├─ docs/                 visual reference material
├─ market/               submission draft, not evidence of acceptance
└─ test/                 preview, rasterizer, four smoke-test scripts
```

There is no build step and no third-party runtime dependency. jsdom is a development dependency; Node.js 24 is recommended. From the repository root:

```sh
npm ci
npm test
npm pack --dry-run
```

| Test | Coverage |
| --- | --- |
| `test/dom-smoke.cjs` | Mounting, interactions, settings, zoom, snapping/mirroring, mini mode, bilingual UI |
| `test/state-smoke.cjs` | Host authentication before body/disk access, fail-closed cases, GET / HEAD / PUT / POST, invalid/oversized input, disk-write failures, disposal |
| `test/hydrate-smoke.cjs` | Failure exhaustion and background recovery, slow-read baseline/delta merging, local edits/drink/reset/drag priority, mini mode excluded |
| `test/behavior-smoke.cjs` | Retries, pause, rollover, sleep, action-boundary settlement, mini midnight reset, viewport geometry, spec/native Web Locks, hidden-page ownership, single-owner multi-window synchronization, staggered successful GETs, user-intent handoff across hide/close/restart, and pending-hydration page-exit lock handoff |

Open `test/preview.html` in a browser; it supports `?mode=boot|away|off|stand` and `?scale=140`, but is not a full DSH environment. `python test/render_scene.py` requires Pillow and rasterizes seven pixel poses.

Refresh the page after changing `assets/client.js`; restart the client after changing `lib/index.js`. Injection uses a non-blocking inline script. The host rereads assets by modification time and disables HTTP caching.

[Full-widget reference](docs/preview-main.png) · [Mini-row reference](docs/preview-mini.png). These older images are rasterized SVG illustrations, **not real DSH screenshots**; do not submit them as marketplace usage screenshots.

## License and feedback

[MIT](LICENSE). Report issues at <https://github.com/zjhWater/BigWater4Workers/issues>.

Include npm vs local-link installation, package version/source commit, DSH version, OS, full/mini mode, reproduction steps, and sleep/multiple-tab involvement. Do not share full chats, keys, or unredacted host configuration.
