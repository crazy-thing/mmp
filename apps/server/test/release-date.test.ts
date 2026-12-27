import { describe, expect, it } from 'vitest';
import { parseReleaseDate, sortByDateDesc } from '../../panel/src/release-date';

const release = (name: string, displayDate: string, createdAt = '2026-01-01T12:00:00.000Z') => ({ name, displayDate, createdAt });
const names = (list: { name: string }[]) => list.map((r) => r.name);

describe('version dates in the panel', () => {
  it('reads the ways dates get typed', () => {
    const day = new Date(2025, 11, 13).getTime();
    for (const text of ['December 13th, 2025', 'December 13, 2025', 'December 13rd, 2025', 'Dec 13 2025']) expect(parseReleaseDate(text)).toBe(day);
    for (const text of ['', 'soon', 'December 13th']) expect(parseReleaseDate(text)).toBeNull();
  });

  it('puts the newest date first whatever the version number, then the higher version', () => {
    const list = [
      release('v2.0.0', 'March 5th, 2025'),
      release('v1.9', 'August 1st, 2025'),
      release('v1.5.0', 'August 17th, 2026'),
      release('v1.5.10', 'August 17th, 2026'),
    ];
    expect(names(sortByDateDesc(list))).toEqual(['v1.5.10', 'v1.5.0', 'v1.9', 'v2.0.0']);
  });

  it('goes by the day a version was added when its date is missing', () => {
    const list = [release('old', 'June 1st, 2026'), release('undated', '', '2026-07-01T12:00:00.000Z'), release('new', 'August 1st, 2026')];
    expect(names(sortByDateDesc(list))).toEqual(['new', 'undated', 'old']);
  });
});
