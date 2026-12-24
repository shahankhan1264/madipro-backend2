const crypto = require("crypto");
const User = require("../../models/User");
const { toPoint } = require("../../utils/nearby");
const generateToken = require("../../utils/generateToken");
const { hashPassword, comparePassword } = require("../../utils/hashPassword");
const uploadImage = require("../../utils/uploadImage");
const sendEmail = require("../../utils/sendEmail");
const { passwordError } = require("../../utils/validatePassword");
const { OAuth2Client } = require("google-auth-library");
const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

const publicUser = (user) => ({
  _id: user._id,
  name: user.name,
  email: user.email,
  role: user.role,
  phone: user.phone,
  address: user.address,
  storeName: user.storeName,
  storeLocation: user.storeLocation,
  bio: user.bio,
  avatar: user.avatar,
  isBanned: user.isBanned,
  createdAt: user.createdAt,
});

// "Rahul@Test.com " -> "rahul@test.com"
const cleanEmail = (value) => (value || "").toLowerCase().trim();

const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");

const DAY = 24 * 60 * 60 * 1000;

// creates a 24 hour verification link and emails it
const sendVerificationEmail = async (user) => {
  const token = crypto.randomBytes(32).toString("hex");
  user.emailVerifyToken = sha256(token); // only the hash is stored
  user.emailVerifyExpires = new Date(Date.now() + DAY);
  await user.save({ validateBeforeSave: false });

  const link = `${process.env.CLIENT_URL || "http://localhost:5173"}/verify-email/${token}`;
  await sendEmail({
    to: user.email,
    subject: "Verify your email for Madipro",
    text: `Hi ${user.name},\n\nWelcome to Madipro! Open this link to verify your email and log in (valid for 24 hours):\n${link}\n\nIf you did not create this account, you can ignore this email.`,
    html: `<p>Hi ${user.name},</p><p>Welcome to Madipro! Click the button to verify your email and log in. The link is valid for <b>24 hours</b>.</p><p><a href="${link}" style="background:#0ea5e9;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">Verify my email</a></p><p>If you did not create this account, you can ignore this email.</p>`,
  });
};

