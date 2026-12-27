const express = require('express');
const router = express.Router();
const StockMovement = require('../models/StockMovement');
const { protect, adminOnly } = require('../middleware/auth');
const { tenantFilter } = require('../utils/tenant');

// GET /api/stock-movements — paginated list, admin only
router.get('/', protect, adminOnly, async (req, res) => {
  try {
    const { productId, type } = req.query;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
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
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;
