const express = require("express");
const { getReviews, saveReview, deleteReview } = require("./reviews.controller");
const { protect } = require("../../middleware/auth.middleware");
const { authorize } = require("../../middleware/admin.middleware");

const router = express.Router();

router.get("/product/:productId", getReviews);
router.post("/product/:productId", protect, authorize("buyer"), saveReview);
router.delete("/:id", protect, authorize("buyer", "admin"), deleteReview);

module.exports = router;