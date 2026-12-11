(function () {
  const STORAGE_KEY = "hoh_clean_eval_records_v2";

  function generateUniqueId() {
    const rand = Math.random().toString(36).substring(2, 8).toUpperCase();
    return `EVAL-${Date.now()}-${rand}`;
  }

  function getLocations() {
    return (window.SEED_DATA && window.SEED_DATA.locations) || [];
  }

  function getStaff() {
    return (window.SEED_DATA && window.SEED_DATA.staff) || [];
  }

  function getStaffByIds(ids = []) {
    const all = getStaff();
    return ids.map((id) => all.find((s) => s.id === id)).filter(Boolean);
  }

  function getChecklistForLocation(loc) {
    const lists = (window.SEED_DATA && window.SEED_DATA.checklists) || {};
    if (loc && loc.type && lists[loc.type]) {
      return lists[loc.type];
    }
    return lists.default || [];
  }

  function getEvaluations() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (err) {
      console.error("Failed to read evaluations:", err);
      return [];
    }
  }

  function saveAllEvaluations(list) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  }

  // Always appends a new unique record without overwriting previous history
  function addEvaluation(payload) {
    const existing = getEvaluations();
    const photosArray = Array.isArray(payload.photos)
      ? payload.photos.filter(Boolean)
      : payload.photo
      ? [payload.photo]
      : [];

    const record = {
      id: generateUniqueId(),
      timestamp: new Date().toISOString(),
      locationId: payload.locationId,
      locationCode: payload.locationCode || payload.locationId,
      locationName: payload.locationName,
      locationZone: payload.locationZone || "",
      staffIds: Array.isArray(payload.staffIds) ? payload.staffIds : [],
      staffNames: Array.isArray(payload.staffNames) ? payload.staffNames : [],
      evaluatorName: (payload.evaluatorName || "").trim() || "ผู้ประเมินทั่วไป",
      scores: payload.scores || [],
      averageScore: Number(payload.averageScore || 0),
      comment: (payload.comment || "").trim(),
      photos: photosArray,
      photo: photosArray[0] || "" // Backward compatibility for single-photo readers
    };

    const updated = [record, ...existing];
    saveAllEvaluations(updated);

    if (window.SupabaseSync && typeof window.SupabaseSync.pushEvaluation === "function") {
      try {
        window.SupabaseSync.pushEvaluation(record);
      } catch (e) {
        console.warn("Supabase sync skipped:", e);
      }
    }

    return record;
  }

  function deleteEvaluationsByIds(idsToDelete = []) {
    const idSet = new Set(idsToDelete);
    const remaining = getEvaluations().filter((item) => !idSet.has(item.id));
    saveAllEvaluations(remaining);
    return remaining;
  }

  window.AppStore = {
    getLocations,
    getStaff,
    getStaffByIds,
    getChecklistForLocation,
    getEvaluations,
    addEvaluation,
    deleteEvaluationsByIds
  };
})();
