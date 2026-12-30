const { z } = require('zod');
const { requiredNumber } = require('./common');

const wholesaleTierInput = z.object({
  minQuantity: requiredNumber({ min: 2, int: true, message: 'Minimum quantity must be at least 2' }),
  price: requiredNumber({ min: 0, message: 'Tier price must be non-negative' }),
}).strip();

const wholesaleTiersInput = z.array(wholesaleTierInput)
  .max(20, 'Up to 20 price tiers are allowed')
  .superRefine((tiers, ctx) => {
    const seen = new Set();
    tiers.forEach((tier, index) => {
      if (seen.has(tier.minQuantity)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Duplicate minimum quantities are not allowed',
          path: [index, 'minQuantity'],
        });
      }
      seen.add(tier.minQuantity);
    });
  });

module.exports = { wholesaleTierInput, wholesaleTiersInput };
