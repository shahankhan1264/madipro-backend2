const { pool } = require("../../config/mysql");

// @route GET /api/seller/orders?status=&page=&limit=
// Only orders that contain at least one of THIS seller's products, and only this seller's items are shown.
// Unpaid ("pending") orders are hidden: the seller has nothing to ship yet.
const getSellerOrders = async (req, res, next) => {
  try {
    const sellerId = String(req.user._id);
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const status = typeof req.query.status === "string" ? req.query.status : "";

    const where = ["o.status <> 'pending'", "oi.seller_id = ?"];
    const args = [sellerId];
    if (["paid", "shipped", "delivered", "cancelled"].includes(status)) {
      // the "To ship" tab also shows Cash on Delivery orders
      where.push("(o.status = ? OR (? = 'paid' AND o.status = 'placed'))");
      args.push(status, status);
    }
    const clause = `WHERE ${where.join(" AND ")}`;

    const [[{ total }]] = await pool.query(
      `SELECT COUNT(DISTINCT o.id) AS total FROM orders o JOIN order_items oi ON oi.order_id = o.id ${clause}`,
      args
    );
    const [orders] = await pool.query(
      `SELECT DISTINCT o.id, o.status, o.total, o.payment_method, o.ship_name, o.ship_phone, o.ship_address, o.created_at
       FROM orders o JOIN order_items oi ON oi.order_id = o.id ${clause}
       ORDER BY o.created_at DESC LIMIT ? OFFSET ?`,
      [...args, limit, (page - 1) * limit]
    );

    if (orders.length) {
      const [items] = await pool.query(`SELECT * FROM order_items WHERE order_id IN (?)`, [orders.map((o) => o.id)]);
      orders.forEach((o) => {
        const all = items.filter((i) => i.order_id === o.id);
        o.items = all.filter((i) => i.seller_id === sellerId);
        o.myTotal = o.items.reduce((sum, i) => sum + i.price * i.qty, 0);
        // a seller may change the status only when the whole order is theirs (same rule as the status endpoint)
        o.canUpdate = all.length === o.items.length;
        delete o.total; // the full order total includes other sellers' items
      });
    }

    res.status(200).json({ success: true, orders, total, page, pages: Math.ceil(total / limit) || 1 });
  } catch (error) {
    next(error);
  }
};

module.exports = { getSellerOrders };