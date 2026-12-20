const nodemailer = require("nodemailer");

// Sends an email using SMTP credentials from .env
// usage: await sendEmail({ to: "user@example.com", subject: "Hi", html: "<p>Hello</p>", text: "Hello" })
//
// If SMTP_HOST is not set (local testing), the email is printed in the backend terminal
// instead of being sent, so you can still copy the reset link from there.
const sendEmail = async ({ to, subject, html, text }) => {
  if (!process.env.SMTP_HOST) {
    console.log(`\n📧 [DEV] Email is not configured. This is what would have been sent:\nTo: ${to}\nSubject: ${subject}\n\n${text}\n`);
    return;
  }

  const port = Number(process.env.SMTP_PORT) || 587;

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465, // true for port 465, false for 587
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });

  await transporter.sendMail({
    from: process.env.EMAIL_FROM || `"Madipro" <${process.env.SMTP_USER}>`,
    to,
    subject,
    text,
    html,
  });
};

module.exports = sendEmail;
