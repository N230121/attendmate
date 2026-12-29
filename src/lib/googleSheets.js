const CONFIG_PREFIX = 'attendmate_gsheets_config_';

export const SHEET_HEADERS = [
  'Date',
  'Subject',
  'Section',
  'Year',
  'Semester',
  'Session Type',
  'Roll No',
  'Student ID',
  'Student Name',
  'Status',
  'Marked At',
  'Hours',
];

export const DEFAULT_SHEET_TAB = 'Attendance Log';

export function extractSpreadsheetId(input) {
  const trimmed = (input || '').trim();
  if (!trimmed) return '';
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return match ? match[1] : trimmed;
}

export function getSpreadsheetUrl(spreadsheetId) {
  const id = extractSpreadsheetId(spreadsheetId);
  return id ? `https://docs.google.com/spreadsheets/d/${id}/edit` : '';
}

export function getSheetsConfig(userId) {
  const fallback = {
    spreadsheetId: extractSpreadsheetId(import.meta.env.VITE_GOOGLE_SHEET_ID || ''),
    sheetTabName: DEFAULT_SHEET_TAB,
    webhookUrl: (import.meta.env.VITE_GOOGLE_SHEETS_WEBHOOK_URL || '').trim(),
    autoSync: true,
  };

  if (!userId) return fallback;

  try {
    const raw = localStorage.getItem(`${CONFIG_PREFIX}${userId}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return {
      spreadsheetId: extractSpreadsheetId(parsed.spreadsheetId || fallback.spreadsheetId),
      sheetTabName: (parsed.sheetTabName || fallback.sheetTabName).trim() || DEFAULT_SHEET_TAB,
      webhookUrl: (parsed.webhookUrl ?? fallback.webhookUrl).trim(),
      autoSync: parsed.autoSync !== false,
    };
  } catch {
    return fallback;
  }
}

export function saveSheetsConfig(userId, partialConfig) {
  if (!userId) return getSheetsConfig(null);
  const current = getSheetsConfig(userId);
  const next = {
    ...current,
    ...partialConfig,
    spreadsheetId: extractSpreadsheetId(
      partialConfig.spreadsheetId !== undefined ? partialConfig.spreadsheetId : current.spreadsheetId
    ),
    sheetTabName: (
      partialConfig.sheetTabName !== undefined ? partialConfig.sheetTabName : current.sheetTabName
    ).trim() || DEFAULT_SHEET_TAB,
    webhookUrl: (
      partialConfig.webhookUrl !== undefined ? partialConfig.webhookUrl : current.webhookUrl
    ).trim(),
  };
  localStorage.setItem(`${CONFIG_PREFIX}${userId}`, JSON.stringify(next));
  return next;
}

export function buildDailyRowLog({
  sessionDate,
  subjectName,
  sectionName,
  year,
  semester,
  sessionType,
  students,
  attendanceMap,
  hoursMap,
  markedAt = new Date().toLocaleString('en-IN'),
}) {
  return (students || []).map((student) => {
    const hasHoursMap = hoursMap && Object.prototype.hasOwnProperty.call(hoursMap, student.id);
    const hrs = hasHoursMap
      ? Number(hoursMap[student.id]) || 0
      : attendanceMap?.[student.id] === 'present'
      ? sessionType === 'lab'
        ? 3
        : 1
      : 0;

    return [
      sessionDate,
      subjectName,
      sectionName,
      year || '',
      semester ? String(semester) : '',
      sessionType === 'lab' ? 'Lab' : 'Class',
      student.roll_number,
      student.student_id,
      student.full_name,
      hrs > 0 ? 'Present' : 'Absent',
      markedAt,
      hrs,
    ];
  });
}

async function sheetsFetch(url, accessToken, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  if (res.status === 401) {
    const err = new Error('Google OAuth token expired. Please reconnect Google Sheets.');
    err.tokenExpired = true;
    throw err;
  }

  if (!res.ok) {
    let message = `Google Sheets API error (${res.status})`;
    try {
      const body = await res.json();
      if (body?.error?.message) message = body.error.message;
    } catch {
      // ignore JSON parse errors
    }
    throw new Error(message);
  }

  return res.json();
}

async function ensureSpreadsheetAndTab(accessToken, spreadsheetId, sheetTabName) {
  if (!spreadsheetId) {
    const created = await sheetsFetch(
      'https://sheets.googleapis.com/v4/spreadsheets',
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          properties: { title: 'AttendMate — Daily Attendance Log' },
          sheets: [{ properties: { title: sheetTabName } }],
        }),
      }
    );
    return created.spreadsheetId;
  }

  const meta = await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets(properties(title))`,
    accessToken
  );

  const hasTab = meta?.sheets?.some((s) => s.properties?.title === sheetTabName);
  if (!hasTab) {
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: [{ addSheet: { properties: { title: sheetTabName } } }],
        }),
      }
    );
  }

  return spreadsheetId;
}

