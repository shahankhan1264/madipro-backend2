require("dotenv").config();
const mongoose = require("mongoose");
const app = require("./app");
const connectDB = require("./config/db");
const { initMySQL, pool } = require("./config/mysql");
const { cloudinaryConfigured } = require("./utils/uploadImage");

const PORT = process.env.PORT || 5000;
const isProduction = process.env.NODE_ENV === "production";

// In production refuse to start with a missing / unsafe setting, instead of failing later in front of customers.
const checkProductionConfig = () => {
  const problems = [];
  const env = process.env;
  for (const key of [
    "MONGO_URI",
    "MYSQL_HOST",
    "MYSQL_USER",
    "MYSQL_PASSWORD",
    "MYSQL_DATABASE",
    "RAZORPAY_KEY_ID",
    "RAZORPAY_KEY_SECRET",
    "RAZORPAY_WEBHOOK_SECRET",
  ]) {
    if (!env[key]) problems.push(`${key} is not set`);
  }
  if (!env.JWT_SECRET || env.JWT_SECRET.length < 32) problems.push("JWT_SECRET must be at least 32 characters");
  if (!env.CLIENT_URL || /localhost|127\.0\.0\.1/.test(env.CLIENT_URL)) problems.push("CLIENT_URL must be your real frontend URL (https://...)");
  // local /uploads is wiped on most hosts at every deploy, and prescriptions must be private
  if (!cloudinaryConfigured()) problems.push("Cloudinary keys (CLOUDINARY_CLOUD_NAME / _API_KEY / _API_SECRET) are not set");
  if (/^rzp_test_/.test(env.RAZORPAY_KEY_ID || "")) console.warn("WARNING: running in production with Razorpay TEST keys (no real money will move)");

  if (problems.length) {
    console.error("Cannot start in production:\n - " + problems.join("\n - "));
    process.exit(1);
  }
};

let server;
let shuttingDown = false;

// Finish the requests that are running, close both databases, then exit (host sends SIGTERM on every deploy)
const shutdown = (reason, code = 0) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${reason}: shutting down...`);
  setTimeout(() => process.exit(1), 10000).unref(); // do not hang forever
  const closeDatabases = async () => {
    await mongoose.connection.close().catch(() => {});
    await pool.end().catch(() => {});
    process.exit(code);
  };
  if (server) server.close(closeDatabases);
  else closeDatabases();
};

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("unhandledRejection", (reason) => {
  console.error("Unhandled promise rejection:", reason);
});
process.on("uncaughtException", (err) => {
  console.error("Uncaught exception:", err);
  shutdown("uncaughtException", 1); // the process manager (Render, pm2...) starts a fresh copy
});

const startServer = async () => {
  if (isProduction) checkProductionConfig();

  await connectDB();

  // create / update the MySQL tables first, so no request can arrive before they exist
  try {
    await initMySQL();
  } catch (err) {
    console.error("MySQL error:", err.message);
    process.exit(1);
  }

  server = app.listen(PORT, () => {
    console.log(`Server running in ${process.env.NODE_ENV || "development"} mode on port ${PORT}`);
  });
};

startServer();
