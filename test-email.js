require("dotenv").config();
const sendEmail = require("./src/utils/sendEmail");

console.log("Using:", process.env.SMTP_HOST, process.env.SMTP_PORT, process.env.SMTP_USER);

sendEmail({
  to: process.env.SMTP_USER, // sends a test mail to yourself
  subject: "Madipro test email",
  text: "If you can read this, email sending works.",
  html: "<p>If you can read this, <b>email sending works</b>.</p>",
})
  .then(() => console.log("✅ Sent without error. Check inbox, Spam and the Sent folder."))
  .catch((err) => console.error("❌ Failed:", err.message));