// @desc    Register new user (they must verify their email before they can log in)
// @route   POST /api/auth/register
// @access  Public
const registerUser = async (req, res, next) => {
  try {
    const { name, password, phone } = req.body;
    const email = cleanEmail(req.body.email);

    if (!name || !email || !password) {
      return res.status(400).json({ success: false, message: "Name, email and password are required" });
    }

    const pwError = passwordError(password);
    if (pwError) return res.status(400).json({ success: false, message: pwError });

    const userExists = await User.findOne({ email });
    if (userExists) {
      return res.status(400).json({ success: false, message: "User already exists with this email" });
    }

    const hashedPassword = await hashPassword(password);

    const user = await User.create({
      name,
      email,
      password: hashedPassword,
      phone,
      role: "buyer", // public sign-up is always a buyer; sellers are created by an admin
      isEmailVerified: false,
    });

    // no login yet: the user logs in by clicking the link in the email
    let mailSent = true;
    try {
      await sendVerificationEmail(user);
    } catch (err) {
      mailSent = false;
      console.error("Verification email failed:", err.message);
    }

    res.status(201).json({
      success: true,
      needsVerification: true,
      email: user.email,
      message: mailSent
        ? "Account created! We sent a verification link to your email."
        : "Account created, but we could not send the email. Please use 'Resend link'.",
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Login user
// @route   POST /api/auth/login
// @access  Public
const loginUser = async (req, res, next) => {
  try {
    const { password } = req.body;
    const email = cleanEmail(req.body.email);

    if (!email || !password) {
      return res.status(400).json({ success: false, message: "Email and password are required" });
    }

    const user = await User.findOne({ email }).select("+password");
    if (!user) {
      return res.status(401).json({ success: false, message: "Invalid email or password" });
    }

    // account created through Google has no password
    if (!user.password) {
      return res.status(401).json({
        success: false,
        message: "This account uses Google sign-in. Please use the 'Continue with Google' button.",
      });
    }

    const isMatch = await comparePassword(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: "Invalid email or password" });
    }

    if (user.isBanned) {
      return res.status(403).json({
        success: false,
        message: "Your account has been banned. Contact support.",
      });
    }

    // only brand new sign-ups have `false`; older accounts have no value and are fine
    if (user.isEmailVerified === false) {
      return res.status(403).json({
        success: false,
        code: "EMAIL_NOT_VERIFIED",
        email: user.email,
        message: "Please verify your email first. We sent you a link when you registered.",
      });
    }

    generateToken(res, user._id);

    res.status(200).json({
      success: true,
      user: publicUser(user),
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Verify email using the emailed link (this also logs the user in)
// @route   POST /api/auth/verify-email/:token
// @access  Public
const verifyEmail = async (req, res, next) => {
  try {
    const user = await User.findOne({
      emailVerifyToken: sha256(req.params.token),
      emailVerifyExpires: { $gt: new Date() },
    }).select("+emailVerifyToken +emailVerifyExpires");

    if (!user) {
      return res.status(400).json({ success: false, message: "This verification link is invalid or has expired" });
    }
    if (user.isBanned) {
      return res.status(403).json({ success: false, message: "Your account has been banned. Contact support." });
    }

    user.isEmailVerified = true;
    user.emailVerifyToken = undefined;
    user.emailVerifyExpires = undefined;
    await user.save({ validateBeforeSave: false });

    generateToken(res, user._id); // clicking the link logs the user in
    res.status(200).json({ success: true, user: publicUser(user) });
  } catch (error) {
    next(error);
  }
};

// @desc    Send a new verification link
// @route   POST /api/auth/resend-verification    body: { email }
// @access  Public
const resendVerification = async (req, res, next) => {
  try {
    const email = cleanEmail(req.body.email);
    if (!email) {
      return res.status(400).json({ success: false, message: "Please enter your email" });
    }

    // same answer whether the account exists or not
    const reply = { success: true, message: "If this account needs verification, a new link has been sent." };

    const user = await User.findOne({ email }).select("+emailVerifyExpires");
    if (!user || user.isBanned || user.isEmailVerified !== false) return res.status(200).json(reply);

    // one email per minute (the link was created at: expires minus 24 hours)
    if (user.emailVerifyExpires) {
      const sentAt = user.emailVerifyExpires.getTime() - DAY;
      if (Date.now() - sentAt < 60 * 1000) {
        return res.status(429).json({ success: false, message: "Please wait a minute before asking for another link" });
      }
    }

    try {
      await sendVerificationEmail(user);
    } catch (err) {
      console.error("Verification email failed:", err.message);
    }
    res.status(200).json(reply);
  } catch (error) {
    next(error);
  }
};

// @desc    Login / sign up with Google
// @route   POST /api/auth/google    body: { credential }
// @access  Public
const googleLogin = async (req, res, next) => {
  try {
    const { credential } = req.body;
    if (!credential) {
      return res.status(400).json({ success: false, message: "Google credential is required" });
    }
    if (!process.env.GOOGLE_CLIENT_ID) {
      return res.status(500).json({ success: false, message: "Google sign-in is not configured on the server" });
    }

    // Google signs this token; verifyIdToken checks the signature, expiry and that it was meant for OUR app
    let payload;
    try {
      const ticket = await googleClient.verifyIdToken({
        idToken: credential,
        audience: process.env.GOOGLE_CLIENT_ID,
      });
      payload = ticket.getPayload();
    } catch {
      return res.status(401).json({ success: false, message: "Google sign-in failed. Please try again." });
    }

    if (!payload?.email || !payload.email_verified) {
      return res.status(401).json({ success: false, message: "Your Google email is not verified" });
    }

    const email = cleanEmail(payload.email);
    let user = await User.findOne({ $or: [{ googleId: payload.sub }, { email }] });

    if (!user) {
      // brand new person -> always a buyer (Google already verified the email)
      user = await User.create({
        name: payload.name || email.split("@")[0],
        email,
        googleId: payload.sub,
        avatar: payload.picture || "",
        role: "buyer",
        isEmailVerified: true,
      });
    } else {
      if (user.googleId && user.googleId !== payload.sub) {
        return res
          .status(401)
          .json({ success: false, message: "This email is linked to a different Google account" });
      }
      if (user.isBanned) {
        return res.status(403).json({ success: false, message: "Your account has been banned. Contact support." });
      }
      // existing account with the same email: link it to Google
      let changed = false;
      if (!user.googleId) {
        user.googleId = payload.sub;
        changed = true;
      }
      if (!user.avatar && payload.picture) {
        user.avatar = payload.picture;
        changed = true;
      }
      // Google has proved the person owns this email
      if (user.isEmailVerified === false) {
        user.isEmailVerified = true;
        changed = true;
      }
      if (changed) await user.save();
    }

    generateToken(res, user._id);
    res.status(200).json({ success: true, user: publicUser(user) });
  } catch (error) {
    next(error);
  }
};

// @desc    Logout user (clear cookie)
// @route   POST /api/auth/logout
// @access  Private
const logoutUser = (req, res) => {
  res.cookie("token", "", {
    httpOnly: true,
    expires: new Date(0),
  });
  res.status(200).json({ success: true, message: "Logged out successfully" });
};

// @desc    Get logged-in user's profile
// @route   GET /api/auth/me
// @access  Private
const getMe = async (req, res, next) => {
  try {
    // req.user is set by the `protect` middleware
    res.status(200).json({ success: true, user: publicUser(req.user) });
  } catch (error) {
    next(error);
  }
};

// @desc    Update logged-in user's profile (any role)
// @route   PUT /api/auth/profile   (multipart/form-data, optional "avatar" file)
// @access  Private
const updateProfile = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id);
    const { name, phone, bio, storeName, street, city, state, pincode } = req.body;

    if (name !== undefined) {
      if (!name.trim()) {
        return res.status(400).json({ success: false, message: "Name cannot be empty" });
      }
      user.name = name.trim();
    }
    if (phone !== undefined) user.phone = phone;
    if (bio !== undefined) user.bio = bio;
    if (user.role === "seller" && storeName !== undefined) user.storeName = storeName;

    const { storeLat, storeLng } = req.body;
    if (user.role === "seller" && storeLat !== undefined && storeLng !== undefined) {
      if (!String(storeLat).trim() && !String(storeLng).trim()) {
        user.storeLocation = undefined; // both boxes emptied: remove the location
      } else {
        const point = toPoint(storeLat, storeLng);
        if (!point) {
          return res.status(400).json({ success: false, message: "Please enter a valid latitude and longitude" });
        }
        user.storeLocation = point;
      }
    }

    if ([street, city, state, pincode].some((v) => v !== undefined)) {
      user.address = {
        street: street ?? user.address?.street,
        city: city ?? user.address?.city,
        state: state ?? user.address?.state,
        pincode: pincode ?? user.address?.pincode,
      };
    }

    if (req.file) user.avatar = await uploadImage(req.file, "madipro/avatars");

    await user.save();
    res.status(200).json({ success: true, user: publicUser(user) });
  } catch (error) {
    next(error);
  }
};

// @desc    Change password
// @route   PUT /api/auth/password
// @access  Private
const changePassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || typeof currentPassword !== "string") {
      return res.status(400).json({ success: false, message: "Current password is required" });
    }
    const pwError = passwordError(newPassword);
    if (pwError) return res.status(400).json({ success: false, message: pwError });
    const user = await User.findById(req.user._id).select("+password");

    if (!user.password) {
      return res.status(400).json({
        success: false,
        message: "This account signs in with Google, so there is no password to change.",
      });
    }

    if (!(await comparePassword(currentPassword, user.password))) {
      return res.status(400).json({ success: false, message: "Current password is incorrect" });
    }
    user.password = await hashPassword(newPassword);
    await user.save();
    res.status(200).json({ success: true, message: "Password updated" });
  } catch (error) {
    next(error);
  }
};

