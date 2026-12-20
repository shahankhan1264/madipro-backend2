const express = require("express");
const {
  createOrder,
  verifyPayment,
  getMyOrders,
  updateOrderStatus,
  getOrder,
  cancelOrder,
} = require("./orders.controller");
const { protect } = require("../../middleware/auth.middleware");
const { authorize } = require("../../middleware/admin.middleware");

const router = express.Router();

router.use(protect);

// buyer
router.post("/", authorize("buyer"), createOrder);
router.post("/verify", authorize("buyer"), verifyPayment);
router.get("/mine", authorize("buyer"), getMyOrders); // must stay above "/:id"
router.get("/:id", authorize("buyer"), getOrder);

// buyer (own order) or admin (any order)
router.post("/:id/cancel", authorize("buyer", "admin"), cancelOrder);

// seller / admin
router.patch("/:id/status", authorize("seller", "admin"), updateOrderStatus);

module.exports = router;