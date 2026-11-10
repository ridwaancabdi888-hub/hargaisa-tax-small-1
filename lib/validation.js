function parsePositiveInteger(value) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : null;
}

function parsePositiveNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function parseCoordinate(value, minimum, maximum) {
  const number = Number(value);
  return Number.isFinite(number) && number >= minimum && number <= maximum ? number : null;
}

const PROPERTY_TYPES = new Set(['House', 'Shop', 'Office', 'Land']);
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
      ? parsePositiveNumber(value)
      : parseCoordinate(value, field === 'latitude' ? -90 : -180, field === 'latitude' ? 90 : 180);
    if (number === null) {
      const message = field === 'tax_amount'
        ? 'Tax amount must be a positive number.'
        : `${field[0].toUpperCase()}${field.slice(1)} is outside the valid range.`;
      return { error: message };
    }
    values[field] = number;
  }

  if (!Object.keys(values).length) return { error: 'No supported property fields were provided.' };
  return { values };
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
  isValidDateOnly,
  normalizePropertyUpdates,
  parseCoordinate,
  parsePositiveInteger,
  parsePositiveNumber,
  PROPERTY_TYPES
};
