const express = require("express");
const {
  getProducts,
  getProduct,
  getMyProducts,
  createProduct,
  updateProduct,
  deleteProduct,
} = require("./product.controller");
const { protect } = require("../../middleware/auth.middleware");
const { isSeller, isSellerOrAdmin } = require("../../middleware/admin.middleware");
const upload = require("../../middleware/upload.middleware");

const router = express.Router();

const productImages = upload.imageOnly.fields([
  { name: "image", maxCount: 1 },
  { name: "images", maxCount: 4 },
]);

router.get("/", getProducts);
router.get("/mine", protect, isSellerOrAdmin, getMyProducts); // must stay above "/:id"
router.get("/:id", getProduct);

// Sellers add products; owner seller or admin can edit/delete
router.post("/", protect, isSeller, productImages, createProduct);
router.put("/:id", protect, isSellerOrAdmin, productImages, updateProduct);
router.delete("/:id", protect, isSellerOrAdmin, deleteProduct);

module.exports = router;
