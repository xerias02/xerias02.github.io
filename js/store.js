(function () {
  const STORAGE_KEY = "maid_qr_eval_system_v2";

  function cloneSeed() {
    return JSON.parse(JSON.stringify(window.SEED_DATA));
  }

  let db = null;

  // Original demo maid records shipped in seed-data.js. Keep this registry only
  // for one-way migration of old local/cloud snapshots; never use it to seed UI data.
  const LEGACY_SEED_STAFF = {
    "stf-1": { name: "คุณสมศรี รักงาน", photo: "assets/maids/maid-01.jpg" },
    "stf-2": { name: "คุณนภา สะอาดตา", photo: "assets/maids/maid-02.jpg" },
    "stf-3": { name: "คุณมาลี ใจดี", photo: "assets/maids/maid-03.jpg" },
    "stf-4": { name: "คุณวิไล เพียรทำ", photo: "assets/maids/maid-04.jpg" },
    "stf-5": { name: "คุณอรทัย ไวงาน", photo: "assets/maids/maid-05.jpg" },
    "stf-6": { name: "คุณดวงใจ ใส่ใจ", photo: "assets/maids/maid-06.jpg" },
    "stf-7": { name: "คุณรัตนา เนี้ยบทุกจุด", photo: "assets/maids/maid-07.jpg" },
    "stf-8": { name: "คุณกัญญา พร้อมลุย", photo: "assets/maids/maid-08.jpg" }
  };

  function normalizeStaffName(value) {
    return String(value == null ? "" : value).normalize("NFKC").trim().replace(/\s+/g, " ");
  }

  function cleanLegacySeedStaff(state) {
    if (!state || typeof state !== "object") return false;
    if (!Array.isArray(state.staff)) state.staff = [];
    if (!Array.isArray(state.deletedStaffIds)) state.deletedStaffIds = [];
    let changed = false;
    const deleted = new Set(state.deletedStaffIds.map(String));
    const kept = [];

    state.staff.forEach((person) => {
      if (!person || !person.id) { if (person) kept.push(person); return; }
      const id = String(person.id);
      if (deleted.has(id)) { changed = true; return; }
      const legacy = LEGACY_SEED_STAFF[id];
      if (!legacy) { kept.push(person); return; }
      // An untouched sample name is demo data: tombstone it so old Cloud snapshots
      // and other devices cannot reintroduce it after this migration.
      if (normalizeStaffName(person.name) === normalizeStaffName(legacy.name)) {
        deleted.add(id);
        changed = true;
        return;
      }
      // A renamed record is a real user edit: retain its ID, name, notes and
      // assignments, but clear the bundled demo portrait if it is still attached.
      if (String(person.photo || "").split(/[?#]/)[0] === legacy.photo) {
        person.photo = "";
        changed = true;
      }
      kept.push(person);
    });

    if (kept.length !== state.staff.length) changed = true;
    state.staff = kept;
    const nextDeleted = [...deleted];
    if (JSON.stringify(nextDeleted) !== JSON.stringify(state.deletedStaffIds.map(String))) changed = true;
    state.deletedStaffIds = nextDeleted;

    const deletedSet = new Set(nextDeleted);
    (state.locations || []).forEach((loc) => {
      if (!loc) return;
      const oldIds = normalizeLocationStaffIds(loc).map(String);
      const nextIds = oldIds.filter((id) => !deletedSet.has(id));
      if (JSON.stringify(oldIds) !== JSON.stringify(nextIds)) changed = true;
      loc.staffIds = nextIds;
      loc.staffId = nextIds[0] || "";
    });

    // Remove demo identities from cached historical team snapshots as well.
    // Real snapshots for renamed/current staff remain and are resolved from live data in app.js.
    (state.evaluations || []).forEach((ev) => {
      if (!ev) return;
      const beforeIds = Array.isArray(ev.teamStaffIds) ? ev.teamStaffIds.map(String) : [];
      const afterIds = beforeIds.filter((id) => !deletedSet.has(id));
      if (JSON.stringify(beforeIds) !== JSON.stringify(afterIds)) changed = true;
      if (Array.isArray(ev.teamStaffIds)) ev.teamStaffIds = afterIds;
      if (ev.staffId && deletedSet.has(String(ev.staffId))) { ev.staffId = ""; changed = true; }
      if (Array.isArray(ev.teamSnapshot)) {
        const before = ev.teamSnapshot.length;
        ev.teamSnapshot = ev.teamSnapshot.filter((snap) => {
          if (!snap) return false;
          const sid = String(snap.id || snap.staffId || snap.staff_id || snap.maidId || "");
          if (sid && deletedSet.has(sid)) return false;
          const legacyById = LEGACY_SEED_STAFF[sid];
          const name = normalizeStaffName(snap.name || snap.staffName || snap.staff_name || snap.fullName || "");
          const isUntouchedDemo = legacyById && name === normalizeStaffName(legacyById.name);
          const isOrphanDemoName = !sid && Object.values(LEGACY_SEED_STAFF).some((item) => name === normalizeStaffName(item.name));
          if (isUntouchedDemo || isOrphanDemoName) return false;
          if (legacyById && String(snap.photo || snap.avatar || "").split(/[?#]/)[0] === legacyById.photo) {
            snap.photo = "";
            if (snap.avatar) snap.avatar = "";
          }
          return true;
        });
        if (ev.teamSnapshot.length !== before) changed = true;
      }
    });
    return changed;
  }

  function normalizeZoneName(value) {
    return String(value == null ? "" : value).normalize("NFKC").trim().replace(/\s+/g, " ");
  }

  function zoneKey(value) {
    return normalizeZoneName(value).toLocaleLowerCase();
  }

  function recordZoneChange(state, name, action) {
    const key = zoneKey(name);
    if (!key) return;
    if (!state.zoneChanges || typeof state.zoneChanges !== "object" || Array.isArray(state.zoneChanges)) state.zoneChanges = {};
    state.zoneChanges[key] = { name: normalizeZoneName(name), action, updatedAt: new Date().toISOString() };
  }

  function applyZoneState(state) {
    if (!Array.isArray(state.zones)) state.zones = [];
    if (!Array.isArray(state.deletedZoneNames)) state.deletedZoneNames = [];
    if (!Array.isArray(state.restoredZoneNames)) state.restoredZoneNames = [];
    if (!state.zoneChanges || typeof state.zoneChanges !== "object" || Array.isArray(state.zoneChanges)) state.zoneChanges = {};

    // Migrate legacy name-only markers. When old snapshots contain both markers
    // without timestamps, deletion wins; a new explicit add/rename writes a newer event.
    const legacyDeleted = new Set(state.deletedZoneNames.map(zoneKey).filter(Boolean));
    const legacyRestored = new Set(state.restoredZoneNames.map(zoneKey).filter(Boolean));
    const allLegacyKeys = new Set([...legacyDeleted, ...legacyRestored]);
    allLegacyKeys.forEach((key) => {
      if (!state.zoneChanges[key]) {
        const name = state.deletedZoneNames.find((v) => zoneKey(v) === key)
          || state.restoredZoneNames.find((v) => zoneKey(v) === key) || key;
        state.zoneChanges[key] = { name: normalizeZoneName(name), action: legacyDeleted.has(key) ? "deleted" : "active", updatedAt: "1970-01-01T00:00:00.000Z" };
      }
    });

    const activeByKey = new Map();
    state.zones.map(normalizeZoneName).filter(Boolean).forEach((name) => {
      const key = zoneKey(name);
      const change = state.zoneChanges[key];
      if (change && change.action === "deleted") return;
      if (!activeByKey.has(key)) activeByKey.set(key, name);
    });
    state.zones = [...activeByKey.values()].sort((a, b) => a.localeCompare(b, "th"));

    const deletedKeys = new Set(Object.entries(state.zoneChanges)
      .filter(([, change]) => change && change.action === "deleted")
      .map(([key]) => key));
    (state.locations || []).forEach((loc) => {
      if (!loc || !loc.zone) return;
      const change = state.zoneChanges[zoneKey(loc.zone)];
      if (change && change.action === "renamed" && change.renamedTo) loc.zone = change.renamedTo;
      else if (deletedKeys.has(zoneKey(loc.zone))) loc.zone = "";
    });
    state.deletedZoneNames = [...deletedKeys].map((key) => state.zoneChanges[key].name || key);
    state.restoredZoneNames = Object.entries(state.zoneChanges)
      .filter(([, change]) => change && change.action === "active")
      .map(([, change]) => change.name);

    // Reconcile the category directory with the location records. Older Cloud
    // snapshots can retain a location.zone value while omitting that category
    // from state.zones; restore the missing active category instead of hiding
    // its locations from the management screen. Deleted categories have
    // already been detached above and therefore are not reintroduced here.
    const knownZoneKeys = new Set(state.zones.map(zoneKey));
    (state.locations || []).forEach((loc) => {
      const name = normalizeZoneName(loc && loc.zone);
      const key = zoneKey(name);
      if (!key || knownZoneKeys.has(key)) return;
      state.zones.push(name);
      knownZoneKeys.add(key);
    });
    state.zones.sort((a, b) => a.localeCompare(b, "th"));
    return state;
  }

  // One-way cleanup for the broken duplicate LOC-05 record. The old LOC-09
  // behavior-room entry is retained as the final location and becomes LOC-08.
  // Location IDs are deliberately preserved so historical evaluations remain linked.
  function normalizePersonName(value) {
    return String(value == null ? "" : value)
      .normalize("NFKC")
      .replace(/^\s*คุณ\s*/u, "")
      .replace(/[\s.·•_-]+/gu, "")
      .trim()
      .toLocaleLowerCase();
  }

  function findStaffIdsByNames(state, expectedNames) {
    const staff = Array.isArray(state.staff) ? state.staff : [];
    return expectedNames.map((expected) => {
      const target = normalizePersonName(expected);
      const matches = staff.filter((person) => {
        const candidates = [person && person.name, person && person.nickname]
          .map(normalizePersonName).filter(Boolean);
        return candidates.some((candidate) => candidate === target);
      });
      return matches.length === 1 ? String(matches[0].id) : "";
    });
  }

  function canonicalLocationStaffNames(location, oldCode) {
    const label = normalizeZoneName(location && location.name);
    const compact = normalizePersonName(label);
    // Name matching is preferred so the migration remains idempotent after codes shift.
    if (compact.includes(normalizePersonName("ห้องน้ำหลังอาคาร A"))) return ["ตุ๊ดตู่", "วิภานันท์"];
    if (compact.includes(normalizePersonName("อาคารฝ่ายส่งเสริม"))) return ["ล้วน"];
    if (compact.includes(normalizePersonName("ห้อง ICT"))) return ["ล้วน"];
    if (compact.includes(normalizePersonName("อเนกประสงค์")) || compact.includes(normalizePersonName("ที่นั่งพักผ่อน"))) return ["สิริกัญญา"];
    if (compact.includes(normalizePersonName("ห้องงานพฤติกรรม"))) return ["จุฑาทิพย์", "โสภา", "กนก"];
    if (compact === normalizePersonName("อาคาร A") || compact.includes(normalizePersonName("อาคาร A"))) return ["ตุ๊ดตู่", "วิภานันท์"];
    if (compact === normalizePersonName("อาคาร C") || compact.includes(normalizePersonName("อาคาร C"))) return ["จริยา"];
    if (compact === normalizePersonName("อาคาร D") || compact.includes(normalizePersonName("อาคาร D"))) return ["จุฑาทิพย์", "โสภา", "กนก"];

    return null;
  }

  function applyCanonicalLocationCleanup(state) {
    if (!state || typeof state !== "object") return false;
    if (!Array.isArray(state.locations)) state.locations = [];
    if (!Array.isArray(state.deletedLocationIds)) state.deletedLocationIds = [];
    let changed = false;

    const retired = state.locations.filter((location) => {
      if (!location) return false;
      const code = String(location.code || "").trim().toUpperCase();
      const name = normalizePersonName(location.name || "");
      return code === "LOC-05" && name.includes(normalizePersonName("ห้องงานพฤติกรรม"));
    });
    if (retired.length) {
      const tombstones = new Set(state.deletedLocationIds.map(String));
      retired.forEach((location) => tombstones.add(String(location.id)));
      state.deletedLocationIds = [...tombstones];
      const retiredIds = new Set(retired.map((location) => String(location.id)));
      state.locations = state.locations.filter((location) => !location || !retiredIds.has(String(location.id)));
      changed = true;
    }

    // Sort by the previous LOC number, then compact the remaining eight entries.
    const ordered = [...state.locations].filter(Boolean).sort((a, b) => {
      const na = Number((String(a.code || "").match(/LOC-(\d+)/i) || [])[1] || 9999);
      const nb = Number((String(b.code || "").match(/LOC-(\d+)/i) || [])[1] || 9999);
      return na - nb || String(a.id).localeCompare(String(b.id));
    });
    ordered.forEach((location, index) => {
      const nextCode = "LOC-" + String(index + 1).padStart(2, "0");
      if (location.code !== nextCode) {
        location.code = nextCode;
        location.updatedAt = new Date().toISOString();
        changed = true;
      }

      const expectedNames = canonicalLocationStaffNames(location, String(location.code || "").toUpperCase());
      if (expectedNames) {
        const ids = findStaffIdsByNames(state, expectedNames);
        // Do not erase assignments if one of the expected staff records is not present.
        if (ids.length && ids.every(Boolean)) {
          const currentIds = normalizeLocationStaffIds(location).map(String);
          if (JSON.stringify(currentIds) !== JSON.stringify(ids)) {
            location.staffIds = ids;
            location.staffId = ids[0] || "";
            location.updatedAt = new Date().toISOString();
            changed = true;
          }
        }
      }
    });
    return changed;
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
    applyZoneState(db);

    (db.staff || []).forEach((staff) => {
      if (staff.phone === undefined) staff.phone = "";
      if (staff.responsibleArea === undefined) staff.responsibleArea = "";
      if (staff.note === undefined) staff.note = "";
    });

    (db.locations || []).forEach((loc) => {
      if (loc.building && !db.buildings.includes(loc.building)) db.buildings.push(loc.building);
      const ids = normalizeLocationStaffIds(loc);
      loc.staffIds = ids;
      loc.staffId = ids[0] || "";
    });

    const legacyStaffChanged = cleanLegacySeedStaff(db);
    const locationCleanupChanged = applyCanonicalLocationCleanup(db);
    if (legacyStaffChanged || locationCleanupChanged) {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(db)); }
      catch (e) { console.warn("Could not persist startup cleanup locally:", e); }
      // Push after the current call stack so AppStore is fully initialized.
      Promise.resolve().then(() => pushSystemStateToCloud()).then((result) => {
        if (!result || result.ok !== true) console.warn("Startup cleanup is saved locally; Cloud confirmation is pending.", result && result.error);
      });
    }
    return db;
  }

  let isApplyingRemoteState = false;

  function pushSystemStateToCloud() {
    if (isApplyingRemoteState || !db) return Promise.resolve({ ok: true });
    if (window.CloudSync && typeof window.CloudSync.saveSystemState === "function") {
      // The system-state row only contains configuration (staff, locations,
      // forms, zones and attendance). Do not clone the evaluation history here:
      // it may contain large base64 photos and is stored in its own rows.
      const cleanState = { ...db };
      delete cleanState.evaluations;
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
          photo: payload.photo !== undefined ? payload.photo : state.staff[idx].photo,
          updatedAt: new Date().toISOString()
        };
      }
    } else {
      state.staff.push({
        id: "stf-" + Date.now(),
        name: payload.name,
        phone: payload.phone || "",
        responsibleArea: payload.responsibleArea || "",
        note: payload.note || "",
        photo: payload.photo || "",
        updatedAt: new Date().toISOString()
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

    const updatedAt = new Date().toISOString();
    if (payload.id) {
      const idx = state.locations.findIndex((l) => String(l.id) === String(payload.id));
      if (idx === -1) {
        return { ok: false, error: new Error("ไม่พบจุดประเมินที่ต้องการแก้ไข กรุณาปิดแล้วเปิดรายการใหม่อีกครั้ง") };
      }
      state.locations[idx] = {
        ...state.locations[idx],
        ...payload,
        staffIds: normalizedStaffIds,
        staffId: normalizedStaffIds[0] || "",
        updatedAt
      };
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
        staffId: normalizedStaffIds[0] || "",
        updatedAt
      });
    }
    // Return the Cloud result to the form. The caller must not report success
    // until the shared SYSTEM_STATE_SYNC row has been confirmed by Supabase.
    return save();
  }

  function addZone(zone) {
    const state = getState();
    const name = normalizeZoneName(zone);
    if (!name) return { ok: false, message: "กรุณาระบุชื่อประเภทพื้นที่" };
    const exists = (state.zones || []).some((item) => zoneKey(item) === zoneKey(name));
    if (exists) return { ok: false, message: "มีประเภทพื้นที่นี้อยู่แล้ว" };
    state.zones = [...(state.zones || []), name].sort((a, b) => a.localeCompare(b, "th"));
    recordZoneChange(state, name, "active");
    applyZoneState(state);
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
    recordZoneChange(state, oldName, "renamed");
    state.zoneChanges[zoneKey(oldName)].renamedTo = newName;
    recordZoneChange(state, newName, "active");
    applyZoneState(state);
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
    recordZoneChange(state, name, "deleted");
    applyZoneState(state);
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
        state.forms[idx] = { ...state.forms[idx], ...payload, updatedAt: new Date().toISOString() };
      }
    } else {
      state.forms.push({
        id: "frm-" + Date.now(),
        title: payload.title,
        desc: payload.desc || "",
        questions: payload.questions || [],
        updatedAt: new Date().toISOString()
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
    let legacyStaffCleanupNeeded = false;
    let localLocationChangesNeedPush = false;
    let canonicalLocationCleanupNeeded = false;
    try {
      if (remoteStatePack && remoteStatePack.state && typeof remoteStatePack.state === "object") {
        const rs = remoteStatePack.state;
        const mergedDeletedStaffIds = [...new Set([...(current.deletedStaffIds || []), ...(Array.isArray(rs.deletedStaffIds) ? rs.deletedStaffIds : [])].map(String))];
        const mergedStaffById = new Map();
        (Array.isArray(rs.staff) ? rs.staff : []).forEach((person) => { if (person && person.id) mergedStaffById.set(String(person.id), person); });
        (Array.isArray(current.staff) ? current.staff : []).forEach((person) => { if (person && person.id) mergedStaffById.set(String(person.id), person); });
        const deletedStaffSet = new Set(mergedDeletedStaffIds);
        const mergedDeletedLocationIds = [...new Set([...(current.deletedLocationIds || []), ...(Array.isArray(rs.deletedLocationIds) ? rs.deletedLocationIds : [])].map(String))];
        const mergedLocationsById = new Map();
        (Array.isArray(rs.locations) ? rs.locations : []).forEach((location) => {
          if (location && location.id) mergedLocationsById.set(String(location.id), location);
        });
        (Array.isArray(current.locations) ? current.locations : []).forEach((location) => {
          if (!location || !location.id) return;
          const key = String(location.id);
          const remoteLocation = mergedLocationsById.get(key);
          const localTime = Date.parse(location.updatedAt || "") || 0;
          const remoteTime = Date.parse(remoteLocation && remoteLocation.updatedAt || "") || 0;
          if (!remoteLocation || localTime > remoteTime) {
            mergedLocationsById.set(key, location);
            if (!remoteLocation || localTime > remoteTime) localLocationChangesNeedPush = true;
          }
        });
        const deletedLocationSet = new Set(mergedDeletedLocationIds);
        db = {
          ...cloneSeed(),
          ...rs,
          staff: [...mergedStaffById.values()].filter((person) => !deletedStaffSet.has(String(person.id))),
          deletedStaffIds: mergedDeletedStaffIds,
          deletedLocationIds: mergedDeletedLocationIds,
          forms: Array.isArray(rs.forms) ? rs.forms : current.forms,
          locations: [...mergedLocationsById.values()].filter((location) => !deletedLocationSet.has(String(location.id))),
          buildings: Array.isArray(rs.buildings) ? rs.buildings : current.buildings,
          zones: [...(Array.isArray(rs.zones) ? rs.zones : []), ...(Array.isArray(current.zones) ? current.zones : [])],
          attendance: rs.attendance && typeof rs.attendance === "object" ? rs.attendance : current.attendance,
          // Evaluation rows are authoritative in public.evaluations. Ignore the
          // legacy copy embedded in SYSTEM_STATE_SYNC to prevent deleted rows returning.
          evaluations: current.evaluations,
          deletedEvaluationIds: Array.isArray(rs.deletedEvaluationIds)
            ? [...new Set([...(current.deletedEvaluationIds || []), ...rs.deletedEvaluationIds])]
            : (current.deletedEvaluationIds || []),
          deletedZoneNames: [...new Set([...(current.deletedZoneNames || []), ...(Array.isArray(rs.deletedZoneNames) ? rs.deletedZoneNames : [])].map(String))],
          restoredZoneNames: [...new Set([...(current.restoredZoneNames || []), ...(Array.isArray(rs.restoredZoneNames) ? rs.restoredZoneNames : [])].map(String))],
          zoneChanges: { ...(rs.zoneChanges || {}), ...(current.zoneChanges || {}) }
        };
        // Resolve zone mutations by their latest timestamp, rather than allowing
        // a historical restored-name marker to cancel a newer deletion.
        const mergedChanges = {};
        [rs.zoneChanges || {}, current.zoneChanges || {}].forEach((source) => {
          Object.entries(source).forEach(([key, change]) => {
            if (!change || !change.action) return;
            const previous = mergedChanges[key];
            if (!previous || String(change.updatedAt || "") >= String(previous.updatedAt || "")) mergedChanges[key] = change;
          });
        });
        db.zoneChanges = mergedChanges;
        applyZoneState(db);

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

      // Apply one-way legacy maid migration after merging Cloud + local state.
      // Tombstones are unioned, so a deleted demo record cannot be restored by an old device.
      legacyStaffCleanupNeeded = cleanLegacySeedStaff(db);
      canonicalLocationCleanupNeeded = applyCanonicalLocationCleanup(db);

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

    if (legacyStaffCleanupNeeded || localLocationChangesNeedPush || canonicalLocationCleanupNeeded) {
      const syncResult = await pushSystemStateToCloud();
      if (!syncResult || syncResult.ok !== true) {
        console.warn("Local staff/location changes are retained on this device; Cloud persistence needs verification.", syncResult && syncResult.error);
      }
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
