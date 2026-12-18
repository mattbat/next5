# Implementation status

Tracks every requirement in [REQUIREMENTS.md](../REQUIREMENTS.md). Update this file in the same change that implements something.

**Legend:** ✅ Done · 🟡 Partial · ⬜ Not started · ➖ Dropped · 📱 Needs checking on a real iPhone

**Done:** MVP 1 (plan and run a game), game-day changes, backup and restore, plan editing (G5a–G9), stats with CSV export (S3–S5), handing a game to an assistant (SH1–SH6), a light theme (D10), archiving teams (M1), practice planning with rotating stations, custom groups, PDF export, timer sounds, pace tracking and Apple Watch taps (PR1–PR11), game and practice play cards with zone overlays, sideline stacks and printable 8.5 × 11 game overview PDFs (PC1–PC6), the v0.10.0 Game Day mirrored layout, segment peek, redesigned player actions sheet and short player names, in-app help with a first-run intro and screenshots (H-1, H-3, H-8), and releases with beta previews (REL1–REL5; 0.10.0 is live). Everything left in the spec is done or dropped. **Next:** nothing planned; see "Proposed next milestones" at the bottom of this file for parked ideas.

Last updated: 2026-12-12 (v0.10.0 docs & screenshots refresh)

## 3. Platform and technical

| ID | Status | Notes |
|----|--------|-------|
| T1 | ✅ | Installable PWA with a manifest, icons and standalone display. Installed and used on an iPhone (2026-11-03). |
| T2 | ✅ | No App Store or developer account. |
| T3 | ✅ | Deploys to GitHub Pages only when a release raises the version (REL2), and only after every CI job passes. Running the workflow by hand redeploys `main`. |
| T4 | ✅ | `/next5/` base path and hash routing. |
| T5 | ✅ | Workbox precaches the app. Offline launch is tested in Chromium; WebKit's test browser can't drive service workers. |
| T6 | ✅ | IndexedDB through Dexie, with `navigator.storage.persist()` requested at startup. |
| T7 | ✅ | Schema v2 adds game-day fields, v3 adds planning locks, and v4 adds `drills` and `practices`, each with an `upgrade()` migration. Tests write older databases and check they open under the latest schema with nothing lost. Backups from older versions get the same upgrade on restore. |
| T8 | ✅ | "Update available" banner, hidden during a live game, with an hourly update check. Follows navigation: hidden on every screen of a game in progress (Game Day, its plan, its setup), shown again after (2026-11-04). |
| T9 | ✅ | React, TypeScript, Vite, vite-plugin-pwa, Dexie. |
| T10 | ✅ | Tested in WebKit at five phone sizes and on an iPhone 16 Pro (Home Screen app). |

## 4–5. Core concepts and rules

| ID | Status | Notes |
|----|--------|-------|
| Quarters / halves, segments per period | ✅ | Defaults: quarters × 2, halves × 4. |
| Overtime / extra segments | ✅ | See D11. |
| H1 Position coverage | ✅ | Always enforced in generated plans. During a game, a coach-picked swap that leaves a position uncovered is allowed after a warning (decision 2026-11-03). When coverage is impossible the app explains what's missing. The one-tap "for this game only" fixes were dropped (decision 2026-11-03). |
| R1 Equal playing time | ✅ | Includes fair share for absences. |
| R2 Don't sit too long | ✅ | Limit is ⌈(players − 5) ÷ 5⌉. |
| R3 Balance skill | ✅ | Off by default. The generator and the warning both judge a player at the position they’re shown at (2026-11-04). |
| Rule priority and plain-language warnings | ✅ | |
| Fewest changes | ✅ | Used by re-plan (D6) and by every plan edit (G7). |

## 6. Positions and skill levels

| ID | Status | Notes |
|----|--------|-------|
| P1 | ✅ | Guard, Forward and Center per team. Editing the list was dropped (decision 2026-11-03): the three defaults are enough. |
| P2 | ✅ | |
| P3 | ✅ | Rising, Steady and Go-To. |
| P4 | ✅ | Steppers on the team's Settings tab. |
| P5 | ✅ | Positions are assigned by best skill. |
| P6 | ✅ | Skill levels appear only in the player editor. |

## 7. Teams and season setup

| ID | Status | Notes |
|----|--------|-------|
| M1 | ✅ | Create, rename, archive and delete. A team's Settings tab → **Archive team** hides it from the Teams list and keeps its players, games and stats; the Teams screen's **Show archived teams** lists them. An archived team opens as usual with an "Archived" banner and **Unarchive**, and **+ New game** is hidden until it's unarchived. Uses the existing `archived` field, so the schema didn't change. |
| M2 | ✅ | New games start from the team's defaults. |
| M3 | ✅ | Add players, mark them inactive, edit positions and skill. Past games keep their lineups. Adding a player with a name already on the roster warns and suggests a last initial. Full names show on the Roster tab and player editor; every other screen shortens "First Last" to "First L." (`src/domain/playerName.ts`). |
| M4 | ➖ | Dropped (decision 2026-11-03): teams are mostly new each season. |

## 8. Pregame planning

