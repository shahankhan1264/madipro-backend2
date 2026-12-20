const User = require("../../models/User");
const Product = require("../../models/Product");
const { hashPassword } = require("../../utils/hashPassword");
const { passwordError } = require("../../utils/validatePassword");
const { publicUser } = require("../auth/auth.controller");
const Wishlist = require("../../models/Wishlist");

// @route GET /api/admin/stats
const getStats = async (req, res, next) => {
  try {
    const [buyers, sellers, bannedUsers, products] = await Promise.all([
      User.countDocuments({ role: "buyer" }),
      User.countDocuments({ role: "seller" }),
      User.countDocuments({ isBanned: true }),
      Product.countDocuments(),
    ]);
    res.status(200).json({ success: true, stats: { buyers, sellers, bannedUsers, products } });
  } catch (error) {
    next(error);
  }
};

// @route GET /api/admin/users?role=&search=
const getUsers = async (req, res, next) => {
  try {
    const { role, search } = req.query;
    const query = {};
    if (["buyer", "seller", "admin"].includes(role)) query.role = role;
    if (search) {
      const rx = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
      query.$or = [{ name: rx }, { email: rx }, { storeName: rx }];
    }
    const users = await User.find(query).sort({ createdAt: -1 });
    res.status(200).json({ success: true, users: users.map(publicUser) });
  } catch (error) {
    next(error);
  }
};

// @route POST /api/admin/sellers   — admin creates a seller account
const createSeller = async (req, res, next) => {
  try {
    const { name, email, password, phone, storeName } = req.body;
    if (!name || !email || !password || !storeName) {
      return res.status(400).json({
        success: false,
        message: "Name, email, password and store name are required",
      });
    }
    const pwError = passwordError(password);
    if (pwError) return res.status(400).json({ success: false, message: pwError });
    if (await User.findOne({ email: email.toLowerCase().trim() })) {
      return res.status(400).json({ success: false, message: "User already exists with this email" });
    }
    const seller = await User.create({
      name,
      email,
      phone,
      storeName,
      password: await hashPassword(password),
      role: "seller",
    });
    res.status(201).json({ success: true, user: publicUser(seller) });
  } catch (error) {
    next(error);
  }
};

// @route PATCH /api/admin/users/:id/ban    body: { banned: true|false, reason? }
const setBan = async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ success: false, message: "User not found" });
    if (user.role === "admin") {
      return res.status(400).json({ success: false, message: "Admin accounts cannot be banned" });
    }
    const banned = req.body.banned === undefined ? !user.isBanned : req.body.banned === true || req.body.banned === "true";
    user.isBanned = banned;
    user.banReason = banned ? req.body.reason || "" : "";
    await user.save();
    res.status(200).json({ success: true, user: publicUser(user) });
  } catch (error) {
    next(error);
  }
};
// @route DELETE /api/admin/users/:id   — permanently delete a buyer or seller
const deleteUser = async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ success: false, message: "User not found" });
    if (user.role === "admin") {
      return res.status(400).json({ success: false, message: "Admin accounts cannot be deleted" });
    }

    // a seller's products go with the account (and leave other buyers' wishlists)
    let removedProducts = 0;
    if (user.role === "seller") {
      const ids = await Product.find({ seller: user._id }).distinct("_id");
      if (ids.length) {
        await Wishlist.updateMany({ products: { $in: ids } }, { $pull: { products: { $in: ids } } });
        removedProducts = (await Product.deleteMany({ seller: user._id })).deletedCount;
      }
    }

    // personal data of the user
    await Wishlist.deleteMany({ user: user._id });
    await user.deleteOne();

    res.status(200).json({ success: true, message: "User deleted", removedProducts });
  } catch (error) {
    next(error);
  }
};

module.exports = { getStats, getUsers, createSeller, setBan, deleteUser };
