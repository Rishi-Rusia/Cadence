/**
 * 2027 Fitness Tracker / Cadence — Google Apps Script Webhook (Version 10)
 *
 * Paste this into your Fitness Tracker 2027 Google Sheet:
 *   Extensions -> Apps Script -> replace Code.gs -> Deploy -> Manage Deployments -> Edit -> New Version
 *
 * Tabs managed:
 *   1. "Fitness Log" (A..Y)
 *   2. "Daily Goals": ID | Date | Task | Priority | Category | Deadline | Status | Completed At | Origin Date
 *   3. "Diary": ID | Date | Time | Mood | Title | Entry | Shared With Sam
 *   4. "Phrase Bank": ID | Title | Incident | Poke Phrase | Tags | Updated At
 *   5. "Extension State": Live Cadence phone state for Chrome/Brave Guard sync
 */

const SECRET_TOKEN = "rishi-fit-2027-9x4k";
const SHEET_NAME = "Fitness Log";
const GOALS_SHEET_NAME = "Daily Goals";
const DIARY_SHEET_NAME = "Diary";
const PHRASES_SHEET_NAME = "Phrase Bank";
const EXT_STATE_SHEET_NAME = "Extension State";

const FIELD_TO_COLUMN = {
  weight: 2,      // B
  steps: 4,       // D
  workout: 5,     // E
  calories: 6,    // F
  protein: 7,     // G
  dayType: 8,     // H
  finasteride: 9, // I
  sleep: 10,      // J
  trigger: 11,    // K
  notes: 14,      // N
  wakeUpTime: 15, // O
  screenTime: 16, // P
  goalsDone: 17,  // Q
  goalScore: 18,  // R
  daySummary: 19, // S
  shower: 20,      // T
  roomReset: 21,   // U
  focusHours: 22,  // V
  studyMinutes: 23, // W
  wentToOffice: 24, // X
  studyLog: 25,    // Y
};

function jsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function formatDateKey(val, tz) {
  if (val instanceof Date) {
    return Utilities.formatDate(val, tz, "yyyy-MM-dd");
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    const parsed = new Date(trimmed);
    if (!isNaN(parsed.getTime())) {
      return Utilities.formatDate(parsed, tz, "yyyy-MM-dd");
    }
  }
  return "";
}

function findDateRow(sheet, dateKey, tz) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return -1;
  const dateValues = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < dateValues.length; i++) {
    if (formatDateKey(dateValues[i][0], tz) === dateKey) {
      return i + 2;
    }
  }
  return -1;
}

function ensureDateRow(sheet, dateKey, tz) {
  let rowIdx = findDateRow(sheet, dateKey, tz);
  if (rowIdx !== -1) return rowIdx;

  rowIdx = sheet.getLastRow() + 1;
  const parts = dateKey.split("-").map(Number);
  const dateObj = new Date(parts[0], parts[1] - 1, parts[2]);
  sheet.getRange(rowIdx, 1).setValue(dateObj).setNumberFormat("dd-mmm-yyyy");
  const winStart = Math.max(2, rowIdx - 6);
  sheet.getRange(rowIdx, 3).setFormula('=IF(COUNT(B' + winStart + ':B' + rowIdx + ')=0,"",AVERAGE(B' + winStart + ':B' + rowIdx + '))');
  sheet.getRange(rowIdx, 12).setFormula('=IF(F' + rowIdx + '="","",(Dashboard!$B$6+IF(D' + rowIdx + '="",0,D' + rowIdx + '*Dashboard!$B$7))-F' + rowIdx + ')');
  sheet.getRange(rowIdx, 13).setFormula('=IF(G' + rowIdx + '="","",IF(G' + rowIdx + '>=Dashboard!$B$10,"Hit","Low"))');
  return rowIdx;
}

function ensureGoalsSheet(ss) {
  let sheet = ss.getSheetByName(GOALS_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(GOALS_SHEET_NAME);
    const headers = ["ID", "Date", "Task", "Priority", "Category", "Deadline", "Status", "Completed At", "Origin Date"];
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length)
      .setBackground("#131B2B")
      .setFontColor("#FFFFFF")
      .setFontWeight("bold");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function ensureDiarySheet(ss) {
  let sheet = ss.getSheetByName(DIARY_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(DIARY_SHEET_NAME);
    const headers = ["ID", "Date", "Time", "Mood", "Title", "Entry", "Shared With Sam"];
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length)
      .setBackground("#131B2B")
      .setFontColor("#FFFFFF")
      .setFontWeight("bold");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function ensurePhrasesSheet(ss) {
  let sheet = ss.getSheetByName(PHRASES_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(PHRASES_SHEET_NAME);
    const headers = ["ID", "Title", "Incident", "Poke Phrase", "Tags", "Updated At"];
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length)
      .setBackground("#432B1D")
      .setFontColor("#FFE7BD")
      .setFontWeight("bold");
    sheet.setFrozenRows(1);
    sheet.setColumnWidth(2, 180);
    sheet.setColumnWidth(3, 300);
    sheet.setColumnWidth(4, 340);
    sheet.setColumnWidth(5, 180);
  }
  return sheet;
}

function ensureExtensionStateSheet(ss) {
  let sheet = ss.getSheetByName(EXT_STATE_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(EXT_STATE_SHEET_NAME);
    const headers = [
      "Date",
      "Morning Done",
      "Launchpad Done",
      "Evening Done",
      "Focus Lock Active",
      "Focus Lock EndAt",
      "Focus Lock Label",
      "Bedtime Hour",
      "Bedtime Minute",
      "Morning Hour",
      "Morning Minute",
      "Night Lock Enabled",
      "Pending Must Count",
      "Today Study Mins",
      "Has Active Sprint",
      "Top Pending Task",
      "Updated At",
      "Meta JSON",
      "Laptop Meta JSON",
    ];
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length)
      .setBackground("#354024")
      .setFontColor("#FFE7BD")
      .setFontWeight("bold");
    sheet.setFrozenRows(1);
  } else {
    if (sheet.getMaxColumns() < 19) {
      sheet.insertColumnsAfter(sheet.getMaxColumns(), 19 - sheet.getMaxColumns());
    }
    if (!toStringOrNull(sheet.getRange(1, 18).getValue())) {
      sheet.getRange(1, 18).setValue("Meta JSON")
        .setBackground("#354024").setFontColor("#FFE7BD").setFontWeight("bold");
    }
    if (!toStringOrNull(sheet.getRange(1, 19).getValue())) {
      sheet.getRange(1, 19).setValue("Laptop Meta JSON")
        .setBackground("#354024").setFontColor("#FFE7BD").setFontWeight("bold");
    }
  }
  return sheet;
}

