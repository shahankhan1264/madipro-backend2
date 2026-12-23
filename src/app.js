const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const helmet = require("helmet");
const mongoose = require("mongoose");
const { pool } = require("./config/mysql");

const { notFound, errorHandler } = require("./middleware/error.middleware");
const { apiLimiter } = require("./middleware/rateLimit.middleware");
const sanitize = require("./middleware/sanitize.middleware");
const authRoutes = require("./api/auth/auth.routes");
const { razorpayWebhook } = require("./api/orders/webhook.controller");

const app = express();

// Behind a proxy (Render, Railway, Nginx...) the real visitor IP arrives in X-Forwarded-For.
// Without this, every visitor looks like the proxy's IP and all share ONE rate limit.
// Production: trust 1 proxy hop. Override with TRUST_PROXY (a number of hops, or "false" to turn it off).
// Do not trust more hops than you really have, or visitors can fake their IP and dodge the rate limit.
const trustProxy = process.env.TRUST_PROXY ?? (process.env.NODE_ENV === "production" ? "1" : "false");
app.set("trust proxy", trustProxy === "false" ? false : Number(trustProxy));

// 1) Security headers (the setting lets the frontend show images from /uploads)
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));

// Razorpay webhook: must come BEFORE express.json, because the signature is checked on the raw body
app.post("/api/webhooks/razorpay", express.raw({ type: "application/json", limit: "1mb" }), razorpayWebhook);

// 2) CORS first, so even error replies (like "Too many requests") reach the browser
app.use(
  cors({
    origin: process.env.CLIENT_URL || "http://localhost:5173",
    credentials: true,
  })
);

// 3) Read the request: JSON, forms and cookies
app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: true, limit: "100kb" }));
app.use(cookieParser());

// 4) Remove "$" and "." keys that try to sneak MongoDB operators into a query (after the parsers)
app.use(sanitize);

// Static folder for uploaded files (e.g. temporary uploads before Cloudinary push)
app.use("/uploads", express.static("uploads"));

// Health check
app.get("/", (req, res) => {
  res.json({ success: true, message: "Madipro API is running" });
});

// Deep health check for the host / uptime monitor: 200 only when BOTH databases answer
app.get("/health", async (req, res) => {
  const mongo = mongoose.connection.readyState === 1;
  let mysql = false;
  try {
    await pool.query("SELECT 1");
    mysql = true;
  } catch {
    /* stays false */
  }
  const ok = mongo && mysql;
  res.status(ok ? 200 : 503).json({ success: ok, mongo, mysql });
});

// 4b) Navbar live counts: has its own per-user limit, so it sits BEFORE the general limiter
app.use("/api/live", require("./api/live/live.routes"));

// 5) Rate limit every /api request (stricter limits sit on login, register and email routes)
app.use("/api", apiLimiter);

// API routes
app.use("/api/auth", authRoutes);
app.use("/api/products", require("./api/products/product.routes"));
app.use("/api/categories", require("./api/categories/category.routes"));
app.use("/api/admin", require("./api/admin/admin.routes"));
app.use("/api/seller", require("./api/seller/seller.routes"));
app.use("/api/scan", require("./api/scan/scan.routes"));
app.use("/api/wishlist", require("./api/wishlist/wishlist.routes"));
app.use("/api/contact", require("./api/contact/contact.routes"));
app.use("/api/orders", require("./api/orders/orders.routes"));
app.use("/api/reviews", require("./api/reviews/reviews.routes"));
app.use("/api/messages", require("./api/messages/messages.routes"));
app.use("/api/notifications", require("./api/notifications/notifications.routes"));
app.use("/api/seller-applications", require("./api/sellerApplications/sellerApplication.routes"));

// Error handling (must be last)
app.use(notFound);
app.use(errorHandler);

module.exports = app;