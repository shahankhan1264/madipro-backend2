const express = require("express");
const { createMessage, getMessages, setRead, deleteMessage, replyToMessage } = require("./contact.controller");
const { protect, identify } = require("../../middleware/auth.middleware");
const { isAdmin } = require("../../middleware/admin.middleware");
const { contactLimiter } = require("../../middleware/rateLimit.middleware");

const router = express.Router();


// reading and managing messages is admin-only
router.get("/", protect, isAdmin, getMessages);
router.patch("/:id/read", protect, isAdmin, setRead);
router.post("/:id/reply", protect, isAdmin, replyToMessage);
router.delete("/:id", protect, isAdmin, deleteMessage);
router.post("/", contactLimiter, identify, createMessage);

module.exports = router;