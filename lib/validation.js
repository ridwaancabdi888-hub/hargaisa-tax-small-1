function parsePositiveInteger(value) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : null;
}

function parsePositiveNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

// Money columns are DECIMAL(10,2): at most two decimals and 99,999,999.99.
const MAX_MONEY = 99999999.99;

function parseMoney(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !/^\s*\d+(\.\d{1,2})?\s*$/.test(value)) return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0 || number > MAX_MONEY) return null;
  if (Math.abs(Math.round(number * 100) - number * 100) > 1e-6) return null;
  return Math.round(number * 100) / 100;
}

function toCents(value) {
  return Math.round(Number(value) * 100);
}

function parseCoordinate(value, minimum, maximum) {
  const number = Number(value);
  return Number.isFinite(number) && number >= minimum && number <= maximum ? number : null;
}

const PROPERTY_TYPES = new Set(['House', 'Shop', 'Office', 'Land']);
// Column sizes from database/database.sql, so long input gets a clear 400
// instead of a MySQL error (500) or silent truncation.
const TEXT_FIELD_LIMITS = {
  property_code: 50,
  owner_name: 150,
  phone: 50,
  district: 100
};
const PROPERTY_UPDATE_FIELDS = [
  'property_code',
  'owner_name',
  'phone',
  'district',
  'property_type',
  'tax_amount',
  'tax_status',
  'latitude',
  'longitude'
];

function normalizePropertyUpdates(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { error: 'Property updates must be an object.' };
  }

  const values = {};
  for (const field of PROPERTY_UPDATE_FIELDS) {
    if (!Object.hasOwn(input, field)) continue;
    const value = input[field];

    if (['property_code', 'owner_name', 'phone', 'district'].includes(field)) {
      if (typeof value !== 'string' || !value.trim()) {
        return { error: `${field.replaceAll('_', ' ')} cannot be empty.` };
      }
      if (value.trim().length > TEXT_FIELD_LIMITS[field]) {
        return { error: `${field.replaceAll('_', ' ')} must be at most ${TEXT_FIELD_LIMITS[field]} characters.` };
      }
      values[field] = value.trim();
      continue;
    }

    if (field === 'property_type') {
      if (!PROPERTY_TYPES.has(value)) return { error: 'Property type is not supported.' };
      values[field] = value;
      continue;
    }

    if (field === 'tax_status') {
      if (!['Paid', 'Unpaid'].includes(value)) return { error: 'Tax status must be Paid or Unpaid.' };
      values[field] = value;
      continue;
    }

    const number = field === 'tax_amount'
      ? parseMoney(value)
      : parseCoordinate(value, field === 'latitude' ? -90 : -180, field === 'latitude' ? 90 : 180);
    if (number === null) {
      const message = field === 'tax_amount'
        ? 'Tax amount must be a positive amount with at most two decimals.'
        : `${field[0].toUpperCase()}${field.slice(1)} is outside the valid range.`;
      return { error: message };
    }
    values[field] = number;
  }

  if (!Object.keys(values).length) return { error: 'No supported property fields were provided.' };
  return { values };
}

// Validates the create payload. property_code is optional (generated when
// blank); every other text field is required.
function normalizeNewProperty(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { error: 'Property details must be an object.' };
  }

  const required = ['owner_name', 'phone', 'district', 'property_type', 'tax_amount', 'latitude', 'longitude'];
  if (!required.every((field) => input[field] !== undefined && input[field] !== null && input[field] !== '')) {
    return { error: 'Please fill in all required property fields.' };
  }
  if (!['owner_name', 'phone', 'district'].every((field) => typeof input[field] === 'string' && input[field].trim())) {
    return { error: 'Please fill in all required property fields.' };
  }

  const fields = {};
  for (const field of PROPERTY_UPDATE_FIELDS) {
    if (field === 'property_code' && (input[field] === undefined || input[field] === null || input[field] === '')) continue;
    if (field === 'tax_status' && (input[field] === undefined || input[field] === null || input[field] === '')) continue;
    fields[field] = input[field];
  }

  const result = normalizePropertyUpdates(fields);
  if (result.error) return result;
  return { values: { tax_status: 'Unpaid', ...result.values } };
}

// Express turns ?search=a&search=b into an array and ?search[x]=1 into an
// object; only a single string is a valid search.
function normalizeSearchTerm(value) {
  if (value === undefined) return '';
  if (typeof value !== 'string') return null;
  return value.trim();
}

// Escape LIKE wildcards so "%" or "_" in a search match literally. Use with
// ESCAPE '!' (works regardless of the NO_BACKSLASH_ESCAPES sql_mode).
function escapeLike(value) {
  return String(value).replace(/[!%_]/g, '!$&');
}

function isValidDateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

module.exports = {
  escapeLike,
  isValidDateOnly,
  MAX_MONEY,
  normalizeNewProperty,
  normalizePropertyUpdates,
  normalizeSearchTerm,
  parseCoordinate,
  parseMoney,
  parsePositiveInteger,
  parsePositiveNumber,
  PROPERTY_TYPES,
  TEXT_FIELD_LIMITS,
  toCents
};
