function csvError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

function parseCsv(text) {
  const source = String(text).replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];

    if (quoted) {
      if (character === '"' && source[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
      continue;
    }

    if (character === '"' && field.trim() === "") {
      field = "";
      quoted = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\r" || character === "\n") {
      row.push(field);
      if (row.some((value) => value.trim() !== "")) rows.push(row);
      row = [];
      field = "";
      if (character === "\r" && source[index + 1] === "\n") index += 1;
    } else {
      field += character;
    }
  }

  if (quoted) throw csvError("CSV berisi tanda kutip yang tidak berpasangan.");
  if (field !== "" || row.length > 0) {
    row.push(field);
    if (row.some((value) => value.trim() !== "")) rows.push(row);
  }
  if (rows.length < 2) throw csvError("CSV harus berisi header dan minimal satu baris data.");
  return rows;
}

function normalizeHeader(value) {
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function findColumn(headers, aliases) {
  return headers.findIndex((header) => aliases.includes(normalizeHeader(header)));
}

function parseDate(value, rowNumber) {
  const text = value.trim();
  let year;
  let month;
  let day;
  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);

  if (match) {
    [, year, month, day] = match;
  } else {
    match = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!match) {
      throw csvError(`Format tanggal pada baris ${rowNumber} tidak dikenali: ${text || "(kosong)"}.`);
    }
    [, day, month, year] = match;
  }

  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (
    date.getUTCFullYear() !== Number(year) ||
    date.getUTCMonth() !== Number(month) - 1 ||
    date.getUTCDate() !== Number(day)
  ) {
    throw csvError(`Tanggal pada baris ${rowNumber} tidak valid: ${text}.`);
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseTime(value, rowNumber) {
  const text = value.trim();
  if (!text) return null;

  const match = text.match(/(?:^|\s)(\d{1,2}):([0-5]\d)(?::([0-5]\d))?(?:\s|$)/);
  if (!match) {
    if (text.includes(":")) {
      throw csvError(`Format jam pada baris ${rowNumber} tidak dikenali.`);
    }
    return null;
  }

  const hours = Number(match[1]);
  if (hours > 23) throw csvError(`Jam pada baris ${rowNumber} tidak valid.`);
  return `${String(hours).padStart(2, "0")}:${match[2]}:${match[3] || "00"}`;
}

function parseGoogleSheetsCsv(text) {
  const [headerRow, ...dataRows] = parseCsv(text);
  const columns = {
    nama: findColumn(headerRow, ["namatrainee", "nama", "namasiswa"]),
    tanggal: findColumn(headerRow, ["tanggalabsen", "tanggal", "date"]),
    status: findColumn(headerRow, ["statuskehadiran", "status"]),
    tujuan: findColumn(headerRow, ["tujuanbekerja", "keterangan", "catatan"]),
    kelas: findColumn(headerRow, ["kelas"]),
    timestamp: findColumn(headerRow, ["column1", "timestamp", "waktuin"])
  };
  columns.validity = findColumn(headerRow, ["kehadiran", "validasi"]);
  columns.statusInput = findColumn(headerRow, ["statusinput"]);
  columns.jamMasuk = findColumn(headerRow, ["jammasuk"]);

  const missing = ["nama", "tanggal", "status"].filter((key) => columns[key] < 0);
  if (missing.length > 0) {
    throw csvError(`Kolom wajib tidak ditemukan: ${missing.join(", ")}.`);
  }

  const records = [];
  let skippedInvalid = 0;
  for (const [index, row] of dataRows.entries()) {
    const rowNumber = index + 2;
    const value = (columnIndex) =>
      columnIndex < 0 ? "" : String(row[columnIndex] || "").trim();
    const nama = value(columns.nama);
    if (!nama) throw csvError(`Nama siswa kosong pada baris ${rowNumber}.`);
    if (nama.length > 150) {
      throw csvError(`Nama siswa pada baris ${rowNumber} melebihi 150 karakter.`);
    }

    const validity = value(columns.validity).toLowerCase();
    if (validity && validity !== "valid") {
      skippedInvalid += 1;
      continue;
    }

    const attendanceDate = parseDate(value(columns.tanggal), rowNumber);
    const sourceStatus = value(columns.status).toLowerCase();
    const inputStatus = value(columns.statusInput).toLowerCase();
    let status;
    if (sourceStatus === "hadir") status = "Hadir";
    else if (sourceStatus === "izin") status = "Izin";
    else if (sourceStatus === "sakit") status = "Sakit";
    else if (sourceStatus === "terlambat") status = "Terlambat";
    else throw csvError(`Status pada baris ${rowNumber} tidak dikenali.`);

    if (status === "Hadir" && inputStatus.includes("terlambat")) {
      status = "Terlambat";
    }

    const isMakeup = inputStatus.includes("susulan");
    const timestamp = value(columns.jamMasuk) || value(columns.timestamp);
    const jamMasuk = isMakeup ? null : parseTime(timestamp, rowNumber);
    const kelas = value(columns.kelas);
    if (kelas.length > 50) {
      throw csvError(`Kelas pada baris ${rowNumber} melebihi 50 karakter.`);
    }
    let keterangan = value(columns.tujuan);
    if (isMakeup) {
      keterangan = [keterangan, "[Absen Susulan]"].filter(Boolean).join(" ");
    }
    if (keterangan.length > 255) {
      throw csvError(`Keterangan pada baris ${rowNumber} melebihi 255 karakter.`);
    }

    records.push({
      nama,
      kelas: kelas || "-",
      tanggal: attendanceDate,
      jam_masuk: jamMasuk,
      status,
      keterangan: keterangan || "-",
    });
  }

  if (records.length === 0) {
    throw csvError("Tidak ada baris valid untuk diimpor.");
  }
  if (records.length > 5000) {
    throw csvError("Impor dibatasi maksimal 5.000 baris per file.");
  }
  return { records, skippedInvalid };
}

module.exports = { parseGoogleSheetsCsv };