function escapeSheetName(name) {
  return `'${String(name).replace(/'/g, "''")}'`;
}

export async function syncViaOAuthSheetsApi({
  accessToken,
  userId,
  config,
  sessionMeta,
  rows,
}) {
  if (!accessToken) {
    const err = new Error('Google Sheets OAuth token unavailable.');
    err.tokenExpired = true;
    throw err;
  }

  const tabName = config.sheetTabName || DEFAULT_SHEET_TAB;
  const spreadsheetId = await ensureSpreadsheetAndTab(accessToken, config.spreadsheetId, tabName);

  if (spreadsheetId !== config.spreadsheetId && userId) {
    saveSheetsConfig(userId, { spreadsheetId });
  }

  const escapedTab = escapeSheetName(tabName);
  const readUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${encodeURIComponent(`${escapedTab}!A1:L`)}`;

  const existing = await sheetsFetch(readUrl, accessToken);
  const existingValues = existing?.values || [];

  const sessionTypeLabel = sessionMeta.sessionType === 'lab' ? 'Lab' : 'Class';
  const hasExistingHeader = existingValues.length > 0;
  const headerMissingHours =
    hasExistingHeader && (existingValues[0]?.length || 0) < SHEET_HEADERS.length;
  const bodyRows = hasExistingHeader ? existingValues.slice(1) : [];

  const matchingSessionExists = bodyRows.some(
    (row) =>
      row[0] === sessionMeta.sessionDate &&
      row[1] === sessionMeta.subjectName &&
      row[2] === sessionMeta.sectionName &&
      row[5] === sessionTypeLabel
  );

  if (!hasExistingHeader) {
    const updateUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`${escapedTab}!A1`)}?valueInputOption=USER_ENTERED`;

    await sheetsFetch(updateUrl, accessToken, {
      method: 'PUT',
      body: JSON.stringify({ values: [SHEET_HEADERS, ...rows] }),
    });
  } else if (!matchingSessionExists) {
    if (headerMissingHours) {
      const headerUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${encodeURIComponent(`${escapedTab}!A1:L1`)}?valueInputOption=USER_ENTERED`;
      await sheetsFetch(headerUrl, accessToken, {
        method: 'PUT',
        body: JSON.stringify({ values: [SHEET_HEADERS] }),
      });
    }

    const appendUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`${escapedTab}!A1`)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;

    await sheetsFetch(appendUrl, accessToken, {
      method: 'POST',
      body: JSON.stringify({ values: rows }),
    });
  } else {
    // Replace rows for the exact same (Date, Subject, Section, Session Type) to prevent duplicates on re-save
    const retained = bodyRows.filter(
      (row) =>
        !(
          row[0] === sessionMeta.sessionDate &&
          row[1] === sessionMeta.subjectName &&
          row[2] === sessionMeta.sectionName &&
          row[5] === sessionTypeLabel
        )
    );
    const updatedValues = [SHEET_HEADERS, ...retained, ...rows];

    const clearUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`${escapedTab}!A1:L`)}:clear`;
    await sheetsFetch(clearUrl, accessToken, { method: 'POST', body: '{}' });

    const updateUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`${escapedTab}!A1`)}?valueInputOption=USER_ENTERED`;
    await sheetsFetch(updateUrl, accessToken, {
      method: 'PUT',
      body: JSON.stringify({ values: updatedValues }),
    });
  }

  return {
    synced: true,
    method: 'oauth',
    spreadsheetId,
    spreadsheetUrl: getSpreadsheetUrl(spreadsheetId),
    rowsSynced: rows.length,
  };
}

export async function syncViaWebhook({ webhookUrl, config, sessionMeta, rows }) {
  if (!webhookUrl) {
    throw new Error('Apps Script Webhook URL is not configured.');
  }

  // Use text/plain to avoid CORS preflight failures on Google Apps Script Web Apps
  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'upsertSessionAttendance',
      sheetTabName: config.sheetTabName || DEFAULT_SHEET_TAB,
      headers: SHEET_HEADERS,
      session: {
        date: sessionMeta.sessionDate,
        subject: sessionMeta.subjectName,
        section: sessionMeta.sectionName,
        year: sessionMeta.year || '',
        semester: sessionMeta.semester || '',
        sessionType: sessionMeta.sessionType === 'lab' ? 'Lab' : 'Class',
      },
      rows,
    }),
  });

  if (!res.ok) {
    throw new Error(`Webhook responded with HTTP ${res.status}`);
  }

  let data = {};
  try {
    data = await res.json();
  } catch {
    // Some Apps Script deployments may return non-JSON text
  }

  if (data && data.ok === false) {
    throw new Error(data.error || 'Webhook reported failure.');
  }

  return {
    synced: true,
    method: 'webhook',
    spreadsheetId: data.spreadsheetId || config.spreadsheetId || '',
    spreadsheetUrl:
      data.spreadsheetUrl || getSpreadsheetUrl(data.spreadsheetId || config.spreadsheetId),
    rowsSynced: rows.length,
  };
}

export async function syncAttendanceToGoogleSheets({
  userId,
  googleAccessToken,
  onTokenExpired,
  sessionMeta,
  students,
  attendanceMap,
  hoursMap,
}) {
  const config = getSheetsConfig(userId);
  if (!config.autoSync) {
    return { synced: false, skipped: true, reason: 'Auto-sync disabled in Google Sheets settings.' };
  }

  const rows = buildDailyRowLog({
    ...sessionMeta,
    students,
    attendanceMap,
    hoursMap,
  });

  if (rows.length === 0) {
    return { synced: false, skipped: true, reason: 'No student rows to sync.' };
  }

  let oauthError = null;

  if (googleAccessToken) {
    try {
      return await syncViaOAuthSheetsApi({
        accessToken: googleAccessToken,
        userId,
        config,
        sessionMeta,
        rows,
      });
    } catch (err) {
      oauthError = err;
      if (err.tokenExpired) {
        onTokenExpired?.();
      }
    }
  }

  if (config.webhookUrl) {
    try {
      return await syncViaWebhook({
        webhookUrl: config.webhookUrl,
        config,
        sessionMeta,
        rows,
      });
    } catch (webhookErr) {
      return {
        synced: false,
        error: oauthError
          ? `OAuth sync failed (${oauthError.message}); Webhook failed (${webhookErr.message})`
          : webhookErr.message,
      };
    }
  }

  return {
    synced: false,
    tokenExpired: Boolean(oauthError?.tokenExpired || !googleAccessToken),
    error: oauthError
      ? oauthError.message
      : 'Google Sheets OAuth token missing and no Apps Script Webhook URL configured.',
  };
}

export const APPS_SCRIPT_TEMPLATE = `function doPost(e) {
  try {
    var payload = JSON.parse(e.postData.contents);
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var tabName = payload.sheetTabName || 'Attendance Log';
    var sheet = ss.getSheetByName(tabName) || ss.insertSheet(tabName);

    var headers = payload.headers || [
      'Date', 'Subject', 'Section', 'Year', 'Semester',
      'Session Type', 'Roll No', 'Student ID', 'Student Name', 'Status', 'Marked At', 'Hours'
    ];

    var lastRow = sheet.getLastRow();
    if (lastRow === 0) {
      sheet.appendRow(headers);
      lastRow = 1;
    }

    var sess = payload.session || {};
    var rows = payload.rows || [];

    // Remove existing rows for the same (Date, Subject, Section, Session Type)
    if (lastRow > 1) {
      var data = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
      var retained = data.filter(function(r) {
        return !(
          String(r[0]) === String(sess.date) &&
          String(r[1]) === String(sess.subject) &&
          String(r[2]) === String(sess.section) &&
          String(r[5]) === String(sess.sessionType)
        );
      });
      sheet.getRange(2, 1, lastRow - 1, headers.length).clearContent();
      if (retained.length > 0) {
        sheet.getRange(2, 1, retained.length, headers.length).setValues(retained);
      }
      lastRow = retained.length + 1;
    }

    if (rows.length > 0) {
      sheet.getRange(lastRow + 1, 1, rows.length, headers.length).setValues(rows);
    }

    return ContentService
      .createTextOutput(JSON.stringify({
        ok: true,
        spreadsheetId: ss.getId(),
        spreadsheetUrl: ss.getUrl(),
        rowsSynced: rows.length
      }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}`;
