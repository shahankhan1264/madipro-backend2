const crypto = require("crypto");
const Razorpay = require("razorpay");
const { pool } = require("../../config/mysql");
const { markOrderPaid } = require("../../utils/orderPayment");

const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
});

// @route POST /api/webhooks/razorpay
// Razorpay calls this by itself after a payment, even if the buyer closed the browser.
// It needs the RAW body (see app.js) to check the signature.
const razorpayWebhook = async (req, res) => {
  try {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!secret) {
      console.error("webhook: RAZORPAY_WEBHOOK_SECRET is not set in .env");
      return res.status(500).json({ success: false, message: "Webhook not configured" });
    }

    const raw = req.body; // a Buffer, because of express.raw
    const signature = String(req.headers["x-razorpay-signature"] || "");
    const expected = crypto.createHmac("sha256", secret).update(raw).digest("hex");
    const a = Buffer.from(expected);
    const b = Buffer.from(signature);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(400).json({ success: false, message: "Invalid signature" });
    }

    const event = JSON.parse(raw.toString("utf8"));

    // we only need one event: a captured (successful) payment
    if (event.event !== "payment.captured") {
      return res.status(200).json({ success: true, ignored: event.event });
    }

    const payment = event.payload?.payment?.entity;
    if (!payment?.id || !payment?.order_id) {
      return res.status(200).json({ success: true, ignored: "no payment data" });
    }

    const [rows] = await pool.query(`SELECT * FROM orders WHERE razorpay_order_id = ?`, [payment.order_id]);
    const order = rows[0];
    if (!order) return res.status(200).json({ success: true, ignored: "unknown order" });

    // wrong amount: never mark it paid
    if (payment.amount !== Math.round(Number(order.total) * 100)) {
      console.error(`webhook: amount mismatch for order ${order.id}`, payment.amount, order.total);
      return res.status(200).json({ success: true, ignored: "amount mismatch" });
    }

    if (order.status === "pending" && ["pending", "failed"].includes(order.payment_status)) {
      // browser closed before /verify ran: finish the order now
      await markOrderPaid(order, payment.id);
    } else if (order.status === "cancelled" && order.payment_status === "failed") {
      // the order was cancelled while unpaid, but the money still arrived: send it back
      const [seen] = await pool.query(`SELECT id FROM payments WHERE razorpay_payment_id = ?`, [payment.id]);
      if (!seen.length) {
        const refund = await razorpay.payments.refund(payment.id, {
          amount: payment.amount,
          notes: { orderId: String(order.id), reason: "paid after cancellation" },
        });
        await pool.query(
          `INSERT INTO payments (order_id, razorpay_order_id, razorpay_payment_id, amount, status, refund_id, refunded_at)
           VALUES (?, ?, ?, ?, 'refunded', ?, NOW())`,
          [order.id, order.razorpay_order_id, payment.id, order.total, refund.id]
        );
        await pool.query(`UPDATE orders SET payment_status='refunded' WHERE id = ?`, [order.id]);
      }
    }
    // already paid / already refunded: nothing to do (Razorpay may send the same event twice)

    return res.status(200).json({ success: true });
  } catch (error) {
    // a 500 makes Razorpay try again later
    console.error("webhook failed:", error?.error || error);
    return res.status(500).json({ success: false, message: "Webhook error" });
  }
};

module.exports = { razorpayWebhook };