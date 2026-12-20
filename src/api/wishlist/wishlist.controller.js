const Wishlist = require("../../models/Wishlist");
const Product = require("../../models/Product");

// returns the buyer's wishlist with live, visible products only
const loadProducts = async (userId) => {
  const wl = await Wishlist.findOne({ user: userId }).populate({
    path: "products",
    populate: [
      { path: "category", select: "name slug" },
      { path: "seller", select: "name storeName isBanned" },
    ],
  });
  if (!wl) return [];
  return wl.products.filter((p) => p && p.isActive && !p.seller?.isBanned);
};

// GET /api/wishlist
const getWishlist = async (req, res, next) => {
  try {
    res.status(200).json({ success: true, products: await loadProducts(req.user._id) });
  } catch (error) {
    next(error);
  }
};

// POST /api/wishlist/:productId
const addToWishlist = async (req, res, next) => {
  try {
    const product = await Product.findById(req.params.productId);
    if (!product) return res.status(404).json({ success: false, message: "Product not found" });

    await Wishlist.updateOne(
      { user: req.user._id },
      { $addToSet: { products: product._id } },
      { upsert: true }
    );
    res.status(200).json({ success: true, products: await loadProducts(req.user._id) });
  } catch (error) {
    next(error);
  }
};

// DELETE /api/wishlist/:productId
const removeFromWishlist = async (req, res, next) => {
  try {
    await Wishlist.updateOne({ user: req.user._id }, { $pull: { products: req.params.productId } });
    res.status(200).json({ success: true, products: await loadProducts(req.user._id) });
  } catch (error) {
    next(error);
  }
};

module.exports = { getWishlist, addToWishlist, removeFromWishlist };