function readPhrasesSnapshot(ss) {
  const sheet = ss.getSheetByName(PHRASES_SHEET_NAME);
  if (!sheet) return [];
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const values = sheet.getRange(2, 1, lastRow - 1, 6).getValues();
  const out = [];
  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    const id = toStringOrNull(row[0]) || ("ph-sheet-" + (i + 2));
    const title = toStringOrNull(row[1]) || "";
    const incident = toStringOrNull(row[2]) || "";
    const pokePhrase = toStringOrNull(row[3]) || "";
    if (!pokePhrase && !incident && !title) continue;
    const rawTags = toStringOrNull(row[4]) || "Anytime";
    const tags = rawTags
      .split(",")
      .map(function (t) { return t.trim(); })
      .filter(Boolean);
    out.push({
      id: id,
      title: title || "Reminder",
      incident: incident,
      pokePhrase: pokePhrase || incident || title,
      tags: tags.length > 0 ? tags : ["Anytime"],
      updatedAt: toStringOrNull(row[5]) || new Date().toISOString(),
    });
  }
  return out;
}

function readExtensionStateSnapshot(ss, fitnessSheet, tz) {
  const todayKey = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd");
  const sheet = ss.getSheetByName(EXT_STATE_SHEET_NAME);
  let state = {
    date: todayKey,
    morningDone: false,
    launchpadDone: false,
    eveningDone: false,
    focusLockActive: false,
    focusLockEndAt: 0,
    focusLockLabel: "",
    bedtimeHour: 0,
    bedtimeMinute: 0,
    morningHour: 9,
    morningMinute: 0,
    nightLockEnabled: true,
    pendingMustCount: 0,
    todayStudyMins: 0,
    hasActiveSprint: false,
    topPendingTask: "",
    updatedAt: null,
  };

  if (sheet && sheet.getLastRow() >= 2) {
    const row = sheet.getRange(2, 1, 1, 17).getValues()[0];
    const savedDate = formatDateKey(row[0], tz) || toStringOrNull(row[0]) || "";
    const isToday = savedDate === todayKey;
    const focusEnd = toNumberOrNull(row[5]) || 0;
    const focusActiveRaw = String(row[4]).toLowerCase() === "yes" || row[4] === true;
    const focusStillValid = focusActiveRaw && (focusEnd === 0 || focusEnd > Date.now());
    let meta = null;
    if (sheet.getLastColumn() >= 18) {
      const rawMeta = toStringOrNull(sheet.getRange(2, 18).getValue());
      if (rawMeta) {
        try { meta = JSON.parse(rawMeta); } catch (e) { meta = null; }
      }
    }
    let laptopMeta = null;
    if (sheet.getLastColumn() >= 19) {
      const rawLaptop = toStringOrNull(sheet.getRange(2, 19).getValue());
      if (rawLaptop) {
        try {
          const parsed = JSON.parse(rawLaptop);
          if (parsed && parsed.date === todayKey) laptopMeta = parsed;
        } catch (e) { laptopMeta = null; }
      }
    }
    state = {
      date: todayKey,
      morningDone: isToday && (String(row[1]).toLowerCase() === "yes" || row[1] === true),
      launchpadDone: isToday && (String(row[2]).toLowerCase() === "yes" || row[2] === true),
      eveningDone: isToday && (String(row[3]).toLowerCase() === "yes" || row[3] === true),
      focusLockActive: focusStillValid,
      focusLockEndAt: focusStillValid ? focusEnd : 0,
      focusLockLabel: focusStillValid ? (toStringOrNull(row[6]) || "Study Lock") : "",
      bedtimeHour: toNumberOrNull(row[7]) !== null ? toNumberOrNull(row[7]) : 0,
      bedtimeMinute: toNumberOrNull(row[8]) !== null ? toNumberOrNull(row[8]) : 0,
      morningHour: toNumberOrNull(row[9]) !== null ? toNumberOrNull(row[9]) : 9,
      morningMinute: toNumberOrNull(row[10]) !== null ? toNumberOrNull(row[10]) : 0,
      nightLockEnabled: String(row[11]).toLowerCase() !== "no" && row[11] !== false,
      pendingMustCount: isToday ? (toNumberOrNull(row[12]) || 0) : 0,
      todayStudyMins: isToday ? (toNumberOrNull(row[13]) || 0) : 0,
      hasActiveSprint: String(row[14]).toLowerCase() === "yes" || row[14] === true,
      topPendingTask: isToday ? (toStringOrNull(row[15]) || "") : "",
      updatedAt: toStringOrNull(row[16]),
      meta: isToday ? meta : null,
      laptopMeta: laptopMeta,
    };
  }

  // Fallback cross-check with today's Fitness Log row in case phone synced entries directly
  if (fitnessSheet && !state.morningDone) {
    const r = findDateRow(fitnessSheet, todayKey, tz);
    if (r !== -1) {
      const vals = fitnessSheet.getRange(r, 1, 1, Math.min(25, fitnessSheet.getMaxColumns())).getValues()[0];
      if (toNumberOrNull(vals[1]) !== null && toStringOrNull(vals[14])) {
        state.morningDone = true;
      }
      if (toNumberOrNull(vals[5]) !== null && toNumberOrNull(vals[6]) !== null) {
        state.eveningDone = true;
      }
      const sm = toNumberOrNull(vals[22]);
      if (sm !== null && sm > state.todayStudyMins) {
        state.todayStudyMins = Math.round(sm);
      }
    }
  }
  return state;
}

