// Sends sign-in codes. Configure one of:
//   MAIL_WEBHOOK_URL (+ optional MAIL_WEBHOOK_TOKEN): POSTs {to, subject, text} as JSON
//     to your email service or a small relay you control.
//   DEV_LOG_CODES=1 (only when NODE_ENV is not "production"): prints codes to the log.
// With neither set, email sign-in is reported as not configured (HTTP 503).
let override = null;

function configured() {
  if (override) return true;
  if (process.env.MAIL_WEBHOOK_URL) return true;
  return process.env.NODE_ENV !== "production" && process.env.DEV_LOG_CODES === "1";
}

async function sendLoginCode(email, code) {
  const subject = "Your Darknode sign-in code";
  const text =
    `Your Darknode sign-in code is ${code}. It expires in 10 minutes.\n\n` +
    "If you did not ask to sign in, you can ignore this email.";
  if (override) return override({ to: email, subject, text, code });

  const url = process.env.MAIL_WEBHOOK_URL;
  if (url) {
    const headers = { "Content-Type": "application/json" };
    if (process.env.MAIL_WEBHOOK_TOKEN) headers.Authorization = `Bearer ${process.env.MAIL_WEBHOOK_TOKEN}`;
    const res = await fetch(url, { method: "POST", headers, body: JSON.stringify({ to: email, subject, text }) });
    if (!res.ok) throw new Error(`mail webhook returned ${res.status}`);
    return;
  }
  if (process.env.NODE_ENV !== "production" && process.env.DEV_LOG_CODES === "1") {
    console.log(`[dev] sign-in code for ${email}: ${code}`);
    return;
  }
  throw new Error("email sign-in is not configured");
}

// Tests replace the transport with a function that captures the message.
function setTransport(fn) {
  override = fn;
}

module.exports = { configured, sendLoginCode, setTransport };
