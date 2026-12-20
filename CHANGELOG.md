# Changelog

What changed in each release of next5, in plain words for coaches. Newest first. The app shows the same notes under Settings → What’s new, and once after each update.

Changes that are merged but not released yet wait as notes in [`changes/`](changes/README.md). See "Releases" in the README for how a release is made.

## 0.11.2 (2026-12-20)

### Improved

- Plan warnings now collapse into a single compact Heads up bar by default instead of stacking across the screen. Tap to expand grouped explanations (including when an unbalanced roster makes Balance skill unavoidable) with direct actions to turn off Balance skill, jump to flagged segments, clear locks, shuffle, or edit roster ratings.

## 0.11.1 (2026-12-19)

### Improved

- Play cards now save independently for each segment instead of sharing one layout across every segment with the same five players, so you can rotate players into new spots later in the game. Swapping one player drops the sub right into that player's spot, and shuffling or re-planning keeps your chosen formations with fresh spacing for the new group.

## 0.11.0 (2026-12-18)

### New

- Peek at upcoming (or earlier) practice blocks while running practice: tap any block in the top strip — or tap Up next — to check drills, groups, equipment, coaching notes and Play cards without interrupting the live timer, then tap Live or Return to live to jump back.

### Improved

- Practice mode now keeps your screen awake throughout practice — on both the practice plan and the live timer — and automatically re-acquires the wake lock if the phone drops it.

## 0.10.2 (2026-12-13)

### Improved

- Faster lineup generation and smoother practice timer audio with lower memory use on your phone.

## 0.10.1 (2026-12-12)

### Improved

- Updated the in-app guide and refreshed all help screenshots for the redesigned Game Day screen, Play cards (Offense, Defense zone overlays, and Inbounding Stack), printable 8.5 × 11 game overview PDF, and Practice planning.

## 0.10.0 (2026-12-12)

### New

- Export a printable 8.5 × 11 game overview PDF from Share game or the Plan grid (Half 1 on top, Half 2 on bottom, with connected quarter pairs and your saved play-card edits). Custom inbounding stack order now stays intact when switching between baseline and sideline stacks.

### Improved

- Cleaner Game Day screen: **Up next** now mirrors **On court** with all five players aligned slot-for-slot (highlighting incoming subs with a red **for** pill for who they replace, plus staying players and a **Play cards** button for the upcoming rotation). Tap any quarter segment at the top to peek at past or upcoming segments without leaving the live game.
- Cleaner player actions sheet on Game Day: shows the player's jersey number and status pill at the top, a compact one-line **Rest** card with **1**, **2**, or **3** segment buttons that never wrap, and a clearer **Injured or leaving** action.
- Player names now show as first name and last initial (for example, "Maya L.") everywhere outside the Roster tab, keeping lineups, play cards, stats, and practice screens easy to scan.

## 0.9.0 (2026-12-07)

### New

- Play cards during practice and sideline inbounding stacks: tap **Play cards** on any drill while running practice to walk through Offense, Defense and the Inbounding Stack (starting with formation-adapted Guard, Forward and Center labels, with **Players** to pick up to 5 players or fill from Team A / Team B). The Inbounding Stack now also includes **Left side** and **Right side** sideline setups midway between half-court and the 3-point arc.
- Zone defense play cards can now show semi-transparent player zones (**Zones: On**) and a movable basketball (drag it on the court or tap L Corner, L Wing, Top, R Wing, R Corner) to demonstrate how 2-3, 3-2, and Box & 1 zones shift with the ball while the Box & 1 spy stays put.

### Improved

- When you sub a player out during a segment, only the player who finishes the segment on the court gets credit for it — so adjusting a lineup right after tapping Next no longer credits players who didn't play.

## 0.8.0 (2026-12-05)

### New

- Play cards for every lineup: tap Play cards on the Plan or Game Day screen to swipe through Offense (1-2-2 / 2-2-1), Defense (2-3 Zone, 3-2 Zone, Box & 1), and Inbounding Stack (with Left/Right lane, toggleable cut arrows, and Play all / Step 1→4 animation), drag players freely, and tap Reset to snap back to standard spacing.

## 0.7.1 (2026-12-01)

### Improved

- Apple Watch taps at 1 minute left and time's up are now on by default. New coaches are asked in the welcome cards; if you set up before, next5 asks the first time you tap Start practice. Turn them off in Settings → Practice timer.