| ID | Status | Notes |
|----|--------|-------|
| G1 | ✅ | Date, opponent and attendance. |
| G2 | ✅ | |
| G3 | ✅ | |
| G4 | ✅ | Generate, and Shuffle for a new seed. |
| G5 | ✅ | The **Grid** view: players × segments with positions and totals, plus "Heads up" warnings. Warnings are listed above the grid rather than highlighted in it. Locked cells are ringed (in) or show ✕ (out). Tapping a column opens that segment. Below the grid, **Share plan as text** sends every lineup (with jersey numbers and positions, never skill levels) and each player’s total to Messages or Notes, and **Game overview (PDF)** exports a printable 8.5 × 11 sheet with every segment’s lineup and play cards (PC6). |
| G5a | ✅ | The Plan screen opens on **Segments**: ‹ › to step, and a Q1–Q4 strip to jump to any segment (a dot marks segments with locks). Each segment shows the five with positions, then the bench. Swipe to step is not built. |
| G6 | ✅ | Tap a player → **Lock in** / **Lock out** / **Unlock**; **🔒 Lock lineup** locks the whole five (e.g. a closing lineup). Locks are stored on the game (schema v3), shown as 🔒 In / 🔒 Out, kept by Shuffle, Redo from here, and game-day re-plan and overtime. A player's game-day status wins over a lock-in. A player's locks are dropped when they stop attending. |
| G7 | ✅ | Automatic: every lock or swap re-fills the plan right away with the fewest changes, and says which other lineups changed (with Undo). If the locks make the plan impossible, the edit is refused and the message names the segment and the position or count that fails. Rules the locks break (e.g. a long bench stretch) show as warnings. Decision 2026-11-03: there's no separate "Fill around locks" button, because filling happens on every edit. |
| G8 | ✅ | **↻ Shuffle** regenerates the whole plan, and **↻ Redo from here** regenerates from the current segment on. Both keep every lock; Redo also keeps the earlier segments. Decision 2026-11-03: "Redo from here" makes a new shuffle for the rest of the game, because the fewest-changes version of it would return the same plan (edits already re-fill with fewest changes). |
| G9 | ✅ | Tap a court player → **Swap with someone on the bench** (players who can play the open position are listed first), or tap a bench player → **Put in for someone**. The swap is kept as locks, so later edits don't undo it. Swaps that leave a required position uncovered are blocked; swaps that break other rules warn first ("Swap anyway"). |
| G10 | ✅ | Everything saves immediately. |
| G11 | ➖ | Dropped (decision 2026-11-03). New games already start with every active player attending and the team's default format and rules. |

## 9. Game day

| ID | Status | Notes |
|----|--------|-------|
| Main screen | ✅ | Redesigned in v0.10.0: interactive quarter segment scrubber (`Q1 [1 2]`…) at the top (tap any past or upcoming segment to peek read-only without leaving the live game, with **Live** / **Return to live** to jump back), **On court** card with position chips, **OUT** badges and **Play cards**, mirrored **Up next** card aligned slot-for-slot with each incoming sub highlighted in green with a red **for** pill naming who they replace, **STAY** badges (and `G→F` position-switch chips) and its own **Play cards** button, plus a large **Next** button and **↶ Undo**. The screen is one viewport tall so it never scrolls; tested from iPhone SE in Safari (375×548) up to Pro Max (440×956). Tapping an on-court player opens the redesigned `PlayerActionsSheet` with jersey badge, status pill, **Sub out now**, compact one-line **Rest** (`1 / 2 / 3`) card and **Injured or leaving**. **Edit → See full plan** opens the whole plan read-only, at the segment on the court ("On court now"); back returns to the game. |
| D1 | ✅ | |
| D2 | ✅ | **↶ Undo** takes back the last game-day change (sub out now, a change to the next sub, injured, rest, available again, arrived, re-plan, overtime); with no change since Next, it takes back Next. One level; the change is saved with the game (`lastChange`, unindexed, so the schema didn’t change) so Undo works after a reload. Holding the button shows what it will undo. |
| D3 | ✅ | Played segments are passed to the engine as `fixed`. |
| D4 | ✅ | Tap a player on the court → Sub out now; only the player who finishes the segment on the court gets credit for it (2026-12-06). If subbed out via Injured or leaving, the leaving player is marked out starting from the current segment so it isn't counted as sat. Tap an incoming player to send in someone else instead. The replacement list shows players who can play the open position first, with every player's positions (G, F, C). A swap that breaks any rule warns first ("Swap anyway"); it is never blocked. Sending in someone else for the next lineup is kept as locks (in for the new player, out for the other), like a plan swap, so a later re-plan keeps it. |
| D5 | ✅ | Injured / out for the game, rest for 1–3 segments, available again, and late arrival (adds a non-attending player). Takes effect from the next segment (or the current segment when an on-court player is subbed out for injury/leaving). |
| D6 | ✅ | Offered after every status change, from the Edit menu, and from a banner when the plan still includes someone who can't play. Preview shows which lineups change before accepting. Locks can't be changed on game day, so when a segment's locks no longer work (e.g. the player swapped in is now injured) the re-plan drops that segment's locks instead of failing, and the preview says which segments. |
| D7 | ✅ | Screen Wake Lock (`useWakeLock`), re-acquired on visibility, focus, pageshow, unexpected release while visible, or the next tap if dropped/refused; last status is shown in Diagnostics. Works on the deployed (https) site, checked on an iPhone (2026-11-05); the Wi-Fi test link can't use it. When the phone can’t or won’t keep the screen on, the Plan screen (before tip-off) and the Game Day Edit menu say so and suggest Auto-Lock → Never. |
| D8 | ✅ | Tested by reloading mid-game. |
| D9 | ✅ | End game, and "Undo end of game" to resume. **Edit → End game now** (with confirmation) ends early when time runs out: the segment on the court counts as played, the rest of the plan isn’t recorded, and the Final screen’s Plan column counts only up to there. |
| D10 | ✅ | Dark by default; Settings → **Appearance**: Dark, Light or Match phone (follows the phone switching live). The light palette darkens the accent and IN/OUT/warning colors so text keeps 4.5:1 contrast on white. IN/OUT are shown by words and arrows in both. The theme is applied by an inline script in `index.html` before the app loads, so it never flashes the other one. Needs checking on an iPhone: the Home Screen app's status bar (clock, battery) switches to dark text on light only when the app is next opened. |
| D11 | ✅ | "+ OT" on the last segment and "Add overtime segment" in the Edit menu, planned with the same rules. |