function handleSyncPhrases(ss, body) {
  const incoming = Array.isArray(body.phrases) ? body.phrases : [];
  const sheet = ensurePhrasesSheet(ss);
  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    sheet.getRange(2, 1, lastRow - 1, 6).clearContent();
  }
  if (incoming.length > 0) {
    const rows = incoming.map(function (p) {
      const tags = Array.isArray(p.tags) ? p.tags.join(", ") : String(p.tags || "Anytime");
      return [
        String(p.id || ("ph-" + Date.now())),
        String(p.title || "Reminder").trim(),
        String(p.incident || "").trim(),
        String(p.pokePhrase || "").trim(),
        tags,
        String(p.updatedAt || new Date().toISOString()),
      ];
    });
    sheet.getRange(2, 1, rows.length, 6).setValues(rows);
    sheet.getRange(2, 3, rows.length, 2).setWrap(true);
  }
  SpreadsheetApp.flush();
  return jsonResponse({ ok: true, count: incoming.length });
}

function handleUpsertPhrase(ss, body) {
  const p = body.phrase;
  if (!p || (!p.pokePhrase && !p.incident && !p.title)) {
    return jsonResponse({ ok: false, error: "Phrase text is required." });
  }
  const sheet = ensurePhrasesSheet(ss);
  const idStr = String(p.id || ("ph-" + Date.now()));
  const tags = Array.isArray(p.tags) ? p.tags.join(", ") : String(p.tags || "Anytime");
  const rowVals = [
    idStr,
    String(p.title || "Laptop Trigger").trim(),
    String(p.incident || "").trim(),
    String(p.pokePhrase || p.incident || p.title).trim(),
    tags,
    String(p.updatedAt || new Date().toISOString()),
  ];
  const lastRow = sheet.getLastRow();
  let targetRow = -1;
  if (lastRow >= 2) {
    const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) {
      if (String(ids[i][0]).trim() === idStr) {
        targetRow = i + 2;
        break;
      }
    }
  }
  if (targetRow === -1) targetRow = Math.max(2, sheet.getLastRow() + 1);
  sheet.getRange(targetRow, 1, 1, 6).setValues([rowVals]);
  sheet.getRange(targetRow, 3, 1, 2).setWrap(true);
  SpreadsheetApp.flush();
  return jsonResponse({ ok: true, id: idStr, row: targetRow });
}

function handleSyncExtensionState(ss, body, tz) {
  const st = body.state || {};
  const sheet = ensureExtensionStateSheet(ss);
  const todayKey = String(st.date || Utilities.formatDate(new Date(), tz, "yyyy-MM-dd"));
  const metaJson = st.meta ? JSON.stringify(st.meta) : "";
  const rowVals = [
    todayKey,
    st.morningDone ? "Yes" : "No",
    st.launchpadDone ? "Yes" : "No",
    st.eveningDone ? "Yes" : "No",
    st.focusLockActive ? "Yes" : "No",
    Number(st.focusLockEndAt || 0),
    String(st.focusLockLabel || ""),
    Number(st.bedtimeHour != null ? st.bedtimeHour : 0),
    Number(st.bedtimeMinute != null ? st.bedtimeMinute : 0),
    Number(st.morningHour != null ? st.morningHour : 9),
    Number(st.morningMinute != null ? st.morningMinute : 0),
    st.nightLockEnabled === false ? "No" : "Yes",
    Number(st.pendingMustCount || 0),
    Number(st.todayStudyMins || 0),
    st.hasActiveSprint ? "Yes" : "No",
    String(st.topPendingTask || ""),
    new Date().toISOString(),
    metaJson,
  ];
  sheet.getRange(2, 1, 1, 18).setValues([rowVals]);
  SpreadsheetApp.flush();
  return jsonResponse({ ok: true, date: todayKey });
}

function handleSetLaptopFocusLock(ss, body, tz) {
  const sheet = ensureExtensionStateSheet(ss);
  const todayKey = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd");
  if (sheet.getLastRow() < 2) {
    sheet.getRange(2, 1, 1, 19).setValues([[
      todayKey, "No", "No", "No", "No", 0, "", 0, 0, 9, 0, "Yes", 0, 0, "No", "", new Date().toISOString(), "", ""
    ]]);
  }
  const active = Boolean(body.active);
  const endAt = active ? Number(body.endAt || 0) : 0;
  const label = active ? String(body.label || "Study Lock") : "";
  sheet.getRange(2, 5, 1, 3).setValues([[active ? "Yes" : "No", endAt, label]]);
  sheet.getRange(2, 17).setValue(new Date().toISOString());
  SpreadsheetApp.flush();
  return jsonResponse({ ok: true, active: active, endAt: endAt, label: label });
}

