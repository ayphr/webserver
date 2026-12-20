import { STORAGE_KEYS, readStorage, writeStorage } from './storage';

export type HolidayPhase =
  | 'none'
  | 'season'
  | 'hanukkah'
  | 'christmas'
  | 'year_end'
  | 'new_year_eve'
  | 'new_year'
  | 'lunar_new_year'
  | 'valentines'
  | 'eid_al_fitr'
  | 'easter'
  | 'halloween'
  | 'diwali';

export type ActiveHolidayPhase = Exclude<HolidayPhase, 'none'>;

export interface HolidayNotFoundCopy {
  title: string;
  message: string;
}

type MonthDay = readonly [month: number, day: number]; // month is 0-indexed (0 = Jan, 11 = Dec)

export const SEASONAL_TOUCHES_EVENT = 'ayphr:seasonal-touches-change';

export const getSeasonalTouchesEnabled = (): boolean => {
  const raw = readStorage(STORAGE_KEYS.seasonalTouches, 'local');
  if (raw === 'false') return false;
  return true;
};

export const setSeasonalTouchesEnabled = (enabled: boolean): void => {
  writeStorage(STORAGE_KEYS.seasonalTouches, enabled ? 'true' : 'false', 'local');
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent<boolean>(SEASONAL_TOUCHES_EVENT, { detail: enabled }));
  }
};

const HOLIDAY_PARAM_MAP: Record<string, HolidayPhase> = {
  '0': 'none',
  false: 'none',
  off: 'none',
  none: 'none',
  '1': 'season',
  true: 'season',
  on: 'season',
  season: 'season',
  hanukkah: 'hanukkah',
  chanukah: 'hanukkah',
  christmas: 'christmas',
  xmas: 'christmas',
  year_end: 'year_end',
  nye: 'new_year_eve',
  new_year_eve: 'new_year_eve',
  new_year: 'new_year',
  lunar_new_year: 'lunar_new_year',
  lny: 'lunar_new_year',
  valentines: 'valentines',
  eid: 'eid_al_fitr',
  eid_al_fitr: 'eid_al_fitr',
  easter: 'easter',
  halloween: 'halloween',
  diwali: 'diwali',
};

// Verified start dates [0-indexed month, day].
const LUNAR_NEW_YEAR_DATES: Record<number, MonthDay> = {
  2025: [0, 29],
  2026: [1, 17],
  2027: [1, 6],
  2028: [0, 26],
  2029: [1, 13],
  2030: [1, 3],
};

// Approximate Umm al-Qura dates for Eid al-Fitr (varies ±1 day by moon sighting).
const EID_AL_FITR_DATES: Record<number, readonly MonthDay[]> = {
  2026: [[2, 20]],
  2027: [[2, 9]],
  2028: [[1, 26]],
  2029: [[1, 14]],
  2030: [[1, 4]],
  2031: [[0, 24]],
  2032: [[0, 14]],
  2033: [[0, 2], [11, 23]],
  2034: [[11, 12]],
  2035: [[11, 1]],
};

// Main day (Lakshmi Puja / Amavasya).
const DIWALI_DATES: Record<number, MonthDay> = {
  2025: [9, 20],
  2026: [10, 8],
  2027: [9, 29],
  2028: [9, 17],
  2029: [10, 5],
  2030: [9, 26],
  2031: [10, 14],
  2032: [10, 2],
  2033: [9, 22],
  2034: [10, 10],
  2035: [9, 30],
};

// First full day after nightfall start (8-day span).
const HANUKKAH_START_DATES: Record<number, MonthDay> = {
  2026: [11, 5], // nightfall Dec 4 through Dec 12
  2027: [11, 25], // nightfall Dec 24 through Jan 1
  2028: [11, 13], // nightfall Dec 12 through Dec 20
  2029: [11, 2], // nightfall Dec 1 through Dec 9
  2030: [11, 21], // nightfall Dec 20 through Dec 28
};

/** Anonymous Gregorian algorithm for Easter Sunday. */
const getEasterSunday = (year: number): Date => {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31) - 1;
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month, day);
};

const dayDiff = (a: Date, b: Date): number => {
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcA - utcB) / 86_400_000);
};

const isWithinDays = (date: Date, start: MonthDay, spanDays: number, year = date.getFullYear()): boolean => {
  const diff = dayDiff(date, new Date(year, start[0], start[1]));
  return diff >= 0 && diff < spanDays;
};

const readHolidayQueryOverride = (): HolidayPhase | null => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = new URLSearchParams(window.location.search).get('holiday');
    if (raw === null) return null;
    return HOLIDAY_PARAM_MAP[raw.trim().toLowerCase()] ?? null;
  } catch {
    return null;
  }
};

