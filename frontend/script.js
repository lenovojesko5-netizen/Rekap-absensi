const API_URL = "http://localhost:5000/api/absensi";
const IS_APPS_SCRIPT =
  document.body.dataset.appMode === "google-apps-script" ||
  (typeof google !== "undefined" && Boolean(google.script && google.script.run));
const STUDENT_STORAGE_KEY = "rekap-absensi-siswa";
const LOGIN_SESSION_KEY = "rekap-absensi-session";
const SETTINGS_STORAGE_KEY = "rekap-absensi-pengaturan";
const DEFAULT_SETTINGS = {
  theme: "light",
  institutionName: "Absensi PKL",
  adminName: "Admin",
  adminPhotoUrl: "",
};
const $ = (selector) => document.querySelector(selector);

function readAppSettings() {
  const stored = localStorage.getItem(SETTINGS_STORAGE_KEY);
  if (stored === null) return { ...DEFAULT_SETTINGS };

  let parsed;
  try {
    parsed = JSON.parse(stored);
  } catch (error) {
    throw new Error("Data pengaturan lokal tidak valid.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Format pengaturan lokal tidak valid.");
  }

  const settings = { ...DEFAULT_SETTINGS, ...parsed };
  if (
    !["light", "dark"].includes(settings.theme) ||
    typeof settings.institutionName !== "string" ||
    typeof settings.adminName !== "string" ||
    typeof settings.adminPhotoUrl !== "string"
  ) {
    throw new Error("Isi pengaturan lokal tidak valid.");
  }
  if (settings.adminPhotoUrl) {
    try {
      const photoUrl = new URL(settings.adminPhotoUrl);
      if (!["http:", "https:"].includes(photoUrl.protocol)) {
        throw new Error();
      }
    } catch (error) {
      throw new Error("URL foto admin di pengaturan tidak valid.");
    }
  }
  return settings;
}

let appSettings = { ...DEFAULT_SETTINGS };
let settingsLoadError = null;
try {
  appSettings = readAppSettings();
  document.body.classList.toggle("dark-theme", appSettings.theme === "dark");
} catch (error) {
  settingsLoadError = error;
  console.error("Gagal memuat pengaturan aplikasi:", error);
}

const loginForm = $("#form-login");
if (loginForm) {
  const loginType = $("#jenis-login");
  const adminFields = $("#field-admin");
  const studentFields = $("#field-siswa");
  const loginMessage = $("#login-message");
  const adminInputs = [$("#username"), $("#password")];
  const studentNisInput = $("#nis-login");

  function updateLoginFields() {
    const isStudent = loginType.value === "siswa";
    adminFields.hidden = isStudent;
    studentFields.hidden = !isStudent;
    adminInputs.forEach((input) => {
      input.disabled = isStudent;
      input.required = !isStudent;
    });
    studentNisInput.disabled = !isStudent;
    studentNisInput.required = isStudent;
    loginMessage.textContent = "";
  }

  loginType.addEventListener("change", updateLoginFields);
  updateLoginFields();
  if (settingsLoadError) {
    loginMessage.textContent = settingsLoadError.message;
  }

  loginForm.addEventListener("submit", (event) => {
    event.preventDefault();
    loginMessage.textContent = "";

    try {
      if (loginType.value === "admin") {
        sessionStorage.setItem(LOGIN_SESSION_KEY, JSON.stringify({ role: "admin" }));
      } else {
        const stored = localStorage.getItem(STUDENT_STORAGE_KEY);
        const roster = stored ? JSON.parse(stored) : [];
        if (!Array.isArray(roster)) {
          throw new Error("Data siswa lokal tidak valid.");
        }

        const nis = studentNisInput.value.trim().toLowerCase();
        const student = roster.find(
          (item) => item && String(item.nis || "").trim().toLowerCase() === nis,
        );
        if (!student) {
          loginMessage.textContent =
            "NIS belum terdaftar di browser ini. Minta admin menambahkan data siswa terlebih dahulu.";
          return;
        }

        sessionStorage.setItem(
          LOGIN_SESSION_KEY,
          JSON.stringify({ role: "siswa", studentId: student.id }),
        );
      }

      window.location.href = "index.html";
    } catch (error) {
      loginMessage.textContent = error.message || "Login demo gagal.";
    }
  });
}

