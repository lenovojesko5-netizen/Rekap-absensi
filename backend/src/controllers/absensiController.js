const pool = require("../config/db");
const { parseGoogleSheetsCsv } = require("../utils/googleSheetsCsv");

function getTodayDateString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getCurrentTimeString() {
  const now = new Date();
  const hours = String(now.getHours()).padStart(2, "0");
  const minutes = String(now.getMinutes()).padStart(2, "0");
  const seconds = String(now.getSeconds()).padStart(2, "0");
  return `${hours}:${minutes}:${seconds}`;
}

function formatRow(row) {
  let tanggalFormatted = row.tanggal;
  if (row.tanggal instanceof Date) {
    const y = row.tanggal.getFullYear();
    const m = String(row.tanggal.getMonth() + 1).padStart(2, "0");
    const d = String(row.tanggal.getDate()).padStart(2, "0");
    tanggalFormatted = `${y}-${m}-${d}`;
  } else if (typeof row.tanggal === "string") {
    tanggalFormatted = row.tanggal.slice(0, 10);
  }

  return {
    id: row.id,
    nama: row.nama,
    kelas: row.kelas,
    tanggal: tanggalFormatted,
    jam_masuk: row.jam_masuk,
    status: row.status,
    keterangan: row.keterangan,
  };
}

// GET /api/absensi
exports.getAllAbsensi = async (req, res) => {
  try {
    const { tanggal, status } = req.query;
    let query = "SELECT id, nama, kelas, tanggal, jam_masuk, status, keterangan FROM absensi WHERE 1=1";
    const params = [];

    if (tanggal) {
      query += " AND tanggal = ?";
      params.push(tanggal);
    }
    if (status) {
      query += " AND LOWER(status) = LOWER(?)";
      params.push(status);
    }

    query += " ORDER BY id DESC";

    const [rows] = await pool.execute(query, params);
    const data = rows.map(formatRow);

    res.status(200).json({
      success: true,
      total: data.length,
      data,
    });
  } catch (err) {
    console.error("Error getAllAbsensi:", err);
    res.status(500).json({
      success: false,
      message: "Gagal mengambil data absensi dari database.",
    });
  }
};

