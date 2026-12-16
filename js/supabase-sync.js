const SUPABASE_URL = "https://wrjgdkcqtdkwblxpuajl.supabase.co";
const SUPABASE_KEY = "sb_publishable_4iZsmc2JzgezoCLZGpnghw_s8uBhcze";

function normalizeSyncedZone(value) {
  return String(value == null ? "" : value).normalize("NFKC").trim().replace(/\s+/g, " ");
}
function syncedZoneKey(value) { return normalizeSyncedZone(value).toLocaleLowerCase(); }

function mergeZoneChanges(remoteChanges, localChanges, legacyDeleted, legacyRestored) {
  const merged = {};
  const deleted = new Set((legacyDeleted || []).map(syncedZoneKey).filter(Boolean));
  const restored = new Set((legacyRestored || []).map(syncedZoneKey).filter(Boolean));
  [...(Object.entries(remoteChanges || {})), ...(Object.entries(localChanges || {}))].forEach(([key, change]) => {
    if (!change || !change.action) return;
    const normalizedKey = syncedZoneKey(change.name || key);
    const previous = merged[normalizedKey];
    if (!previous || String(change.updatedAt || "") >= String(previous.updatedAt || "")) merged[normalizedKey] = change;
  });
  new Set([...deleted, ...restored]).forEach((key) => {
    if (!merged[key]) {
      const name = (legacyDeleted || []).find((v) => syncedZoneKey(v) === key)
        || (legacyRestored || []).find((v) => syncedZoneKey(v) === key) || key;
      merged[key] = { name: normalizeSyncedZone(name), action: deleted.has(key) ? "deleted" : "active", updatedAt: "1970-01-01T00:00:00.000Z" };
    }
  });
  return merged;
}

// Coalesce rapid system-state changes into one cloud write. The old promise
// queue performed a SELECT + UPSERT for every intermediate snapshot, so a few
// quick edits could leave the UI waiting behind several unnecessary round trips.
let systemStatePendingSnapshot = null;
let systemStatePendingWaiters = [];
let systemStateFlushTimer = null;
let systemStateFlushInFlight = false;

function flushPendingSystemState() {
  if (systemStateFlushInFlight || !systemStatePendingSnapshot) return;
  systemStateFlushInFlight = true;
  const snapshot = systemStatePendingSnapshot;
  const waiters = systemStatePendingWaiters;
  systemStatePendingSnapshot = null;
  systemStatePendingWaiters = [];

  window.CloudSync._saveSystemStateNow(snapshot).then((result) => {
    waiters.forEach((resolve) => resolve(result));
  }).catch((error) => {
    const result = { ok: false, error };
    waiters.forEach((resolve) => resolve(result));
  }).finally(() => {
    systemStateFlushInFlight = false;
    if (systemStatePendingSnapshot) flushPendingSystemState();
  });
}

const sbClient = window.supabase
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY)
  : null;

