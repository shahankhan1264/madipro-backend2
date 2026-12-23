const express = require("express");
const rateLimit = require("express-rate-limit");
const Notification = require("../../models/Notification");
const Conversation = require("../../models/Conversation");
const { protect } = require("../../middleware/auth.middleware");

const router = express.Router();
router.use(protect);

// The navbar asks for its two red numbers (bell + messages) every ~15 seconds, so this route:
//  - has its OWN per-user limit and is mounted before the general one, so polling never eats
//    into the normal request budget of a user (or of everyone behind the same IP)
//  - answers both numbers in ONE request instead of two
//  - keeps the answer for a few seconds per user, so several open tabs cost one database read
const liveLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => String(req.user._id), // always set: this runs after protect()
  message: { success: false, message: "Too many refreshes. Please wait a moment." },
});

const CACHE_MS = 5000;
const cache = new Map(); // userId -> { at, data }

// forget old entries now and then so the map cannot grow forever
setInterval(() => {
  const old = Date.now() - 60 * 1000;
  for (const [k, v] of cache) if (v.at < old) cache.delete(k);
}, 60 * 1000).unref();

// GET /api/live/counts            -> { notifications, messages }
// GET /api/live/counts?fresh=1    -> skips the short cache (used right after the user reads something)
router.get("/counts", liveLimiter, async (req, res, next) => {
  try {
    const id = String(req.user._id);
    const hit = cache.get(id);
    if (!req.query.fresh && hit && Date.now() - hit.at < CACHE_MS) {
      return res.status(200).json({ success: true, ...hit.data });
    }

    const [notifications, convs] = await Promise.all([
      Notification.countDocuments({ user: req.user._id, isRead: false }),
      Conversation.find({ "unread.user": req.user._id }).select("unread").lean(),
    ]);
    const messages = convs.reduce(
      (n, c) => n + (c.unread.find((u) => String(u.user) === id)?.count || 0),
      0
    );

    const data = { notifications, messages };
    cache.set(id, { at: Date.now(), data });
    res.status(200).json({ success: true, ...data });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
