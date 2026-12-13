(function () {
  const STORAGE_KEY = "maid_qr_eval_system_v2";

  function cloneSeed() {
    return JSON.parse(JSON.stringify(window.SEED_DATA));
  }

  let db = null;

  function normalizeZoneName(value) {
    return String(value == null ? "" : value).normalize("NFKC").trim().replace(/\s+/g, " ");
  }

  function zoneKey(value) {
    return normalizeZoneName(value).toLocaleLowerCase();
  }

  function normalizeLocationStaffIds(loc) {
    if (!loc) return [];
    if (Array.isArray(loc.staffIds)) {
      return [...new Set(loc.staffIds.filter(Boolean))];
    }
    return loc.staffId ? [loc.staffId] : [];
  }

  function buildStaffSnapshot(staff) {
    if (!staff) return null;
    return {
      id: staff.id,
      name: staff.name || "ไม่ระบุ",
      photo: staff.photo || "",
      note: staff.note || ""
    };
  }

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

    if (!Array.isArray(db.buildings)) db.buildings = [...(window.SEED_DATA.buildings || [])];
    if (!Array.isArray(db.zones)) db.zones = [...(window.SEED_DATA.zones || [])];
    if (!db.attendance || typeof db.attendance !== "object") db.attendance = {};
    if (!Array.isArray(db.deletedEvaluationIds)) db.deletedEvaluationIds = [];
    if (!Array.isArray(db.deletedLocationIds)) db.deletedLocationIds = [];
    if (!Array.isArray(db.deletedFormIds)) db.deletedFormIds = [];
    if (!Array.isArray(db.deletedStaffIds)) db.deletedStaffIds = [];
    if (!Array.isArray(db.deletedZoneNames)) db.deletedZoneNames = [];
    if (!Array.isArray(db.restoredZoneNames)) db.restoredZoneNames = [];
    // An explicit re-creation must override an older deletion tombstone that
    // may still exist in another device's cached/cloud snapshot.
    db.deletedZoneNames = [...new Set(db.deletedZoneNames.map(normalizeZoneName).filter(Boolean))];
    db.restoredZoneNames = [...new Set(db.restoredZoneNames.map(normalizeZoneName).filter(Boolean))];
    const restoredZoneKeys = new Set(db.restoredZoneNames.map(zoneKey));
    const deletedZoneKeys = new Set(db.deletedZoneNames.map(zoneKey).filter((key) => !restoredZoneKeys.has(key)));
    const uniqueZones = new Map();
    db.zones.map(normalizeZoneName).filter(Boolean).forEach((zone) => {
      if (!deletedZoneKeys.has(zoneKey(zone)) && !uniqueZones.has(zoneKey(zone))) uniqueZones.set(zoneKey(zone), zone);
    });
    db.zones = [...uniqueZones.values()];

    (db.staff || []).forEach((staff) => {
      if (staff.phone === undefined) staff.phone = "";
      if (staff.responsibleArea === undefined) staff.responsibleArea = "";
      if (staff.note === undefined) staff.note = "";
    });

    (db.locations || []).forEach((loc) => {
      if (loc.building && !db.buildings.includes(loc.building)) db.buildings.push(loc.building);
      // Do not recreate deleted categories from historical location labels.
      // Keep the location record but detach it from a deleted category.
      if (loc.zone && deletedZoneKeys.has(zoneKey(loc.zone))) loc.zone = "";
      const ids = normalizeLocationStaffIds(loc);
      loc.staffIds = ids;
      loc.staffId = ids[0] || "";
    });

    return db;
  }

  let isApplyingRemoteState = false;

  function pushSystemStateToCloud() {
    if (isApplyingRemoteState || !db) return Promise.resolve({ ok: true });
    if (window.CloudSync && typeof window.CloudSync.saveSystemState === "function") {
      const cleanState = JSON.parse(JSON.stringify(db));
      cleanState.evaluations = (cleanState.evaluations || []).filter(
        (ev) => ev && ev.id !== "SYSTEM_STATE_SYNC"
      );
      return window.CloudSync.saveSystemState(cleanState);
    }
    return Promise.resolve({ ok: false });
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    } catch (e) {
      console.warn("localStorage quota exceeded, stripping old photos to save:", e);
      try {
        if (db && Array.isArray(db.evaluations)) {
          for (let i = db.evaluations.length - 1; i >= 1; i--) {
            if (db.evaluations[i].photo || (Array.isArray(db.evaluations[i].photos) && db.evaluations[i].photos.length)) {
              db.evaluations[i].photo = "";
              db.evaluations[i].photos = [];
            }
          }
          localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
        }
      } catch (e2) {
        try {
          if (db && Array.isArray(db.evaluations) && db.evaluations[0]) {
            db.evaluations[0].photo = "";
            db.evaluations[0].photos = [];
            localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
          }
        } catch (e3) {
          console.error("Storage completely restricted:", e3);
        }
      }
    }
    return pushSystemStateToCloud();
  }

  async function deleteEvaluations(ids) {
    const state = getState();
    const uniqueIds = [...new Set((ids || []).filter(Boolean).map(String))];
    if (!uniqueIds.length) return { ok: false, error: new Error("ไม่มีรายการที่เลือก") };

    if (!Array.isArray(state.deletedEvaluationIds)) state.deletedEvaluationIds = [];
    state.deletedEvaluationIds = [...new Set([...state.deletedEvaluationIds.map(String), ...uniqueIds])];
    const idSet = new Set(uniqueIds);
    state.evaluations = (state.evaluations || []).filter((ev) => !idSet.has(String(ev.id)));

    // Keep a local tombstone immediately, then persist it to the shared state before
    // removing the authoritative evaluation rows from Supabase.
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (storageError) {
      console.warn("Could not persist local deletion marker:", storageError);
    }

    let stateResult = { ok: false, error: new Error("ไม่พบระบบ Cloud Sync") };
    let deleteResult = { ok: false, error: new Error("ไม่พบระบบ Cloud Sync") };
    if (window.CloudSync && typeof window.CloudSync.saveSystemState === "function") {
      stateResult = await window.CloudSync.saveSystemState(state);
    }
    if (window.CloudSync && typeof window.CloudSync.deleteEvaluations === "function") {
      deleteResult = await window.CloudSync.deleteEvaluations(uniqueIds);
    } else if (window.CloudSync && typeof window.CloudSync.deleteEvaluation === "function") {
      deleteResult = { ok: true };
      for (const id of uniqueIds) {
        const result = await window.CloudSync.deleteEvaluation(id);
        if (!result || result.ok !== true) {
          deleteResult = result || { ok: false };
          break;
        }
      }
    }

    // Never report success unless the remote delete has been confirmed.
    return {
      ok: Boolean(deleteResult && deleteResult.ok === true),
      stateResult,
      deleteResult
    };
  }

  function resetToSeed() {
    db = cloneSeed();
    (db.locations || []).forEach((loc) => {
      const ids = normalizeLocationStaffIds(loc);
      loc.staffIds = ids;
      loc.staffId = ids[0] || "";
    });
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
    if (typeof raw === "string") return { status: raw, replacementStaffId: "" };
    return { status: raw.status || "present", replacementStaffId: raw.replacementStaffId || "" };
  }

  function getAttendance(staffId, dateKey) {
    return getAttendanceRecord(staffId, dateKey).status;
  }

  function getLocationTeamInfo(locationId, dateKey) {
    const loc = getLocationById(locationId);
    if (!loc) {
      return {
        staff: null,
        originalStaff: null,
        isReplacement: false,
        status: "present",
        members: [],
        baseStaffIds: [],
        activeStaffIds: [],
        replacements: []
      };
    }

    const baseStaffIds = normalizeLocationStaffIds(loc);
    const activeStaffIds = [];
    const replacements = [];

    baseStaffIds.forEach((sid) => {
      const baseStaff = getStaffById(sid);
      const att = dateKey ? getAttendanceRecord(sid, dateKey) : { status: "present", replacementStaffId: "" };
      if ((att.status === "leave" || att.status === "absent") && att.replacementStaffId) {
        const repStaff = getStaffById(att.replacementStaffId);
        if (repStaff) {
          if (!activeStaffIds.includes(repStaff.id)) activeStaffIds.push(repStaff.id);
          replacements.push({
            forStaffId: sid,
            forStaffName: baseStaff ? baseStaff.name : "ไม่ระบุ",
            byStaffId: repStaff.id,
            byStaffName: repStaff.name,
            status: att.status
          });
          return;
        }
      }
      if (baseStaff && !activeStaffIds.includes(baseStaff.id)) {
        activeStaffIds.push(baseStaff.id);
      }
    });

    const members = activeStaffIds.map((id) => getStaffById(id)).filter(Boolean);
    const firstReplacement = replacements[0] || null;
    const primaryOriginal = firstReplacement
      ? getStaffById(firstReplacement.forStaffId)
      : (baseStaffIds.length ? getStaffById(baseStaffIds[0]) : null);

    return {
      staff: members[0] || null,
      originalStaff: primaryOriginal,
      isReplacement: replacements.length > 0,
      status: firstReplacement ? firstReplacement.status : "present",
      members,
      baseStaffIds,
      activeStaffIds,
      replacements
    };
  }

  function getEffectiveStaffForLocation(locationId, dateKey) {
    return getLocationTeamInfo(locationId, dateKey);
  }

  function deleteStaff(id) {
    const state = getState();
    state.deletedStaffIds = [...new Set([...(state.deletedStaffIds || []), String(id)])];
    state.staff = state.staff.filter((s) => s.id !== id);
    state.locations.forEach((loc) => {
      const nextIds = normalizeLocationStaffIds(loc).filter((sid) => sid !== id);
      loc.staffIds = nextIds;
      loc.staffId = nextIds[0] || "";
    });
    save();
  }

  function saveLocation(payload) {
    const state = getState();
    if (payload.id) state.deletedLocationIds = (state.deletedLocationIds || []).filter((id) => String(id) !== String(payload.id));
    if (payload.building && !state.buildings.includes(payload.building)) state.buildings.push(payload.building);
    if (payload.zone) {
      const zoneName = normalizeZoneName(payload.zone);
      state.deletedZoneNames = (state.deletedZoneNames || []).filter((name) => zoneKey(name) !== zoneKey(zoneName));
      state.restoredZoneNames = [...new Set([...(state.restoredZoneNames || []).filter((name) => zoneKey(name) !== zoneKey(zoneName)), zoneName])];
      if (!state.zones.some((item) => zoneKey(item) === zoneKey(zoneName))) state.zones.push(zoneName);
      payload.zone = zoneName;
    }

    const normalizedStaffIds = Array.isArray(payload.staffIds)
      ? [...new Set(payload.staffIds.filter(Boolean))]
      : (payload.staffId ? [payload.staffId] : []);

    if (payload.id) {
      const idx = state.locations.findIndex((l) => l.id === payload.id);
      if (idx !== -1) {
        state.locations[idx] = {
          ...state.locations[idx],
          ...payload,
          staffIds: normalizedStaffIds,
          staffId: normalizedStaffIds[0] || ""
        };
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
        staffIds: normalizedStaffIds,
        staffId: normalizedStaffIds[0] || ""
      });
    }
    save();
  }

  function addZone(zone) {
    const state = getState();
    const name = normalizeZoneName(zone);
    if (!name) return { ok: false, message: "กรุณาระบุชื่อประเภทพื้นที่" };
    const exists = (state.zones || []).some((item) => zoneKey(item) === zoneKey(name));
    if (exists) return { ok: false, message: "มีประเภทพื้นที่นี้อยู่แล้ว" };
    state.zones = [...(state.zones || []), name].sort((a, b) => a.localeCompare(b, "th"));
    state.deletedZoneNames = (state.deletedZoneNames || []).filter((item) => zoneKey(item) !== zoneKey(name));
    state.restoredZoneNames = [...new Set([...(state.restoredZoneNames || []).filter((item) => zoneKey(item) !== zoneKey(name)), name])];
    save();
    return { ok: true, zone: name };
  }

  function renameZone(oldZone, newZone) {
    const state = getState();
    const oldName = normalizeZoneName(oldZone);
    const newName = normalizeZoneName(newZone);
    if (!oldName || !newName) return { ok: false, message: "กรุณาระบุชื่อประเภทพื้นที่" };
    if (zoneKey(oldName) === zoneKey(newName)) return { ok: false, message: "ไม่มีการเปลี่ยนแปลงชื่อประเภท" };
    if ((state.zones || []).some((item) => zoneKey(item) === zoneKey(newName))) return { ok: false, message: "มีประเภทพื้นที่ชื่อนี้อยู่แล้ว" };
    if (!(state.zones || []).some((item) => zoneKey(item) === zoneKey(oldName))) return { ok: false, message: "ไม่พบประเภทพื้นที่เดิม" };
    state.zones = (state.zones || []).map((item) => zoneKey(item) === zoneKey(oldName) ? newName : normalizeZoneName(item)).sort((a, b) => a.localeCompare(b, "th"));
    (state.locations || []).forEach((loc) => { if (zoneKey(loc.zone) === zoneKey(oldName)) loc.zone = newName; });
    state.deletedZoneNames = [...new Set([...(state.deletedZoneNames || []).filter((item) => zoneKey(item) !== zoneKey(newName)), oldName])];
    state.restoredZoneNames = [...new Set([...(state.restoredZoneNames || []).filter((item) => zoneKey(item) !== zoneKey(newName)), newName])];
    save();
    return { ok: true, zone: newName };
  }

  function deleteZone(zone) {
    const state = getState();
    const name = normalizeZoneName(zone);
    if (!name) return { ok: false, message: "ไม่พบชื่อประเภทพื้นที่" };
    const exists = (state.zones || []).some((item) => zoneKey(item) === zoneKey(name));
    if (!exists) return { ok: false, message: "ไม่พบประเภทพื้นที่นี้ หรือถูกลบไปแล้ว" };

    // Preserve evaluation locations, but detach them from the deleted category.
    // This makes every category deletable without silently deleting assessment data.
    (state.locations || []).forEach((loc) => {
      if (zoneKey(loc.zone) === zoneKey(name)) loc.zone = "";
    });
    state.zones = (state.zones || []).filter((item) => zoneKey(item) !== zoneKey(name));
    state.restoredZoneNames = (state.restoredZoneNames || []).filter((item) => zoneKey(item) !== zoneKey(name));
    state.deletedZoneNames = [...new Set([...(state.deletedZoneNames || []).filter((item) => zoneKey(item) !== zoneKey(name)), name])];
    save();
    return { ok: true };
  }

  function deleteLocation(id) {
    const state = getState();
    state.deletedLocationIds = [...new Set([...(state.deletedLocationIds || []), String(id)])];
    state.locations = state.locations.filter((l) => l.id !== id);
    save();
  }

  function saveForm(payload) {
    const state = getState();
    if (payload.id) state.deletedFormIds = (state.deletedFormIds || []).filter((id) => String(id) !== String(payload.id));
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
    state.deletedFormIds = [...new Set([...(state.deletedFormIds || []), String(id)])];
    state.forms = state.forms.filter((f) => f.id !== id);
    save();
  }

  function addEvaluation(evalRecord) {
    const state = getState();
    // ใช้รหัสเฉพาะต่อการประเมินแต่ละครั้ง ป้องกันรหัสชนกันเมื่อหลายอุปกรณ์บันทึกพร้อมกัน
    const createUniqueEvaluationId = () => {
      let id = "";
      do {
        const randomPart = (typeof crypto !== "undefined" && crypto.randomUUID)
          ? crypto.randomUUID()
          : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
        id = `EV-${randomPart}`;
      } while (state.evaluations.some((item) => item && item.id === id));
      return id;
    };
    const hasLowItem = evalRecord.answers.some((a) => Number(a.score) <= 2);
    const needsFix = evalRecord.avgScore < 2.5 || hasLowItem;

    const snapshotMembers = Array.isArray(evalRecord.teamSnapshot) && evalRecord.teamSnapshot.length
      ? evalRecord.teamSnapshot.map(buildStaffSnapshot).filter(Boolean)
      : (Array.isArray(evalRecord.teamStaffIds) ? evalRecord.teamStaffIds : [])
          .map((id) => buildStaffSnapshot(getStaffById(id)))
          .filter(Boolean);

    const teamStaffIds = snapshotMembers.map((m) => m.id);

    const record = {
      id: createUniqueEvaluationId(),
      locationId: evalRecord.locationId,
      locationName: (getLocationById(evalRecord.locationId) || {}).name || evalRecord.locationName || "",
      staffId: teamStaffIds[0] || evalRecord.staffId || "",
      teamStaffIds,
      teamSnapshot: snapshotMembers,
      teamReplacements: Array.isArray(evalRecord.teamReplacements) ? evalRecord.teamReplacements : [],
      originalStaffId: evalRecord.originalStaffId || "",
      replacementForStaffId: evalRecord.replacementForStaffId || "",
      replacementForStaffName: evalRecord.replacementForStaffName || "",
      attendanceStatusAtEvaluation: evalRecord.attendanceStatusAtEvaluation || "",
      formId: evalRecord.formId,
      timestamp: new Date().toISOString(),
      avgScore: Number(evalRecord.avgScore.toFixed(2)),
      resolved: !needsFix,
      comment: evalRecord.comment || "",
      photo: evalRecord.photo || (Array.isArray(evalRecord.photos) ? evalRecord.photos[0] : "") || "",
      photos: Array.isArray(evalRecord.photos) ? [...evalRecord.photos] : (evalRecord.photo ? [evalRecord.photo] : []),
      answers: evalRecord.answers
    };
    state.evaluations.unshift(record);
    save();
    if (window.CloudSync && typeof window.CloudSync.saveEvaluation === "function") {
      window.CloudSync.saveEvaluation(record);
    }
    return record;
  }

  function markEvaluationResolved(evalId) {
    const state = getState();
    const item = state.evaluations.find((e) => e.id === evalId);
    if (item) {
      item.resolved = true;
      item.resolvedAt = new Date().toISOString();
      save();
      if (window.CloudSync && typeof window.CloudSync.updateEvaluation === "function") {
        window.CloudSync.updateEvaluation(item);
      } 
    }
  }
  async function syncFromCloud() {
    const current = getState();
    if (!window.CloudSync || typeof window.CloudSync.loadEvaluations !== "function") {
      return current.evaluations;
    }

    const [remoteStatePack, remoteEvals] = await Promise.all([
      typeof window.CloudSync.loadSystemState === "function"
        ? window.CloudSync.loadSystemState()
        : Promise.resolve(null),
      window.CloudSync.loadEvaluations()
    ]);

    isApplyingRemoteState = true;
    try {
      if (remoteStatePack && remoteStatePack.state && typeof remoteStatePack.state === "object") {
        const rs = remoteStatePack.state;
        db = {
          ...cloneSeed(),
          ...rs,
          staff: Array.isArray(rs.staff) ? rs.staff : current.staff,
          forms: Array.isArray(rs.forms) ? rs.forms : current.forms,
          locations: Array.isArray(rs.locations) ? rs.locations : current.locations,
          buildings: Array.isArray(rs.buildings) ? rs.buildings : current.buildings,
          zones: Array.isArray(rs.zones) ? rs.zones : current.zones,
          attendance: rs.attendance && typeof rs.attendance === "object" ? rs.attendance : current.attendance,
          // Evaluation rows are authoritative in public.evaluations. Ignore the
          // legacy copy embedded in SYSTEM_STATE_SYNC to prevent deleted rows returning.
          evaluations: current.evaluations,
          deletedEvaluationIds: Array.isArray(rs.deletedEvaluationIds)
            ? [...new Set([...(current.deletedEvaluationIds || []), ...rs.deletedEvaluationIds])]
            : (current.deletedEvaluationIds || []),
          deletedZoneNames: [...new Set([...(current.deletedZoneNames || []), ...(Array.isArray(rs.deletedZoneNames) ? rs.deletedZoneNames : [])].map(String))],
          restoredZoneNames: [...new Set([...(current.restoredZoneNames || []), ...(Array.isArray(rs.restoredZoneNames) ? rs.restoredZoneNames : [])].map(String))]
        };
        const restoredZones = new Set(db.restoredZoneNames.map(String));
        const deletedZones = new Set(db.deletedZoneNames.map(String).filter((name) => !restoredZones.has(name)));
        db.zones = [...new Set((db.zones || []).map(String))].filter((zone) => !deletedZones.has(zone));

        (db.locations || []).forEach((loc) => {
          const ids = normalizeLocationStaffIds(loc);
          loc.staffIds = ids;
          loc.staffId = ids[0] || "";
        });
      }

      // A successful cloud read is the single source of truth for evaluations.
      // Do not merge cached/local rows back in: that resurrects records deleted on
      // another device. null means the cloud read failed; [] means it is truly empty.
      if (Array.isArray(remoteEvals)) {
        const deletedIds = new Set((db.deletedEvaluationIds || []).map(String));
        db.evaluations = remoteEvals
          .filter((item) => item && item.id && item.id !== "SYSTEM_STATE_SYNC" && !deletedIds.has(String(item.id)))
          .sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));
      }

      // Resolve historical location IDs against the shared location directory.
      const locationsById = new Map((db.locations || []).map((loc) => [String(loc.id), loc]));
      (db.evaluations || []).forEach((ev) => {
        const locationId = String(ev.locationId || ev.location_id || "");
        const location = locationsById.get(locationId);
        if (location && location.name) {
          ev.locationName = location.name;
        } else if (!ev.locationName || ev.locationName === locationId || /^loc-\d+$/.test(String(ev.locationName))) {
          ev.locationName = "พื้นที่ไม่ระบุ";
        }
      });

      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
      } catch (e) {
        console.warn("Local cache save skipped:", e);
      }
    } finally {
      isApplyingRemoteState = false;
    }

    return db.evaluations;
  }

  window.AppStore = {syncFromCloud,
    load,
    save,
    resetToSeed,
    getState,
    getStaffById,
    getLocationById,
    getFormById,
    normalizeLocationStaffIds,
    getLocationTeamInfo,
    saveStaff,
    setAttendance,
    getAttendance,
    getAttendanceRecord,
    getEffectiveStaffForLocation,
    deleteStaff,
    saveLocation,
    deleteLocation,
    addZone,
    renameZone,
    deleteZone,
    saveForm,
    deleteForm,
    addEvaluation,
    deleteEvaluations,
    markEvaluationResolved
  };
})();
