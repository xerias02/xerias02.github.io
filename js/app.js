(function () {
  const ADMIN_PASSCODE = "admin001";
  const MAX_ATTACHED_PHOTOS = 8;

  const state = {
    isAdmin: false,
    isQrMode: false,
    currentLocation: null,
    scores: [],
    attachedPhotos: [], // Array of compressed Base64 data URLs
    selectedHistoryIds: new Set(),
    areaChart: null
  };

  // --- Image Compression Utility ---
  function compressImageFile(file, maxWidth = 1024, quality = 0.72) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
          const ratio = Math.min(1, maxWidth / img.width);
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(img.width * ratio);
          canvas.height = Math.round(img.height * ratio);
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL("image/jpeg", quality));
        };
        img.onerror = reject;
        img.src = ev.target.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  // --- View Navigation ---
  function switchView(viewId) {
    document.querySelectorAll(".view").forEach((el) => el.classList.remove("active"));
    const target = document.getElementById(viewId);
    if (target) target.classList.add("active");

    document.querySelectorAll(".nav-tab").forEach((tab) => {
      tab.classList.toggle("active", tab.dataset.view === viewId);
    });

    const backBtn = document.getElementById("btn-back-home");
    if (backBtn) {
      const showBack = !state.isQrMode && viewId === "view-evaluate";
      backBtn.classList.toggle("hidden", !showBack);
    }

    if (viewId === "view-history") renderHistory();
    if (viewId === "view-reports") renderReports();
    if (viewId === "view-staff") renderStaffList();
  }

  // --- Admin Mode UI Sync ---
  function updateAdminUI() {
    const roleBadge = document.getElementById("role-badge");
    const adminBtn = document.getElementById("btn-admin-toggle");
    const adminEls = document.querySelectorAll(".admin-only");

    if (state.isAdmin) {
      roleBadge.textContent = "Admin";
      roleBadge.className = "badge badge-admin";
      adminBtn.textContent = "ออกจาก Admin";
      adminEls.forEach((el) => el.classList.remove("hidden"));
    } else {
      roleBadge.textContent = "ผู้ประเมิน";
      roleBadge.className = "badge badge-user";
      adminBtn.textContent = "Admin";
      adminEls.forEach((el) => el.classList.add("hidden"));
      state.selectedHistoryIds.clear();
    }
    renderHistory();
  }

  // --- Locations Grid ---
  function renderLocations() {
    const grid = document.getElementById("location-grid");
    const locations = window.AppStore.getLocations();

    grid.innerHTML = locations
      .map((loc) => {
        const staffList = window.AppStore.getStaffByIds(loc.staffIds);
        const isTeam = staffList.length >= 2;
        const staffNames = staffList.map((s) => s.name).join(", ") || "ยังไม่ระบุผู้ดูแล";

        return `
          <div class="location-card" data-loc-id="${loc.id}">
            <div class="location-card-top">
              <span class="badge badge-primary">${loc.code}</span>
              ${isTeam ? `<span class="badge badge-team">ทีม (${staffList.length} คน)</span>` : ""}
            </div>
            <h3>${loc.name}</h3>
            <p class="muted small">${loc.zone}</p>
            <p class="small" style="margin-top:8px;">ผู้ดูแล: ${staffNames}</p>
          </div>
        `;
      })
      .join("");

    grid.querySelectorAll(".location-card").forEach((card) => {
      card.addEventListener("click", () => {
        startEvaluation(card.dataset.locId);
      });
    });
  }

  // --- Start Evaluation ---
  function startEvaluation(locId) {
    const locations = window.AppStore.getLocations();
    const loc = locations.find((l) => l.id === locId || l.code === locId) || locations[0];
    if (!loc) return;

    state.currentLocation = loc;
    const items = window.AppStore.getChecklistForLocation(loc);
    state.scores = new Array(items.length).fill(4);
    state.attachedPhotos = [];

    document.getElementById("eval-loc-code").textContent = loc.code;
    document.getElementById("eval-loc-name").textContent = loc.name;
    document.getElementById("eval-loc-zone").textContent = loc.zone;
    document.getElementById("evaluator-name").value = "";
    document.getElementById("eval-comment").value = "";

    const staffList = window.AppStore.getStaffByIds(loc.staffIds);
    const staffBox = document.getElementById("eval-staff-box");
    const teamTag = staffList.length >= 2 ? `<span class="badge badge-team">ทีม</span> ` : "";
    staffBox.innerHTML = `<div class="small">${teamTag}${staffList.map((s) => s.name).join(", ")}</div>`;

    renderChecklist(items);
    renderPhotoPreviews();
    updateLiveScore();
    switchView("view-evaluate");
  }

  function renderChecklist(items) {
    const container = document.getElementById("checklist-container");
    const labels = {
      1: "1 ปรับปรุง",
      2: "2 พอใช้",
      3: "3 ดี",
      4: "4 ดีมาก"
    };

    container.innerHTML = items
      .map(
        (text, idx) => `
        <div class="check-item" data-index="${idx}">
          <div class="check-item-title">${idx + 1}. ${text}</div>
          <div class="rating-row">
            ${[1, 2, 3, 4]
              .map(
                (score) => `
              <button type="button" class="rate-btn ${state.scores[idx] === score ? "active" : ""}" data-score="${score}">
                ${labels[score]}
              </button>
            `
              )
              .join("")}
          </div>
        </div>
      `
      )
      .join("");

    container.querySelectorAll(".check-item").forEach((itemEl) => {
      const idx = Number(itemEl.dataset.index);
      itemEl.querySelectorAll(".rate-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const val = Number(btn.dataset.score);
          state.scores[idx] = val;
          itemEl.querySelectorAll(".rate-btn").forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
          updateLiveScore();
        });
      });
    });
  }

  function updateLiveScore() {
    if (!state.scores.length) return;
    const sum = state.scores.reduce((a, b) => a + b, 0);
    const avg = (sum / state.scores.length).toFixed(2);
    document.getElementById("live-score-display").textContent = `${avg} / 4.00`;
  }

  // --- Multi-Photo Handling ---
  function renderPhotoPreviews() {
    const grid = document.getElementById("photo-preview-grid");
    const countBadge = document.getElementById("photo-count-badge");
    const clearBtn = document.getElementById("btn-clear-photos");

    countBadge.textContent = `${state.attachedPhotos.length} / ${MAX_ATTACHED_PHOTOS} รูป`;
    clearBtn.classList.toggle("hidden", state.attachedPhotos.length === 0);

    grid.innerHTML = state.attachedPhotos
      .map(
        (src, idx) => `
        <div class="photo-thumb-item">
          <img src="${src}" alt="รูปแนบที่ ${idx + 1}" data-preview-idx="${idx}" />
          <span class="photo-thumb-index">#${idx + 1}</span>
          <button type="button" class="photo-thumb-remove" data-remove-idx="${idx}" title="ลบรูปนี้">&times;</button>
        </div>
      `
      )
      .join("");

    grid.querySelectorAll(".photo-thumb-remove").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const idx = Number(btn.dataset.removeIdx);
        state.attachedPhotos.splice(idx, 1);
        renderPhotoPreviews();
      });
    });

    grid.querySelectorAll("img[data-preview-idx]").forEach((imgEl) => {
      imgEl.addEventListener("click", () => {
        const idx = Number(imgEl.dataset.previewIdx);
        openLightbox(state.attachedPhotos[idx], `รูปแนบที่ ${idx + 1} จาก ${state.attachedPhotos.length} รูป`);
      });
    });
  }

  async function handlePhotoFilesSelected(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;

    for (const file of files) {
      if (!file.type.startsWith("image/")) continue;
      if (state.attachedPhotos.length >= MAX_ATTACHED_PHOTOS) {
        alert(`สามารถแนบรูปภาพได้สูงสุด ${MAX_ATTACHED_PHOTOS} รูปต่อการประเมิน`);
        break;
      }
      try {
        const compressed = await compressImageFile(file);
        state.attachedPhotos.push(compressed);
      } catch (err) {
        console.error("Image compression error:", err);
      }
    }

    renderPhotoPreviews();
  }

  // --- Lightbox ---
  function openLightbox(src, caption = "") {
    if (!src) return;
    document.getElementById("lightbox-img").src = src;
    document.getElementById("lightbox-caption").textContent = caption;
    document.getElementById("modal-lightbox").classList.remove("hidden");
  }

  function closeLightbox() {
    document.getElementById("modal-lightbox").classList.add("hidden");
    document.getElementById("lightbox-img").src = "";
  }

  // --- History Rendering (Displays All Attached Photos per Record) ---
  function renderHistory() {
    const container = document.getElementById("history-list");
    const records = window.AppStore.getEvaluations();
    updateDeleteButtonState();

    if (!records.length) {
      container.innerHTML = `<div class="card center-card"><p class="muted">ยังไม่มีประวัติการประเมิน</p></div>`;
      return;
    }

    container.innerHTML = records
      .map((rec) => {
        const dt = new Date(rec.timestamp).toLocaleString("th-TH", {
          dateStyle: "medium",
          timeStyle: "short"
        });
        const photos = Array.isArray(rec.photos) && rec.photos.length
          ? rec.photos
          : rec.photo
          ? [rec.photo]
          : [];
        const isChecked = state.selectedHistoryIds.has(rec.id);
        const staffText = (rec.staffNames || []).join(", ") || "-";

        return `
          <div class="card">
            <div class="row-between">
              <div>
                ${
                  state.isAdmin
                    ? `<label style="margin-right:8px; cursor:pointer;">
                        <input type="checkbox" class="history-select-cb" data-id="${rec.id}" ${isChecked ? "checked" : ""} />
                       </label>`
                    : ""
                }
                <span class="badge badge-primary">${rec.locationCode}</span>
                <strong>${rec.locationName}</strong>
              </div>
              <span class="badge ${rec.averageScore < 2.5 ? "badge-admin" : "badge-neutral"}">
                ${Number(rec.averageScore).toFixed(2)} / 4.00
              </span>
            </div>
            <p class="muted small" style="margin-top:6px;">
              เวลา: ${dt} | ผู้ประเมิน: ${rec.evaluatorName} | แม่บ้าน: ${staffText}
            </p>
            ${rec.comment ? `<p style="margin-top:8px;">ข้อเสนอแนะ: ${rec.comment}</p>` : ""}
            ${
              photos.length
                ? `
              <div class="small muted" style="margin-top:8px;">รูปภาพประกอบ (${photos.length} รูป):</div>
              <div class="history-photos-row">
                ${photos
                  .map(
                    (src, pIdx) => `
                  <img src="${src}" class="history-photo-thumb" data-rec-id="${rec.id}" data-photo-idx="${pIdx}" alt="รูปประกอบ ${pIdx + 1}" />
                `
                  )
                  .join("")}
              </div>
            `
                : ""
            }
          </div>
        `;
      })
      .join("");

    container.querySelectorAll(".history-select-cb").forEach((cb) => {
      cb.addEventListener("change", () => {
        if (cb.checked) state.selectedHistoryIds.add(cb.dataset.id);
        else state.selectedHistoryIds.delete(cb.dataset.id);
        updateDeleteButtonState();
      });
    });

    container.querySelectorAll(".history-photo-thumb").forEach((img) => {
      img.addEventListener("click", () => {
        const rec = records.find((r) => r.id === img.dataset.recId);
        const photos = rec && Array.isArray(rec.photos) && rec.photos.length ? rec.photos : rec && rec.photo ? [rec.photo] : [];
        const idx = Number(img.dataset.photoIdx);
        openLightbox(photos[idx], `${rec.locationName} — รูปที่ ${idx + 1}/${photos.length}`);
      });
    });
  }

  function updateDeleteButtonState() {
    const btn = document.getElementById("btn-delete-selected-history");
    const countSpan = document.getElementById("selected-history-count");
    if (!btn || !countSpan) return;
    const count = state.selectedHistoryIds.size;
    countSpan.textContent = count;
    btn.classList.toggle("hidden", !state.isAdmin || count === 0);
  }

  // --- Reports & Dynamic Area Chart ---
  function filterRecordsByPeriod(records, period) {
    const now = new Date();
    return records.filter((rec) => {
      const d = new Date(rec.timestamp);
      if (period === "today") {
        return d.toDateString() === now.toDateString();
      }
      if (period === "last7") {
        return now - d <= 7 * 24 * 60 * 60 * 1000;
      }
      // Default: thisMonth
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    });
  }

  function renderReports() {
    const period = document.getElementById("report-period-filter").value || "thisMonth";
    const allRecords = window.AppStore.getEvaluations();
    const filtered = filterRecordsByPeriod(allRecords, period);

    const totalEvals = filtered.length;
    const avgScore = totalEvals
      ? (filtered.reduce((acc, r) => acc + Number(r.averageScore || 0), 0) / totalEvals).toFixed(2)
      : "0.00";
    const lowCount = filtered.filter((r) => Number(r.averageScore) < 2.5).length;

    document.getElementById("kpi-total-evals").textContent = totalEvals;
    document.getElementById("kpi-avg-score").textContent = avgScore;
    document.getElementById("kpi-low-score").textContent = lowCount;

    // Dynamically aggregate every assessed area (adds new bars automatically + counts evaluations)
    const areaMap = new Map();
    filtered.forEach((rec) => {
      const key = rec.locationCode || rec.locationName;
      if (!areaMap.has(key)) {
        areaMap.set(key, {
          label: rec.locationName || key,
          sum: 0,
          count: 0
        });
      }
      const entry = areaMap.get(key);
      entry.sum += Number(rec.averageScore || 0);
      entry.count += 1;
    });

    const labels = [];
    const dataValues = [];
    areaMap.forEach((entry) => {
      labels.push(`${entry.label} (${entry.count} ครั้ง)`);
      dataValues.push(Number((entry.sum / entry.count).toFixed(2)));
    });

    const ctx = document.getElementById("area-comparison-chart");
    if (state.areaChart) {
      state.areaChart.destroy();
    }

    if (typeof Chart !== "undefined" && ctx) {
      state.areaChart = new Chart(ctx, {
        type: "bar",
        data: {
          labels: labels.length ? labels : ["ยังไม่มีข้อมูลในช่วงเวลานี้"],
          datasets: [
            {
              label: "คะแนนเฉลี่ย (เต็ม 4.00)",
              data: dataValues.length ? dataValues : [0],
              backgroundColor: "#0f766e",
              borderRadius: 8
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            y: {
              beginAtZero: true,
              max: 4
            }
          }
        }
      });
    }

    // Maid Ranking
    const maidMap = new Map();
    filtered.forEach((rec) => {
      (rec.staffNames || []).forEach((name) => {
        if (!maidMap.has(name)) maidMap.set(name, { name, sum: 0, count: 0 });
        const m = maidMap.get(name);
        m.sum += Number(rec.averageScore || 0);
        m.count += 1;
      });
    });

    const rankingEl = document.getElementById("maid-ranking-list");
    const ranked = Array.from(maidMap.values()).sort((a, b) => b.sum / b.count - a.sum / a.count);

    rankingEl.innerHTML = ranked.length
      ? ranked
          .map(
            (m, i) => `
          <div class="ranking-row">
            <div><strong>#${i + 1} ${m.name}</strong> <span class="muted small">(${m.count} ครั้ง)</span></div>
            <span class="badge badge-primary">${(m.sum / m.count).toFixed(2)}</span>
          </div>
        `
          )
          .join("")
      : `<p class="muted small">ยังไม่มีข้อมูลคะแนนรายบุคคลในช่วงเวลานี้</p>`;
  }

  function exportReportsCsv() {
    const period = document.getElementById("report-period-filter").value || "thisMonth";
    const records = filterRecordsByPeriod(window.AppStore.getEvaluations(), period);
    const headers = ["รหัสอ้างอิง", "วันเวลา", "รหัสพื้นที่", "ชื่อพื้นที่", "ผู้ดูแล", "ผู้ประเมิน", "คะแนนเฉลี่ย", "จำนวนรูปแนบ", "ข้อเสนอแนะ"];
    const rows = records.map((r) => {
      const photoCount = Array.isArray(r.photos) ? r.photos.length : r.photo ? 1 : 0;
      return [
        r.id,
        new Date(r.timestamp).toLocaleString("th-TH"),
        r.locationCode,
        `"${(r.locationName || "").replace(/"/g, '""')}"`,
        `"${(r.staffNames || []).join(", ")}"`,
        `"${(r.evaluatorName || "").replace(/"/g, '""')}"`,
        Number(r.averageScore).toFixed(2),
        photoCount,
        `"${(r.comment || "").replace(/"/g, '""')}"`
      ].join(",");
    });

    const csvContent = "﻿" + [headers.join(","), ...rows].join("
");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cleaning_report_${period}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // --- Staff Directory ---
  function renderStaffList() {
    const container = document.getElementById("staff-list");
    const staff = window.AppStore.getStaff();
    const locations = window.AppStore.getLocations();

    container.innerHTML = staff
      .map((person) => {
        const assignedLocs = locations.filter((l) => (l.staffIds || []).includes(person.id));
        return `
          <div class="card">
            <h3>${person.name}</h3>
            <p class="muted small">${person.role}</p>
            <p class="small" style="margin-top:8px;">
              พื้นที่รับผิดชอบ: ${assignedLocs.map((l) => l.name).join(", ") || "-"}
            </p>
          </div>
        `;
      })
      .join("");
  }

  // --- Event Listeners & Init ---
  function init() {
    renderLocations();

    // Bottom Tabs
    document.querySelectorAll(".nav-tab").forEach((tab) => {
      tab.addEventListener("click", () => switchView(tab.dataset.view));
    });

    // Back button
    document.getElementById("btn-back-home").addEventListener("click", () => {
      switchView("view-locations");
    });

    // Multi-photo buttons
    const fileInput = document.getElementById("eval-photo-input");
    document.getElementById("btn-pick-photos").addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", async (e) => {
      await handlePhotoFilesSelected(e.target.files);
      fileInput.value = "";
    });

    document.getElementById("btn-clear-photos").addEventListener("click", () => {
      state.attachedPhotos = [];
      renderPhotoPreviews();
    });

    // Evaluation Submit
    document.getElementById("eval-form").addEventListener("submit", (e) => {
      e.preventDefault();
      if (!state.currentLocation) return;

      const loc = state.currentLocation;
      const staffList = window.AppStore.getStaffByIds(loc.staffIds);
      const sum = state.scores.reduce((a, b) => a + b, 0);
      const avg = state.scores.length ? sum / state.scores.length : 0;

      const saved = window.AppStore.addEvaluation({
        locationId: loc.id,
        locationCode: loc.code,
        locationName: loc.name,
        locationZone: loc.zone,
        staffIds: staffList.map((s) => s.id),
        staffNames: staffList.map((s) => s.name),
        evaluatorName: document.getElementById("evaluator-name").value,
        scores: [...state.scores],
        averageScore: avg,
        comment: document.getElementById("eval-comment").value,
        photos: [...state.attachedPhotos]
      });

      document.getElementById("submitted-summary").textContent =
        `${saved.locationName} — คะแนนเฉลี่ย ${saved.averageScore.toFixed(2)} / 4.00 (แนบรูป ${saved.photos.length} รูป)`;

      state.attachedPhotos = [];
      renderPhotoPreviews();
      switchView("view-submitted");
    });

    // Post-submission buttons
    document.getElementById("btn-eval-another").addEventListener("click", () => {
      if (state.isQrMode) {
        document.getElementById("main-nav").classList.remove("hidden");
        state.isQrMode = false;
      }
      switchView("view-locations");
    });

    document.getElementById("btn-view-history-after").addEventListener("click", () => {
      switchView("view-history");
    });

    // Admin Login / Logout
    const adminModal = document.getElementById("modal-admin-login");
    const adminInput = document.getElementById("admin-password-input");
    const adminErr = document.getElementById("admin-login-error");

    document.getElementById("btn-admin-toggle").addEventListener("click", () => {
      if (state.isAdmin) {
        state.isAdmin = false;
        updateAdminUI();
        switchView("view-locations");
      } else {
        adminInput.value = "";
        adminErr.classList.add("hidden");
        adminModal.classList.remove("hidden");
        adminInput.focus();
      }
    });

    document.getElementById("btn-cancel-admin").addEventListener("click", () => {
      adminModal.classList.add("hidden");
    });

    document.getElementById("btn-confirm-admin").addEventListener("click", () => {
      if (adminInput.value === ADMIN_PASSCODE) {
        state.isAdmin = true;
        adminModal.classList.add("hidden");
        updateAdminUI();
      } else {
        adminErr.classList.remove("hidden");
      }
    });

    // History Multi-Delete Modal
    const deleteModal = document.getElementById("modal-confirm-delete");
    document.getElementById("btn-delete-selected-history").addEventListener("click", () => {
      document.getElementById("delete-modal-text").textContent =
        `ต้องการลบประวัติการประเมินที่เลือกจำนวน ${state.selectedHistoryIds.size} รายการใช่หรือไม่?`;
      deleteModal.classList.remove("hidden");
    });

    document.getElementById("btn-cancel-delete").addEventListener("click", () => {
      deleteModal.classList.add("hidden");
    });

    document.getElementById("btn-confirm-delete").addEventListener("click", () => {
      window.AppStore.deleteEvaluationsByIds(Array.from(state.selectedHistoryIds));
      state.selectedHistoryIds.clear();
      deleteModal.classList.add("hidden");
      renderHistory();
    });

    // Report filter & CSV export
    document.getElementById("report-period-filter").addEventListener("change", renderReports);
    document.getElementById("btn-export-csv").addEventListener("click", exportReportsCsv);

    // Lightbox close
    document.getElementById("btn-close-lightbox").addEventListener("click", closeLightbox);
    document.getElementById("lightbox-backdrop").addEventListener("click", closeLightbox);

    // QR Mode Detection (?loc=LOC-01)
    const params = new URLSearchParams(window.location.search);
    const qrLoc = params.get("loc");
    if (qrLoc) {
      state.isQrMode = true;
      document.getElementById("main-nav").classList.add("hidden");
      startEvaluation(qrLoc);
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
