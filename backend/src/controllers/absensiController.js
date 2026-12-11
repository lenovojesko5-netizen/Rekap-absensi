let absensiList = [];
let nextId = 1;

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

exports.getAllAbsensi = (req, res) => {
  const { tanggal, status } = req.query;
  let hasil = [...absensiList];

  if (tanggal) {
    hasil = hasil.filter((item) => item.tanggal === tanggal);
  }
  if (status) {
    hasil = hasil.filter(
      (item) => item.status.toLowerCase() === status.toLowerCase()
    );
  }

  res.status(200).json({
    success: true,
    total: hasil.length,
    data: hasil,
  });
};

exports.createAbsensi = (req, res) => {
  const { nama, kelas, status, keterangan } = req.body;

  if (!nama || !nama.trim()) {
    return res.status(400).json({
      success: false,
      message: "Nama wajib diisi.",
    });
  }

  const tanggalHariIni = getTodayDateString();
  const jamSekarang = getCurrentTimeString();
  const batasMasuk = process.env.JAM_BATAS_MASUK || "07:15:00";

  const sudahAbsen = absensiList.find(
    (item) =>
      item.nama.trim().toLowerCase() === nama.trim().toLowerCase() &&
      item.tanggal === tanggalHariIni
  );

  if (sudahAbsen) {
    return res.status(400).json({
      success: false,
      message: `${nama.trim()} sudah melakukan absensi pada tanggal ${tanggalHariIni}.`,
    });
  }

  let statusFinal = status && status.trim() ? status.trim() : "Hadir";
  if (statusFinal.toLowerCase() === "hadir" && jamSekarang > batasMasuk) {
    statusFinal = "Terlambat";
  }

  const dataBaru = {
    id: nextId++,
    nama: nama.trim(),
    kelas: kelas ? kelas.trim() : "-",
    tanggal: tanggalHariIni,
    jam_masuk: jamSekarang,
    status: statusFinal,
    keterangan: keterangan ? keterangan.trim() : "-",
  };

  absensiList.push(dataBaru);

  res.status(201).json({
    success: true,
    message: "Absensi berhasil dicatat.",
    data: dataBaru,
  });
};

exports.updateAbsensi = (req, res) => {
  const id = Number(req.params.id);
  const index = absensiList.findIndex((item) => item.id === id);

  if (index === -1) {
    return res.status(404).json({
      success: false,
      message: "Data absensi tidak ditemukan.",
    });
  }

  const { nama, kelas, status, keterangan } = req.body;

  absensiList[index] = {
    ...absensiList[index],
    nama: nama !== undefined ? nama.trim() : absensiList[index].nama,
    kelas: kelas !== undefined ? kelas.trim() : absensiList[index].kelas,
    status: status !== undefined ? status.trim() : absensiList[index].status,
    keterangan:
      keterangan !== undefined ? keterangan.trim() : absensiList[index].keterangan,
  };

  res.status(200).json({
    success: true,
    message: "Data absensi berhasil diperbarui.",
    data: absensiList[index],
  });
};

exports.deleteAbsensi = (req, res) => {
  const id = Number(req.params.id);
  const index = absensiList.findIndex((item) => item.id === id);

  if (index === -1) {
    return res.status(404).json({
      success: false,
      message: "Data absensi tidak ditemukan.",
    });
  }

  const terhapus = absensiList.splice(index, 1)[0];

  res.status(200).json({
    success: true,
    message: "Data absensi berhasil dihapus.",
    data: terhapus,
  });
};