const ContactMessage = require("../../models/ContactMessage");
const { notifyAdmins } = require("../../utils/notify");
const sendEmail = require("../../utils/sendEmail");

const text = (v) => (typeof v === "string" ? v.trim() : "");
const emailRx = /^\S+@\S+\.\S+$/;

// @route POST /api/contact   (public)
const createMessage = async (req, res, next) => {
  try {
    // admins READ the messages, so they must not send one to themselves
    if (req.user?.role === "admin") {
      return res.status(403).json({ success: false, message: "Admins cannot send contact messages. Open Messages in the admin panel instead." });
    }

    // "website" is a hidden field: humans leave it empty, bots fill it. Pretend it worked and drop it.
    if (text(req.body.website)) return res.status(201).json({ success: true });

    const name = text(req.body.name);
    const email = text(req.body.email);
    const message = text(req.body.message);
    const subject = text(req.body.subject);

    if (!name || !email || !message) {
      return res.status(400).json({ success: false, message: "Name, email and message are required" });
    }
    if (!emailRx.test(email)) {
      return res.status(400).json({ success: false, message: "Please enter a valid email address" });
    }
    if (message.length < 10) {
      return res.status(400).json({ success: false, message: "Your message is too short" });
    }

    await ContactMessage.create({
      name,
      email,
      phone: text(req.body.phone),
      subject,
      message,
    });

    // tell the admins (never throws, so it cannot break the contact form)
    await notifyAdmins({
      type: "message",
      title: "New contact message",
      message: `${name}: ${subject || message}`.slice(0, 120),
      link: "/admin/messages",
    });

    res.status(201).json({ success: true, message: "Thanks! We'll get back to you soon." });
  } catch (error) {
    next(error);
  }
};

// @route GET /api/contact?status=unread   (admin)
const getMessages = async (req, res, next) => {
  try {
    const query = req.query.status === "unread" ? { isRead: false } : {};
    const messages = await ContactMessage.find(query).sort({ createdAt: -1 });
    res.status(200).json({ success: true, messages });
  } catch (error) {
    next(error);
  }
};

// @route PATCH /api/contact/:id/read   body: { isRead: true|false }   (admin)
const setRead = async (req, res, next) => {
  try {
    const msg = await ContactMessage.findById(req.params.id);
    if (!msg) return res.status(404).json({ success: false, message: "Message not found" });
    msg.isRead = req.body.isRead === true || req.body.isRead === "true";
    await msg.save();
    res.status(200).json({ success: true, message: msg });
  } catch (error) {
    next(error);
  }
};

// @route DELETE /api/contact/:id   (admin)
const deleteMessage = async (req, res, next) => {
  try {
    const msg = await ContactMessage.findById(req.params.id);
    if (!msg) return res.status(404).json({ success: false, message: "Message not found" });
    await msg.deleteOne();
    res.status(200).json({ success: true, message: "Message deleted" });
  } catch (error) {
    next(error);
  }
};

const escapeHtml = (v) =>
  String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// @route POST /api/contact/:id/reply   body: { message }   (admin)
// Emails the answer to the person who wrote, then saves it on the message. If the email fails nothing is saved.
const replyToMessage = async (req, res, next) => {
  try {
    const reply = text(req.body.message);
    if (reply.length < 2) return res.status(400).json({ success: false, message: "Please write your reply" });
    if (reply.length > 3000) return res.status(400).json({ success: false, message: "Reply is too long (max 3000 characters)" });

    const msg = await ContactMessage.findById(req.params.id);
    if (!msg) return res.status(404).json({ success: false, message: "Message not found" });

    const subject = `Re: ${msg.subject || "Your message to Madipro"}`;
    try {
      await sendEmail({
        to: msg.email,
        subject,
        text: `Hi ${msg.name},\n\n${reply}\n\n--\nMadipro Support\n\n> Your message:\n> ${msg.message.replace(/\n/g, "\n> ")}`,
        html: `<p>Hi ${escapeHtml(msg.name)},</p><p style="white-space:pre-wrap">${escapeHtml(reply)}</p><p>Madipro Support</p><hr style="border:none;border-top:1px solid #e5e7eb"><p style="color:#6b7280;font-size:13px"><b>Your message:</b><br>${escapeHtml(msg.message).replace(/\n/g, "<br>")}</p>`,
      });
    } catch (err) {
      console.error("contact reply email failed:", err.message);
      return res.status(502).json({ success: false, message: "Could not send the email. Please check the email settings and try again." });
    }

    msg.replies.push({ message: reply, by: req.user._id, byName: req.user.name });
    msg.isRead = true;
    await msg.save();

    res.status(200).json({
      success: true,
      message: msg,
      // without SMTP_HOST the email is only printed in the server terminal (development)
      emailed: Boolean(process.env.SMTP_HOST),
    });
  } catch (error) {
    next(error);
  }
};

module.exports = { createMessage, getMessages, setRead, deleteMessage, replyToMessage };