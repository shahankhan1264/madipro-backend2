// One-time migration for an EXISTING database (does not delete anything):
//   - old role "user" becomes "buyer"
//   - products that have no seller get assigned to the first seller (or admin if none)
// Run:  node src/migrate-roles.js
require("dotenv").config();
const connectDB = require("./config/db");
const User = require("./models/User");
const Product = require("./models/Product");

(async () => {
  await connectDB();
  const r = await User.collection.updateMany({ role: "user" }, { $set: { role: "buyer" } });
  console.log(`Users converted user -> buyer: ${r.modifiedCount}`);

  const owner = (await User.findOne({ role: "seller" })) || (await User.findOne({ role: "admin" }));
  if (owner) {
    const p = await Product.collection.updateMany({ seller: { $exists: false } }, { $set: { seller: owner._id } });
    console.log(`Products without a seller assigned to ${owner.email}: ${p.modifiedCount}`);
  }
  process.exit(0);
})();