function handleSyncLaptopUsage(ss, body, tz) {
  const sheet = ensureExtensionStateSheet(ss);
  const todayKey = String(body.date || Utilities.formatDate(new Date(), tz, "yyyy-MM-dd"));
  if (sheet.getLastRow() < 2) {
    sheet.getRange(2, 1, 1, 19).setValues([[
      todayKey, "No", "No", "No", "No", 0, "", 0, 0, 9, 0, "Yes", 0, 0, "No", "", new Date().toISOString(), "", ""
    ]]);
  }
  let existing = {};
  const rawPrev = toStringOrNull(sheet.getRange(2, 19).getValue());
  if (rawPrev) {
    try {
      const p = JSON.parse(rawPrev);
      if (p && p.date === todayKey) existing = p;
    } catch (e) { existing = {}; }
  }
  const nextLaptop = {
    date: todayKey,
    usageByPkg: body.usageByPkg && typeof body.usageByPkg === "object" ? body.usageByPkg : (existing.usageByPkg || {}),
    usageByDomain: body.usageByDomain && typeof body.usageByDomain === "object" ? body.usageByDomain : (existing.usageByDomain || {}),
    strictLatchedPkgs: Array.isArray(body.strictLatchedPkgs) ? body.strictLatchedPkgs : (existing.strictLatchedPkgs || []),
    strikes: typeof body.strikes === "number" ? Math.max(body.strikes, Number(existing.strikes || 0)) : Number(existing.strikes || 0),
    lastStrikeReason: body.lastStrikeReason || existing.lastStrikeReason || "",
    updatedAt: new Date().toISOString(),
  };
  sheet.getRange(2, 19).setValue(JSON.stringify(nextLaptop));
  SpreadsheetApp.flush();
  return jsonResponse({ ok: true, laptopMeta: nextLaptop });
}

function handleRecordLaptopStrike(ss, body, tz) {
  const sheet = ensureExtensionStateSheet(ss);
  const todayKey = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd");
  if (sheet.getLastRow() < 2) {
    sheet.getRange(2, 1, 1, 19).setValues([[
      todayKey, "No", "No", "No", "No", 0, "", 0, 0, 9, 0, "Yes", 0, 0, "No", "", new Date().toISOString(), "", ""
    ]]);
  }
  let existing = { date: todayKey, usageByPkg: {}, usageByDomain: {}, strictLatchedPkgs: [], strikes: 0 };
  const rawPrev = toStringOrNull(sheet.getRange(2, 19).getValue());
  if (rawPrev) {
    try {
      const p = JSON.parse(rawPrev);
      if (p && p.date === todayKey) existing = p;
    } catch (e) {}
  }
  existing.date = todayKey;
  existing.strikes = Number(existing.strikes || 0) + 1;
  existing.lastStrikeReason = String(body.reason || "Laptop Emergency Exit").slice(0, 120);
  existing.updatedAt = new Date().toISOString();
  sheet.getRange(2, 19).setValue(JSON.stringify(existing));
  SpreadsheetApp.flush();
  return jsonResponse({ ok: true, strikes: existing.strikes, laptopMeta: existing });
}

function handleLogLaptopStudySession(ss, fitnessSheet, body, tz) {
  const mins = Math.max(1, Math.min(360, Math.round(Number(body.minutes || 0))));
  const label = String(body.label || "Deep Work").trim() || "Deep Work";
  const mode = String(body.mode || "Coding").trim() || "Coding";
  const todayKey = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd");

  if (fitnessSheet.getMaxColumns() < 25) {
    fitnessSheet.insertColumnsAfter(fitnessSheet.getMaxColumns(), 25 - fitnessSheet.getMaxColumns());
  }
  const rowIdx = ensureDateRow(fitnessSheet, todayKey, tz);
  const prevMins = toNumberOrNull(fitnessSheet.getRange(rowIdx, 23).getValue()) || 0;
  const prevLog = toStringOrNull(fitnessSheet.getRange(rowIdx, 25).getValue()) || "";
  const nextMins = Math.round(prevMins + mins);
  const nextHrs = Number((nextMins / 60).toFixed(2));
  const snippet = label + " (" + mode + " · Laptop, " + mins + "m)";
  const nextLog = prevLog ? (prevLog + "; " + snippet) : snippet;

  fitnessSheet.getRange(rowIdx, 22).setValue(nextHrs).setNumberFormat("0.0");
  fitnessSheet.getRange(rowIdx, 23).setValue(nextMins).setNumberFormat("0");
  fitnessSheet.getRange(rowIdx, 25).setValue(nextLog).setWrap(true);

  const extSheet = ensureExtensionStateSheet(ss);
  if (extSheet.getLastRow() >= 2) {
    extSheet.getRange(2, 5, 1, 3).setValues([["No", 0, ""]]);
    extSheet.getRange(2, 14).setValue(nextMins);
    extSheet.getRange(2, 17).setValue(new Date().toISOString());
  }
  SpreadsheetApp.flush();
  return jsonResponse({ ok: true, date: todayKey, addedMinutes: mins, totalStudyMinutes: nextMins, studyLog: nextLog });
}

