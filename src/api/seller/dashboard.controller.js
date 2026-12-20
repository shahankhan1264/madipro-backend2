const Product = require("../../models/Product");
const { pool } = require("../../config/mysql");

const LOW_STOCK = 5;
const DAY = 24 * 60 * 60 * 1000;

const ymd = (d) => {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

// @route GET /api/seller/dashboard   (seller)
const getDashboard = async (req, res, next) => {
  try {
    const sellerId = String(req.user._id);

    // ----- products (MongoDB) -----
    const products = await Product.find({ seller: req.user._id }).select("name image price stock isActive");
    const stats = {
      totalProducts: products.length,
      activeProducts: products.filter((p) => p.isActive).length,
      outOfStock: products.filter((p) => p.stock <= 0).length,
      inventoryValue: Math.round(products.reduce((sum, p) => sum + p.price * p.stock, 0) * 100) / 100,
    };
    const lowStock = products
      .filter((p) => p.stock <= LOW_STOCK)
      .sort((a, b) => a.stock - b.stock)
      .slice(0, 8)
      .map((p) => ({ _id: p._id, name: p.name, image: p.image, stock: p.stock }));

    // ----- sales (MySQL). If MySQL is not reachable we still return the product part. -----
    const sales = { revenue30: 0, units30: 0, orders30: 0, daily: [], topProducts: [] };
    const days = [];
    for (let i = 6; i >= 0; i--) days.push(new Date(Date.now() - i * DAY));
    sales.daily = days.map((d) => ({ date: ymd(d), label: d.toLocaleDateString("en-IN", { weekday: "short" }), revenue: 0 }));

    try {
      const since30 = new Date(Date.now() - 30 * DAY);
      const since7 = new Date(Date.now() - 7 * DAY);
      const paid = `o.payment_status = 'paid' AND oi.seller_id = ?`;

      const [[tot]] = await pool.query(
        `SELECT COALESCE(SUM(oi.price * oi.qty), 0) AS revenue,
                COALESCE(SUM(oi.qty), 0) AS units,
                COUNT(DISTINCT o.id) AS orders
         FROM order_items oi JOIN orders o ON o.id = oi.order_id
         WHERE ${paid} AND o.created_at >= ?`,
        [sellerId, since30]
      );
      sales.revenue30 = Number(tot.revenue);
      sales.units30 = Number(tot.units);
      sales.orders30 = Number(tot.orders);

      const [rows] = await pool.query(
        `SELECT DATE_FORMAT(o.created_at, '%Y-%m-%d') AS d, SUM(oi.price * oi.qty) AS revenue
         FROM order_items oi JOIN orders o ON o.id = oi.order_id
         WHERE ${paid} AND o.created_at >= ?
         GROUP BY d`,
        [sellerId, since7]
      );
      rows.forEach((r) => {
        const day = sales.daily.find((x) => x.date === r.d);
        if (day) day.revenue = Number(r.revenue);
      });

      const [top] = await pool.query(
        `SELECT oi.product_id AS _id, oi.name, SUM(oi.qty) AS units, SUM(oi.price * oi.qty) AS revenue
         FROM order_items oi JOIN orders o ON o.id = oi.order_id
         WHERE ${paid}
         GROUP BY oi.product_id, oi.name
         ORDER BY units DESC LIMIT 5`,
        [sellerId]
      );
      sales.topProducts = top.map((t) => ({ ...t, units: Number(t.units), revenue: Number(t.revenue) }));
    } catch (err) {
      console.error("seller dashboard sales query failed:", err.message);
    }

    res.status(200).json({ success: true, stats, lowStock, sales, lowStockLimit: LOW_STOCK });
  } catch (error) {
    next(error);
  }
};

module.exports = { getDashboard };