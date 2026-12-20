const fs = require("fs");
const Product = require("../../models/Product");
const { scanProduct } = require("../../utils/productScanner");
const { matchProducts } = require("../../utils/matchProducts");

// product fields the frontend needs to show a match and add it to the cart
const PRODUCT_FIELDS = "name brand price image stock unit description requiresPrescription isActive";

// Tries the product name first, then brand + name, then the generic name.
const findInStore = async (p) => {
  const tries = [p.name, [p.brand, p.name].filter(Boolean).join(" "), p.genericName].filter(Boolean);
  const seen = new Set();
  const ids = [];
  for (const name of tries) {
    const [hit] = await matchProducts([{ name }], 5);
    for (const id of hit?.products || []) {
      if (!seen.has(String(id))) {
        seen.add(String(id));
        ids.push(id);
      }
    }
    if (ids.length) break; // the best (most specific) query that found something wins
  }
  if (!ids.length) return [];
  const products = await Product.find({ _id: { $in: ids } }).select(PRODUCT_FIELDS);
  // keep the order matchProducts gave
  return ids.map((id) => products.find((x) => String(x._id) === String(id))).filter(Boolean);
};

// @route POST /api/scan   (buyer; multipart: "image" file - gallery upload or camera photo)
// Reply: { success, scan: { found, name, uses, ... }, products: [ ...products from our DB ] }
const scanImage = async (req, res, next) => {
  const file = req.file;
  try {
    if (!file) {
      return res.status(400).json({ success: false, message: "Please upload or take a photo of the product" });
    }
    const result = await scanProduct(file);
    if (!result.ok) {
      return res.status(502).json({ success: false, message: result.error });
    }
    const scan = result.product;
    const products = scan.found ? await findInStore(scan) : [];
    res.status(200).json({ success: true, scan, products });
  } catch (error) {
    next(error);
  } finally {
    // the photo is only needed for the scan: do not keep it on the server
    if (file?.path) fs.unlink(file.path, () => {});
  }
};

module.exports = { scanImage };
