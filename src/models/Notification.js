const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    // e.g. "prescription_approved", "prescription_rejected", "prescription_new", "message", "review", "order", "low_stock"
    type: { type: String, default: "info", trim: true },
    title: { type: String, required: true, trim: true, maxlength: 150 },
    message: { type: String, trim: true, maxlength: 300, default: "" },
    link: { type: String, trim: true, default: "" }, // page to open when it is clicked, e.g. "/admin/messages"
    isRead: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// newest first, per user
notificationSchema.index({ user: 1, createdAt: -1 });
notificationSchema.index({ user: 1, isRead: 1 }); // the unread counter
// old notifications delete themselves after 60 days
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 24 * 60 * 60 });

module.exports = mongoose.model("Notification", notificationSchema);