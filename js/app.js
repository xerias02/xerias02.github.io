(function () {
  const ADMIN_PASSCODE = "admin001";
  let isAdminUnlocked = true;
  let isQrGuestMode = false;
  let pendingAdminTarget = null;

  let currentEvalLocationId = null;
  let currentAnswers = {};
  let currentEvalPhotoData = "";
  let currentEvalPhotoDataList = [];
  let isCompressingEvalPhoto = false;
  let currentStaffPhotoData = "";
  let pendingResolveEvalId = null;
  let selectedLocationStaffIds = [];

  let currentZoneFilter = "ALL";
  let currentPeriodFilter = "thisMonth";
  let currentAreaPage = 1;
  let reportStaffScope = { type: "all", ids: [], label: "ทุกคน / ทุกทีม" };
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

  function openAdminConfirm(title, message, confirmText = "ยืนยัน", danger = false) {
    const modal = document.getElementById("adminActionModal");
    const icon = document.getElementById("adminActionIcon");
    const cancel = document.getElementById("adminActionCancel");
    const confirm = document.getElementById("adminActionConfirm");
    document.getElementById("adminActionTitle").textContent = title;
    document.getElementById("adminActionMessage").textContent = message;
    icon.innerHTML = danger ? '<i class="fa-solid fa-trash-can"></i>' : '<i class="fa-solid fa-circle-question"></i>';
    icon.className = `admin-action-icon ${danger ? "is-danger" : ""}`;
    confirm.textContent = confirmText;
    confirm.className = danger ? "btn-danger-sm admin-action-confirm-danger" : "btn-primary";
    cancel.hidden = false;
    modal.hidden = false;
    return new Promise((resolve) => {
      const finish = (value) => {
        modal.hidden = true;
        confirm.removeEventListener("click", yes);
        cancel.removeEventListener("click", no);
        resolve(value);
      };
      const yes = () => finish(true);
      const no = () => finish(false);
      confirm.addEventListener("click", yes);
      cancel.addEventListener("click", no);
    });
  }

  function showAdminResult(title, message, success = true) {
    const modal = document.getElementById("adminActionModal");
    const icon = document.getElementById("adminActionIcon");
    document.getElementById("adminActionTitle").textContent = title;
    document.getElementById("adminActionMessage").textContent = message;
    icon.innerHTML = success ? '<i class="fa-solid fa-check"></i>' : '<i class="fa-solid fa-circle-exclamation"></i>';
    icon.className = `admin-action-icon ${success ? "is-success" : "is-danger"}`;
    document.getElementById("adminActionCancel").hidden = true;
    const confirm = document.getElementById("adminActionConfirm");
    confirm.textContent = "ตกลง";
    confirm.className = "btn-primary";
    modal.hidden = false;
    const close = () => { modal.hidden = true; confirm.removeEventListener("click", close); };
    confirm.addEventListener("click", close);
  }

  function openZoneEditor(oldName = "") {
    const form = document.getElementById("zoneEditorForm");
    form.reset();
    document.getElementById("zoneEditorOldName").value = oldName;
    document.getElementById("zoneEditorTitle").textContent = oldName ? "แก้ไขชื่อประเภทพื้นที่" : "เพิ่มประเภทพื้นที่";
    document.getElementById("zoneEditorName").value = oldName;
    document.getElementById("zoneEditorModal").hidden = false;
    setTimeout(() => document.getElementById("zoneEditorName").focus(), 40);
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

  // Team helpers (รองรับทั้งทีมหลายคน, Team Snapshot ในประวัติ และข้อมูลเก่าแบบคนเดียว)
  function getTeamMembersForEval(ev) {
    const state = AppStore.getState();
    const deletedStaffIds = new Set((state.deletedStaffIds || []).map(String));
    const legacyDemoNames = new Set([
      "คุณสมศรี รักงาน", "คุณนภา สะอาดตา", "คุณมาลี ใจดี", "คุณวิไล เพียรทำ",
      "คุณอรทัย ไวงาน", "คุณดวงใจ ใส่ใจ", "คุณรัตนา เนี้ยบทุกจุด", "คุณกัญญา พร้อมลุย"
    ].map((name) => name.normalize("NFKC").trim()));

    if (Array.isArray(ev.teamSnapshot) && ev.teamSnapshot.length) {
      return ev.teamSnapshot.map((snap) => {
        if (!snap) return null;
        const snapId = String(snap.id || snap.staffId || snap.staff_id || snap.maidId || "");
        const snapName = String(snap.name || snap.staffName || snap.staff_name || snap.fullName || "").normalize("NFKC").trim();
        if ((snapId && deletedStaffIds.has(snapId)) || (!snapId && legacyDemoNames.has(snapName))) return null;
        const live = snapId ? AppStore.getStaffById(snapId) : null;
        if (snapId && !live && deletedStaffIds.has(snapId)) return null;
        return {
          id: snapId || (live && live.id) || "",
          name: live ? live.name : (snap.name || snap.staffName || snap.staff_name || snap.fullName || "ไม่ระบุ"),
          // A blank photo on the current staff record means the user removed it.
          // Do not fall back to the stale photo stored in the historical snapshot.
          photo: live ? (live.photo || "") : (snap.photo || snap.avatar || ""),
          note: live ? (live.note || "") : (snap.note || "")
        };
      }).filter(Boolean);
    }
    if (Array.isArray(ev.teamStaffIds) && ev.teamStaffIds.length) {
      return ev.teamStaffIds
        .filter((id) => !deletedStaffIds.has(String(id)))
        .map((id) => AppStore.getStaffById(id)).filter(Boolean);
    }
    if (ev.staffId && !deletedStaffIds.has(String(ev.staffId))) {
      const stf = AppStore.getStaffById(ev.staffId);
      if (stf) return [stf];
    }
    const loc = AppStore.getLocationById(ev.locationId);
    if (loc) {
      const info = AppStore.getLocationTeamInfo(loc.id);
      if (info.members.length) return info.members;
    }
    return [];
  }

  function formatTeamNames(members) {
    return members && members.length ? members.map((m) => m.name).join(", ") : "ไม่ระบุ";
  }

  function getLocationZoneLabel(loc, evaluation = null) {
    const candidates = [
      loc && loc.zone,
      loc && loc.zoneName,
      loc && loc.category,
      loc && loc.categoryName,
      loc && loc.areaType,
      evaluation && evaluation.zone,
      evaluation && evaluation.zoneName
    ];
    for (const value of candidates) {
      const label = String(value == null ? "" : value).normalize("NFKC").trim().replace(/\s+/g, " ");
      if (label) return label;
    }

    // Some older location records have the category stored as the location
    // name while the zone field is empty. Match only an exact active category.
    const locationName = String(loc && (loc.name || loc.title || loc.label) || "")
      .normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase();
    if (locationName) {
      const activeZones = (AppStore.getState().zones || []).filter(Boolean);
      const matchedZone = activeZones.find((zone) =>
        String(zone).normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase() === locationName
      );
      if (matchedZone) return String(matchedZone).normalize("NFKC").trim().replace(/\s+/g, " ");
    }
    return "-";
  }

  function renderTeamAvatarsHtml(members, maxShow = 4) {
    if (!members || !members.length) {
      return `<div class="spot-staff-placeholder"><i class="fa-solid fa-users"></i></div>`;
    }
    const shown = members.slice(0, maxShow);
    const extra = members.length - shown.length;
    const imgs = shown
      .map((m) =>
        m.photo
          ? `<img src="${m.photo}" alt="${m.name}" class="team-mini-avatar">`
          : `<span class="team-mini-avatar team-mini-placeholder"><i class="fa-solid fa-user-nurse"></i></span>`
      )
      .join("");
    return `<div class="team-avatar-stack">${imgs}${extra > 0 ? `<span class="team-more-badge">+${extra}</span>` : ""}</div>`;
  }

  function formatReplacementSummary(replacements) {
    if (!Array.isArray(replacements) || !replacements.length) return "";
    return replacements
      .map((r) => `${r.byStaffName} แทน ${r.forStaffName}`)
      .join(", ");
  }

  // ==========================================
  // VIEW 1: SPOT PICKER
  // ==========================================
  function normalizeZoneLabel(value) {
    return String(value == null ? "" : value).normalize("NFKC").trim().replace(/\s+/g, " ");
  }

  // Keep the category directory consistent with the locations actually shown
  // to users. Older Cloud snapshots can contain a location whose zone is not
  // present in state.zones; deriving the list from both sources prevents that
  // location (for example LOC-05) from disappearing from System Management.
  function getLiveZoneNames(state) {
    const names = [ ...(state.zones || []), ...(state.locations || []).map((loc) => loc && loc.zone) ];
    return [...new Map(names.map(normalizeZoneLabel).filter(Boolean).map((name) => [name.toLocaleLowerCase(), name])).values()]
      .sort((a, b) => a.localeCompare(b, "th"));
  }

  function renderSpotPicker() {
    const state = AppStore.getState();
    const searchVal = (document.getElementById("spotSearchInput").value || "").trim().toLowerCase();

    const liveZones = getLiveZoneNames(state);
    const zones = ["ALL", ...liveZones];
    if (currentZoneFilter !== "ALL" && !liveZones.includes(currentZoneFilter)) currentZoneFilter = "ALL";
  const chipsWrap = document.getElementById("spotZoneFilterChips");
  chipsWrap.innerHTML = zones
    .map((z) => {
      const label = z === "ALL" ? "ทุกประเภท" : `ประเภท: ${z}`;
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
      if (currentZoneFilter !== "ALL" && normalizeZoneLabel(loc.zone).toLocaleLowerCase() !== normalizeZoneLabel(currentZoneFilter).toLocaleLowerCase()) return false;
      if (!searchVal) return true;
      const teamInfo = AppStore.getLocationTeamInfo(loc.id, todayAttendanceKey());
      const memberNames = teamInfo.members.map((m) => m.name.toLowerCase()).join(" ");
      return (
        loc.name.toLowerCase().includes(searchVal) ||
        loc.zone.toLowerCase().includes(searchVal) ||
        (loc.building || "").toLowerCase().includes(searchVal) ||
        loc.code.toLowerCase().includes(searchVal) ||
        memberNames.includes(searchVal)
      );
    });

    const grid = document.getElementById("spotPickerGrid");
    if (!filtered.length) {
      grid.innerHTML = `<div class="filter-panel" style="text-align:center;color:#64748b;">ไม่พบจุดพื้นที่ที่ค้นหา</div>`;
      return;
    }

    grid.innerHTML = filtered
      .map((loc) => {
        const assignment = AppStore.getLocationTeamInfo(loc.id, todayAttendanceKey());
        const members = assignment.members;
        const form = AppStore.getFormById(loc.formId);
        const avatarHtml = renderTeamAvatarsHtml(members, 4);
        const repText = formatReplacementSummary(assignment.replacements);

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
              <div style="min-width:0;flex:1;">
                <div style="font-size:13px;font-weight:500;line-height:1.35;">
                  ${members.length ? `${members.length > 1 ? `ทีม (${members.length} คน): ` : ""}${formatTeamNames(members)}` : "ยังไม่ระบุแม่บ้าน"}
                </div>
                <div style="font-size:11.5px;color:#0f766e;">${repText ? `ปฏิบัติหน้าที่แทน: ${repText}` : "กดเพื่อเริ่มประเมินทีมจุดนี้ →"}</div>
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
    const assignment = AppStore.getLocationTeamInfo(loc.id, todayAttendanceKey());
    const members = assignment.members;

    currentEvalLocationId = loc.id;
    currentAnswers = {};
    currentEvalPhotoData = "";
    currentEvalPhotoDataList = [];
    document.getElementById("evalPhotoInput").value = "";
    // The old hidden camera file input was removed; camera capture now uses getUserMedia.

    document.getElementById("backToPickerBar").hidden = !showBackBtn;
    document.getElementById("evalLocCode").textContent = loc.code;
    document.getElementById("evalLocName").textContent = loc.name;
    document.getElementById("evalLocZone").textContent =
      "โซนพื้นที่: " + (loc.building ? loc.building + " · " : "") + loc.zone;

    const teamLabel = members.length
      ? `${members.length > 1 ? `ทีม (${members.length} คน): ` : ""}${formatTeamNames(members)}`
      : "ไม่ระบุผู้รับผิดชอบ";
    document.getElementById("evalStaffName").textContent = teamLabel;

    const repSummary = formatReplacementSummary(assignment.replacements);
    const replacementNotice = document.getElementById("evalReplacementNotice");
    replacementNotice.hidden = !repSummary;
    replacementNotice.textContent = repSummary ? ` · ปฏิบัติหน้าที่แทน (${repSummary})` : "";

    const avatarEl = document.getElementById("evalStaffAvatar");
    const firstWithPhoto = members.find((m) => m.photo);
    if (firstWithPhoto) {
      avatarEl.src = firstWithPhoto.photo;
      avatarEl.hidden = false;
    } else {
      avatarEl.hidden = true;
    }

    document.getElementById("evalTimestamp").textContent = formatThaiDateTime(new Date().toISOString());
    document.getElementById("evalFormTitle").textContent = "แบบประเมินทีม: " + (form ? form.title : "-");
    document.getElementById("evalComment").value = "";
    document.getElementById("evalPhotoPreviewWrap").hidden = true;
    document.getElementById("evalPhotoPreviewWrap").innerHTML = "";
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

  function updateNeedsFixBanner(sourceList) {
    const source = Array.isArray(sourceList) ? sourceList : AppStore.getState().evaluations;
    const unresolved = source.filter((ev) => !ev.resolved);
    const count = new Set(unresolved.map((ev) => String(ev.locationId || ev.location_id || ev.locationName || ev.location_name || ev.id))).size;
    const banner = document.getElementById("needsFixAlertBanner");
    const badge = document.getElementById("needsFixCountBadge");
    const title = document.getElementById("needsFixTitle");
    const sub = document.getElementById("needsFixSub");
    const navDot = document.getElementById("navReportAlertDot");
    if (!banner || !badge || !title || !sub || !navDot) return;
    badge.textContent = count;
    if (count > 0) {
      banner.classList.remove("all-clear");
      title.textContent = `มีรายการประเมินที่ต้องตรวจสอบ ${count} รายการ`;
      sub.textContent = "จำนวนนี้คำนวณจากตัวกรองรายงานที่เลือกอยู่";
    } else {
      banner.classList.add("all-clear");
      title.textContent = "ไม่พบรายการค้างแก้ไขตามตัวกรองนี้";
      sub.textContent = "ลองเปลี่ยนช่วงเวลาหรือล้างตัวกรองเพื่อดูภาพรวมทั้งหมด";
    }
    // จุดแจ้งเตือนบนเมนูยังคงเป็นยอดรวมทั้งระบบ ไม่ผูกกับตัวกรองรายงาน
    const globalCount = AppStore.getState().evaluations.filter((ev) => !ev.resolved).length;
    navDot.textContent = globalCount;
    navDot.hidden = globalCount === 0;
  }

  function populateReportFilterDropdowns() {
    const state = AppStore.getState();
    const locSel = document.getElementById("repFilterLocation");
    const curLoc = locSel.value;
    locSel.innerHTML = `<option value="">ทุกพื้นที่</option>` +
      state.locations.map((l) => `<option value="${l.id}">${l.code || ""} · ${l.name}</option>`).join("");
    locSel.value = curLoc;
    const summary = document.getElementById("reportStaffFilterSummary");
    if (summary) summary.textContent = reportStaffScope.label;
  }

  // รายงานใช้เขตเวลาไทยเสมอ เพื่อให้เปลี่ยนเดือนตรงกับเวลา 00:00 น. ประเทศไทย
  const REPORT_TIME_ZONE = "Asia/Bangkok";
  function getBangkokDateParts(date = new Date()) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: REPORT_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23"
    }).formatToParts(date);
    return Object.fromEntries(parts.filter((p) => p.type !== "literal").map((p) => [p.type, p.value]));
  }
  function getBangkokDateKey(date) {
    const p = getBangkokDateParts(date);
    return `${p.year}-${p.month}-${p.day}`;
  }
  function getBangkokMonthKey(date = new Date()) {
    const p = getBangkokDateParts(date);
    return `${p.year}-${p.month}`;
  }
  function getBangkokTimeKey(date) {
    const p = getBangkokDateParts(date);
    return `${p.hour}:${p.minute}`;
  }
  function addDaysToDateKey(dateKey, days) {
    const [year, month, day] = dateKey.split("-").map(Number);
    const d = new Date(Date.UTC(year, month - 1, day + days));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
  }
  let reportMonthRolloverTimer = null;
  function scheduleReportMonthRollover() {
    if (reportMonthRolloverTimer) clearTimeout(reportMonthRolloverTimer);
    const now = new Date();
    const p = getBangkokDateParts(now);
    const nextMonthStartUtc = Date.UTC(Number(p.year), Number(p.month), 1) - (7 * 60 * 60 * 1000);
    const delay = Math.max(1000, nextMonthStartUtc - now.getTime() + 1500);
    reportMonthRolloverTimer = setTimeout(() => {
      if (currentPeriodFilter === "thisMonth") renderReportsView();
      scheduleReportMonthRollover();
    }, Math.min(delay, 2147480000));
  }

  function normalizeStaffName(value) {
    return String(value || "").normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("th-TH");
  }

  function getEvaluationMemberIds(ev) {
    return getTeamMembersForEval(ev).map((m) => String(m.id || "")).filter(Boolean);
  }

  function getEvaluationMemberNames(ev) {
    return getTeamMembersForEval(ev).map((m) => normalizeStaffName(m.name)).filter(Boolean);
  }

  function getFilteredEvaluations() {
    const state = AppStore.getState();
    const locId = document.getElementById("repFilterLocation").value;
    const exactDay = document.getElementById("repFilterExactDay").value;
    const monthVal = document.getElementById("repFilterMonth").value;
    const dateFrom = document.getElementById("repFilterDateFrom").value;
    const dateTo = document.getElementById("repFilterDateTo").value;
    const timeFrom = document.getElementById("repFilterTimeFrom").value;
    const timeTo = document.getElementById("repFilterTimeTo").value;
    const todayKey = getBangkokDateKey(new Date());
    const yesterdayKey = addDaysToDateKey(todayKey, -1);
    const sevenDaysAgoKey = addDaysToDateKey(todayKey, -6);
    const monthPrefix = getBangkokMonthKey(new Date());

    return state.evaluations.filter((ev) => {
      const d = new Date(ev.timestamp);
      if (Number.isNaN(d.getTime())) return false;
      const dateKey = getBangkokDateKey(d);
      const memberIds = getEvaluationMemberIds(ev);
      if (locId && String(ev.locationId) !== String(locId)) return false;

      if (reportStaffScope.type === "person") {
        if (!memberIds.includes(String(reportStaffScope.ids[0]))) return false;
      } else if (reportStaffScope.type === "team") {
        const actual = [...memberIds].sort();
        const wanted = [...(reportStaffScope.ids || [])].map(String).filter(Boolean).sort();
        const idsMatch = wanted.length >= 2 && actual.length === wanted.length && wanted.every((id, i) => id === actual[i]);
        const actualNames = getEvaluationMemberNames(ev).sort();
        const wantedNames = [...(reportStaffScope.names || [])].map(normalizeStaffName).filter(Boolean).sort();
        const namesMatch = wantedNames.length >= 2 && actualNames.length === wantedNames.length && wantedNames.every((name, i) => name === actualNames[i]);
        if (!idsMatch && !namesMatch) return false;
      }

      if (currentPeriodFilter === "today" && dateKey !== todayKey) return false;
      if (currentPeriodFilter === "yesterday" && dateKey !== yesterdayKey) return false;
      if (currentPeriodFilter === "7d" && (dateKey < sevenDaysAgoKey || dateKey > todayKey)) return false;
      if (currentPeriodFilter === "thisMonth" && !dateKey.startsWith(monthPrefix)) return false;
      if (currentPeriodFilter === "custom") {
        const monthKey = dateKey.slice(0, 7);
        const hhmm = getBangkokTimeKey(d);
        if (exactDay && dateKey !== exactDay) return false;
        if (monthVal && monthKey !== monthVal) return false;
        if (dateFrom && dateKey < dateFrom) return false;
        if (dateTo && dateKey > dateTo) return false;
        if (timeFrom && hhmm < timeFrom) return false;
        if (timeTo && hhmm > timeTo) return false;
      }
      return true;
    });
  }

  function getDistinctEvaluationTeams() {
    const groups = new Map();
    const addTeam = (rawMembers) => {
      const members = (rawMembers || []).map((m) => ({
        id: String(m.id || m.staffId || m.staff_id || ""),
        name: String(m.name || m.staffName || m.staff_name || "").trim(),
        photo: m.photo || m.avatar || ""
      })).filter((m) => m.name);
      const unique = [];
      const seen = new Set();
      members.forEach((m) => {
        const key = m.id ? `id:${m.id}` : `name:${normalizeStaffName(m.name)}`;
        if (!seen.has(key)) { seen.add(key); unique.push(m); }
      });
      if (unique.length < 2) return;
      const ids = unique.map((m) => m.id).filter(Boolean).sort();
      const names = unique.map((m) => normalizeStaffName(m.name)).sort();
      const key = ids.length === unique.length ? `ids:${ids.join("|")}` : `names:${names.join("|")}`;
      if (!groups.has(key)) groups.set(key, { ids, names, members: unique });
    };

    const state = AppStore.getState();
    // ใช้ทั้งทีมที่บันทึกในประวัติ และทีมที่ผูกกับพื้นที่ปัจจุบัน
    (state.evaluations || []).forEach((ev) => addTeam(getTeamMembersForEval(ev)));
    (state.locations || []).forEach((loc) => {
      const info = AppStore.getLocationTeamInfo(loc.id);
      addTeam(info && info.members ? info.members : []);
    });
    return [...groups.values()];
  }

  function renderReportStaffFilterResults() {
    const mode = document.getElementById("reportStaffFilterMode").value;
    const query = document.getElementById("reportStaffFilterSearch").value.trim().toLocaleLowerCase("th-TH");
    const wrap = document.getElementById("reportStaffFilterResults");
    wrap.replaceChildren();
    if (!query) {
      const hint = document.createElement("p");
      hint.className = "filter-summary-caption";
      hint.textContent = "พิมพ์ชื่อแม่บ้านบางส่วนเพื่อค้นหา";
      wrap.appendChild(hint);
      return;
    }
    const staff = AppStore.getState().staff || [];
    const matches = staff.filter((m) => normalizeStaffName(m.name).includes(normalizeStaffName(query)));
    const addOption = (label, ids, type, detail) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "report-staff-result";
      const title = document.createElement("strong"); title.textContent = label;
      const sub = document.createElement("span"); sub.textContent = detail || (type === "person" ? "กรองประวัติของบุคคลนี้" : "กรองประวัติของทีมนี้");
      button.append(title, sub);
      button.addEventListener("click", () => {
        reportStaffScope = { type, ids, label: `${type === "person" ? "บุคคล: " : "ทีม: "}${label}` };
        document.getElementById("reportStaffFilterModal").hidden = true;
        renderReportsView();
      });
      wrap.appendChild(button);
    };
    if (mode === "person") {
      matches.forEach((m) => addOption(m.name, [String(m.id)], "person", "เลือกเพื่อดูรายงานของแม่บ้านคนนี้"));
    } else {
      const normalizedQuery = normalizeStaffName(query);
      const teams = getDistinctEvaluationTeams().filter((team) =>
        team.members.some((m) => normalizeStaffName(m.name).includes(normalizedQuery))
      );
      teams.forEach((team) => {
        const label = team.members.map((m) => m.name).join(" + ");
        const button = document.createElement("button");
        button.type = "button";
        button.className = "report-staff-result";
        const title = document.createElement("strong"); title.textContent = label;
        const sub = document.createElement("span"); sub.textContent = `ทีม ${team.members.length} คน · เลือกเพื่อดูประวัติของทีมนี้`;
        button.append(title, sub);
        button.addEventListener("click", () => {
          reportStaffScope = { type: "team", ids: team.ids, names: team.names, label: `ทีม: ${label}` };
          document.getElementById("reportStaffFilterModal").hidden = true;
          renderReportsView();
        });
        wrap.appendChild(button);
      });
    }
    if (!wrap.children.length) {
      const empty = document.createElement("p"); empty.className = "filter-summary-caption";
      empty.textContent = mode === "team" ? "ไม่พบทีมจากประวัติการประเมินที่ตรงกับชื่อนี้" : "ไม่พบรายชื่อแม่บ้านที่ตรงกัน";
      wrap.appendChild(empty);
    }
  }

  function renderReportsView() {
  syncPeriodChipsUI();
  populateReportFilterDropdowns();
  const list = getFilteredEvaluations();
  updateNeedsFixBanner(list);

    const count = list.length;
    const avg = count ? (list.reduce((s, e) => s + Number(e.avgScore), 0) / count).toFixed(2) : "-";
    const excCount = list.filter((e) => Number(e.avgScore) >= 3.5).length;
    const excPct = count ? Math.round((excCount / count) * 100) + "%" : "0%";
    const unresolvedCount = new Set(list.filter((e) => !e.resolved).map((e) => String(e.locationId || e.location_id || e.locationName || e.location_name || e.id))).size;

    document.getElementById("kpiAvgScore").textContent = avg;
    document.getElementById("kpiTotalCount").textContent = `${count} ครั้ง`;
    document.getElementById("kpiExcellentPct").textContent = excPct;
    document.getElementById("kpiNeedsFixCount").textContent = `${unresolvedCount} จุด`;
    document.getElementById("activeFilterSummaryText").textContent = `พบข้อมูล ${count} รายการ`;

    currentAreaPage = 1;
    renderChartsAndRanks(list);
    renderHistoryCards(list);
  }function syncPeriodChipsUI() {
  document.querySelectorAll(".period-chip").forEach((chip) => {
    chip.classList.remove("hidden");
    chip.style.display = "";
    chip.classList.toggle("active", chip.dataset.period === currentPeriodFilter);
  });
  const customBox = document.getElementById("customDateRangeBox");
  if (customBox) customBox.hidden = currentPeriodFilter !== "custom";
}

  function renderChartsAndRanks(list) {
    const state = AppStore.getState();
    const byLoc = new Map();
    const locationsById = new Map((state.locations || []).map((loc) => [String(loc.id), loc]));

    // สรุปจากประวัติที่ผ่านตัวกรองจริง เพื่อให้พื้นที่ใหม่ที่มีผลประเมินแสดงบนกราฟได้ทันที
    list.forEach((ev) => {
      const locationId = String(ev.locationId || ev.location_id || ev.locationName || ev.location_name || "unknown");
      if (!byLoc.has(locationId)) byLoc.set(locationId, []);
      byLoc.get(locationId).push(ev);
    });

    const locStats = Array.from(byLoc.entries()).map(([locationId, evaluations]) => {
      const loc = locationsById.get(locationId) || {
        id: locationId,
        name: evaluations.find((ev) => ev.locationName && !/^loc-\d+$/.test(String(ev.locationName)))?.locationName
          || evaluations.find((ev) => ev.location_name && !/^loc-\d+$/.test(String(ev.location_name)))?.location_name
          || "พื้นที่ไม่ระบุ",
        zone: evaluations.find((ev) => ev.zone)?.zone || ""
      };
      const scores = evaluations.map((ev) => Number(ev.avgScore) || 0);
      const avg = scores.reduce((sum, score) => sum + score, 0) / scores.length;
      return { loc, avg, count: evaluations.length };
    });

   const lowItems = [...locStats].filter((i) => i.avg < 3.2).sort((a, b) => a.avg - b.avg);
  document.getElementById("lowChartBarCountBadge").textContent = `${locStats.length} พื้นที่`;

  const tagsEl = document.getElementById("lowAreasLegendTags");
  if (tagsEl) tagsEl.innerHTML = "";
  const chartSource = [...locStats].sort((a, b) => a.avg - b.avg);
  const chartList = document.getElementById("areaComparisonList");
  const chartCountBadge = document.getElementById("lowChartBarCountBadge");

  // แสดงจำนวนพื้นที่ไม่ซ้ำทั้งหมด โดยไม่ผูกกับจำนวนรายการที่ต้องปรับปรุง
  if (chartCountBadge) chartCountBadge.textContent = `${chartSource.length} พื้นที่`;

  // ใช้รายการคะแนนแทน Canvas Chart เพื่อให้ชื่อพื้นที่ยาวแสดงได้ครบ
  // และไม่เกิด Tooltip มาขวางการปัดหน้าจอบนอุปกรณ์สัมผัส
  if (chartList) {
    chartList.replaceChildren();
    const pageSize = 10;
    const pageCount = Math.max(1, Math.ceil(chartSource.length / pageSize));
    currentAreaPage = Math.min(currentAreaPage, pageCount);
    const pageItems = chartSource.slice((currentAreaPage - 1) * pageSize, currentAreaPage * pageSize);

    if (!chartSource.length) {
      const empty = document.createElement("p");
      empty.className = "area-score-empty";
      empty.textContent = "ยังไม่มีข้อมูลการประเมิน";
      chartList.appendChild(empty);
    } else {
      pageItems.forEach((item) => {
        const score = Number(item.avg) || 0;
        const scorePercent = Math.max(0, Math.min(100, (score / 4) * 100));
        const level = score < 1.5 ? "danger" : score < 2.5 ? "warning" : "success";
        const card = document.createElement("article");
        card.className = `area-score-item area-score-${level} rank-clickable`;
        card.dataset.locId = item.loc.id;
        card.tabIndex = 0;
        card.setAttribute("role", "button");
        card.setAttribute("aria-label", `ดูรายละเอียด ${item.loc.name}`);
        card.title = "กดเพื่อดูประวัติการประเมินและแม่บ้านผู้รับผิดชอบ";

        const name = document.createElement("h4");
        name.className = "area-score-name";
        name.textContent = item.loc && item.loc.name ? item.loc.name : "พื้นที่ไม่ระบุ";

        const meta = document.createElement("div");
        meta.className = "area-score-meta";

        const average = document.createElement("span");
        average.className = "area-score-average";
        average.append("คะแนนเฉลี่ย ");
        const averageValue = document.createElement("strong");
        averageValue.textContent = score.toFixed(2);
        average.appendChild(averageValue);
        average.append(" / 4.00");

        const count = document.createElement("span");
        count.className = "area-score-count";
        count.textContent = `ประเมิน ${item.count} ครั้ง`;

        meta.append(average, count);

        const progressRow = document.createElement("div");
        progressRow.className = "area-score-progress-row";

        const track = document.createElement("div");
        track.className = "area-score-track";
        track.setAttribute("role", "progressbar");
        track.setAttribute("aria-label", `คะแนนเฉลี่ย ${name.textContent}`);
        track.setAttribute("aria-valuemin", "0");
        track.setAttribute("aria-valuemax", "4");
        track.setAttribute("aria-valuenow", score.toFixed(2));

        const fill = document.createElement("div");
        fill.className = "area-score-fill";
        fill.style.width = `${scorePercent}%`;
        track.appendChild(fill);

        const scorePill = document.createElement("strong");
        scorePill.className = "area-score-pill";
        scorePill.textContent = score.toFixed(2);

        progressRow.append(track, scorePill);
        card.append(name, meta, progressRow);
        chartList.appendChild(card);
      });
    }
    let pager = document.getElementById("areaComparisonPagination");
    if (!pager) {
      pager = document.createElement("div");
      pager.id = "areaComparisonPagination";
      pager.className = "area-comparison-pagination";
      chartList.insertAdjacentElement("afterend", pager);
    }
    pager.replaceChildren();
    if (chartSource.length > pageSize) {
      const info = document.createElement("span");
      info.textContent = `แสดง ${(currentAreaPage - 1) * pageSize + 1}–${Math.min(currentAreaPage * pageSize, chartSource.length)} จาก ${chartSource.length} พื้นที่`;
      const controls = document.createElement("div"); controls.className = "area-page-controls";
      const prev = document.createElement("button"); prev.type = "button"; prev.textContent = "ก่อนหน้า"; prev.disabled = currentAreaPage === 1;
      const next = document.createElement("button"); next.type = "button"; next.textContent = "ถัดไป"; next.disabled = currentAreaPage === pageCount;
      const page = document.createElement("strong"); page.textContent = `${currentAreaPage} / ${pageCount}`;
      prev.addEventListener("click", () => { currentAreaPage--; renderChartsAndRanks(list); });
      next.addEventListener("click", () => { currentAreaPage++; renderChartsAndRanks(list); });
      controls.append(prev, page, next); pager.append(info, controls);
    }
  }


    const sortedAsc = [...locStats].sort((a, b) => a.avg - b.avg);
  const sortedDesc = [...locStats].sort((a, b) => b.avg - a.avg);

  const renderRankCard = (item, scoreClass) =>
    `<div class="rank-item rank-clickable" data-loc-id="${item.loc.id}" title="คลิกเพื่อดูรายละเอียด" style="cursor:pointer;"><span>${item.loc.name} (${item.count} ครั้ง)</span><strong class="${scoreClass}">${item.avg.toFixed(2)}</strong></div>`;

  const lowestEl = document.getElementById("lowestAreasList");
  lowestEl.innerHTML = sortedAsc.map((i) => renderRankCard(i, "text-danger")).join("") || `<div style="font-size:13px;color:#64748b">ไม่มีข้อมูล</div>`;
  lowestEl.style.maxHeight = "220px";
  lowestEl.style.overflowY = "auto";

  const highestEl = document.getElementById("highestAreasList");
  if (highestEl) {
    highestEl.innerHTML = sortedDesc.map((i) => renderRankCard(i, "text-success")).join("") || '<div style="font-size:13px;color:#64748b">ไม่มีข้อมูล</div>';
    highestEl.style.maxHeight = "220px";
    highestEl.style.overflowY = "auto";
  }

  document.querySelectorAll(".rank-clickable").forEach((el) => {
    el.addEventListener("click", () => {
      const targetLocId = el.dataset.locId;
      const locObj = AppStore.getLocationById(targetLocId);
      const locEvals = list.filter((ev) => String(ev.locationId || ev.location_id) === String(targetLocId));
      const avgVal = locEvals.length
        ? (locEvals.reduce((sum, ev) => sum + Number(ev.avgScore), 0) / locEvals.length).toFixed(2)
        : "0.00";
      const avgMeta = Number(avgVal) < 2
        ? { bg: "#fef2f2", border: "#fecaca", label: "#b91c1c", value: "#b91c1c" }
        : Number(avgVal) < 3.5
          ? { bg: "#fffbeb", border: "#fde68a", label: "#b45309", value: "#b45309" }
          : { bg: "#f0fdf4", border: "#bbf7d0", label: "#15803d", value: "#166534" };
      const locName = (locObj && (locObj.name || locObj.title || locObj.label)) || targetLocId;
      const locZone = (locObj && (locObj.zone || locObj.buildingName)) || "";

      const membersMap = new Map();
      locEvals.forEach((ev) => {
        getTeamMembersForEval(ev).forEach((m) => {
          if (m && (m.id || m.name)) {
            membersMap.set(m.id || m.name, m);
          }
        });
      });
      if (!membersMap.size && locObj && Array.isArray(locObj.assignedMaids)) {
        locObj.assignedMaids.forEach((id) => {
          const m = AppStore.getMaidById ? AppStore.getMaidById(id) : null;
          if (m) membersMap.set(m.id || m.name, m);
        });
      }
      const members = Array.from(membersMap.values());
      const respLabel = members.length >= 2 ? "แม่บ้านผู้รับผิดชอบ (ทีม)" : "แม่บ้านผู้รับผิดชอบ";
      const membersHtml = members.length
        ? members
            .map((m) => {
              const avatar = m.avatar || m.photo || m.photoUrl || "";
              const imgTag = avatar
                ? `<img src="${avatar}" alt="${m.name || ""}" style="width:40px;height:40px;border-radius:999px;object-fit:cover;border:1px solid #cbd5e1;flex-shrink:0;">`
                : `<div style="width:40px;height:40px;border-radius:999px;background:#e2e8f0;color:#334155;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:14px;flex-shrink:0;">${(m.name || "M").slice(0, 1)}</div>`;
              return `<div style="display:flex;align-items:center;gap:10px;padding:6px 8px;background:#f8fafc;border-radius:8px;">${imgTag}<span style="font-size:13px;font-weight:600;color:#0f172a;">${m.name || "ไม่ระบุชื่อ"}</span></div>`;
            })
            .join("")
        : `<div style="font-size:12px;color:#64748b;">ไม่พบข้อมูลแม่บ้านที่รับผิดชอบ</div>`;

      const historyHtml = locEvals.length
        ? locEvals
            .map((ev) => {
              const dt = formatThaiDateTime ? formatThaiDateTime(ev.timestamp) : new Date(ev.timestamp).toLocaleString("th-TH", { dateStyle: "short", timeStyle: "short" });
              const evMembers = getTeamMembersForEval(ev);
              const whoText = formatTeamNames(evMembers);
              const noteText = ev.comment ? `<div style="font-size:12px;color:#475569;margin-top:2px;">หมายเหตุ: ${ev.comment}</div>` : "";
              return `<div style="padding:8px 10px;border:1px solid #e2e8f0;border-radius:8px;background:#ffffff;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                  <span style="font-size:12px;color:#475569;">${dt}</span>
                  <strong style="font-size:13px;color:#0f766e;">${Number(ev.avgScore).toFixed(2)} / 4.00</strong>
                </div>
                <div style="font-size:12px;color:#334155;margin-top:3px;">${whoText}</div>
                ${noteText}
              </div>`;
            })
            .join("")
        : `<div style="font-size:12px;color:#64748b;">ไม่มีประวัติการประเมิน</div>`;

      const oldModal = document.getElementById("rankDetailModal");
      if (oldModal) oldModal.remove();

      const modal = document.createElement("div");
      modal.id = "rankDetailModal";
      modal.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,0.55);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;";
      modal.innerHTML = `
        <div style="background:#ffffff;width:100%;max-width:460px;max-height:85vh;overflow-y:auto;border-radius:14px;padding:18px;box-shadow:0 20px 45px rgba(15,23,42,0.25);">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;border-bottom:1px solid #e2e8f0;padding-bottom:12px;">
            <div>
              <div style="font-size:16px;font-weight:700;color:#0f172a;">${locName}</div>
              ${locZone ? `<div style="font-size:12px;color:#64748b;margin-top:2px;">${locZone}</div>` : ""}
            </div>
            <button type="button" id="closeRankDetailModalBtn" style="border:none;background:#f1f5f9;color:#334155;width:30px;height:30px;border-radius:8px;cursor:pointer;font-size:16px;line-height:1;">✕</button>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px;">
            <div style="background:${avgMeta.bg};border:1px solid ${avgMeta.border};border-radius:10px;padding:10px;">
              <div style="font-size:11px;color:${avgMeta.label};">คะแนนเฉลี่ย</div>
              <div style="font-size:18px;font-weight:700;color:${avgMeta.value};">${avgVal} <span style="font-size:12px;font-weight:400;">/ 4.00</span></div>
            </div>
            <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;padding:10px;">
              <div style="font-size:11px;color:#1d4ed8;">จำนวนครั้งที่ประเมิน</div>
              <div style="font-size:18px;font-weight:700;color:#1e40af;">${locEvals.length} <span style="font-size:12px;font-weight:400;">ครั้ง</span></div>
            </div>
          </div>
          <div style="margin-top:14px;">
            <div style="font-size:12px;font-weight:700;color:#334155;margin-bottom:6px;">${respLabel}</div>
            <div style="display:flex;flex-direction:column;gap:6px;">${membersHtml}</div>
          </div>
          <div style="margin-top:14px;">
            <div style="font-size:12px;font-weight:700;color:#334155;margin-bottom:6px;">ประวัติการประเมินล่าสุด</div>
            <div style="display:flex;flex-direction:column;gap:8px;">${historyHtml}</div>
          </div>
        </div>
      `;

      document.body.appendChild(modal);
      const closeModal = () => modal.remove();
      document.getElementById("closeRankDetailModalBtn").addEventListener("click", closeModal);
      modal.addEventListener("click", (e) => {
        if (e.target === modal) closeModal();
      });
    });
  });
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
      const locName =
        (loc && (loc.name || loc.title || loc.label)) ||
        ev.locationName ||
        ev.location_name ||
        ev.areaName ||
        "พื้นที่ไม่ระบุ";
      const locZone = getLocationZoneLabel(loc, ev);
      const isSelected = selectedEvalIds.has(ev.id);
      const rating = getRatingLabelByAvg(Number(ev.avgScore));
      return `
        <article class="history-card ${isSelected ? "selected" : ""}" data-eval-id="${ev.id}">
          <div class="history-card-top">
            <div>
              <div style="font-size:12px;color:#0f766e;font-weight:600;">${ev.id} · ${locZone}</div>
              <strong style="font-size:15px;">${locName}</strong>
            </div>
            <span class="score-badge-pill ${rating.cls}">${Number(ev.avgScore).toFixed(2)} · ${rating.text}</span>
              <span style="margin-left:auto;white-space:nowrap;">${formatThaiDateTime(ev.timestamp)}</span>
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

  // Full-size viewer for photos attached to historical evaluations.
  function openEvaluationPhotoLightbox(source, altText = "รูปภาพประกอบการประเมิน") {
    if (!source) return;

    const existing = document.getElementById("evaluationPhotoLightbox");
    if (existing) existing.remove();

    const overlay = document.createElement("div");
    overlay.id = "evaluationPhotoLightbox";
    overlay.className = "evaluation-photo-lightbox";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "ดูรูปภาพขนาดเต็ม");

    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "evaluation-photo-lightbox-close";
    closeButton.setAttribute("aria-label", "ปิดรูปภาพ");
    closeButton.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';

    const image = document.createElement("img");
    image.className = "evaluation-photo-lightbox-image";
    image.alt = altText;
    image.src = source;

    overlay.append(closeButton, image);
    document.body.appendChild(overlay);

    const close = () => {
      document.removeEventListener("keydown", onKeyDown);
      overlay.remove();
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") close();
    };

    closeButton.addEventListener("click", close);
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) close();
    });
    image.addEventListener("click", (event) => event.stopPropagation());
    document.addEventListener("keydown", onKeyDown);
    closeButton.focus();
  }

  // ==========================================
  // MODAL 5: EVALUATION DETAIL WITH TEAM SNAPSHOT
  // ==========================================
  function openEvalDetailModal(evalId) {
    const ev = AppStore.getState().evaluations.find((e) => e.id === evalId);
    if (!ev) return;
    const loc = AppStore.getLocationById(ev.locationId);
    const members = getTeamMembersForEval(ev);
    const rating = getRatingLabelByAvg(Number(ev.avgScore));

    document.getElementById("evalDetailTitle").textContent = `รายละเอียดผลประเมินทีม (${ev.id})`;

    const detailHeadingText = members.length >= 2 ? `รายละเอียดผลประเมินทีม (${ev.id})` : `รายละเอียดผลประเมิน (${ev.id})`;
  document.getElementById("evalDetailTitle").textContent = detailHeadingText;

  const teamMembersHtml = members.length
    ? members
        .map(
          (m) => `
          <div class="detail-team-member-row">
            ${
              m.photo
                ? `<img src="${m.photo}" alt="${m.name}" class="detail-staff-photo">`
                : `<div class="detail-staff-photo-placeholder"><i class="fa-solid fa-user-nurse"></i></div>`
            }
            <div style="min-width:0;flex:1;">
              <div style="font-size:15.5px;font-weight:700;color:#0f172a;">${m.name}</div>
              <div style="font-size:12.5px;color:#475569;">${m.note || (members.length >= 2 ? "สมาชิกทีมดูแลความสะอาดพื้นที่นี้" : "แม่บ้านผู้รับผิดชอบพื้นที่นี้")}</div>
            </div>
          </div>
        `
        )
        .join("")
    : `<div style="font-size:14px;color:#475569;">${members.length >= 2 ? "ยังไม่ได้ระบุแม่บ้านในทีม" : "ยังไม่ได้ระบุแม่บ้านผู้รับผิดชอบ"}</div>`;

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

  const repListText = Array.isArray(ev.teamReplacements) && ev.teamReplacements.length
    ? formatReplacementSummary(ev.teamReplacements)
    : ev.replacementForStaffName || "";

  const staffSectionLabel = members.length >= 2
    ? `สมาชิกทีมผู้รับผิดชอบ ณ วันที่ประเมิน (${members.length} คน)`
    : `แม่บ้านผู้รับผิดชอบ ณ วันที่ประเมิน (${members.length} คน)`;

  document.getElementById("evalDetailBody").innerHTML = `
    <div class="detail-staff-spotlight" style="flex-direction:column;align-items:stretch;gap:10px;">
      <div style="font-size:12px;color:#0f766e;font-weight:600;">
        <i class="fa-solid ${members.length >= 2 ? "fa-users" : "fa-user"}"></i> ${staffSectionLabel}
      </div>
      ${teamMembersHtml}
      </div>
      ${repListText ? `<div class="replacement-eval-notice"><strong><i class="fa-solid fa-people-arrows-left-right"></i> มีการปฏิบัติหน้าที่แทน</strong><span>รายละเอียด: ${repListText}</span></div>` : ""}

      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:12px;margin-bottom:14px;font-size:13.5px;">
        <div style="margin-bottom:4px;"><strong>จุดพื้นที่:</strong> ${loc ? `${loc.code} · ${loc.name} (${getLocationZoneLabel(loc, ev)})` : "-"}</div>
        <div style="margin-bottom:4px;"><strong>วันที่และเวลาประเมิน:</strong> ${formatThaiDateTime(ev.timestamp)}</div>
        <div style="display:flex;align-items:center;gap:8px;margin-top:6px;flex-wrap:wrap;">
          <strong>คะแนนเฉลี่ยทีม:</strong>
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
        ((Array.isArray(ev.photos) && ev.photos.length) || ev.photo)
          ? `<div style="margin-top:12px;">
               <div style="font-size:13px;font-weight:600;margin-bottom:6px;">รูปภาพประกอบหน้างาน:</div>
               <div class="evaluation-photo-gallery">${(Array.isArray(ev.photos) && ev.photos.length ? ev.photos : [ev.photo]).filter(Boolean).map((src, i) => `<button type="button" class="evaluation-photo-open" aria-label="ดูรูปหน้างานภาพที่ ${i + 1}"><img src="${src}" alt="รูปหน้างาน ${i + 1}"></button>`).join("")}</div>
             </div>`
          : ""
      }
    `;

    document.querySelectorAll("#evalDetailBody .evaluation-photo-open").forEach((button) => {
      button.addEventListener("click", () => {
        const image = button.querySelector("img");
        if (image) openEvaluationPhotoLightbox(image.currentSrc || image.src, image.alt);
      });
    });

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
          const locName =
            (loc && (loc.name || loc.title || loc.label)) ||
            ev.locationName ||
            ev.location_name ||
            ev.areaName ||
            "พื้นที่ไม่ระบุ";
          const members = getTeamMembersForEval(ev);
          const lowQuestions = ev.answers.filter((a) => Number(a.score) <= 2);
          const avatarHtml = renderTeamAvatarsHtml(members, 3);

          return `
            <div style="border:1.5px solid #fecaca;background:#fffafa;border-radius:14px;padding:14px;margin-bottom:12px;">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                <div>
                  <span style="font-size:11.5px;font-weight:600;color:#dc2626;">${ev.id} · ${formatThaiDateTime(ev.timestamp)}</span>
                  <h4 style="margin:2px 0;font-size:15.5px;">${locName}</h4>
                </div>
                <span class="score-badge-pill score-poor">${Number(ev.avgScore).toFixed(2)} คะแนน</span>
              </div>

              <div style="display:flex;align-items:center;gap:8px;margin:8px 0;font-size:13px;">
                ${avatarHtml}
                <span>ทีมผู้รับผิดชอบ: <strong>${formatTeamNames(members)}</strong></span>
              </div>
              ${ev.replacementForStaffName ? `<div class="replacement-eval-notice compact"><strong>ปฏิบัติหน้าที่แทน ${ev.replacementForStaffName}</strong></div>` : ""}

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
    const members = getTeamMembersForEval(ev);

    pendingResolveEvalId = evalId;
    document.getElementById("confirmResolveSummary").innerHTML = `
      <div><strong>รหัสรายการ:</strong> ${ev.id}</div>
      <div><strong>พื้นที่:</strong> ${loc ? loc.name : "-"}</div>
      <div><strong>ทีมผู้รับผิดชอบ:</strong> ${formatTeamNames(members)}</div>
    `;
    document.getElementById("confirmResolveModal").hidden = false;
  }

  // ==========================================
  // VIEW 6: ADMIN MANAGE (LOCATIONS / FORMS / STAFF WITH TEAM SELECTION)
  // ==========================================
  function renderManageView() {
    renderAdminLocations();
    renderAdminForms();
    renderAdminStaff();
  }

  function adminEscape(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  }

  function bindClearSearch(inputId, buttonId, renderFn) {
    const input = document.getElementById(inputId);
    const clear = document.getElementById(buttonId);
    if (!input || !clear) return;
    clear.hidden = !input.value;
    input.oninput = () => { clear.hidden = !input.value; renderFn(); };
    clear.onclick = () => { input.value = ""; clear.hidden = true; renderFn(); input.focus(); };
  }

  function renderAdminZones() {
    const state = AppStore.getState();
    const wrap = document.getElementById("adminZonesList");
    const locationsWrap = document.getElementById("adminLocationsList");
    if (!wrap || !locationsWrap) return;
    const query = (document.getElementById("adminAreaSearch")?.value || "").trim().toLocaleLowerCase();
    const zones = getLiveZoneNames(state);
    const zoneMatches = (loc, zone) => normalizeZoneLabel(loc && loc.zone).toLocaleLowerCase() === normalizeZoneLabel(zone).toLocaleLowerCase();
    const allLocations = Array.isArray(state.locations) ? state.locations : [];
    const filteredZones = zones.filter((zone) => {
      const items = allLocations.filter((loc) => zoneMatches(loc, zone));
      return !query || zone.toLocaleLowerCase().includes(query) || items.some((loc) => [loc.name, loc.code, loc.building].some((v) => String(v || "").toLocaleLowerCase().includes(query)));
    });
    const unassignedLocations = allLocations.filter((loc) => !normalizeZoneLabel(loc && loc.zone));
    const showUnassigned = unassignedLocations.length > 0 && (!query || "ยังไม่จัดประเภท".includes(query) || unassignedLocations.some((loc) => [loc.name, loc.code, loc.building].some((v) => String(v || "").toLocaleLowerCase().includes(query))));

    wrap.innerHTML = `<div class="zone-manager-compact-heading"><strong><i class="fa-solid fa-layer-group"></i> ประเภทพื้นที่</strong><span>${filteredZones.length} / ${zones.length} ประเภท</span></div>`;
    if (!filteredZones.length) wrap.innerHTML += `<div class="admin-empty-search">${query ? "ไม่พบประเภทหรือพื้นที่ที่ตรงกับคำค้นหา" : "ยังไม่มีประเภทพื้นที่"}</div>`;
    wrap.innerHTML += filteredZones.map((zone) => {
      const usedCount = allLocations.filter((loc) => zoneMatches(loc, zone)).length;
      const safeZone = adminEscape(zone);
      return `<div class="zone-admin-card zone-admin-card-modern">
        <div class="zone-admin-card-icon"><i class="fa-solid fa-folder"></i></div>
        <div class="zone-admin-card-info"><strong>${safeZone}</strong><small>${usedCount} จุดประเมิน</small></div>
        <button type="button" class="zone-action-btn btn-edit-zone" data-zone="${adminEscape(encodeURIComponent(zone))}" aria-label="แก้ไขประเภท ${safeZone}" title="แก้ไขชื่อ"><i class="fa-solid fa-pen"></i></button>
        <button type="button" class="zone-action-btn zone-delete-btn btn-del-zone" data-zone="${adminEscape(encodeURIComponent(zone))}" title="ลบประเภท (จุดประเมินเดิมจะยังอยู่ แต่ไม่สังกัดประเภทนี้)" aria-label="ลบประเภท ${safeZone}"><i class="fa-solid fa-trash-can"></i></button>
      </div>`;
    }).join("");

    const groups = filteredZones.map((zone) => {
      let items = allLocations.filter((loc) => zoneMatches(loc, zone));
      if (query && !zone.toLocaleLowerCase().includes(query)) items = items.filter((loc) => [loc.name, loc.code, loc.building].some((v) => String(v || "").toLocaleLowerCase().includes(query)));
      const safeZone = adminEscape(zone);
      const rows = items.map((loc) => {
        const members = AppStore.normalizeLocationStaffIds(loc).map((id) => AppStore.getStaffById(id)).filter(Boolean);
        const form = AppStore.getFormById(loc.formId);
        return `<div class="admin-grouped-location-item"><div class="admin-grouped-location-main"><span class="spot-code-pill">${adminEscape(loc.code)}${loc.building ? ` · ${adminEscape(loc.building)}` : ""}</span><strong>${adminEscape(loc.name)}</strong><small>แม่บ้าน ${members.length} คน · ${adminEscape(form ? form.title : "ไม่ระบุชุดแบบประเมิน")}</small></div><div class="admin-item-actions"><button type="button" class="btn-outline-sm btn-qr-loc" data-id="${adminEscape(loc.id)}" title="ดู QR"><i class="fa-solid fa-qrcode"></i></button><button type="button" class="btn-outline-sm btn-edit-loc" data-id="${adminEscape(loc.id)}" title="แก้ไข"><i class="fa-solid fa-pen"></i></button><button type="button" class="btn-danger-sm btn-del-loc" data-id="${adminEscape(loc.id)}" title="ลบ"><i class="fa-solid fa-trash"></i></button></div></div>`;
      }).join("");
      return `<details class="admin-location-group" open><summary><span><i class="fa-solid fa-folder-open"></i> ${safeZone}</span><span class="admin-group-summary-actions"><button type="button" class="zone-action-btn btn-edit-zone-group" data-zone="${adminEscape(encodeURIComponent(zone))}" aria-label="แก้ไขชื่อประเภท ${safeZone}" title="แก้ไขชื่อประเภท"><i class="fa-solid fa-pen"></i></button><span class="admin-group-count">${items.length} จุด <i class="fa-solid fa-chevron-down"></i></span></span></summary><div class="admin-location-group-body">${rows || `<div class="admin-empty-search">${query ? "ไม่พบจุดประเมินที่ตรงกับคำค้นหา" : "ยังไม่มีจุดประเมินในประเภทนี้"}</div>`}</div></details>`;
    }).join("");
    const visibleUnassignedLocations = showUnassigned ? unassignedLocations.filter((loc) => !query || [loc.name, loc.code, loc.building].some((v) => String(v || "").toLocaleLowerCase().includes(query))) : [];
    const unassignedRows = visibleUnassignedLocations.map((loc) => {
      const members = AppStore.normalizeLocationStaffIds(loc).map((id) => AppStore.getStaffById(id)).filter(Boolean);
      const form = AppStore.getFormById(loc.formId);
      return `<div class="admin-grouped-location-item"><div class="admin-grouped-location-main"><span class="spot-code-pill">${adminEscape(loc.code)}${loc.building ? ` · ${adminEscape(loc.building)}` : ""}</span><strong>${adminEscape(loc.name)}</strong><small>แม่บ้าน ${members.length} คน · ${adminEscape(form ? form.title : "ไม่ระบุชุดแบบประเมิน")}</small></div><div class="admin-item-actions"><button type="button" class="btn-outline-sm btn-qr-loc" data-id="${adminEscape(loc.id)}" title="ดู QR"><i class="fa-solid fa-qrcode"></i></button><button type="button" class="btn-outline-sm btn-edit-loc" data-id="${adminEscape(loc.id)}" title="แก้ไข"><i class="fa-solid fa-pen"></i></button><button type="button" class="btn-danger-sm btn-del-loc" data-id="${adminEscape(loc.id)}" title="ลบ"><i class="fa-solid fa-trash"></i></button></div></div>`;
    }).join("");
    const unassignedGroup = unassignedRows ? `<details class="admin-location-group" open><summary><span><i class="fa-solid fa-folder-open"></i> ยังไม่จัดประเภท</span><span class="admin-group-summary-actions"><span class="admin-group-count">${visibleUnassignedLocations.length} จุด <i class="fa-solid fa-chevron-down"></i></span></span></summary><div class="admin-location-group-body">${unassignedRows}</div></details>` : "";
    const totalVisible = filteredZones.reduce((n, z) => n + allLocations.filter((loc) => zoneMatches(loc, z) && (!query || z.toLocaleLowerCase().includes(query) || [loc.name, loc.code, loc.building].some((v) => String(v || "").toLocaleLowerCase().includes(query)))).length, 0) + visibleUnassignedLocations.length;
    locationsWrap.innerHTML = `<div class="zone-manager-compact-heading"><strong><i class="fa-solid fa-location-dot"></i> จุดประเมินตามประเภท</strong><span>${totalVisible} จุด</span></div>${groups}${unassignedGroup}${groups || unassignedGroup ? "" : `<div class="admin-empty-search">ไม่พบข้อมูลที่ตรงกับคำค้นหา</div>`}`;

    const editZone = async (encodedZone) => {
      const oldZone = decodeURIComponent(encodedZone);
      openZoneEditor(oldZone);
    };
    wrap.querySelectorAll(".btn-edit-zone").forEach((btn) => btn.addEventListener("click", () => editZone(btn.dataset.zone)));
    locationsWrap.querySelectorAll(".btn-edit-zone-group").forEach((btn) => btn.addEventListener("click", (event) => {
      event.preventDefault(); event.stopPropagation(); editZone(btn.dataset.zone);
    }));
    wrap.querySelectorAll(".btn-del-zone:not(:disabled)").forEach((btn) => btn.addEventListener("click", async () => {
      const zone = decodeURIComponent(btn.dataset.zone);
      const usedCount = (AppStore.getState().locations || []).filter((loc) => loc.zone === zone).length;
      const detail = usedCount ? `ต้องการลบประเภท “${zone}” ใช่หรือไม่? จุดประเมิน ${usedCount} จุดจะยังคงอยู่ แต่จะถูกนำออกจากประเภทนี้` : `ต้องการลบประเภท “${zone}” ใช่หรือไม่?`;
      const confirmed = await openAdminConfirm("ยืนยันการลบประเภทพื้นที่", detail, "ยืนยันลบ", true);
      if (!confirmed) return;
      const result = AppStore.deleteZone(zone);
      if (result.ok) { renderManageView(); renderSpotPicker(); showAdminResult("ลบประเภทสำเร็จ", `ลบประเภท “${zone}” เรียบร้อยแล้ว`); }
      else showAdminResult("ไม่สามารถลบได้", result.message || "ไม่สามารถลบประเภทนี้ได้", false);
    }));
    locationsWrap.querySelectorAll(".btn-qr-loc").forEach((b) => b.addEventListener("click", () => openQrPreviewModal(b.dataset.id)));
    locationsWrap.querySelectorAll(".btn-edit-loc").forEach((b) => b.addEventListener("click", () => openLocationModal(b.dataset.id)));
    locationsWrap.querySelectorAll(".btn-del-loc").forEach((b) => b.addEventListener("click", async () => {
      const loc = AppStore.getLocationById(b.dataset.id);
      const confirmed = await openAdminConfirm("ยืนยันการลบจุดประเมิน", `ต้องการลบ “${loc ? loc.name : "จุดประเมินนี้"}” ใช่หรือไม่?`, "ยืนยันลบ", true);
      if (!confirmed) return;
      AppStore.deleteLocation(b.dataset.id); renderManageView(); renderSpotPicker();
      showAdminResult("ลบจุดประเมินสำเร็จ", "ลบข้อมูลจุดประเมินเรียบร้อยแล้ว");
    }));
    bindClearSearch("adminAreaSearch", "clearAdminAreaSearch", renderAdminZones);
  }

  function renderAdminLocations() { renderAdminZones(); }

  function renderAdminForms() {
    const state = AppStore.getState();
    const wrap = document.getElementById("adminFormsList");
    const query = (document.getElementById("adminFormsSearch")?.value || "").trim().toLocaleLowerCase();
    const forms = (state.forms || []).filter((f) => !query || [f.title, f.desc].some((v) => String(v || "").toLocaleLowerCase().includes(query)));
    wrap.innerHTML = forms.map((f) => `<div class="admin-item-card"><div><h4 style="margin:0 0 2px;font-size:15px;">${adminEscape(f.title)}</h4><div style="font-size:12.5px;color:#64748b;">${adminEscape(f.desc || "-")} (${(f.questions || []).length} ข้อคำถาม)</div></div><div class="admin-item-actions"><button type="button" class="btn-outline-sm btn-edit-frm" data-id="${adminEscape(f.id)}"><i class="fa-solid fa-pen"></i> แก้ไข</button><button type="button" class="btn-danger-sm btn-del-frm" data-id="${adminEscape(f.id)}"><i class="fa-solid fa-trash"></i></button></div></div>`).join("") || `<div class="admin-empty-search">${query ? "ไม่พบชุดแบบประเมินที่ตรงกับคำค้นหา" : "ยังไม่มีชุดแบบประเมิน"}</div>`;
    wrap.querySelectorAll(".btn-edit-frm").forEach((b) => b.addEventListener("click", () => openFormBuilderModal(b.dataset.id)));
    wrap.querySelectorAll(".btn-del-frm").forEach((b) => b.addEventListener("click", async () => {
      if (AppStore.getState().forms.length <= 1) { showAdminResult("ไม่สามารถลบได้", "ต้องมีชุดแบบประเมินอย่างน้อย 1 ชุด", false); return; }
      const confirmed = await openAdminConfirm("ยืนยันการลบชุดแบบประเมิน", "ต้องการลบชุดแบบประเมินนี้ใช่หรือไม่?", "ยืนยันลบ", true);
      if (confirmed) { AppStore.deleteForm(b.dataset.id); renderManageView(); showAdminResult("ลบชุดแบบประเมินสำเร็จ", "ลบชุดแบบประเมินเรียบร้อยแล้ว"); }
    }));
    bindClearSearch("adminFormsSearch", "clearAdminFormsSearch", renderAdminForms);
  }

  function renderAdminStaff() {
    const state = AppStore.getState();
    const wrap = document.getElementById("adminStaffList");
    const query = (document.getElementById("adminStaffSearch")?.value || "").trim().toLocaleLowerCase();
    const staff = (state.staff || []).filter((person) => !query || [person.name, person.phone, person.responsibleArea, person.note].some((v) => String(v || "").toLocaleLowerCase().includes(query)));
    wrap.innerHTML = staff.map((s) => {
      const avatarHtml = s.photo ? `<img src="${s.photo}" alt="${adminEscape(s.name)}" class="admin-staff-avatar">` : `<div class="admin-staff-avatar-placeholder"><i class="fa-solid fa-user-nurse"></i></div>`;
      return `<div class="admin-item-card"><div class="admin-staff-card-left">${avatarHtml}<div style="min-width:0;"><h4 style="margin:0 0 2px;font-size:15px;">${adminEscape(s.name)}</h4><div style="font-size:12.5px;color:#64748b;">${s.phone ? `โทร ${adminEscape(s.phone)}` : "ไม่ระบุเบอร์โทร"} · ${adminEscape(s.responsibleArea || "ไม่ระบุพื้นที่รับผิดชอบ")}</div>${s.note ? `<div style="font-size:12px;color:#94a3b8;">หมายเหตุ: ${adminEscape(s.note)}</div>` : ""}</div></div><div class="admin-item-actions"><button type="button" class="btn-outline-sm btn-edit-stf" data-id="${adminEscape(s.id)}"><i class="fa-solid fa-pen"></i> แก้ไข</button><button type="button" class="btn-danger-sm btn-del-stf" data-id="${adminEscape(s.id)}"><i class="fa-solid fa-trash"></i></button></div></div>`;
    }).join("") || `<div class="admin-empty-search">${query ? "ไม่พบรายชื่อแม่บ้านที่ตรงกับคำค้นหา" : "ยังไม่มีข้อมูลแม่บ้าน"}</div>`;
    wrap.querySelectorAll(".btn-edit-stf").forEach((b) => b.addEventListener("click", () => openStaffModal(b.dataset.id)));
    wrap.querySelectorAll(".btn-del-stf").forEach((b) => b.addEventListener("click", async () => {
      const confirmed = await openAdminConfirm("ยืนยันการลบข้อมูลแม่บ้าน", "ต้องการลบรายชื่อแม่บ้านนี้ใช่หรือไม่?", "ยืนยันลบ", true);
      if (confirmed) { AppStore.deleteStaff(b.dataset.id); renderManageView(); renderSpotPicker(); showAdminResult("ลบข้อมูลสำเร็จ", "ลบข้อมูลแม่บ้านเรียบร้อยแล้ว"); }
    }));
    bindClearSearch("adminStaffSearch", "clearAdminStaffSearch", renderAdminStaff);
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

  function renderLocStaffMultiList() {
    const state = AppStore.getState();
    const listEl = document.getElementById("locStaffMultiList");
    const countBadge = document.getElementById("locSelectedTeamCount");
    if (countBadge) {
      countBadge.textContent = `เลือกแล้ว ${selectedLocationStaffIds.length} คน`;
    }
    const q = (document.getElementById("locStaffSearchInput").value || "").trim().toLowerCase();
    const filtered = state.staff.filter((s) => {
      if (!q) return true;
      return (
        (s.name || "").toLowerCase().includes(q) ||
        (s.responsibleArea || "").toLowerCase().includes(q) ||
        (s.note || "").toLowerCase().includes(q)
      );
    });

    if (!filtered.length) {
      listEl.innerHTML = `<div class="team-empty-hint">ไม่พบรายชื่อแม่บ้านที่ค้นหา</div>`;
      return;
    }

    listEl.innerHTML = filtered
      .map((s) => {
        const checked = selectedLocationStaffIds.includes(s.id) ? "checked" : "";
        return `
          <label class="staff-check-item ${checked ? "is-checked" : ""}">
            <input type="checkbox" class="loc-staff-checkbox" value="${s.id}" ${checked}>
            ${s.photo ? `<img src="${s.photo}" alt="${s.name}" class="history-mini-avatar">` : `<i class="fa-solid fa-user-nurse"></i>`}
            <span class="staff-check-info">
              <strong>${s.name}</strong>
              <small>${s.note || s.responsibleArea || "สมาชิกทีมปฏิบัติงาน"}</small>
            </span>
          </label>
        `;
      })
      .join("");

    listEl.querySelectorAll(".loc-staff-checkbox").forEach((cb) => {
      cb.addEventListener("change", () => {
        if (cb.checked) {
          if (!selectedLocationStaffIds.includes(cb.value)) selectedLocationStaffIds.push(cb.value);
        } else {
          selectedLocationStaffIds = selectedLocationStaffIds.filter((id) => id !== cb.value);
        }
        renderLocStaffMultiList();
      });
    });
  }

  function renderEvalPhotoPreviews() {
    const wrap = document.getElementById("evalPhotoPreviewWrap");
    if (!wrap) return;
    wrap.innerHTML = currentEvalPhotoDataList.map((src, index) => `
      <div class="photo-preview-item"><img src="${src}" alt="ภาพประกอบ ${index + 1}">
        <button type="button" class="btn-danger-sm remove-one-eval-photo" data-index="${index}" aria-label="ลบภาพที่ ${index + 1}"><i class="fa-solid fa-trash"></i> ลบ</button>
      </div>`).join("");
    wrap.hidden = currentEvalPhotoDataList.length === 0;
    wrap.querySelectorAll(".remove-one-eval-photo").forEach((btn) => btn.addEventListener("click", () => {
      currentEvalPhotoDataList.splice(Number(btn.dataset.index), 1);
      currentEvalPhotoData = currentEvalPhotoDataList[0] || "";
      renderEvalPhotoPreviews();
    }));
  }

  function openLocationModal(locId) {
    const state = AppStore.getState();
    const loc = locId ? AppStore.getLocationById(locId) : null;
    document.getElementById("locationModalTitle").textContent = loc ? "แก้ไขจุดสแกน QR และสมาชิกทีม" : "เพิ่มจุดสแกน QR ใหม่";
    document.getElementById("locEditId").value = loc ? loc.id : "";
    document.getElementById("locNameInput").value = loc ? loc.name : "";

    const buildingInput = document.getElementById("locBuildingSelect");
    buildingInput.value = loc ? (loc.building || "") : "";

    const zoneInput = document.getElementById("locZoneInput");
    zoneInput.value = loc ? (loc.zone || "") : "";
    document.getElementById("zoneSuggestList").hidden = true;

    const formSel = document.getElementById("locFormSelect");
    formSel.innerHTML = state.forms.map((f) => `<option value="${f.id}">${f.title}</option>`).join("");
    if (loc) formSel.value = loc.formId;

    selectedLocationStaffIds = loc ? AppStore.normalizeLocationStaffIds(loc) : [];
    document.getElementById("locStaffSearchInput").value = "";
    renderLocStaffMultiList();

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
  // EXCEL EXPORT (รวมรายชื่อสมาชิกทีมทั้งหมด)
  // ==========================================
  function exportRecordsToExcel(records, fileName) {
    if (!records.length) {
      showToast("ไม่มีข้อมูลสำหรับส่งออก Excel");
      return;
    }
    const rows = records.map((ev, i) => {
      const loc = AppStore.getLocationById(ev.locationId);
      const members = getTeamMembersForEval(ev);
      const rating = getRatingLabelByAvg(Number(ev.avgScore));
      return {
        "ลำดับ": i + 1,
        "รหัสประเมิน": ev.id,
        "วันที่-เวลา": formatThaiDateTime(ev.timestamp),
        "รหัสจุด": loc ? loc.code : "-",
        "ชื่อพื้นที่": loc ? loc.name : "-",
        "โซน": getLocationZoneLabel(loc, ev),
        "ทีมแม่บ้านผู้รับผิดชอบ": formatTeamNames(members),
        "จำนวนสมาชิกในทีม": members.length || 0,
        "คะแนนเฉลี่ยทีม": Number(ev.avgScore).toFixed(2),
        "ระดับผลประเมิน": rating.text,
        "สถานะการแก้ไข": ev.resolved ? "เรียบร้อย" : "รอปรับปรุง",
        "ข้อเสนอแนะ": ev.comment || "-"
      };
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "รายงานผลการประเมินทีม");
    XLSX.writeFile(wb, fileName);
    showToast(`ดาวน์โหลด ${fileName} เรียบร้อย`);
  }

  // ==========================================
  // INIT & EVENT BINDINGS
  // ==========================================
  document.addEventListener("DOMContentLoaded", async () => {
    scheduleReportMonthRollover();
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && currentPeriodFilter === "thisMonth") renderReportsView();
    });
    AppStore.load();

    function refreshCurrentViewAfterCloudSync() {
      updateNeedsFixBanner();
      if (!document.getElementById("spotPickerView").hidden) {
        renderSpotPicker();
      }
      if (!document.getElementById("reportsView").hidden) {
        renderReportsView();
      }
      if (!document.getElementById("manageView").hidden) {
        renderManageView();
      }
    }

    const params = new URLSearchParams(window.location.search);
    const rawQrLoc = (params.get("loc") || params.get("location") || params.get("spot") || "").trim();

    if (window.AppStore && typeof window.AppStore.syncFromCloud === "function") {
      try {
        await window.AppStore.syncFromCloud();
        refreshCurrentViewAfterCloudSync();
      } catch (syncErr) {
        console.warn("Initial cloud sync skipped:", syncErr);
      }
    }

    // Resolve QR only after the first Cloud sync; otherwise locations may not be loaded yet.
    const enableQrGuestMode = (location) => {
      isQrGuestMode = true;
      isAdminUnlocked = false;
      document.body.classList.add("qr-guest-mode");
      const bottomNav = document.getElementById("bottomNavBar");
      if (bottomNav) {
        bottomNav.classList.add("hidden");
        bottomNav.hidden = true;
        bottomNav.style.display = "none";
      }
      document.querySelectorAll(".bottom-nav-btn").forEach((el) => {
        el.hidden = true;
        el.disabled = true;
      });
      document.querySelectorAll(".btn-back, .back-btn, #testModeBadge, .test-mode-badge").forEach((el) => {
        el.classList.add("hidden");
        el.style.display = "none";
      });
      updateHeaderRoleUI();
      openEvaluateForLocation(location.id, false);
    };

    if (rawQrLoc) {
      const normalizedQrLoc = rawQrLoc.toLowerCase();
      const matchedQrLoc = AppStore.getState().locations.find((loc) =>
        String(loc.id || "").toLowerCase() === normalizedQrLoc ||
        String(loc.code || "").toLowerCase() === normalizedQrLoc
      );
      if (matchedQrLoc) {
        enableQrGuestMode(matchedQrLoc);
      } else {
        // Invalid QR remains a restricted guest session; never expose admin navigation.
        isQrGuestMode = true;
        isAdminUnlocked = false;
        document.body.classList.add("qr-guest-mode");
        const bottomNav = document.getElementById("bottomNavBar");
        if (bottomNav) { bottomNav.hidden = true; bottomNav.style.display = "none"; }
        document.querySelectorAll(".bottom-nav-btn").forEach((el) => {
          el.hidden = true;
          el.disabled = true;
        });
        updateHeaderRoleUI();
        renderSpotPicker();
        const picker = document.getElementById("spotPickerView");
        if (picker && !picker.querySelector(".qr-invalid-notice")) {
          const notice = document.createElement("div");
          notice.className = "qr-invalid-notice";
          notice.style.cssText = "padding:12px 14px;margin:12px 0;border-radius:12px;background:#fff7ed;color:#9a3412;font-weight:600";
          notice.textContent = "ไม่พบจุดประเมินจาก QR Code นี้ กรุณาสแกน QR Code ของจุดประเมินอีกครั้ง";
          picker.prepend(notice);
        }
        switchView("spotPickerView");
      }
    } else {
      isQrGuestMode = false;
      document.body.classList.remove("qr-guest-mode");
      document.querySelectorAll(".bottom-nav-btn").forEach((el) => {
        el.hidden = false;
        el.disabled = false;
      });
      const bottomNav = document.getElementById("bottomNavBar");
      if (bottomNav) {
        bottomNav.classList.remove("hidden");
        bottomNav.hidden = false;
        bottomNav.style.display = "";
      }
      document.querySelectorAll(".btn-back, .back-btn, #testModeBadge, .test-mode-badge").forEach((el) => {
        el.classList.remove("hidden");
        el.style.display = "";
      });
      updateHeaderRoleUI();
      updateNeedsFixBanner();
      renderSpotPicker();
      switchView("spotPickerView");
    }
    setActiveBottomNav("evaluate");
    window.scrollTo(0, 0);
    // Reveal the app only after Cloud data and the requested QR/direct route are ready.
    document.documentElement.classList.remove("app-booting");

    if (window.CloudSync && typeof window.CloudSync.subscribeChanges === "function") {
      window.CloudSync.subscribeChanges(async () => {
        if (window.AppStore && typeof window.AppStore.syncFromCloud === "function") {
          await window.AppStore.syncFromCloud();
          refreshCurrentViewAfterCloudSync();
        }
      });
    }

    document.getElementById("spotSearchInput").addEventListener("input", renderSpotPicker);
    document.getElementById("locStaffSearchInput").addEventListener("input", renderLocStaffMultiList);
    document.getElementById("toggleAddZoneFormBtn")?.addEventListener("click", () => openZoneEditor());
    document.getElementById("zoneEditorForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const oldName = document.getElementById("zoneEditorOldName").value;
      const nextName = document.getElementById("zoneEditorName").value.trim();
      const result = oldName ? AppStore.renameZone(oldName, nextName) : AppStore.addZone(nextName);
      if (!result || !result.ok) { showAdminResult("บันทึกไม่สำเร็จ", (result && result.message) || "กรุณาตรวจสอบข้อมูล", false); return; }
      document.getElementById("zoneEditorModal").hidden = true;
      currentZoneFilter = "ALL";
      renderManageView(); renderSpotPicker();
      showAdminResult(oldName ? "แก้ไขประเภทสำเร็จ" : "เพิ่มประเภทสำเร็จ", oldName ? `เปลี่ยนชื่อเป็น “${result.zone}” เรียบร้อยแล้ว` : `เพิ่มประเภท “${result.zone}” เรียบร้อยแล้ว`);
    });

    const zoneInput = document.getElementById("locZoneInput");
    const zoneSuggest = document.getElementById("zoneSuggestList");
    zoneInput.addEventListener("input", () => {
      const q = zoneInput.value.trim().toLocaleLowerCase();
      const zones = q ? [...new Set(AppStore.getState().zones || [])].filter((z) => z.toLocaleLowerCase().includes(q)) : [];
      zoneSuggest.innerHTML = zones.map((z) => `<button type="button" class="autocomplete-option" data-zone="${z.replace(/\"/g, "&quot;")}">${z}</button>`).join("");
      zoneSuggest.hidden = !zones.length;
      zoneSuggest.querySelectorAll("button").forEach((btn) => btn.addEventListener("click", () => {
        zoneInput.value = btn.dataset.zone; zoneSuggest.hidden = true;
      }));
    });
    document.addEventListener("click", (event) => { if (!zoneSuggest.contains(event.target) && event.target !== zoneInput) zoneSuggest.hidden = true; });

    document.getElementById("backToPickerBtn").addEventListener("click", () => {
      renderSpotPicker();
      switchView("spotPickerView");
    });

    const processEvalPhotoFiles = async (fileInputOrFiles) => {
      const files = Array.isArray(fileInputOrFiles)
        ? fileInputOrFiles
        : [...(fileInputOrFiles.files || [])];
      if (!files.length) return;
      const submitBtn = document.querySelector('#dynamicEvalForm button[type="submit"]');
      isCompressingEvalPhoto = true;
      if (submitBtn) { submitBtn.disabled = true; submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> กำลังเตรียมรูปภาพ...'; }
      try {
        for (const file of files) {
          if (!file.type.startsWith("image/")) continue;
          const compressed = await compressImageFile(file, 640, 0.72);
          if (compressed) currentEvalPhotoDataList.push(compressed);
        }
        currentEvalPhotoData = currentEvalPhotoDataList[0] || "";
        renderEvalPhotoPreviews();
        if (!files.some((file) => file.type.startsWith("image/"))) showToast("กรุณาเลือกไฟล์รูปภาพ");
      } catch (error) {
        console.error("Preparing evaluation photos failed:", error);
        showToast("ไม่สามารถเตรียมรูปภาพได้ กรุณาลองอีกครั้ง");
      } finally {
        isCompressingEvalPhoto = false;
        if (!Array.isArray(fileInputOrFiles)) fileInputOrFiles.value = "";
        if (submitBtn) { submitBtn.disabled = false; submitBtn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> ส่งผลการประเมิน'; }
      }
    };

    document.getElementById("evalPhotoInput").addEventListener("change", (e) => processEvalPhotoFiles(e.target));
    document.getElementById("chooseEvalPhotoBtn").addEventListener("click", () => document.getElementById("evalPhotoInput").click());

    // Open the live device camera for the "ถ่ายภาพ" action instead of the gallery picker.
    const evalCameraModal = document.getElementById("evalCameraModal");
    const evalCameraVideo = document.getElementById("evalCameraVideo");
    let evalCameraStream = null;

    const stopEvalCamera = () => {
      if (evalCameraStream) {
        evalCameraStream.getTracks().forEach((track) => track.stop());
        evalCameraStream = null;
      }
      if (evalCameraVideo) evalCameraVideo.srcObject = null;
      if (evalCameraModal) evalCameraModal.hidden = true;
    };

    const openEvalCamera = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        showToast("อุปกรณ์หรือเบราว์เซอร์นี้ไม่รองรับการเปิดกล้อง กรุณาใช้ HTTPS และเบราว์เซอร์รุ่นล่าสุด");
        return;
      }
      try {
        evalCameraModal.hidden = false;
        document.getElementById("evalCameraMessage").textContent = "กำลังเปิดกล้อง...";
        evalCameraStream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" } }
        });
        evalCameraVideo.srcObject = evalCameraStream;
        await evalCameraVideo.play();
        document.getElementById("evalCameraMessage").textContent = "จัดภาพให้อยู่ในกรอบ แล้วกดถ่ายภาพ";
      } catch (error) {
        console.error("Opening evaluation camera failed:", error);
        stopEvalCamera();
        showToast("เปิดกล้องไม่สำเร็จ กรุณาอนุญาตการใช้กล้องในการตั้งค่าเบราว์เซอร์ แล้วลองอีกครั้ง");
      }
    };

    document.getElementById("takeEvalPhotoBtn").addEventListener("click", openEvalCamera);
    document.getElementById("closeEvalCameraBtn").addEventListener("click", stopEvalCamera);
    document.getElementById("cancelEvalCameraBtn").addEventListener("click", stopEvalCamera);
    evalCameraModal.addEventListener("click", (event) => {
      if (event.target === evalCameraModal) stopEvalCamera();
    });

    document.getElementById("captureEvalPhotoBtn").addEventListener("click", async () => {
      if (!evalCameraStream || !evalCameraVideo.videoWidth) {
        showToast("กล้องยังไม่พร้อม กรุณารอสักครู่");
        return;
      }
      const canvas = document.createElement("canvas");
      canvas.width = evalCameraVideo.videoWidth;
      canvas.height = evalCameraVideo.videoHeight;
      canvas.getContext("2d").drawImage(evalCameraVideo, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
      if (!blob) {
        showToast("ถ่ายภาพไม่สำเร็จ กรุณาลองอีกครั้ง");
        return;
      }
      const photoFile = new File([blob], `evaluation-${Date.now()}.jpg`, { type: "image/jpeg" });
      stopEvalCamera();
      await processEvalPhotoFiles([photoFile]);
    });

    document.getElementById("removeEvalPhotoBtn")?.addEventListener("click", () => {
      currentEvalPhotoDataList = []; currentEvalPhotoData = ""; renderEvalPhotoPreviews();
    });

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

        const assignment = AppStore.getLocationTeamInfo(loc.id, todayAttendanceKey());
        const teamSnapshot = assignment.members.map((m) => ({
          id: m.id,
          name: m.name,
          photo: m.photo || "",
          note: m.note || ""
        }));

        const savedRecord = AppStore.addEvaluation({
          locationId: loc.id,
          staffId: assignment.staff ? assignment.staff.id : "",
          teamStaffIds: assignment.activeStaffIds,
          teamSnapshot,
          teamReplacements: assignment.replacements,
          originalStaffId: assignment.isReplacement && assignment.originalStaff ? assignment.originalStaff.id : "",
          replacementForStaffId: assignment.isReplacement && assignment.originalStaff ? assignment.originalStaff.id : "",
          replacementForStaffName: formatReplacementSummary(assignment.replacements),
          attendanceStatusAtEvaluation: assignment.isReplacement ? assignment.status : "",
          formId: form ? form.id : "frm-general",
          avgScore,
          comment: (document.getElementById("evalComment").value || "").trim(),
          photo: currentEvalPhotoDataList[0] || currentEvalPhotoData || "",
          photos: [...currentEvalPhotoDataList],
          answers
        });

        const rating = getRatingLabelByAvg(savedRecord.avgScore);
        const members = getTeamMembersForEval(savedRecord);
        document.getElementById("successSummaryCard").innerHTML = `
          <div><strong>รหัสอ้างอิง:</strong> ${savedRecord.id}</div>
          <div><strong>จุดประเมิน:</strong> ${loc.name}</div>
          <div><strong>ทีมผู้รับผิดชอบ:</strong> ${formatTeamNames(members)}</div>
          ${savedRecord.replacementForStaffName ? `<div class="replacement-eval-notice compact"><strong>ปฏิบัติหน้าที่แทน (${savedRecord.replacementForStaffName})</strong></div>` : ""}
          <div><strong>คะแนนเฉลี่ยทีม:</strong> ${savedRecord.avgScore.toFixed(2)} / 4.00 (${rating.text})</div>
        `;

        const adminActionsEl = document.getElementById("successAdminActions");
        if (adminActionsEl) {
          if (isQrGuestMode) {
            const bottomNav = document.getElementById("bottomNavBar");
            if (bottomNav) {
              bottomNav.classList.add("hidden");
              bottomNav.hidden = true;
              bottomNav.style.display = "none";
            }
            adminActionsEl.hidden = false;
            adminActionsEl.style.display = "flex";
            const reportBtn = document.getElementById("goToReportAfterEvalBtn");
            if (reportBtn) {
              // ซ่อนปุ่มรายงานอย่างเด็ดขาดในโหมด QR Guest
              reportBtn.hidden = true;
              reportBtn.disabled = true;
              reportBtn.setAttribute("aria-hidden", "true");
              reportBtn.style.setProperty("display", "none", "important");
            }
            const nextBtn = document.getElementById("evalAnotherSpotBtn");
            if (nextBtn) nextBtn.textContent = "ประเมินจุดอื่น";
          } else {
            const reportBtn = document.getElementById("goToReportAfterEvalBtn");
            if (reportBtn) {
              reportBtn.hidden = false;
              reportBtn.disabled = false;
              reportBtn.removeAttribute("aria-hidden");
              reportBtn.style.removeProperty("display");
            }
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
      currentEvalLocationId = null;
      // QR guest จะยังคงเป็นผู้ประเมินทั่วไป และเลือกจุดถัดไปได้โดยไม่ต้องสแกนใหม่
      window.history.replaceState({}, "", window.location.pathname);
      if (isQrGuestMode) {
        document.body.classList.add("qr-guest-mode");
        const bottomNav = document.getElementById("bottomNavBar");
        if (bottomNav) {
          bottomNav.classList.add("hidden");
          bottomNav.hidden = true;
          bottomNav.style.display = "none";
        }
        document.querySelectorAll(".bottom-nav-btn").forEach((el) => { el.hidden = true; el.disabled = true; });
      } else {
        document.getElementById("bottomNavBar").classList.remove("hidden");
        document.getElementById("bottomNavBar").hidden = false;
        document.getElementById("bottomNavBar").style.display = "";
      }
      setActiveBottomNav("evaluate");
      renderSpotPicker();
      switchView("spotPickerView");
      window.scrollTo(0, 0);
    });


    document.getElementById("goToReportAfterEvalBtn").addEventListener("click", () => {
      setActiveBottomNav("reports");
      renderReportsView();
      switchView("reportsView");
    });

    document.querySelectorAll(".bottom-nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (isQrGuestMode) return;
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

    document.querySelectorAll(".period-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        currentPeriodFilter = chip.dataset.period;
        renderReportsView();
      });
    });

    ["repFilterLocation", "repFilterExactDay", "repFilterMonth", "repFilterDateFrom", "repFilterDateTo", "repFilterTimeFrom", "repFilterTimeTo"].forEach((id) => {
      document.getElementById(id).addEventListener("change", renderReportsView);
    });
    document.getElementById("openReportStaffFilterBtn").addEventListener("click", () => {
      document.getElementById("reportStaffFilterModal").hidden = false;
      document.getElementById("reportStaffFilterSearch").focus();
      renderReportStaffFilterResults();
    });
    document.getElementById("reportStaffFilterMode").addEventListener("change", renderReportStaffFilterResults);
    document.getElementById("reportStaffFilterSearch").addEventListener("input", renderReportStaffFilterResults);
    document.getElementById("clearReportStaffFilterBtn").addEventListener("click", () => {
      reportStaffScope = { type: "all", ids: [], label: "ทุกคน / ทุกทีม" };
      document.getElementById("reportStaffFilterSearch").value = "";
      document.getElementById("reportStaffFilterModal").hidden = true;
      renderReportsView();
    });
    document.querySelectorAll('[data-close-modal="reportStaffFilterModal"]').forEach((btn) => btn.addEventListener("click", () => {
      document.getElementById("reportStaffFilterModal").hidden = true;
    }));
    document.getElementById("reportStaffFilterModal").addEventListener("click", (e) => {
      if (e.target.id === "reportStaffFilterModal") e.currentTarget.hidden = true;
    });
    document.getElementById("resetReportFiltersBtn").addEventListener("click", () => {
      currentPeriodFilter = "thisMonth";
      reportStaffScope = { type: "all", ids: [], label: "ทุกคน / ทุกทีม" };
      document.getElementById("customDateRangeBox").hidden = true;
      ["repFilterLocation", "repFilterExactDay", "repFilterMonth", "repFilterDateFrom", "repFilterDateTo", "repFilterTimeFrom", "repFilterTimeTo", "reportStaffFilterSearch"].forEach((id) => {
        const field = document.getElementById(id); if (field) field.value = "";
      });
      renderReportsView();
    });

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

    document.getElementById("locationForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const submitButton = form.querySelector('[type="submit"]');
      if (submitButton && submitButton.disabled) return;
      if (submitButton) { submitButton.disabled = true; submitButton.dataset.originalText = submitButton.textContent; submitButton.textContent = "กำลังบันทึกและซิงค์..."; }
      try {
        const result = await AppStore.saveLocation({
          id: document.getElementById("locEditId").value || null,
          name: document.getElementById("locNameInput").value.trim(),
          building: document.getElementById("locBuildingSelect").value.trim(),
          zone: document.getElementById("locZoneInput").value.trim(),
          formId: document.getElementById("locFormSelect").value,
          staffIds: [...selectedLocationStaffIds]
        });
        if (!result || result.ok !== true) {
          const detail = result && result.error && result.error.message ? result.error.message : "ไม่สามารถยืนยันการบันทึกข้อมูลบน Cloud ได้ กรุณาตรวจสอบอินเทอร์เน็ตและการตั้งค่า Supabase แล้วกดบันทึกอีกครั้ง";
          showAdminResult("ซิงค์ข้อมูลไม่สำเร็จ", `ข้อมูลถูกเก็บไว้ในเครื่องนี้แล้ว แต่ยังไม่ยืนยันการซิงค์ไปยังอุปกรณ์อื่น: ${detail}`, false);
          return;
        }
        document.getElementById("locationModal").hidden = true;
        renderManageView();
        renderSpotPicker();
        showAdminResult("บันทึกจุดประเมินสำเร็จ", "บันทึกและยืนยันการซิงค์รายชื่อแม่บ้านผู้รับผิดชอบกับ Cloud เรียบร้อยแล้ว");
      } catch (error) {
        console.error("Save location/team failed:", error);
        showAdminResult("บันทึกไม่สำเร็จ", `ข้อมูลอาจถูกเก็บไว้ในเครื่องนี้แล้ว แต่เกิดข้อผิดพลาดระหว่างซิงค์: ${error && error.message ? error.message : "กรุณาลองใหม่"}`, false);
      } finally {
        if (submitButton) { submitButton.disabled = false; submitButton.textContent = submitButton.dataset.originalText || "บันทึก"; }
      }
    });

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
      showAdminResult("บันทึกชุดแบบประเมินสำเร็จ", "บันทึกชุดแบบประเมินเรียบร้อยแล้ว");
    });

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
      showAdminResult("บันทึกข้อมูลแม่บ้านสำเร็จ", "บันทึกข้อมูลและรูปภาพแม่บ้านเรียบร้อยแล้ว");
    });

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

    const multiSelectBar = document.getElementById("multiSelectActionBar");
  if (multiSelectBar && !document.getElementById("deleteSelectedEvalsBtn")) {
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.id = "deleteSelectedEvalsBtn";
    delBtn.textContent = "ลบที่เลือก";
    delBtn.style.cssText = "background:#dc2626;color:#ffffff;border:none;border-radius:8px;padding:6px 12px;font-size:12.5px;font-weight:600;cursor:pointer;";

    const executeDeleteEvaluations = async (idsToDelete) => {
      let deleteResult = { ok: false };
      try {
        if (typeof AppStore.deleteEvaluations === "function") {
          deleteResult = await AppStore.deleteEvaluations(idsToDelete);
        } else {
          const state = AppStore.getState();
          const idSet = new Set(idsToDelete);
          state.evaluations = (state.evaluations || []).filter((ev) => !idSet.has(ev.id));
          await AppStore.save();
          if (window.CloudSync && typeof window.CloudSync.deleteEvaluations === "function") {
            deleteResult = await window.CloudSync.deleteEvaluations(idsToDelete);
          }
        }
      } catch (err) {
        console.error("Cloud evaluation deletion error:", err);
      }

      selectedEvalIds.clear();
      isMultiSelectMode = false;
      updateMultiSelectUI();
      if (typeof renderReportsView === "function") renderReportsView();
      showToast(deleteResult.ok
        ? `ลบประวัติการประเมิน ${idsToDelete.length} รายการเรียบร้อยแล้ว`
        : "ลบในเครื่องแล้ว แต่ซิงค์กับ Cloud ไม่สำเร็จ กรุณาตรวจสอบการเชื่อมต่อ");
    };

    delBtn.addEventListener("click", () => {
      if (!selectedEvalIds.size) {
        showToast("กรุณาเลือกรายการประเมินที่ต้องการลบก่อน");
        return;
      }
      const idsToDelete = Array.from(selectedEvalIds);

      const oldConfirm = document.getElementById("confirmDeleteEvalsModal");
      if (oldConfirm) oldConfirm.remove();

      const modal = document.createElement("div");
      modal.id = "confirmDeleteEvalsModal";
      modal.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,0.55);z-index:10000;display:flex;align-items:center;justify-content:center;padding:16px;";
      modal.innerHTML = `
        <div style="background:#ffffff;width:100%;max-width:400px;border-radius:16px;padding:20px;box-shadow:0 20px 45px rgba(15,23,42,0.28);text-align:center;">
          <div style="width:48px;height:48px;border-radius:999px;background:#fee2e2;color:#dc2626;display:flex;align-items:center;justify-content:center;margin:0 auto 12px;font-size:20px;">
            <i class="fa-solid fa-trash-can"></i>
          </div>
          <div style="font-size:16px;font-weight:700;color:#0f172a;margin-bottom:6px;">ยืนยันการลบประวัติการประเมิน</div>
          <div style="font-size:13.5px;color:#475569;line-height:1.5;margin-bottom:18px;">
            คุณต้องการลบประวัติการประเมินที่เลือกจำนวน <strong style="color:#dc2626;">${idsToDelete.length} รายการ</strong> จริงใช่หรือไม่?<br>
            <span style="font-size:12px;color:#94a3b8;">เมื่อลบแล้วข้อมูลจะถูกลบออกจากระบบทันทีและไม่สามารถกู้คืนได้</span>
          </div>
          <div style="display:flex;gap:10px;justify-content:center;">
            <button type="button" id="cancelDeleteEvalsBtn" style="flex:1;padding:10px 14px;border-radius:10px;border:1px solid #cbd5e1;background:#ffffff;color:#334155;font-size:13.5px;font-weight:600;cursor:pointer;">ยกเลิก</button>
            <button type="button" id="confirmDeleteEvalsBtn" style="flex:1;padding:10px 14px;border-radius:10px;border:none;background:#dc2626;color:#ffffff;font-size:13.5px;font-weight:600;cursor:pointer;">ยืนยันการลบ</button>
          </div>
        </div>
      `;

      document.body.appendChild(modal);
      const closeModal = () => modal.remove();

      document.getElementById("cancelDeleteEvalsBtn").addEventListener("click", closeModal);
      modal.addEventListener("click", (e) => {
        if (e.target === modal) closeModal();
      });

      document.getElementById("confirmDeleteEvalsBtn").addEventListener("click", async () => {
        const confirmBtn = document.getElementById("confirmDeleteEvalsBtn");
        confirmBtn.disabled = true;
        confirmBtn.textContent = "กำลังลบ...";
        await executeDeleteEvaluations(idsToDelete);
        closeModal();
      });
    });

    multiSelectBar.appendChild(delBtn);
  }

  const qrResultBox = document.getElementById("qrScanResult") || document.getElementById("evalSuccessBox") || document.getElementById("submitSuccessBanner");
  if (qrResultBox && !document.getElementById("pickAnotherSpotAfterQrBtn")) {
    const nextSpotBtn = document.createElement("button");
    nextSpotBtn.type = "button";
    nextSpotBtn.id = "pickAnotherSpotAfterQrBtn";
    nextSpotBtn.textContent = "เลือกประเมินพื้นที่จุดอื่น";
    nextSpotBtn.style.cssText = "margin-top:10px;background:#0f766e;color:#ffffff;border:none;border-radius:10px;padding:10px 14px;font-size:13.5px;font-weight:600;cursor:pointer;";
    nextSpotBtn.addEventListener("click", () => {
      const params = new URLSearchParams(window.location.search);
      params.delete("loc");
      params.delete("spot");
      params.delete("qr");
      const nextUrl = `${window.location.pathname}${params.toString() ? "?" + params.toString() : ""}`;
      window.history.replaceState({}, "", nextUrl);
      if (typeof showView === "function") showView("pickerView");
      if (typeof renderSpotPicker === "function") renderSpotPicker();
    });
    qrResultBox.appendChild(nextSpotBtn);
  }
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.getElementById(btn.dataset.closeModal).hidden = true;
      });
    });
  });
})();