## 10. History and stats

| ID | Status | Notes |
|----|--------|-------|
| S1 | ✅ | Each game stores its setup, plan, the plan as it stood at the start (`startPlan`), played lineups (the 5 players who finished each segment) and a log of every change. Games started before `startPlan` was added use their final plan instead. |
| S2 | ✅ | Games tab lists games with their status; finished games open their summary, including "Changes from the plan". |
| S3 | ✅ | The Final screen shows a table per player: Plan (the plan at the start), Played, Sat, and Positions (e.g. "G 3 · F 1"). Played below plan is highlighted. Only the 5 players who finish a segment on the court get credit for it (2026-12-06); historical games recorded earlier keep their stored lineups. Segments a player was injured, resting or not yet there aren't counted as sat. Positions now show as chips with counts (2026-11-04, see D1 below). |
| S4 | ✅ | New **Stats** tab on the team (tabs are Games, Roster, Stats, Settings). One row per active player, plus inactive players who played: games, segments played, % of available segments played, and segments by position. Counts finished games only. |
| S5 | ✅ | **Export stats (CSV)** on the Final screen and **Export season stats (CSV)** on the Stats tab, through the share sheet (download where sharing isn't available). Files are UTF-8 with a byte-order mark and CRLF line endings, so Excel opens names with accents correctly. Skill levels are never included. |
| S6 | ➖ | Dropped (decision 2026-11-03): segments and % are enough. |

## 11. Data and backup

| ID | Status | Notes |
|----|--------|-------|
| B1 | ✅ | Settings → **Back up all teams**, or a team's Settings tab → **Back up this team**. Opens the iOS share sheet (Files, iCloud Drive, AirDrop); downloads the file where sharing isn't available. |
| B2 | ✅ | Settings → **Restore from a backup file** shows what's in it, then **Merge** (adds what's missing; the more recently changed copy wins; deletes nothing) or **Replace everything** (after confirming). Bad files are explained and change nothing. Backups from older versions are upgraded on restore. Files are checked field by field before anything changes; a damaged or made-up file is turned away (C4). **Replace everything** names any teams on this phone that aren’t in the backup and would be deleted. |
| B3 | ✅ | Teams screen reminder when there's a team and no backup, or the last one is over 30 days old. **Later** snoozes it for a week. |
| B4 | ✅ | Settings shows the version, links to Diagnostics, and has **Check for updates** (the app also checks hourly). |
| B5 | ✅ | **Update** asks "Back up, then update" or "Update without a backup", unless there are no teams or a backup was made in the last day. If the backup is cancelled, nothing is updated. |

### Sharing a game with an assistant

