export const ALLOWED_FACULTY_EMAILS = [
  'vasuch9959@rguktn.ac.in',
  'n230121@rguktn.ac.in',
];

export const MAX_SECTION_ROLLS = 60;

export const YEARS = ['E1', 'E2', 'E3', 'E4'];

export const SEMESTERS = [
  { value: 1, label: 'Semester 1' },
  { value: 2, label: 'Semester 2' },
];

export const SESSION_TYPES = [
  { value: 'class', label: 'Class' },
  { value: 'lab', label: 'Lab' },
];

export const LAB_HOUR_OPTIONS = [1, 2, 3];
export const DEFAULT_LAB_HOURS = 3;

export const YEAR_LABELS = {
  E1: '1st Year',
  E2: '2nd Year',
  E3: '3rd Year',
  E4: '4th Year',
};

/**
 * Returns local calendar date formatted as YYYY-MM-DD (avoids UTC day shift).
 */
export function getLocalDateISO(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isAllowedFacultyEmail(email) {
  return ALLOWED_FACULTY_EMAILS.includes((email || '').trim().toLowerCase());
}
