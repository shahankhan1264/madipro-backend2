const express = require("express");
const Product = require("../../models/Product");
const { protect } = require("../../middleware/auth.middleware");
const { isSeller } = require("../../middleware/admin.middleware");
const { getDashboard } = require("./dashboard.controller");
const { getSellerOrders } = require("./sellerOrders.controller");

const router = express.Router();
router.use(protect, isSeller);

// @route GET /api/seller/stats
router.get("/stats", async (req, res, next) => {
  try {
    const mine = { seller: req.user._id };
    const [total, active, lowStock, outOfStock] = await Promise.all([
      Product.countDocuments(mine),
      Product.countDocuments({ ...mine, isActive: true }),
      Product.countDocuments({ ...mine, stock: { $gt: 0, $lte: 10 } }),
      Product.countDocuments({ ...mine, stock: 0 }),
    ]);
    res.status(200).json({ success: true, stats: { total, active, lowStock, outOfStock } });
  } catch (error) {
    next(error);
  }
});

// @route GET /api/seller/dashboard
router.get("/dashboard", getDashboard);

// @route GET /api/seller/orders
router.get("/orders", getSellerOrders);

module.exports = router;