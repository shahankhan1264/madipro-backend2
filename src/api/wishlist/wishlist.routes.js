const express = require("express");
const { getWishlist, addToWishlist, removeFromWishlist } = require("./wishlist.controller");
const { protect } = require("../../middleware/auth.middleware");
const { authorize } = require("../../middleware/admin.middleware");

const router = express.Router();
router.use(protect, authorize("buyer"));

router.get("/", getWishlist);
router.post("/:productId", addToWishlist);
router.delete("/:productId", removeFromWishlist);

module.exports = router;