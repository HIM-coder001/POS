export const MIN_AGE_YEARS = 18;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function eatDateString(now = new Date()) {
  const date = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function dateOfBirthInput(value) {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10);
  }
  const raw = String(value).trim();
  if (!raw) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : '';
}

function parseDobParts(value) {
  const input = dateOfBirthInput(value);
  if (!input) return null;
  const [year, month, day] = input.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    year < 1900
  ) {
    return null;
  }
  return { year, month, day };
}

export function calculateAge(dateOfBirth, asOf = new Date()) {
  const parts = parseDobParts(dateOfBirth);
  if (!parts) return null;
  const today = eatDateString(asOf);
  if (!today) return null;
  const [todayYear, todayMonth, todayDay] = today.split('-').map(Number);
  let age = todayYear - parts.year;
  if (todayMonth < parts.month || (todayMonth === parts.month && todayDay < parts.day)) age -= 1;
  return age;
}

export function isOfLegalAge(dateOfBirth, minimumAge = MIN_AGE_YEARS, asOf = new Date()) {
  const age = calculateAge(dateOfBirth, asOf);
  return age !== null && age >= minimumAge;
}

export function formatDob(value) {
  const parts = parseDobParts(value);
  if (!parts) return '—';
  return `${String(parts.day).padStart(2, '0')} ${MONTHS[parts.month - 1]} ${parts.year}`;
}

export function formatVerifiedAt(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-KE', {
    timeZone: 'Africa/Nairobi',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function getAgeVerificationIssue(customer, asOf = new Date()) {
  if (!customer) return 'Select or register a customer to verify age for age-restricted items.';
  if (!dateOfBirthInput(customer.dateOfBirth)) return 'Enter the customer\'s date of birth to verify age.';
  const age = calculateAge(customer.dateOfBirth, asOf);
  if (age === null) return 'Enter a valid date of birth to verify age.';
  if (!String(customer.nationalId || '').trim()) return 'Enter the customer\'s national ID to complete age verification.';
  if (age < MIN_AGE_YEARS) {
    return `Customer is ${age} years old. Must be at least ${MIN_AGE_YEARS} to purchase age-restricted items.`;
  }
  return null;
}
