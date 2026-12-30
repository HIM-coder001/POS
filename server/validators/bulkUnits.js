const { z } = require('zod');
const { requiredNumber } = require('./common');

const bulkUnitInput = z.object({
  name: z.string({ error: 'Unit name is required' }).trim().min(1, 'Unit name is required').max(40, 'Unit name is too long'),
  factor: requiredNumber({ min: 0.000001, message: 'Conversion factor must be greater than zero' }),
  price: requiredNumber({ min: 0, message: 'Unit price must be non-negative' }),
}).strip();

const bulkUnitsInput = z.array(bulkUnitInput)
  .max(20, 'Up to 20 bulk units are allowed')
  .superRefine((units, ctx) => {
    const seen = new Set();
    units.forEach((unit, index) => {
      const key = unit.name.toLowerCase();
      if (seen.has(key)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Duplicate unit names are not allowed',
          path: [index, 'name'],
        });
      }
      seen.add(key);
    });
  });

module.exports = { bulkUnitInput, bulkUnitsInput };
