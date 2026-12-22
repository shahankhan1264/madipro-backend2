const nodemailer = require("nodemailer");

// Sends an email using SMTP credentials from .env
// usage: await sendEmail({ to: "user@example.com", subject: "Hi", html: "<p>Hello</p>", text: "Hello" })
//
// If SMTP_HOST is not set (local testing), the email is printed in the backend terminal
// instead of being sent, so you can still copy the reset link from there.
//
// Two ways to send (Brevo wins if BREVO_API_KEY is set):
//  1) BREVO_API_KEY + EMAIL_FROM  - Brevo's HTTPS API. Use this on Render's free plan: it blocks SMTP ports
//     (25/465/587), so Gmail SMTP just hangs there. Free: 300 emails/day. EMAIL_FROM must be a sender
//     you verified in Brevo (Senders & IP).
//  2) SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS - works locally and on paid hosts.
const parseFrom = (from) => {
  const m = String(from || "").match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  return m ? { name: m[1].trim() || "Madipro", email: m[2].trim() } : { name: "Madipro", email: String(from || "").trim() };
};

const sendWithBrevo = async ({ to, subject, html, text }) => {
  const sender = parseFrom(process.env.EMAIL_FROM || process.env.SMTP_USER);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      signal: controller.signal,
      headers: { "api-key": process.env.BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ sender, to: [{ email: to }], subject, htmlContent: html || `<p>${text}</p>`, textContent: text }),
    });
    if (!res.ok) throw new Error(`Brevo ${res.status}: ${(await res.text().catch(() => "")).slice(0, 200)}`);
  } finally {
    clearTimeout(timer);
  }
};

const sendEmail = async ({ to, subject, html, text }) => {
  if (process.env.BREVO_API_KEY) return sendWithBrevo({ to, subject, html, text });

  if (!process.env.SMTP_HOST) {
    console.log(`\n📧 [DEV] Email is not configured. This is what would have been sent:\nTo: ${to}\nSubject: ${subject}\n\n${text}\n`);
    return;
  }

  const port = Number(process.env.SMTP_PORT) || 587;

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465, // true for port 465, false for 587
    // fail fast instead of hanging for minutes when the host blocks SMTP
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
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

module.exports = sendEmail;55