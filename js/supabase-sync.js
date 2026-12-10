const SUPABASE_URL = "https://wrjgdkcqtdkwblxpuajl.supabase.co";
const SUPABASE_KEY = "sb_publishable_4iZsmc2JzgezoCLZGpnghw_s8uBhcze";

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

  async saveSystemState(stateObj) {
    if (!sbClient || !stateObj) return { ok: false };
    const nowIso = new Date().toISOString();
    // Do not duplicate evaluations inside the system-state row. They live only
    // in their own table rows; a stale snapshot must never restore deleted history.
    const safeState = JSON.parse(JSON.stringify(stateObj));
    delete safeState.evaluations;

    const row = {
      id: "SYSTEM_STATE_SYNC",
      location_id: "SYSTEM",
      location_name: "SYSTEM_STATE",
      team_members: [],
      scores: { systemSync: true, updatedAt: nowIso },
      total_score: 0,
      photo_url: "",
      note: "SYSTEM_STATE",
      payload: {
        id: "SYSTEM_STATE_SYNC",
        isSystemState: true,
        timestamp: nowIso,
        state: safeState
      },
      evaluated_at: nowIso,
      created_at: nowIso
    };

    const { error } = await sbClient
      .from("evaluations")
      .upsert([row], { onConflict: "id" });

    return { ok: !error, error };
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
    sbClient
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