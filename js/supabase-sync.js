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
    if (!sbClient) return [];
    const { data, error } = await sbClient
      .from("evaluations")
      .select("*")
      .order("created_at", { ascending: false });

    if (error || !Array.isArray(data)) return [];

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
        state: stateObj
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
    if (!sbClient || !id) return { ok: false };
    const { error } = await sbClient
      .from("evaluations")
      .delete()
      .eq("id", id);
    return { ok: !error, error };
  },

  async deleteEvaluations(ids) {
    if (!sbClient || !Array.isArray(ids) || !ids.length) return { ok: false };
    const { error } = await sbClient
      .from("evaluations")
      .delete()
      .in("id", ids);
    return { ok: !error, error };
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