let appSession = null;
if ($("#tabel-siswa")) {
  if (IS_APPS_SCRIPT) {
    appSession = { role: "admin" };
  } else {
    try {
      const storedSession = sessionStorage.getItem(LOGIN_SESSION_KEY);
      appSession = storedSession ? JSON.parse(storedSession) : null;
    } catch (error) {
      sessionStorage.removeItem(LOGIN_SESSION_KEY);
    }

    if (!appSession || !["admin", "siswa"].includes(appSession.role)) {
      window.location.replace("login.html");
    }
  }
}

if ($("#tabel-siswa") && appSession && ["admin", "siswa"].includes(appSession.role)) {
  const toast = $("#toast");
  const appError = $("#app-error");
  const studentTable = $("#tabel-siswa");
  const attendanceInputTable = $("#tabel-input-absensi");
  const dashboardTable = $("#tabel-absensi-hari-ini");
  const reportTable = $("#tabel-rekap");
  const attendanceForm = $("#form-absensi");
  const attendanceButton = $("#simpan-absensi");
  const searchInput = $("#cari-siswa");
  const monthInput = $("#bulan-rekap");
  let students = [];
  let activeStudent = null;
  const isStudent = appSession.role === "siswa";
  let editingStudentId = null;
  let currentReportRows = [];
  let toastTimer;

  function localDateValue(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function formatDate(dateString) {
    const [year, month, day] = dateString.split("-").map(Number);
    return new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(year, month - 1, day));
  }

  function showToast(message, type = "info") {
    toast.textContent = message;
    toast.className = `toast ${type}`;
    toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toast.hidden = true;
    }, 6000);
  }

  function showAppError(message) {
    appError.textContent = message;
    appError.hidden = false;
  }

  function makeCell(value) {
    const cell = document.createElement("td");
    cell.textContent = value ?? "-";
    return cell;
  }

  function addEmptyRow(tableBody, columnCount, message) {
    const row = document.createElement("tr");
    const cell = makeCell(message);
    cell.colSpan = columnCount;
    row.append(cell);
    tableBody.replaceChildren(row);
  }

  function readStudents() {
    const stored = localStorage.getItem(STUDENT_STORAGE_KEY);
    if (stored === null) return [];

    const parsed = JSON.parse(stored);
    if (
      !Array.isArray(parsed) ||
      parsed.some(
        (student) =>
          !student ||
          typeof student.id !== "string" ||
          typeof student.nis !== "string" ||
          typeof student.nama !== "string" ||
          typeof student.kelas !== "string" ||
          typeof student.tempat_pkl !== "string" ||
          (student.foto_url !== undefined && typeof student.foto_url !== "string"),
      )
    ) {
      throw new Error("Format data siswa di browser tidak valid.");
    }

    return parsed.map((student) => ({ foto_url: "", ...student }));
  }

  function saveStudents() {
    localStorage.setItem(STUDENT_STORAGE_KEY, JSON.stringify(students));
  }

  function studentInitials(name) {
    return name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join("");
  }

  function appendStudentIdentity(cell, name, subtitle = "") {
    const identity = document.createElement("div");
    identity.className = "student";
    const avatar = document.createElement("span");
    avatar.className = "avatar";
    avatar.textContent = studentInitials(name);
    const details = document.createElement("span");
    details.textContent = subtitle ? `${name} · ${subtitle}` : name;
    identity.append(avatar, details);
    cell.append(identity);
  }

  function refreshStudentCount() {
    $("#jumlah-siswa").textContent = String(students.length);
  }

  function renderProfile(student) {
    const photo = $("#foto-profil");
    const fallback = $("#profil-fallback");
    const name = student ? student.nama : appSettings.adminName;
    const photoUrl = student ? student.foto_url : appSettings.adminPhotoUrl;
    $("#nama-profil").textContent = name;
    fallback.textContent = studentInitials(name);
    fallback.hidden = false;
    photo.hidden = true;
    photo.removeAttribute("src");

    if (!photoUrl) return;
    photo.alt = `Foto profil ${name}`;
    photo.onload = () => {
      photo.hidden = false;
      fallback.hidden = true;
    };
    photo.onerror = () => {
      photo.hidden = true;
      fallback.hidden = false;
    };
    photo.src = photoUrl;
  }

  function applySettingsToPage() {
    document.body.classList.toggle("dark-theme", appSettings.theme === "dark");
    $("#nama-instansi").textContent = appSettings.institutionName;
    document.title = `REKAP | ${appSettings.institutionName}`;
    renderProfile(activeStudent);
  }

  function populateSettingsForm() {
    $("#tema-aplikasi").value = appSettings.theme;
    $("#nama-instansi-input").value = appSettings.institutionName;
    $("#nama-admin-input").value = appSettings.adminName;
    $("#foto-admin-input").value = appSettings.adminPhotoUrl;
  }

  function renderStudents() {
    if (students.length === 0) {
      addEmptyRow(studentTable, 6, "Belum ada siswa. Pilih Tambah Siswa untuk mulai.");
      return;
    }

    const rows = students.map((student, index) => {
      const row = document.createElement("tr");
      row.append(makeCell(index + 1), makeCell(student.nis));
      const nameCell = document.createElement("td");
      appendStudentIdentity(nameCell, student.nama);
      row.append(nameCell, makeCell(student.kelas), makeCell(student.tempat_pkl));

      const actions = document.createElement("td");
      const editButton = document.createElement("button");
      editButton.type = "button";
      editButton.className = "btn-small btn-edit";
      editButton.dataset.action = "edit";
      editButton.dataset.id = student.id;
      editButton.textContent = "Edit";

      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.className = "btn-small danger btn-hapus";
      deleteButton.dataset.action = "delete";
      deleteButton.dataset.id = student.id;
      deleteButton.textContent = "Hapus";
      actions.append(editButton, document.createTextNode(" "), deleteButton);
      row.append(actions);
      return row;
    });

    studentTable.replaceChildren(...rows);
  }

  function renderAttendanceInput() {
    if (students.length === 0) {
      addEmptyRow(attendanceInputTable, 4, "Tambahkan data siswa terlebih dahulu.");
      attendanceButton.disabled = true;
      return;
    }

    attendanceButton.disabled = false;
    const rows = students.map((student, index) => {
      const row = document.createElement("tr");
      row.append(makeCell(index + 1));
      const nameCell = document.createElement("td");
      appendStudentIdentity(nameCell, student.nama, student.kelas);
      row.append(nameCell);

      const choicesCell = document.createElement("td");
      const choices = document.createElement("div");
      choices.className = "choices";
      for (const status of ["Hadir", "Izin", "Sakit"]) {
        const label = document.createElement("label");
        label.className = status.toLowerCase();
        const input = document.createElement("input");
        input.type = "radio";
        input.name = `status_${student.id}`;
        input.value = status;
        input.defaultChecked = status === "Hadir";
        input.checked = status === "Hadir";
        const text = document.createElement("span");
        text.textContent = status;
        label.append(input, text);
        choices.append(label);
      }
      choicesCell.append(choices);
      row.append(choicesCell);

      const notesCell = document.createElement("td");
      const notes = document.createElement("input");
      notes.type = "text";
      notes.name = `keterangan_${student.id}`;
      notes.className = "field";
      notes.placeholder = "Opsional";
      notes.maxLength = 255;
      notesCell.append(notes);
      row.append(notesCell);
      return row;
    });
    attendanceInputTable.replaceChildren(...rows);
  }

  async function requestJson(url, options) {
    const requestOptions = options || {};
    if (IS_APPS_SCRIPT) {
      const apiMarker = "/api/absensi";
      const markerIndex = url.indexOf(apiMarker);
      if (markerIndex < 0) {
        throw new Error("Alamat API absensi tidak dikenali.");
      }

      const requestUrl = new URL(url, window.location.href);
      const pathMarkerIndex = requestUrl.pathname.indexOf(apiMarker);
      if (pathMarkerIndex < 0) {
        throw new Error("Alamat API absensi tidak dikenali.");
      }
      const route =
        requestUrl.pathname.slice(pathMarkerIndex + apiMarker.length) || "/";
      const query = Object.fromEntries(requestUrl.searchParams.entries());
      const result = await new Promise((resolve, reject) => {
        google.script.run
          .withSuccessHandler(resolve)
          .withFailureHandler((error) =>
            reject(new Error(error.message || "Permintaan ke Google Sheet gagal.")),
          )
          .handleAbsensiRequest(
            route,
            String(requestOptions.method || "GET").toUpperCase(),
            query,
            requestOptions.body === undefined ? null : requestOptions.body,
          );
      });

      if (result.success === false) {
        throw new Error(result.message || "Permintaan ke Google Sheet gagal.");
      }
      return result;
    }

    let response;
    try {
      response = await fetch(url, requestOptions);
    } catch (error) {
      throw new Error("Tidak bisa terhubung ke backend. Pastikan server API berjalan.");
    }

    let result;
    try {
      result = await response.json();
    } catch (error) {
      throw new Error("Backend mengirim respons yang bukan JSON.");
    }

    if (!response.ok || result.success === false) {
      throw new Error(result.message || `Permintaan gagal (${response.status}).`);
    }
    return result;
  }

  function statusCounts(records) {
    return records.reduce(
      (counts, record) => {
        const status = String(record.status || "").toLowerCase();
        if (status === "hadir") counts.hadir += 1;
        else if (status === "terlambat") counts.terlambat += 1;
        else if (status === "izin") counts.izin += 1;
        else if (status === "sakit") counts.sakit += 1;
        return counts;
      },
      { hadir: 0, terlambat: 0, izin: 0, sakit: 0 },
    );
  }

  function renderDashboardRows(records) {
    if (records.length === 0) {
      addEmptyRow(dashboardTable, 6, "Belum ada data absensi hari ini.");
      return;
    }

    const rows = records.map((record, index) => {
      const row = document.createElement("tr");
      row.append(makeCell(index + 1));
      const nameCell = document.createElement("td");
      appendStudentIdentity(nameCell, record.nama || "Tanpa nama", record.kelas || "");
      row.append(nameCell);
      row.append(
        makeCell(record.tanggal ? formatDate(record.tanggal) : "-"),
        makeCell(record.jam_masuk || "-"),
        makeCell("-"),
      );
      const statusCell = document.createElement("td");
      const badge = document.createElement("span");
      const status = String(record.status || "-");
      badge.className = `badge ${status.toLowerCase()}`;
      badge.textContent = status;
      statusCell.append(badge);
      row.append(statusCell);
      return row;
    });
    dashboardTable.replaceChildren(...rows);
  }

  async function loadDashboard() {
    const today = new Date();
    const todayValue = localDateValue(today);
    const label = new Intl.DateTimeFormat("id-ID", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(today);
    $("#tanggal-hari-ini").textContent = label;
    $("#tanggal-dashboard").textContent = label;
    $("#tanggal-absensi").value = todayValue;
    $("#tanggal-absensi").title = "Backend hanya menerima absensi untuk hari ini.";
    refreshStudentCount();

    try {
      const result = await requestJson(`${API_URL}?tanggal=${todayValue}`);
      const records = result.data;
      const counts = statusCounts(records);
      $("#jumlah-hadir").textContent = String(counts.hadir + counts.terlambat);
      $("#jumlah-sakit").textContent = String(counts.sakit);
      $("#jumlah-izin").textContent = String(counts.izin);
      renderDashboardRows(records);
      applyTableSearch();
    } catch (error) {
      addEmptyRow(dashboardTable, 6, "Gagal memuat absensi hari ini.");
      applyTableSearch();
      showToast(error.message, "error");
    }
  }

  function normalizedStudentKey(name) {
    return String(name).trim().toLowerCase();
  }

  function renderReport(records) {
    const selectedMonth = monthInput.value;
    if (!selectedMonth) {
      addEmptyRow(reportTable, 7, "Pilih bulan untuk melihat rekap.");
      currentReportRows = [];
      return;
    }

    const monthlyRecords = records.filter((record) =>
      String(record.tanggal || "").startsWith(selectedMonth),
    );
    const grouped = new Map();
    for (const student of students) {
      grouped.set(normalizedStudentKey(student.nama), {
        student,
        records: [],
      });
    }

    for (const record of monthlyRecords) {
      const key = normalizedStudentKey(record.nama);
      if (!grouped.has(key)) {
        grouped.set(key, {
          student: {
            nis: "-",
            nama: record.nama || "Tanpa nama",
            kelas: record.kelas || "-",
          },
          records: [],
        });
      }
      grouped.get(key).records.push(record);
    }

    currentReportRows = [...grouped.values()].map(({ student, records: studentRecords }) => {
      const counts = statusCounts(studentRecords);
      const total = studentRecords.length;
      const rate = total === 0 ? 0 : Math.round(((counts.hadir + counts.terlambat) / total) * 100);
      return {
        nis: student.nis,
        nama: student.nama,
        kelas: student.kelas,
        hadir: counts.hadir,
        terlambat: counts.terlambat,
        izin: counts.izin,
        sakit: counts.sakit,
        total,
        rate,
      };
    });

    if (currentReportRows.length === 0) {
      addEmptyRow(reportTable, 7, "Belum ada siswa atau absensi untuk bulan ini.");
      return;
    }

    const rows = currentReportRows.map((report, index) => {
      const row = document.createElement("tr");
      row.append(makeCell(index + 1));
      const nameCell = document.createElement("td");
      appendStudentIdentity(nameCell, report.nama, report.kelas);
      row.append(
        nameCell,
        makeCell(report.hadir),
        makeCell(report.terlambat),
        makeCell(report.izin),
        makeCell(report.sakit),
      );
      const rateCell = document.createElement("td");
      const progress = document.createElement("div");
      progress.className = "progress";
      const bar = document.createElement("div");
      bar.className = "bar";
      const fill = document.createElement("i");
      fill.style.width = `${report.rate}%`;
      bar.append(fill);
      const rateText = document.createElement("span");
      rateText.textContent = `${report.rate}%`;
      progress.append(bar, rateText);
      rateCell.append(progress);
      row.append(rateCell);
      return row;
    });
    reportTable.replaceChildren(...rows);
  }

  async function loadReport() {
    currentReportRows = [];
    addEmptyRow(reportTable, 7, "Memuat rekap...");
    try {
      const result = await requestJson(API_URL);
      if (IS_APPS_SCRIPT && students.length === 0 && result.data.length > 0) {
        const roster = new Map();
        for (const record of result.data) {
          const key = normalizedStudentKey(record.nama);
          if (!roster.has(key)) {
            roster.set(key, {
              id: createStudentId(),
              nis: "-",
              nama: record.nama,
              kelas: record.kelas || "-",
              tempat_pkl: "-",
              foto_url: "",
            });
          }
        }
        students = [...roster.values()];
        renderStudents();
        renderAttendanceInput();
        refreshStudentCount();
      }
      renderReport(result.data);
      applyTableSearch();
    } catch (error) {
      addEmptyRow(reportTable, 7, "Gagal memuat rekap.");
      applyTableSearch();
      showToast(error.message, "error");
    }
  }

  function refreshLocalViews() {
    renderStudents();
    renderAttendanceInput();
    refreshStudentCount();
    applyTableSearch();
    loadReport();
  }

  function formStudentValues(form) {
    const values = Object.fromEntries(new FormData(form).entries());
    return {
      nis: String(values.nis || "").trim(),
      nama: String(values.nama || "").trim(),
      kelas: String(values.kelas || "").trim(),
      tempat_pkl: String(values.tempat_pkl || "").trim(),
      foto_url: String(values.foto_url || "").trim(),
    };
  }

  function validateStudent(values, excludedId = null) {
    if (!values.nis || !values.nama || !values.kelas || !values.tempat_pkl) {
      return "Semua kolom siswa wajib diisi.";
    }

    if (values.foto_url) {
      try {
        const photoUrl = new URL(values.foto_url);
        if (!["http:", "https:"].includes(photoUrl.protocol)) {
          return "URL foto harus menggunakan HTTP atau HTTPS.";
        }
      } catch (error) {
        return "URL foto tidak valid.";
      }
    }

    const duplicateNis = students.some(
      (student) =>
        student.id !== excludedId &&
        student.nis.toLowerCase() === values.nis.toLowerCase(),
    );
    if (duplicateNis) return "NIS tersebut sudah terdaftar.";

    const duplicateName = students.some(
      (student) =>
        student.id !== excludedId &&
        student.nama.toLowerCase() === values.nama.toLowerCase(),
    );
    if (duplicateName) {
      return "Nama siswa harus unik karena API absensi mengenali siswa berdasarkan nama.";
    }
    return "";
  }

  function createStudentId() {
    return typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function applyTableSearch() {
    const query = searchInput.value.trim().toLowerCase();
    document.querySelectorAll("tbody tr").forEach((row) => {
      row.hidden = query !== "" && !row.textContent.toLowerCase().includes(query);
    });
  }

  $("#form-tambah").addEventListener("submit", (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = formStudentValues(form);
    const validationError = validateStudent(values);
    if (validationError) {
      showToast(validationError, "error");
      return;
    }

    students.push({ id: createStudentId(), ...values });
    try {
      saveStudents();
    } catch (error) {
      students.pop();
      showToast("Data siswa gagal disimpan di browser ini.", "error");
      return;
    }
    form.reset();
    $("#tambah").hidePopover();
    refreshLocalViews();
    showToast("Data siswa berhasil ditambahkan.", "success");
  });

  $("#form-edit").addEventListener("submit", (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = formStudentValues(form);
    const validationError = validateStudent(values, editingStudentId);
    if (validationError) {
      showToast(validationError, "error");
      return;
    }

    const index = students.findIndex((student) => student.id === editingStudentId);
    if (index < 0) {
      showToast("Data siswa yang akan diedit tidak ditemukan.", "error");
      return;
    }
    const previousStudent = students[index];
    students[index] = { ...previousStudent, ...values };
    try {
      saveStudents();
    } catch (error) {
      students[index] = previousStudent;
      showToast("Perubahan gagal disimpan di browser ini.", "error");
      return;
    }
    $("#edit").hidePopover();
    refreshLocalViews();
    const nameChanged = previousStudent.nama !== values.nama;
    showToast(
      nameChanged
        ? "Data siswa diperbarui. Riwayat absensi dengan nama lama tetap memakai nama lama."
        : "Data siswa berhasil diperbarui.",
      "success",
    );
  });

  studentTable.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const student = students.find((item) => item.id === button.dataset.id);
    if (!student) {
      showToast("Data siswa tidak ditemukan.", "error");
      return;
    }

    if (button.dataset.action === "edit") {
      editingStudentId = student.id;
      $("#edit-nis").value = student.nis;
      $("#edit-nama").value = student.nama;
      $("#edit-kelas").value = student.kelas;
      $("#edit-tempat_pkl").value = student.tempat_pkl;
      $("#edit-foto_url").value = student.foto_url || "";
      $("#edit").showPopover();
      return;
    }

    if (
      button.dataset.action === "delete" &&
      window.confirm(`Hapus ${student.nama} dari daftar lokal? Riwayat absensinya tidak ikut terhapus.`)
    ) {
      const previousStudents = students;
      students = students.filter((item) => item.id !== student.id);
      try {
        saveStudents();
      } catch (error) {
        students = previousStudents;
        showToast("Data siswa gagal dihapus dari browser ini.", "error");
        return;
      }
      refreshLocalViews();
      showToast("Data siswa dihapus dari browser ini.", "success");
    }
  });

  attendanceForm.addEventListener("reset", () => {
    window.setTimeout(renderAttendanceInput, 0);
  });

  attendanceForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (students.length === 0) {
      showToast("Tambahkan data siswa sebelum mengisi absensi.", "error");
      return;
    }

    attendanceButton.disabled = true;
    const formData = new FormData(attendanceForm);
    const failures = [];
    let saved = 0;
    for (const student of students) {
      const status = formData.get(`status_${student.id}`);
      const keterangan = String(formData.get(`keterangan_${student.id}`) || "").trim();
      try {
        await requestJson(API_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            nama: student.nama,
            kelas: student.kelas,
            status,
            keterangan,
          }),
        });
        saved += 1;
      } catch (error) {
        failures.push(`${student.nama}: ${error.message}`);
      }
    }

    attendanceButton.disabled = false;
    if (saved > 0) {
      await loadDashboard();
      await loadReport();
    }
    if (failures.length > 0) {
      showToast(
        `${saved} absensi tersimpan. Gagal: ${failures.join(" | ")}`,
        saved > 0 ? "info" : "error",
      );
    } else {
      showToast(`${saved} absensi berhasil disimpan.`, "success");
    }
  });

  monthInput.addEventListener("change", loadReport);
  searchInput.addEventListener("input", applyTableSearch);

  $("#import-absensi").addEventListener("click", () => {
    $("#file-import-absensi").click();
  });
  if (IS_APPS_SCRIPT) {
    $("#import-absensi").hidden = true;
    $("#file-import-absensi").hidden = true;
    $("#import-hint").hidden = true;
    $("#logout").hidden = true;
  }

  $("#file-import-absensi").addEventListener("change", async (event) => {
    const fileInput = event.currentTarget;
    const file = fileInput.files[0];
    if (!file) return;

    const importButton = $("#import-absensi");
    try {
      if (!file.name.toLowerCase().endsWith(".csv")) {
        throw new Error("Pilih file dengan ekstensi .csv.");
      }
      if (file.size > 3 * 1024 * 1024) {
        throw new Error("Ukuran file CSV maksimal 3 MB.");
      }
      if (
        !window.confirm(
          "Impor riwayat absensi dari CSV ini? Data duplikat berdasarkan nama dan tanggal akan dilewati.",
        )
      ) {
        return;
      }

      importButton.disabled = true;
      const csv = await file.text();
      const result = await requestJson(`${API_URL}/import`, {
        method: "POST",
        headers: { "Content-Type": "text/csv" },
        body: csv,
      });

      if (result.latest_date) {
        monthInput.value = result.latest_date.slice(0, 7);
      }
      await loadDashboard();
      await loadReport();
      showToast(
        `Impor selesai: ${result.inserted} masuk, ${result.skipped_duplicate} duplikat dilewati, ${result.skipped_invalid} baris tidak valid dilewati.`,
        "success",
      );
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      importButton.disabled = false;
      fileInput.value = "";
    }
  });

  $("#export-rekap").addEventListener("click", () => {
    if (currentReportRows.length === 0) {
      showToast("Tidak ada data rekap untuk diekspor.", "error");
      return;
    }

    const columns = [
      ["NIS", "nis"],
      ["Nama", "nama"],
      ["Kelas", "kelas"],
      ["Hadir", "hadir"],
      ["Terlambat", "terlambat"],
      ["Izin", "izin"],
      ["Sakit", "sakit"],
      ["Total Tercatat", "total"],
      ["Kehadiran (%)", "rate"],
    ];
    const csvValue = (value) => `"${String(value).replace(/"/g, '""')}"`;
    const csv = [
      columns.map(([label]) => csvValue(label)).join(","),
      ...currentReportRows.map((row) =>
        columns.map(([, key]) => csvValue(row[key])).join(","),
      ),
    ].join("\r\n");
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `rekap-absensi-${monthInput.value}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("File rekap CSV berhasil dibuat.", "success");
  });

  $("#notifikasi").addEventListener("click", () => {
    showToast("Belum ada notifikasi baru.");
  });

  $("#pengaturan").addEventListener("click", () => {
    populateSettingsForm();
    $("#pengaturan-modal").showPopover();
  });

  $("#batal-pengaturan").addEventListener("click", () => {
    $("#pengaturan-modal").hidePopover();
  });

  $("#form-pengaturan").addEventListener("submit", (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    const candidate = {
      theme: String(values.theme),
      institutionName: String(values.institutionName || "").trim(),
      adminName: String(values.adminName || "").trim(),
      adminPhotoUrl: String(values.adminPhotoUrl || "").trim(),
    };

    if (!candidate.institutionName || !candidate.adminName) {
      showToast("Nama sekolah/perusahaan dan nama admin wajib diisi.", "error");
      return;
    }
    if (!["light", "dark"].includes(candidate.theme)) {
      showToast("Tema yang dipilih tidak valid.", "error");
      return;
    }
    if (candidate.adminPhotoUrl) {
      try {
        const photoUrl = new URL(candidate.adminPhotoUrl);
        if (!["http:", "https:"].includes(photoUrl.protocol)) {
          throw new Error();
        }
      } catch (error) {
        showToast("URL foto admin harus menggunakan HTTP atau HTTPS.", "error");
        return;
      }
    }

    const previousSettings = appSettings;
    appSettings = candidate;
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(appSettings));
    } catch (error) {
      appSettings = previousSettings;
      showToast("Pengaturan gagal disimpan di browser ini.", "error");
      return;
    }
    settingsLoadError = null;
    applySettingsToPage();
    $("#pengaturan-modal").hidePopover();
    showToast("Pengaturan berhasil disimpan.", "success");
  });

  document.querySelectorAll(".a-sidebar a[href^='#']").forEach((link) => {
    link.addEventListener("click", () => {
      $("#menu-toggle").checked = false;
    });
  });

  $("#logout").addEventListener("click", () => {
    sessionStorage.removeItem(LOGIN_SESSION_KEY);
  });

  try {
    students = readStudents();
    activeStudent = isStudent
      ? students.find((student) => student.id === appSession.studentId)
      : null;
    if (isStudent && !activeStudent) {
      throw new Error("Data siswa untuk sesi ini sudah tidak tersedia.");
    }

    if (isStudent) {
      $("#dashboard .content-header h2").textContent = `Selamat Datang, ${activeStudent.nama}!`;
      $("#dashboard .content-header p").textContent =
        "Berikut ringkasan data absensi PKL.";
    }
    applySettingsToPage();
    renderStudents();
    renderAttendanceInput();
    monthInput.value = localDateValue().slice(0, 7);
    searchInput.value = "";
    if (settingsLoadError) showToast(settingsLoadError.message, "error");
    loadDashboard();
    loadReport();
  } catch (error) {
    showAppError(`Data lokal tidak dapat dibaca: ${error.message}`);
    if (isStudent) {
      sessionStorage.removeItem(LOGIN_SESSION_KEY);
      if (!IS_APPS_SCRIPT) {
        window.setTimeout(() => window.location.replace("login.html"), 1200);
      }
    }
    attendanceButton.disabled = true;
    $("#form-tambah button[type='submit']").disabled = true;
    $("#form-edit button[type='submit']").disabled = true;
  }
}
