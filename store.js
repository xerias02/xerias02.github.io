(function () {
  const STORAGE_KEY = "maid_qr_eval_system_v2";

  function cloneSeed() {
    return JSON.parse(JSON.stringify(window.SEED_DATA));
  }

  let db = null;

  function load() {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      try {
        db = JSON.parse(raw);
        if (!db.staff || !db.forms || !db.locations || !db.evaluations) {
          db = cloneSeed();
        }
      } catch (e) {
        db = cloneSeed();
      }
    } else {
      db = cloneSeed();
      save();
    }
    // รองรับฐานข้อมูลเดิม และเก็บรายการอาคาร/โซนที่ผู้ใช้เพิ่มเอง
    if (!Array.isArray(db.buildings)) db.buildings = [...(window.SEED_DATA.buildings || [])];
    if (!Array.isArray(db.zones)) db.zones = [...(window.SEED_DATA.zones || [])];
    if (!db.attendance || typeof db.attendance !== "object") db.attendance = {};
    (db.staff || []).forEach((staff) => {
      if (staff.phone === undefined) staff.phone = "";
      if (staff.responsibleArea === undefined) staff.responsibleArea = "";
      if (staff.note === undefined) staff.note = "";
    });
    (db.locations || []).forEach((loc) => {
      if (loc.building && !db.buildings.includes(loc.building)) db.buildings.push(loc.building);
      if (loc.zone && !db.zones.includes(loc.zone)) db.zones.push(loc.zone);
    });
    return db;
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    } catch (e) {
      console.warn("localStorage quota exceeded, stripping old photos to save:", e);
      try {
        if (db && Array.isArray(db.evaluations)) {
          for (let i = db.evaluations.length - 1; i >= 1; i--) {
            if (db.evaluations[i].photo) {
              db.evaluations[i].photo = "";
            }
          }
          localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
        }
      } catch (e2) {
        try {
          if (db && Array.isArray(db.evaluations) && db.evaluations[0]) {
            db.evaluations[0].photo = "";
            localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
          }
        } catch (e3) {
          console.error("Storage completely restricted:", e3);
        }
      }
    }
  }

  function resetToSeed() {
    db = cloneSeed();
    save();
    return db;
  }

  function getState() {
    if (!db) load();
    return db;
  }

  function getStaffById(id) {
    return getState().staff.find((s) => s.id === id) || null;
  }

  function getLocationById(id) {
    return getState().locations.find((l) => l.id === id) || null;
  }

  function getFormById(id) {
    return getState().forms.find((f) => f.id === id) || null;
  }

  // Staff CRUD (ซิงค์รูปภาพและชื่อเข้ากับประวัติการประเมินอัตโนมัติผ่าน staffId)
  function saveStaff(payload) {
    const state = getState();
    if (payload.id) {
      const idx = state.staff.findIndex((s) => s.id === payload.id);
      if (idx !== -1) {
        state.staff[idx] = {
          ...state.staff[idx],
          name: payload.name,
          phone: payload.phone || "",
          responsibleArea: payload.responsibleArea || "",
          note: payload.note || "",
          photo: payload.photo !== undefined ? payload.photo : state.staff[idx].photo
        };
      }
    } else {
      state.staff.push({
        id: "stf-" + Date.now(),
        name: payload.name,
        phone: payload.phone || "",
        responsibleArea: payload.responsibleArea || "",
        note: payload.note || "",
        photo: payload.photo || ""
      });
    }
    save();
  }

  function setAttendance(staffId, dateKey, status, replacementStaffId = "") {
    const state = getState();
    if (!state.attendance[staffId]) state.attendance[staffId] = {};
    if (status === "present") delete state.attendance[staffId][dateKey];
    else state.attendance[staffId][dateKey] = { status, replacementStaffId: replacementStaffId || "", updatedAt: new Date().toISOString() };
    save();
  }

  function getAttendanceRecord(staffId, dateKey) {
    const raw = getState().attendance[staffId] && getState().attendance[staffId][dateKey];
    if (!raw) return { status: "present", replacementStaffId: "" };
    // รองรับข้อมูล attendance รุ่นเก่าที่เก็บเป็นข้อความ
    if (typeof raw === "string") return { status: raw, replacementStaffId: "" };
    return { status: raw.status || "present", replacementStaffId: raw.replacementStaffId || "" };
  }

  function getAttendance(staffId, dateKey) {
    return getAttendanceRecord(staffId, dateKey).status;
  }

  function getEffectiveStaffForLocation(locationId, dateKey) {
    const loc = getLocationById(locationId);
    if (!loc || !loc.staffId) return { staff: null, originalStaff: null, isReplacement: false };
    const originalStaff = getStaffById(loc.staffId);
    const record = getAttendanceRecord(loc.staffId, dateKey);
    if ((record.status === "leave" || record.status === "absent") && record.replacementStaffId) {
      const replacement = getStaffById(record.replacementStaffId);
      if (replacement) return { staff: replacement, originalStaff, isReplacement: true, status: record.status };
    }
    return { staff: originalStaff, originalStaff, isReplacement: false, status: record.status };
  }

  function deleteStaff(id) {
    const state = getState();
    state.staff = state.staff.filter((s) => s.id !== id);
    state.locations.forEach((loc) => {
      if (loc.staffId === id) loc.staffId = "";
    });
    save();
  }

  // Location CRUD
  function saveLocation(payload) {
    const state = getState();
    // เพิ่มอาคาร/โซนใหม่ลงในรายการตัวเลือกโดยอัตโนมัติ (ไม่ต้องแก้โค้ด)
    if (payload.building && !state.buildings.includes(payload.building)) state.buildings.push(payload.building);
    if (payload.zone && !state.zones.includes(payload.zone)) state.zones.push(payload.zone);
    if (payload.id) {
      const idx = state.locations.findIndex((l) => l.id === payload.id);
      if (idx !== -1) {
        state.locations[idx] = { ...state.locations[idx], ...payload };
      }
    } else {
      const nextNum = String(state.locations.length + 1).padStart(2, "0");
      state.locations.push({
        id: "loc-" + Date.now(),
        code: "LOC-" + nextNum,
        name: payload.name,
        building: payload.building || "",
        zone: payload.zone,
        formId: payload.formId,
        staffId: payload.staffId || ""
      });
    }
    save();
  }

  function deleteLocation(id) {
    const state = getState();
    state.locations = state.locations.filter((l) => l.id !== id);
    save();
  }

  // Form CRUD
  function saveForm(payload) {
    const state = getState();
    if (payload.id) {
      const idx = state.forms.findIndex((f) => f.id === payload.id);
      if (idx !== -1) {
        state.forms[idx] = { ...state.forms[idx], ...payload };
      }
    } else {
      state.forms.push({
        id: "frm-" + Date.now(),
        title: payload.title,
        desc: payload.desc || "",
        questions: payload.questions || []
      });
    }
    save();
  }

  function deleteForm(id) {
    const state = getState();
    state.forms = state.forms.filter((f) => f.id !== id);
    save();
  }

  // Evaluations
  function addEvaluation(evalRecord) {
    const state = getState();
    const nextCode = "EV-" + (1000 + state.evaluations.length + 1);
    const hasLowItem = evalRecord.answers.some((a) => Number(a.score) <= 2);
    const needsFix = evalRecord.avgScore < 2.5 || hasLowItem;

    const record = {
      id: nextCode,
      locationId: evalRecord.locationId,
      staffId: evalRecord.staffId || "",
      originalStaffId: evalRecord.originalStaffId || "",
      replacementForStaffId: evalRecord.replacementForStaffId || "",
      replacementForStaffName: evalRecord.replacementForStaffName || "",
      attendanceStatusAtEvaluation: evalRecord.attendanceStatusAtEvaluation || "",
      formId: evalRecord.formId,
      timestamp: new Date().toISOString(),
      avgScore: Number(evalRecord.avgScore.toFixed(2)),
      resolved: !needsFix,
      comment: evalRecord.comment || "",
      photo: evalRecord.photo || "",
      answers: evalRecord.answers
    };
    state.evaluations.unshift(record);
    save();
    return record;
  }

  function markEvaluationResolved(evalId) {
    const state = getState();
    const item = state.evaluations.find((e) => e.id === evalId);
    if (item) {
      item.resolved = true;
      item.resolvedAt = new Date().toISOString();
      save();
    }
  }

  window.AppStore = {
    load,
    save,
    resetToSeed,
    getState,
    getStaffById,
    getLocationById,
    getFormById,
    saveStaff,
    setAttendance,
    getAttendance,
    getAttendanceRecord,
    getEffectiveStaffForLocation,
    deleteStaff,
    saveLocation,
    deleteLocation,
    saveForm,
    deleteForm,
    addEvaluation,
    markEvaluationResolved
  };
})();
