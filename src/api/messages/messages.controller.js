const mongoose = require("mongoose");
const Conversation = require("../../models/Conversation");
const Message = require("../../models/Message");
const Product = require("../../models/Product");
const User = require("../../models/User");
const { pool } = require("../../config/mysql");
const { notify } = require("../../utils/notify");

const MAX_TEXT = 1000;
const PAGE = 100;

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const sid = (v) => String(v?._id || v);
const cleanText = (t) => (typeof t === "string" ? t.trim() : "");

// ---- who may talk to whom ---------------------------------------------------------------
// buyer  -> seller : about a product, or about an order they placed
// seller -> buyer  : only about an order that contains the seller's items
// admin  -> anyone : direct message
// Everyone else is blocked, so nobody can spam strangers.
const resolvePartner = async (me, { productId, orderId, sellerId, userId, toAdmin }) => {
  // admin starts a direct chat
  if (me.role === "admin") {
    if (!userId || !mongoose.isValidObjectId(userId)) return { error: [400, "Choose a user to message"] };
    if (sid(userId) === sid(me)) return { error: [400, "You cannot message yourself"] };
    const other = await User.findById(userId).select("name storeName role isBanned");
    if (!other) return { error: [404, "User not found"] };
    return { other, key: "direct", subject: "Message from Madipro admin" };
  }

  // buyer or seller writes to the admin (support). The oldest active admin receives it.
  if ((me.role === "seller" || me.role === "buyer") && toAdmin) {
    const admin = await User.findOne({ role: "admin", isBanned: { $ne: true } })
      .sort({ createdAt: 1 })
      .select("name storeName role isBanned");
    if (!admin) return { error: [404, "No admin is available right now"] };
    return { other: admin, key: "support", subject: "Message to Madipro admin" };
  }

  // about an order (buyer or seller)
  if (orderId !== undefined && orderId !== null && orderId !== "") {
    const id = Number(orderId);
    if (!Number.isInteger(id) || id <= 0) return { error: [400, "Invalid order"] };
    const [rows] = await pool.query(`SELECT id, user_id, status FROM orders WHERE id = ?`, [id]);
    const order = rows[0];
    if (!order || order.status === "pending") return { error: [404, "Order not found"] };
    const [items] = await pool.query(`SELECT DISTINCT seller_id FROM order_items WHERE order_id = ?`, [id]);
    const sellerIds = items.map((i) => i.seller_id).filter(Boolean);

    let buyerId;
    let partnerId;
    if (me.role === "buyer") {
      if (order.user_id !== sid(me)) return { error: [403, "This is not your order"] };
      if (sellerId && !sellerIds.includes(String(sellerId))) return { error: [400, "That seller is not part of this order"] };
      partnerId = sellerId ? String(sellerId) : sellerIds.length === 1 ? sellerIds[0] : null;
      if (!partnerId) return { error: [400, "This order has several sellers. Choose one."] };
      buyerId = sid(me);
    } else if (me.role === "seller") {
      if (!sellerIds.includes(sid(me))) return { error: [403, "This order has none of your products"] };
      partnerId = order.user_id;
      buyerId = order.user_id;
    } else {
      return { error: [403, "Not allowed"] };
    }
    const other = await User.findById(partnerId).select("name storeName role isBanned");
    if (!other) return { error: [404, "The other person no longer exists"] };
    return { other, key: `order:${id}`, orderId: id, subject: `Order #${id}`, buyerId };
  }

  // about a product (buyers only)
  if (productId) {
    if (me.role !== "buyer") return { error: [403, "Only buyers can start a chat from a product page"] };
    if (!mongoose.isValidObjectId(productId)) return { error: [400, "Invalid product"] };
    const product = await Product.findById(productId).select("name seller isActive");
    if (!product || !product.seller) return { error: [404, "Product not found"] };
    const other = await User.findById(product.seller).select("name storeName role isBanned");
    if (!other || other.role !== "seller") return { error: [404, "Seller not found"] };
    return { other, key: `product:${product._id}`, product: product._id, subject: product.name };
  }

  return { error: [400, "Say which product or order this message is about"] };
};

const pairKey = (a, b, topic) => [sid(a), sid(b)].sort().join("_") + ":" + topic;
const otherOf = (conv, meId) => conv.participants.find((p) => sid(p) !== meId);
const unreadOf = (conv, userId) => conv.unread.find((u) => sid(u.user) === userId)?.count || 0;
// when this person last used "Delete chat" (null = never)
const clearedOf = (conv, userId) => (conv.clearedAt || []).find((c) => sid(c.user) === userId)?.at || null;
// a chat that was deleted by me and has had no new message since is hidden from my list
const hiddenFor = (conv, userId) => {
  const at = clearedOf(conv, userId);
  return !!at && new Date(conv.lastMessageAt) <= new Date(at);
};

