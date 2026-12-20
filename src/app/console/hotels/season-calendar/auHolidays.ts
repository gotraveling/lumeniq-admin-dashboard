/**
 * Australian school and public holidays for the season calendar, Dec 2026 to
 * Dec 2027. Official government sources only, never guessed. Update by hand
 * when a state publishes new dates, and bump HOLIDAYS_CHECKED.
 *
 * School holidays: first to last day of the break as the source states it.
 * Rows marked "from term dates" are the day after a term ends to the day
 * before the next one starts, read off the same official page.
 * A break whose end the source has not published yet is entered as its start
 * day only (name says "starts"), rather than with an invented end.
 *
 * Not included because no official page could be read when this was checked
 * (29 Nov 2026): ACT/TAS/NT dates, VIC Christmas/Boxing Day 2026 (Business
 * Victoria page refuses automated reads), SA Department for Education page
 * (SafeWork SA's page is used instead; it lists school holidays "for reference").
 */

export type Span = { name: string; start: string; end: string };

export const HOLIDAYS_CHECKED = '29 Nov 2026';

export const SCHOOL_HOLIDAYS: Record<string, Span[]> = {
  // NSW Eastern division. Sources:
  // https://education.nsw.gov.au/schooling/calendars/2026 (summer 2026-27)
  // https://education.nsw.gov.au/schooling/calendars/future-and-past-nsw-term-and-vacation-dates (2027)
  NSW: [
    { name: 'NSW summer holidays (Eastern division)', start: '2026-12-18', end: '2027-01-27' },
    { name: 'NSW autumn holidays', start: '2027-04-12', end: '2027-04-23' },
    { name: 'NSW winter holidays', start: '2027-07-05', end: '2027-07-16' },
    { name: 'NSW spring holidays', start: '2027-09-27', end: '2027-10-08' },
    { name: 'NSW summer holidays (Eastern division)', start: '2027-12-21', end: '2028-01-28' },
  ],
  // Source: https://www.vic.gov.au/school-term-dates-and-holidays-victoria
  // (2027 breaks from term dates)
  VIC: [
    { name: 'VIC summer holidays', start: '2026-12-21', end: '2027-01-27' },
    { name: 'VIC Term 1 holidays', start: '2027-03-26', end: '2027-04-11' },
    { name: 'VIC Term 2 holidays', start: '2027-06-26', end: '2027-07-11' },
    { name: 'VIC Term 3 holidays', start: '2027-09-18', end: '2027-10-03' },
    { name: 'VIC summer holidays starts (end not yet published)', start: '2027-12-18', end: '2027-12-18' },
  ],
  // Sources: https://education.qld.gov.au/about-us/calendar/term-dates (summer 2026-27)
  // https://education.qld.gov.au/about-us/calendar/future-dates (2027)
  QLD: [
    { name: 'QLD summer holidays', start: '2026-12-12', end: '2027-01-26' },
    { name: 'QLD Term 1 holidays', start: '2027-03-26', end: '2027-04-11' },
    { name: 'QLD Term 2 holidays', start: '2027-06-26', end: '2027-07-11' },
    { name: 'QLD Term 3 holidays', start: '2027-09-18', end: '2027-10-04' },
    { name: 'QLD summer holidays', start: '2027-12-11', end: '2028-01-23' },
  ],
  // Source: https://www.education.wa.edu.au/future-term-dates
  // (summer 2026-27 from term dates)
  WA: [
    { name: 'WA summer holidays', start: '2026-12-18', end: '2027-01-31' },
    { name: 'WA Term 1 break', start: '2027-04-10', end: '2027-04-25' },
    { name: 'WA Term 2 break', start: '2027-07-03', end: '2027-07-18' },
    { name: 'WA Term 3 break', start: '2027-09-25', end: '2027-10-10' },
    { name: 'WA summer holidays starts (end not yet published)', start: '2027-12-17', end: '2027-12-17' },
  ],
  // Source: https://www.safework.sa.gov.au/resources/public-holidays (school holidays listed for reference)
  SA: [
    { name: 'SA summer holidays', start: '2026-12-12', end: '2027-01-27' },
    { name: 'SA Term 1 holidays', start: '2027-04-10', end: '2027-04-25' },
    { name: 'SA Term 2 holidays', start: '2027-07-03', end: '2027-07-18' },
    { name: 'SA Term 3 holidays', start: '2027-09-25', end: '2027-10-10' },
    { name: 'SA summer holidays', start: '2027-12-11', end: '2028-01-30' },
  ],
};

// Sources (each date read on the state pages that list it):
// https://www.nsw.gov.au/about-nsw/public-holidays
// https://www.mcv.vic.gov.au/sites/default/files/2026-08/MCV_2027_Calendar.pdf (VIC 2027)
// https://www.qld.gov.au/recreation/travel/holidays/public
// https://www.wa.gov.au/service/employment/workplace-arrangements/public-holidays-western-australia
// https://www.safework.sa.gov.au/resources/public-holidays
const day = (name: string, d: string): Span => ({ name, start: d, end: d });
export const PUBLIC_HOLIDAYS: Span[] = [
  day('Christmas Day (NSW, QLD, WA, SA)', '2026-12-25'),
  day('Boxing Day (NSW, QLD, WA, SA)', '2026-12-26'),
  day('Boxing Day extra day (NSW, QLD, WA, SA)', '2026-12-28'),
  day('New Year’s Day', '2027-01-01'),
  day('Australia Day', '2027-01-26'),
  day('Good Friday', '2027-03-26'),
  day('Easter Monday', '2027-03-29'),
  day('Anzac Day', '2027-04-25'),
  day('Anzac Day extra day (NSW, QLD, WA)', '2027-04-26'),
  day('King’s Birthday (NSW, VIC, SA)', '2027-06-14'),
  day('King’s Birthday (WA)', '2027-09-27'),
  day('King’s Birthday (QLD)', '2027-10-04'),
  day('Christmas Day', '2027-12-25'),
  day('Boxing Day', '2027-12-26'),
  day('Christmas Day extra day', '2027-12-27'),
  day('Boxing Day extra day', '2027-12-28'),
];
