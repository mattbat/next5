import { describe, expect, it } from 'vitest';
import { displayPlayerName, shortPlayerName } from './playerName';

describe('shortPlayerName', () => {
  it('shortens "First Last" to "First L."', () => {
    expect(shortPlayerName('Maya Lin')).toBe('Maya L.');
    expect(shortPlayerName('Avery Brooks')).toBe('Avery B.');
  });

  it('leaves single-word names unchanged', () => {
    expect(shortPlayerName('Avery')).toBe('Avery');
    expect(shortPlayerName('  Avery  ')).toBe('Avery');
  });

  it('keeps an already-shortened last initial without adding a second period', () => {
    expect(shortPlayerName('Avery B.')).toBe('Avery B.');
    expect(shortPlayerName('Avery B')).toBe('Avery B.');
  });

  it('handles extra spaces, lowercase initials, and multi-part names', () => {
    expect(shortPlayerName('  Maya   lin  ')).toBe('Maya L.');
    expect(shortPlayerName('Maya Anne Lin')).toBe('Maya A.');
    expect(shortPlayerName('José álvarez')).toBe('José Á.');
  });

  it('handles empty strings and stray punctuation cleanly', () => {
    expect(shortPlayerName('')).toBe('');
    expect(shortPlayerName('   ')).toBe('');
    expect(shortPlayerName('Maya .')).toBe('Maya');
  });
});

describe('displayPlayerName', () => {
  it('shortens a found player and leaves fallback strings untouched', () => {
    expect(displayPlayerName({ name: 'Maya Lin' })).toBe('Maya L.');
    expect(displayPlayerName(undefined)).toBe('Unknown');
    expect(displayPlayerName(undefined, 'That player')).toBe('That player');
  });
});
