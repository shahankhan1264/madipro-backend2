const User = require("../../models/User");
const Product = require("../../models/Product");
const ContactMessage = require("../../models/ContactMessage");
const { pool } = require("../../config/mysql");

const DAY = 24 * 60 * 60 * 1000;
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const ymd = (d) => {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

// @route GET /api/admin/dashboard
const getDashboard = async (req, res, next) => {
  try {
    const week = new Date(Date.now() - 7 * DAY);

    const [roles, banned, newUsers, recentUsers, totalProducts, activeProducts, outOfStock, unread] =
      await Promise.all([
        User.aggregate([{ $group: { _id: "$role", n: { $sum: 1 } } }]),
        User.countDocuments({ isBanned: true }),
        User.countDocuments({ createdAt: { $gte: week } }),
        User.find().sort({ createdAt: -1 }).limit(5).select("name email role createdAt isBanned"),
        Product.countDocuments(),
        Product.countDocuments({ isActive: true }),
        Product.countDocuments({ stock: { $lte: 0 } }),
        ContactMessage.countDocuments({ isRead: false }),
      ]);

    const byRole = { buyer: 0, seller: 0, admin: 0 };
    roles.forEach((r) => (byRole[r._id] = r.n));

    // sales from MySQL (zeros if payments are off or MySQL is down)
    const sales = { revenue30: 0, orders30: 0, daily: [] };
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * DAY);
      sales.daily.push({ date: ymd(d), label: d.toLocaleDateString("en-IN", { weekday: "short" }), revenue: 0 });
    }
    try {
      const [[tot]] = await pool.query(
        `SELECT COALESCE(SUM(total), 0) AS revenue, COUNT(*) AS orders
         FROM orders WHERE payment_status = 'paid' AND created_at >= ?`,
        [new Date(Date.now() - 30 * DAY)]
      );
      sales.revenue30 = Number(tot.revenue);
      sales.orders30 = Number(tot.orders);

      const [rows] = await pool.query(
        `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS d, SUM(total) AS revenue
         FROM orders WHERE payment_status = 'paid' AND created_at >= ? GROUP BY d`,
        [week]
      );
      rows.forEach((r) => {
        const day = sales.daily.find((x) => x.date === r.d);
        if (day) day.revenue = Number(r.revenue);
      });
    } catch (err) {
      console.error("admin dashboard sales query failed:", err.message);
    }

    res.status(200).json({
      success: true,
      users: { total: byRole.buyer + byRole.seller + byRole.admin, ...byRole, banned, newThisWeek: newUsers },
      products: { total: totalProducts, active: activeProducts, outOfStock },
      unreadMessages: unread,
      sales,
      recentUsers,
    });
  } catch (error) {
    next(error);
  }
};

// @route GET /api/admin/products?search=&status=&sort=&page=&limit=
const listProducts = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 60) : "";

    const query = {};
    if (search) {
      const rx = new RegExp(escapeRegex(search), "i");
      query.$or = [{ name: rx }, { brand: rx }];
    }
    if (req.query.status === "active") query.isActive = true;
    if (req.query.status === "hidden") query.isActive = false;
    if (req.query.status === "out") query.stock = { $lte: 0 };

    const sorts = {
      newest: { createdAt: -1 },
      oldest: { createdAt: 1 },
      priceLow: { price: 1 },
      priceHigh: { price: -1 },
      stockLow: { stock: 1 },
    };
    const sort = sorts[req.query.sort] || sorts.newest;

    const [products, total] = await Promise.all([
      Product.find(query)
        .sort(sort)
        .skip((page - 1) * limit)
        .limit(limit)
        .populate("seller", "name storeName isBanned")
        .populate("category", "name"),
      Product.countDocuments(query),
    ]);

    res.status(200).json({ success: true, products, total, page, pages: Math.max(1, Math.ceil(total / limit)) });
  } catch (error) {
    next(error);
  }
};


// @route GET /api/admin/orders?status=&search=&page=&limit=
const getOrders = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const status = typeof req.query.status === "string" ? req.query.status : "";
    const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 60) : "";

    const where = [];
    const args = [];
    if (["pending", "placed", "paid", "shipped", "delivered", "cancelled"].includes(status)) {
      where.push("status = ?");
      args.push(status);
    }
    if (search) {
      where.push("(id = ? OR ship_name LIKE ? OR ship_phone LIKE ?)");
      args.push(Number(search) || 0, `%${search}%`, `%${search}%`);
    }
    const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";

    const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM orders ${clause}`, args);
    const [orders] = await pool.query(
      `SELECT * FROM orders ${clause} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [...args, limit, (page - 1) * limit]
    );

    if (orders.length) {
      const [items] = await pool.query(`SELECT * FROM order_items WHERE order_id IN (?)`, [orders.map((o) => o.id)]);
      const users = await User.find({ _id: { $in: [...new Set(orders.map((o) => o.user_id))] } }).select("name email");
      const byId = new Map(users.map((u) => [String(u._id), u]));
      orders.forEach((o) => {
        o.items = items.filter((i) => i.order_id === o.id);
        const u = byId.get(o.user_id);
        o.buyer = u ? { name: u.name, email: u.email } : null;
      });
    }

    res.status(200).json({ success: true, orders, total, page, pages: Math.ceil(total / limit) || 1 });
  } catch (error) {
    next(error);
  }
};

module.exports = { getDashboard, listProducts, getOrders };