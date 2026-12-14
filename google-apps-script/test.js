const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const grid = [
  [
    "Column 1",
    "Nama Trainee",
    "Tanggal Absen",
    "Status Kehadiran",
    "Tujuan Bekerja",
    "Kehadiran",
    "Status Input",
  ],
  ["20/11/2026 07:10:00", "Alya", "20/11/2026", "Hadir", "Kantor", "Valid", ""],
];

const sheet = {
  getSheetId: () => 576951172,
  getDataRange: () => ({ getDisplayValues: () => grid.map((row) => row.slice()) }),
  getLastRow: () => grid.length,
  getRange: (firstRow, firstColumn, numRows, numColumns) => ({
    setValues: (rows) =>
      rows.forEach((row, index) => {
        grid[firstRow - 1 + index] = row.slice(0, numColumns);
      }),
  }),
};
const spreadsheet = {
  getSheets: () => [sheet],
  getSpreadsheetTimeZone: () => "Asia/Jakarta",
};
const appsScript = {
  SpreadsheetApp: { openById: () => spreadsheet },
  LockService: {
    getDocumentLock: () => ({ waitLock() {}, releaseLock() {} }),
  },
  PropertiesService: {
    getScriptProperties: () => ({ getProperty: () => null }),
  },
  Utilities: {
    formatDate: (_date, _timeZone, format) =>
      format === "yyyy-MM-dd" ? "2026-11-20" : "07:10:00",
  },
};

vm.runInNewContext(
  fs.readFileSync(`${__dirname}/Code.gs`, "utf8"),
  appsScript,
);

const filtered = appsScript.handleAbsensiRequest(
  "/",
  "GET",
  { tanggal: "2026-11-20" },
  null,
);
assert.equal(filtered.total, 1);
assert.equal(filtered.data[0].nama, "Alya");
assert.equal(filtered.data[0].jam_masuk, "07:10:00");

const saved = appsScript.handleAbsensiRequest("/", "POST", {}, {
  nama: "Budi",
  kelas: "X",
  status: "Hadir",
  keterangan: "Kantor",
});
assert.equal(saved.data.status, "Hadir");
assert.equal(grid.length, 3);
assert.equal(grid[2][1], "Budi");
assert.throws(
  () =>
    appsScript.handleAbsensiRequest("/", "POST", {}, {
      nama: "Budi",
      status: "Hadir",
    }),
  /sudah melakukan absensi/,
);
const formulaSafe = appsScript.handleAbsensiRequest("/", "POST", {}, {
  nama: "=HYPERLINK",
  status: "Sakit",
});
assert.equal(formulaSafe.success, true);
assert.equal(grid[3][1], "'=HYPERLINK");

const imported = appsScript.handleAbsensiRequest(
  "/import",
  "POST",
  {},
  'Column 1,Nama Trainee,Tanggal Absen,Status Kehadiran,Tujuan Bekerja,Kehadiran,Status Input\n"20/11/2026 07:11:00",Cici,20/11/2026,Izin,"Rumah, sakit",Valid,',
);
assert.equal(imported.inserted, 1);
assert.equal(grid[4][4], "Rumah, sakit");

console.log("Apps Script integration tests passed.");
