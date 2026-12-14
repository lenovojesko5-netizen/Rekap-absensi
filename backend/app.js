const express = require("express");
const cors = require("cors");
const absensiRoutes = require("./src/routes/absensiRoutes");

const app = express();

app.use(cors());
app.use(express.json({ limit: "3mb" }));
app.use(express.text({ type: ["text/csv", "application/csv"], limit: "3mb" }));

app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "API Rekap Absensi berjalan!",
  });
});

app.use("/api/absensi", absensiRoutes);

app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "Endpoint tidak ditemukan.",
  });
});

module.exports = app;