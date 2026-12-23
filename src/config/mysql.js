const mysql = require("mysql2/promise");

const pool = mysql.createPool({
  host: process.env.MYSQL_HOST || "localhost",
  port: Number(process.env.MYSQL_PORT) || 3306, // TiDB Cloud uses 4000
  user: process.env.MYSQL_USER || "root",
  password: process.env.MYSQL_PASSWORD || "",
  database: process.env.MYSQL_DATABASE || "madipro",
  waitForConnections: true,
  connectionLimit: 10,
  decimalNumbers: true,
  // local MySQL 8 sometimes needs this; never in production (it weakens the login handshake)
  allowPublicKeyRetrieval: process.env.NODE_ENV !== "production",
  // managed MySQL (PlanetScale, Aiven, RDS...) usually requires TLS: set MYSQL_SSL=true
  // optional MYSQL_SSL_CA = the provider's CA certificate text (PEM), if it is not a well-known CA
  ssl:
    process.env.MYSQL_SSL === "true"
      ? { rejectUnauthorized: true, ...(process.env.MYSQL_SSL_CA ? { ca: process.env.MYSQL_SSL_CA.replace(/\\n/g, "\n") } : {}) }
      : undefined,
});

// creates the tables the first time the server starts
const initMySQL = async () => {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS orders (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id VARCHAR(24) NOT NULL,
      total DECIMAL(10,2) NOT NULL,
      status ENUM('pending','paid','shipped','delivered','cancelled') NOT NULL DEFAULT 'pending',
      payment_status ENUM('pending','paid','failed') NOT NULL DEFAULT 'pending',
      ship_name VARCHAR(100) NOT NULL,
      ship_phone VARCHAR(20) NOT NULL,
      ship_address TEXT NOT NULL,
      razorpay_order_id VARCHAR(64) UNIQUE,
      razorpay_payment_id VARCHAR(64),
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_user (user_id)
    )`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS order_items (
      id INT AUTO_INCREMENT PRIMARY KEY,
      order_id INT NOT NULL,
      product_id VARCHAR(24) NOT NULL,
      seller_id VARCHAR(24),
      name VARCHAR(200) NOT NULL,
      price DECIMAL(10,2) NOT NULL,
      qty INT NOT NULL,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    )`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS payments (
      id INT AUTO_INCREMENT PRIMARY KEY,
      order_id INT NOT NULL,
      razorpay_order_id VARCHAR(64) NOT NULL,
      razorpay_payment_id VARCHAR(64) NOT NULL,
      amount DECIMAL(10,2) NOT NULL,
      status ENUM('success','failed') NOT NULL DEFAULT 'success',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    )`);
  // step 6: which prescription an order used
  const [rxCol] = await pool.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'prescription_id'`
  );
  if (!rxCol.length) {
    await pool.query(`ALTER TABLE orders ADD COLUMN prescription_id VARCHAR(24) NULL`);
  }
  // step 4: refunds (safe to run on every start)
  await pool.query(`ALTER TABLE orders MODIFY payment_status ENUM('pending','paid','failed','refunded') NOT NULL DEFAULT 'pending'`);
  await pool.query(`ALTER TABLE payments MODIFY status ENUM('success','failed','refunded') NOT NULL DEFAULT 'success'`);
  const [cols] = await pool.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'payments' AND COLUMN_NAME = 'refund_id'`
  );
  if (!cols.length) {
    await pool.query(`ALTER TABLE payments ADD COLUMN refund_id VARCHAR(64) NULL`);
    await pool.query(`ALTER TABLE payments ADD COLUMN refunded_at TIMESTAMP NULL`);
  }
  // Cash on Delivery: "placed" = COD order waiting to be shipped
  await pool.query(`ALTER TABLE orders MODIFY status ENUM('pending','paid','shipped','delivered','cancelled','placed') NOT NULL DEFAULT 'pending'`);
  const [methodCol] = await pool.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'payment_method'`
  );
  if (!methodCol.length) {
    await pool.query(`ALTER TABLE orders ADD COLUMN payment_method ENUM('online','cod') NOT NULL DEFAULT 'online'`);
  }
  console.log("MySQL ready");
};

module.exports = { pool, initMySQL };