function handleToggleGoalFromExt(ss, fitnessSheet, body, tz) {
  const goalId = String(body.id || "").trim();
  if (!goalId) return jsonResponse({ ok: false, error: "Missing goal id." });
  const goalsSheet = ss.getSheetByName(GOALS_SHEET_NAME);
  if (!goalsSheet || goalsSheet.getLastRow() < 2) {
    return jsonResponse({ ok: false, error: "Daily Goals sheet empty." });
  }
  const lastRow = goalsSheet.getLastRow();
  const vals = goalsSheet.getRange(2, 1, lastRow - 1, 8).getValues();
  let matchedDate = "";
  let newDone = false;
  for (let i = 0; i < vals.length; i++) {
    if (String(vals[i][0]).trim() === goalId) {
      const curStatus = String(vals[i][6] || "").toLowerCase();
      newDone = !(curStatus === "done" || curStatus === "true" || curStatus === "completed");
      matchedDate = formatDateKey(vals[i][1], tz);
      const nowTime = Utilities.formatDate(new Date(), tz, "h:mm a");
      goalsSheet.getRange(i + 2, 7).setValue(newDone ? "Done" : "Pending");
      goalsSheet.getRange(i + 2, 8).setValue(newDone ? nowTime : "");
      break;
    }
  }
  if (!matchedDate) return jsonResponse({ ok: false, error: "Goal not found." });

  // Update Col Q & R on Fitness Log for matchedDate
  const allGoals = readGoalsSnapshot(ss, tz).filter(function (g) { return g.date === matchedDate; });
  const total = allGoals.length;
  const doneCount = allGoals.filter(function (g) { return g.done; }).length;
  const rowIdx = ensureDateRow(fitnessSheet, matchedDate, tz);
  if (total > 0) {
    fitnessSheet.getRange(rowIdx, 17).setValue(doneCount + "/" + total);
    fitnessSheet.getRange(rowIdx, 18).setValue(doneCount / total).setNumberFormat("0%");
  }
  SpreadsheetApp.flush();
  return jsonResponse({ ok: true, id: goalId, done: newDone, date: matchedDate });
}

function buildExtensionSnapshot(ss, fitnessSheet) {
  const tz = ss.getSpreadsheetTimeZone() || "Asia/Kolkata";
  const todayKey = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd");
  const phrases = readPhrasesSnapshot(ss);
  const state = readExtensionStateSnapshot(ss, fitnessSheet, tz);
  const allGoals = readGoalsSnapshot(ss, tz);
  const todayGoals = allGoals.filter(function (g) { return g.date === todayKey; });
  const pendingTodos = todayGoals.filter(function (g) { return !g.done; });
  return {
    ok: true,
    version: 10,
    serverTimeMs: Date.now(),
    todayKey: todayKey,
    state: state,
    phrases: phrases,
    pendingTodos: pendingTodos.map(function (g) {
      return { id: g.id, title: g.title, priority: g.priority, deadline: g.deadline };
    }),
    allTodayTodos: todayGoals.map(function (g) {
      return { id: g.id, title: g.title, priority: g.priority, deadline: g.deadline, done: g.done };
    }),
  };
}

function formatWakeUpValue(val, tz) {
  if (val instanceof Date) {
    return Utilities.formatDate(val, tz, "h:mm a");
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    return trimmed || null;
  }
  return null;
}

function toNumberOrNull(val) {
  if (typeof val === "number" && !isNaN(val)) return val;
  if (typeof val === "string" && val.trim() !== "") {
    const n = Number(val.replace(/,/g, "").replace(/%/g, ""));
    if (!isNaN(n)) return n;
  }
  return null;
}

function toStringOrNull(val) {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  return s || null;
}

function readGoalsSnapshot(ss, tz) {
  const sheet = ss.getSheetByName(GOALS_SHEET_NAME);
  if (!sheet) return [];
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const colCount = Math.min(9, Math.max(8, sheet.getLastColumn()));
  const values = sheet.getRange(2, 1, lastRow - 1, colCount).getValues();
  const goals = [];
  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    const id = toStringOrNull(row[0]);
    const dateKey = formatDateKey(row[1], tz);
    const title = toStringOrNull(row[2]);
    if (!id || !dateKey || !title) continue;
    const rawPrio = (toStringOrNull(row[3]) || "Must-Do").toLowerCase();
    const status = (toStringOrNull(row[6]) || "Pending").toLowerCase();
    const originDate = colCount >= 9 ? (formatDateKey(row[8], tz) || toStringOrNull(row[8])) : null;
    goals.push({
      id: id,
      date: dateKey,
      originDate: originDate || null,
      title: title,
      priority: rawPrio.indexOf("bonus") >= 0 ? "bonus" : "must",
      category: toStringOrNull(row[4]) || "Personal",
      deadline: formatWakeUpValue(row[5], tz),
      done: status === "done" || status === "true" || status === "completed",
      completedAt: formatWakeUpValue(row[7], tz),
    });
  }
  return goals;
}

function readDiarySnapshot(ss, tz) {
  const sheet = ss.getSheetByName(DIARY_SHEET_NAME);
  if (!sheet) return [];
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const values = sheet.getRange(2, 1, lastRow - 1, 7).getValues();
  const entries = [];
  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    const id = toStringOrNull(row[0]);
    const dateKey = formatDateKey(row[1], tz);
    const body = toStringOrNull(row[5]);
    const title = toStringOrNull(row[4]);
    if (!id || !dateKey || (!body && !title)) continue;
    const sharedStr = (toStringOrNull(row[6]) || "Yes").toLowerCase();
    entries.push({
      id: id,
      date: dateKey,
      time: formatWakeUpValue(row[2], tz) || "",
      mood: toStringOrNull(row[3]) || "Reflective",
      title: title || "",
      body: body || "",
      shareWithSam: sharedStr !== "no" && sharedStr !== "false",
      syncToSheet: true,
    });
  }
  return entries;
}

