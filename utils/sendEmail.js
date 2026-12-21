import nodemailer from "nodemailer";

// Gmail SMTP. MAIL_PASS must be a Google "App Password" for MAIL_USER (not the normal Gmail password).
let transporter;
const getTransporter = () => {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      service: "gmail",
      // Google shows App Passwords with spaces; SMTP needs them without
      auth: { user: process.env.MAIL_USER, pass: String(process.env.MAIL_PASS).replace(/\s+/g, "") },
    });
  }
  return transporter;
};

const isConfigured = () => Boolean(process.env.MAIL_USER && process.env.MAIL_PASS);

export const sendEmail = async ({ to, subject, text, html }) => {
  if (!isConfigured()) {
    // Local development without mail credentials: show the message in the server console instead.
    if (process.env.NODE_ENV !== "production") {
      console.log(`[email not configured] to=${to} subject="${subject}"\n${text}`);
      return { skipped: true };
    }
    throw new Error("Email service is not configured (MAIL_USER / MAIL_PASS)");
  }

  const from = `"${process.env.MAIL_FROM_NAME || "School of Robotics"}" <${process.env.MAIL_USER}>`;
  try {
    return await getTransporter().sendMail({ from, to, subject, text, html });
  } catch (error) {
    console.error("Email send failed:", error.message);
    throw new Error("Failed to send email");
  }
};

// Verification / password-reset code email
export const sendOtpEmail = (to, otp, purpose = "verify") => {
  const isReset = purpose === "reset";
  const title = isReset ? "Password reset code" : "Verify your email";
  const bn = isReset ? "পাসওয়ার্ড রিসেট কোড" : "তোমার ভেরিফিকেশন কোড";
  const subject = `${otp} is your School of Robotics ${isReset ? "password reset" : "verification"} code`;
  const text = `${title}\n\nYour code is: ${otp}\nIt expires in 5 minutes.\n\nIf you didn't request this, you can ignore this email.\n— School of Robotics`;

  const html = `
  <div style="background:#fff8f1;padding:24px;font-family:Arial,Helvetica,sans-serif;color:#1d1640">
    <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #ffe4d1">
      <div style="background:#1d1640;padding:20px 24px">
        <div style="font-size:20px;font-weight:800;color:#ffffff">School of <span style="color:#f7931e">Robotics</span></div>
        <div style="font-size:13px;color:#f7931e">স্কুল অব রোবটিক্স</div>
      </div>
      <div style="padding:24px">
        <div style="font-size:14px;color:#006a4e;font-weight:700">${bn}</div>
        <h1 style="margin:4px 0 12px;font-size:22px">${title}</h1>
        <p style="margin:0 0 16px;font-size:14px;line-height:1.6">Use this code to continue. It expires in <b>5 minutes</b>.</p>
        <div style="font-size:34px;font-weight:800;letter-spacing:10px;text-align:center;background:#fff4ec;border:2px dashed #f7931e;border-radius:14px;padding:14px 0;color:#e8590c">${otp}</div>
        <p style="margin:16px 0 0;font-size:12px;color:#6b6585">If you didn't request this, you can safely ignore this email. Never share this code with anyone.</p>
      </div>
      <div style="background:#006a4e;height:4px"></div>
    </div>
    <p style="text-align:center;font-size:11px;color:#8a84a8;margin-top:12px">রোবট বানাও, ভবিষ্যৎ গড়ো। — School of Robotics</p>
  </div>`;

  return sendEmail({ to, subject, text, html });
};
