const mongoose = require("mongoose");
const Notification = require("../../models/Notification");

const validId = (id) => mongoose.isValidObjectId(id);

// @route GET /api/notifications   (latest 30 + how many are unread)
const getMine = async (req, res, next) => {
  try {
    const [notifications, unreadCount] = await Promise.all([
      Notification.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(30),
      Notification.countDocuments({ user: req.user._id, isRead: false }),
    ]);
    res.status(200).json({ success: true, notifications, unreadCount });
  } catch (error) {
    next(error);
  }
};

// @route GET /api/notifications/unread-count   (small and cheap: the bell asks for it every minute)
const getUnreadCount = async (req, res, next) => {
  try {
    const unreadCount = await Notification.countDocuments({ user: req.user._id, isRead: false });
    res.status(200).json({ success: true, unreadCount });
  } catch (error) {
    next(error);
  }
};

// @route PATCH /api/notifications/read-all
const markAllRead = async (req, res, next) => {
  try {
    await Notification.updateMany({ user: req.user._id, isRead: false }, { isRead: true });
    res.status(200).json({ success: true });
  } catch (error) {
    next(error);
  }
};

// @route PATCH /api/notifications/:id/read
const markRead = async (req, res, next) => {
  try {
    if (!validId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid notification" });
    // the user id in the filter makes sure nobody can touch someone else's notification
    await Notification.updateOne({ _id: req.params.id, user: req.user._id }, { isRead: true });
    res.status(200).json({ success: true });
  } catch (error) {
    next(error);
  }
};

// @route DELETE /api/notifications/:id
const remove = async (req, res, next) => {
  try {
    if (!validId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid notification" });
    await Notification.deleteOne({ _id: req.params.id, user: req.user._id });
    res.status(200).json({ success: true });
  } catch (error) {
    next(error);
  }
};

module.exports = { getMine, getUnreadCount, markAllRead, markRead, remove };