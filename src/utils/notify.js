const Notification = require("../models/Notification");
const User = require("../models/User");

// Creates one notification. It never throws: a failed notification must not break the real action
// (placing an order, approving a prescription...).
const notify = async (userId, { type = "info", title, message = "", link = "" }) => {
  try {
    if (!userId || !title) return;
    await Notification.create({ user: userId, type, title, message, link });
  } catch (err) {
    console.error("notify failed:", err.message);
  }
};

// Sends the same notification to every admin
const notifyAdmins = async (payload) => {
  try {
    const admins = await User.find({ role: "admin", isBanned: { $ne: true } }).select("_id");
    await Promise.all(admins.map((a) => notify(a._id, payload)));
  } catch (err) {
    console.error("notifyAdmins failed:", err.message);
  }
};

module.exports = { notify, notifyAdmins };