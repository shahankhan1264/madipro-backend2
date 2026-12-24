const mongoose = require("mongoose");
const Product = require("../../models/Product");
const User = require("../../models/User");
const { toPoint, distanceKm, sameKey } = require("../../utils/nearby");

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

// { sellerId: km from the buyer } for every store that has saved its location
const storeDistances = async (buyer) => {
  const sellers = await User.find({ role: "seller", isBanned: { $ne: true }, "storeLocation.lat": { $ne: null } })
    .select("storeLocation");
  return new Map(sellers.map((s) => [String(s._id), distanceKm(buyer, s.storeLocation)]));
};

// one page of products, nearest store first (stores without a location come last)
const findNearestFirst = async (query, km, skip, perPage) => {
  const sellers = await User.find({ _id: { $in: [...km.keys()] } }).select("_id");
  const ordered = sellers.map((s) => s._id).sort((a, b) => km.get(String(a)) - km.get(String(b)));

  // aggregate() does not convert string ids by itself, find().cast() does
  const match = Product.find(query).cast();
  const rows = await Product.aggregate([
    { $match: match },
    { $addFields: { nearRank: { $indexOfArray: [ordered, "$seller"] } } },
    { $addFields: { nearRank: { $cond: [{ $lt: ["$nearRank", 0] }, ordered.length, "$nearRank"] } } },
    { $sort: { nearRank: 1, createdAt: -1, _id: -1 } },
    { $skip: skip },
    { $limit: perPage },
    { $project: { _id: 1 } },
  ]);

  const found = await Product.find({ _id: { $in: rows.map((r) => r._id) } })
    .populate("category", "name slug")
    .populate("seller", "name storeName");
  const byId = new Map(found.map((p) => [String(p._id), p]));
  return rows.map((r) => byId.get(String(r._id))).filter(Boolean);
};

// adds distanceKm, and isNearest when 2 or more stores sell the same product
const addNearbyInfo = async (products, km, bannedIds) => {
  const list = products.map((p) => p.toJSON());
  if (!list.length) return list;

  const names = [...new Set(list.map((p) => p.name.trim()))];
  const others = await Product.find({
    isActive: true,
    stock: { $gt: 0 },
    seller: { $nin: bannedIds },
    name: { $in: names.map((n) => new RegExp(`^\\s*${escapeRegex(n)}\\s*$`, "i")) },
  }).select("name brand seller");

  const groups = new Map(); // same product -> the stores that have it in stock
  for (const p of others) {
    const key = sameKey(p);
    if (!groups.has(key)) groups.set(key, new Set());
    groups.get(key).add(String(p.seller));
  }

  return list.map((p) => {
    const sellerId = String(p.seller?._id || "");
    const mine = km.get(sellerId);
    if (mine === undefined) return p;
    const stores = [...(groups.get(sameKey(p)) || [])];
    const nearest = Math.min(...stores.map((id) => km.get(id) ?? Infinity));
    return {
      ...p,
      distanceKm: Math.round(mine * 10) / 10,
      isNearest: stores.length > 1 && stores.includes(sellerId) && mine <= nearest,
    };
  });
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
  lat,
  lng,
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

  const buyer = toPoint(lat, lng);
  const km = buyer ? await storeDistances(buyer) : null;
  const skip = (pageNo - 1) * perPage;

  // nearest first by default; if the buyer picked a sort (price, rating...) that sort wins
  const byDistance = km?.size && !SORTS[sort];

  let [products, total] = await Promise.all([
    byDistance
      ? findNearestFirst(query, km, skip, perPage)
      : Product.find(query)
          .populate("category", "name slug")
          .populate("seller", "name storeName")
          .sort(sortBy)
          .skip(skip)
          .limit(perPage),
    Product.countDocuments(query),
  ]);
  if (km?.size) products = await addNearbyInfo(products, km, bannedIds);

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