function buildSheetSnapshot(ss, sheet) {
  const tz = ss.getSpreadsheetTimeZone() || "Asia/Kolkata";
  const lastRow = sheet.getLastRow();
  const entries = [];

  if (lastRow >= 2) {
    const lastCol = Math.max(25, sheet.getLastColumn());
    const values = sheet.getRange(2, 1, lastRow - 1, Math.min(lastCol, sheet.getMaxColumns())).getValues();
    for (let i = 0; i < values.length; i++) {
      const row = values[i];
      const dateKey = formatDateKey(row[0], tz);
      if (!dateKey) continue;

      const weight = toNumberOrNull(row[1]);
      const steps = toNumberOrNull(row[3]);
      const workout = toStringOrNull(row[4]);
      const calories = toNumberOrNull(row[5]);
      const protein = toNumberOrNull(row[6]);
      const dayType = toStringOrNull(row[7]);
      const finasteride = toStringOrNull(row[8]);
      const sleep = toNumberOrNull(row[9]);
      const trigger = toStringOrNull(row[10]);
      const notes = toStringOrNull(row[13]);
      const wakeUpTime = formatWakeUpValue(row[14], tz);
      const screenTime = toNumberOrNull(row[15]);
      const goalsDone = toStringOrNull(row[16]);
      const rawGoalScore = toNumberOrNull(row[17]);
      const goalScore =
        rawGoalScore !== null
          ? (rawGoalScore > 1 ? Math.round(rawGoalScore) : Math.round(rawGoalScore * 100))
          : null;
      const daySummary = toStringOrNull(row[18]);
      const showerRaw = (toStringOrNull(row[19]) || "").toLowerCase();
      const shower = showerRaw ? (showerRaw === "yes" || showerRaw === "true" || showerRaw === "1") : null;
      const roomRaw = (toStringOrNull(row[20]) || "").toLowerCase();
      const roomReset = roomRaw ? (roomRaw === "yes" || roomRaw === "true" || roomRaw === "1") : null;
      const focusHours = toNumberOrNull(row[21]);
      const studyMinutes = toNumberOrNull(row[22]);
      const officeRaw = (toStringOrNull(row[23]) || "").toLowerCase();
      const wentToOffice = officeRaw ? (officeRaw === "yes" || officeRaw === "true" || officeRaw === "1") : null;
      const studyLog = toStringOrNull(row[24]);

      const hasAnyData =
        weight !== null ||
        steps !== null ||
        workout !== null ||
        calories !== null ||
        protein !== null ||
        dayType !== null ||
        finasteride !== null ||
        sleep !== null ||
        trigger !== null ||
        notes !== null ||
        wakeUpTime !== null ||
        screenTime !== null ||
        goalsDone !== null ||
        goalScore !== null ||
        daySummary !== null ||
        shower !== null ||
        roomReset !== null ||
        focusHours !== null ||
        studyMinutes !== null ||
        wentToOffice !== null ||
        studyLog !== null;

      if (hasAnyData) {
        entries.push({
          date: dateKey,
          weight: weight !== null ? Number(weight.toFixed(2)) : null,
          steps: steps !== null ? Math.round(steps) : null,
          workout: workout,
          calories: calories !== null ? Math.round(calories) : null,
          protein: protein !== null ? Math.round(protein) : null,
          dayType: dayType,
          finasteride: finasteride,
          sleep: sleep !== null ? Number(sleep.toFixed(1)) : null,
          trigger: trigger,
          notes: notes,
          wakeUpTime: wakeUpTime,
          screenTime: screenTime !== null ? Number(screenTime.toFixed(1)) : null,
          goalsDone: goalsDone,
          goalScore: goalScore,
          daySummary: daySummary,
          shower: shower,
          roomReset: roomReset,
          focusHours: focusHours !== null ? Number(focusHours.toFixed(2)) : null,
          studyMinutes: studyMinutes !== null ? Math.round(studyMinutes) : null,
          wentToOffice: wentToOffice,
          studyLog: studyLog,
        });
      }
    }
  }

  let settings = null;
  const dash = ss.getSheetByName("Dashboard");
  if (dash) {
    const vals = dash.getRange("B5:B12").getValues();
    settings = {
      startingWeight: toNumberOrNull(vals[0][0]),
      baseMaintenance: toNumberOrNull(vals[1][0]),
      caloriesPerStep: toNumberOrNull(vals[2][0]),
      targetSteps: toNumberOrNull(vals[3][0]),
      targetCalories: toNumberOrNull(vals[4][0]),
      targetProtein: toNumberOrNull(vals[5][0]),
      goalWeight: toNumberOrNull(vals[6][0]),
      targetScreenTime: toNumberOrNull(vals[7][0]),
    };
  }

  const goals = readGoalsSnapshot(ss, tz);
  const diary = readDiarySnapshot(ss, tz);
  const phrases = readPhrasesSnapshot(ss);
  const extState = readExtensionStateSnapshot(ss, sheet, tz);

  return {
    ok: true,
    version: 10,
    message: "Loaded " + entries.length + " logged days, " + goals.length + " goals, " + phrases.length + " phrases from " + ss.getName(),
    sheetName: SHEET_NAME,
    entries: entries,
    settings: settings,
    goals: goals,
    diary: diary,
    phrases: phrases,
    extState: extState,
  };
}