const shape = (conv, meId) => {
  const other = otherOf(conv, meId);
  return {
    _id: conv._id,
    subject: conv.subject,
    product: conv.product ? { _id: sid(conv.product), name: conv.product.name || conv.subject, image: conv.product.image || "" } : null,
    orderId: conv.orderId,
    other: other && {
      _id: sid(other),
      name: other.storeName || other.name,
      role: other.role,
      avatar: other.avatar || "",
      isBanned: !!other.isBanned,
    },
    lastMessage: conv.lastMessage,
    lastSender: conv.lastSender ? sid(conv.lastSender) : null,
    lastMessageAt: conv.lastMessageAt,
    unread: unreadOf(conv, meId),
  };
};

// stores one message, updates the conversation and tells the other person
const deliver = async (conv, me, text) => {
  const msg = await Message.create({ conversation: conv._id, sender: me._id, text });
  const otherId = sid(otherOf(conv, sid(me)));

  const before = unreadOf(conv, otherId);
  // atomic: add 1 to the OTHER person's unread counter (create it on the first message)
  const bumped = await Conversation.updateOne(
    { _id: conv._id, "unread.user": otherId },
    { $inc: { "unread.$.count": 1 }, $set: { lastMessage: text.slice(0, 120), lastSender: me._id, lastMessageAt: msg.createdAt } }
  );
  if (!bumped.modifiedCount) {
    await Conversation.updateOne(
      { _id: conv._id },
      { $push: { unread: { user: otherId, count: 1 } }, $set: { lastMessage: text.slice(0, 120), lastSender: me._id, lastMessageAt: msg.createdAt } }
    );
  }

  // one notification per "unread streak", so a long chat does not flood the bell
  if (before === 0) {
    await notify(otherId, {
      type: "message",
      title: `New message from ${me.storeName || me.name}`,
      message: text.slice(0, 120),
      link: `/messages?c=${conv._id}`,
    });
  }
  return msg;
};

const publicMsg = (m) => ({
  _id: m._id,
  sender: sid(m.sender),
  text: m.deleted ? "" : m.text,
  deleted: !!m.deleted,
  createdAt: m.createdAt,
});

// @route POST /api/messages/start   body: { text, productId | orderId [+ sellerId] | userId (admin) }
const startConversation = async (req, res, next) => {
  try {
    const me = req.user;
    const text = cleanText(req.body.text);
    if (!text) return fail(res, 400, "Write a message first");
    if (text.length > MAX_TEXT) return fail(res, 400, `Message is too long (max ${MAX_TEXT} characters)`);

    const found = await resolvePartner(me, req.body);
    if (found.error) return fail(res, found.error[0], found.error[1]);
    const { other } = found;
    if (other.isBanned) return fail(res, 403, "This user cannot receive messages right now");
    if (sid(other) === sid(me)) return fail(res, 400, "You cannot message yourself");

    const key = pairKey(me._id, other._id, found.key);
    let conv = await Conversation.findOne({ key });
    if (!conv) {
      try {
        conv = await Conversation.create({
          participants: [me._id, other._id],
          key,
          product: found.product || null,
          orderId: found.orderId || null,
          subject: found.subject || "",
          unread: [],
        });
      } catch (err) {
        if (err.code === 11000) conv = await Conversation.findOne({ key }); // two clicks at once
        else throw err;
      }
    }

    await deliver(conv, me, text);
    res.status(201).json({ success: true, conversationId: conv._id });
  } catch (error) {
    next(error);
  }
};

// @route GET /api/messages/conversations
const listConversations = async (req, res, next) => {
  try {
    const meId = sid(req.user);
    const convs = await Conversation.find({ participants: req.user._id })
      .sort({ lastMessageAt: -1 })
      .limit(100)
      .populate("participants", "name storeName role avatar isBanned")
      .populate("product", "name image");
    res.json({ success: true, conversations: convs.filter((c) => !hiddenFor(c, meId)).map((c) => shape(c, meId)) });
  } catch (error) {
    next(error);
  }
};

// @route GET /api/messages/unread-count
const unreadCount = async (req, res, next) => {
  try {
    const convs = await Conversation.find({ participants: req.user._id, "unread.user": req.user._id }).select("unread");
    const meId = sid(req.user);
    const count = convs.reduce((n, c) => n + unreadOf(c, meId), 0);
    res.json({ success: true, unreadCount: count });
  } catch (error) {
    next(error);
  }
};

// loads a conversation only if the logged-in user is one of its two people
const loadMine = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    fail(res, 404, "Conversation not found");
    return null;
  }
  const conv = await Conversation.findOne({ _id: req.params.id, participants: req.user._id })
    .populate("participants", "name storeName role avatar isBanned")
    .populate("product", "name image");
  if (!conv) fail(res, 404, "Conversation not found"); // same answer for "missing" and "not yours"
  return conv;
};

