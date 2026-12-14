const SPREADSHEET_ID = "1xuRflBw1DJcwspkUzKp_-MVVbDB3ETkBL4_8MXs445I";
const ATTENDANCE_SHEET_ID = 576951172;
const DEFAULT_LATE_CUTOFF = "07:15:00";

function doGet() {
  return HtmlService.createTemplateFromFile("Index")
    .evaluate()
    .setTitle("Rekap Absensi");
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

function handleAbsensiRequest(route, method, query, body) {
  const requestRoute = route || "/";
  const requestMethod = String(method || "GET").toUpperCase();
  const requestQuery = query || {};

  if (requestRoute === "/" && requestMethod === "GET") {
    const records = readAttendance_();
    const filtered = records.filter((record) => {
      if (requestQuery.tanggal && record.tanggal !== requestQuery.tanggal) return false;
      if (
        requestQuery.status &&
        record.status.toLowerCase() !== String(requestQuery.status).toLowerCase()
      ) {
        return false;
      }
      return true;
    });

    return { success: true, total: filtered.length, data: filtered };
  }

  if (requestRoute === "/" && requestMethod === "POST") {
    return createAttendance_(body);
  }

  if (requestRoute === "/import" && requestMethod === "POST") {
    return importAttendance_(body);
  }

  throw new Error("Permintaan absensi tidak dikenali.");
}

function getSheetContext_() {
  let spreadsheet;
  try {
    spreadsheet = SpreadsheetApp.openById(SPREADSHEET_ID);
  } catch (error) {
    throw new Error(
      "Tidak bisa membuka Google Sheet. Pastikan akun Google ini memiliki akses ke Sheet.",
    );
  }

  const sheet = spreadsheet
    .getSheets()
    .find((candidate) => candidate.getSheetId() === ATTENDANCE_SHEET_ID);
  if (!sheet) {
    throw new Error("Tab absensi tidak ditemukan. Periksa ID tab Google Sheet.");
  }

  const values = sheet.getDataRange().getDisplayValues();
  if (values.length === 0 || values[0].every((value) => !String(value).trim())) {
    throw new Error("Baris pertama tab absensi harus berisi nama kolom.");
  }

  const headers = values[0].map((value) => String(value).trim());
  const columns = mapColumns_(headers);
  const missing = ["nama", "tanggal", "status"].filter(
    (field) => columns[field] < 0,
  );
  if (missing.length > 0) {
    throw new Error(`Kolom wajib tidak ditemukan di Sheet: ${missing.join(", ")}.`);
  }

  return {
    spreadsheet,
    sheet,
    headers,
    columns,
    rows: values.slice(1),
  };
}

function mapColumns_(headers) {
  const aliases = {
    nama: ["namatrainee", "nama", "namasiswa"],
    tanggal: ["tanggalabsen", "tanggal", "date"],
    status: ["statuskehadiran", "status"],
    tujuan: ["tujuanbekerja", "keterangan", "catatan"],
    kelas: ["kelas"],
    timestamp: ["column1", "timestamp", "waktuin"],
    validity: ["kehadiran", "validasi"],
    statusInput: ["statusinput"],
    jamMasuk: ["jammasuk"],
  };
  const normalizedHeaders = headers.map(normalizeHeader_);
  return Object.fromEntries(
    Object.entries(aliases).map(([field, names]) => [
      field,
      normalizedHeaders.findIndex((header) => names.includes(header)),
    ]),
  );
}

function normalizeHeader_(value) {
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function readAttendance_() {
  const context = getSheetContext_();
  const records = [];
  for (let index = 0; index < context.rows.length; index += 1) {
    const row = context.rows[index];
    if (row.every((value) => !String(value).trim())) continue;

    const rowNumber = index + 2;
    const value = (column) =>
      column < 0 ? "" : String(row[column] || "").trim();
    const nama = value(context.columns.nama);
    if (!nama) continue;

    const validity = value(context.columns.validity).toLowerCase();
    if (validity && validity !== "valid") continue;

    const tanggal = parseSheetDate_(value(context.columns.tanggal), rowNumber);
    const statusInput = value(context.columns.statusInput).toLowerCase();
    const sourceStatus = value(context.columns.status).toLowerCase();
    let status;
    if (sourceStatus === "hadir") status = "Hadir";
    else if (sourceStatus === "terlambat") status = "Terlambat";
    else if (sourceStatus === "izin") status = "Izin";
    else if (sourceStatus === "sakit") status = "Sakit";
    else throw new Error(`Status pada baris ${rowNumber} tidak dikenali.`);

    if (status === "Hadir" && statusInput.includes("terlambat")) {
      status = "Terlambat";
    }

    const isMakeup = statusInput.includes("susulan");
    const timestamp = value(context.columns.jamMasuk) || value(context.columns.timestamp);
    const jamMasuk = isMakeup ? null : parseSheetTime_(timestamp, rowNumber);
    const kelas = value(context.columns.kelas) || "-";
    const keterangan = value(context.columns.tujuan) || "-";

    records.push({
      id: rowNumber,
      nama,
      kelas,
      tanggal,
      jam_masuk: jamMasuk,
      status,
      keterangan: isMakeup
        ? [keterangan === "-" ? "" : keterangan, "[Absen Susulan]"].filter(Boolean).join(" ")
        : keterangan,
    });
  }
  return records.sort((a, b) => b.id - a.id);
}

function parseSheetDate_(value, rowNumber) {
  const text = String(value).trim();
  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  let year;
  let month;
  let day;
  if (match) {
    [, year, month, day] = match;
  } else {
    match = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!match) {
      throw new Error(`Format tanggal pada baris ${rowNumber} tidak dikenali: ${text}.`);
    }
    [, day, month, year] = match;
  }

  const parsed = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (
    parsed.getUTCFullYear() !== Number(year) ||
    parsed.getUTCMonth() !== Number(month) - 1 ||
    parsed.getUTCDate() !== Number(day)
  ) {
    throw new Error(`Tanggal pada baris ${rowNumber} tidak valid: ${text}.`);
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseSheetTime_(value, rowNumber) {
  const text = String(value).trim();
  if (!text) return null;
  const match = text.match(/(?:^|\s)(\d{1,2}):([0-5]\d)(?::([0-5]\d))?(?:\s|$)/);
  if (!match) {
    if (text.includes(":")) {
      throw new Error(`Format jam pada baris ${rowNumber} tidak dikenali.`);
    }
    return null;
  }

  const hours = Number(match[1]);
  if (hours > 23) throw new Error(`Jam pada baris ${rowNumber} tidak valid.`);
  return `${String(hours).padStart(2, "0")}:${match[2]}:${match[3] || "00"}`;
}

function createAttendance_(body) {
  if (!body || typeof body !== "object") {
    throw new Error("Data absensi tidak valid.");
  }

  const nama = String(body.nama || "").trim();
  if (!nama) throw new Error("Nama wajib diisi.");
  if (nama.length > 150) throw new Error("Nama melebihi 150 karakter.");

  const lock = LockService.getDocumentLock();
  lock.waitLock(30000);
  try {
    const context = getSheetContext_();
    const spreadsheetTimeZone = context.spreadsheet.getSpreadsheetTimeZone();
    const today = Utilities.formatDate(new Date(), spreadsheetTimeZone, "yyyy-MM-dd");
    const currentTime = Utilities.formatDate(
      new Date(),
      spreadsheetTimeZone,
      "HH:mm:ss",
    );
    const existing = readAttendance_().find(
      (record) =>
        record.nama.toLowerCase() === nama.toLowerCase() && record.tanggal === today,
    );
    if (existing) {
      throw new Error(`${nama} sudah melakukan absensi pada tanggal ${today}.`);
    }

    let status = String(body.status || "Hadir").trim();
    if (!["Hadir", "Terlambat", "Izin", "Sakit"].includes(status)) {
      throw new Error("Status absensi tidak dikenali.");
    }
    if (
      status === "Hadir" &&
      currentTime > (PropertiesService.getScriptProperties().getProperty("JAM_BATAS_MASUK") ||
        DEFAULT_LATE_CUTOFF)
    ) {
      status = "Terlambat";
    }

    const record = {
      nama,
      kelas: String(body.kelas || "-").trim() || "-",
      tanggal: today,
      jam_masuk: currentTime,
      status,
      keterangan: String(body.keterangan || "-").trim() || "-",
    };
    appendRecords_(context, [record]);
    return { success: true, message: "Absensi berhasil dicatat.", data: record };
  } finally {
    lock.releaseLock();
  }
}

function importAttendance_(csvText) {
  if (typeof csvText !== "string" || !csvText.trim()) {
    throw new Error("File CSV kosong.");
  }
  const imported = parseCsvRecords_(csvText);
  const lock = LockService.getDocumentLock();
  lock.waitLock(30000);
  try {
    const context = getSheetContext_();
    const existingRecords = readAttendance_();
    const seen = new Set(
      existingRecords.map((record) => `${record.nama.toLowerCase()}|${record.tanggal}`),
    );
    const additions = [];
    let skippedDuplicate = 0;
    for (const record of imported.records) {
      const key = `${record.nama.toLowerCase()}|${record.tanggal}`;
      if (seen.has(key)) {
        skippedDuplicate += 1;
        continue;
      }
      seen.add(key);
      additions.push(record);
    }
    appendRecords_(context, additions);
    return {
      success: true,
      message: "Impor absensi selesai.",
      received: imported.records.length + imported.skippedInvalid,
      inserted: additions.length,
      skipped_duplicate: skippedDuplicate,
      skipped_invalid: imported.skippedInvalid,
      latest_date: imported.records.reduce(
        (latest, record) => (record.tanggal > latest ? record.tanggal : latest),
        "",
      ),
    };
  } finally {
    lock.releaseLock();
  }
}

function appendRecords_(context, records) {
  if (records.length === 0) return;
  const columns = context.columns;
  const values = records.map((record) => {
    const row = new Array(context.headers.length).fill("");
    const set = (column, value) => {
      if (column >= 0) row[column] = value;
    };
    set(columns.nama, safeCellValue_(record.nama));
    set(columns.kelas, safeCellValue_(record.kelas || "-"));
    set(columns.tanggal, record.tanggal);
    set(columns.jamMasuk, record.jam_masuk || "");
    set(columns.status, record.status);
    set(
      columns.tujuan,
      safeCellValue_(record.keterangan === "-" ? "" : record.keterangan),
    );
    set(columns.validity, "Valid");
    set(
      columns.statusInput,
      record.jam_masuk === null && String(record.keterangan).includes("Susulan")
        ? "Absen Susulan"
        : "Input Aplikasi",
    );
    set(
      columns.timestamp,
      record.jam_masuk
        ? `${record.tanggal.split("-").reverse().join("/")} ${record.jam_masuk}`
        : "",
    );
    return row;
  });

  const firstRow = context.sheet.getLastRow() + 1;
  context.sheet
    .getRange(firstRow, 1, values.length, context.headers.length)
    .setValues(values);
}

function safeCellValue_(value) {
  const text = String(value);
  return /^[=+\-@]/.test(text) ? `'${text}` : text;
}

function parseCsvRecords_(csvText) {
  const rows = parseCsv_(csvText);
  if (rows.length < 2) {
    throw new Error("CSV harus berisi header dan minimal satu baris data.");
  }
  const headers = rows[0].map((value) => String(value).trim());
  const columns = mapColumns_(headers);
  const missing = ["nama", "tanggal", "status"].filter(
    (field) => columns[field] < 0,
  );
  if (missing.length > 0) {
    throw new Error(`Kolom wajib tidak ditemukan: ${missing.join(", ")}.`);
  }

  let skippedInvalid = 0;
  const records = [];
  for (let index = 1; index < rows.length; index += 1) {
    const rowNumber = index + 1;
    const row = rows[index];
    const value = (column) =>
      column < 0 ? "" : String(row[column] || "").trim();
    const nama = value(columns.nama);
    if (!nama) throw new Error(`Nama siswa kosong pada baris ${rowNumber}.`);
    if (nama.length > 150) throw new Error(`Nama pada baris ${rowNumber} terlalu panjang.`);

    const validity = value(columns.validity).toLowerCase();
    if (validity && validity !== "valid") {
      skippedInvalid += 1;
      continue;
    }

    const statusInput = value(columns.statusInput).toLowerCase();
    const sourceStatus = value(columns.status).toLowerCase();
    let status;
    if (sourceStatus === "hadir") status = "Hadir";
    else if (sourceStatus === "terlambat") status = "Terlambat";
    else if (sourceStatus === "izin") status = "Izin";
    else if (sourceStatus === "sakit") status = "Sakit";
    else throw new Error(`Status pada baris ${rowNumber} tidak dikenali.`);
    if (status === "Hadir" && statusInput.includes("terlambat")) {
      status = "Terlambat";
    }

    const isMakeup = statusInput.includes("susulan");
    const timestamp = value(columns.jamMasuk) || value(columns.timestamp);
    const jamMasuk = isMakeup ? null : parseSheetTime_(timestamp, rowNumber);
    const keterangan = value(columns.tujuan) || "-";
    records.push({
      nama,
      kelas: value(columns.kelas) || "-",
      tanggal: parseSheetDate_(value(columns.tanggal), rowNumber),
      jam_masuk: jamMasuk,
      status,
      keterangan: isMakeup
        ? [keterangan === "-" ? "" : keterangan, "[Absen Susulan]"].filter(Boolean).join(" ")
        : keterangan,
    });
  }

  if (records.length === 0) throw new Error("Tidak ada baris valid untuk diimpor.");
  if (records.length > 5000) throw new Error("Impor dibatasi maksimal 5.000 baris.");
  return { records, skippedInvalid };
}

function parseCsv_(text) {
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
    } else if (character === '"' && field.trim() === "") {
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

  if (quoted) throw new Error("CSV berisi tanda kutip yang tidak berpasangan.");
  if (field !== "" || row.length > 0) {
    row.push(field);
    if (row.some((value) => value.trim() !== "")) rows.push(row);
  }
  return rows;
}