export const getHolidayPhase = (date: Date = new Date()): HolidayPhase => {
  const override = readHolidayQueryOverride();
  if (override !== null) return override;

  const year = date.getFullYear();
  const month = date.getMonth(); // 0 = Jan, 11 = Dec
  const day = date.getDate();

  // Fixed specific dates
  if (month === 0 && day >= 1 && day <= 2) return 'new_year';
  if (month === 1 && day === 14) return 'valentines';
  if (month === 9 && day === 31) return 'halloween';
  if (month === 11 && day >= 24 && day <= 25) return 'christmas';
  if (month === 11 && day === 31) return 'new_year_eve';

  // Movable major holidays (checked before broader seasonal windows)
  const lunarNewYear = LUNAR_NEW_YEAR_DATES[year];
  if (lunarNewYear && isWithinDays(date, lunarNewYear, 2, year)) return 'lunar_new_year';

  const eidDates = EID_AL_FITR_DATES[year];
  if (eidDates?.some((start) => isWithinDays(date, start, 2, year))) return 'eid_al_fitr';

  const easterSunday = getEasterSunday(year);
  const easterOffset = dayDiff(date, easterSunday);
  if (easterOffset >= -2 && easterOffset <= 1) return 'easter'; // Good Friday – Easter Monday

  const diwali = DIWALI_DATES[year];
  if (diwali && isWithinDays(date, diwali, 2, year)) return 'diwali';

  const hanukkahStart = HANUKKAH_START_DATES[year];
  if (hanukkahStart && isWithinDays(date, hanukkahStart, 8, year)) return 'hanukkah';

  // December seasonal windows
  if (month === 11) {
    if (day >= 26 && day <= 30) return 'year_end';
    if (day >= 1 && day <= 23) return 'season';
  }

  return 'none';
};

export const isHolidaySeason = (date: Date = new Date()): boolean =>
  getHolidayPhase(date) !== 'none';

const SEASON_SUBTITLES = (displayName: string): string[] => [
  `Happy holidays, ${displayName}. What are we tackling?`,
  'Season’s greetings. How can I help?',
  'Wrapping up the year together.',
  'Gift list, menu plan, or data question?',
  'Let’s check a few things off before the break.',
  'Warm wishes — what’s on your mind?',
  'What can Iris help you wrap up today?',
  'Ready when you are, holiday edition.',
  'Need a hand with holiday plans?',
  'Let’s make the season a little smoother.',
  'Sorting out gifts, travel, or year-end notes?',
  'Let’s get things sorted before the festivities.',
  'What are we celebrating or solving today?',
  'Taking a calm moment before the holidays?',
  'Let’s turn year-end data into clear answers.',
  'Bright ideas welcome — what should we explore?',
  'How can Iris make the holidays easier?',
  'Where should we start this festive season?',
  'Finishing strong before the holidays.',
  'Here to help keep the season easy.',
  'What’s still on your December list?',
  'Let’s tie up any loose ends.',
  'Wishing you a light and easy day. Ask away.',
  'Planning something festive?',
];

const HANUKKAH_SUBTITLES = (displayName: string): string[] => [
  `Happy Hanukkah, ${displayName}.`,
  'Wishing you a bright Festival of Lights.',
  'Eight nights of light — how can I help?',
  'Need a recipe, gift idea, or quick answer?',
  'Warm wishes for Hanukkah. Ask me anything.',
  'Here for the calm moments during the celebrations.',
  'Wishing you joy and good company tonight.',
  'Chag Sameach — what’s on your mind?',
  ...SEASON_SUBTITLES(displayName).slice(0, 6),
];

const CHRISTMAS_SUBTITLES = (displayName: string): string[] => [
  `Merry Christmas, ${displayName}.`,
  'Warm holiday wishes — I’m here if you need a hand.',
  'Hope the day is off to a great start.',
  'Need a quick recipe, message, or game idea?',
  'Taking a quiet break? Ask me anything.',
  'Here for the calm moments between celebrations.',
  'Wishing you good company and easy days.',
  'Season’s greetings from Iris.',
  ...SEASON_SUBTITLES(displayName).slice(0, 10),
];

const YEAR_END_SUBTITLES = (displayName: string): string[] => [
  `Wrapping up the year, ${displayName}?`,
  'Looking back on the year, or planning the next?',
  'Good time to sort notes and look ahead.',
  'Let’s turn a year of data into insights.',
  'Between holidays — what should we explore?',
  'Setting up next year’s plans?',
  'Tie up the last few loose ends with me.',
  'Ready for a year-end recap?',
  'Easy pace today — what’s on your mind?',
  'What would you like to carry into next year?',
  'Let’s organize what’s next.',
  'Taking stock before the calendar flips?',
  'How can Iris help you close out the year?',
  'What did we learn this year?',
];