## 0.7.0 (2026-12-01)

### New

- See at a glance whether practice will finish on time: the timer shows how many minutes ahead or behind you are, and so does your Apple Watch. It goes by the time of day, so a late start or a long pause counts.

### Fixed

- Practice beeps now play on iPhone, even with the silent switch on or the phone locked. Pick a beep, whistle, chime or buzzer, and test it, in Settings → Practice timer. With the phone locked, the lock screen and your Apple Watch show the drill, when it ends, what’s next and each station’s coach, and the watch’s ⏯ and ⏭ buttons pause the clock or go to the next drill. Turn on “Tap my Apple Watch at 1 minute left and time’s up” there to feel those on your wrist.

## 0.6.1 (2026-11-25)

### Fixed

- Equipment with the amount in brackets, like “Balls (1 per 2 players)”, now shows correctly on the Bring list instead of “Balls (1”.

## 0.6.0 (2026-11-25)

### New

- Share one detailed Coaches’ plan, as text or as a PDF made for your phone: every drill with its start and end time, coach, players, equipment and coaching points, so a coach can run practice from it alone. Rotating stations list who is where in each rotation. Web links in coaching points are now tappable. The separate station cards are gone, and the parent one-pager is now called Parents.

## 0.5.0 (2026-11-25)

### New

- Practice stations can now be set to Custom: pick exactly which players go to a drill, for example guards at one station and centers at another. Each player can be in one drill at a time.
- Stations can rotate: tap Rotate on a block with several stations and its time is split evenly between them, with a double beep when it’s time to move to the next station. Parallel (the default) keeps everyone at one station for the whole block.

### Fixed

- A new practice no longer scrolls sideways on a narrow iPhone, and the Date and Start boxes are the same height. The drill filters now sit in up to three rows, so there's less sideways scrolling to find a tag.
- Swiping up or down on a pop-up (like choosing players for a drill) no longer scrolls the screen behind it.

## 0.4.0 (2026-11-12)

### New

- Plan practices on the new Practice tab: pick drills from your drill library (or start from about 20 starter drills), run stations with several coaches, drag drills into order, split balanced scrimmage teams, see one equipment list, share the plan with coaches and parents, see which drills won’t finish on time if it runs long, run it with a timer (with Undo for a wrong tap), and see how much time the season has spent on each kind of drill.

## 0.3.0 (2026-11-06)

### New

- Undo now takes back the last thing you did on game day, not just Next: a sub, an injury or rest, a late arrival, a re-plan or overtime.

### Improved

- When playing time can’t be equal, the warning says whether your locks, the position requirement or players being out is the likely reason.

## 0.2.1 (2026-11-05)

### Fixed

- The “new version is ready” message is no longer blurry: it now appears near the bottom of the screen.

## 0.2.0 (2026-11-05)

### New

- End a game early when time runs out: Edit → End game now. Only the segments played count, and Undo end of game brings it back.
- See the whole plan during a game: Edit → See full plan opens it at the lineup on the court now.
- Share the plan as text from the Grid view, for Messages, Notes or printing.
- See what changed in each update: a short note after updating, and Settings → What’s new.

### Improved

- Shared games show dates like “Sat, Nov 7”.
- Jersey numbers in the IN and OUT pairs, and a warning when two players have the same name.
- Positions show as G, F and C boxes on Game Day, the plan, the roster and the stats, and the bench shows what each player can play.
- Replace everything names any teams on this phone that aren’t in the backup and would be deleted.
- next5 says when the phone won’t keep the screen on, and how to set Auto-Lock to Never.

### Fixed

- Balance skill now judges players at the position they’re shown at, so it no longer warns about lineups it could have avoided.
- A damaged backup file or shared game is turned away with a message instead of causing problems later.
- Sending in someone else at the next sub now sticks when you re-plan later, and a re-plan never gets stuck on an earlier pick.
- The update message no longer appears during a game after moving between screens.

## 0.1.0 (2026-11-04)

### New

- Plan fair rotations that cover your positions, and run them on game day with one tap per sub.
- Change things during a game: sub out now, injuries, rests, late arrivals, re-planning and overtime.
- Lock players in or out, swap, and redo part of the plan before a game.
- Game and season stats, with CSV export.
- Share a game with an assistant by text link or AirDrop, at any point.
- Back up and restore your teams, light and dark appearance, archived teams, in-app help and a first-run intro.
