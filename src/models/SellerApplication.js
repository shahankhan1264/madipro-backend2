const mongoose = require("mongoose");
const { signPrivateFile } = require("../utils/privateFile");

// A buyer asks to become a seller. An admin approves or rejects it.
const sellerApplicationSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    storeName: { type: String, required: true, trim: true, maxlength: 80 },
    phone: { type: String, required: true, trim: true },
    address: { type: String, required: true, trim: true, maxlength: 300 },
    drugLicenseNo: { type: String, required: true, trim: true, maxlength: 40 },
    gstNo: { type: String, trim: true, maxlength: 15, default: "" },
    description: { type: String, trim: true, maxlength: 500, default: "" },
    document: { type: String, required: true }, // licence photo / PDF (Cloudinary URL or /uploads/... path)
    status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending" },
    adminRemark: { type: String, trim: true, default: "" }, // reason when rejected
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    reviewedAt: { type: Date },
  },
  { timestamps: true }
);

// a person can have only ONE application waiting for review (also stops double clicks)
sellerApplicationSchema.index(
  { user: 1 },
  { unique: true, partialFilterExpression: { status: "pending" }, name: "one_pending_per_user" }
);
// fast "my applications, newest first"
sellerApplicationSchema.index({ user: 1, createdAt: -1 });

sellerApplicationSchema.plugin(signPrivateFile, { field: "document" });

module.exports = mongoose.model("SellerApplication", sellerApplicationSchema);