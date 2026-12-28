const { z } = require('zod');

const emptyToUndefined = (value) =>
  value === '' || value === undefined || value === null ? undefined : value;

const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid ID format');

const requiredNumber = ({ min, max, int = false, message = 'Must be a valid number' } = {}) => {
  let chain = z.coerce.number({ error: message });
  if (int) chain = chain.int(message);
  if (min !== undefined) chain = chain.min(min, message);
  if (max !== undefined) chain = chain.max(max, message);
  return z.preprocess((v) => (v === '' || v === null || v === undefined ? NaN : v), chain);
};

const optionalNumber = ({ min, max, int = false, message = 'Must be a valid number' } = {}) => {
  let chain = z.coerce.number({ error: message });
  if (int) chain = chain.int(message);
  if (min !== undefined) chain = chain.min(min, message);
  if (max !== undefined) chain = chain.max(max, message);
  return z.preprocess(emptyToUndefined, chain.optional());
};

const boolish = z.union([
  z.boolean(),
  z.enum(['true', 'false']).transform((v) => v === 'true'),
  z.literal(0).transform(() => false),
  z.literal(1).transform(() => true),
]);

const pageParam = (defaultPage = 1) =>
  z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1, 'Page must be at least 1').max(10000000).default(defaultPage)
  );

const limitParam = (maxLimit = 100, defaultLimit = 20) =>
  z.preprocess(
    emptyToUndefined,
    z.coerce
      .number()
      .int()
      .min(1, 'Limit must be at least 1')
      .max(100000)
      .default(defaultLimit)
      .transform((v) => Math.min(maxLimit, v))
  );

const cursorParam = z.preprocess(emptyToUndefined, z.string().trim().min(1).max(300).optional());
const searchParam = z.preprocess(
  emptyToUndefined,
  z.string().trim().max(120, 'Search term is too long').optional()
);

const dateParam = z.preprocess(
  emptyToUndefined,
  z.string().trim().regex(/^\d{4}-\d{2}-\d{2}/, 'Invalid date format').max(40).optional()
);

module.exports = {
  emptyToUndefined,
  objectId,
  requiredNumber,
  optionalNumber,
  boolish,
  pageParam,
  limitParam,
  cursorParam,
  searchParam,
  dateParam,
};
