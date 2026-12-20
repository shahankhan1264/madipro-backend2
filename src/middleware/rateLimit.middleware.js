const rateLimit = require("express-rate-limit");

const make = (minutes, limit, message, extra = {}) =>
  rateLimit({
    windowMs: minutes * 60 * 1000,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message },
    ...extra,
  });

// the whole API: generous, only stops simple flooding
const apiLimiter = make(15, 300, "Too many requests. Please slow down and try again in a few minutes.");

// login / google sign-in: stops password guessing (successful logins are not counted)
const loginLimiter = make(15, 10, "Too many login attempts. Please try again in 15 minutes.", {
  skipSuccessfulRequests: true,
});

// creating accounts: stops fake sign-ups
const registerLimiter = make(60, 10, "Too many sign-ups from this network. Please try again later.");

// routes that send an email (forgot password, resend verification): stops mail bombing
const mailLimiter = make(60, 5, "Too many email requests. Please try again in an hour.");

// seller applications: a few tries per hour is plenty
const applyLimiter = make(60, 5, "Too many applications. Please try again later.");

// public contact form
const contactLimiter = make(60, 5, "You have sent several messages. Please try again later.");

// chat messages: normal typing is fine, scripted flooding is not
const messageLimiter = make(1, 20, "You are sending messages too fast. Please wait a moment.");

// product scans call a paid AI service: keep it per-user and modest
const scanLimiter = make(60, 20, "Too many scans. Please try again in an hour.", {
  keyGenerator: (req) => String(req.user._id), // always set: the route runs after protect()
});

module.exports = { scanLimiter, messageLimiter, apiLimiter, loginLimiter, registerLimiter, mailLimiter, contactLimiter, applyLimiter };