function handleSyncGoalsForDate(ss, fitnessSheet, body, tz) {
  const dateKey = String(body.date || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    return jsonResponse({ ok: false, error: "Invalid date format for goals sync." });
  }
  const incoming = Array.isArray(body.goals) ? body.goals : [];
  const goalsSheet = ensureGoalsSheet(ss);

  // Remove existing rows for this date (bottom-up so row indices don't shift)
  const lastRow = goalsSheet.getLastRow();
  if (lastRow >= 2) {
    const existingDates = goalsSheet.getRange(2, 2, lastRow - 1, 1).getValues();
    for (let i = existingDates.length - 1; i >= 0; i--) {
      if (formatDateKey(existingDates[i][0], tz) === dateKey) {
        goalsSheet.deleteRow(i + 2);
      }
    }
  }

  // Ensure Origin Date header exists if Daily Goals sheet was created with 8 cols
  if (goalsSheet.getMaxColumns() < 9) {
    goalsSheet.insertColumnAfter(goalsSheet.getMaxColumns());
  }
  if (!toStringOrNull(goalsSheet.getRange(1, 9).getValue())) {
    goalsSheet.getRange(1, 9).setValue("Origin Date")
      .setBackground("#131B2B").setFontColor("#FFFFFF").setFontWeight("bold");
  }

  // Append fresh rows for this date
  if (incoming.length > 0) {
    const rows = incoming.map(function (g) {
      return [
        String(g.id || ""),
        dateKey,
        String(g.title || "").trim(),
        g.priority === "bonus" ? "Bonus" : "Must-Do",
        String(g.category || "Personal"),
        g.deadline ? String(g.deadline) : "",
        g.done ? "Done" : "Pending",
        g.completedAt ? String(g.completedAt) : "",
        g.originDate ? String(g.originDate) : "",
      ];
    });
    const startRow = goalsSheet.getLastRow() + 1;
    goalsSheet.getRange(startRow, 1, rows.length, 9).setValues(rows);
  }

  // Update Col Q (Goals Done) and Col R (Goal Score %) on Fitness Log for this date
  const total = incoming.length;
  const doneCount = incoming.filter(function (g) { return Boolean(g.done); }).length;
  const rowIdx = ensureDateRow(fitnessSheet, dateKey, tz);
  if (total === 0) {
    fitnessSheet.getRange(rowIdx, 17).clearContent();
    fitnessSheet.getRange(rowIdx, 18).clearContent();
  } else {
    fitnessSheet.getRange(rowIdx, 17).setValue(doneCount + "/" + total);
    fitnessSheet.getRange(rowIdx, 18).setValue(doneCount / total).setNumberFormat("0%");
  }

  SpreadsheetApp.flush();
  return jsonResponse({
    ok: true,
    date: dateKey,
    total: total,
    done: doneCount,
  });
}

function handleUpsertDiary(ss, body) {
  const entry = body.entry;
  if (!entry || !entry.id || !entry.date) {
    return jsonResponse({ ok: false, error: "Invalid diary entry payload." });
  }
  const sheet = ensureDiarySheet(ss);
  const idStr = String(entry.id);
  const rowValues = [
    idStr,
    String(entry.date),
    String(entry.time || ""),
    String(entry.mood || "Reflective"),
    String(entry.title || ""),
    String(entry.body || ""),
    entry.shareWithSam === false ? "No" : "Yes",
  ];

  const lastRow = sheet.getLastRow();
  let targetRow = -1;
  if (lastRow >= 2) {
    const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) {
      if (String(ids[i][0]).trim() === idStr) {
        targetRow = i + 2;
        break;
      }
    }
  }
  if (targetRow === -1) {
    targetRow = sheet.getLastRow() + 1;
  }
  sheet.getRange(targetRow, 1, 1, 7).setValues([rowValues]);
  sheet.getRange(targetRow, 6).setWrap(true);
  SpreadsheetApp.flush();
  return jsonResponse({ ok: true, id: idStr, row: targetRow });
}

function handleDeleteDiary(ss, body) {
  const idStr = String(body.id || "").trim();
  if (!idStr) return jsonResponse({ ok: false, error: "Missing diary entry id." });
  const sheet = ss.getSheetByName(DIARY_SHEET_NAME);
  if (!sheet) return jsonResponse({ ok: true, deleted: false });
  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = ids.length - 1; i >= 0; i--) {
      if (String(ids[i][0]).trim() === idStr) {
        sheet.deleteRow(i + 2);
        SpreadsheetApp.flush();
        return jsonResponse({ ok: true, deleted: true });
      }
    }
  }
  return jsonResponse({ ok: true, deleted: false });
}

