const mongoose = require("mongoose");

// One chat between two people, about one product or one order (or a direct admin chat).
const conversationSchema = new mongoose.Schema(
  {
    participants: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
      validate: [(v) => v.length === 2, "A conversation has exactly two people"],
      index: true,
    },
    // makes the same pair + same topic reuse ONE conversation (no duplicates)
    key: { type: String, required: true, unique: true },
    product: { type: mongoose.Schema.Types.ObjectId, ref: "Product", default: null },
    orderId: { type: Number, default: null }, // order id lives in MySQL
    subject: { type: String, trim: true, maxlength: 200, default: "" },
    lastMessage: { type: String, default: "" },
    lastSender: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    lastMessageAt: { type: Date, default: Date.now, index: true },
    unread: [{ _id: false, user: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, count: { type: Number, default: 0 } }],
    // "delete chat for me": that person no longer sees anything older than this time (the other person keeps all)
    clearedAt: [{ _id: false, user: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, at: { type: Date, required: true } }],
  },
  { timestamps: true }
);

conversationSchema.index({ "unread.user": 1 }); // the unread-messages counter

module.exports = mongoose.model("Conversation", conversationSchema);
