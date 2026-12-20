const express = require("express");
const { protect } = require("../../middleware/auth.middleware");
const { messageLimiter } = require("../../middleware/rateLimit.middleware");
const c = require("./messages.controller");

const router = express.Router();

// buyer, seller and admin only ever see conversations they are part of
router.use(protect);

router.get("/conversations", c.listConversations);
router.get("/unread-count", c.unreadCount);
router.get("/conversations/:id", c.getConversation);
router.post("/start", messageLimiter, c.startConversation);
router.post("/conversations/:id/messages", messageLimiter, c.sendMessage);

module.exports = router;
