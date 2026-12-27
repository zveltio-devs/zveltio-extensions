import { describe, expect, it } from 'bun:test';
import { addWorkingDays, fileBy, isWorkingDay, standing } from './deadline';

describe('the five working days', () => {
  it('do not count the day of issue, weekends or holidays', () => {
    expect(fileBy('2026-08-10')).toBe('2026-08-17'); // a Monday
    expect(fileBy('2026-08-07')).toBe('2026-08-14'); // a Friday; 15 August is a Saturday
    expect(fileBy('2026-04-30')).toBe('2026-05-08'); // 1 May
    expect(fileBy('2026-12-24')).toBe('2027-01-04'); // Christmas, New Year
  });

  it('know the Orthodox feasts of a year', () => {
    // Easter: 12 April 2026, 2 May 2027, 16 April 2028.
    for (const d of ['2026-04-10', '2026-04-13', '2026-06-01', '2027-04-30', '2027-05-03', '2027-06-21', '2028-04-14', '2028-04-17', '2028-06-05']) {
      expect([d, isWorkingDay(d)]).toEqual([d, false]);
    }
    expect(isWorkingDay('2027-05-04')).toBe(true);
  });

  it('say when little is left', () => {
    const by = '2026-08-17';
    expect(['2026-08-12', '2026-08-13', '2026-08-17', '2026-08-18'].map((d) => standing(by, d))).toEqual(['in_time', 'soon', 'soon', 'late']);
    expect(addWorkingDays('2026-08-13', 0)).toBe('2026-08-13');
  });
});
