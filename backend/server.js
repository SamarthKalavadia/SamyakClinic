require("dotenv").config(); // must be first
const path = require("path");

const express = require("express");
const passport = require("passport");
const connectDB = require("./config/db");
require("./passport/googleStrategy");
const { runReminderJob, runAutoCompleteJob } = require("./jobs/reminderCron");

const app = express();

app.set("trust proxy", 1);

app.use(
  express.json({
    limit: "50mb",
  }),
);
app.use(
  express.urlencoded({
    limit: "50mb",
    extended: true,
  }),
);
app.use(passport.initialize());
app.use(require("cors")());

// Ensure MongoDB is connected before handling API/auth requests on serverless cold starts
app.use(async (req, res, next) => {
  if (req.path === "/api/health") return next();
  try {
    await connectDB();
    return next();
  } catch (err) {
    console.error("Database connection error:", err.message);
    return res.status(500).json({ success: false, message: "Database connection failed" });
  }
});

// Serve static frontend files in local development
app.use(express.static(path.join(__dirname, "../frontend")));

// Fallback: redirect bare /auth/google/callback -> /api/auth/google/callback
app.get("/auth/google/callback", (req, res) => {
  const query = req.url.includes("?") ? req.url.substring(req.url.indexOf("?")) : "";
  res.redirect(301, `/api/auth/google/callback${query}`);
});

// Cron endpoint for Vercel Schedules
app.get("/api/cron/reminders", async (req, res) => {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && req.headers.authorization !== `Bearer ${cronSecret}`) {
    return res.status(401).json({ success: false, message: "Unauthorized" });
  }
  const [reminders, completed] = await Promise.all([
    runReminderJob(),
    runAutoCompleteJob(),
  ]);
  return res.json({ success: true, reminders, completed });
});

// Routes
app.use("/api/users", require("./routes/userRoutes"));
app.use("/api/auth", require("./routes/googleAuth"));
app.use("/api/doctors", require("./routes/doctorRoutes"));
app.use("/api/appointments", require("./routes/appointmentRoutes"));
app.use("/api/medicines", require("./routes/medicineRoutes"));
app.use("/api/prescriptions", require("./routes/prescriptionRoutes"));
app.use("/api/dashboard", require("./routes/dashboardRoutes"));
app.use("/api/doctor/appointments", require("./routes/doctorAppointmentRoutes"));
app.use("/api/ai", require("./routes/aiRoutes"));
app.use("/api/patient", require("./routes/patientProfileRoutes"));

// Health route for quick checks
app.get("/api/health", (req, res) =>
  res.json({
    status: "ok",
    env: process.env.NODE_ENV || "development",
  }),
);

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "../frontend/index.html"));
});

if (require.main === module) {
  const PORT = process.env.PORT || 5001;
  connectDB()
    .then(() => {
      app.listen(PORT, () => {
        console.log(`Server running on port ${PORT}`);
        console.log(`Frontend accessible at http://localhost:${PORT}`);
      });
    })
    .catch((err) => {
      console.error("Failed to start server:", err);
      process.exit(1);
    });
}

module.exports = app;