// POST /api/absensi/import
exports.importAbsensi = async (req, res) => {
  let connection;
  try {
    const { records, skippedInvalid } = parseGoogleSheetsCsv(req.body);
    connection = await pool.getConnection();
    await connection.beginTransaction();

    let inserted = 0;
    let skippedDuplicate = 0;
    const seen = new Set();

    for (const record of records) {
      const key = `${record.nama.toLowerCase()}|${record.tanggal}`;
      if (seen.has(key)) {
        skippedDuplicate += 1;
        continue;
      }
      seen.add(key);

      const [existing] = await connection.execute(
        "SELECT id FROM absensi WHERE LOWER(nama) = LOWER(?) AND tanggal = ? LIMIT 1",
        [record.nama, record.tanggal]
      );
      if (existing.length > 0) {
        skippedDuplicate += 1;
        continue;
      }

      await connection.execute(
        `INSERT INTO absensi (nama, kelas, tanggal, jam_masuk, status, keterangan)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          record.nama,
          record.kelas,
          record.tanggal,
          record.jam_masuk,
          record.status,
          record.keterangan,
        ]
      );
      inserted += 1;
    }

    await connection.commit();
    res.status(200).json({
      success: true,
      message: "Impor absensi selesai.",
      received: records.length + skippedInvalid,
      inserted,
      skipped_duplicate: skippedDuplicate,
      skipped_invalid: skippedInvalid,
      latest_date: records.reduce(
        (latest, record) => (record.tanggal > latest ? record.tanggal : latest),
        "",
      ),
    });
  } catch (err) {
    if (connection) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("Error rollback importAbsensi:", rollbackError);
      }
    }
    if (err.statusCode === 400) {
      return res.status(400).json({ success: false, message: err.message });
    }
    console.error("Error importAbsensi:", err);
    res.status(500).json({
      success: false,
      message: "Gagal mengimpor data absensi ke database.",
    });
  } finally {
    if (connection) connection.release();
  }
};

// POST /api/absensi
exports.createAbsensi = async (req, res) => {
  try {
    const { nama, kelas, status, keterangan } = req.body;

    if (!nama || !nama.trim()) {
      return res.status(400).json({
        success: false,
        message: "Nama wajib diisi.",
      });
    }

    const namaClean = nama.trim();
    const kelasClean = kelas ? kelas.trim() : "-";
    const ketClean = keterangan ? keterangan.trim() : "-";
    const tanggalHariIni = getTodayDateString();
    const jamSekarang = getCurrentTimeString();
    const batasMasuk = process.env.JAM_BATAS_MASUK || "07:15:00";

    const [existing] = await pool.execute(
      "SELECT id FROM absensi WHERE LOWER(nama) = LOWER(?) AND tanggal = ? LIMIT 1",
      [namaClean, tanggalHariIni]
    );

    if (existing.length > 0) {
      return res.status(400).json({
        success: false,
        message: `${namaClean} sudah melakukan absensi pada tanggal ${tanggalHariIni}.`,
      });
    }

    let statusFinal = status && status.trim() ? status.trim() : "Hadir";
    if (statusFinal.toLowerCase() === "hadir" && jamSekarang > batasMasuk) {
      statusFinal = "Terlambat";
    }

    const [result] = await pool.execute(
      `INSERT INTO absensi (nama, kelas, tanggal, jam_masuk, status, keterangan)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [namaClean, kelasClean, tanggalHariIni, jamSekarang, statusFinal, ketClean]
    );

    const [rows] = await pool.execute(
      "SELECT id, nama, kelas, tanggal, jam_masuk, status, keterangan FROM absensi WHERE id = ?",
      [result.insertId]
    );

    res.status(201).json({
      success: true,
      message: "Absensi berhasil dicatat.",
      data: formatRow(rows[0]),
    });
  } catch (err) {
    console.error("Error createAbsensi:", err);
    res.status(500).json({
      success: false,
      message: "Gagal menyimpan data absensi ke database.",
    });
  }
};

// PUT /api/absensi/:id
exports.updateAbsensi = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [rowsExisting] = await pool.execute(
      "SELECT id, nama, kelas, tanggal, jam_masuk, status, keterangan FROM absensi WHERE id = ?",
      [id]
    );

    if (rowsExisting.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Data absensi tidak ditemukan.",
      });
    }

    const lama = rowsExisting[0];
    const { nama, kelas, status, keterangan } = req.body;

    const namaBaru = nama !== undefined ? nama.trim() : lama.nama;
    const kelasBaru = kelas !== undefined ? kelas.trim() : lama.kelas;
    const statusBaru = status !== undefined ? status.trim() : lama.status;
    const ketBaru = keterangan !== undefined ? keterangan.trim() : lama.keterangan;

    await pool.execute(
      `UPDATE absensi
       SET nama = ?, kelas = ?, status = ?, keterangan = ?
       WHERE id = ?`,
      [namaBaru, kelasBaru, statusBaru, ketBaru, id]
    );

    const [rowsUpdated] = await pool.execute(
      "SELECT id, nama, kelas, tanggal, jam_masuk, status, keterangan FROM absensi WHERE id = ?",
      [id]
    );

    res.status(200).json({
      success: true,
      message: "Data absensi berhasil diperbarui.",
      data: formatRow(rowsUpdated[0]),
    });
  } catch (err) {
    console.error("Error updateAbsensi:", err);
    res.status(500).json({
      success: false,
      message: "Gagal memperbarui data absensi.",
    });
  }
};

// DELETE /api/absensi/:id
exports.deleteAbsensi = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [rowsExisting] = await pool.execute(
      "SELECT id, nama, kelas, tanggal, jam_masuk, status, keterangan FROM absensi WHERE id = ?",
      [id]
    );

    if (rowsExisting.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Data absensi tidak ditemukan.",
      });
    }

    await pool.execute("DELETE FROM absensi WHERE id = ?", [id]);

    res.status(200).json({
      success: true,
      message: "Data absensi berhasil dihapus.",
      data: formatRow(rowsExisting[0]),
    });
  } catch (err) {
    console.error("Error deleteAbsensi:", err);
    res.status(500).json({
      success: false,
      message: "Gagal menghapus data absensi.",
    });
  }
};