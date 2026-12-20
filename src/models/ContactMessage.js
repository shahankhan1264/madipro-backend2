const mongoose = require("mongoose");

const contactMessageSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 150 },
    phone: { type: String, trim: true, maxlength: 20 },
    subject: { type: String, trim: true, maxlength: 150 },
    message: { type: String, required: true, trim: true, maxlength: 2000 },
    isRead: { type: Boolean, default: false },
    // admin answers (each one was also emailed to the sender)
    replies: [
      {
        message: { type: String, required: true, trim: true, maxlength: 3000 },
        by: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        byName: { type: String, trim: true },
        sentAt: { type: Date, default: Date.now },
        _id: false,
      },
    ],
  },
  { timestamps: true }
);

module.exports = mongoose.model("ContactMessage", contactMessageSchema);