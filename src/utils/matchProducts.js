const Product = require("../models/Product");
const User = require("../models/User");

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// words that say nothing about WHICH medicine it is
const STOP = new Set(["tab", "tablet", "tablets", "cap", "capsule", "capsules", "syrup", "syp", "inj", "injection", "mg", "ml", "gm", "g", "drops", "cream", "gel", "ointment", "the", "and"]);

// Finds up to `perMedicine` active products for each medicine name read from a scanned image.
// Returns [{ medicine, products: [productId, ...] }]. Matches are SUGGESTIONS only.
const matchProducts = async (medicines, perMedicine = 3) => {
  if (!medicines?.length) return [];
  const bannedSellers = await User.find({ role: "seller", isBanned: true }).distinct("_id");

  const out = [];
  for (const m of medicines) {
    const words = m.name
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w));
    if (!words.length) {
      out.push({ medicine: m.name, products: [] });
      continue;
    }

    // 1) whole name as a phrase, 2) first meaningful word (usually the brand/generic name)
    const phrase = new RegExp(escapeRegex(words.join(" ")), "i");
    const first = new RegExp(escapeRegex(words[0]), "i");
    const base = { isActive: true, seller: { $nin: bannedSellers } };

    let found = await Product.find({ ...base, $or: [{ name: phrase }, { brand: phrase }] }).limit(perMedicine).select("_id");
    if (!found.length) {
      found = await Product.find({ ...base, $or: [{ name: first }, { brand: first }] }).limit(perMedicine).select("_id");
    }
    out.push({ medicine: m.name, products: found.map((p) => p._id) });
  }
  return out;
};

module.exports = { matchProducts };
