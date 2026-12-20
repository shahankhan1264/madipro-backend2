const Razorpay = require("razorpay");
const { pool } = require("../config/mysql");
const Product = require("../models/Product");
const { notify, notifyAdmins } = require("./notify");

const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
});

// The money arrived but an item sold out in the meantime: cancel the order and refund it in full.
const refundOversold = async (order, razorpayPaymentId, productName) => {
  await pool.query(`UPDATE orders SET status='cancelled' WHERE id = ?`, [order.id]);
  try {
    const refund = await razorpay.payments.refund(razorpayPaymentId, {
      amount: Math.round(Number(order.total) * 100),
      notes: { orderId: String(order.id), reason: "out of stock" },
    });
    await pool.query(`UPDATE payments SET status='refunded', refund_id=?, refunded_at=NOW() WHERE order_id = ?`, [refund.id, order.id]);
    await pool.query(`UPDATE orders SET payment_status='refunded' WHERE id = ?`, [order.id]);
    await notify(order.user_id, {
      type: "order",
      title: `Order #${order.id} cancelled`,
      message: `${productName} just went out of stock. Your payment is refunded (5-7 working days).`,
      link: "/orders",
    });
  } catch (err) {
    console.error("auto refund failed:", err?.error || err);
    // the buyer paid but we could not refund: a human must do it
    await notifyAdmins({
      type: "order",
      title: `Manual refund needed: order #${order.id}`,
      message: `${productName} was out of stock and the automatic refund failed. Refund payment ${razorpayPaymentId} in Razorpay.`,
      link: "/admin/orders",
    });
  }
};

// Marks a pending order as paid. Used by BOTH /api/orders/verify (browser) and the Razorpay webhook,
// so whichever arrives first wins and the other one does nothing.
// Returns: true  = this call paid the order
//          false = already handled by someone else
//          "oversold" = an item sold out, the order was cancelled and refunded
const markOrderPaid = async (order, razorpayPaymentId) => {
  const conn = await pool.getConnection();
  let first = false;
  try {
    await conn.beginTransaction();
    const [upd] = await conn.query(
      `UPDATE orders SET payment_status='paid', status='paid', razorpay_payment_id=?
       WHERE id=? AND payment_status IN ('pending','failed') AND status='pending'`,
      [razorpayPaymentId, order.id]
    );
    if (upd.affectedRows === 1) {
      await conn.query(
        `INSERT INTO payments (order_id, razorpay_order_id, razorpay_payment_id, amount) VALUES (?, ?, ?, ?)`,
        [order.id, order.razorpay_order_id, razorpayPaymentId, order.total]
      );
      first = true;
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }

  if (!first) return false;

  const [items] = await pool.query(`SELECT product_id, seller_id, name, qty FROM order_items WHERE order_id = ?`, [order.id]);

  // take the stock; "stock >= qty" makes sure two buyers can never take the last item
  const taken = [];
  let failed = null;
  for (const it of items) {
    const r = await Product.updateOne({ _id: it.product_id, stock: { $gte: it.qty } }, { $inc: { stock: -it.qty } });
    if (r.modifiedCount !== 1) {
      failed = it;
      break;
    }
    taken.push(it);
  }
  if (failed) {
    for (const it of taken) await Product.updateOne({ _id: it.product_id }, { $inc: { stock: it.qty } });
    await refundOversold(order, razorpayPaymentId, failed.name);
    return "oversold";
  }

  // tell the sellers (notify never throws)
  for (const it of items) {
    if (!it.seller_id) continue;
    await notify(it.seller_id, {
      type: "order",
      title: "New order received",
      message: `${it.name} x ${it.qty}`,
      link: "/seller/orders",
    });
    const p = await Product.findById(it.product_id).select("name stock");
    if (p && p.stock <= 5) {
      await notify(it.seller_id, {
        type: "low_stock",
        title: p.stock === 0 ? "Out of stock" : "Low stock",
        message: `${p.name}: ${p.stock} left`,
        link: "/seller",
      });
    }
  }
  return true;
};

module.exports = { markOrderPaid };