const NEW_YEAR_EVE_SUBTITLES = (displayName: string): string[] => [
  `Almost a new year, ${displayName}.`,
  'Ready for the countdown?',
  'One last chat before the calendar flips.',
  'Want to recap the year together?',
  'Drafting resolutions or tonight’s plans?',
  'Closing out the year cleanly.',
  'What’s coming with you into next year?',
  'Here’s to a bright year ahead — ask away.',
  ...YEAR_END_SUBTITLES(displayName).slice(0, 8),
];

const NEW_YEAR_SUBTITLES = (displayName: string): string[] => [
  `Happy New Year, ${displayName}.`,
  'Fresh calendar — what should we tackle first?',
  'Here’s to a fresh start. How can I help?',
  'New year, clean slate. What’s the plan?',
  'What are we curious about this year?',
  'Ready to set the tone for the year ahead?',
  'First big question of the year?',
  'Let’s start the year off right.',
  'Mapping out your first week back?',
  'What would you like to build or learn this year?',
  'Good to see you in the new year.',
  'Wishing you a calm, productive year ahead.',
  'Where should we begin this year?',
  'Let’s turn new goals into clear steps.',
];

const LUNAR_NEW_YEAR_SUBTITLES = (displayName: string): string[] => [
  `Happy Lunar New Year, ${displayName}.`,
  'Wishing you good fortune and a bright year ahead.',
  'Fresh start, new cycle — what’s the plan?',
  'Here’s to health, luck, and clear answers.',
  'Taking a break for the celebrations? Ask away.',
  'Need a menu idea, greeting, or quick answer?',
  'Wishing you and yours a prosperous new year.',
  'What are we kicking off for the new year?',
  'Good company and bright days ahead.',
  'Ready when you are — happy Lunar New Year.',
];

const VALENTINES_SUBTITLES = (displayName: string): string[] => [
  `Happy Valentine’s Day, ${displayName}.`,
  'Need a thoughtful note or last-minute plan?',
  'Helping with dinner ideas, cards, or everyday questions.',
  'Short message, playlist, or data dive?',
  'Wishing you a warm day with the people you love.',
  'What can Iris help you plan today?',
  'Big gestures or small errands — I’m here.',
  'Ready when you are.',
  'Drafting something heartfelt?',
  'Easy answers for a sweet day.',
];

const EID_AL_FITR_SUBTITLES = (displayName: string): string[] => [
  `Eid Mubarak, ${displayName}.`,
  'Wishing you peace, joy, and good company.',
  'Hope the celebrations are off to a wonderful start.',
  'Need a recipe, greeting, or quick hand today?',
  'Warm wishes from Iris — ask me anything.',
  'Here for the quiet moments between gatherings.',
  'Wishing you a bright and joyful Eid.',
  'What’s on your mind today?',
  'Celebrating with family and friends? Happy Eid.',
  'Ready whenever you need a hand.',
];

const EASTER_SUBTITLES = (displayName: string): string[] => [
  `Happy Easter, ${displayName}.`,
  'Enjoying the long weekend?',
  'Need a brunch plan, recipe, or quick answer?',
  'Taking things at an easy pace today?',
  'Wishing you a calm, happy long weekend.',
  'Here if you want to explore something or plan ahead.',
  'Ready when you are — no rush today.',
  'What’s on your long-weekend list?',
  'Warm wishes from Iris.',
  'Let’s tackle something small or save it for Tuesday.',
];

const HALLOWEEN_SUBTITLES = (displayName: string): string[] => [
  `Happy Halloween, ${displayName}.`,
  'No tricks, just clear answers.',
  'Need a costume idea, movie pick, or spooky trivia?',
  'What mysteries are we solving tonight?',
  'Ready to dig into the data — scary or not.',
  'Hope tonight is equal parts fun and cozy.',
  'Ask me anything (ghosts optional).',
  'Planning a night out or staying in?',
  'Let’s investigate something interesting.',
  'What’s lurking on your to-do list?',
];

const DIWALI_SUBTITLES = (displayName: string): string[] => [
  `Happy Diwali, ${displayName}.`,
  'Wishing you a bright and joyful Festival of Lights.',
  'May the year ahead be full of clarity and warmth.',
  'Need a message, recipe, or celebration idea?',
  'Warm wishes from Iris — ask away.',
  'Here for the calm moments during the festivities.',
  'Wishing you light, luck, and good company.',
  'What can I help you with today?',
  'Bright days ahead — what should we explore?',
  'Celebrating with family? Happy Diwali.',
];

