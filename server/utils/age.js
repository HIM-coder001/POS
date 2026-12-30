const { eatDateString } = require('./dates');

const MIN_AGE_YEARS = 18;
const DATE_PREFIX = /^(\d{4})-(\d{2})-(\d{2})(?:$|T|\s)/;

function utcDate(y, m, d) {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date;
}

function parseDateOfBirth(value) {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return utcDate(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate());
  }
  const raw = String(value).trim();
  if (!raw) return null;
  const match = DATE_PREFIX.exec(raw);
  if (match) {
    return utcDate(Number(match[1]), Number(match[2]), Number(match[3]));
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return utcDate(parsed.getUTCFullYear(), parsed.getUTCMonth() + 1, parsed.getUTCDate());
}

function dateOfBirthString(value) {
  const dob = parseDateOfBirth(value);
  return dob ? dob.toISOString().slice(0, 10) : null;
}

function calculateAge(dateOfBirth, asOf = new Date()) {
  const dob = parseDateOfBirth(dateOfBirth);
  if (!dob) return null;
  const reference = asOf instanceof Date ? asOf : new Date(asOf);
  if (Number.isNaN(reference.getTime())) return null;
  const [todayYear, todayMonth, todayDay] = eatDateString(reference).split('-').map(Number);
  const birthYear = dob.getUTCFullYear();
  const birthMonth = dob.getUTCMonth() + 1;
  const birthDay = dob.getUTCDate();
  let age = todayYear - birthYear;
  if (todayMonth < birthMonth || (todayMonth === birthMonth && todayDay < birthDay)) age -= 1;
  return age;
}

function isMinimumAge(dateOfBirth, minimumAge = MIN_AGE_YEARS, asOf = new Date()) {
  const age = calculateAge(dateOfBirth, asOf);
  return age !== null && age >= minimumAge;
}

function isFutureDateOfBirth(dateOfBirth, asOf = new Date()) {
  const dob = parseDateOfBirth(dateOfBirth);
  if (!dob) return false;
  const reference = asOf instanceof Date ? asOf : new Date(asOf);
  if (Number.isNaN(reference.getTime())) return false;
  return dob.toISOString().slice(0, 10) > eatDateString(reference);
}

module.exports = {
  MIN_AGE_YEARS,
  parseDateOfBirth,
  dateOfBirthString,
  calculateAge,
  isMinimumAge,
  isFutureDateOfBirth,
};