// @desc    Send a password reset link by email
// @route   POST /api/auth/forgot-password    body: { email }
// @access  Public
const forgotPassword = async (req, res, next) => {
  try {
    const email = cleanEmail(req.body.email);
    if (!email) {
      return res.status(400).json({ success: false, message: "Please enter your email" });
    }

    // same answer whether the account exists or not (so nobody can check which emails are registered)
    const reply = { success: true, message: "If an account exists for this email, a reset link has been sent." };

    const user = await User.findOne({ email });
    if (!user || user.isBanned) return res.status(200).json(reply);

    const token = crypto.randomBytes(32).toString("hex");
    user.resetPasswordToken = sha256(token); // only the hash is stored
    user.resetPasswordExpires = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes
    await user.save({ validateBeforeSave: false });

    const link = `${process.env.CLIENT_URL || "http://localhost:5173"}/reset-password/${token}`;
    try {
      await sendEmail({
        to: user.email,
        subject: "Reset your Madipro password",
        text: `Hi ${user.name},\n\nOpen this link to set a new password (valid for 15 minutes):\n${link}\n\nIf you did not ask for this, you can ignore this email.`,
        html: `<p>Hi ${user.name},</p><p>Click the button to set a new password. The link is valid for <b>15 minutes</b>.</p><p><a href="${link}" style="background:#0ea5e9;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">Reset password</a></p><p>If you did not ask for this, you can ignore this email.</p>`,
      });
    } catch (err) {
      // the email could not be sent: remove the token so it cannot be used
      console.error("Reset email failed:", err.message);
      user.resetPasswordToken = undefined;
      user.resetPasswordExpires = undefined;
      await user.save({ validateBeforeSave: false });
    }

    res.status(200).json(reply);
  } catch (error) {
    next(error);
  }
};

// @desc    Set a new password using the emailed link
// @route   POST /api/auth/reset-password/:token    body: { password }
// @access  Public
const resetPassword = async (req, res, next) => {
  try {
    const { password } = req.body;
    const pwError = passwordError(password);
    if (pwError) return res.status(400).json({ success: false, message: pwError });

    const user = await User.findOne({
      resetPasswordToken: sha256(req.params.token),
      resetPasswordExpires: { $gt: new Date() },
    }).select("+resetPasswordToken +resetPasswordExpires");

    if (!user) {
      return res.status(400).json({ success: false, message: "This reset link is invalid or has expired" });
    }

    user.password = await hashPassword(password); // same hashing as register / change password
    user.resetPasswordToken = undefined;
    user.resetPasswordExpires = undefined;
    await user.save();

    res.status(200).json({ success: true, message: "Password updated. You can log in now." });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  registerUser,
  loginUser,
  verifyEmail,
  resendVerification,
  googleLogin,
  logoutUser,
  getMe,
  updateProfile,
  changePassword,
  forgotPassword,
  resetPassword,
  publicUser,
};