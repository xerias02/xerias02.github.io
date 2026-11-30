(function () {
  const ADMIN_PASSCODE = "admin001";
  let isAdminUnlocked = true;
  let isQrGuestMode = false;
  let pendingAdminTarget = null;

  let currentEvalLocationId = null;
  let currentAnswers = {};
  let currentEvalPhotoData = "";
  let isCompressingEvalPhoto = false;
  let currentStaffPhotoData = "";
  let pendingResolveEvalId = null;

  let currentZoneFilter = "ALL";
  let currentPeriodFilter = "all";
  let isMultiSelectMode = false;
  let selectedEvalIds = new Set();

  let areaChartInstance = null;
  let trendChartInstance = null;

  // เกณฑ์คะแนนเรียงจากซ้ายไปขวา: 1 (ควรปรับปรุง) -> 4 (ดีมาก)
  const SCORE_OPTIONS = [
    { score: 1, label: "ควรปรับปรุง", emoji: "😟", badgeBg: "#fee2e2", badgeColor: "#b91c1c" },
    { score: 2, label: "พอใช้", emoji: "😐", badgeBg: "#fef3c7", badgeColor: "#b45309" },
    { score: 3, label: "ดี", emoji: "🙂", badgeBg: "#dbeafe", badgeColor: "#1d4ed8" },
    { score: 4, label: "ดีมาก", emoji: "😄", badgeBg: "#dcfce7", badgeColor: "#15803d" }
  ];

  function getScoreMeta(score) {
    const rounded = Math.round(Number(score));
    return SCORE_OPTIONS.find((o) => o.score === rounded) || SCORE_OPTIONS[2];
  }

  function getRatingLabelByAvg(avg) {
    if (avg >= 3.5) return { text: "ดีมาก", cls: "score-excellent" };
    if (avg >= 2.75) return { text: "ดี", cls: "score-good" };
    if (avg >= 2.0) return { text: "พอใช้", cls: "score-fair" };
    return { text: "ควรปรับปรุง", cls: "score-poor" };
  }

  function showToast(msg) {
    const toast = document.getElementById("toastNotification");
    const textEl = document.getElementById("toastMessageText");
    textEl.textContent = msg;
    toast.hidden = false;
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => {
      toast.hidden = true;
    }, 2800);
  }

  function todayAttendanceKey() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  }

  function formatThaiDateTime(isoStr) {
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return "-";
    return d.toLocaleDateString("th-TH", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    }) + " น.";
  }

  // Image compressor for uploaded maid face photos & evaluation photos (mobile-safe with fallback)
  function compressImageFile(file, maxSize, quality) {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (val) => {
        if (!settled) {
          settled = true;
          resolve(val || "");
        }
      };
      const timer = setTimeout(() => finish(""), 8000);
      try {
        const reader = new FileReader();
        reader.onload = (ev) => {
          const img = new Image();
          img.onload = () => {
            try {
              const canvas = document.createElement("canvas");
              let w = img.width || maxSize;
              let h = img.height || maxSize;
              if (w > h && w > maxSize) {
                h = Math.round((h * maxSize) / w);
                w = maxSize;
              } else if (h >= w && h > maxSize) {
                w = Math.round((w * maxSize) / h);
                h = maxSize;
              }
              canvas.width = w;
              canvas.height = h;
              const ctx = canvas.getContext("2d");
              ctx.drawImage(img, 0, 0, w, h);
              const dataUrl = canvas.toDataURL("image/jpeg", quality);
              clearTimeout(timer);
              finish(dataUrl);
            } catch (canvasErr) {
              clearTimeout(timer);
              finish("");
            }
          };
          img.onerror = () => {
            clearTimeout(timer);
            finish("");
          };
          img.src = ev.target.result;
        };
        reader.onerror = () => {
          clearTimeout(timer);
          finish("");
        };
        reader.readAsDataURL(file);
      } catch (err) {
        clearTimeout(timer);
        finish("");
      }
    });
  }

  function switchView(viewId) {
    document.querySelectorAll(".view").forEach((v) => {
      v.hidden = v.id !== viewId;
    });
  }

  function setActiveBottomNav(target) {
    document.querySelectorAll(".bottom-nav-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.navTarget === target);
    });
  }

  function updateHeaderRoleUI() {
    const badge = document.getElementById("headerRoleBadge");
    const lockRep = document.getElementById("navLockReports");
    const lockMan = document.getElementById("navLockManage");
    if (isAdminUnlocked) {
      badge.innerHTML = '<i class="fa-solid fa-crown"></i> ผู้ดูแลระบบ';
      lockRep.hidden = true;
      lockMan.hidden = true;
    } else {
      badge.innerHTML = '<i class="fa-solid fa-user"></i> ผู้ประเมินหน้างาน';
      lockRep.hidden = false;
      lockMan.hidden = false;
    }
  }

  // Helper to resolve current synced staff object for an evaluation
  function getSyncedStaffForEval(ev) {
    if (ev.staffId) {
      const stf = AppStore.getStaffById(ev.staffId);
      if (stf) return stf;
    }
    const loc = AppStore.getLocationById(ev.locationId);
    if (loc && loc.staffId) {
      const stf = AppStore.getStaffById(loc.staffId);
      if (stf) return stf;
    }
    return null;
  }

  // ==========================================
  // VIEW 1: SPOT PICKER
  // ==========================================
  function renderSpotPicker() {
    const state = AppStore.getState();
    const searchVal = (document.getElementById("spotSearchInput").value || "").trim().toLowerCase();

    const zones = ["ALL", ...new Set(state.locations.map((l) => l.zone))];
    const chipsWrap = document.getElementById("spotZoneFilterChips");
    chipsWrap.innerHTML = zones
      .map((z) => {
        const label = z === "ALL" ? "ทุกพื้นที่" : z;
        const active = currentZoneFilter === z ? "active" : "";
        return `<button type="button" class="zone-chip ${active}" data-zone="${z}">${label}</button>`;
      })
      .join("");

    chipsWrap.querySelectorAll(".zone-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        currentZoneFilter = btn.dataset.zone;
        renderSpotPicker();
      });
    });

    const filtered = state.locations.filter((loc) => {
      if (currentZoneFilter !== "ALL" && loc.zone !== currentZoneFilter) return false;
      if (!searchVal) return true;
      const staff = AppStore.getEffectiveStaffForLocation(loc.id, todayAttendanceKey()).staff;
      const staffName = staff ? staff.name.toLowerCase() : "";
      return (
        loc.name.toLowerCase().includes(searchVal) ||
        loc.zone.toLowerCase().includes(searchVal) ||
        loc.code.toLowerCase().includes(searchVal) ||
        staffName.includes(searchVal)
      );
    });

    const grid = document.getElementById("spotPickerGrid");
    if (!filtered.length) {
      grid.innerHTML = `<div class="filter-panel" style="text-align:center;color:#64748b;">ไม่พบจุดพื้นที่ที่ค้นหา</div>`;
      return;
    }

    grid.innerHTML = filtered
      .map((loc) => {
        const assignment = AppStore.getEffectiveStaffForLocation(loc.id, todayAttendanceKey());
        const staff = assignment.staff;
        const form = AppStore.getFormById(loc.formId);
        const avatarHtml =
          staff && staff.photo
            ? `<img src="${staff.photo}" alt="${staff.name}" class="spot-staff-avatar">`
            : `<div class="spot-staff-placeholder"><i class="fa-solid fa-user-nurse"></i></div>`;

        return `
          <div class="spot-card" data-loc-id="${loc.id}">
            <div>
              <div class="spot-card-top">
                <span class="spot-code-pill">${loc.code}</span>
                <span class="spot-zone-tag">${loc.building ? loc.building + " · " : ""}${loc.zone}</span>
              </div>
              <h3>${loc.name}</h3>
              <div style="font-size:12px;color:#64748b;margin-top:4px;">
                <i class="fa-solid fa-list-check"></i> ${form ? form.title : "แบบประเมินทั่วไป"}
              </div>
            </div>
            <div class="spot-staff-row">
              ${avatarHtml}
              <div style="min-width:0;">
                <div style="font-size:13px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                  ${staff ? staff.name : "ยังไม่ระบุแม่บ้าน"}
                </div>
                <div style="font-size:11.5px;color:#0f766e;">${assignment.isReplacement && assignment.originalStaff ? `ปฏิบัติหน้าที่แทน ${assignment.originalStaff.name}` : "กดเพื่อเริ่มประเมินจุดนี้ →"}</div>
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    grid.querySelectorAll(".spot-card").forEach((card) => {
      card.addEventListener("click", () => {
        openEvaluateForLocation(card.dataset.locId, !isQrGuestMode);
      });
    });
  }

  // ==========================================
  // VIEW 2: EVALUATE LOCATION (1 -> 4 + MOTION)
  // ==========================================
  function openEvaluateForLocation(locationId, showBackBtn) {
    const loc = AppStore.getLocationById(locationId);
    if (!loc) return;
    const form = AppStore.getFormById(loc.formId) || AppStore.getState().forms[0];
    const assignment = AppStore.getEffectiveStaffForLocation(loc.id, todayAttendanceKey());
    const staff = assignment.staff;

    currentEvalLocationId = loc.id;
    currentAnswers = {};
    currentEvalPhotoData = "";

    document.getElementById("backToPickerBar").hidden = !showBackBtn;
    document.getElementById("evalLocCode").textContent = loc.code;
    document.getElementById("evalLocName").textContent = loc.name;
    document.getElementById("evalLocZone").textContent =
      "โซนพื้นที่: " + (loc.building ? loc.building + " · " : "") + loc.zone;
    document.getElementById("evalStaffName").textContent = staff ? staff.name : "ไม่ระบุผู้รับผิดชอบ";
    const replacementNotice = document.getElementById("evalReplacementNotice");
    replacementNotice.hidden = !assignment.isReplacement || !assignment.originalStaff;
    replacementNotice.textContent = assignment.isReplacement && assignment.originalStaff ? ` · ปฏิบัติหน้าที่แทน ${assignment.originalStaff.name}` : "";

    const avatarEl = document.getElementById("evalStaffAvatar");
    if (staff && staff.photo) {
      avatarEl.src = staff.photo;
      avatarEl.hidden = false;
    } else {
      avatarEl.hidden = true;
    }

    document.getElementById("evalTimestamp").textContent = formatThaiDateTime(new Date().toISOString());
    document.getElementById("evalFormTitle").textContent = "แบบประเมิน: " + (form ? form.title : "-");
    document.getElementById("evalComment").value = "";
    document.getElementById("evalPhotoPreviewWrap").hidden = true;
    document.getElementById("evalValidationMsg").hidden = true;

    renderDynamicQuestions(form);
    updateEvalProgress(form.questions.length);

    switchView("evaluateView");
    setActiveBottomNav("evaluate");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderDynamicQuestions(form) {
    const container = document.getElementById("dynamicQuestionsContainer");
    container.innerHTML = form.questions
      .map((qText, idx) => {
        // เรียงปุ่ม 1 (ซ้าย: ควรปรับปรุง) -> 4 (ขวา: ดีมาก)
        const buttonsHtml = SCORE_OPTIONS.map(
          (opt) => `
            <button type="button" class="rating-btn" data-q-index="${idx}" data-score="${opt.score}">
              <span class="r-emoji">${opt.emoji}</span>
              <span class="r-num">${opt.score}</span>
              <span class="r-label">${opt.label}</span>
            </button>
          `
        ).join("");

        return `
          <div class="question-card" id="qCard-${idx}">
            <div class="q-header">
              <div class="q-title"><span class="q-num-badge">ข้อ ${idx + 1}</span>${qText}</div>
              <span class="q-selected-pill" id="qSelectedPill-${idx}" hidden></span>
            </div>
            <div class="rating-options-grid">
              ${buttonsHtml}
            </div>
          </div>
        `;
      })
      .join("");

    container.querySelectorAll(".rating-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        const qIdx = Number(btn.dataset.qIndex);
        const score = Number(btn.dataset.score);

        // Create ripple motion effect
        const rect = btn.getBoundingClientRect();
        const ripple = document.createElement("span");
        const size = Math.max(rect.width, rect.height);
        ripple.style.width = ripple.style.height = size + "px";
        ripple.style.left = (e.clientX - rect.left - size / 2) + "px";
        ripple.style.top = (e.clientY - rect.top - size / 2) + "px";
        ripple.className = "btn-ripple-wave";
        btn.appendChild(ripple);
        setTimeout(() => ripple.remove(), 580);

        currentAnswers[qIdx] = score;

        const card = document.getElementById(`qCard-${qIdx}`);
        card.classList.add("answered");
        card.classList.remove("card-pulse");
        void card.offsetWidth;
        card.classList.add("card-pulse");

        card.querySelectorAll(".rating-btn").forEach((b) => {
          b.classList.toggle("selected", Number(b.dataset.score) === score);
        });

        const meta = getScoreMeta(score);
        const pill = document.getElementById(`qSelectedPill-${qIdx}`);
        pill.textContent = `${score} · ${meta.label}`;
        pill.style.background = meta.badgeBg;
        pill.style.color = meta.badgeColor;
        pill.hidden = false;

        updateEvalProgress(form.questions.length);
        document.getElementById("evalValidationMsg").hidden = true;
      });
    });
  }

  function updateEvalProgress(totalQuestions) {
    const answeredCount = Object.keys(currentAnswers).length;
    const pct = totalQuestions > 0 ? Math.round((answeredCount / totalQuestions) * 100) : 0;
    document.getElementById("evalProgressText").textContent = `ประเมินแล้ว: ${answeredCount} / ${totalQuestions} ข้อ`;
    document.getElementById("evalProgressFill").style.width = pct + "%";
  }

  // ==========================================
  // VIEW 5: REPORTS & INSPECT ISSUES + CONFIRMATION DIALOG
  // ==========================================
  function getUnresolvedEvaluations() {
    return AppStore.getState().evaluations.filter((ev) => !ev.resolved);
  }

  function updateNeedsFixBanner() {
    const unresolved = getUnresolvedEvaluations();
    const count = unresolved.length;
    const banner = document.getElementById("needsFixAlertBanner");
    const badge = document.getElementById("needsFixCountBadge");
    const title = document.getElementById("needsFixTitle");
    const sub = document.getElementById("needsFixSub");
    const navDot = document.getElementById("navReportAlertDot");

    badge.textContent = count;
    if (count > 0) {
      banner.classList.remove("all-clear");
      title.textContent = `มีพื้นที่ต้องการปรับปรุงด่วน ${count} รายการ`;
      sub.textContent = "กดปุ่มตรวจสอบเพื่อดูรายละเอียดและยืนยันการแก้ไขเรียบร้อย";
      navDot.textContent = count;
      navDot.hidden = false;
    } else {
      banner.classList.add("all-clear");
      title.textContent = "ไม่พบจุดค้างแก้ไข · ทุกพื้นที่ผ่านเกณฑ์เรียบร้อย";
      sub.textContent = "ไม่มีรายการแจ้งเตือนเร่งด่วนค้างในระบบ";
      navDot.hidden = true;
    }
  }

  function populateReportFilterDropdowns() {
    const state = AppStore.getState();
    const locSel = document.getElementById("repFilterLocation");
    const stfSel = document.getElementById("repFilterStaff");
    const curLoc = locSel.value;
    const curStf = stfSel.value;

    locSel.innerHTML =
      `<option value="">ทุกพื้นที่</option>` +
      state.locations.map((l) => `<option value="${l.id}">${l.code} · ${l.name}</option>`).join("");
    stfSel.innerHTML =
      `<option value="">ทุกคน / ทุกจุด</option>` +
      state.staff.map((s) => `<option value="${s.id}">${s.name}</option>`).join("");

    locSel.value = curLoc;
    stfSel.value = curStf;
  }

  function getFilteredEvaluations() {
    const state = AppStore.getState();
    const locId = document.getElementById("repFilterLocation").value;
    const staffId = document.getElementById("repFilterStaff").value;
    const keyword = (document.getElementById("repKeywordSearch").value || "").trim().toLowerCase();

    const exactDay = document.getElementById("repFilterExactDay").value;
    const monthVal = document.getElementById("repFilterMonth").value;
    const dateFrom = document.getElementById("repFilterDateFrom").value;
    const dateTo = document.getElementById("repFilterDateTo").value;
    const timeFrom = document.getElementById("repFilterTimeFrom").value;
    const timeTo = document.getElementById("repFilterTimeTo").value;

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfYesterday = new Date(startOfToday.getTime() - 86400000);
    const sevenDaysAgo = new Date(startOfToday.getTime() - 6 * 86400000);

    return state.evaluations.filter((ev) => {
      const d = new Date(ev.timestamp);
      const syncedStaff = getSyncedStaffForEval(ev);
      const effectiveStaffId = syncedStaff ? syncedStaff.id : ev.staffId;

      if (locId && ev.locationId !== locId) return false;
      if (staffId && effectiveStaffId !== staffId) return false;

      if (currentPeriodFilter === "today" && d < startOfToday) return false;
      if (currentPeriodFilter === "yesterday" && (d < startOfYesterday || d >= startOfToday)) return false;
      if (currentPeriodFilter === "7d" && d < sevenDaysAgo) return false;
      if (currentPeriodFilter === "thisMonth") {
        if (d.getMonth() !== now.getMonth() || d.getFullYear() !== now.getFullYear()) return false;
      }
      if (currentPeriodFilter === "custom") {
        const isoDate = d.toISOString().slice(0, 10);
        const isoMonth = d.toISOString().slice(0, 7);
        const hhmm = d.toTimeString().slice(0, 5);
        if (exactDay && isoDate !== exactDay) return false;
        if (monthVal && isoMonth !== monthVal) return false;
        if (dateFrom && isoDate < dateFrom) return false;
        if (dateTo && isoDate > dateTo) return false;
        if (timeFrom && hhmm < timeFrom) return false;
        if (timeTo && hhmm > timeTo) return false;
      }

      if (keyword) {
        const loc = AppStore.getLocationById(ev.locationId);
        const hay = [
          ev.id,
          ev.comment || "",
          loc ? loc.name : "",
          loc ? loc.zone : "",
          syncedStaff ? syncedStaff.name : ""
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(keyword)) return false;
      }
      return true;
    });
  }

  function renderReportsView() {
    updateNeedsFixBanner();
    populateReportFilterDropdowns();
    const list = getFilteredEvaluations();

    // KPIs
    const count = list.length;
    const avg = count ? (list.reduce((s, e) => s + Number(e.avgScore), 0) / count).toFixed(2) : "-";
    const excCount = list.filter((e) => Number(e.avgScore) >= 3.5).length;
    const excPct = count ? Math.round((excCount / count) * 100) + "%" : "0%";
    const unresolvedCount = getUnresolvedEvaluations().length;

    document.getElementById("kpiAvgScore").textContent = avg;
    document.getElementById("kpiTotalCount").textContent = `${count} ครั้ง`;
    document.getElementById("kpiExcellentPct").textContent = excPct;
    document.getElementById("kpiNeedsFixCount").textContent = `${unresolvedCount} จุด`;
    document.getElementById("activeFilterSummaryText").textContent = `พบข้อมูล ${count} รายการ`;

    renderChartsAndRanks(list);
    renderHistoryCards(list);
  }

  function renderChartsAndRanks(list) {
    const state = AppStore.getState();
    const byLoc = {};
    list.forEach((ev) => {
      if (!byLoc[ev.locationId]) byLoc[ev.locationId] = [];
      byLoc[ev.locationId].push(Number(ev.avgScore));
    });

    const locStats = state.locations
      .map((loc) => {
        const arr = byLoc[loc.id] || [];
        const avg = arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;
        return { loc, avg, count: arr.length };
      })
      .filter((item) => item.avg !== null);

    // Low areas chart (< 3.20)
    const lowItems = [...locStats].filter((i) => i.avg < 3.2).sort((a, b) => a.avg - b.avg);
    document.getElementById("lowChartBarCountBadge").textContent = `${lowItems.length} จุด`;

    const tagsEl = document.getElementById("lowAreasLegendTags");
    tagsEl.innerHTML = lowItems.length
      ? lowItems.map((i) => `<span class="low-tag-pill">${i.loc.name}: <strong>${i.avg.toFixed(2)}</strong></span>`).join("")
      : `<span style="font-size:12.5px;color:#15803d;"><i class="fa-solid fa-circle-check"></i> ทุกพื้นที่มีคะแนนเฉลี่ย ≥ 3.20</span>`;

    const ctxArea = document.getElementById("areaComparisonChart").getContext("2d");
    if (areaChartInstance) areaChartInstance.destroy();
    const chartSource = lowItems.length ? lowItems : [...locStats].sort((a, b) => a.avg - b.avg).slice(0, 5);

    areaChartInstance = new Chart(ctxArea, {
      type: "bar",
      data: {
        labels: chartSource.map((i) => i.loc.code),
        datasets: [
          {
            label: "คะแนนเฉลี่ย (เต็ม 4.00)",
            data: chartSource.map((i) => Number(i.avg.toFixed(2))),
            backgroundColor: chartSource.map((i) => (i.avg < 2.5 ? "#ef4444" : i.avg < 3.2 ? "#f59e0b" : "#10b981")),
            borderRadius: 8,
            maxBarThickness: 38
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: { y: { min: 0, max: 4 } },
        plugins: { legend: { display: false } }
      }
    });

    // Trend chart
    const dayMap = {};
    [...list].reverse().forEach((ev) => {
      const key = new Date(ev.timestamp).toLocaleDateString("th-TH", { day: "numeric", month: "short" });
      if (!dayMap[key]) dayMap[key] = [];
      dayMap[key].push(Number(ev.avgScore));
    });
    const trendLabels = Object.keys(dayMap);
    const trendValues = trendLabels.map((k) =>
      Number((dayMap[k].reduce((a, b) => a + b, 0) / dayMap[k].length).toFixed(2))
    );

    const ctxTrend = document.getElementById("trendLineChart").getContext("2d");
    if (trendChartInstance) trendChartInstance.destroy();
    trendChartInstance = new Chart(ctxTrend, {
      type: "line",
      data: {
        labels: trendLabels,
        datasets: [
          {
            label: "คะแนนเฉลี่ยรายวัน",
            data: trendValues,
            borderColor: "#0f766e",
            backgroundColor: "rgba(15, 118, 110, 0.14)",
            fill: true,
            tension: 0.35
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: { y: { min: 0, max: 4 } },
        plugins: { legend: { display: false } }
      }
    });

    // Lowest & Highest ranks
    const sortedAsc = [...locStats].sort((a, b) => a.avg - b.avg);
    const sortedDesc = [...locStats].sort((a, b) => b.avg - a.avg);

    document.getElementById("lowestAreasList").innerHTML = sortedAsc
      .slice(0, 3)
      .map((i) => `<div class="rank-item"><span>${i.loc.name}</span><strong class="text-danger">${i.avg.toFixed(2)}</strong></div>`)
      .join("") || `<div style="font-size:13px;color:#64748b;">ไม่มีข้อมูล</div>`;

    document.getElementById("highestAreasList").innerHTML = sortedDesc
      .slice(0, 3)
      .map((i) => `<div class="rank-item"><span>${i.loc.name}</span><strong class="text-green">${i.avg.toFixed(2)}</strong></div>`)
      .join("") || `<div style="font-size:13px;color:#64748b;">ไม่มีข้อมูล</div>`;
  }

  function renderHistoryCards(list) {
    const wrap = document.getElementById("historyCardsList");
    if (!list.length) {
      wrap.innerHTML = `<div style="text-align:center;padding:24px;color:#64748b;">ไม่พบประวัติการประเมินตามเงื่อนไขที่เลือก</div>`;
      return;
    }

    wrap.innerHTML = list
      .map((ev) => {
        const loc = AppStore.getLocationById(ev.locationId);
        const staff = getSyncedStaffForEval(ev);
        const rating = getRatingLabelByAvg(Number(ev.avgScore));
        const isSelected = selectedEvalIds.has(ev.id);

        const avatarMini =
          staff && staff.photo
            ? `<img src="${staff.photo}" alt="${staff.name}" class="history-mini-avatar">`
            : `<i class="fa-solid fa-user-nurse"></i>`;

        return `
          <article class="history-card ${isSelected ? "selected" : ""}" data-eval-id="${ev.id}">
            <div class="history-card-top">
              <div>
                <div style="font-size:12px;color:#0f766e;font-weight:600;">${ev.id} · ${loc ? loc.zone : "-"}</div>
                <strong style="font-size:15px;">${loc ? loc.name : "พื้นที่ไม่ระบุ"}</strong>
              </div>
              <span class="score-badge-pill ${rating.cls}">${Number(ev.avgScore).toFixed(2)} · ${rating.text}</span>
            </div>
            <div class="history-card-staff-row">
              ${avatarMini}
              <span>ผู้รับผิดชอบ: <strong>${staff ? staff.name : "ไม่ระบุ"}</strong></span>
              <span style="margin-left:auto;">${formatThaiDateTime(ev.timestamp)}</span>
            </div>
            ${ev.comment ? `<div style="margin-top:6px;font-size:12.5px;color:#475569;"><i class="fa-regular fa-comment"></i> ${ev.comment}</div>` : ""}
          </article>
        `;
      })
      .join("");

    wrap.querySelectorAll(".history-card").forEach((card) => {
      let pressTimer = null;
      const evalId = card.dataset.evalId;

      card.addEventListener("pointerdown", () => {
        pressTimer = setTimeout(() => {
          isMultiSelectMode = true;
          toggleSelectEval(evalId);
          updateMultiSelectUI();
          renderHistoryCards(getFilteredEvaluations());
        }, 520);
      });

      card.addEventListener("pointerup", () => clearTimeout(pressTimer));
      card.addEventListener("pointerleave", () => clearTimeout(pressTimer));

      card.addEventListener("click", () => {
        if (isMultiSelectMode) {
          toggleSelectEval(evalId);
          updateMultiSelectUI();
          renderHistoryCards(getFilteredEvaluations());
        } else {
          openEvalDetailModal(evalId);
        }
      });
    });
  }

  function toggleSelectEval(id) {
    if (selectedEvalIds.has(id)) selectedEvalIds.delete(id);
    else selectedEvalIds.add(id);
  }

  function updateMultiSelectUI() {
    const bar = document.getElementById("multiSelectActionBar");
    const toggleBtn = document.getElementById("toggleSelectModeBtn");
    bar.hidden = !isMultiSelectMode;
    toggleBtn.classList.toggle("active", isMultiSelectMode);
    document.getElementById("selectedCountLabel").textContent = `เลือกแล้ว ${selectedEvalIds.size} รายการ`;
    document.getElementById("exportSelectedBtnNum").textContent = selectedEvalIds.size;
    document.getElementById("exportSelectedExcelBtn").disabled = selectedEvalIds.size === 0;
  }

  // ==========================================
  // MODAL 5: EVALUATION DETAIL WITH SYNCED MAID FACE PHOTO
  // ==========================================
  function openEvalDetailModal(evalId) {
    const ev = AppStore.getState().evaluations.find((e) => e.id === evalId);
    if (!ev) return;
    const loc = AppStore.getLocationById(ev.locationId);
    const staff = getSyncedStaffForEval(ev);
    const rating = getRatingLabelByAvg(Number(ev.avgScore));

    document.getElementById("evalDetailTitle").textContent = `รายละเอียดผลประเมิน (${ev.id})`;

    const staffPhotoHtml =
      staff && staff.photo
        ? `<img src="${staff.photo}" alt="${staff.name}" class="detail-staff-photo">`
        : `<div class="detail-staff-photo-placeholder"><i class="fa-solid fa-user-nurse"></i></div>`;

    const answersHtml = ev.answers
      .map((a, idx) => {
        const meta = getScoreMeta(a.score);
        return `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px;background:#f8fafc;border-radius:10px;margin-bottom:8px;">
            <span style="font-size:13.5px;"><strong>ข้อ ${idx + 1}:</strong> ${a.question}</span>
            <span style="background:${meta.badgeBg};color:${meta.badgeColor};font-size:12px;font-weight:600;padding:3px 10px;border-radius:999px;white-space:nowrap;">
              ${a.score} · ${meta.label}
            </span>
          </div>
        `;
      })
      .join("");

    document.getElementById("evalDetailBody").innerHTML = `
      <!-- กล่องแสดงรูปใบหน้าแม่บ้านผู้รับผิดชอบจุดพื้นที่นี้ -->
      <div class="detail-staff-spotlight">
        ${staffPhotoHtml}
        <div style="min-width:0;flex:1;">
          <div style="font-size:11.5px;color:#0f766e;font-weight:600;">
            <i class="fa-solid fa-id-badge"></i> แม่บ้านผู้รับผิดชอบประจำจุด
          </div>
          <div style="font-size:16.5px;font-weight:700;color:#0f172a;margin-top:2px;">
            ${staff ? staff.name : "ยังไม่ได้ระบุแม่บ้าน"}
          </div>
          <div style="font-size:12.5px;color:#475569;">
            ${staff && staff.note ? staff.note : "ดูแลความสะอาดพื้นที่นี้"}
          </div>
        </div>
      </div>
      ${ev.replacementForStaffName ? `<div class="replacement-eval-notice"><strong><i class="fa-solid fa-people-arrows-left-right"></i> ปฏิบัติหน้าที่แทน</strong><span>ผู้ปฏิบัติงาน: ${staff ? staff.name : "-"}</span><span>ทำหน้าที่แทน: ${ev.replacementForStaffName}</span></div>` : ""}

      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:12px;margin-bottom:14px;font-size:13.5px;">
        <div style="margin-bottom:4px;"><strong>จุดพื้นที่:</strong> ${loc ? `${loc.code} · ${loc.name} (${loc.zone})` : "-"}</div>
        <div style="margin-bottom:4px;"><strong>วันที่และเวลาประเมิน:</strong> ${formatThaiDateTime(ev.timestamp)}</div>
        <div style="display:flex;align-items:center;gap:8px;margin-top:6px;">
          <strong>คะแนนเฉลี่ย:</strong>
          <span class="score-badge-pill ${rating.cls}">${Number(ev.avgScore).toFixed(2)} / 4.00 (${rating.text})</span>
          <span style="font-size:12px;padding:3px 9px;border-radius:999px;background:${ev.resolved ? "#dcfce7" : "#fee2e2"};color:${ev.resolved ? "#15803d" : "#b91c1c"};font-weight:600;">
            ${ev.resolved ? "สถานะ: ปกติ / แก้ไขแล้ว" : "สถานะ: รอปรับปรุง"}
          </span>
        </div>
      </div>

      <h4 style="margin:0 0 8px;font-size:14.5px;">คะแนนรายหัวข้อประเมิน</h4>
      ${answersHtml}

      ${
        ev.comment
          ? `<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:10px 12px;margin-top:10px;font-size:13px;">
               <strong><i class="fa-solid fa-comment-dots"></i> ข้อเสนอแนะ / หมายเหตุ:</strong> ${ev.comment}
             </div>`
          : ""
      }
      ${
        ev.photo
          ? `<div style="margin-top:12px;">
               <div style="font-size:13px;font-weight:600;margin-bottom:6px;">รูปภาพประกอบหน้างาน:</div>
               <img src="${ev.photo}" alt="รูปหน้างาน" style="width:100%;max-height:240px;object-fit:cover;border-radius:12px;">
             </div>`
          : ""
      }
    `;

    document.getElementById("evalDetailModal").hidden = false;
  }

  // ==========================================
  // MODAL 6 & 7: INSPECT ISSUES + DOUBLE CONFIRMATION DIALOG
  // ==========================================
  function openInspectIssuesModal() {
    const unresolved = getUnresolvedEvaluations();
    const body = document.getElementById("inspectIssuesBody");

    if (!unresolved.length) {
      body.innerHTML = `
        <div style="text-align:center;padding:28px 16px;">
          <div style="font-size:42px;color:#16a34a;margin-bottom:8px;"><i class="fa-solid fa-circle-check"></i></div>
          <h4 style="margin:0 0 6px;">ทุกพื้นที่ได้รับการแก้ไขเรียบร้อยแล้ว</h4>
          <p style="margin:0;font-size:13.5px;color:#64748b;">ไม่มีรายการค้างปรับปรุงในขณะนี้</p>
        </div>
      `;
    } else {
      body.innerHTML = unresolved
        .map((ev) => {
          const loc = AppStore.getLocationById(ev.locationId);
          const staff = getSyncedStaffForEval(ev);
          const lowQuestions = ev.answers.filter((a) => Number(a.score) <= 2);

          const avatarHtml =
            staff && staff.photo
              ? `<img src="${staff.photo}" alt="${staff.name}" class="history-mini-avatar">`
              : `<i class="fa-solid fa-user-nurse"></i>`;

          return `
            <div style="border:1.5px solid #fecaca;background:#fffafa;border-radius:14px;padding:14px;margin-bottom:12px;">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                <div>
                  <span style="font-size:11.5px;font-weight:600;color:#dc2626;">${ev.id} · ${formatThaiDateTime(ev.timestamp)}</span>
                  <h4 style="margin:2px 0;font-size:15.5px;">${loc ? loc.name : "พื้นที่ไม่ระบุ"}</h4>
                </div>
                <span class="score-badge-pill score-poor">${Number(ev.avgScore).toFixed(2)} คะแนน</span>
              </div>

              <div style="display:flex;align-items:center;gap:8px;margin:8px 0;font-size:13px;">
                ${avatarHtml}
                <span>ผู้รับผิดชอบ: <strong>${staff ? staff.name : "ไม่ระบุ"}</strong></span>
              </div>
              ${ev.replacementForStaffName ? `<div class="replacement-eval-notice compact"><strong>ปฏิบัติหน้าที่แทน ${ev.replacementForStaffName}</strong><span>ผู้รับผิดชอบผลประเมิน: ${staff ? staff.name : "-"}</span></div>` : ""}

              ${
                lowQuestions.length
                  ? `<div style="font-size:12.5px;color:#991b1b;background:#fee2e2;padding:8px 10px;border-radius:8px;margin-bottom:8px;">
                       <strong>หัวข้อที่ต้องปรับปรุง:</strong>
                       <ul style="margin:4px 0 0 18px;padding:0;">
                         ${lowQuestions.map((q) => `<li>${q.question} (${q.score} คะแนน)</li>`).join("")}
                       </ul>
                     </div>`
                  : ""
              }

              ${ev.comment ? `<div style="font-size:12.5px;color:#475569;margin-bottom:10px;">หมายเหตุ: ${ev.comment}</div>` : ""}

              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button type="button" class="btn-secondary btn-full trigger-issue-detail-btn" data-eval-id="${ev.id}">
                  <i class="fa-solid fa-circle-info"></i> ดูรายละเอียด
                </button>
                <button type="button" class="btn-confirm-green btn-full trigger-confirm-resolve-btn" data-eval-id="${ev.id}">
                  <i class="fa-solid fa-check"></i> แก้ไขเรียบร้อย
                </button>
              </div>
            </div>
          `;
        })
        .join("");

      body.querySelectorAll(".trigger-issue-detail-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          // ใช้หน้ารายละเอียดผลประเมินเดิม ซึ่งแสดงทั้งหมายเหตุและรูปภาพหน้างาน
          document.getElementById("inspectIssuesModal").hidden = true;
          openEvalDetailModal(btn.dataset.evalId);
        });
      });

      body.querySelectorAll(".trigger-confirm-resolve-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          openConfirmResolveDialog(btn.dataset.evalId);
        });
      });
    }

    document.getElementById("inspectIssuesModal").hidden = false;
  }

  function openConfirmResolveDialog(evalId) {
    const ev = AppStore.getState().evaluations.find((e) => e.id === evalId);
    if (!ev) return;
    const loc = AppStore.getLocationById(ev.locationId);
    const staff = getSyncedStaffForEval(ev);

    pendingResolveEvalId = evalId;
    document.getElementById("confirmResolveSummary").innerHTML = `
      <div><strong>รหัสรายการ:</strong> ${ev.id}</div>
      <div><strong>พื้นที่:</strong> ${loc ? loc.name : "-"}</div>
      <div><strong>ผู้รับผิดชอบ:</strong> ${staff ? staff.name : "-"}</div>
    `;
    document.getElementById("confirmResolveModal").hidden = false;
  }

  // ==========================================
  // VIEW 6: ADMIN MANAGE (LOCATIONS / FORMS / STAFF WITH PHOTO UPLOAD)
  // ==========================================
  function renderManageView() {
    renderAdminLocations();
    renderAdminForms();
    renderAdminStaff();
  }

  function renderAdminLocations() {
    const state = AppStore.getState();
    const wrap = document.getElementById("adminLocationsList");
    wrap.innerHTML = state.locations
      .map((loc) => {
        const staff = AppStore.getStaffById(loc.staffId);
        const form = AppStore.getFormById(loc.formId);
        return `
          <div class="admin-item-card">
            <div style="min-width:0;">
              <span class="spot-code-pill">${loc.code} · ${loc.building ? loc.building + " · " : ""}${loc.zone}</span>
              <h4 style="margin:4px 0 2px;font-size:15px;">${loc.name}</h4>
              <div style="font-size:12.5px;color:#64748b;">
                แม่บ้าน: <strong>${staff ? staff.name : "-"}</strong> · แบบประเมิน: ${form ? form.title : "-"}
              </div>
            </div>
            <div class="admin-item-actions">
              <button type="button" class="btn-outline-sm btn-qr-loc" data-id="${loc.id}"><i class="fa-solid fa-qrcode"></i> QR</button>
              <button type="button" class="btn-outline-sm btn-edit-loc" data-id="${loc.id}"><i class="fa-solid fa-pen"></i></button>
              <button type="button" class="btn-danger-sm btn-del-loc" data-id="${loc.id}"><i class="fa-solid fa-trash"></i></button>
            </div>
          </div>
        `;
      })
      .join("");

    wrap.querySelectorAll(".btn-qr-loc").forEach((b) =>
      b.addEventListener("click", () => openQrPreviewModal(b.dataset.id))
    );
    wrap.querySelectorAll(".btn-edit-loc").forEach((b) =>
      b.addEventListener("click", () => openLocationModal(b.dataset.id))
    );
    wrap.querySelectorAll(".btn-del-loc").forEach((b) =>
      b.addEventListener("click", () => {
        if (confirm("ยืนยันลบจุดสแกนนี้ใช่หรือไม่?")) {
          AppStore.deleteLocation(b.dataset.id);
          renderManageView();
          renderSpotPicker();
          showToast("ลบจุดสแกนเรียบร้อย");
        }
      })
    );
  }

  function renderAdminForms() {
    const state = AppStore.getState();
    const wrap = document.getElementById("adminFormsList");
    wrap.innerHTML = state.forms
      .map(
        (f) => `
        <div class="admin-item-card">
          <div>
            <h4 style="margin:0 0 2px;font-size:15px;">${f.title}</h4>
            <div style="font-size:12.5px;color:#64748b;">${f.desc || "-"} (${f.questions.length} ข้อคำถาม)</div>
          </div>
          <div class="admin-item-actions">
            <button type="button" class="btn-outline-sm btn-edit-frm" data-id="${f.id}"><i class="fa-solid fa-pen"></i> แก้ไข</button>
            <button type="button" class="btn-danger-sm btn-del-frm" data-id="${f.id}"><i class="fa-solid fa-trash"></i></button>
          </div>
        </div>
      `
      )
      .join("");

    wrap.querySelectorAll(".btn-edit-frm").forEach((b) =>
      b.addEventListener("click", () => openFormBuilderModal(b.dataset.id))
    );
    wrap.querySelectorAll(".btn-del-frm").forEach((b) =>
      b.addEventListener("click", () => {
        if (AppStore.getState().forms.length <= 1) {
          showToast("ต้องมีชุดแบบประเมินอย่างน้อย 1 ชุด");
          return;
        }
        if (confirm("ยืนยันลบชุดแบบประเมินนี้?")) {
          AppStore.deleteForm(b.dataset.id);
          renderManageView();
          showToast("ลบชุดแบบประเมินแล้ว");
        }
      })
    );
  }

  function renderAdminStaff() {
    const state = AppStore.getState();
    const wrap = document.getElementById("adminStaffList");
    wrap.innerHTML = state.staff
      .map((s) => {
        const avatarHtml = s.photo
          ? `<img src="${s.photo}" alt="${s.name}" class="admin-staff-avatar">`
          : `<div class="admin-staff-avatar-placeholder"><i class="fa-solid fa-user-nurse"></i></div>`;

        return `
          <div class="admin-item-card">
            <div class="admin-staff-card-left">
              ${avatarHtml}
              <div style="min-width:0;">
                <h4 style="margin:0 0 2px;font-size:15px;">${s.name}</h4>
                <div style="font-size:12.5px;color:#64748b;">${s.phone ? `โทร ${s.phone}` : "ไม่ระบุเบอร์โทร"} · ${s.responsibleArea || "ไม่ระบุพื้นที่รับผิดชอบ"}</div>
                ${s.note ? `<div style="font-size:12px;color:#94a3b8;">หมายเหตุ: ${s.note}</div>` : ""}
              </div>
            </div>
            <div class="admin-item-actions">
              <button type="button" class="btn-outline-sm btn-edit-stf" data-id="${s.id}"><i class="fa-solid fa-pen"></i> แก้ไข</button>
              <button type="button" class="btn-danger-sm btn-del-stf" data-id="${s.id}"><i class="fa-solid fa-trash"></i></button>
            </div>
          </div>
        `;
      })
      .join("");

    wrap.querySelectorAll(".btn-edit-stf").forEach((b) =>
      b.addEventListener("click", () => openStaffModal(b.dataset.id))
    );
    wrap.querySelectorAll(".btn-del-stf").forEach((b) =>
      b.addEventListener("click", () => {
        if (confirm("ยืนยันลบรายชื่อแม่บ้านท่านนี้?")) {
          AppStore.deleteStaff(b.dataset.id);
          renderManageView();
          renderSpotPicker();
          showToast("ลบข้อมูลแม่บ้านแล้ว");
        }
      })
    );
  }

  function openStaffModal(staffId) {
    const stf = staffId ? AppStore.getStaffById(staffId) : null;
    document.getElementById("staffModalTitle").textContent = stf ? "แก้ไขข้อมูลและรูปแม่บ้าน" : "เพิ่มข้อมูลแม่บ้าน";
    document.getElementById("staffEditId").value = stf ? stf.id : "";
    document.getElementById("staffNameInput").value = stf ? stf.name : "";
    document.getElementById("staffPhoneInput").value = stf ? (stf.phone || "") : "";
    document.getElementById("staffAreaInput").value = stf ? (stf.responsibleArea || "") : "";
    document.getElementById("staffNoteInput").value = stf ? (stf.note || "") : "";
    const attendanceBtn = document.getElementById("openStaffAttendanceBtn");
    attendanceBtn.hidden = !stf;
    attendanceBtn.dataset.staffId = stf ? stf.id : "";
    document.getElementById("staffPhotoInput").value = "";

    currentStaffPhotoData = stf && stf.photo ? stf.photo : "";
    updateStaffModalPhotoPreview(currentStaffPhotoData);

    document.getElementById("staffModal").hidden = false;
  }

  let attendanceStaffId = null;
  let attendanceMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  let attendanceSelectedDay = null;

  function dateKeyForAttendance(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  function openStaffAttendance(staffId) {
    const staff = AppStore.getStaffById(staffId);
    if (!staff) return;
    attendanceStaffId = staffId;
    attendanceMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    attendanceSelectedDay = null;
    document.getElementById("staffModal").hidden = true;
    document.getElementById("staffAttendanceTitle").textContent = `ปฏิทินการทำงาน · ${staff.name}`;
    document.getElementById("staffAttendanceModal").hidden = false;
    const replacementSelect = document.getElementById("attendanceReplacementSelect");
    replacementSelect.innerHTML = `<option value="">ไม่ระบุผู้ทำงานแทน</option>` + AppStore.getState().staff.filter(s => s.id !== staffId).map(s => `<option value="${s.id}">${s.name}</option>`).join("");
    renderStaffAttendance();
  }

  function renderStaffAttendance() {
    if (!attendanceStaffId) return;
    const year = attendanceMonth.getFullYear();
    const month = attendanceMonth.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const firstWeekday = new Date(year, month, 1).getDay();
    const monthLabel = attendanceMonth.toLocaleDateString("th-TH", { month: "long", year: "numeric" });
    document.getElementById("attendanceMonthLabel").textContent = monthLabel;
    let leave = 0, absent = 0;
    const todayKey = todayAttendanceKey();
    const today = new Date();
    const countedDays = year < today.getFullYear() || (year === today.getFullYear() && month < today.getMonth())
      ? daysInMonth
      : (year === today.getFullYear() && month === today.getMonth() ? today.getDate() : 0);
    const cells = [];
    ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"].forEach((d) => cells.push(`<div class="attendance-weekday">${d}</div>`));
    for (let i = 0; i < firstWeekday; i++) cells.push('<div class="attendance-empty"></div>');
    for (let day = 1; day <= daysInMonth; day++) {
      const date = new Date(year, month, day);
      const key = dateKeyForAttendance(date);
      const status = AppStore.getAttendance(attendanceStaffId, key);
      if (day <= countedDays && status === "leave") leave++;
      if (day <= countedDays && status === "absent") absent++;
      const selected = attendanceSelectedDay === key ? " selected" : "";
      const isToday = key === todayKey ? " today" : "";
      const record = AppStore.getAttendanceRecord(attendanceStaffId, key);
      const replacement = record.replacementStaffId ? AppStore.getStaffById(record.replacementStaffId) : null;
      const title = replacement ? `แทนโดย ${replacement.name}` : (key === todayKey ? "วันนี้" : "");
      cells.push(`<button type="button" class="attendance-day ${status}${selected}${isToday}" data-attendance-date="${key}" aria-label="${day} ${status}${title ? " · " + title : ""}" title="${title}">${day}${isToday ? '<span class="today-tag">วันนี้</span>' : ""}</button>`);
    }
    document.getElementById("attendanceCalendar").innerHTML = cells.join("");
    const present = Math.max(0, countedDays - leave - absent);
    document.getElementById("attendanceSummary").innerHTML = `
      <div class="attendance-stat present"><strong>${present}</strong><span>มาทำงาน</span></div>
      <div class="attendance-stat leave"><strong>${leave}</strong><span>วันลา</span></div>
      <div class="attendance-stat absent"><strong>${absent}</strong><span>ขาดงาน</span></div>`;
    document.querySelectorAll("[data-attendance-date]").forEach((btn) => btn.addEventListener("click", () => {
      attendanceSelectedDay = btn.dataset.attendanceDate;
      const [y, m, d] = attendanceSelectedDay.split("-").map(Number);
      document.getElementById("attendanceSelectedDate").textContent = new Date(y, m - 1, d).toLocaleDateString("th-TH", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
      const record = AppStore.getAttendanceRecord(attendanceStaffId, attendanceSelectedDay);
      document.getElementById("attendanceReplacementSelect").value = record.replacementStaffId || "";
      document.querySelectorAll("[data-attendance-status]").forEach((b) => b.classList.toggle("active", b.dataset.attendanceStatus === record.status));
      document.getElementById("attendanceEditor").classList.add("active");
      renderStaffAttendance();
    }));
    if (attendanceSelectedDay) {
      const [y, m, d] = attendanceSelectedDay.split("-").map(Number);
      document.getElementById("attendanceSelectedDate").textContent = new Date(y, m - 1, d).toLocaleDateString("th-TH", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
      document.getElementById("attendanceEditor").classList.add("active");
      const record = AppStore.getAttendanceRecord(attendanceStaffId, attendanceSelectedDay);
      document.getElementById("attendanceReplacementSelect").value = record.replacementStaffId || "";
      document.querySelectorAll("[data-attendance-status]").forEach((b) => b.classList.toggle("active", b.dataset.attendanceStatus === record.status));
      document.querySelector(".attendance-replacement-field").hidden = record.status === "present";
    } else {
      document.getElementById("attendanceReplacementSelect").value = "";
      document.querySelectorAll("[data-attendance-status]").forEach((b) => b.classList.remove("active"));
      document.querySelector(".attendance-replacement-field").hidden = true;
      document.getElementById("attendanceSelectedDate").textContent = "เลือกวันที่ต้องการแก้ไข";
      document.getElementById("attendanceEditor").classList.remove("active");
    }
  }

  function updateStaffModalPhotoPreview(photoSrc) {
    const img = document.getElementById("staffPhotoPreviewImg");
    const placeholder = document.getElementById("staffPhotoPlaceholder");
    const removeBtn = document.getElementById("removeStaffPhotoBtn");
    if (photoSrc) {
      img.src = photoSrc;
      img.hidden = false;
      placeholder.hidden = true;
      removeBtn.hidden = false;
    } else {
      img.src = "";
      img.hidden = true;
      placeholder.hidden = false;
      removeBtn.hidden = true;
    }
  }

  function openLocationModal(locId) {
    const state = AppStore.getState();
    const loc = locId ? AppStore.getLocationById(locId) : null;
    document.getElementById("locationModalTitle").textContent = loc ? "แก้ไขจุดสแกน QR" : "เพิ่มจุดสแกน QR ใหม่";
    document.getElementById("locEditId").value = loc ? loc.id : "";
    document.getElementById("locNameInput").value = loc ? loc.name : "";
    // แสดงรายการอาคารและโซนที่มีอยู่ พร้อมเปิดให้พิมพ์ชื่อใหม่ได้อิสระ
    const buildingInput = document.getElementById("locBuildingSelect");
    const buildingList = document.getElementById("buildingOptionsList");
    buildingList.innerHTML = "";
    [...new Set(state.buildings || [])].forEach((name) => {
      const option = document.createElement("option");
      option.value = name;
      buildingList.appendChild(option);
    });
    buildingInput.value = loc ? (loc.building || "") : "";

    const zoneInput = document.getElementById("locZoneInput");
    const zoneList = document.getElementById("zoneOptionsList");
    zoneList.innerHTML = "";
    [...new Set(state.zones || [])].forEach((name) => {
      const option = document.createElement("option");
      option.value = name;
      zoneList.appendChild(option);
    });
    zoneInput.value = loc ? (loc.zone || "") : "";

    const formSel = document.getElementById("locFormSelect");
    formSel.innerHTML = state.forms.map((f) => `<option value="${f.id}">${f.title}</option>`).join("");
    if (loc) formSel.value = loc.formId;

    const stfSel = document.getElementById("locStaffSelect");
    stfSel.innerHTML =
      `<option value="">-- ยังไม่ระบุแม่บ้าน --</option>` +
      state.staff.map((s) => `<option value="${s.id}">${s.name}</option>`).join("");
    if (loc) stfSel.value = loc.staffId || "";

    document.getElementById("locationModal").hidden = false;
  }

  function openFormBuilderModal(formId) {
    const frm = formId ? AppStore.getFormById(formId) : null;
    document.getElementById("formModalTitle").textContent = frm ? "แก้ไขชุดแบบประเมิน" : "สร้างชุดแบบประเมินใหม่";
    document.getElementById("formEditId").value = frm ? frm.id : "";
    document.getElementById("formTitleInput").value = frm ? frm.title : "";
    document.getElementById("formDescInput").value = frm ? frm.desc : "";

    const listWrap = document.getElementById("builderQuestionsList");
    listWrap.innerHTML = "";
    const questions = frm && frm.questions.length ? frm.questions : ["ความสะอาดเรียบร้อยโดยรวมของพื้นที่"];
    questions.forEach((q) => appendBuilderQuestionRow(q));
    document.getElementById("formBuilderModal").hidden = false;
  }

  function appendBuilderQuestionRow(val) {
    const listWrap = document.getElementById("builderQuestionsList");
    const row = document.createElement("div");
    row.className = "builder-q-row";
    row.innerHTML = `
      <input type="text" class="input-text builder-q-input" placeholder="ระบุข้อคำถามประเมิน..." value="${val || ""}" required>
      <button type="button" class="btn-danger-sm remove-q-row"><i class="fa-solid fa-xmark"></i></button>
    `;
    row.querySelector(".remove-q-row").addEventListener("click", () => {
      if (listWrap.children.length > 1) {
        row.remove();
        document.getElementById("builderQuestionCount").textContent = listWrap.children.length;
      }
    });
    listWrap.appendChild(row);
    document.getElementById("builderQuestionCount").textContent = listWrap.children.length;
  }

  function openQrPreviewModal(locId) {
    const loc = AppStore.getLocationById(locId);
    if (!loc) return;
    const baseUrl = window.location.href.split("?")[0];
    const scanUrl = `${baseUrl}?loc=${encodeURIComponent(loc.id)}`;
    document.getElementById("qrPreviewTitle").textContent = `QR Code · ${loc.code}`;
    document.getElementById("qrPreviewMeta").textContent = `${loc.name} (${loc.zone})`;
    document.getElementById("qrPreviewUrl").value = scanUrl;
    document.getElementById("qrPreviewImg").src = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(scanUrl)}`;
    document.getElementById("testScanNowBtn").dataset.locId = loc.id;
    document.getElementById("qrPreviewModal").hidden = false;
  }

  // ==========================================
  // EXCEL EXPORT
  // ==========================================
  function exportRecordsToExcel(records, fileName) {
    if (!records.length) {
      showToast("ไม่มีข้อมูลสำหรับส่งออก Excel");
      return;
    }
    const rows = records.map((ev, i) => {
      const loc = AppStore.getLocationById(ev.locationId);
      const staff = getSyncedStaffForEval(ev);
      const rating = getRatingLabelByAvg(Number(ev.avgScore));
      return {
        "ลำดับ": i + 1,
        "รหัสประเมิน": ev.id,
        "วันที่-เวลา": formatThaiDateTime(ev.timestamp),
        "รหัสจุด": loc ? loc.code : "-",
        "ชื่อพื้นที่": loc ? loc.name : "-",
        "โซน": loc ? loc.zone : "-",
        "แม่บ้านผู้รับผิดชอบ": staff ? staff.name : "ไม่ระบุ",
        "คะแนนเฉลี่ย": Number(ev.avgScore).toFixed(2),
        "ระดับผลประเมิน": rating.text,
        "สถานะการแก้ไข": ev.resolved ? "เรียบร้อย" : "รอปรับปรุง",
        "ข้อเสนอแนะ": ev.comment || "-"
      };
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "รายงานผลการประเมิน");
    XLSX.writeFile(wb, fileName);
    showToast(`ดาวน์โหลด ${fileName} เรียบร้อย`);
  }

  // ==========================================
  // INIT & EVENT BINDINGS
  // ==========================================
  document.addEventListener("DOMContentLoaded", () => {
    AppStore.load();

    // Check QR query param (?loc=loc-1 or ?loc=LOC-01)
    const params = new URLSearchParams(window.location.search);
    const rawQrLoc = (params.get("loc") || params.get("location") || params.get("spot") || "").trim();
    const matchedQrLoc = rawQrLoc
      ? AppStore.getState().locations.find(
          (l) => l.id.toLowerCase() === rawQrLoc.toLowerCase() || l.code.toLowerCase() === rawQrLoc.toLowerCase()
        )
      : null;
    if (matchedQrLoc) {
      isQrGuestMode = true;
      isAdminUnlocked = false;
      updateHeaderRoleUI();
      openEvaluateForLocation(matchedQrLoc.id, false);
    } else {
      updateHeaderRoleUI();
      updateNeedsFixBanner();
      renderSpotPicker();
      switchView("spotPickerView");
    }

    // Search spot
    document.getElementById("spotSearchInput").addEventListener("input", renderSpotPicker);

    // Back to picker
    document.getElementById("backToPickerBtn").addEventListener("click", () => {
      renderSpotPicker();
      switchView("spotPickerView");
    });

    // Evaluation photo attach
    document.getElementById("evalPhotoInput").addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const submitBtn = document.querySelector('#dynamicEvalForm button[type="submit"]');
      isCompressingEvalPhoto = true;
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> กำลังเตรียมรูปภาพ...';
      }
      try {
        const compressed = await compressImageFile(file, 640, 0.72);
        if (compressed) {
          currentEvalPhotoData = compressed;
          document.getElementById("evalPhotoPreviewImg").src = currentEvalPhotoData;
          document.getElementById("evalPhotoPreviewWrap").hidden = false;
        } else {
          currentEvalPhotoData = "";
          showToast("ไม่สามารถโหลดรูปภาพนี้ได้ สามารถส่งประเมินต่อได้ทันที");
        }
      } finally {
        isCompressingEvalPhoto = false;
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> ส่งผลการประเมิน';
        }
      }
    });

    document.getElementById("removeEvalPhotoBtn").addEventListener("click", () => {
      currentEvalPhotoData = "";
      document.getElementById("evalPhotoInput").value = "";
      document.getElementById("evalPhotoPreviewWrap").hidden = true;
    });

    // Submit evaluation (mobile-resilient, non-blocking, strict QR completion screen)
    document.getElementById("dynamicEvalForm").addEventListener("submit", (e) => {
      e.preventDefault();
      if (isCompressingEvalPhoto) {
        showToast("กำลังเตรียมรูปภาพ กรุณารอสักครู่...");
        return;
      }

      const state = AppStore.getState();
      const loc = AppStore.getLocationById(currentEvalLocationId) || state.locations[0];
      if (!loc) {
        showToast("ไม่พบข้อมูลจุดประเมิน");
        return;
      }
      const form = AppStore.getFormById(loc.formId) || state.forms[0];
      const questions = (form && Array.isArray(form.questions) && form.questions.length)
        ? form.questions
        : ["ความสะอาดเรียบร้อยโดยรวมของพื้นที่"];
      const totalQ = questions.length;

      if (Object.keys(currentAnswers).length < totalQ) {
        const msg = document.getElementById("evalValidationMsg");
        msg.innerHTML = `<i class="fa-solid fa-circle-exclamation"></i> กรุณาให้คะแนนให้ครบทุกข้อ (${Object.keys(currentAnswers).length}/${totalQ} ข้อ)`;
        msg.hidden = false;
        msg.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }

      const submitBtn = document.querySelector('#dynamicEvalForm button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;

      try {
        const answers = questions.map((qText, idx) => ({
          question: qText,
          score: Number(currentAnswers[idx]) || 4
        }));
        const avgScore = answers.reduce((s, a) => s + a.score, 0) / totalQ;

        const assignment = AppStore.getEffectiveStaffForLocation(loc.id, todayAttendanceKey());
        const savedRecord = AppStore.addEvaluation({
          locationId: loc.id,
          staffId: assignment.staff ? assignment.staff.id : "",
          originalStaffId: assignment.isReplacement && assignment.originalStaff ? assignment.originalStaff.id : "",
          replacementForStaffId: assignment.isReplacement && assignment.originalStaff ? assignment.originalStaff.id : "",
          replacementForStaffName: assignment.isReplacement && assignment.originalStaff ? assignment.originalStaff.name : "",
          attendanceStatusAtEvaluation: assignment.isReplacement ? assignment.status : "",
          formId: form ? form.id : "frm-general",
          avgScore,
          comment: (document.getElementById("evalComment").value || "").trim(),
          photo: currentEvalPhotoData || "",
          answers
        });

        const rating = getRatingLabelByAvg(savedRecord.avgScore);
        const staff = getSyncedStaffForEval(savedRecord);
        document.getElementById("successSummaryCard").innerHTML = `
          <div><strong>รหัสอ้างอิง:</strong> ${savedRecord.id}</div>
          <div><strong>จุดประเมิน:</strong> ${loc.name}</div>
          <div><strong>ผู้รับผิดชอบ:</strong> ${staff ? staff.name : "-"}</div>
          ${savedRecord.replacementForStaffName ? `<div class="replacement-eval-notice compact"><strong>ปฏิบัติหน้าที่แทน ${savedRecord.replacementForStaffName}</strong></div>` : ""}
          <div><strong>คะแนนเฉลี่ย:</strong> ${savedRecord.avgScore.toFixed(2)} / 4.00 (${rating.text})</div>
        `;

        const adminActionsEl = document.getElementById("successAdminActions");
        if (adminActionsEl) {
          if (isQrGuestMode) {
            adminActionsEl.hidden = true;
            adminActionsEl.style.display = "none";
          } else {
            adminActionsEl.hidden = false;
            adminActionsEl.style.display = "";
          }
        }

        try {
          updateNeedsFixBanner();
        } catch (bannerErr) {
          console.warn("Banner update skipped:", bannerErr);
        }

        switchView("successView");
        window.scrollTo(0, 0);
      } catch (err) {
        console.error("Submit error:", err);
        showToast("เกิดข้อผิดพลาดในการบันทึก กรุณาลองกดส่งอีกครั้ง");
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });

    document.getElementById("evalAnotherSpotBtn").addEventListener("click", () => {
      renderSpotPicker();
      switchView("spotPickerView");
    });

    document.getElementById("goToReportAfterEvalBtn").addEventListener("click", () => {
      setActiveBottomNav("reports");
      renderReportsView();
      switchView("reportsView");
    });

    // Bottom Nav
    document.querySelectorAll(".bottom-nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.navTarget;
        if (target === "evaluate") {
          setActiveBottomNav("evaluate");
          if (isQrGuestMode && currentEvalLocationId) {
            openEvaluateForLocation(currentEvalLocationId, false);
          } else {
            renderSpotPicker();
            switchView("spotPickerView");
          }
          return;
        }

        if (!isAdminUnlocked) {
          pendingAdminTarget = target;
          document.getElementById("adminPasscodeInput").value = "";
          document.getElementById("adminLoginError").hidden = true;
          switchView("adminLoginView");
          return;
        }

        setActiveBottomNav(target);
        if (target === "reports") {
          renderReportsView();
          switchView("reportsView");
        } else if (target === "manage") {
          renderManageView();
          switchView("manageView");
        }
      });
    });

    // Admin Login
    document.getElementById("adminLoginForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const pass = document.getElementById("adminPasscodeInput").value;
      if (pass === ADMIN_PASSCODE) {
        isAdminUnlocked = true;
        updateHeaderRoleUI();
        const dest = pendingAdminTarget || "reports";
        setActiveBottomNav(dest);
        if (dest === "reports") {
          renderReportsView();
          switchView("reportsView");
        } else {
          renderManageView();
          switchView("manageView");
        }
      } else {
        document.getElementById("adminLoginError").hidden = false;
      }
    });

    document.getElementById("cancelAdminLoginBtn").addEventListener("click", () => {
      setActiveBottomNav("evaluate");
      if (currentEvalLocationId) openEvaluateForLocation(currentEvalLocationId, !isQrGuestMode);
      else switchView("spotPickerView");
    });

    // Reports Filters
    document.querySelectorAll(".period-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        document.querySelectorAll(".period-chip").forEach((c) => c.classList.remove("active"));
        chip.classList.add("active");
        currentPeriodFilter = chip.dataset.period;
        document.getElementById("customDateRangeBox").hidden = currentPeriodFilter !== "custom";
        renderReportsView();
      });
    });

    ["repFilterLocation", "repFilterStaff", "repFilterExactDay", "repFilterMonth", "repFilterDateFrom", "repFilterDateTo", "repFilterTimeFrom", "repFilterTimeTo"].forEach((id) => {
      document.getElementById(id).addEventListener("change", renderReportsView);
    });

    document.getElementById("applyReportSearchBtn").addEventListener("click", renderReportsView);
    document.getElementById("resetReportFiltersBtn").addEventListener("click", () => {
      currentPeriodFilter = "all";
      document.querySelectorAll(".period-chip").forEach((c) => c.classList.toggle("active", c.dataset.period === "all"));
      document.getElementById("customDateRangeBox").hidden = true;
      ["repFilterLocation", "repFilterStaff", "repFilterExactDay", "repFilterMonth", "repFilterDateFrom", "repFilterDateTo", "repFilterTimeFrom", "repFilterTimeTo", "repKeywordSearch"].forEach((id) => {
        document.getElementById(id).value = "";
      });
      renderReportsView();
    });

    // Multi-select & Excel exports
    document.getElementById("toggleSelectModeBtn").addEventListener("click", () => {
      isMultiSelectMode = !isMultiSelectMode;
      if (!isMultiSelectMode) selectedEvalIds.clear();
      updateMultiSelectUI();
      renderHistoryCards(getFilteredEvaluations());
    });

    document.getElementById("selectAllHistoryBtn").addEventListener("click", () => {
      getFilteredEvaluations().forEach((ev) => selectedEvalIds.add(ev.id));
      updateMultiSelectUI();
      renderHistoryCards(getFilteredEvaluations());
    });

    document.getElementById("cancelSelectModeBtn").addEventListener("click", () => {
      isMultiSelectMode = false;
      selectedEvalIds.clear();
      updateMultiSelectUI();
      renderHistoryCards(getFilteredEvaluations());
    });

    document.getElementById("exportSelectedExcelBtn").addEventListener("click", () => {
      const chosen = AppStore.getState().evaluations.filter((ev) => selectedEvalIds.has(ev.id));
      exportRecordsToExcel(chosen, "maid_selected_evaluations.xlsx");
    });

    document.getElementById("exportTodayExcelBtn").addEventListener("click", () => {
      const now = new Date();
      const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const todayList = AppStore.getState().evaluations.filter((ev) => new Date(ev.timestamp) >= startToday);
      exportRecordsToExcel(todayList, "maid_today_evaluations.xlsx");
    });

    document.getElementById("exportMonthExcelBtn").addEventListener("click", () => {
      const now = new Date();
      const monthList = AppStore.getState().evaluations.filter((ev) => {
        const d = new Date(ev.timestamp);
        return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
      });
      exportRecordsToExcel(monthList, "maid_month_evaluations.xlsx");
    });

    document.getElementById("exportFilteredExcelBtn").addEventListener("click", () => {
      exportRecordsToExcel(getFilteredEvaluations(), "maid_filtered_evaluations.xlsx");
    });

    // Inspect Issues & Confirmation Modal
    document.getElementById("openInspectModalBtn").addEventListener("click", openInspectIssuesModal);
    document.getElementById("kpiDangerCardBtn").addEventListener("click", openInspectIssuesModal);

    document.getElementById("cancelConfirmResolveBtn").addEventListener("click", () => {
      pendingResolveEvalId = null;
      document.getElementById("confirmResolveModal").hidden = true;
    });

    document.getElementById("proceedConfirmResolveBtn").addEventListener("click", () => {
      if (!pendingResolveEvalId) return;
      AppStore.markEvaluationResolved(pendingResolveEvalId);
      pendingResolveEvalId = null;
      document.getElementById("confirmResolveModal").hidden = true;
      openInspectIssuesModal();
      renderReportsView();
      showToast("ยืนยันแก้ไขปัญหาเรียบร้อยแล้ว");
    });

    // Manage Tabs
    document.querySelectorAll(".seg-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        document.querySelectorAll(".seg-tab").forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        document.querySelectorAll(".admin-tab-panel").forEach((p) => {
          p.hidden = p.id !== tab.dataset.adminTab;
        });
      });
    });

    document.getElementById("openNewLocationModalBtn").addEventListener("click", () => openLocationModal(null));
    document.getElementById("resetSeedDataBtn").addEventListener("click", () => {
      if (confirm("ต้องการคืนค่าข้อมูลจำลองทั้งหมด (รวมรูปหน้าแม่บ้านเริ่มต้น) ใช่หรือไม่?")) {
        AppStore.resetToSeed();
        renderManageView();
        renderSpotPicker();
        updateNeedsFixBanner();
        showToast("คืนค่าข้อมูลจำลองเรียบร้อย");
      }
    });

    document.getElementById("locationForm").addEventListener("submit", (e) => {
      e.preventDefault();
      AppStore.saveLocation({
        id: document.getElementById("locEditId").value || null,
        name: document.getElementById("locNameInput").value.trim(),
        building: document.getElementById("locBuildingSelect").value.trim(),
        zone: document.getElementById("locZoneInput").value.trim(),
        formId: document.getElementById("locFormSelect").value,
        staffId: document.getElementById("locStaffSelect").value
      });
      document.getElementById("locationModal").hidden = true;
      renderManageView();
      renderSpotPicker();
      showToast("บันทึกจุดสแกนเรียบร้อย");
    });

    // Form Builder
    document.getElementById("openNewFormModalBtn").addEventListener("click", () => openFormBuilderModal(null));
    document.getElementById("addQuestionRowBtn").addEventListener("click", () => appendBuilderQuestionRow(""));
    document.getElementById("formBuilderForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const questions = [...document.querySelectorAll(".builder-q-input")]
        .map((inp) => inp.value.trim())
        .filter(Boolean);
      if (!questions.length) return;
      AppStore.saveForm({
        id: document.getElementById("formEditId").value || null,
        title: document.getElementById("formTitleInput").value.trim(),
        desc: document.getElementById("formDescInput").value.trim(),
        questions
      });
      document.getElementById("formBuilderModal").hidden = true;
      renderManageView();
      showToast("บันทึกชุดแบบประเมินเรียบร้อย");
    });

    // Staff Modal + Face Photo Upload
    document.getElementById("openNewStaffModalBtn").addEventListener("click", () => openStaffModal(null));

    document.getElementById("staffPhotoInput").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      currentStaffPhotoData = await compressImageFile(file, 360, 0.82);
      updateStaffModalPhotoPreview(currentStaffPhotoData);
    });

    document.getElementById("removeStaffPhotoBtn").addEventListener("click", () => {
      currentStaffPhotoData = "";
      document.getElementById("staffPhotoInput").value = "";
      updateStaffModalPhotoPreview("");
    });

    document.getElementById("staffForm").addEventListener("submit", (e) => {
      e.preventDefault();
      AppStore.saveStaff({
        id: document.getElementById("staffEditId").value || null,
        name: document.getElementById("staffNameInput").value.trim(),
        phone: document.getElementById("staffPhoneInput").value.trim(),
        responsibleArea: document.getElementById("staffAreaInput").value.trim(),
        note: document.getElementById("staffNoteInput").value.trim(),
        photo: currentStaffPhotoData
      });
      document.getElementById("staffModal").hidden = true;
      renderManageView();
      renderSpotPicker();
      if (!document.getElementById("reportsView").hidden) {
        renderReportsView();
      }
      showToast("บันทึกข้อมูลและรูปแม่บ้านเรียบร้อย (ซิงค์กับประวัติแล้ว)");
    });

    // Maid attendance calendar
    document.getElementById("openStaffAttendanceBtn").addEventListener("click", (e) => openStaffAttendance(e.currentTarget.dataset.staffId));
    document.getElementById("attendancePrevMonth").addEventListener("click", () => { attendanceMonth = new Date(attendanceMonth.getFullYear(), attendanceMonth.getMonth() - 1, 1); attendanceSelectedDay = null; renderStaffAttendance(); });
    document.getElementById("attendanceNextMonth").addEventListener("click", () => { attendanceMonth = new Date(attendanceMonth.getFullYear(), attendanceMonth.getMonth() + 1, 1); attendanceSelectedDay = null; renderStaffAttendance(); });
    document.querySelectorAll("[data-attendance-status]").forEach((btn) => btn.addEventListener("click", () => {
      if (!attendanceStaffId || !attendanceSelectedDay) { showToast("กรุณาเลือกวันที่ในปฏิทินก่อน"); return; }
      document.querySelectorAll("[data-attendance-status]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const replacementWrap = document.querySelector(".attendance-replacement-field");
      replacementWrap.hidden = btn.dataset.attendanceStatus === "present";
      if (btn.dataset.attendanceStatus === "present") document.getElementById("attendanceReplacementSelect").value = "";
    }));
    document.getElementById("saveAttendanceChangeBtn").addEventListener("click", () => {
      if (!attendanceStaffId || !attendanceSelectedDay) { showToast("กรุณาเลือกวันที่ในปฏิทินก่อน"); return; }
      const active = document.querySelector("[data-attendance-status].active");
      if (!active) { showToast("กรุณาเลือกสถานะการทำงาน"); return; }
      const status = active.dataset.attendanceStatus;
      const replacementId = status === "present" ? "" : document.getElementById("attendanceReplacementSelect").value;
      if (replacementId === attendanceStaffId) { showToast("ไม่สามารถเลือกแม่บ้านคนเดิมเป็นผู้ทำงานแทนได้"); return; }
      AppStore.setAttendance(attendanceStaffId, attendanceSelectedDay, status, replacementId);
      renderStaffAttendance();
      renderSpotPicker();
      renderManageView();
      if (!document.getElementById("reportsView").hidden) renderReportsView();
      showToast("ยืนยันบันทึกสถานะและผู้ทำงานแทนเรียบร้อย");
    });
    const replacementSelect = document.getElementById("attendanceReplacementSelect");
    replacementSelect.innerHTML = `<option value="">ไม่ระบุผู้ทำงานแทน</option>` + AppStore.getState().staff.filter(s => s.id !== attendanceStaffId).map(s => `<option value="${s.id}">${s.name}</option>`).join("");
    document.getElementById("backToStaffEditBtn").addEventListener("click", () => {
      document.getElementById("staffAttendanceModal").hidden = true;
      document.getElementById("staffModal").hidden = false;
    });

    // QR Modal
    document.getElementById("copyQrUrlBtn").addEventListener("click", () => {
      const inp = document.getElementById("qrPreviewUrl");
      inp.select();
      navigator.clipboard?.writeText(inp.value);
      showToast("คัดลอกลิงก์ QR Code แล้ว");
    });

    document.getElementById("testScanNowBtn").addEventListener("click", (e) => {
      const locId = e.currentTarget.dataset.locId;
      document.getElementById("qrPreviewModal").hidden = true;
      openEvaluateForLocation(locId, true);
    });

    // Close modals
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.getElementById(btn.dataset.closeModal).hidden = true;
      });
    });
  });
})();