export const getHolidayChatSubtitles = (
  displayName: string,
  phase: ActiveHolidayPhase,
): string[] => {
  switch (phase) {
    case 'hanukkah':
      return HANUKKAH_SUBTITLES(displayName);
    case 'christmas':
      return CHRISTMAS_SUBTITLES(displayName);
    case 'year_end':
      return YEAR_END_SUBTITLES(displayName);
    case 'new_year_eve':
      return NEW_YEAR_EVE_SUBTITLES(displayName);
    case 'new_year':
      return NEW_YEAR_SUBTITLES(displayName);
    case 'lunar_new_year':
      return LUNAR_NEW_YEAR_SUBTITLES(displayName);
    case 'valentines':
      return VALENTINES_SUBTITLES(displayName);
    case 'eid_al_fitr':
      return EID_AL_FITR_SUBTITLES(displayName);
    case 'easter':
      return EASTER_SUBTITLES(displayName);
    case 'halloween':
      return HALLOWEEN_SUBTITLES(displayName);
    case 'diwali':
      return DIWALI_SUBTITLES(displayName);
    case 'season':
      return SEASON_SUBTITLES(displayName);
  }
};

export const getHolidayComposerPlaceholder = (phase: HolidayPhase): string => {
  switch (phase) {
    case 'season':
      return 'Ask Iris — or draft a holiday plan';
    case 'hanukkah':
      return 'Ask Iris — happy Hanukkah';
    case 'christmas':
      return 'Ask Iris — happy holidays';
    case 'year_end':
      return 'Ask Iris — wrap up the year';
    case 'new_year_eve':
      return 'Ask Iris — ready for the new year?';
    case 'new_year':
      return 'Ask Iris — happy new year';
    case 'lunar_new_year':
      return 'Ask Iris — happy Lunar New Year';
    case 'valentines':
      return 'Ask Iris — draft a note or plan';
    case 'eid_al_fitr':
      return 'Ask Iris — Eid Mubarak';
    case 'easter':
      return 'Ask Iris — happy long weekend';
    case 'halloween':
      return 'Ask Iris — no tricks, just answers';
    case 'diwali':
      return 'Ask Iris — happy Diwali';
    case 'none':
      return 'Ask Iris';
  }
};

export const getHolidayOverviewGreeting = (phase: HolidayPhase): string | null => {
  switch (phase) {
    case 'season':
      return 'Happy holidays';
    case 'hanukkah':
      return 'Happy Hanukkah';
    case 'christmas':
      return 'Merry Christmas';
    case 'year_end':
      return 'Wrapping up the year';
    case 'new_year_eve':
      return 'Happy New Year’s Eve';
    case 'new_year':
      return 'Happy New Year';
    case 'lunar_new_year':
      return 'Happy Lunar New Year';
    case 'valentines':
      return 'Happy Valentine’s Day';
    case 'eid_al_fitr':
      return 'Eid Mubarak';
    case 'easter':
      return 'Happy Easter';
    case 'halloween':
      return 'Happy Halloween';
    case 'diwali':
      return 'Happy Diwali';
    case 'none':
      return null;
  }
};

export const getHolidayNotFoundCopy = (phase: HolidayPhase): HolidayNotFoundCopy | null => {
  switch (phase) {
    case 'season':
      return {
        title: 'Page not found',
        message: 'Even during the holidays, this route didn’t make the list.',
      };
    case 'hanukkah':
      return {
        title: 'Page not found',
        message: 'Not even eight nights of searching turned up this page.',
      };
    case 'christmas':
      return {
        title: 'Page not found',
        message: 'Nothing wrapped up at this route — it may have moved.',
      };
    case 'year_end':
      return {
        title: 'Page not found',
        message: 'Looks like this page wrapped up early for the year.',
      };
    case 'new_year_eve':
      return {
        title: 'Page not found',
        message: 'This page didn’t make it to the countdown.',
      };
    case 'new_year':
      return {
        title: 'Page not found',
        message: 'New year, clean slate — this route doesn’t exist anymore.',
      };
    case 'lunar_new_year':
      return {
        title: 'Page not found',
        message: 'This page slipped out before the new year started.',
      };
    case 'valentines':
      return {
        title: 'Page not found',
        message: 'No match found at this address.',
      };
    case 'eid_al_fitr':
      return {
        title: 'Page not found',
        message: 'Eid Mubarak — though this page seems to be out celebrating.',
      };
    case 'easter':
      return {
        title: 'Page not found',
        message: 'We looked everywhere, but this page is still hidden.',
      };
    case 'halloween':
      return {
        title: 'Page not found',
        message: 'Boo — this page vanished into thin air.',
      };
    case 'diwali':
      return {
        title: 'Page not found',
        message: 'Even with all the lights on, we couldn’t spot this page.',
      };
    case 'none':
      return null;
  }
};
