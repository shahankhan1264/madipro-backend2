const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Name is required"],
      trim: true,
    },
    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: {
      type: String,
      required: [
        function () {
          return !this.googleId; // password is only required for non-Google accounts
        },
        "Password is required",
      ],
      minlength: 6,
      select: false,
    },
    googleId: { type: String, unique: true, sparse: true },
    phone: {
      type: String,
      trim: true,
    },
    address: {
      street: String,
      city: String,
      state: String,
      pincode: String,
    },
    role: {
      type: String,
      enum: ["buyer", "seller", "admin"],
      default: "buyer",
    },
    // Seller-only fields
    storeName: { type: String, trim: true },
    storeLocation: {
      lat: { type: Number, min: -90, max: 90 },
      lng: { type: Number, min: -180, max: 180 },
    },
    bio: { type: String, trim: true, maxlength: 500 },
    avatar: { type: String, default: "" },
    // Admin can ban any buyer/seller. Banned accounts cannot log in or use the API.
    isBanned: { type: Boolean, default: false },
    banReason: { type: String, trim: true },
    // Password reset (the token is stored hashed, never in plain text)
    resetPasswordToken: { type: String, select: false },
    resetPasswordExpires: { type: Date, select: false },
    // Email verification. Old accounts have no value here and are treated as verified;
    // only brand new sign-ups get `false` until they click the link in the email.
    isEmailVerified: { type: Boolean },
    emailVerifyToken: { type: String, select: false },
    emailVerifyExpires: { type: Date, select: false },
  },
  { timestamps: true }
);

module.exports = mongoose.model("User", userSchema);
