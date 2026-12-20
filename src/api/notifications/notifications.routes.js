const express = require("express");
const { getMine, getUnreadCount, markAllRead, markRead, remove } = require("./notifications.controller");
const { protect } = require("../../middleware/auth.middleware");

const router = express.Router();

// every logged-in user (buyer, seller, admin) sees only their own notifications
router.use(protect);

router.get("/", getMine);
router.get("/unread-count", getUnreadCount);
router.patch("/read-all", markAllRead); // must stay above "/:id/read"
router.patch("/:id/read", markRead);
router.delete("/:id", remove);

module.exports = router;