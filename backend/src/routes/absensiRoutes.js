const express = require("express");
const router = express.Router();
const {
  getAllAbsensi,
  importAbsensi,
  createAbsensi,
  updateAbsensi,
  deleteAbsensi,
} = require("../controllers/absensiController");

router.get("/", getAllAbsensi);
router.post("/import", importAbsensi);
router.post("/", createAbsensi);
router.put("/:id", updateAbsensi);
router.delete("/:id", deleteAbsensi);

module.exports = router;