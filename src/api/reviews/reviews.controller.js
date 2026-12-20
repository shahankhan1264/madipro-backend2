const mongoose = require("mongoose");
const Review = require("../../models/Review");
const Product = require("../../models/Product");
const { notify } = require("../../utils/notify");

// keep the average and count stored on the product (used by product cards)
const recalc = async (productId) => {
  const [r] = await Review.aggregate([
    { $match: { product: new mongoose.Types.ObjectId(String(productId)) } },
    { $group: { _id: null, avg: { $avg: "$rating" }, count: { $sum: 1 } } },
  ]);
  await Product.updateOne(
    { _id: productId },
    { ratingAvg: r ? Math.round(r.avg * 10) / 10 : 0, ratingCount: r ? r.count : 0 }
  );
};

// @route GET /api/reviews/product/:productId   (public)
const getReviews = async (req, res, next) => {
  try {
    const { productId } = req.params;
    if (!mongoose.isValidObjectId(productId)) {
      return res.status(400).json({ success: false, message: "Invalid product" });
    }

    const [reviews, groups] = await Promise.all([
      Review.find({ product: productId }).populate("user", "name").sort({ createdAt: -1 }).limit(50),
      Review.aggregate([
        { $match: { product: new mongoose.Types.ObjectId(productId) } },
        { $group: { _id: "$rating", n: { $sum: 1 } } },
      ]),
    ]);

    const breakdown = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    groups.forEach((g) => (breakdown[g._id] = g.n));
    const count = Object.values(breakdown).reduce((a, b) => a + b, 0);
    const sum = Object.entries(breakdown).reduce((a, [star, n]) => a + Number(star) * n, 0);

    res.status(200).json({
      success: true,
      reviews,
      summary: { count, avg: count ? Math.round((sum / count) * 10) / 10 : 0, breakdown },
    });
  } catch (error) {
    next(error);
  }
};

// @route POST /api/reviews/product/:productId   body: { rating, comment }   (buyer)
// Posting again updates the buyer's existing review.
const saveReview = async (req, res, next) => {
  try {
    const { productId } = req.params;
    const rating = Number(req.body.rating);
    const comment = typeof req.body.comment === "string" ? req.body.comment.trim() : "";

    if (!mongoose.isValidObjectId(productId)) {
      return res.status(400).json({ success: false, message: "Invalid product" });
    }
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ success: false, message: "Please choose 1 to 5 stars" });
    }
    if (comment.length > 1000) {
      return res.status(400).json({ success: false, message: "Comment is too long (max 1000 characters)" });
    }

    const product = await Product.findById(productId).select("name seller");
    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    // is this the buyer's first review of this product? (editing an old review should not notify again)
    const isFirstReview = !(await Review.exists({ product: productId, user: req.user._id }));

    await Review.findOneAndUpdate(
      { product: productId, user: req.user._id },
      { rating, comment },
      { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true }
    );
    await recalc(productId);

    // tell the seller (never throws)
    if (isFirstReview && product.seller) {
      await notify(product.seller, {
        type: "review",
        title: "New review on your product",
        message: `${product.name}: ${rating} ★${comment ? " - " + comment : ""}`.slice(0, 120),
        link: "/seller",
      });
    }

    res.status(200).json({ success: true, message: "Thanks for your review!" });
  } catch (error) {
    next(error);
  }
};

// @route DELETE /api/reviews/:id   (own review, or admin)
const deleteReview = async (req, res, next) => {
  try {
    const review = await Review.findById(req.params.id);
    if (!review) return res.status(404).json({ success: false, message: "Review not found" });

    const isOwner = String(review.user) === String(req.user._id);
    if (!isOwner && req.user.role !== "admin") {
      return res.status(403).json({ success: false, message: "You cannot delete this review" });
    }

    await review.deleteOne();
    await recalc(review.product);
    res.status(200).json({ success: true, message: "Review deleted" });
  } catch (error) {
    next(error);
  }
};

module.exports = { getReviews, saveReview, deleteReview };