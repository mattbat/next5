export type TeamTab = 'games' | 'practice' | 'roster' | 'stats' | 'settings';

const TAB_KEY = 'next5.teamTab.';

/** The tab last open on this team during this visit; Games the first time. */
export function lastTeamTab(teamId: string): TeamTab {
  try {
    const tab = sessionStorage.getItem(TAB_KEY + teamId);
    if (tab === 'practice' || tab === 'roster' || tab === 'stats' || tab === 'settings') return tab;
  } catch {
    // Storage unavailable.
  }
  return 'games';
}

/** Sets the tab to open next time this team screen renders. */
export function rememberTeamTab(teamId: string, tab: TeamTab): void {
  try {
    sessionStorage.setItem(TAB_KEY + teamId, tab);
  } catch {
    // Storage unavailable.
  }
}

/** Opens the team on Games next time, e.g. after archiving or deleting it from Settings. */
export function forgetTeamTab(teamId: string): void {
  try {
    sessionStorage.removeItem(TAB_KEY + teamId);
  } catch {
    // Storage unavailable.
  }
}
