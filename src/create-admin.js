require("dotenv").config();
const connectDB = require("./config/db");
const User = require("./models/User");
const { hashPassword } = require("./utils/hashPassword");

(async () => {
  const [email, password, name = "Admin"] = process.argv.slice(2);
  if (!email || !password || password.length < 6) {
    console.log('Usage: node src/create-admin.js <email> <password (min 6 chars)> ["Name"]');
    process.exit(1);
  }

  await connectDB();
  const hashed = await hashPassword(password);
  const existing = await User.findOne({ email: email.toLowerCase().trim() });

  if (existing) {
    existing.role = "admin";
    existing.isBanned = false;
    existing.password = hashed;
    await existing.save();
    console.log(`Updated existing account -> admin: ${existing.email}`);
  } else {
    const user = await User.create({ name, email, password: hashed, role: "admin" });
    console.log(`Created admin: ${user.email}`);
  }
  process.exit(0);
})();