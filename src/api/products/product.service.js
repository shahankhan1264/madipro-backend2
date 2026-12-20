const mongoose = require("mongoose");
const Product = require("../../models/Product");
const User = require("../../models/User");

// Products from banned sellers are hidden from the public store
const getBannedSellerIds = () => User.find({ role: "seller", isBanned: true }).distinct("_id");

// escape regex special chars so user input can't break the query
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// "250" -> 250, "" / undefined / "abc" -> null
const num = (v) => {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const isId = (v) => typeof v === "string" && mongoose.isValidObjectId(v);

const SORTS = {
  newest: { createdAt: -1 },
  priceLow: { price: 1 },
  priceHigh: { price: -1 },
  rating: { ratingAvg: -1, ratingCount: -1 },
  nameAZ: { name: 1 },
};

const getAllProducts = async ({
  search,
  category,
  seller,
  minPrice,
  maxPrice,
  minRating,
  inStock,
  sort,
  page,
  limit,
}) => {
  // clean paging numbers (never trust the query string)
  const pageNo = Math.max(1, parseInt(page, 10) || 1);
  const perPage = Math.min(50, Math.max(1, parseInt(limit, 10) || 20));

  const query = { isActive: true };

  // search in the name or the brand
  if (typeof search === "string" && search.trim()) {
    const rx = new RegExp(escapeRegex(search.trim().slice(0, 60)), "i");
    query.$or = [{ name: rx }, { brand: rx }];
  }

  if (isId(category)) query.category = category;

  // price range
  const min = num(minPrice);
  const max = num(maxPrice);
  if ((min !== null && min > 0) || max !== null) {
    query.price = {};
    if (min !== null && min > 0) query.price.$gte = min;
    if (max !== null) query.price.$lte = max;
  }

  // rating (products with no reviews have ratingAvg 0 and are left out)
  const rating = num(minRating);
  if (rating !== null && rating > 0) query.ratingAvg = { $gte: Math.min(rating, 5) };

  if (inStock === "true" || inStock === "1") query.stock = { $gt: 0 };

  // seller filter, and never show banned sellers
  const bannedIds = await getBannedSellerIds();
  if (isId(seller)) {
    query.seller = bannedIds.length ? { $eq: seller, $nin: bannedIds } : seller;
  } else if (bannedIds.length) {
    query.seller = { $nin: bannedIds };
  }

  // _id is added so that products with equal values keep a stable order between pages
  const sortBy = { ...(SORTS[sort] || SORTS.newest), _id: -1 };

  const [products, total] = await Promise.all([
    Product.find(query)
      .populate("category", "name slug")
      .populate("seller", "name storeName")
      .sort(sortBy)
      .skip((pageNo - 1) * perPage)
      .limit(perPage),
    Product.countDocuments(query),
  ]);

  const pages = Math.max(1, Math.ceil(total / perPage));
  return { products, total, page: pageNo, pages, hasMore: pageNo < pages };
};

const getProductById = async (id) => {
  const product = await Product.findById(id)
    .populate("category", "name slug")
    .populate("seller", "name storeName isBanned");
  // hide products of banned sellers / hidden products from the public
  if (!product || !product.isActive || product.seller?.isBanned) return null;
  return product;
};

// Seller dashboard: all of a seller's own products (including hidden ones)
const getSellerProducts = (sellerId) =>
  Product.find({ seller: sellerId }).populate("category", "name slug").sort({ createdAt: -1 });

// Admin: everything
const getEveryProduct = () =>
  Product.find()
    .populate("category", "name slug")
    .populate("seller", "name storeName isBanned")
    .sort({ createdAt: -1 });

const createProduct = (data) => Product.create(data);

const findRawById = (id) => Product.findById(id);

module.exports = {
  getAllProducts,
  getProductById,
  getSellerProducts,
  getEveryProduct,
  createProduct,
  findRawById,
};