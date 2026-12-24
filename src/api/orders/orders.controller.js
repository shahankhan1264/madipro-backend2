const crypto = require("crypto");
const Razorpay = require("razorpay");
const { pool } = require("../../config/mysql");
const Product = require("../../models/Product");
const { notify } = require("../../utils/notify");
const { markOrderPaid } = require("../../utils/orderPayment");

const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
});

const text = (v) => (typeof v === "string" ? v.trim() : "");

// @route POST /api/orders   body: { items: [{productId, qty}], shipping: {name, phone, address} }
const createOrder = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const { items, shipping = {} } = req.body;
    const name = text(shipping.name);
    const phone = text(shipping.phone);
    const address = text(shipping.address);

    if (!Array.isArray(items) || !items.length) {
      return res.status(400).json({ success: false, message: "No items in the order" });
    }
    // Indian mobile number: exactly 10 digits, starting with 6, 7, 8 or 9
    if (!/^[6-9]\d{9}$/.test(phone)) {
      return res.status(400).json({ success: false, message: "Please enter a valid 10-digit mobile number" });
    }
    if (!name || address.length < 10) {
      return res.status(400).json({ success: false, message: "Please enter a valid name and full address" });
    }

    // merge duplicates and clean quantities
    const wanted = new Map();
    for (const it of items) {
      const qty = Math.floor(Number(it.qty));
      if (!it.productId || !(qty >= 1 && qty <= 20)) {
        return res.status(400).json({ success: false, message: "Invalid quantity" });
      }
      wanted.set(String(it.productId), (wanted.get(String(it.productId)) || 0) + qty);
    }

    // prices come from OUR database, never from the browser
    const products = await Product.find({ _id: { $in: [...wanted.keys()] }, isActive: true }).populate(
      "seller",
      "isBanned"
    );
    if (products.length !== wanted.size) {
      return res.status(400).json({ success: false, message: "A product is no longer available" });
    }

    let total = 0;
    const lines = [];
    for (const p of products) {
      const qty = wanted.get(String(p._id));
      if (p.seller?.isBanned) {
        return res.status(400).json({ success: false, message: `${p.name} is not available` });
      }
      if (p.stock < qty) {
        return res.status(400).json({ success: false, message: `Only ${p.stock} left of ${p.name}` });
      }
      total += p.price * qty;
      lines.push({ product: p, qty });
    }
    total = Math.round(total * 100) / 100;

    if (req.body.paymentMethod === "cod") {
      // no payment step, so the stock is reserved right now ("stock >= qty": two buyers can't take the last item)
      const taken = [];
      let orderId;
      try {
        for (const { product, qty } of lines) {
          const r = await Product.updateOne({ _id: product._id, stock: { $gte: qty } }, { $inc: { stock: -qty } });
          if (r.modifiedCount !== 1) {
            const err = new Error(`${product.name} just went out of stock`);
            err.soldOut = true;
            throw err;
          }
          taken.push({ product, qty });
        }

        await conn.beginTransaction();
        const [result] = await conn.query(
          `INSERT INTO orders (user_id, total, status, payment_method, ship_name, ship_phone, ship_address)
           VALUES (?, ?, 'placed', 'cod', ?, ?, ?)`,
          [String(req.user._id), total, name, phone, address]
        );
        orderId = result.insertId;
        for (const { product, qty } of lines) {
          await conn.query(
            `INSERT INTO order_items (order_id, product_id, seller_id, name, price, qty) VALUES (?, ?, ?, ?, ?, ?)`,
            [orderId, String(product._id), String(product.seller?._id || ""), product.name, product.price, qty]
          );
        }
        await conn.commit();
      } catch (err) {
        await conn.rollback().catch(() => {});
        for (const { product, qty } of taken) await Product.updateOne({ _id: product._id }, { $inc: { stock: qty } });
        if (err.soldOut) return res.status(409).json({ success: false, message: err.message });
        throw err;
      }

      // tell the sellers (notify never throws)
      for (const { product, qty } of lines) {
        if (!product.seller) continue;
        await notify(product.seller._id, {
          type: "order",
          title: "New Cash on Delivery order",
          message: `${product.name} x ${qty}`,
          link: "/seller/orders",
        });
      }
      return res.status(201).json({ success: true, orderId, paymentMethod: "cod" });
    }

    // 1) create the order at Razorpay (amount is in paise)
    const rzp = await razorpay.orders.create({
      amount: Math.round(total * 100),
      currency: "INR",
      receipt: `madipro_${Date.now()}`,
    });

    // 2) save it in MySQL as "pending"
    await conn.beginTransaction();
    const [result] = await conn.query(
      `INSERT INTO orders (user_id, total, ship_name, ship_phone, ship_address, razorpay_order_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [String(req.user._id), total, name, phone, address, rzp.id]
    );
    for (const { product, qty } of lines) {
      await conn.query(
        `INSERT INTO order_items (order_id, product_id, seller_id, name, price, qty) VALUES (?, ?, ?, ?, ?, ?)`,
        [result.insertId, String(product._id), String(product.seller?._id || ""), product.name, product.price, qty]
      );
    }
    await conn.commit();

    res.status(201).json({
      success: true,
      orderId: result.insertId,
      razorpayOrderId: rzp.id,
      amount: rzp.amount,
      currency: rzp.currency,
      keyId: process.env.RAZORPAY_KEY_ID,
    });
  } catch (error) {
    console.error("createOrder failed:", error?.error || error); // asli wajah terminal mein aayegi
    await conn.rollback().catch(() => {});

    // Razorpay errors are plain objects: show their reason to the user
    if (error?.error?.description) {
      return res.status(502).json({
        success: false,
        message: `Payment gateway: ${error.error.description}`,
      });
    }
    next(error);
  } finally {
    conn.release();
  }
};

// @route POST /api/orders/verify   body: { razorpay_order_id, razorpay_payment_id, razorpay_signature }
const verifyPayment = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({ success: false, message: "Missing payment details" });
    }

    const [rows] = await conn.query(`SELECT * FROM orders WHERE razorpay_order_id = ? AND user_id = ?`, [
      razorpay_order_id,
      String(req.user._id),
    ]);
    const order = rows[0];
    if (!order) return res.status(404).json({ success: false, message: "Order not found" });
    if (order.status === "cancelled") {
      return res.status(409).json({
        success: false,
        message: "This order was cancelled. If money was deducted, it will be refunded - please contact support.",
      });
    }

    // the signature proves the payment really came from Razorpay
    const expected = crypto
      .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");
    const a = Buffer.from(expected);
    const b = Buffer.from(String(razorpay_signature));
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      await conn.query(`UPDATE orders SET payment_status='failed' WHERE id=? AND payment_status='pending'`, [order.id]);
      return res.status(400).json({ success: false, message: "Payment verification failed" });
    }

    // only the first call (this one or the webhook) changes the order
    const result = await markOrderPaid(order, razorpay_payment_id);
    if (result === "oversold") {
      return res.status(409).json({
        success: false,
        message: "Sorry, an item in your order just went out of stock. Your payment is being refunded (5-7 working days).",
      });
    }

    res.status(200).json({ success: true, message: "Payment successful", orderId: order.id });
  } catch (error) {
    await conn.rollback().catch(() => {});
    next(error);
  } finally {
    conn.release();
  }
};

// @route GET /api/orders/mine
const getMyOrders = async (req, res, next) => {
  try {
    const [orders] = await pool.query(`SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 100`, [
      String(req.user._id),
    ]);
    if (orders.length) {
      const [items] = await pool.query(`SELECT * FROM order_items WHERE order_id IN (?)`, [orders.map((o) => o.id)]);
      orders.forEach((o) => (o.items = items.filter((i) => i.order_id === o.id)));
    }
    res.status(200).json({ success: true, orders });
  } catch (error) {
    next(error);
  }
};


// allowed status changes (cancel + refund is added in a later step)
const NEXT_STATUS = { paid: ["shipped"], placed: ["shipped"], shipped: ["delivered"] };

// @route PATCH /api/orders/:id/status   body: { status: "shipped" | "delivered" }   (seller or admin)
// Admin can update any order. A seller can only update an order whose items ALL belong to that seller.
const updateOrderStatus = async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const status = text(req.body.status);
    if (!Number.isInteger(id) || id < 1) {
      return res.status(400).json({ success: false, message: "Invalid order id" });
    }

    const [rows] = await pool.query(`SELECT * FROM orders WHERE id = ?`, [id]);
    const order = rows[0];
    if (!order) return res.status(404).json({ success: false, message: "Order not found" });

    if (req.user.role === "seller") {
      const [items] = await pool.query(`SELECT seller_id FROM order_items WHERE order_id = ?`, [id]);
      const mine = items.length > 0 && items.every((i) => i.seller_id === String(req.user._id));
      if (!mine) {
        return res.status(403).json({ success: false, message: "This order is not only yours. Ask the admin to update it." });
      }
    }

    if (!(NEXT_STATUS[order.status] || []).includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Cannot change an order from "${order.status}" to "${status}"`,
      });
    }

    // "AND status = ?" makes sure two people cannot update the same order at the same moment
    const [upd] = await pool.query(
      // a delivered COD order means the cash has been collected
      `UPDATE orders SET status = ?, payment_status = IF(payment_method = 'cod' AND ? = 'delivered', 'paid', payment_status)
       WHERE id = ? AND status = ?`,
      [status, status, id, order.status]
    );
    if (upd.affectedRows !== 1) {
      return res.status(409).json({ success: false, message: "Order was just updated by someone else. Refresh and try again." });
    }

    await notify(order.user_id, {
      type: "order",
      title: `Order #${id} ${status}`,
      message: status === "shipped" ? "Your order is on its way." : "Your order has been delivered.",
      link: "/orders",
    });

    res.status(200).json({ success: true, message: `Order marked as ${status}`, orderId: id, status });
  } catch (error) {
    next(error);
  }
};