| ID | Status | Notes |
|----|--------|-------|
| SH1 | ✅ | **Share game** on the plan screen (any status), in the Game Day **Edit** menu, and on the Final screen → **Text a link**, **AirDrop a file**, or **Game overview (PDF)** (PC6; keeps control on this phone). Links are gzip + base64url after `#/receive/` (plain JSON where iOS can't compress); a finished 12-player game stays under 8 KB. Where sharing isn't available the link is copied, or the file downloads. Link sharing checked on iPhones from the deployed site (2026-11-03). |
| SH2 | ✅ | All three uses are covered by tests: re-sharing a changed plan, handing a game in progress back (end-to-end), and sharing a finished game for the records. |
| SH3 | ✅ | `#/receive/…` "Shared game" screen saying what opening it does (run it, take over from a segment, or add a finished game to the season), with **Open here** and, in Safari, **Copy for the next5 app**. Teams screen → **Receive a shared game**: **Paste game**, **Open game file** (a backup file is turned away with a pointer to Settings). Paste checked in the Home Screen app (2026-11-03). Shared games are checked for damage like backups, and show friendly dates (e.g. “Sat, Nov 7”). |
| SH4 | ✅ | `decideReceive` in `src/data/handoff.ts`, with an example test per case and property tests that an older copy never wins and played segments are never dropped silently. Team and players merge like a backup restore. |
| SH5 | ✅ | "Shared with the other phone" callout and **Share again** in place of **Start game** for a planned game; a locked read-only view with **Take back control** for a game in progress; "changed since you shared it" from `updatedAt > sentAt`. Sharing a finished game leaves it in charge here. |
| SH6 | ✅ | **Shared** badge in the game list while the other phone runs the game. |

The handoff state is an optional, unindexed `handoff` field on games, so the Dexie schema didn't change. A two-browser end-to-end test (`e2e/handoff.spec.ts`) covers coach → assistant by link, a refused late update, and the assistant handing the game in progress back by file for the coach to finish.

## 11a. Practice planning

Shipped in v0.4.0–v0.7.1. 📱 means still worth a quick check on a real iPhone where noted.

| ID | Status | Notes |
|----|--------|-------|
| PR1 | ✅ 📱 | Team → **Practice** tab (`src/screens/PracticeTab.tsx`), between Games and Roster. The Roster tab lost its player count to make room; the count moved to its **Players (n)** heading. `createPractice` in `repo.ts`. |
| PR2 | ✅ 📱 | `#/drills` (`DrillsScreen`, `DrillSheet`): search, tag filter, suggested and custom tags, equipment, coaching points, retire and bring back. A drill a practice uses can't be deleted (`deleteDrill` returns false) and the sheet suggests retiring it. |
| PR3 | ✅ | 20 drills in `src/data/starterDrills.ts`, each with a stable `key`; `addStarterDrills` only adds missing ones. Written for review; any can be cut. |
| PR4 | ✅ 📱 | `PracticeScreen`: blocks with a minutes stepper, a drag handle (`src/hooks/useBlockDrag.ts`: pointer events for finger and mouse, auto-scroll near the edges, ↑/↓ keys on the handle), Skip, Remove and **+ Station**; coach label and group (All/A/B/Custom) per station; **Custom** opens a sheet (`PlayersSheet`) of attending players with position chips, stored as `Station.players` (optional, so no Dexie migration; `isValidPractice` accepts it). `setStationPlayer`/`inOtherStations`/`notInAnyStation` in `src/domain/practice.ts` keep a player in one custom drill per block (property test); `toggleStationPlayer` in the repo saves it; plan text, station cards and the run screen list the names; total vs target; full-court note; start time, target length, focus and parent note. While running, only blocks still to come can change. Every edit goes through `editPractice` (read-modify-write in a transaction). |
| PR4b | ✅ 📱 | `rotate` and `added` on `PracticeBlock` (optional, no schema change). `rotationEnds`, `rotationAt`, `groupFrom` and `addMinute` in `src/domain/practice.ts`. **Parallel / Rotate** switch on blocks with 2+ stations; the run screen shows “Rotation n of m · rotate in 2:13”, each station's group for the current rotation, and beeps twice at each rotation. Shared plan and station cards show the rotation; stats count each drill's share. |
| PR4a | ✅ 📱 | `blockEnds` and `lateBlocks` in `src/domain/practice.ts`: planned ends before practice, actual times while it runs. Late blocks get an amber outline and “ends n min past your target”; a note above the plan, and one on the run screen naming the drills. |
| PR5 | ✅ | `splitTeams` in `src/domain/practice.ts`: balanced (best skill level, grouped by main position so two strong players at one position split up) or random; tap a player to move them. Property test: everyone on exactly one team, sizes within one, skill totals within 3. Skill levels are never shown. |
| PR6 | ✅ | `equipmentList`: always-bring list (team Settings → **Practice: always bring**; defaults in `DEFAULT_ALWAYS_BRING`) plus drill equipment, matched ignoring case, with the drills that need each item. `parseEquipment` reads the amount (“3–4”, “1 per 2 players”, also in brackets at the end: “Balls (1 per 2 players)”) and the item, singular, with a few same-thing words (ball → basketball, bib → pinnie, water bottle → water); the list shows each drill’s amount. |
| PR7 | ✅ 📱 | `#/practice/:id/run` (`PracticeRunScreen`): countdown, Pause/Resume, +1 min, Skip, Next/Finish, End; interactive block scrubber strip (2+ blocks) and tappable **Up next** to peek read-only at any past or upcoming block (showing projected times, rotating station starting groups, coaching points, equipment and **Play cards**) while the live timer, beeps and watch track keep running, with **Live** (showing the live countdown) and **Return to live** to jump back; stations with coach, group players, coaching points. The clock is stored on the practice (`clock.startedAt` + `elapsed`), so it survives closing the app (e2e reloads mid-block). Beeps (see PR7c), with an on/off switch; Screen Wake Lock stays active across both the practice plan (`PracticeScreen`, while planned or live) and timer (`PracticeRunScreen`), releasing once finished, with an Auto-Lock → Never fallback hint if the phone won’t allow it. |
| PR7c | ✅ 📱 | `src/domain/beeps.ts` (pure): `beepPlan` (the block's beeps still to come), `renderBeeps` (four styles at full scale, so the phone's volume sets how loud; 8 kHz 8-bit) and `encodeWav`. `src/practiceSound.ts` plays them through one shared `<audio>` element (media, so the silent switch doesn't mute it; `navigator.audioSession.type = 'playback'` where available), readied on a full tap (`click`/`touchend`, and on **Start practice**). With "Beep when the phone is locked" on, the run screen plays the rest of the block as one track and live beeps step aside; it is remade when the clock or block changes, restarted on a tap or on return if the phone stopped it, and stopped off the run screen. The track's Media Session (`src/domain/nowPlaying.ts`) shows the drill (title), “Ends 4:40 PM · Next: …” or “Paused · 3:12 left · Next: …” (artist; a time of day because no code runs while locked) and “Block n of m” (album); `setPositionState` makes the progress ring the block. The album art (`src/nowPlayingArt.ts`, a 512 px canvas) is sized for the watch: “Block n of m” with a small next5 icon in the corner, ENDS and the time in large orange type (or PAUSED · TIME LEFT), one line per station with the coach in bold and then the drill (shrunk to fit; one station gets a line each; past four, three and “+ n more”), and the rotation times or what's next. `setTrackControls`: ⏯ pauses/resumes the clock and ⏭ is Next (undoable); `leaveTrack` clears them off the run screen. After time up the track would end and iOS would suspend the app, so ⏭ did nothing; now a 5-second silent loop plays on (“Time's up · Next: …”) until Next, Pause or leaving the screen. Watch tap (`src/timerNotice.ts`): a watch only vibrates for notifications and there's no server to schedule one, so when the timer track's `ended` fires (iOS wakes the app for it, just after the time-up beeps) it posts “Time's up: <drill>” with what's next through the service worker's `showNotification`; “1 minute left: <drill>” goes out from the track's `timeupdate` events as they pass the 1-minute beep (a separate tag, so it doesn't replace time's up). Either is skipped if over 20 s late. On by default (unless the coach turned it off); iPhone only asks permission from a tap, so the first-run intro asks (a **Taps on your Apple Watch** card, only in the Home Screen app, with **Allow watch taps** or **Not now**); a coach who skipped it or set up before this is asked on **Start practice**; the Settings switch asks too, and until then Settings shows the switch on with a note that it will ask. The locked test sends one too. **Settings → Practice timer** (`src/components/SoundSettings.tsx`) has the sound, the locked switch, the watch-tap switch, a short hint, **Test beep** and **Test locked** (10 s); Diagnostics keeps the last play and notification results. |
| PR7d | ✅ 📱 | `practicePace` in `src/domain/practice.ts` (target length minus the last `blockEnds`; behind rounds up like `lateBlocks`, ahead rounds down, on time under a minute to spare), with example and property tests. By the time of day: `startedAt` (optional, no migration) is kept when Start is tapped; `practiceStart` is the planned start if Start was within an hour of it, else `startedAt`; while live, `blockEnds` ends the current block at now plus what's left of it, so pauses and a late start count (the late warning too). Practices started before `startedAt` was kept fall back to the clock. The Practice box shows the target end time. Run screen: **Drill** and **Practice** boxes side by side (`.run-duo`), rotation line beneath. Album art: a 172 px green/red/grey box beside the end time with the minutes (“5m”) and AHEAD / BEHIND, or ✓ ON TIME. |
| PR7a | ✅ 📱 | `withUndo` / `undoRun`: each timer button stores the run state before it in `lastRun` (optional field, no schema change); **↶ Undo …** under the timer, and on the review after End or Finish. One step, like Game Day. |
| PR8 | ✅ 📱 | 👍/👎 and a note per station, on the run screen and the review; **What went well** and **Work on next time**. Past notes show in the drill's editor (`drillNotes`). |
| PR9 | ✅ | Practice tab → **Season focus**: minutes and % by tag (with bars), and uses, minutes, last date and 👍/👎 by drill (`practiceStats`). Uses actual run time when known. |
| PR10 | ✅ 📱 | Share: one detailed coaches' plan as text or PDF (`coachesPlan` in `src/domain/practicePlan.ts` builds the document once; `planText` and the jsPDF renderer in `src/data/practicePdf.ts` draw it), and a parent one-pager (`parentText`). Web links in coaching points are tappable (`splitLinks`, `LinkedText`). |
| PR11 | ✅ | Optional `drills` and `practices` in backups (`BACKUP_VERSION` stays 1; older apps ignore them). Replace keeps the drill library when restoring a backup from before practices. Validated like games. Schema v4 adds the two tables; migration test from v3. |

Fixed on 2026-11-08: quick taps on the practice length and drill minutes steppers could be lost (they now step from the saved value). The e2e tests now use port 4317 (`E2E_PORT` to change it), since Vite’s default 4173 is often taken by another project.

Tests: `src/domain/practice.test.ts` (with property tests for team splits and dragging), `src/data/practice.test.ts`, `src/screens/Practice.test.tsx`, and `e2e/practice.spec.ts` (WebKit at 375×667 with a wide font). Help topic **Planning practices**.

## 11b. Game play cards

| ID | Status | Notes |
|----|--------|-------|
| PC1 | ✅ 📱 | **Play cards** button inline with **On court** on the Plan (Segments view) and on both **On court** and **Up next** on the Game Day screen (`src/components/PlayCardsModal.tsx`, `src/components/HalfCourt.tsx`), adding zero vertical height on Game Day. Opens a fullscreen half-court deck (basket at top) saved independently per segment (`segmentPlayCardKey` in `src/domain/playCards.ts`), stored in the optional unindexed `playCards` field on games (included in backups and Coach ↔ Assistant handoffs; Dexie v5 and backup/handoff import automatically migrate legacy `lineupKey` entries onto matching segments). Single-player swaps place the incoming player into the leaving player's court spot; multi-player plan changes keep chosen formations and stack side while resetting player positions. |
| PC2 | ✅ 📱 | Three cards in order: **Offense** (`1-2-2` / `2-2-1` auto-picked from lineup positions, with formation toggle), **Defense** (`2-3 Zone` default, plus `3-2 Zone` and `Box & 1`), and **Inbounding Stack** (Center defaults to baseline inbounder; 4 stack players single-file starting at the 3rd lane hash mark, with Left/Right lane mirroring). Every player token shows jersey, short name and position, and drags freely anywhere on the court. Every card has a **↺ Reset** button that snaps players back to default spacing for whiteboard use. |
| PC3 | ✅ 📱 | **Inbounding Stack** annotations and animation: **Left lane**, **Right lane**, **Left side**, and **Right side** inbounding setups (baseline lane from the 3rd hash mark, or sideline midway between the top of the 3-point arc and half-court); custom stack order stays intact when switching between baseline and sideline stacks (`convertStackPositions`); toggleable directional cut arrows (`1` away from basket, `2` toward basket, `3` forward to inbounder, `4` pop back), recomputed dynamically when players are dragged or mirrored; **▶ Play all** and **Step 1→4** animation modes. Swipe left/right between cards; swiping left past the last card (or tapping **Done**) returns to the lineup screen. |
| PC4 | ✅ 📱 | **Practice play cards**: **Play cards** button on every drill/station card on the live practice screen (`PracticeRunScreen`, `src/components/PracticePlayCards.tsx`), sharing one Offense / Defense / Inbounding Stack deck across every drill of that practice (stored in optional unindexed `Practice.playCards`, validated and backed up with practices). Defaults to generic **Guard** / **Forward** / **Center** circles that adapt to the active formation (`2-2-1` vs `1-2-2`, `2-3` vs `3-2` / `Box & 1`). **Players** opens a sheet to pick up to 5 attending players (with **Team A** / **Team B** quick-fill when scrimmage teams are split and **Use positions** to clear back to generic spots). |
| PC5 | ✅ 📱 | **Defense zone overlays & ball shift** (`src/domain/zoneDefense.ts`, `HalfCourt.tsx`, `PlayCardsModal.tsx`): **Zones: Off / On** toggle (off by default per session) renders color-coded semi-transparent organic zone areas clipped to the floor with matching player token rings for `2-3 Zone`, `3-2 Zone`, and `Box & 1` (4 shaded box zones plus an unshaded roaming **SPY** with a dashed ring) on both game and practice play cards. Moving the draggable 🏀 or tapping the perimeter presets (`L Corner`, `L Wing`, `Top`, `R Wing`, `R Corner`) ephemerally shifts zone defenders and leans their zones toward the ball while keeping the Box & 1 spy stationary and leaving saved lineup positions intact. |
| PC6 | ✅ | **Printable 8.5 × 11 game overview PDF** (`src/data/gameOverviewPdf.ts`, lazy-loaded via jsPDF from **Share game** or the Plan **Grid**): black-and-white portrait letter layout with Half 1 on top (`Q1 - 1`, `Q1 - 2`, `Q2 - 1`, `Q2 - 2`) and Half 2 on bottom (`Q3 - 1`, `Q3 - 2`, `Q4 - 1`, `Q4 - 2`), connected quarter pairs, and each segment's lineup plus saved play-card edits (preserving custom stack order across inbound sides). Keeps control on this phone. |

## 12. Documentation and help

| ID | Status | Notes |
|----|--------|-------|
| H-1 | ✅ | The coach section of the README, refreshed for v0.10.0 with updated screenshots (including Play cards and Practice) and a pointer to the in-app guide. The screenshots are the same images the app uses (`public/help/`), taken by `npm run screenshots`, so they're easy to retake when screens change. |
| H-2 | ✅ | The developer section of the README, including the full project layout, test suites, and how the rotation engine works. |
| H-3 | ✅ | Six skippable intro cards on first open (seven in the Home Screen app, which also asks about Apple Watch taps, PR7c) (only when there are no teams yet), with refreshed screenshots: what next5 does, the roster, generating a plan, swaps and locks, game day (updated for the mirrored On court / Up next layout), and data on the phone. Swipe or Next/Back. The last card offers **Try the demo team**, **Set up my own team** and **Read the full guide**. Seen once per device; **Help → Replay the intro** shows it again; Skip or Done returns to the page it was replayed from, and help's Done then skips past the intro. Swiping checked on an iPhone (2026-11-05). |
| H-4 | ✅ | ⓘ explanations for rules, skill levels, the position requirement and the grid, plus **?** links to the matching help topic on the plan, game setup, roster, team rules, stats, the Game Day Edit menu, the share sheet, a received game, the Final screen, Practice planning and Settings → Back up. |
| H-5 | ✅ | Plain-language errors and warnings. |
| H-6 | ✅ | |
| H-7 | ✅ | |
| H-8 | ✅ | **Help** on the Teams screen (top left) and **Settings → Help and guide** open 17 topics in seven groups: getting started (quick start, words next5 uses, installing, teams and players, team settings), before the game (planning, reading the plan, changing it, play cards, how the rotation is built), game day (running a game, when things change), after the game (summary and season stats), practice (planning practices), sharing and data (sharing with an assistant, backups, appearance and updates) and questions. Each topic has screenshots in the current theme (tap to enlarge) and Previous/Next links. **‹** goes back one page, like Safari’s back, and **Done** closes help, returning to the screen it was opened from however many topics were read. A team reopens on the tab you left it on (for this visit), so help opened from the Roster tab returns to the Roster tab. The 46 images (23 screens × 2 themes, WebP, about 1.6 MB) are precached, so help works offline. |

## 13–14. Design, quality and tests

| ID | Status | Notes |
|----|--------|-------|
| Design and UX | ✅ | Dark sports theme with a light option, safe areas, 44pt+ tap targets, no horizontal scrolling (tested). Pinch and double-tap zoom are turned off (2026-11-05): the viewport tag, `touch-action` on the page, and cancelling iOS gesture events (unit tested; needs checking on an iPhone). A full accessibility pass (Dynamic Type, VoiceOver) was dropped (decision 2026-11-05); the existing labels stay. Home Screen icon redesigned (2026-11-04): option V2z, an orange 5 and a glass "next" chevron on a royal blue court. The other options are kept in `docs/icon/icon-options.html`. Needs checking on an iPhone after reinstalling from the Home Screen. Splash screen dropped (decision 2026-11-05): the app opens fast enough without one. Positions show as G / F / C chips wherever a position stands alone (Game Day, plan, bench, roster, stats, re-plan preview); VoiceOver reads the full name (2026-11-04). |
| N1 | ✅ | Opens straight away from the Home Screen, offline (checked on an iPhone 2026-11-05). |
| N2 | ✅ | Tested: well under 1 second (the test allows 3 seconds for CI). |
| N3 | ✅ | |
| N4 | ✅ | No analytics or network calls. |
| N5 | ✅ | README → "How the rotation engine works". |
| Q-1 | ✅ | `npm run check` runs everything. |
| Q-2 | ✅ | Example and property tests, plus a performance check. `src/domain/gameday.property.test.ts` runs random game-day action sequences (2026-11-04). |
| Q-3 | ✅ | Storage, migrations, backup and restore, game logic, game-day changes, plan editing, stats and CSV export, and screens are covered. |
| Q-4 | ✅ | Playwright at iPhone sizes: WebKit verifies Game Day fitting all five iPhone sizes (plus wide-font and practice layouts on CI); parallel mobile Chromium verifies the full game flow (including stepping through the plan and a lock), adding players, injury re-plan and overtime, handoff, backup/restore, play cards, help, practice, and offline launch. Data surviving an update is covered by the migration test (T7). |
| Q-5 | ✅ | Enforced: 95% for the engine and 80% overall. Currently about 100% and 97%. |
| Q-6 | ✅ | `.github/workflows/ci.yml`. Pull requests also need a changelog note (REL3); deploying happens on releases only (REL2). |
| Q-7 | ✅ | |

### Releases and changelog

| ID | Status | Notes |
|----|--------|-------|
| REL1 | ✅ | Semantic versions. `npm run release` lists waiting notes and suggests patch or minor; the user decides minor and major. |
| REL2 | ✅ | `npm run release -- <bump>` writes the release; merging its PR deploys, tags `vX.Y.Z` and publishes a GitHub release (`.github/workflows/ci.yml`). |
| REL3 | ✅ | Notes in `changes/`, checked in CI ("Changelog note" job; `no-changelog` label to skip). `CHANGELOG.md` and `src/changelog.json`; the app shows the notes once after an update and under Settings → What’s new. |
| REL4 | ✅ | Diagnostics shows the version and commit. |
| REL5 | 🟡 📱 | Beta builds when `CF_PAGES=1` (or `BETA=1`): `scripts/beta-lib.mjs` and `vite.config.ts` (base `/`, "next5 β", `noindex` and `robots.txt`); `src/beta.ts`; the Beta label in `TopBar`; Settings → Beta (branch, Erase beta data) and Coming next; Diagnostics → Channel. Cloudflare Pages project linked (2026-11-07). Still to check: a preview opening and installing on an iPhone. |

## 16. Stretch goals

➖ Dropped (decision 2026-11-05): favorite lineups, automatic cloud backup, and real sync. No server is wanted. Sharing a game between a coach and an assistant is done (SH1–SH6).

---

## Proposed next milestones

In priority order:

1. ~~Mid-game: swap now (D4), player status (D5), re-plan from here (D6), overtime and extra segments (D11).~~ Done.
2. ~~Planning: step through segments (G5a), manual lineups and locks (G6), auto-fill (G7), regenerate from a point (G8), swap in the plan (G9).~~ Done.
3. ~~Backup and restore (B1–B3).~~ Done.
4. ~~Stats: full per-game stats (S3), season stats (S4), CSV export (S5).~~ Done. Approximate minutes (S6) left for later (decision 2026-11-03).
5. ~~Light theme (D10)~~ Done. ~~Archive teams (M1)~~ Done. Editable positions (P1) and copying teams (M4) dropped (decision 2026-11-03).
6. ~~Hand a game to an assistant and back (SH1–SH6).~~ Done. Pre-filled text to a saved number, a QR code and an automatic return trip were dropped (decision 2026-11-05).
7. ~~Code review fixes (see `docs/plans/review-2026-11-04.md`) and releases with a changelog (REL1–REL4).~~ Done: 0.2.0 and 0.2.1 released.

Nothing else is planned. Dropped from the review (decision 2026-11-05): A1, a later player status overwriting an earlier one.

## Ideas to discuss

Ideas only. Nothing here is decided or built yet. (Added 2026-11-04.)

- ➖ **Download count:** dropped (decision 2026-11-05). N4 stays as it is: no analytics or tracking.

## Small changes requested

- [x] **Edit or delete a started game:** **Game setup** (opponent, date, Delete game) is reachable at any stage: plan → **Setup**, Game Day → **Edit** → **Game setup**, or the Final screen. Once the game has started, attendance, format and rules are hidden there, since they can't change. Deleting a started or finished game asks first and warns that its stats go too. (Requested 2026-11-03.)
- [x] **Team name in shared game files:** e.g. `next5-8u-thunder-game-2026-11-08-vs-tigers.json`, so files for several teams are easy to tell apart. (Requested 2026-11-03.)
- [x] **Team screen tab order:** Games, Roster, Settings, opening on Games. Stats was added after Roster on 2026-11-03: Games, Roster, Stats, Settings. Games is what she uses most; the roster rarely changes once it's set. (Requested 2026-11-03.)
- [x] **Consistent on-court order:** on Game Day (and wherever a lineup is listed), show players grouped Guards, then Forwards, then Centers, alphabetical by name within each group, so the order doesn't shuffle between segments when nobody is subbed. Seen in a 5-player test where the same five reordered every segment. (Requested 2026-11-03.)
- [x] **Teams screen layout:** put space between the list of teams and the "New team name" field; keep the team list at the top and pin the add-a-team field to the bottom of the screen. (Requested 2026-11-03.)
- [x] **"Something went wrong. Script error." banner when tapping Share in Safari:** a script that isn't next5's (Safari's Share sheet, or an extension) threw an error, which browsers report only as "Script error." with no details. The error banner now ignores those, and still shows next5's own errors. (Reported 2026-11-04.) Checked on an iPhone (2026-11-05).
- [x] **Top row looked a little blurry:** iOS draws a soft haze just below the clock and battery, and the top row (Help · next5 · Settings, Back, screen titles) sat inside it. next5 adds no blur itself. Every screen now starts 10px below the status bar instead of 4px. 16px was checked on an iPhone (sharp, but more space than needed), so it was trimmed to 10px. Game Day still fits one screen on every phone size tested. If it still looks soft, next steps: a solid top bar reaching up behind the status bar, then switching the status bar style to `default`. (Reported 2026-11-04.) Checked on an iPhone (2026-11-05).
- [x] **Update banner looked blurry:** pinned near the top, it was caught in the haze iOS draws under the clock and battery. It now sits near the bottom, just above each screen's own buttons. (Reported 2026-11-05.) Checked on an iPhone (2026-11-05).
- [x] **Update button did nothing until the app was force-closed:** after **Update**, the app waited for a signal from the phone that the new version had taken over, and in the iPhone Home Screen app that signal doesn't always come. It now reloads when the new version takes over, or after 3 seconds at most, and the button shows **Updating…**. Not caused by the help pages or intro. In Chrome the update worked both before and after the fix. The iPhone case can't be tested here (no Safari). (Reported 2026-11-04.) Checked on an iPhone (2026-11-05).
- [x] **Cleaner Teams screen:** removed the "Everything is saved on this phone. Version …" line from the bottom of the Teams screen. The version and the Diagnostics link are in Settings → App, and Diagnostics' Back button now returns to Settings. (Requested 2026-11-04.)
- [x] **Teams screen add field (minor, later):** change the button text from "Add team" back to "Add", and make sure the placeholder "New team name, e.g. 8U Thunder" fits in the text box without being cut off. (Requested 2026-11-03.)
- [x] **Shorten player names outside Roster:** show full names on the Roster tab and player editor, and shorten "First Last" to "First L." everywhere else (Game Setup, Plan, Game Day, Play Cards, Final, Season Stats, Practice, and shared plan text). CSV exports and backups keep the full stored name. (Requested 2026-12-11.)