function doGet(e) {
  const secret = (e && e.parameter && e.parameter.secret) || "";
  if (secret !== SECRET_TOKEN) {
    return jsonResponse({ ok: false, error: "Unauthorized: invalid secret token." });
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    return jsonResponse({ ok: false, error: 'Sheet "' + SHEET_NAME + '" not found.' });
  }
  const action = (e && e.parameter && e.parameter.action) || "";
  if (action === "fetch") {
    return jsonResponse(buildSheetSnapshot(ss, sheet));
  }
  if (action === "extensionSnapshot") {
    return jsonResponse(buildExtensionSnapshot(ss, sheet));
  }
  return jsonResponse({
    ok: true,
    message: "Connected to " + ss.getName() + " (v10)",
    sheetName: SHEET_NAME,
    rows: Math.max(0, sheet.getLastRow() - 1),
  });
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse({ ok: false, error: "Empty request body." });
    }

    const body = JSON.parse(e.postData.contents);
    if (!body || body.secret !== SECRET_TOKEN) {
      return jsonResponse({ ok: false, error: "Unauthorized: invalid secret token." });
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_NAME);
    if (!sheet) {
      return jsonResponse({ ok: false, error: 'Sheet "' + SHEET_NAME + '" not found.' });
    }

    if (body.action === "ping") {
      return jsonResponse({
        ok: true,
        message: "Connected to " + ss.getName() + " (v10)",
        sheetName: SHEET_NAME,
        rows: Math.max(0, sheet.getLastRow() - 1),
      });
    }

    if (body.action === "fetch") {
      return jsonResponse(buildSheetSnapshot(ss, sheet));
    }

    if (body.action === "extensionSnapshot") {
      return jsonResponse(buildExtensionSnapshot(ss, sheet));
    }

    const tz = ss.getSpreadsheetTimeZone() || "Asia/Kolkata";

    if (body.action === "syncGoalsForDate") {
      return handleSyncGoalsForDate(ss, sheet, body, tz);
    }

    if (body.action === "upsertDiary") {
      return handleUpsertDiary(ss, body);
    }

    if (body.action === "deleteDiary") {
      return handleDeleteDiary(ss, body);
    }

    if (body.action === "syncPhrases") {
      return handleSyncPhrases(ss, body);
    }

    if (body.action === "upsertPhrase") {
      return handleUpsertPhrase(ss, body);
    }

    if (body.action === "syncExtensionState") {
      return handleSyncExtensionState(ss, body, tz);
    }

    if (body.action === "setLaptopFocusLock") {
      return handleSetLaptopFocusLock(ss, body, tz);
    }

    if (body.action === "syncLaptopUsage") {
      return handleSyncLaptopUsage(ss, body, tz);
    }

    if (body.action === "recordLaptopStrike") {
      return handleRecordLaptopStrike(ss, body, tz);
    }

    if (body.action === "logLaptopStudySession") {
      return handleLogLaptopStudySession(ss, sheet, body, tz);
    }

    if (body.action === "toggleGoalFromExt") {
      return handleToggleGoalFromExt(ss, sheet, body, tz);
    }

    const dateKey = String(body.date || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      return jsonResponse({ ok: false, error: "Invalid date format. Expected YYYY-MM-DD." });
    }

    if (sheet.getMaxColumns() < 25) {
      sheet.insertColumnsAfter(sheet.getMaxColumns(), 25 - sheet.getMaxColumns());
    }
    const extraHeaders = [
      { col: 20, label: "Shower" },
      { col: 21, label: "Room Reset" },
      { col: 22, label: "Focus Hrs" },
      { col: 23, label: "Study Mins" },
      { col: 24, label: "Office" },
      { col: 25, label: "Study Log" },
    ];
    extraHeaders.forEach(function (h) {
      if (!toStringOrNull(sheet.getRange(1, h.col).getValue())) {
        sheet.getRange(1, h.col).setValue(h.label)
          .setBackground("#131B2B").setFontColor("#FFFFFF").setFontWeight("bold");
      }
    });
    const rowIdx = ensureDateRow(sheet, dateKey, tz);

    // Partial update: only touch input fields that were provided in payload
    const updatedFields = [];
    Object.keys(FIELD_TO_COLUMN).forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(body, key) && body[key] !== undefined) {
        const col = FIELD_TO_COLUMN[key];
        const val = body[key];
        if (val === null || val === "") {
          sheet.getRange(rowIdx, col).clearContent();
        } else {
          const cell = sheet.getRange(rowIdx, col);
          if (key === "goalScore" && typeof val === "number") {
            cell.setValue(val > 1 ? val / 100 : val);
            cell.setNumberFormat("0%");
          } else if (key === "shower" || key === "roomReset" || key === "wentToOffice") {
            cell.setValue(val === true || val === "Yes" ? "Yes" : "No");
          } else if (key === "focusHours" && typeof val === "number") {
            cell.setValue(Number(val.toFixed(2)));
            cell.setNumberFormat("0.0");
          } else if (key === "studyMinutes" && typeof val === "number") {
            cell.setValue(Math.round(val));
            cell.setNumberFormat("0");
          } else if (key === "studyLog") {
            cell.setValue(val);
            cell.setWrap(true);
          } else {
            cell.setValue(val);
            if (key === "wakeUpTime") {
              cell.setNumberFormat("hh:mm am/pm");
            } else if (key === "screenTime") {
              cell.setNumberFormat("0.0");
            } else if (key === "daySummary") {
              cell.setWrap(true);
            }
          }
        }
        updatedFields.push(key);
      }
    });

    SpreadsheetApp.flush();

    // Read back live computed formulas from the sheet
    const sevenDayAvg = sheet.getRange(rowIdx, 3).getValue();
    const dailyDeficit = sheet.getRange(rowIdx, 12).getValue();
    const proteinGoal = sheet.getRange(rowIdx, 13).getValue();

    return jsonResponse({
      ok: true,
      date: dateKey,
      row: rowIdx,
      updatedFields: updatedFields,
      computed: {
        sevenDayAvg: typeof sevenDayAvg === "number" ? Number(sevenDayAvg.toFixed(2)) : null,
        dailyDeficit: typeof dailyDeficit === "number" ? Math.round(dailyDeficit) : null,
        proteinGoal: proteinGoal || null,
      },
    });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}