window.CloudSync = {
  async saveEvaluation(record) {
    if (!sbClient || !record) return { ok: false };
    const row = {
      id: record.id,
      location_id: record.locationId || "",
      location_name: record.locationName || record.locationId || "",
      team_members: record.teamSnapshot || [],
      scores: {
        avgScore: record.avgScore,
        answers: record.answers || [],
        resolved: Boolean(record.resolved),
        resolvedAt: record.resolvedAt || null,
        comment: record.comment || ""
      },
      total_score: Number(record.avgScore || 0),
      photo_url: record.photo || "",
      note: record.comment || "",
      payload: record,
      evaluated_at: record.timestamp || new Date().toISOString(),
      created_at: record.timestamp || new Date().toISOString()
    };

    const { data, error } = await sbClient
      .from("evaluations")
      .upsert([row], { onConflict: "id" })
      .select()
      .single();

    return { ok: !error, data, error };
  },

  async updateEvaluation(record) {
    return this.saveEvaluation(record);
  },

  async loadEvaluations() {
    if (!sbClient) return null;
    const { data, error } = await sbClient
      .from("evaluations")
      .select("*")
      .order("created_at", { ascending: false });

    // null distinguishes a failed request from a successful query with zero rows.
    if (error || !Array.isArray(data)) {
      console.error("Supabase loadEvaluations failed:", error);
      return null;
    }

    return data
      .map((row) => {
        if (row.payload && typeof row.payload === "object" && row.payload.id) {
          return {
            ...row.payload,
            resolved: row.scores && typeof row.scores.resolved === "boolean"
              ? row.scores.resolved
              : Boolean(row.payload.resolved),
            resolvedAt: (row.scores && row.scores.resolvedAt) || row.payload.resolvedAt || null
          };
        }
        return {
          id: row.id,
          locationId: row.location_id || "",
          staffId: "",
          teamStaffIds: [],
          teamSnapshot: Array.isArray(row.team_members) ? row.team_members : [],
          formId: "",
          timestamp: row.evaluated_at || row.created_at || new Date().toISOString(),
          avgScore: Number(row.total_score || 0),
          resolved: Boolean(row.scores && row.scores.resolved),
          comment: row.note || "",
          photo: row.photo_url || "",
          answers: (row.scores && Array.isArray(row.scores.answers)) ? row.scores.answers : []
        };
      })
     .filter((ev) => ev && ev.id !== "SYSTEM_STATE_SYNC");
  },

  // Merge system collections with the latest cloud snapshot before writing.
  // This prevents a device with an older cache from accidentally erasing
  // locations/forms/staff that were added by another device.
  mergeSystemState(remoteState, localState) {
    const remote = remoteState && typeof remoteState === "object" ? remoteState : {};
    const local = localState && typeof localState === "object" ? localState : {};
    const merged = { ...remote, ...local };
    const deletedKeys = ["deletedEvaluationIds", "deletedLocationIds", "deletedFormIds", "deletedStaffIds"];
    merged.deletedZoneNames = [...new Set([...(remote.deletedZoneNames || []), ...(local.deletedZoneNames || [])].map(normalizeSyncedZone).filter(Boolean))];
    merged.restoredZoneNames = [...new Set([...(remote.restoredZoneNames || []), ...(local.restoredZoneNames || [])].map(normalizeSyncedZone).filter(Boolean))];
    merged.zoneChanges = mergeZoneChanges(remote.zoneChanges, local.zoneChanges, merged.deletedZoneNames, merged.restoredZoneNames);

    deletedKeys.forEach((key) => {
      merged[key] = [...new Set([...(remote[key] || []), ...(local[key] || [])].map(String))];
    });

    ["locations", "forms", "staff"].forEach((key) => {
      const byId = new Map();
      // Pick the newest version per record. The previous unconditional
      // local-wins rule let an older browser cache overwrite a newer Cloud
      // assignment after realtime sync (e.g. a location team reverting to 0).
      (Array.isArray(remote[key]) ? remote[key] : []).forEach((item) => {
        if (item && item.id) byId.set(String(item.id), item);
      });
      (Array.isArray(local[key]) ? local[key] : []).forEach((item) => {
        if (!item || !item.id) return;
        const id = String(item.id);
        const remoteItem = byId.get(id);
        if (!remoteItem) {
          byId.set(id, item);
          return;
        }
        const remoteTime = Date.parse(remoteItem.updatedAt || remoteItem.updated_at || "") || 0;
        const localTime = Date.parse(item.updatedAt || item.updated_at || "") || 0;
        // On a tie prefer local because it is the active user action being saved.
        if (localTime >= remoteTime) byId.set(id, item);
      });
      const deleted = new Set(merged[key === "locations" ? "deletedLocationIds" : key === "forms" ? "deletedFormIds" : "deletedStaffIds"]);
      merged[key] = [...byId.values()].filter((item) => !deleted.has(String(item.id)));
    });

    ["buildings", "zones"].forEach((key) => {
      const rawValues = [...(remote[key] || []), ...(local[key] || [])].filter(Boolean);
      if (key === "zones") {
        const byKey = new Map();
        rawValues.map(normalizeSyncedZone).filter(Boolean).forEach((name) => {
          if (!byKey.has(syncedZoneKey(name))) byKey.set(syncedZoneKey(name), name);
        });
        const deleted = new Set(Object.entries(merged.zoneChanges)
          .filter(([, change]) => change && change.action === "deleted")
          .map(([zoneKey]) => zoneKey));
        merged[key] = [...byKey.entries()].filter(([zoneKey]) => {
          const change = merged.zoneChanges[zoneKey];
          return !deleted.has(zoneKey) && (!change || change.action === "active");
        }).map(([, name]) => name);
        merged.deletedZoneNames = Object.entries(merged.zoneChanges)
          .filter(([, change]) => change && change.action === "deleted")
          .map(([, change]) => change.name);
        merged.restoredZoneNames = Object.entries(merged.zoneChanges)
          .filter(([, change]) => change && change.action === "active")
          .map(([, change]) => change.name);
        (merged.locations || []).forEach((location) => {
          if (!location || !location.zone) return;
          const change = merged.zoneChanges[syncedZoneKey(location.zone)];
          if (change && change.action === "renamed" && change.renamedTo) location.zone = change.renamedTo;
          else if (change && change.action === "deleted") location.zone = "";
        });
      } else {
        merged[key] = [...new Set(rawValues)];
      }
    });

    // Attendance is keyed by staff ID, then date. Merge at both levels.
    merged.attendance = { ...(remote.attendance || {}) };
    Object.entries(local.attendance || {}).forEach(([staffId, dates]) => {
      merged.attendance[staffId] = { ...(merged.attendance[staffId] || {}), ...(dates || {}) };
    });
    delete merged.evaluations;
    return merged;
  },

  saveSystemState(stateObj) {
    if (!stateObj) return Promise.resolve({ ok: false, error: new Error("ไม่มีข้อมูลที่ต้องการบันทึก") });
    // Clone only the configuration snapshot supplied by AppStore (evaluation
    // records and their photos are deliberately excluded there).
    const snapshot = JSON.parse(JSON.stringify(stateObj));
    systemStatePendingSnapshot = snapshot;
    const task = new Promise((resolve) => systemStatePendingWaiters.push(resolve));
    if (systemStateFlushTimer) clearTimeout(systemStateFlushTimer);
    // A short batching window collapses near-simultaneous saves while keeping
    // the save interaction responsive; it is not a fake success indicator.
    systemStateFlushTimer = setTimeout(() => {
      systemStateFlushTimer = null;
      flushPendingSystemState();
    }, 120);
    return task;
  },

  async _saveSystemStateNow(stateObj) {
    if (!sbClient || !stateObj) return { ok: false, error: new Error("ไม่พบการเชื่อมต่อ Supabase") };
    try {
      // Read the latest snapshot first so this device does not overwrite
      // records that were created on another device after its last refresh.
      const { data: currentRow, error: readError } = await sbClient
        .from("evaluations")
        .select("payload, created_at")
        .eq("id", "SYSTEM_STATE_SYNC")
        .maybeSingle();
      if (readError) throw readError;

      const remoteState = currentRow && currentRow.payload && currentRow.payload.state
        ? currentRow.payload.state : {};
      const safeState = this.mergeSystemState(remoteState, stateObj);
      const nowIso = new Date().toISOString();
      const row = {
        id: "SYSTEM_STATE_SYNC",
        location_id: "SYSTEM",
        location_name: "SYSTEM_STATE",
        team_members: [],
        scores: { systemSync: true, updatedAt: nowIso },
        total_score: 0,
        photo_url: "",
        note: "SYSTEM_STATE",
        payload: { id: "SYSTEM_STATE_SYNC", isSystemState: true, timestamp: nowIso, state: safeState },
        evaluated_at: nowIso,
        created_at: nowIso
      };
      const { data: savedRow, error } = await sbClient
        .from("evaluations")
        .upsert([row], { onConflict: "id" })
        .select("id, created_at")
        .single();
      if (error) throw error;
      if (!savedRow || savedRow.id !== "SYSTEM_STATE_SYNC") {
        throw new Error("Supabase ไม่ยืนยันการบันทึกข้อมูลส่วนกลาง");
      }
      // Read back the committed payload so the UI only reports success when
      // the location/team data itself (not just the row ID) is present in Cloud.
      const { data: verifiedRow, error: verifyError } = await sbClient
        .from("evaluations")
        .select("payload")
        .eq("id", "SYSTEM_STATE_SYNC")
        .single();
      if (verifyError) throw verifyError;
      const verifiedState = verifiedRow && verifiedRow.payload && verifiedRow.payload.state;
      if (!verifiedState || !Array.isArray(verifiedState.locations)) {
        throw new Error("อ่านยืนยันข้อมูลจุดประเมินจาก Cloud ไม่สำเร็จ");
      }
      const expectedLocations = Array.isArray(safeState.locations) ? safeState.locations : [];
      for (const expected of expectedLocations) {
        const actual = verifiedState.locations.find((item) => item && String(item.id) === String(expected.id));
        if (!actual) continue; // Deleted locations are handled by tombstones.
        const expectedIds = Array.isArray(expected.staffIds) ? expected.staffIds.map(String).sort() : (expected.staffId ? [String(expected.staffId)] : []);
        const actualIds = Array.isArray(actual.staffIds) ? actual.staffIds.map(String).sort() : (actual.staffId ? [String(actual.staffId)] : []);
        if (JSON.stringify(expectedIds) !== JSON.stringify(actualIds)) {
          throw new Error(`Cloud ยังยืนยันรายชื่อแม่บ้านของ ${expected.name || expected.code || expected.id} ไม่ตรงกับข้อมูลที่บันทึก`);
        }
      }
      return { ok: true, updatedAt: nowIso, id: savedRow.id };
    } catch (error) {
      console.error("Supabase saveSystemState failed:", error);
      return { ok: false, error };
    }
  },

  async loadSystemState() {
    if (!sbClient) return null;
    const { data, error } = await sbClient
      .from("evaluations")
      .select("payload, created_at")
      .eq("id", "SYSTEM_STATE_SYNC")
      .maybeSingle();

    if (error || !data || !data.payload || !data.payload.state) return null;
    return {
      state: data.payload.state,
      updatedAt: data.payload.timestamp || data.created_at || ""
    };
  },

  async deleteEvaluation(id) {
    if (!sbClient || !id) return { ok: false, error: new Error("Supabase client หรือ ID ไม่ถูกต้อง") };
    return this.deleteEvaluations([id]);
  },

  async deleteEvaluations(ids) {
    const uniqueIds = [...new Set((ids || []).filter(Boolean).map(String))];
    if (!sbClient || !uniqueIds.length) {
      return { ok: false, error: new Error("Supabase client หรือรายการ ID ไม่ถูกต้อง") };
    }

    // Request the deleted rows back so success means rows were actually removed,
    // not merely that PostgREST returned no SQL error under an RLS policy.
    const { data, error } = await sbClient
      .from("evaluations")
      .delete()
      .in("id", uniqueIds)
      .select("id");

    if (error) {
      console.error("Supabase deleteEvaluations failed:", error);
      return { ok: false, error, deletedIds: [] };
    }

    const deletedIds = Array.isArray(data) ? data.map((row) => String(row.id)) : [];
    const remainingIds = uniqueIds.filter((id) => !deletedIds.includes(id));
    // An ID may already have been deleted earlier. Verify any non-returned IDs
    // with a follow-up read before treating the operation as successful.
    if (remainingIds.length) {
      const { data: remainingRows, error: verifyError } = await sbClient
        .from("evaluations")
        .select("id")
        .in("id", remainingIds);
      if (verifyError) {
        return { ok: false, error: verifyError, deletedIds, remainingIds };
      }
      const stillPresent = (remainingRows || []).map((row) => String(row.id));
      if (stillPresent.length) {
        return { ok: false, error: new Error("Supabase ยังมีประวัติบางรายการที่ไม่ได้ถูกลบ"), deletedIds, remainingIds: stillPresent };
      }
    }

    return { ok: true, deletedIds, error: null };
  },

  subscribeChanges(onChange) {
    if (!sbClient) return;
    return sbClient
      .channel("live-housekeeping-evaluations")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "evaluations" },
        () => {
          if (typeof onChange === "function") onChange();
        }
      )
      .subscribe();
  }
};