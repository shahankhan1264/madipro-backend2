const mongoose = require("mongoose");
const dns = require("dns");

// Fix for "querySrv ECONNREFUSED" on some Windows/network setups where
// Node's internal DNS resolver doesn't pick up the system's DNS servers correctly.
if (process.env.NODE_ENV !== "production") {
  dns.setServers(["8.8.8.8", "8.8.4.4"]);
}

const connectDB = async () => {
  try {
    const conn = await mongoose.connect(process.env.MONGO_URI);
    console.log(`MongoDB Connected: ${conn.connection.host}`);
  } catch (error) {
    console.error(`MongoDB connection error: ${error.message}`);
    process.exit(1);
  }
};

module.exports = connectDB;