// @route GET /api/messages/conversations/:id   (opening it marks it as read)
const getConversation = async (req, res, next) => {
  try {
    const conv = await loadMine(req, res);
    if (!conv) return;
    const meId = sid(req.user);

    // after "Delete chat" only newer messages are shown
    const cleared = clearedOf(conv, meId);
    const filter = { conversation: conv._id };
    if (cleared) filter.createdAt = { $gt: cleared };
    const messages = await Message.find(filter).sort({ createdAt: -1 }).limit(PAGE);
    messages.reverse();

    if (unreadOf(conv, meId) > 0) {
      await Conversation.updateOne({ _id: conv._id, "unread.user": req.user._id }, { $set: { "unread.$.count": 0 } });
      conv.unread.forEach((u) => sid(u.user) === meId && (u.count = 0));
    }
    res.json({ success: true, conversation: shape(conv, meId), messages: messages.map(publicMsg) });
  } catch (error) {
    next(error);
  }
};

// @route POST /api/messages/conversations/:id/messages   body: { text }
const sendMessage = async (req, res, next) => {
  try {
    const conv = await loadMine(req, res);
    if (!conv) return;
    const text = cleanText(req.body.text);
    if (!text) return fail(res, 400, "Write a message first");
    if (text.length > MAX_TEXT) return fail(res, 400, `Message is too long (max ${MAX_TEXT} characters)`);

    const other = otherOf(conv, sid(req.user));
    if (!other) return fail(res, 404, "The other person no longer exists");
    if (other.isBanned) return fail(res, 403, "This user cannot receive messages right now");

    const msg = await deliver(conv, req.user, text);
    res.status(201).json({ success: true, message: publicMsg(msg) });
  } catch (error) {
    next(error);
  }
};

// @route DELETE /api/messages/conversations/:id/messages/:messageId
// Deletes one of MY messages for everyone. The bubble stays as "This message was deleted".
const deleteMessage = async (req, res, next) => {
  try {
    const conv = await loadMine(req, res);
    if (!conv) return;
    if (!mongoose.isValidObjectId(req.params.messageId)) return fail(res, 404, "Message not found");
    const meId = sid(req.user);

    const msg = await Message.findOne({ _id: req.params.messageId, conversation: conv._id });
    if (!msg) return fail(res, 404, "Message not found");
    if (sid(msg.sender) !== meId) return fail(res, 403, "You can only delete your own messages");
    if (msg.deleted) return res.json({ success: true, message: publicMsg(msg) });

    // is this message still unread by the other person? (unread ones are always their newest from me)
    const other = otherOf(conv, meId);
    const otherId = other ? sid(other) : null;
    const otherUnread = otherId ? unreadOf(conv, otherId) : 0;
    let wasUnread = false;
    if (otherUnread > 0) {
      const newest = await Message.find({ conversation: conv._id, sender: req.user._id, deleted: { $ne: true } })
        .sort({ createdAt: -1 })
        .limit(otherUnread)
        .select("_id");
      wasUnread = newest.some((m) => sid(m) === sid(msg));
    }

    // updateOne (not save): the text is wiped, and the "text is required" rule only applies to new messages
    await Message.updateOne({ _id: msg._id }, { $set: { deleted: true, text: "" } });

    if (wasUnread) {
      await Conversation.updateOne(
        { _id: conv._id, unread: { $elemMatch: { user: other._id || otherId, count: { $gt: 0 } } } },
        { $inc: { "unread.$.count": -1 } }
      );
    }
    // if it was the last message, the chat list should not keep showing its text
    if (new Date(conv.lastMessageAt).getTime() === new Date(msg.createdAt).getTime()) {
      await Conversation.updateOne({ _id: conv._id }, { $set: { lastMessage: "This message was deleted" } });
    }

    res.json({ success: true, message: { ...publicMsg(msg), text: "", deleted: true } });
  } catch (error) {
    next(error);
  }
};

// @route DELETE /api/messages/conversations/:id
// "Delete chat for me": it disappears from MY list and everything old is hidden from me. The other person
// keeps their copy. A new message brings the chat back, showing only the new messages.
// When both people have deleted it, it is removed from the database for good.
const deleteConversation = async (req, res, next) => {
  try {
    const conv = await loadMine(req, res);
    if (!conv) return;
    const meId = sid(req.user);
    const now = new Date();

    const updated = await Conversation.updateOne({ _id: conv._id, "clearedAt.user": req.user._id }, { $set: { "clearedAt.$.at": now } });
    if (!updated.modifiedCount) {
      await Conversation.updateOne({ _id: conv._id }, { $push: { clearedAt: { user: req.user._id, at: now } } });
    }
    await Conversation.updateOne({ _id: conv._id, "unread.user": req.user._id }, { $set: { "unread.$.count": 0 } });

    // both sides have deleted it and nothing newer exists: nobody can see it any more, so remove it
    const other = otherOf(conv, meId);
    const otherCleared = other ? clearedOf(conv, sid(other)) : now; // a deleted account counts as "deleted"
    if (otherCleared && new Date(conv.lastMessageAt) <= new Date(otherCleared)) {
      await Message.deleteMany({ conversation: conv._id });
      await Conversation.deleteOne({ _id: conv._id });
    }

    res.json({ success: true });
  } catch (error) {
    next(error);
  }
};

module.exports = { startConversation, listConversations, unreadCount, getConversation, sendMessage, deleteMessage, deleteConversation };
