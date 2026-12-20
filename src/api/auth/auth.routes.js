const express = require("express");
const {
  registerUser,
  loginUser,
  googleLogin,
  logoutUser,
  getMe,
  updateProfile,
  changePassword,
  forgotPassword,
  resetPassword,
  verifyEmail,
  resendVerification,
} = require("./auth.controller");
const { protect } = require("../../middleware/auth.middleware");
const upload = require("../../middleware/upload.middleware");
const { loginLimiter, registerLimiter, mailLimiter } = require("../../middleware/rateLimit.middleware");

const router = express.Router();

// sign up / log in (rate limited)
router.post("/register", registerLimiter, registerUser);
router.post("/login", loginLimiter, loginUser);
router.post("/google", loginLimiter, googleLogin);

// emails (rate limited, so nobody can flood an inbox)
router.post("/forgot-password", mailLimiter, forgotPassword);
router.post("/resend-verification", mailLimiter, resendVerification);

// links from emails
router.post("/reset-password/:token", resetPassword);
router.post("/verify-email/:token", verifyEmail);

// logged-in user
router.post("/logout", protect, logoutUser);
router.get("/me", protect, getMe);
router.put("/profile", protect, upload.imageOnly.single("avatar"), updateProfile);
router.put("/password", protect, changePassword);

module.exports = router;
