const express = require('express');
const logger = require('../utils/logger');
const router = express.Router();
const { z } = require('zod');
const StockMovement = require('../models/StockMovement');
const { protect } = require('../middleware/auth');
const { requirePermission, requireModule } = require('../middleware/permissions');
const { tenantFilter } = require('../utils/tenant');
const { validateQuery } = require('../middleware/zodValidate');
const { objectId, pageParam, limitParam, emptyToUndefined } = require('../validators/common');

const movementQuerySchema = z.object({
  productId: z.preprocess(emptyToUndefined, objectId.optional()),
  type: z.preprocess(
    emptyToUndefined,
    z.enum(['sale', 'purchase', 'adjustment', 'refund']).optional()
  ),
  page: pageParam(1),
  limit: limitParam(100, 20),
});

// GET /api/stock-movements — paginated list, admin only
router.get('/', protect, requirePermission('inventory'), requireModule('inventory'), validateQuery(movementQuerySchema), async (req, res) => {
  try {
    const { productId, type, page, limit } = req.query;
    const query = tenantFilter(req.user);

    if (productId) query.product = productId;
    if (type) query.type = type;

    const total = await StockMovement.countDocuments(query);
    const movements = await StockMovement.find(query)
      .populate('product', 'name sku')
      .populate('performedBy', 'name')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    res.json({
      movements,
      total,
      pages: Math.ceil(total / limit),
    });
  } catch (error) {
    logger.error('Unhandled route error', { error: error.message, path: req.originalUrl });
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

module.exports = router;
