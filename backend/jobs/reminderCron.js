const cron = require("node-cron");
const transporter = require("../utils/email");
const Appointment = require("../models/Appointment");
const User = require("../models/User");

async function runReminderJob() {
  console.log("Running appointment reminder job...");

  try {
    const now = new Date();
    const appointments = await Appointment.find({
      status: { $ne: "Cancelled" },
      reminderSent: { $ne: true },
      date: { $gte: new Date().setHours(0, 0, 0, 0) },
    });

    let sentCount = 0;

    for (const appt of appointments) {
      const datePart = new Date(appt.date);
      const [hours, minutes] = (appt.time || "00:00").split(":");
      const apptDateTime = new Date(datePart);
      apptDateTime.setHours(parseInt(hours, 10) || 0, parseInt(minutes, 10) || 0, 0, 0);

      const diffMs = apptDateTime - now;
      const diffHours = diffMs / (1000 * 60 * 60);

      if (diffHours >= 23 && diffHours <= 25) {
        let displayTime = appt.time;
        try {
          const [h, m] = appt.time.split(":");
          const H = parseInt(h, 10);
          const ampm = H >= 12 ? "PM" : "AM";
          const h12 = H % 12 || 12;
          displayTime = `${h12}:${m} ${ampm}`;
        } catch (e) {}

        let emailToSend = null;
        let userName = appt.patientName || "Patient";

        if (appt.patientId) {
          const u = await User.findById(appt.patientId);
          if (u) {
            emailToSend = u.email;
            userName = u.firstName || userName;
          }
        }

        if (emailToSend) {
          const mailOptions = {
            to: emailToSend,
            subject: "Appointment Reminder – Samyak Ayurvedic Hospital",
            html: `
              <div style="font-family: 'Segoe UI', sans-serif; color: #333; max-width: 600px; margin: 0 auto; border: 1px solid #e0e0e0; border-radius: 8px; overflow: hidden;">
                <div style="background-color: #155c3b; color: #fff; padding: 20px; text-align: center;">
                  <h2 style="margin: 0; font-size: 24px;">Appointment Reminder</h2>
                </div>
                <div style="padding: 30px;">
                  <p style="font-size: 16px; margin-bottom: 20px;">Dear <strong>${userName}</strong>,</p>
                  <p style="font-size: 16px; margin-bottom: 25px; line-height: 1.5;">This is a friendly reminder for your upcoming appointment.</p>

                  <div style="background-color: #f9fbf9; border-left: 4px solid #155c3b; padding: 20px; margin-bottom: 25px; border-radius: 4px;">
                    <h3 style="margin: 0 0 15px 0; color: #155c3b; font-size: 18px;">Appointment Details</h3>
                    <p style="margin: 5px 0;"><strong>Date:</strong> ${datePart.toLocaleDateString()}</p>
                    <p style="margin: 5px 0;"><strong>Time:</strong> ${displayTime}</p>
                    <p style="margin: 5px 0;"><strong>Hospital:</strong> Samyak Ayurvedic Hospital</p>
                  </div>

                  <p style="font-size: 14px; color: #666; margin-bottom: 30px;">Please arrive at least 10 minutes early for a smooth consultation.</p>

                  <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;">

                  <p style="font-size: 16px; margin-bottom: 5px;">Wishing you good health,</p>
                  <p style="font-size: 16px; font-weight: bold; color: #155c3b; margin: 0;">Samyak Ayurvedic Hospital</p>
                </div>
              </div>
            `,
          };

          await transporter.sendMail(mailOptions);
          console.log(`Reminder sent to ${emailToSend} for appointment ${appt._id}`);

          appt.reminderSent = true;
          await appt.save();
          sentCount++;
        }
      }
    }

    return { sentCount };
  } catch (error) {
    console.error("Error in reminder cron job:", error);
    return { error: error.message };
  }
}

async function runAutoCompleteJob() {
  console.log("Running auto-complete passed appointments job...");
  try {
    const now = new Date();
    const appts = await Appointment.find({
      status: { $in: ["Approved", "Confirmed", "Pending"] },
    });

    let completedCount = 0;

    for (const appt of appts) {
      if (!appt.date) continue;

      const datePart = new Date(appt.date);
      const apptDateTime = new Date(datePart);

      if (appt.time) {
        const parts = appt.time.match(/(\d+):(\d+)\s*(AM|PM)?/i);
        if (parts) {
          let h = parseInt(parts[1], 10);
          const m = parseInt(parts[2], 10);
          const ampm = (parts[3] || "").toUpperCase();
          if (ampm === "PM" && h < 12) h += 12;
          if (ampm === "AM" && h === 12) h = 0;
          apptDateTime.setHours(h, m, 0, 0);
        } else {
          apptDateTime.setHours(23, 59, 59);
        }
      } else {
        apptDateTime.setHours(23, 59, 59);
      }

      if (apptDateTime.getTime() < now.getTime() - 30 * 60 * 1000) {
        appt.status = "Completed";
        await appt.save();
        completedCount++;
        console.log(`Auto-completed appointment: ${appt._id} for ${appt.patientName}`);
      }
    }

    return { completedCount };
  } catch (e) {
    console.error("Auto-complete job failed:", e);
    return { error: e.message };
  }
}

// Start in-process node-cron only in long-lived local server environments
if (!process.env.VERCEL) {
  cron.schedule("*/30 * * * *", runReminderJob);
  cron.schedule("*/15 * * * *", runAutoCompleteJob);
}

module.exports = {
  cron,
  runReminderJob,
  runAutoCompleteJob,
};
