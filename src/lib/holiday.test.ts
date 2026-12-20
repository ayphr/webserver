import { describe, expect, test } from 'bun:test';
import {
  getHolidayChatSubtitles,
  getHolidayComposerPlaceholder,
  getHolidayNotFoundCopy,
  getHolidayOverviewGreeting,
  getHolidayPhase,
  isHolidaySeason,
  type ActiveHolidayPhase,
} from './holiday';

const ACTIVE_PHASES: ActiveHolidayPhase[] = [
  'season',
  'hanukkah',
  'christmas',
  'year_end',
  'new_year_eve',
  'new_year',
  'lunar_new_year',
  'valentines',
  'eid_al_fitr',
  'easter',
  'halloween',
  'diwali',
];

describe('holiday helpers', () => {
  test('detects December and early January phases', () => {
    expect(getHolidayPhase(new Date(2026, 10, 30))).toBe('none');
    expect(getHolidayPhase(new Date(2026, 11, 1))).toBe('season');
    expect(getHolidayPhase(new Date(2026, 11, 23))).toBe('season');
    expect(getHolidayPhase(new Date(2026, 11, 24))).toBe('christmas');
    expect(getHolidayPhase(new Date(2026, 11, 25))).toBe('christmas');
    expect(getHolidayPhase(new Date(2026, 11, 26))).toBe('year_end');
    expect(getHolidayPhase(new Date(2026, 11, 30))).toBe('year_end');
    expect(getHolidayPhase(new Date(2026, 11, 31))).toBe('new_year_eve');
    expect(getHolidayPhase(new Date(2027, 0, 1))).toBe('new_year');
    expect(getHolidayPhase(new Date(2027, 0, 2))).toBe('new_year');
    expect(getHolidayPhase(new Date(2027, 0, 3))).toBe('none');
  });

  test('detects major holidays throughout the year', () => {
    expect(getHolidayPhase(new Date(2026, 1, 14))).toBe('valentines');
    expect(getHolidayPhase(new Date(2026, 1, 17))).toBe('lunar_new_year');
    expect(getHolidayPhase(new Date(2026, 2, 20))).toBe('eid_al_fitr');
    expect(getHolidayPhase(new Date(2026, 3, 3))).toBe('easter');
    expect(getHolidayPhase(new Date(2026, 3, 5))).toBe('easter');
    expect(getHolidayPhase(new Date(2026, 3, 6))).toBe('easter');
    expect(getHolidayPhase(new Date(2026, 9, 31))).toBe('halloween');
    expect(getHolidayPhase(new Date(2026, 10, 8))).toBe('diwali');
    expect(getHolidayPhase(new Date(2026, 11, 6))).toBe('hanukkah');
  });

  test('isHolidaySeason reflects non-none phases', () => {
    expect(isHolidaySeason(new Date(2026, 6, 15))).toBe(false);
    expect(isHolidaySeason(new Date(2026, 11, 21))).toBe(true);
    expect(isHolidaySeason(new Date(2026, 10, 8))).toBe(true);
    expect(isHolidaySeason(new Date(2027, 0, 3))).toBe(false);
  });

  test('returns personalized hemisphere-neutral subtitles for every active phase', () => {
    for (const phase of ACTIVE_PHASES) {
      const lines = getHolidayChatSubtitles('Alex', phase);
      expect(lines.length).toBeGreaterThanOrEqual(10);
      expect(lines.some((line) => line.includes('Alex'))).toBe(true);
      expect(lines.some((line) => /\b(snow|snowflake|winter|fireplace)\b/i.test(line))).toBe(false);
    }
  });

  test('returns matching composer placeholders for every phase', () => {
    expect(getHolidayComposerPlaceholder('none')).toBe('Ask Iris');
    for (const phase of ACTIVE_PHASES) {
      expect(getHolidayComposerPlaceholder(phase)).toContain('Ask Iris');
    }
  });

  test('returns overview greeting and 404 copy for every active phase', () => {
    expect(getHolidayOverviewGreeting('none')).toBeNull();
    expect(getHolidayNotFoundCopy('none')).toBeNull();
    for (const phase of ACTIVE_PHASES) {
      expect(getHolidayOverviewGreeting(phase)).toBeTruthy();
      const copy = getHolidayNotFoundCopy(phase);
      expect(copy?.title).toBeTruthy();
      expect(copy?.message).toBeTruthy();
    }
  });
});
