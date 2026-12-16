const nodemailer = require("nodemailer");
const sgMail = require("@sendgrid/mail");

// Cached ethereal test account to avoid creating a new one on every email send
let cachedTestAccount = null;

function hasSmtpCredentials() {
  const user = process.env.EMAIL_USER;
  const pass = process.env.EMAIL_PASS;
  return (
    Boolean(user) &&
    user !== "your-email@gmail.com" &&
    Boolean(pass) &&
    pass !== "your-app-password"
  );
}

function hasSendGridCredentials() {
  const key = process.env.SENDGRID_API_KEY;
  return Boolean(key) && !key.includes("xxxx");
}

/**
 * Dynamically create and configure a Nodemailer transporter when SMTP creds are used.
 * Falls back to Ethereal Email only if neither SMTP nor SendGrid credentials exist.
 */
const getTransporter = async () => {
  const user = process.env.EMAIL_USER;
  const pass = process.env.EMAIL_PASS;

  if (!hasSmtpCredentials()) {
    if (!cachedTestAccount) {
      console.log("ℹ️  [Nodemailer] Placeholder/missing SMTP credentials detected. Generating temporary Ethereal testing account...");
      try {
        cachedTestAccount = await nodemailer.createTestAccount();
        console.log(`✅ [Nodemailer] Temporary test account generated: ${cachedTestAccount.user}`);
      } catch (err) {
        console.error("❌ [Nodemailer] Failed to generate Ethereal test account:", err.message);
      }
    }

    if (cachedTestAccount) {
      return nodemailer.createTransport({
        host: "smtp.ethereal.email",
        port: 587,
        secure: false,
        auth: {
          user: cachedTestAccount.user,
          pass: cachedTestAccount.pass,
        },
      });
    }
  }

  const smtpConfig = {
    host: process.env.EMAIL_HOST || "smtp.gmail.com",
    port: parseInt(process.env.EMAIL_PORT, 10) || 587,
    secure: process.env.EMAIL_SECURE === "true",
    auth: {
      user,
      pass,
    },
  };

  const isGmailHost = !process.env.EMAIL_HOST || process.env.EMAIL_HOST === "smtp.gmail.com";
  if (isGmailHost && user && user.endsWith("@gmail.com")) {
    return nodemailer.createTransport({
      service: "gmail",
      auth: { user, pass },
    });
  }

  return nodemailer.createTransport(smtpConfig);
};

function resolveFromAddress(overrideFrom) {
  if (overrideFrom) {
    // Strip display name if formatted like '"Name" <email>'
    const match = String(overrideFrom).match(/<([^>]+)>/);
    return match ? match[1] : overrideFrom;
  }
  return (
    process.env.SENDGRID_FROM_EMAIL ||
    process.env.EMAIL_FROM ||
    process.env.EMAIL_USER ||
    "noreply@samyakhospital.com"
  );
}

const transporter = {
  sendMailWithLog: async (mailOptions) => {
    try {
      // 1. Prefer SendGrid API if SENDGRID_API_KEY is configured and SMTP is not
      if (hasSendGridCredentials() && !hasSmtpCredentials()) {
        sgMail.setApiKey(process.env.SENDGRID_API_KEY);
        const fromEmail = resolveFromAddress(mailOptions.from);

        const msg = {
          to: mailOptions.to,
          from: {
            email: fromEmail,
            name: "Samyak Ayurvedic Hospital",
          },
          subject: mailOptions.subject,
          html: mailOptions.html,
          text: mailOptions.text || undefined,
        };

        if (mailOptions.replyTo) {
          msg.replyTo = mailOptions.replyTo;
        }

        if (mailOptions.attachments && mailOptions.attachments.length > 0) {
          msg.attachments = mailOptions.attachments.map((att) => ({
            filename: att.filename,
            content: Buffer.isBuffer(att.content)
              ? att.content.toString("base64")
              : Buffer.from(att.content || "").toString("base64"),
            type: att.type || att.contentType || "application/pdf",
            disposition: "attachment",
          }));
        }

        console.log("📧 Email send via SendGrid API:");
        console.log("   From:", fromEmail);
        console.log("   To:", mailOptions.to);
        console.log("   Subject:", mailOptions.subject);

        const [response] = await sgMail.send(msg);
        console.log("✅ Email sent successfully via SendGrid. Status:", response?.statusCode);
        return response;
      }

      // 2. Otherwise use Nodemailer (SMTP/Gmail or Ethereal fallback)
      const client = await getTransporter();

      console.log("📧 Email send via Nodemailer:");
      console.log("   To:", mailOptions.to);
      console.log("   Subject:", mailOptions.subject);

      const defaultFrom = cachedTestAccount
        ? cachedTestAccount.user
        : process.env.EMAIL_USER || process.env.SENDGRID_FROM_EMAIL || "noreply@samyakhospital.com";
      const fromAddress = resolveFromAddress(mailOptions.from) || defaultFrom;

      const msg = {
        from: `"Samyak Ayurvedic Hospital" <${fromAddress}>`,
        to: mailOptions.to,
        subject: mailOptions.subject,
        html: mailOptions.html,
        text: mailOptions.text,
      };

      if (mailOptions.attachments && mailOptions.attachments.length > 0) {
        msg.attachments = mailOptions.attachments.map((att) => ({
          filename: att.filename,
          content: att.content,
          contentType: att.type || att.contentType,
        }));
      }

      if (mailOptions.replyTo) {
        msg.replyTo = mailOptions.replyTo;
      }

      const info = await client.sendMail(msg);
      console.log("✅ Email sent successfully via Nodemailer");
      console.log("   MessageID:", info.messageId);

      const testUrl = nodemailer.getTestMessageUrl(info);
      if (testUrl) {
        console.log(`✉️  [DEVELOPER_NOTICE] Preview the sent email at: ${testUrl}`);
      }

      return info;
    } catch (error) {
      console.error("❌ Email send FAILED:");
      console.error("   To:", mailOptions.to);
      console.error("   Subject:", mailOptions.subject);
      console.error("   Error:", error.response?.body || error.message);
      throw error;
    }
  },

  sendMail: async (mailOptions) => {
    return transporter.sendMailWithLog(mailOptions);
  },

  verify: async (callback) => {
    try {
      if (hasSendGridCredentials() && !hasSmtpCredentials()) {
        if (callback) callback(null, true);
        return true;
      }
      const client = await getTransporter();
      if (callback) {
        client.verify((err, success) => callback(err, success));
      } else {
        return client.verify();
      }
    } catch (err) {
      if (callback) callback(err);
      return Promise.reject(err);
    }
  },
};

module.exports = transporter;
