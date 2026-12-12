/**
 * Screenshots used by the in-app help and the first-run intro (H-1, H-3).
 * Made by `npm run screenshots` (scripts/screens/capture.spec.ts) from the
 * demo team, in both themes, as public/help/<name>-<theme>.webp.
 */
export const SHOTS = {
  teams: 'The Teams screen with the Demo Hoopers team',
  roster: 'A team’s Roster tab listing players with their positions',
  player: 'Editing a player: name, number, and a skill level for each position',
  'team-settings': 'A team’s Settings tab: position requirement and default game format',
  setup: 'Game setup: opponent, date, and who is attending',
  plan: 'The plan for one segment: five players on the court with positions, Play cards, and the bench',
  'plan-player': 'Options for one player in the plan: swap, lock in or lock out',
  'plan-notice': 'After locking a player out: a note saying which other lineups changed, with Undo',
  'plan-grid': 'The rotation grid: players down the side, segments across, position letters in each cell',
  'playcards-offense': 'Play cards — Offense: half court with 1-2-2 / 2-2-1 formations and draggable players',
  'playcards-defense': 'Play cards — Defense: 2-3 Zone with zone overlays and movable basketball',
  'playcards-stack': 'Play cards — Inbounding Stack: lane and sideline setups with directional cut arrows',
  share: 'The Share game sheet: Text a link, AirDrop a file, or Game overview (PDF)',
  gameday: 'Game Day: segment strip at the top, On court and mirrored Up next cards, and the Next button',
  'gameday-player': 'Tapping a player on game day: Sub out now, Rest for 1, 2 or 3 segments, or Injured or leaving',
  replan: 'Re-plan preview: the upcoming lineups that change, with new players highlighted',
  'gameday-menu': 'The Game Day Edit menu: re-plan, overtime, share, and every player’s status',
  final: 'The Final screen: segments planned, played and sat for each player',
  stats: 'Season stats on the team’s Stats tab',
  'practice-plan': 'Planning a practice: drills with minutes, rotating stations, and scrimmage teams',
  'practice-run': 'Running a practice: drill countdown, practice pace, coaching points, and Play cards',
  settings: 'Settings: appearance, practice timer, back up, restore and updates',
  receive: 'Opening a shared game: what it is and Open here',
} as const;

export type ShotName = keyof typeof SHOTS;

/** Every screenshot is a full iPhone 17 screen, in CSS pixels. */
export const SHOT_SIZE = { width: 402, height: 874 } as const;

export function shotUrl(name: ShotName, theme: 'dark' | 'light'): string {
  return `${import.meta.env.BASE_URL}help/${name}-${theme}.webp`;
}
