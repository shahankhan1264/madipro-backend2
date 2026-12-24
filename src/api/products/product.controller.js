const productService = require("./product.service");
const uploadImage = require("../../utils/uploadImage");

const FIELDS = ["name", "description", "brand", "category", "price", "stock", "unit"];

const toBool = (v) => v === true || v === "true" || v === "on";

// Builds a clean update object from request body + uploaded files
const buildProductData = async (req) => {
  const data = {};
  FIELDS.forEach((f) => {
    if (req.body[f] !== undefined) data[f] = req.body[f];
  });
  if (req.body.requiresPrescription !== undefined) {
    data.requiresPrescription = toBool(req.body.requiresPrescription);
  }
  if (req.body.isActive !== undefined) data.isActive = toBool(req.body.isActive);

  const files = req.files || {};
  if (files.image?.[0]) data.image = await uploadImage(files.image[0], "madipro/products");
  if (files.images?.length) {
    data.images = await Promise.all(files.images.map((f) => uploadImage(f, "madipro/products")));
  }
  return data;
};

// @route GET /api/products?search=&category=&seller=&minPrice=&maxPrice=&minRating=&inStock=&sort=&page=&limit=   (public)
const getProducts = async (req, res, next) => {
  try {
    const { search, category, seller, minPrice, maxPrice, minRating, inStock, sort, page, limit, lat, lng } = req.query;
    const result = await productService.getAllProducts({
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
    });
    res.status(200).json({ success: true, ...result });
  } catch (error) {
    next(error);
  }
};

// @route GET /api/products/:id   (public)
const getProduct = async (req, res, next) => {
  try {
    const product = await productService.getProductById(req.params.id);
    if (!product) return res.status(404).json({ success: false, message: "Product not found" });
    res.status(200).json({ success: true, product });
  } catch (error) {
    next(error);
  }
};

// @route GET /api/products/mine   (seller: own products, admin: all)
const getMyProducts = async (req, res, next) => {
  try {
    const products =
      req.user.role === "admin"
        ? await productService.getEveryProduct()
        : await productService.getSellerProducts(req.user._id);
    res.status(200).json({ success: true, products });
  } catch (error) {
    next(error);
  }
};

// @route POST /api/products   (seller only; multipart: image, images[])
const createProduct = async (req, res, next) => {
  try {
    const data = await buildProductData(req);
    data.seller = req.user._id; // always the logged-in seller, never taken from the body
    const product = await productService.createProduct(data);
    res.status(201).json({ success: true, product });
  } catch (error) {
    next(error);
  }
};

// loads a product and checks that the user may change it (owner seller, or admin)
const loadOwnedProduct = async (req, res) => {
  const product = await productService.findRawById(req.params.id);
  if (!product) {
    res.status(404).json({ success: false, message: "Product not found" });
    return null;
  }
  const isOwner = String(product.seller) === String(req.user._id);
  if (!isOwner && req.user.role !== "admin") {
    res.status(403).json({ success: false, message: "You can only manage your own products" });
    return null;
  }
  return product;
};

// @route PUT /api/products/:id   (owner seller or admin)
const updateProduct = async (req, res, next) => {
  try {
    const product = await loadOwnedProduct(req, res);
    if (!product) return;
    const data = await buildProductData(req);
    delete data.seller;
    product.set(data);
    await product.save();
    res.status(200).json({ success: true, product });
  } catch (error) {
    next(error);
  }
};

// @route DELETE /api/products/:id   (owner seller or admin)
const deleteProduct = async (req, res, next) => {
  try {
    const product = await loadOwnedProduct(req, res);
    if (!product) return;
    await product.deleteOne();
    res.status(200).json({ success: true, message: "Product deleted" });
  } catch (error) {
    next(error);
  }
};

module.exports = { getProducts, getProduct, getMyProducts, createProduct, updateProduct, deleteProduct };