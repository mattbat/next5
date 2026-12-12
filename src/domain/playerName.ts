import type { Player } from '../data/types';

/**
 * Shortens a player's name to "First L." for display outside the roster.
 * Assumes names follow "First Last" separated by a space: when a space is
 * present, keeps the first name and uses the character after the space as the
 * last initial.
 */
export function shortPlayerName(name: string): string {
  const trimmed = name.trim();
  const space = trimmed.indexOf(' ');
  if (space === -1) return trimmed;
  const first = trimmed.slice(0, space);
  const rest = trimmed.slice(space + 1).trimStart();
  const initial = Array.from(rest)[0];
  if (!initial || initial === '.') return first;
  return `${first} ${initial.toUpperCase()}.`;
}

/** Short display name for a looked-up player, leaving fallback text untouched. */
export function displayPlayerName(player: Pick<Player, 'name'> | undefined, fallback = 'Unknown'): string {
  return player ? shortPlayerName(player.name) : fallback;
}