// @route GET /api/orders/:id   (buyer: own order only)
const getOrder = async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) {
      return res.status(400).json({ success: false, message: "Invalid order id" });
    }
    const [rows] = await pool.query(`SELECT * FROM orders WHERE id = ? AND user_id = ?`, [id, String(req.user._id)]);
    const order = rows[0];
    if (!order) return res.status(404).json({ success: false, message: "Order not found" });
    const [items] = await pool.query(`SELECT * FROM order_items WHERE order_id = ?`, [id]);
    order.items = items;
    res.status(200).json({ success: true, order });
  } catch (error) {
    next(error);
  }
};

// @route POST /api/orders/:id/cancel   (buyer: own order, admin: any order)
// Only "pending" (unpaid) and "paid" (not shipped yet) orders can be cancelled.
// A paid order is refunded in full through Razorpay and its stock is put back.
const cancelOrder = async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) {
      return res.status(400).json({ success: false, message: "Invalid order id" });
    }

    const isAdmin = req.user.role === "admin";
    const [rows] = await pool.query(`SELECT * FROM orders WHERE id = ?`, [id]);
    const order = rows[0];
    if (!order || (!isAdmin && order.user_id !== String(req.user._id))) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }
    if (!["pending", "paid", "placed"].includes(order.status)) {
      return res.status(400).json({
        success: false,
        message: order.status === "cancelled" ? "Order is already cancelled" : `A ${order.status} order cannot be cancelled`,
      });
    }

    const wasPaid = order.status === "paid";

    // claim the cancellation first, so two clicks can never refund twice
    const [claim] = await pool.query(
      `UPDATE orders SET status = 'cancelled' WHERE id = ? AND status = ?`,
      [id, order.status]
    );
    if (claim.affectedRows !== 1) {
      return res.status(409).json({ success: false, message: "Order was just updated. Refresh and try again." });
    }

    if (wasPaid) {
      try {
        const [pay] = await pool.query(`SELECT * FROM payments WHERE order_id = ? AND status = 'success' LIMIT 1`, [id]);
        if (!pay[0]) throw new Error("No payment found for this order");

        const refund = await razorpay.payments.refund(pay[0].razorpay_payment_id, {
          amount: Math.round(Number(order.total) * 100),
          notes: { orderId: String(id), cancelledBy: req.user.role },
        });

        await pool.query(`UPDATE payments SET status='refunded', refund_id=?, refunded_at=NOW() WHERE id=?`, [refund.id, pay[0].id]);
        await pool.query(`UPDATE orders SET payment_status='refunded' WHERE id=?`, [id]);
      } catch (err) {
        // refund failed: put the order back exactly as it was, nothing is lost
        await pool.query(`UPDATE orders SET status = ? WHERE id = ? AND status = 'cancelled'`, [order.status, id]);
        console.error("refund failed:", err?.error || err);
        return res.status(502).json({
          success: false,
          message: err?.error?.description ? `Refund failed: ${err.error.description}` : "Refund failed. Please try again.",
        });
      }
    } else {
      // unpaid: make sure a late payment attempt can not turn it into a paid order
      await pool.query(`UPDATE orders SET payment_status='failed' WHERE id=? AND payment_status='pending'`, [id]);
    }

    const [items] = await pool.query(`SELECT product_id, seller_id, name, qty FROM order_items WHERE order_id = ?`, [id]);

    // paid and COD orders had their stock reduced - give it back
    if (wasPaid || order.status === "placed") {
      for (const it of items) {
        await Product.updateOne({ _id: it.product_id }, { $inc: { stock: it.qty } });
      }
    }

    // tell the people involved (notify never throws)
    const sellers = new Set(items.map((i) => i.seller_id).filter(Boolean));
    for (const sellerId of sellers) {
      await notify(sellerId, {
        type: "order",
        title: `Order #${id} cancelled`,
        message: "Do not ship this order.",
        link: "/seller/orders",
      });
    }
    if (isAdmin && order.user_id !== String(req.user._id)) {
      await notify(order.user_id, {
        type: "order",
        title: `Order #${id} cancelled`,
        message: wasPaid ? "Your payment will be refunded in 5-7 working days." : "Your order was cancelled. You have not been charged.",
        link: "/orders",
      });
    }

    res.status(200).json({
      success: true,
      message: wasPaid ? "Order cancelled. Refund started (5-7 working days)." : "Order cancelled.",
      orderId: id,
      refunded: wasPaid,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = { createOrder, verifyPayment, getMyOrders, updateOrderStatus, getOrder, cancelOrder };