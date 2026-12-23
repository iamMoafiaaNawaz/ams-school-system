const VERSION = '2.6.0';
const BACKUP_FOLDER_NAME = 'AMS School Backups';
const MAX_DRIVE_BACKUPS = 60;
const TOKEN_TTL_SECONDS = 21600;
const LEGACY_AUDIT_COLS_ = ['Updated_By', 'Updated_Date', 'Updated_Day', 'Updated_Time'];
const MONTH_FULL_NAMES_ = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_SHORT_NAMES_ = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const REDUNDANT_STRUCTURAL_SETTINGS_KEYS_ = ['feeRates', 'paperFundRates', 'examFeeRates', 'subjectsByClass'];
const SETTINGS_KEY_ALIASES_ = {
  Paper_Fund_Months: 'paperFundMonths',
  Paper_Fund_Rate: 'paperFundRate',
  Exam_Fee_Rate: 'examFeeRate',
  Exam_Fee_Months: 'examFeeMonths',
  Slips_Per_Page: 'slipsPerPage',
  Receipt_Counter: 'receiptCounter',
  Session: 'sessionLabel',
  session: 'sessionLabel',
  Grade_Bands: 'grades',
  Urdu_Slip_Note: 'urduSlipNote',
  passPercentage: 'overallPassPercentage',
  subjectPassPercentage: 'defaultSubjectPassPercent',
  No_Fee_Statuses: 'noFeeStatuses',
  Fee_Rate_History: 'feeRateHistory',
};
function canonicalSettingsKey_(key) {
  const raw = String(key || '').trim();
  return SETTINGS_KEY_ALIASES_[raw] || raw;
}
const SHEET_TAB_NAMES_ = {
  Students: 'Students',
  Families: 'Families',
  Monthly_Billing: 'Monthly Billing',
  Payments: 'Payments',
  Marks: 'Exam Marks',
  Subjects_Config: 'Subjects Config',
  Fee_Structure: 'Fee Structure',
  Activity_History: 'Activity History',
  Users: 'Users',
  Settings: 'Settings',
};
const LEGACY_SHEET_ALIASES_ = {
  Monthly_Billing: ['Monthly_Billing'],
  Marks: ['Marks'],
  Subjects_Config: ['Subjects_Config'],
  Fee_Structure: ['Fee_Structure'],
  Activity_History: ['Activity_History'],
};
const LOGICAL_SHEET_BY_TAB_ = Object.keys(SHEET_TAB_NAMES_).reduce(function (acc, k) {
  acc[SHEET_TAB_NAMES_[k]] = k;
  acc[k] = k;
  (LEGACY_SHEET_ALIASES_[k] || []).forEach(function (alias) { acc[alias] = k; });
  return acc;
}, {});

function logicalSheetKey_(nameOrTabName) {
  const clean = String(nameOrTabName || '').trim();
  return LOGICAL_SHEET_BY_TAB_[clean] || clean;
}

function resolveSheetTabName_(logicalOrTabName) {
  const key = logicalSheetKey_(logicalOrTabName);
  return SHEET_TAB_NAMES_[key] || String(logicalOrTabName || '');
}

function feeRegisterTabName_(year) {
  return 'Fee Register ' + String(Number(year) || year);
}

function resultRegisterTabName_(year) {
  return 'Result Register ' + String(Number(year) || year);
}

function canonicalSessionSpan_(value, fallbackYear) {
  const raw = String(value || '').trim();
  const match = raw.match(/^(20\d{2})\s*[-\u2013\u2014/]\s*(\d{2,4})$/);
  if (match) {
    const start = parseInt(match[1], 10);
    const endRaw = match[2];
    const end = endRaw.length === 2 ? (Math.floor(start / 100) * 100 + parseInt(endRaw, 10)) : parseInt(endRaw, 10);
    if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
      return String(start) + '-' + String(end);
    }
  }
  const single = raw.match(/^(20\d{2})$/);
  if (single) {
    const yr = parseInt(single[1], 10);
    return String(yr) + '-' + String(yr + 1);
  }
  const fb = Number(fallbackYear);
  const yr = (Number.isFinite(fb) && fb >= 2024) ? fb : new Date().getFullYear();
  return String(yr) + '-' + String(yr + 1);
}

function formatRegisterSessionLabel_(yearArg, settingsObj, tz) {
  const curYr = getCurrentYearInTz_(tz);
  const year = (Number.isFinite(Number(yearArg)) && Number(yearArg) >= 2024) ? Number(yearArg) : curYr;
  const configured = settingsObj ? (settingsObj.sessionLabel || settingsObj.session || settingsObj.Session || '') : '';
  const cfgSpan = configured ? canonicalSessionSpan_(configured, year) : '';
  if (cfgSpan && cfgSpan.indexOf(String(year) + '-') === 0) {
    return cfgSpan;
  }
  return String(year) + '-' + String(year + 1);
}

function findExistingSheetByLogical_(ss, logicalName) {
  if (!ss) return null;
  const canonical = resolveSheetTabName_(logicalName);
  const direct = ss.getSheetByName(canonical);
  if (direct) return direct;
  const candidates = [logicalName].concat(LEGACY_SHEET_ALIASES_[logicalName] || []);
  for (let i = 0; i < candidates.length; i += 1) {
    const c = candidates[i];
    if (c && c !== canonical) {
      const hit = ss.getSheetByName(c);
      if (hit) return hit;
    }
  }
  return null;
}

const HEADERS = {
  Families: ['Family_ID', 'Father_Name', 'Contact_No', 'Address', 'Created_On'],
  Students: ['Student_ID', 'Name', 'Sex', 'Family_ID', 'Class', 'Roll_No', 'Admission_Date', 'Exemption_Status', 'Discount_Percent', 'Photo_Link', 'Status', 'Status_Date', 'Leaving_Reason'],
  Fee_Structure: ['Class', 'Base_Tuition_Fee', 'Paper_Fund_Rate', 'Exam_Fee_Rate'],
  Settings: ['Key', 'Value'],
  Monthly_Billing: ['Ledger_ID', 'Student_ID', 'Student_Name', 'Month_Year', 'Tuition', 'Sibling_Discount', 'Paper_Fund', 'Exam_Fee', 'Other', 'Arrears', 'Total_Payable', 'Received', 'Remaining', 'Payment_Status', 'Receipt_No'],
  Payments: ['Payment_ID', 'Family_ID', 'Student_ID', 'Student_Name', 'Month_Year', 'Amount', 'Date', 'Time', 'Received_By', 'Receipt_No'],
  Subjects_Config: ['Class', 'Subject', 'Max_Written', 'Max_Oral', 'Order'],
  Marks: ['Marks_ID', 'Student_ID', 'Student_Name', 'Class', 'Session', 'Term_Type', 'Subject', 'Written', 'Oral', 'Total', 'Position', 'Absent', 'Whole_Term_Absent'],
  Users: ['User_ID', 'Name', 'Role', 'Password_Hash', 'Active', 'Last_Login'],
  Activity_History: ['Log_ID', 'Time', 'Date', 'Day', 'Change_Time', 'User', 'Action', 'Record', 'Student_Name', 'Old_Value', 'New_Value'],
};

const KEY_HEADER_BY_SHEET = {
  Families: 'Family_ID',
  Students: 'Student_ID',
  Fee_Structure: 'Class',
  Settings: 'Key',
  Monthly_Billing: 'Ledger_ID',
  Payments: 'Payment_ID',
  Marks: 'Marks_ID',
  Users: 'User_ID',
  Activity_History: 'Log_ID',
};

const COLLECTIONS = {
  students: 'Students', families: 'Families', feeStructure: 'Fee_Structure',
  settings: 'Settings', bills: 'Monthly_Billing', payments: 'Payments',
  subjects: 'Subjects_Config', marks: 'Marks', users: 'Users', history: 'Activity_History',
};
const SCHOOL_CLASSES = ['Nursery', 'KG', 'PGJ', 'PGS', 'PGL', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const DEFAULT_FEE_RATES = { Nursery: 1200, KG: 1200, PGJ: 1200, PGS: 1200, PGL: 1200, One: 1500, Two: 1500, Three: 1500, Four: 1500, Five: 1500, Six: 1500, Seven: 1500, Eight: 1800, Nine: 2000, Ten: 2000 };
const DEFAULT_SUBJECTS = [
  { subject: 'English', maxWritten: 100, maxOral: 50 },
  { subject: 'Mathematics', maxWritten: 100, maxOral: 50 },
  { subject: 'Urdu', maxWritten: 100, maxOral: 50 },
  { subject: 'Islamic Studies', maxWritten: 100, maxOral: 50 },
  { subject: 'Science', maxWritten: 100, maxOral: 50 },
  { subject: 'Social Studies', maxWritten: 100, maxOral: 50 },
];

function jsonResponse(body, callback) {
  const serialized = JSON.stringify(body);
  return ContentService.createTextOutput(callback ? callback + '(' + serialized + ');' : serialized)
    .setMimeType(callback ? ContentService.MimeType.JAVASCRIPT : ContentService.MimeType.JSON);
}

function getSheetTimeZone_() {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (ss && ss.getSpreadsheetTimeZone) return ss.getSpreadsheetTimeZone() || Session.getScriptTimeZone();
  } catch (ignored) {}
  return Session.getScriptTimeZone();
}

function getCurrentYearInTz_(tz) {
  const timeZone = tz || getSheetTimeZone_();
  let currentYear = new Date().getFullYear();
  try {
    const parsed = parseInt(Utilities.formatDate(new Date(), timeZone, 'yyyy'), 10);
    if (Number.isFinite(parsed) && parsed >= 2024) currentYear = parsed;
  } catch (ignored) {}
  return currentYear;
}

function isSheetsReady_() {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss) return false;
    return Boolean(
      findExistingSheetByLogical_(ss, 'Users')
      && findExistingSheetByLogical_(ss, 'Students')
      && findExistingSheetByLogical_(ss, 'Settings')
    );
  } catch (ignored) {
    return false;
  }
}

function normalizeSessionLabel_(value, tz) {
  if (value === null || value === undefined || value === '') return '';
  const timeZone = tz || getSheetTimeZone_();
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    try {
      const yr = Utilities.formatDate(value, timeZone, 'yyyy');
      const mo = Utilities.formatDate(value, timeZone, 'MM');
      if (mo === '01') return yr;
      return yr + '-' + mo;
    } catch (ignored) {
      return String(value.getFullYear());
    }
  }
  return String(value).trim();
}

function normalizeMonthLabel_(value, tz) {
  if (value === null || value === undefined || value === '') return '';
  const timeZone = tz || getSheetTimeZone_();
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, timeZone, 'MMMM yyyy');
  }
  const text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}T/.test(text)) {
    const d = new Date(text);
    if (!isNaN(d.getTime())) return Utilities.formatDate(d, timeZone, 'MMMM yyyy');
  }
  const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const shortMonths = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const isoYm = text.match(/^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/);
  if (isoYm) {
    const mIdx = Number(isoYm[2]) - 1;
    if (mIdx >= 0 && mIdx < 12) return monthNames[mIdx] + ' ' + isoYm[1];
  }
  const wordYm = text.match(/^([A-Za-z]+)[\s-]+(\d{4})$/);
  if (wordYm) {
    const idx = shortMonths.indexOf(wordYm[1].slice(0, 3).toLowerCase());
    if (idx >= 0) return monthNames[idx] + ' ' + wordYm[2];
  }
  return text;
}

function normalizeIsoDate_(value, tz) {
  if (value === null || value === undefined || value === '') return '';
  const timeZone = tz || getSheetTimeZone_();
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, timeZone, 'yyyy-MM-dd');
  }
  const text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  return text;
}

function normalizeTimestamp_(value) {
  if (value === null || value === undefined || value === '') return '';
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    return value.toISOString();
  }
  return String(value);
}

function onOpen() {
  try {
    SpreadsheetApp.getUi()
      .createMenu('AMS School Office')
      .addItem('1. Setup School Sheets', 'setupSchoolSheets')
      .addItem('2. Create Owner Account', 'setupOwner')
      .addItem('3. Create Admin Account', 'createAdmin')
      .addSeparator()
      .addItem('Lock Sheet (App-Only Mode)', 'lockSheetAppOnly')
      .addItem('Check Sheet', 'checkSheet')
      .addItem('Repair bills from payments', 'repairBillsFromPayments')
      .addSeparator()
      .addItem('4. Save Google Drive Backup Now', 'menuBackupNow')
      .addItem('5. Enable Daily Auto-Backup (11 PM)', 'enableDailyAutoBackup')
      .addItem('6. Refresh Visual Sheets (All Tabs, Fee & Marks Years)', 'refreshVisualSheets')
      .addToUi();
  } catch (ignored) { /* Menu only applies in interactive Spreadsheet UI */ }
}

function menuBackupNow() {
  const res = backupNow({ name: 'Sheet Menu (Owner)', role: 'Owner' });
  try {
    SpreadsheetApp.getUi().alert('Google Drive Backup Saved', 'Backup folder: ' + res.folderName + '\nSnapshot link: ' + res.url, SpreadsheetApp.getUi().ButtonSet.OK);
  } catch (ignored) {}
  return res;
}

function getUiSafely_(actionLabel) {
  try {
    return SpreadsheetApp.getUi();
  } catch (error) {
    throw new Error('Cannot open popup inside Apps Script editor for ' + actionLabel + '. Reload the Google Sheet and use menu "AMS School Office -> ' + actionLabel + '", OR create the Admin from the web app Settings -> Users & security, OR run setupQuickStart(ownerName, ownerPassword, adminName, adminPassword).');
  }
}

function createSessionError_(message) {
  const err = new Error(message);
  err.code = 'SESSION_EXPIRED';
  return err;
}

function createConflictError_(message) {
  const err = new Error(message || 'This record was just updated in another tab. Refresh and try again.');
  err.code = 'CONFLICT';
  return err;
}

let _ensuredSheets = {};
let _headersCache = {};
let _studentNameCache = null;

function resetRequestCaches_() {
  _ensuredSheets = {};
  _headersCache = {};
  _studentNameCache = null;
}

function getScriptProps_() {
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService && typeof PropertiesService.getScriptProperties === 'function') {
      return PropertiesService.getScriptProperties();
    }
  } catch (ignored) {}
  return null;
}

function formatDayName_(date, timeZone) {
  try {
    return new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: timeZone || getSheetTimeZone_() }).format(date);
  } catch (ignored) {
    try { return Utilities.formatDate(date, timeZone || getSheetTimeZone_(), 'EEEE'); } catch (e) { return ''; }
  }
}

function formatClockTime_(date, timeZone) {
  try {
    return new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true, timeZone: timeZone || getSheetTimeZone_() }).format(date);
  } catch (ignored) {
    try { return Utilities.formatDate(date, timeZone || getSheetTimeZone_(), 'hh:mm:ss a'); } catch (e) { return ''; }
  }
}

function formatActorLabel_(identity) {
  if (!identity || !identity.name) return 'System';
  return identity.role ? (identity.name + ' (' + identity.role + ')') : String(identity.name);
}

function getAuditMeta_(identity, tz, nowArg) {
  const timeZone = tz || getSheetTimeZone_();
  const now = nowArg || new Date();
  let dateStr = '';
  try {
    dateStr = Utilities.formatDate(now, timeZone, 'yyyy-MM-dd');
  } catch (ignored) {
    dateStr = now.toISOString().slice(0, 10);
  }
  return {
    Updated_By: formatActorLabel_(identity),
    Updated_Date: dateStr,
    Updated_Day: formatDayName_(now, timeZone),
    Updated_Time: formatClockTime_(now, timeZone),
  };
}

function getPaymentMeta_(identity, tz, nowArg) {
  const timeZone = tz || getSheetTimeZone_();
  const now = nowArg || new Date();
  return {
    Time: formatClockTime_(now, timeZone),
    Received_By: formatActorLabel_(identity),
  };
}

function getStudentNameMap_() {
  if (_studentNameCache) return _studentNameCache;
  const map = {};
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = findExistingSheetByLogical_(ss, 'Students');
    if (sheet && sheet.getLastRow() >= 2) {
      const values = sheet.getDataRange().getValues();
      const headers = values[0].map(function (h) { return String(h || '').trim(); });
      const idCol = headers.indexOf('Student_ID');
      const nameCol = headers.indexOf('Name');
      if (idCol >= 0 && nameCol >= 0) {
        for (let i = 1; i < values.length; i += 1) {
          const sid = String(values[i][idCol] || '').trim();
          const sname = String(values[i][nameCol] || '').trim();
          if (sid && sname) map[sid] = sname;
        }
      }
    }
  } catch (ignored) {}
  _studentNameCache = map;
  return map;
}

function resolveStudentName_(studentId, fallbackName) {
  const cleanFallback = String(fallbackName || '').trim();
  if (cleanFallback) return cleanFallback;
  const sid = String(studentId || '').trim();
  if (!sid) return '';
  return getStudentNameMap_()[sid] || '';
}

function extractStudentNameForLog_(recordStr, explicitName) {
  if (explicitName) return String(explicitName).trim();
  const rec = String(recordStr || '').trim();
  if (!rec) return '';
  const studentMatch = rec.match(/^Students\/([^/]+)/);
  if (studentMatch) return resolveStudentName_(studentMatch[1]);
  const billMatch = rec.match(/^Monthly_Billing\/([^-]+)-/);
  if (billMatch) return resolveStudentName_(billMatch[1]);
  const marksMatch = rec.match(/^Marks\/([^-]+)-/);
  if (marksMatch) return resolveStudentName_(marksMatch[1]);
  return '';
}

function doGet(event) {
  resetRequestCaches_();
  const params = (event && event.parameter) || {};
  const action = String(params.action || '');
  const callback = String(params.callback || '');
  if (action === 'ping') {
    return jsonResponse({ ok: true, version: VERSION, sheetsReady: isSheetsReady_() }, callback);
  }
  if (!callback) return jsonResponse({ ok: false, error: 'Use the school app or include a JSONP callback.' });
  try {
    const identity = authenticate(params.token || '');
    if (action === 'getVersion') {
      return jsonResponse({ ok: true, data: { dataVersion: getDataVersion_(), serverTime: new Date().toISOString() } }, callback);
    }
    if (action === 'getHistory') requireRole(identity, ['Owner']);
    if (action === 'getStudents' || action === 'getAllData' || action === 'getHistory' || action === 'getFeeRegister' || action === 'getResults') {
      return jsonResponse({ ok: true, data: readAction(action, params, identity) }, callback);
    }
    throw new Error('Unknown read action.');
  } catch (error) {
    const payload = { ok: false, error: error.message || 'The request could not be completed.' };
    if (error && error.code) payload.code = error.code;
    return jsonResponse(payload, callback);
  }
}

function doPost(event) {
  resetRequestCaches_();
  let request;
  try {
    request = JSON.parse((event && event.postData && event.postData.contents) || '{}');
    const action = String(request.action || '');
    if (action === 'ping') {
      return jsonResponse({ ok: true, version: VERSION, sheetsReady: isSheetsReady_() });
    }
    if (action === 'login') return jsonResponse({ ok: true, data: login(request.data || {}) });
    const identity = authenticate(request.token || '');
    if (action === 'getVersion') {
      return jsonResponse({ ok: true, data: { dataVersion: getDataVersion_(), serverTime: new Date().toISOString() } });
    }
    if (action === 'getAllData' || action === 'getStudents' || action === 'getHistory' || action === 'getFeeRegister' || action === 'getResults') {
      if (action === 'getHistory') requireRole(identity, ['Owner']);
      return jsonResponse({ ok: true, data: readAction(action, request.data || {}, identity) });
    }
    const result = writeAction(action, request.data || {}, identity);
    return jsonResponse({ ok: true, data: result });
  } catch (error) {
    const payload = { ok: false, error: error.message || 'The request could not be completed.' };
    if (error && error.code) payload.code = error.code;
    return jsonResponse(payload);
  }
}

function setupSchoolSheets() {
  resetRequestCaches_();
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) throw new Error('Open the school Google Sheet before running setupSchoolSheets.');
  const tz = getSheetTimeZone_();
  migrateLegacySheetNames_(spreadsheet, tz);
  Object.keys(HEADERS).forEach(function (name) {
    const sheet = sheetFor(name);
    pruneLegacyAuditColumns_(sheet, name);
    ensureHeader(sheet, HEADERS[name]);
    try { sheet.setFrozenRows(1); } catch (ignored) {}
  });
  const curYr = getCurrentYearInTz_(tz);
  const defaults = [
    ['paperFundMonths', JSON.stringify(['October', 'January', 'April']), 'Paper_Fund_Months'],
    ['paperFundRate', '500', 'Paper_Fund_Rate'],
    ['examFeeRate', '0', 'Exam_Fee_Rate'],
    ['examFeeMonths', '[]', 'Exam_Fee_Months'],
    ['slipsPerPage', '3', 'Slips_Per_Page'],
    ['resultCardsPerPage', 'auto'],
    ['printLayoutVersion', '2'],
    ['receiptCounter', '1', 'Receipt_Counter'],
    ['sessionLabel', curYr + '-' + String(curYr + 1).slice(-2), 'Session'],
    ['dataVersion', '1'],
    ['grades', JSON.stringify([{ grade: 'A+', minimum: 80 }, { grade: 'A', minimum: 70 }, { grade: 'B', minimum: 60 }, { grade: 'C', minimum: 50 }, { grade: 'D', minimum: 40 }, { grade: 'F', minimum: 0 }]), 'Grade_Bands'],
  ];
  const settings = sheetFor('Settings');
  defaults.forEach(function (pair) {
    const hasExisting = findByKey(settings, 'Key', pair[0]) || (pair[2] && findByKey(settings, 'Key', pair[2]));
    if (!hasExisting) {
      appendMapped(settings, { Key: pair[0], Value: pair[1] });
    }
  });
  seedFeeStructure();
  seedSubjectsConfig();
  deduplicateBackendSheets_(spreadsheet, tz);
  const props = getScriptProps_();
  if (props && !props.getProperty('ams_data_version')) {
    try { props.setProperty('ams_data_version', '1'); } catch (ignored) {}
  }
  Object.keys(HEADERS).forEach(function (name) {
    const s = findExistingSheetByLogical_(spreadsheet, name);
    if (s) applyCleanSheetVisuals_(s, name);
  });
  const preloadedSetup = buildYearlyPreloadedData_(tz, { includeFeeData: true, includeMarksData: true });
  const feeYears = syncAllTargetFeeSheets_(preloadedSetup, { forceFormat: true });
  const marksYears = syncAllTargetMarksSheets_(preloadedSetup, { forceFormat: true });
  cleanupObsoleteVisualSheets_(spreadsheet, feeYears.concat(marksYears));
  reorderSheetsCurrentYearFirst_(spreadsheet, tz);
  markRolloverCompleted_(curYr);
  SpreadsheetApp.flush();
}

function setupOwner(nameArg, passwordArg) {
  let name = nameArg ? String(nameArg).trim() : '';
  let password = passwordArg ? String(passwordArg) : '';
  let ui = null;
  const interactive = !name || !password;
  if (interactive) {
    ui = getUiSafely_('2. Create Owner Account');
    if (!name) {
      const nameResp = ui.prompt('Owner account', 'Enter the Owner’s display name:', ui.ButtonSet.OK_CANCEL);
      if (nameResp.getSelectedButton() !== ui.Button.OK) return;
      name = nameResp.getResponseText().trim();
    }
    if (!password) {
      const passResp = ui.prompt('Owner password', 'Enter a password with at least 6 characters:', ui.ButtonSet.OK_CANCEL);
      if (passResp.getSelectedButton() !== ui.Button.OK) return;
      password = passResp.getResponseText();
    }
  }
  if (!name || !password || password.length < 6) throw new Error('Provide an owner name and a password with at least 6 characters.');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    setupSchoolSheets();
    const sheet = sheetFor('Users');
    const users = records(sheet);
    if (users.some(function (user) { return user.Role === 'Owner'; })) throw new Error('An Owner account already exists.');
    const salt = Utilities.getUuid();
    appendMapped(sheet, {
      User_ID: Utilities.getUuid(),
      Name: name,
      Role: 'Owner',
      Password_Hash: salt + '$' + hashPassword(salt, password),
      Active: 'true',
      Last_Login: '',
    });
  } finally {
    lock.releaseLock();
  }
  if (interactive && ui) {
    const hasAdmin = records(sheetFor('Users')).some(function (u) { return u.Role === 'Admin'; });
    if (!hasAdmin) {
      const askAdmin = ui.alert('Owner Created', 'Owner "' + name + '" has been created.\n\nDo you also want to create an Admin account now?', ui.ButtonSet.YES_NO);
      if (askAdmin === ui.Button.YES) {
        createAdmin();
      }
    }
  }
}

function createAdmin(nameArg, passwordArg) {
  const sheet = sheetFor('Users');
  if (!records(sheet).some(function (user) { return user.Role === 'Owner'; })) throw new Error('Create the Owner account first.');
  let name = nameArg ? String(nameArg).trim() : '';
  let password = passwordArg ? String(passwordArg) : '';
  if (!name || !password) {
    const ui = getUiSafely_('3. Create Admin Account');
    if (!name) {
      const nameResp = ui.prompt('Admin account', 'Enter the Admin’s display name:', ui.ButtonSet.OK_CANCEL);
      if (nameResp.getSelectedButton() !== ui.Button.OK) return;
      name = nameResp.getResponseText().trim();
    }
    if (!password) {
      const passResp = ui.prompt('Admin password', 'Enter a password with at least 6 characters:', ui.ButtonSet.OK_CANCEL);
      if (passResp.getSelectedButton() !== ui.Button.OK) return;
      password = passResp.getResponseText();
    }
  }
  if (!name || password.length < 6) throw new Error('Provide an Admin name and a password with at least 6 characters.');
  if (records(sheet).some(function (user) { return String(user.Name).toLowerCase() === name.toLowerCase(); })) throw new Error('That user name already exists.');
  const salt = Utilities.getUuid();
  appendMapped(sheet, {
    User_ID: Utilities.getUuid(),
    Name: name,
    Role: 'Admin',
    Password_Hash: salt + '$' + hashPassword(salt, password),
    Active: 'true',
    Last_Login: '',
  });
  logActivity({ name: 'Sheet Setup', role: 'Owner' }, 'Created user', 'Users/Admin', '', name + ' (Admin)');
}

function setupQuickStart(ownerName, ownerPassword, adminName, adminPassword) {
  setupSchoolSheets();
  const sheet = sheetFor('Users');
  const users = records(sheet);
  if (!users.some(function (u) { return u.Role === 'Owner'; })) {
    setupOwner(ownerName, ownerPassword);
  }
  if (adminName && adminPassword && !records(sheet).some(function (u) { return u.Role === 'Admin' && String(u.Name).toLowerCase() === String(adminName).trim().toLowerCase(); })) {
    createAdmin(adminName, adminPassword);
  }
  return { ok: true, users: listUsers() };
}

function seedFeeStructure() {
  const rates = { Nursery: 1200, KG: 1200, PGJ: 1200, PGS: 1200, PGL: 1200, One: 1500, Two: 1500, Three: 1500, Four: 1500, Five: 1500, Six: 1500, Seven: 1500, Eight: 1800, Nine: 2000, Ten: 2000 };
  const sheet = sheetFor('Fee_Structure');
  const existing = records(sheet);
  Object.keys(rates).forEach(function (className) {
    if (!existing.some(function (row) { return row.Class === className; })) {
      appendMapped(sheet, { Class: className, Base_Tuition_Fee: rates[className], Paper_Fund_Rate: 500, Exam_Fee_Rate: 0 });
    }
  });
}

function seedSubjectsConfig() {
  const sheet = sheetFor('Subjects_Config');
  const settings = sheetFor('Settings');
  if (records(sheet).length || findByKey(settings, 'Key', 'Subjects_Config_Initialized')) return;
  const headers = sheetHeaders_(sheet);
  const rows = [];
  SCHOOL_CLASSES.forEach(function (className) {
    DEFAULT_SUBJECTS.forEach(function (subject, index) {
      rows.push(rowFromRecord_(headers, {
        Class: className,
        Subject: subject.subject,
        Max_Written: subject.maxWritten,
        Max_Oral: subject.maxOral,
        Order: index + 1,
      }));
    });
  });
  sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
  appendMapped(settings, { Key: 'Subjects_Config_Initialized', Value: 'true' });
}

function normalizePersonName_(value) {
  return String(value || '').replace(/[\u00a0\s]+/g, ' ').trim().toLowerCase();
}

function getUsersEntries_(sheet) {
  const rawValues = sheet.getDataRange().getValues();
  const headers = rawValues.length ? rawValues[0].map(function (h) { return String(h || '').trim(); }) : HEADERS.Users.slice();
  if (headers.some(Boolean)) _headersCache['Users'] = headers;
  const users = [];
  for (let i = 1; i < rawValues.length; i += 1) {
    const rowArr = rawValues[i];
    if (!rowArr.some(function (v) { return v !== ''; })) continue;
    users.push({ row: i + 1, rawRow: rowArr, record: rowToObject_(headers, rowArr) });
  }
  return { headers: headers, entries: users };
}

function ensureUserRowId_(sheet, headers, entry) {
  const existingId = String((entry && entry.record && entry.record.User_ID) || '').trim();
  if (existingId) return existingId;
  const newId = Utilities.getUuid();
  const idCol = headers.indexOf('User_ID');
  if (idCol >= 0 && entry && entry.row >= 2) {
    sheet.getRange(entry.row, idCol + 1).setValue(newId);
    entry.record.User_ID = newId;
  }
  return newId;
}

function login(data) {
  const name = normalizePersonName_(data.name);
  const roleInput = String(data.role || '').trim();
  const roleCanonical = roleInput.toLowerCase() === 'owner' ? 'Owner' : (roleInput.toLowerCase() === 'admin' ? 'Admin' : '');
  const passwordStr = String(data.password || '');
  if (!roleCanonical || !passwordStr) throw new Error('Enter a valid Owner or Admin account and password.');
  const userSheet = sheetFor('Users');
  const loaded = getUsersEntries_(userSheet);
  const headers = loaded.headers;
  const roleUsers = loaded.entries.filter(function (entry) {
    return String(entry.record.Role || '').trim().toLowerCase() === roleCanonical.toLowerCase();
  });
  if (!roleUsers.length) {
    throw new Error('No ' + roleCanonical + ' account exists yet in the Users sheet. Create one from Google Sheet menu "AMS School Office" or Owner Settings -> Users & security.');
  }
  const nameMatches = roleUsers.filter(function (entry) {
    return normalizePersonName_(entry.record.Name) === name;
  });
  if (!nameMatches.length) {
    throw new Error('The name, role or password is not correct.');
  }
  let matched = nameMatches.find(function (entry) {
    const isActive = entry.record.Active !== false && String(entry.record.Active).trim().toLowerCase() !== 'false';
    return isActive && verifyPassword(String(entry.record.Password_Hash || ''), passwordStr);
  });
  if (!matched) {
    matched = nameMatches.find(function (entry) {
      return verifyPassword(String(entry.record.Password_Hash || ''), passwordStr);
    });
  }
  if (!matched) throw new Error('The name, role or password is not correct.');
  const user = matched.record;
  if (user.Active === false || String(user.Active).trim().toLowerCase() === 'false') {
    throw new Error('This account has been deactivated. Contact the school Owner.');
  }
  const resolvedId = ensureUserRowId_(userSheet, headers, matched);
  const lastLoginCol = headers.indexOf('Last_Login');
  if (lastLoginCol >= 0) {
    userSheet.getRange(matched.row, lastLoginCol + 1).setValue(new Date().toISOString());
  }
  const canonicalUserRole = String(user.Role || roleCanonical).trim().toLowerCase() === 'owner' ? 'Owner' : 'Admin';
  const cleanName = String(user.Name || '').replace(/[\u00a0\s]+/g, ' ').trim();
  const token = Utilities.getUuid() + Utilities.getUuid();
  const identity = { id: resolvedId, name: cleanName, role: canonicalUserRole };
  CacheService.getScriptCache().put('ams-session-' + token, JSON.stringify(identity), TOKEN_TTL_SECONDS);
  const response = {
    token: token,
    name: cleanName,
    role: canonicalUserRole,
    expiresAt: new Date(Date.now() + TOKEN_TTL_SECONDS * 1000).toISOString(),
  };
  if (data.includeInitialData) {
    response.initialData = readAction('getAllData', {
      year: data.year,
      allYears: data.allYears,
      fullHistory: data.fullHistory,
    }, identity);
  }
  return response;
}

function getDataVersion_(settingsObj) {
  try {
    let sheetVer = 0;
    if (settingsObj && settingsObj.dataVersion !== undefined && settingsObj.dataVersion !== '') {
      const sv = parseInt(settingsObj.dataVersion, 10);
      if (Number.isFinite(sv) && sv > 0) sheetVer = sv;
    }
    let propVer = 0;
    const props = getScriptProps_();
    if (props) {
      const propVal = props.getProperty('ams_data_version');
      if (propVal !== null && propVal !== '') {
        const pv = parseInt(propVal, 10);
        if (Number.isFinite(pv) && pv > 0) propVer = pv;
      }
    }
    if (!sheetVer && (!settingsObj || settingsObj.dataVersion === undefined)) {
      const settingsSheet = sheetFor('Settings');
      const found = findLastByKey_(settingsSheet, 'Key', 'dataVersion');
      const parsed = found ? parseInt(found.record.Value, 10) : 0;
      if (Number.isFinite(parsed) && parsed > 0) sheetVer = parsed;
    }
    const clean = Math.max(propVer, sheetVer);
    if (props && clean > propVer) {
      try { props.setProperty('ams_data_version', String(clean)); } catch (ignored) {}
    }
    return clean;
  } catch (ignored) {
    return 0;
  }
}

function bumpDataVersion_() {
  try {
    const current = getDataVersion_();
    const next = current + 1;
    const props = getScriptProps_();
    if (props) {
      try {
        props.setProperty('ams_data_version', String(next));
        return next;
      } catch (ignored) {}
    }
    const settingsSheet = sheetFor('Settings');
    upsertSetting_(settingsSheet, 'dataVersion', String(next));
    return next;
  } catch (ignored) {
    return 0;
  }
}

function getConflictTargets_(action, data, tz) {
  const checkKeys = [];
  const writeKeys = [];
  let isBulkWrite = false;
  const cleanMonth = data && data.month ? normalizeMonthLabel_(data.month, tz) : '';
  const sid = String((data && (data.studentId || data.id || (data.student && (data.student.regNo || data.student.Student_ID || data.student.id)) || (data.record && (data.record.studentId || data.record.regNo || data.record.id)))) || '').trim();

  switch (action) {
    case 'recordPayment': {
      const billKey = sid && cleanMonth ? ('Monthly_Billing/' + sid + '-' + cleanMonth.replace(/\s+/g, '-')) : '';
      if (billKey) {
        checkKeys.push(billKey);
        writeKeys.push(billKey);
      }
      if (sid) {
        checkKeys.push('Students/' + sid);
        writeKeys.push('Students/' + sid);
      }
      if (cleanMonth) checkKeys.push('Monthly_Billing/' + cleanMonth);
      break;
    }
    case 'recordPaymentsBatch': {
      const items = Array.isArray(data && data.items) ? data.items : [];
      items.forEach(function (item) {
        const itemSid = String((item && item.studentId) || '').trim();
        const itemMonth = item && item.month ? normalizeMonthLabel_(item.month, tz) : cleanMonth;
        if (itemSid && itemMonth) {
          const billKey = 'Monthly_Billing/' + itemSid + '-' + itemMonth.replace(/\s+/g, '-');
          checkKeys.push(billKey);
          writeKeys.push(billKey);
          checkKeys.push('Monthly_Billing/' + itemMonth);
        }
        if (itemSid) {
          checkKeys.push('Students/' + itemSid);
          writeKeys.push('Students/' + itemSid);
        }
      });
      break;
    }
    case 'updatePaymentDate': {
      const billKey = sid && cleanMonth ? ('Monthly_Billing/' + sid + '-' + cleanMonth.replace(/\s+/g, '-')) : '';
      if (billKey) {
        checkKeys.push(billKey);
        writeKeys.push(billKey);
      }
      break;
    }
    case 'receiveFamilyPayment': {
      const fid = String((data && data.familyId) || '').trim();
      if (fid) {
        const famKey = cleanMonth ? ('Families/' + fid + '/' + cleanMonth) : ('Families/' + fid);
        checkKeys.push(famKey);
        checkKeys.push('Families/' + fid);
        writeKeys.push(famKey);
        writeKeys.push('Families/' + fid);
      }
      if (cleanMonth) checkKeys.push('Monthly_Billing/' + cleanMonth);
      break;
    }
    case 'saveStudent':
    case 'setStatus':
    case 'readmitStudent':
    case 'deleteStudent': {
      if (sid) {
        checkKeys.push('Students/' + sid);
        writeKeys.push('Students/' + sid);
      }
      break;
    }
    case 'saveSettings':
    case 'saveSubjectsConfig': {
      checkKeys.push('Settings');
      writeKeys.push('Settings');
      break;
    }
    case 'generateBills':
    case 'recalculateBills': {
      const mKey = 'Monthly_Billing/' + (cleanMonth || 'all');
      checkKeys.push(mKey);
      writeKeys.push(mKey);
      if (action === 'recalculateBills') isBulkWrite = true;
      break;
    }
    case 'editPayment':
    case 'deletePayment': {
      const pid = String((data && (data.paymentId || data.id)) || '').trim();
      if (pid) {
        checkKeys.push('Payments/' + pid);
        writeKeys.push('Payments/' + pid);
      }
      break;
    }
    case 'saveMarks': {
      const mList = Array.isArray(data && data.marks) ? data.marks : ((data && data.record) ? [data.record] : []);
      if (mList.length) {
        const seenKeys = {};
        mList.forEach(function (m) {
          const mSid = String((m && (m.studentId || m.Student_ID || m.regNo)) || '').trim();
          const mSess = normalizeSessionLabel_((m && (m.session || m.Session)) || '', tz);
          const mTrm = String((m && (m.term || m.Term_Type)) || (data && data.term) || 'all').trim();
          const k = 'Marks/' + (mSid || 'all') + '/' + (mSess || 'cur') + '/' + mTrm;
          if (!seenKeys[k]) {
            seenKeys[k] = true;
            checkKeys.push(k);
            writeKeys.push(k);
          }
        });
      } else {
        const term = String((data && data.term) || 'all').trim();
        const marksKey = 'Marks/' + term;
        checkKeys.push(marksKey);
        writeKeys.push(marksKey);
      }
      break;
    }
    case 'importResults':
    case 'clearResultsTerm': {
      const term = String((data && data.term) || 'all').trim();
      const marksKey = 'Marks/' + term;
      checkKeys.push(marksKey);
      writeKeys.push(marksKey);
      if (action === 'clearResultsTerm') isBulkWrite = true;
      break;
    }
    case 'promoteClass':
    case 'importData':
    case 'restoreBackup':
    case 'carryOverpaymentForward': {
      isBulkWrite = true;
      break;
    }
    default:
      break;
  }
  return { checkKeys: checkKeys, writeKeys: writeKeys, isBulkWrite: isBulkWrite };
}

function checkRecordConflict_(action, data, targets) {
  if (!data || data.expectedDataVersion === undefined || data.expectedDataVersion === null || data.expectedDataVersion === '') return;
  const expected = Number(data.expectedDataVersion);
  if (!Number.isFinite(expected) || expected <= 0) return;

  const conflictExceptions = ['listUsers', 'backupNow', 'exportXlsx', 'enableDailyAutoBackup', 'changePassword'];
  if (conflictExceptions.indexOf(action) >= 0) return;

  const props = getScriptProps_();
  if (props) {
    const bulkVer = parseInt(props.getProperty('ams_bulk_version') || '0', 10) || 0;
    if (bulkVer > expected) {
      throw createConflictError_('This record was just updated in another tab. Refresh and try again.');
    }
    const rvRaw = props.getProperty('ams_record_versions');
    const rv = rvRaw ? parseJsonSetting(rvRaw, {}) : {};
    if (rv && typeof rv === 'object') {
      for (let i = 0; i < targets.checkKeys.length; i += 1) {
        const key = targets.checkKeys[i];
        if (rv[key] !== undefined && Number(rv[key]) > expected) {
          throw createConflictError_('This record was just updated in another tab. Refresh and try again.');
        }
      }
    }
    return;
  }

  const settingsSheet = sheetFor('Settings');
  const bulkFound = findLastByKey_(settingsSheet, 'Key', 'lastBulkWriteVersion');
  const bulkVer = bulkFound ? (parseInt(bulkFound.record.Value, 10) || 0) : 0;
  if (bulkVer > expected) {
    throw createConflictError_('This record was just updated in another tab. Refresh and try again.');
  }

  const rvFound = findLastByKey_(settingsSheet, 'Key', 'recordVersions');
  const rv = rvFound ? parseJsonSetting(rvFound.record.Value, {}) : {};
  if (rv && typeof rv === 'object') {
    for (let i = 0; i < targets.checkKeys.length; i += 1) {
      const key = targets.checkKeys[i];
      if (rv[key] !== undefined && Number(rv[key]) > expected) {
        throw createConflictError_('This record was just updated in another tab. Refresh and try again.');
      }
    }
  }
}

function recordWriteVersions_(targets, nextVersion) {
  if (!targets || !nextVersion) return;
  const props = getScriptProps_();
  if (props) {
    try {
      if (targets.isBulkWrite) {
        props.setProperty('ams_bulk_version', String(nextVersion));
      }
      if (targets.writeKeys && targets.writeKeys.length) {
        const rvRaw = props.getProperty('ams_record_versions');
        const rv = rvRaw ? parseJsonSetting(rvRaw, {}) : {};
        const safeRv = rv && typeof rv === 'object' ? rv : {};
        targets.writeKeys.forEach(function (key) {
          if (key) safeRv[key] = nextVersion;
        });
        const keys = Object.keys(safeRv);
        if (keys.length > 1500) {
          keys.sort(function (a, b) { return Number(safeRv[a] || 0) - Number(safeRv[b] || 0); });
          for (let i = 0; i < keys.length - 1200; i += 1) {
            delete safeRv[keys[i]];
          }
        }
        props.setProperty('ams_record_versions', JSON.stringify(safeRv));
      }
      return;
    } catch (ignored) {}
  }

  const settingsSheet = sheetFor('Settings');
  if (targets.isBulkWrite) {
    upsertSetting_(settingsSheet, 'lastBulkWriteVersion', String(nextVersion));
  }
  if (targets.writeKeys && targets.writeKeys.length) {
    const rvFound = findLastByKey_(settingsSheet, 'Key', 'recordVersions');
    const rv = rvFound ? parseJsonSetting(rvFound.record.Value, {}) : {};
    const safeRv = rv && typeof rv === 'object' ? rv : {};
    targets.writeKeys.forEach(function (key) {
      if (key) safeRv[key] = nextVersion;
    });
    const keys = Object.keys(safeRv);
    if (keys.length > 1500) {
      keys.sort(function (a, b) { return Number(safeRv[a] || 0) - Number(safeRv[b] || 0); });
      for (let i = 0; i < keys.length - 1200; i += 1) {
        delete safeRv[keys[i]];
      }
    }
    upsertSetting_(settingsSheet, 'recordVersions', JSON.stringify(safeRv));
  }
}

function isDailyAutoBackupEnabled_() {
  try {
    const cache = CacheService.getScriptCache();
    const cached = cache.get('ams-autobackup-enabled');
    if (cached === '1') return true;
    if (cached === '0') return false;
    const triggers = ScriptApp.getProjectTriggers();
    const enabled = Array.isArray(triggers) && triggers.some(function (t) {
      return t && typeof t.getHandlerFunction === 'function' && t.getHandlerFunction() === 'runScheduledDailyBackup';
    });
    try { cache.put('ams-autobackup-enabled', enabled ? '1' : '0', TOKEN_TTL_SECONDS); } catch (ignored) {}
    return enabled;
  } catch (ignored) {
    return false;
  }
}

function isMonthInActiveWindow_(monthLabel, activeYear, tz) {
  const parsed = parseMonthYearPair_(monthLabel, tz);
  if (!parsed) return true;
  if (parsed.year === activeYear || parsed.year === activeYear + 1) return true;
  if (parsed.year === activeYear - 1 && parsed.monthIndex === 11) return true;
  return false;
}

function readAction(action, params, identity) {
  const tz = getSheetTimeZone_();
  const familyRows = records(sheetFor('Families'));
  const familiesById = {};
  familyRows.forEach(function (fam) {
    familiesById[String(fam.Family_ID || '')] = fam.Father_Name || '';
  });
  if (action === 'getStudents') return records(sheetFor('Students')).filter(function (student) {
    return !params.className || student.Class === params.className;
  }).map(function (row) { return normalizeStudent(row, familiesById, null, tz); });
  if (action === 'getHistory') return records(sheetFor('Activity_History')).map(function (entry) {
    return { id: entry.Log_ID, time: normalizeTimestamp_(entry.Time), user: entry.User, action: entry.Action, record: entry.Record, oldValue: entry.Old_Value, newValue: entry.New_Value };
  });
  if (action === 'getFeeRegister') {
    const targetMonth = normalizeMonthLabel_(params.month || '', tz);
    const studentsList = params.className ? records(sheetFor('Students')) : null;
    return records(sheetFor('Monthly_Billing')).filter(function (bill) {
      return (!targetMonth || normalizeMonthLabel_(bill.Month_Year, tz) === targetMonth) && (!params.className || studentsList.some(function (student) { return String(student.Student_ID) === String(bill.Student_ID) && student.Class === params.className; }));
    }).map(function (row) { return normalizeBill(row, tz); });
  }
  if (action === 'getResults') return records(sheetFor('Marks')).filter(function (mark) {
    return (!params.className || mark.Class === params.className) && (!params.term || mark.Term_Type === params.term);
  }).map(normalizeMark);
  try {
    ensureCurrentYearRollover_(tz, false);
  } catch (ignored) {}
  const result = {};
  Object.keys(COLLECTIONS).forEach(function (collection) {
    if (collection === 'users' || collection === 'families' || (collection === 'history' && identity.role !== 'Owner')) return;
    result[collection] = records(sheetFor(COLLECTIONS[collection]));
  });
  const rawSettings = {};
  result.settings.forEach(function (item) {
    const canonKey = canonicalSettingsKey_(item.Key);
    if (canonKey && (rawSettings[canonKey] === undefined || item.Key === canonKey)) {
      rawSettings[canonKey] = item.Value;
    }
  });
  const dataVersion = getDataVersion_(rawSettings);
  result.settings = normalizeSettings(rawSettings, {
    feeRows: result.feeStructure,
    subjectRows: result.subjects,
  });
  result.settings.dailyAutoBackupEnabled = isDailyAutoBackupEnabled_();
  result.settings.backupFolderName = BACKUP_FOLDER_NAME;
  result.dataVersion = dataVersion;
  result.advanceCredits = Array.isArray(result.settings.advanceCredits) ? result.settings.advanceCredits : [];
  result.families = familyRows.map(function (fam) {
    return {
      id: String(fam.Family_ID || ''),
      familyId: String(fam.Family_ID || ''),
      fatherName: fam.Father_Name || '',
      contactNo: fam.Contact_No || '',
      address: fam.Address || '',
      createdOn: normalizeTimestamp_(fam.Created_On),
    };
  });
  result.students = result.students.map(function (row) { return normalizeStudent(row, familiesById, result.settings, tz); });
  let billsList = result.bills.map(function (row) { return normalizeBill(row, tz); });
  let paymentsList = result.payments.map(function (row) { return normalizePayment(row, tz); });

  const requestedYear = Number(params.year || 0);
  const allYears = String(params.allYears || '') === '1';
  if (requestedYear > 2000 && !allYears) {
    const prevDecLabel = 'December ' + (requestedYear - 1);
    const windowCutoffKey = String(requestedYear) + '-01';
    const hasPrevDecBill = new Set();
    const latestPreWindowByStudent = new Map();
    billsList.forEach(function (bill) {
      const sid = String(bill.studentId || '').trim();
      if (!sid) return;
      if (bill.month === prevDecLabel) {
        hasPrevDecBill.add(sid);
        return;
      }
      const mk = monthKey(bill.month, tz);
      if (mk && mk < windowCutoffKey) {
        const existingLatest = latestPreWindowByStudent.get(sid);
        if (!existingLatest || mk > existingLatest.mk) {
          latestPreWindowByStudent.set(sid, { mk: mk, bill: bill });
        }
      }
    });
    const fallbackClosingBills = new Set();
    const fallbackClosingMonths = new Set();
    latestPreWindowByStudent.forEach(function (entry, sid) {
      if (!hasPrevDecBill.has(sid)) {
        fallbackClosingBills.add(entry.bill.id || (sid + '|' + entry.bill.month));
        fallbackClosingMonths.add(sid + '|' + entry.bill.month);
      }
    });
    billsList = billsList.filter(function (bill) {
      const sid = String(bill.studentId || '').trim();
      return isMonthInActiveWindow_(bill.month, requestedYear, tz)
        || fallbackClosingBills.has(bill.id || (sid + '|' + bill.month));
    });
    paymentsList = paymentsList.filter(function (pay) {
      const sid = String(pay.studentId || '').trim();
      return isMonthInActiveWindow_(pay.month, requestedYear, tz)
        || fallbackClosingMonths.has(sid + '|' + pay.month);
    });
    result.activeYear = requestedYear;
  }

  result.marks = result.marks.map(normalizeMark);
  result.payments = paymentsList;
  const fullHistoryRows = (result.history || []).map(function (entry) {
    return { id: entry.Log_ID, time: normalizeTimestamp_(entry.Time), user: entry.User, action: entry.Action, record: entry.Record, oldValue: entry.Old_Value, newValue: entry.New_Value };
  });
  const fullHistoryFlag = String(params.fullHistory || '') === '1';
  const HISTORY_PREVIEW_LIMIT = 250;
  if (!fullHistoryFlag && (requestedYear > 2000 && !allYears) && fullHistoryRows.length > HISTORY_PREVIEW_LIMIT) {
    result.history = fullHistoryRows.slice(fullHistoryRows.length - HISTORY_PREVIEW_LIMIT);
    result.historyTrimmed = true;
    result.totalHistoryCount = fullHistoryRows.length;
  } else {
    result.history = fullHistoryRows;
    result.historyTrimmed = false;
    result.totalHistoryCount = fullHistoryRows.length;
  }

  const lastPaymentByBill = new Map();
  result.payments.forEach(function (payment) { lastPaymentByBill.set(payment.studentId + '|' + payment.month, payment); });
  result.bills = billsList.map(function (bill) {
    const payment = lastPaymentByBill.get(bill.studentId + '|' + bill.month);
    return Object.assign({}, bill, { paymentDate: payment ? payment.date : '' });
  });
  return result;
}

function writeAction(action, data, identity) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Another school user is saving a change. Wait a few seconds and try again.');
  try {
    const tz = getSheetTimeZone_();
    const conflictTargets = getConflictTargets_(action, data || {}, tz);
    checkRecordConflict_(action, data || {}, conflictTargets);
    let result;
    switch (action) {
      case 'saveStudent': result = saveStudent(data.student || data, identity, data.mode || 'update'); break;
      case 'saveRecord': result = saveRecord(data, identity); break;
      case 'generateBills': result = generateBills(data, identity); break;
      case 'recalculateBills': result = recalculateBills(data, identity); break;
      case 'recordPayment': result = recordPayment(data, identity); break;
      case 'recordPaymentsBatch': result = recordPaymentsBatch(data, identity); break;
      case 'receiveFamilyPayment': result = receiveFamilyPayment(data, identity); break;
      case 'carryOverpaymentForward': requireRole(identity, ['Owner']); result = carryOverpaymentForward(data, identity); break;
      case 'deletePayment': requireRole(identity, ['Owner']); result = deletePayment(data, identity); break;
      case 'editPayment': requireRole(identity, ['Owner']); result = editPayment(data, identity); break;
      case 'updatePaymentDate': result = updatePaymentDate(data, identity); break;
      case 'saveMarks': result = saveMarks(data, identity); break;
      case 'importResults': result = importResults(data, identity); break;
      case 'clearResultsTerm': requireRole(identity, ['Owner', 'Admin']); result = clearResultsTerm(data, identity); break;
      case 'saveSettings': requireRole(identity, ['Owner', 'Admin']); result = saveSettings(data, identity); break;
      case 'changePassword': requireRole(identity, ['Owner']); result = changePassword(data, identity); break;
      case 'listUsers': requireRole(identity, ['Owner']); result = listUsers(); break;
      case 'saveUser': requireRole(identity, ['Owner']); result = saveUser(data, identity); break;
      case 'deactivateUser': requireRole(identity, ['Owner']); result = deactivateUser(data, identity); break;
      case 'removeUser': requireRole(identity, ['Owner']); result = removeUser(data, identity); break;
      case 'saveSubjectsConfig':
        requireRole(identity, ['Owner', 'Admin']);
        result = saveSubjectsConfig(data, identity);
        break;
      case 'promoteClass': result = promoteClass(data, identity); break;
      case 'setStatus': result = setStatus(data, identity); break;
      case 'readmitStudent': result = readmitStudent(data, identity); break;
      case 'deleteStudent': requireRole(identity, ['Owner']); result = deleteStudent(data, identity); break;
      case 'importData': result = importData(data, identity); break;
      case 'backupNow': requireRole(identity, ['Owner', 'Admin']); result = backupNow(identity); break;
      case 'exportXlsx': requireRole(identity, ['Owner', 'Admin']); result = exportXlsx(identity); break;
      case 'enableDailyAutoBackup': requireRole(identity, ['Owner']); result = enableDailyAutoBackup(identity); break;
      case 'restoreBackup': requireRole(identity, ['Owner']); result = restoreBackup(data.backup || {}, identity); break;
      case 'refreshVisualSheets': requireRole(identity, ['Owner', 'Admin']); result = refreshVisualSheets(identity); break;
      default: throw new Error('Unknown write action: ' + action);
    }
    if (action !== 'listUsers') {
      const nextVer = bumpDataVersion_();
      recordWriteVersions_(conflictTargets, nextVer);
      if (result && typeof result === 'object' && !Array.isArray(result)) {
        result.dataVersion = nextVer;
      }
    }
    return result;
  } finally {
    lock.releaseLock();
  }
}

function updatePaymentDate(data, identity) {
  const tz = getSheetTimeZone_();
  const studentId = String(data.studentId || '').trim();
  const month = normalizeMonthLabel_(data.month || '', tz);
  const date = normalizeIsoDate_(data.date || '', tz);
  if (!studentId || !month || !date) throw new Error('Choose a payment date to save.');
  const sheet = sheetFor('Payments');
  const headers = sheetHeaders_(sheet);
  const values = sheet.getDataRange().getValues();
  const sidCol = headers.indexOf('Student_ID');
  const monthCol = headers.indexOf('Month_Year');
  const pidCol = headers.indexOf('Payment_ID');
  let targetRow = -1;
  let targetRec = null;
  for (let i = values.length - 1; i >= 1; i -= 1) {
    if (String(values[i][sidCol] || '') === studentId && normalizeMonthLabel_(values[i][monthCol] || '', tz) === month) {
      targetRow = i + 1;
      targetRec = rowToObject_(headers, values[i]);
      break;
    }
  }
  if (targetRow < 2 || !targetRec) throw new Error('There is no recorded payment for this bill to update.');
  const oldDate = normalizeIsoDate_(targetRec.Date, tz);
  const payMeta = getPaymentMeta_(identity, tz);
  const studentName = resolveStudentName_(studentId, targetRec.Student_Name);
  const updatedRow = rowFromRecord_(headers, {
    Date: date,
    Time: payMeta.Time,
    Received_By: payMeta.Received_By,
    Student_Name: studentName,
  }, values[targetRow - 1]);
  sheet.getRange(targetRow, 1, 1, headers.length).setValues([updatedRow]);
  logActivity(identity, 'Updated payment date', 'Payments/' + (values[targetRow - 1][pidCol] || targetRec.Payment_ID), String(oldDate), date, studentName);
  const billRec = findStudentBill_(records(sheetFor('Monthly_Billing')), studentId, month, tz);
  syncYearlyFeeIncremental_([{
    studentId: studentId,
    month: month,
    bill: billRec,
    payment: { date: date, time: payMeta.Time, receivedBy: payMeta.Received_By },
  }], tz);
  return { updated: true, date: date };
}

function changePassword(data, identity) {
  requireRole(identity, ['Owner']);
  const rawRole = String(data.targetRole || identity.role || '').trim();
  const targetRole = rawRole.toLowerCase() === 'owner' ? 'Owner' : (rawRole.toLowerCase() === 'admin' ? 'Admin' : '');
  const targetUserId = String(data.targetUserId || '').trim();
  const targetName = normalizePersonName_(data.targetName || '');
  const password = String(data.newPassword || '');
  const currentPassword = data.currentPassword !== undefined && data.currentPassword !== null ? String(data.currentPassword) : '';
  if (password.length < 6) throw new Error('Passwords must be at least 6 characters long.');
  if (!targetRole) throw new Error('Choose Owner or Admin.');
  const sheet = sheetFor('Users');
  ensureHeader(sheet, HEADERS.Users);
  const loaded = getUsersEntries_(sheet);
  const headers = loaded.headers;
  const entries = loaded.entries;
  const roleEntries = entries.filter(function (entry) {
    return String(entry.record.Role || '').trim().toLowerCase() === targetRole.toLowerCase();
  });
  let targetEntry = null;
  if (targetUserId) {
    targetEntry = roleEntries.find(function (entry) {
      return String(entry.record.User_ID || '').trim() === targetUserId;
    }) || null;
  }
  if (!targetEntry && targetName) {
    targetEntry = roleEntries.find(function (entry) {
      return normalizePersonName_(entry.record.Name) === targetName;
    }) || null;
  }
  if (!targetEntry && targetRole === 'Owner') {
    const actorId = String(identity.id || '').trim();
    const actorName = normalizePersonName_(identity.name);
    if (actorId) {
      targetEntry = roleEntries.find(function (entry) { return String(entry.record.User_ID || '').trim() === actorId; }) || null;
    }
    if (!targetEntry && actorName) {
      targetEntry = roleEntries.find(function (entry) { return normalizePersonName_(entry.record.Name) === actorName; }) || null;
    }
  }
  if (!targetEntry) {
    targetEntry = roleEntries.find(function (entry) { return String(entry.record.Active).trim().toLowerCase() !== 'false'; })
      || roleEntries[0]
      || null;
  }
  if (!targetEntry) throw new Error('The requested ' + targetRole + ' account could not be found in the Users sheet.');
  const target = targetEntry.record;
  if (currentPassword !== '' && !verifyPassword(String(target.Password_Hash || ''), currentPassword)) {
    throw new Error('The current password is not correct.');
  }
  ensureUserRowId_(sheet, headers, targetEntry);
  const hashCol = headers.indexOf('Password_Hash');
  if (hashCol < 0) throw new Error('Users sheet is missing the Password_Hash column.');
  const salt = Utilities.getUuid();
  const next = salt + '$' + hashPassword(salt, password);
  sheet.getRange(targetEntry.row, hashCol + 1).setValue(next);
  logActivity(identity, 'Changed password', 'Users/' + targetRole + '/' + target.Name, '[stored securely]', '[updated securely]');
  return { changed: true, id: String(targetEntry.record.User_ID || ''), name: String(target.Name || ''), role: targetRole };
}

function saveRecord(data, identity) {
  const collection = String(data.collection || '');
  const allowed = { students: 'Students', families: 'Families', feeStructure: 'Fee_Structure', bills: 'Monthly_Billing', payments: 'Payments', subjects: 'Subjects_Config', marks: 'Marks' };
  const sheetName = allowed[collection];
  if (!sheetName) throw new Error('This data collection cannot be changed.');
  if (collection === 'students') return saveStudent(data.record || {}, identity);
  return upsert(sheetFor(sheetName), mapRecord(sheetName, data.record || {}), identity);
}

function updateStudentFlagListSettings_(studentId, flags) {
  const keys = Object.keys(flags || {}).filter(function (k) { return flags[k] !== undefined; });
  if (!keys.length) return false;
  const settingsSheet = sheetFor('Settings');
  const values = settingsSheet.getDataRange().getValues();
  const headers = values.length ? values[0].map(function (h) { return String(h || '').trim(); }) : HEADERS.Settings.slice();
  if (headers.some(Boolean)) _headersCache['Settings'] = headers;
  const keyCol = Math.max(0, headers.indexOf('Key'));
  const valCol = Math.max(1, headers.indexOf('Value'));
  const rowByKey = {};
  for (let i = 1; i < values.length; i += 1) {
    const k = String(values[i][keyCol] || '');
    if (k && rowByKey[k] === undefined) rowByKey[k] = i + 1;
  }
  let anyChanged = false;
  const sidStr = String(studentId);
  keys.forEach(function (key) {
    const rowNum = rowByKey[key];
    const currentRaw = rowNum ? values[rowNum - 1][valCol] : '[]';
    const currentList = parseJsonSetting(currentRaw, []);
    const nextSet = new Set(Array.isArray(currentList) ? currentList.map(String) : []);
    const hadBefore = nextSet.has(sidStr);
    const desired = Boolean(flags[key]);
    if (desired) nextSet.add(sidStr);
    else nextSet.delete(sidStr);
    if (hadBefore !== desired) anyChanged = true;
    const encoded = JSON.stringify(Array.from(nextSet));
    if (rowNum) {
      if (String(currentRaw || '') !== encoded) {
        settingsSheet.getRange(rowNum, valCol + 1).setValue(encoded);
      }
    } else {
      appendMapped(settingsSheet, { Key: key, Value: encoded });
    }
  });
  return anyChanged;
}

function saveStudent(student, identity, mode) {
  const tz = getSheetTimeZone_();
  const id = String(student.regNo || student.Student_ID || student.id || '').trim();
  const name = String(student.name || student.Name || '').trim();
  const fatherName = String(student.fatherName || student.Father_Name || '').trim();
  const className = String(student.className || student.Class || '').trim();
  const sex = String(student.sex || student.Sex || '').trim();
  if (!name || !id || !fatherName || !className || !sex) throw new Error('Enter the student name, Reg. No., father’s name, class and sex.');
  const sheet = sheetFor('Students');
  const values = sheet.getDataRange().getValues();
  const headers = values.length ? values[0].map(function (h) { return String(h || '').trim(); }) : HEADERS.Students.slice();
  if (headers.some(Boolean)) _headersCache['Students'] = headers;
  const colMap = headerIndexMap_(headers);
  const idCol = colMap.Student_ID !== undefined ? colMap.Student_ID : 0;
  let existing = null;
  const classRolls = [];
  for (let i = 1; i < values.length; i += 1) {
    const rowArr = values[i];
    if (!rowArr.some(function (v) { return v !== ''; })) continue;
    const rec = rowToObject_(headers, rowArr);
    const sid = String(rowArr[idCol] || '').trim();
    if (sid === id && !existing) {
      existing = { row: i + 1, rawRow: rowArr, record: rec };
    }
    if (rec.Class === className && sid !== id) {
      classRolls.push(Number(rec.Roll_No) || 0);
    }
  }
  if (existing && mode === 'create') throw new Error('That Reg. No. is already in use. Please choose a unique number.');
  const old = existing ? JSON.stringify(existing.record) : '';
  let familyId = String(student.familyId || student.Family_ID || '').trim();
  if (familyId) {
    const famSheet = sheetFor('Families');
    if (!findByKey(famSheet, 'Family_ID', familyId)) {
      appendMapped(famSheet, {
        Family_ID: familyId,
        Father_Name: fatherName,
        Contact_No: '',
        Address: '',
        Created_On: new Date().toISOString(),
      });
    }
  } else {
    familyId = findOrCreateFamily(fatherName, identity, tz);
  }
  const rollNo = student.rollNo || (existing && existing.record.Class === className && existing.record.Roll_No)
    || String(Math.max(0, ...classRolls) + 1);
  const flagsChanged = updateStudentFlagListSettings_(id, {
    discountLockedIds: student.discountLocked,
    tuitionWaivedIds: student.tuitionWaived,
  });
  const record = mapRecord('Students', Object.assign({}, student, {
    id: id, regNo: id, name: name, fatherName: fatherName, className: className,
    sex: sex, familyId: familyId, status: student.status || 'Active', rollNo: rollNo,
  }));
  const nextRowArr = rowFromRecord_(headers, record, existing ? existing.rawRow : null);
  if (existing) sheet.getRange(existing.row, 1, 1, nextRowArr.length).setValues([nextRowArr]);
  else sheet.appendRow(nextRowArr);
  if (_studentNameCache) _studentNameCache[id] = name;

  const updatedBills = [];
  const rawUpdatedBills = [];
  const shouldSyncBills = Boolean(existing) && (
    flagsChanged
    || String(existing.record.Name || '') !== name
    || String(existing.record.Class || '') !== className
    || String(existing.record.Family_ID || '') !== familyId
    || String(existing.record.Exemption_Status || '') !== String(record.Exemption_Status || '')
    || Number(existing.record.Discount_Percent || 0) !== Number(record.Discount_Percent || 0)
    || String(existing.record.Status || 'Active') !== String(record.Status || 'Active')
  );
  if (shouldSyncBills) {
    const ctx = buildBillingContext_(tz);
    const billing = ctx.billingSheet;
    const bHeaders = ctx.billHeaders;
    const rows = ctx.existingBillRows;
    let changed = false;
    for (let i = 0; i < rows.length; i += 1) {
      const billObj = rowToObject_(bHeaders, rows[i]);
      if (String(billObj.Student_ID) !== id || Number(billObj.Received || 0) > 0) continue;
      const cleanMonth = normalizeMonthLabel_(billObj.Month_Year, tz);
      const fresh = calculateBillFromContext_(record, cleanMonth, ctx, false);
      fresh.Ledger_ID = billObj.Ledger_ID;
      fresh.Student_ID = id;
      fresh.Student_Name = name;
      fresh.Month_Year = cleanMonth;
      fresh.Received = 0;
      fresh.Remaining = fresh.Total_Payable;
      fresh.Receipt_No = billObj.Receipt_No || fresh.Receipt_No || allocateReceiptFromContext_(ctx);
      rows[i] = rowFromRecord_(bHeaders, fresh, rows[i]);
      updatedBills.push(normalizeBill(fresh, tz));
      rawUpdatedBills.push(fresh);
      changed = true;
    }
    if (changed && rows.length) {
      billing.getRange(2, 1, rows.length, bHeaders.length).setValues(rows);
      flushReceiptCounterIfNeeded_(ctx);
    }
  }
  logActivity(identity, existing ? 'Updated student' : 'Added student', 'Students/' + id, old, JSON.stringify(record), name);
  const flagSettings = (student.discountLocked !== undefined || student.tuitionWaived !== undefined)
    ? {
        discountLockedIds: student.discountLocked ? [id] : [],
        tuitionWaivedIds: student.tuitionWaived ? [id] : [],
      }
    : null;
  const normalizedOut = normalizeStudent(record, { [familyId]: fatherName }, flagSettings, tz);
  if (updatedBills.length) normalizedOut.updatedBills = updatedBills;
  syncYearlyStudentRowIncremental_(record, fatherName, rawUpdatedBills, tz);
  return normalizedOut;
}

function findOrCreateFamily(fatherName, identity, tz) {
  if (!fatherName.trim()) throw new Error('Father’s name is required to create a family.');
  const sheet = sheetFor('Families');
  const allFamilies = records(sheet);
  const existing = allFamilies.find(function (family) { return String(family.Father_Name).trim().toLowerCase() === fatherName.trim().toLowerCase(); });
  if (existing) return existing.Family_ID;
  const nextNumber = allFamilies.reduce(function (maximum, family) {
    return Math.max(maximum, Number(String(family.Family_ID || '').replace(/\D/g, '')) || 0);
  }, 0) + 1;
  const id = formatFamilyId(settingsMap().familyIdFormat || 'F####', nextNumber);
  appendMapped(sheet, {
    Family_ID: id,
    Father_Name: fatherName,
    Contact_No: '',
    Address: '',
    Created_On: new Date().toISOString(),
  });
  return id;
}

function formatFamilyId(format, serial) {
  const pattern = String(format || 'F####');
  const match = pattern.match(/#+/);
  if (!match) throw new Error('Family ID format must contain at least one # placeholder.');
  return pattern.replace(match[0], String(serial).padStart(match[0].length, '0'));
}

function isStudentNoFee_(student, settings) {
  const noFeeStatuses = parseJsonSetting(settings.noFeeStatuses || settings.No_Fee_Statuses, ['Orphan', 'Staff Child']);
  const tuitionWaivedIds = parseJsonSetting(settings.tuitionWaivedIds, []);
  const sid = String(student.Student_ID || student.regNo || student.id || '');
  if (Array.isArray(tuitionWaivedIds) && tuitionWaivedIds.map(String).indexOf(sid) >= 0) return true;
  if (student.tuitionWaived === true) return true;
  const exemptionStatus = String(student.Exemption_Status || student.exemptionStatus || '');
  const rawDiscountNum = parseFloat(String(student.Discount_Percent ?? student.discountPercent ?? '0').replace(/%/g, '').trim()) || 0;
  return rawDiscountNum >= 100
    || exemptionStatus.toLowerCase() === 'no fee'
    || /100\s*%|full\s*concession|free\s*education|concession\s*100|waived/i.test(exemptionStatus)
    || (Array.isArray(noFeeStatuses) && noFeeStatuses.some(function (status) { return exemptionStatus.toLowerCase().indexOf(String(status).toLowerCase()) >= 0; }));
}

function findStudentBill_(bills, studentId, month, tz) {
  const sid = String(studentId || '').trim();
  const cleanMonth = normalizeMonthLabel_(month, tz);
  const targetLedgerId = sid + '-' + cleanMonth.replace(/\s+/g, '-');
  return bills.find(function (b) {
    return String(b.Ledger_ID) === targetLedgerId
      || (String(b.Student_ID) === sid && normalizeMonthLabel_(b.Month_Year, tz) === cleanMonth);
  }) || null;
}

function buildBillingContext_(tz) {
  const timeZone = tz || getSheetTimeZone_();
  const studentsSheet = sheetFor('Students');
  const settingsSheet = sheetFor('Settings');
  const feeSheet = sheetFor('Fee_Structure');
  const billingSheet = sheetFor('Monthly_Billing');

  const settings = {};
  records(settingsSheet).forEach(function (row) { settings[row.Key] = row.Value; });

  const allStudents = records(studentsSheet);
  const studentNameById = {};
  allStudents.forEach(function (s) {
    const sid = String(s.Student_ID || '').trim();
    const sname = String(s.Name || '').trim();
    if (sid && sname) studentNameById[sid] = sname;
  });
  _studentNameCache = Object.assign({}, _studentNameCache || {}, studentNameById);
  const activeStudents = allStudents.filter(function (s) {
    return String(s.Status || 'Active').trim().toLowerCase() === 'active';
  });
  const activeStudentsByFamily = {};
  activeStudents.forEach(function (item) {
    const fid = String(item.Family_ID || '');
    if (!activeStudentsByFamily[fid]) activeStudentsByFamily[fid] = [];
    activeStudentsByFamily[fid].push(item);
  });
  Object.keys(activeStudentsByFamily).forEach(function (fid) {
    activeStudentsByFamily[fid].sort(function (a, b) {
      return String(a.Student_ID).localeCompare(String(b.Student_ID), undefined, { numeric: true });
    });
  });

  const storedRates = records(feeSheet).reduce(function (result, item) {
    const cls = String(item.Class || '').trim();
    if (cls) result[cls] = Number(item.Base_Tuition_Fee || 0);
    return result;
  }, {});

  const billValues = billingSheet.getDataRange().getValues();
  const billHeaders = billValues.length ? billValues[0].map(function (h) { return String(h || '').trim(); }) : HEADERS.Monthly_Billing.slice();
  const existingBillRows = billValues.length > 1 ? billValues.slice(1) : [];
  const billsByLedgerId = new Map();
  const billsByStudentMonth = new Map();
  const billsByStudent = new Map();

  for (let i = 0; i < existingBillRows.length; i += 1) {
    const rowArr = existingBillRows[i];
    if (!rowArr.some(function (c) { return c !== ''; })) continue;
    const obj = rowToObject_(billHeaders, rowArr);
    const lid = String(obj.Ledger_ID || '').trim();
    const sid = String(obj.Student_ID || '').trim();
    const m = normalizeMonthLabel_(obj.Month_Year, timeZone);
    const entryObj = { rowIndex: i, record: obj };
    if (lid) billsByLedgerId.set(lid, entryObj);
    if (sid && m) {
      billsByStudentMonth.set(sid + '|' + m, entryObj);
      if (!billsByStudent.has(sid)) billsByStudent.set(sid, []);
      billsByStudent.get(sid).push({ month: m, mk: monthKey(m, timeZone), entry: entryObj });
    }
  }

  const receiptCounterKey = settings.receiptCounter !== undefined ? 'receiptCounter' : 'Receipt_Counter';
  const initialReceiptCounter = Number(settings.receiptCounter || settings.Receipt_Counter || 1);

  return {
    tz: timeZone,
    settingsSheet: settingsSheet,
    settings: settings,
    rateHistory: parseJsonSetting(settings.feeRateHistory || settings.Fee_Rate_History, []),
    paperMonths: parseJsonSetting(settings.paperFundMonths || settings.Paper_Fund_Months, []),
    paperRatesSetting: parseJsonSetting(settings.paperFundRates || settings.Paper_Fund_Rates, {}),
    examMonths: parseJsonSetting(settings.examFeeMonths || settings.Exam_Fee_Months, []),
    examRatesSetting: parseJsonSetting(settings.examFeeRates || settings.Exam_Fee_Rates, {}),
    advanceCredits: parseJsonSetting(settings.advanceCredits, []),
    storedRates: storedRates,
    allStudents: allStudents,
    studentNameById: studentNameById,
    activeStudents: activeStudents,
    activeStudentsByFamily: activeStudentsByFamily,
    billingSheet: billingSheet,
    billHeaders: billHeaders,
    existingBillRows: existingBillRows,
    billsByLedgerId: billsByLedgerId,
    billsByStudentMonth: billsByStudentMonth,
    billsByStudent: billsByStudent,
    receiptCounterKey: receiptCounterKey,
    initialReceiptCounter: initialReceiptCounter,
    receiptCounter: initialReceiptCounter,
    receiptCounterDirty: false,
  };
}

function registerBillInContext_(ctx, sid, month, entryObj) {
  if (!ctx || !sid || !month || !entryObj) return;
  const cleanMonth = normalizeMonthLabel_(month, ctx.tz);
  if (entryObj.record && entryObj.record.Ledger_ID) {
    ctx.billsByLedgerId.set(String(entryObj.record.Ledger_ID), entryObj);
  }
  ctx.billsByStudentMonth.set(String(sid) + '|' + cleanMonth, entryObj);
  if (!ctx.billsByStudent) ctx.billsByStudent = new Map();
  const list = ctx.billsByStudent.get(String(sid)) || [];
  const mk = monthKey(cleanMonth, ctx.tz);
  const existingIdx = list.findIndex(function (item) { return item.month === cleanMonth; });
  if (existingIdx >= 0) list[existingIdx] = { month: cleanMonth, mk: mk, entry: entryObj };
  else list.push({ month: cleanMonth, mk: mk, entry: entryObj });
  ctx.billsByStudent.set(String(sid), list);
}

function allocateReceiptFromContext_(ctx) {
  const num = ctx.receiptCounter;
  ctx.receiptCounter += 1;
  ctx.receiptCounterDirty = true;
  return num;
}

function flushReceiptCounterIfNeeded_(ctx) {
  if (!ctx || !ctx.receiptCounterDirty) return;
  const found = findByKey(ctx.settingsSheet, 'Key', ctx.receiptCounterKey);
  if (found) setCellByHeader_(ctx.settingsSheet, found.row, 'Value', String(ctx.receiptCounter));
  else appendMapped(ctx.settingsSheet, { Key: ctx.receiptCounterKey, Value: String(ctx.receiptCounter) });
  ctx.receiptCounterDirty = false;
}

function findStudentBillInContext_(ctx, studentId, month) {
  const sid = String(studentId || '').trim();
  const cleanMonth = normalizeMonthLabel_(month, ctx.tz);
  const targetLedgerId = sid + '-' + cleanMonth.replace(/\s+/g, '-');
  const byLid = ctx.billsByLedgerId.get(targetLedgerId);
  if (byLid) return byLid.record;
  const bySm = ctx.billsByStudentMonth.get(sid + '|' + cleanMonth);
  return bySm ? bySm.record : null;
}

function findLatestPriorBillInContext_(ctx, studentId, targetMonth) {
  const sid = String(studentId || '').trim();
  const cleanTarget = normalizeMonthLabel_(targetMonth, ctx.tz);
  const prevMonth = previousMonthLabel_(cleanTarget, ctx.tz);
  if (prevMonth) {
    const exact = findStudentBillInContext_(ctx, sid, prevMonth);
    if (exact) return exact;
  }
  const targetMk = monthKey(cleanTarget, ctx.tz);
  const list = (ctx.billsByStudent && ctx.billsByStudent.get(sid)) || [];
  let best = null;
  list.forEach(function (item) {
    if (item && item.mk && item.mk < targetMk && (!best || item.mk > best.mk)) {
      best = item;
    }
  });
  return best ? best.entry.record : null;
}

function lookupClassRate_(ratesObj, className) {
  if (!ratesObj || typeof ratesObj !== 'object') return undefined;
  const raw = String(className || '');
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (ratesObj[raw] !== undefined && ratesObj[raw] !== '') return Number(ratesObj[raw]);
  if (ratesObj[trimmed] !== undefined && ratesObj[trimmed] !== '') return Number(ratesObj[trimmed]);
  const lower = trimmed.toLowerCase();
  const keys = Object.keys(ratesObj);
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i];
    if (String(k || '').trim().toLowerCase() === lower && ratesObj[k] !== undefined && ratesObj[k] !== '') {
      return Number(ratesObj[k]);
    }
  }
  return undefined;
}

function calculateBillFromContext_(student, month, ctx, consumeReceipt) {
  const cleanMonth = normalizeMonthLabel_(month, ctx.tz);
  const studentFamilyId = String(student.Family_ID || '');
  const studentId = String(student.Student_ID || '');
  const studentClass = String(student.Class || student.className || '').trim();
  const family = ctx.activeStudentsByFamily[studentFamilyId] || [];
  const position = family.findIndex(function (item) { return String(item.Student_ID) === studentId; });
  const settings = ctx.settings;

  const billMonth = monthKey(cleanMonth, ctx.tz);
  const matchingRate = (Array.isArray(ctx.rateHistory) ? ctx.rateHistory : []).filter(function (entry) {
    return entry.effectiveFrom && monthKey(entry.effectiveFrom, ctx.tz) <= billMonth;
  }).sort(function (a, b) { return monthKey(a.effectiveFrom, ctx.tz).localeCompare(monthKey(b.effectiveFrom, ctx.tz)); }).pop();

  const historyRates = matchingRate && matchingRate.feeRates ? matchingRate.feeRates : null;
  const noFee = isStudentNoFee_(student, settings);
  const rawDiscountNum = parseFloat(String(student.Discount_Percent || '0').replace(/%/g, '').trim()) || 0;
  const tuitionResolved = lookupClassRate_(historyRates, studentClass);
  const storedTuition = lookupClassRate_(ctx.storedRates, studentClass);
  const defaultTuition = lookupClassRate_(DEFAULT_FEE_RATES, studentClass);
  const tuition = Number(
    (tuitionResolved !== undefined ? tuitionResolved : (storedTuition !== undefined ? storedTuition : defaultTuition)) || 0
  );
  const maximumDiscount = Math.max(0, Math.min(100, Number(settings.maxDiscountPercent || 100)));
  const discountPercent = Math.min(maximumDiscount, Math.max(0, rawDiscountNum));
  const siblingChild = Math.max(1, Number(settings.siblingDiscountChild || 3));
  const siblingEnabled = String(settings.siblingDiscountEnabled) !== 'false';
  const siblingPercent = Math.max(0, Math.min(maximumDiscount, Number(settings.siblingDiscountPercent || 50)));
  const effectivePct = position === siblingChild - 1 && siblingEnabled
    ? Math.max(siblingPercent, discountPercent)
    : discountPercent;
  const siblingDiscount = noFee ? 0 : Math.round(tuition * effectivePct / 100);

  const monthName = cleanMonth.split(' ')[0].toLowerCase();
  const historyPaper = matchingRate && matchingRate.paperFundRates ? matchingRate.paperFundRates : null;
  const historyExam = matchingRate && matchingRate.examFeeRates ? matchingRate.examFeeRates : null;
  const paperRateResolved = lookupClassRate_(historyPaper, studentClass);
  const storedPaperRate = lookupClassRate_(ctx.paperRatesSetting, studentClass);
  const examRateResolved = lookupClassRate_(historyExam, studentClass);
  const storedExamRate = lookupClassRate_(ctx.examRatesSetting, studentClass);
  const paperFund = !noFee && Array.isArray(ctx.paperMonths) && ctx.paperMonths.some(function (item) { return String(item).toLowerCase() === monthName; })
    ? Number((paperRateResolved !== undefined ? paperRateResolved : (storedPaperRate !== undefined ? storedPaperRate : (settings.paperFundRate ?? settings.Paper_Fund_Rate ?? 0))) || 0)
    : 0;
  const examFee = !noFee && Array.isArray(ctx.examMonths) && ctx.examMonths.some(function (item) { return String(item).toLowerCase() === monthName; })
    ? Number((examRateResolved !== undefined ? examRateResolved : (storedExamRate !== undefined ? storedExamRate : (settings.examFeeRate ?? settings.Exam_Fee_Rate ?? 0))) || 0)
    : 0;

  const prevBill = findLatestPriorBillInContext_(ctx, studentId, cleanMonth);
  const fallbackYearArrears = Number(student.Previous_Year_Arrears ?? student.previousYearArrears ?? student.previousRemaining ?? 0) || 0;
  const arrears = noFee ? 0 : (prevBill ? (Number(prevBill.Remaining || 0) || 0) : fallbackYearArrears);

  const other = noFee ? 0 : Math.max(0, Number(student.Other || 0));
  const advCredit = Array.isArray(ctx.advanceCredits)
    ? ctx.advanceCredits.filter(function (c) {
        return (String(c.studentId || '') === studentId || String(c.regNo || '') === studentId)
          && normalizeMonthLabel_(c.toMonth, ctx.tz) === cleanMonth;
      }).reduce(function (s, c) { return s + Number(c.amount || 0); }, 0)
    : 0;

  const netCharges = Math.max(0, tuition - siblingDiscount) + paperFund + examFee + other;
  const total = noFee ? 0 : (netCharges + arrears - advCredit);
  const receiptNo = consumeReceipt === false ? '' : allocateReceiptFromContext_(ctx);

  return {
    Tuition: noFee ? 0 : tuition,
    Sibling_Discount: noFee ? 0 : siblingDiscount,
    Paper_Fund: paperFund,
    Exam_Fee: examFee,
    Other: other,
    Arrears: noFee ? 0 : arrears,
    Total_Payable: total,
    Received: 0,
    Remaining: total,
    Payment_Status: noFee ? 'No Fee' : (total <= 0 ? 'Paid' : 'Unpaid'),
    Receipt_No: receiptNo,
  };
}

function generateBills(data, identity) {
  const ctx = buildBillingContext_();
  const month = normalizeMonthLabel_(data.month || '', ctx.tz);
  if (!month) throw new Error('Choose a month before making bills.');

  const filterClass = String(data.className || '').trim();
  const students = ctx.activeStudents.filter(function (student) {
    return !filterClass || String(student.Class || '').trim().toLowerCase() === filterClass.toLowerCase();
  });

  const newRows = [];
  const logEntries = [];
  let generated = 0;
  let existingCount = 0;

  const createdBills = [];
  students.forEach(function (student) {
    const sid = String(student.Student_ID);
    if (findStudentBillInContext_(ctx, sid, month)) {
      existingCount += 1;
      return;
    }
    const ledgerId = sid + '-' + month.replace(/\s+/g, '-');
    const row = calculateBillFromContext_(student, month, ctx, true);
    row.Ledger_ID = ledgerId;
    row.Student_ID = sid;
    row.Student_Name = student.Name || ctx.studentNameById[sid] || '';
    row.Month_Year = month;
    newRows.push(rowFromRecord_(ctx.billHeaders, row));
    registerBillInContext_(ctx, sid, month, { rowIndex: -1, record: row });
    createdBills.push(row);
    logEntries.push({
      action: 'Generated bill',
      record: 'Monthly_Billing/' + ledgerId,
      studentName: row.Student_Name,
      oldValue: '',
      newValue: JSON.stringify(row),
    });
    generated += 1;
  });

  if (newRows.length) {
    const lastRow = ctx.billingSheet.getLastRow();
    ctx.billingSheet.getRange(lastRow + 1, 1, newRows.length, ctx.billHeaders.length).setValues(newRows);
    flushReceiptCounterIfNeeded_(ctx);
    appendLogsBatch_(identity, logEntries);
    const parsedMonth = parseMonthYearPair_(month, ctx.tz);
    if (parsedMonth) {
      const monthFastOk = syncYearlyFeeMonthBlock_(parsedMonth.year, parsedMonth.monthIndex, createdBills, ctx.tz);
      if (!monthFastOk) {
        const pre = buildYearlyPreloadedData_(ctx.tz, { includeFeeData: true, includeMarksData: false });
        syncYearlyFeeSheet_(parsedMonth.year, pre);
        const ssActive = SpreadsheetApp.getActiveSpreadsheet();
        const ssNext = ssActive && (ssActive.getSheetByName(feeRegisterTabName_(parsedMonth.year + 1)) || ssActive.getSheetByName(String(parsedMonth.year + 1)));
        if (parsedMonth.monthIndex === 11 && ssNext) {
          syncYearlyFeeSheet_(parsedMonth.year + 1, pre);
        }
      }
    }
  }
  return {
    generated: generated,
    existingCount: existingCount,
    alreadyGenerated: generated === 0 && existingCount > 0,
    month: month,
  };
}

function calculateBill(student, month) {
  const ctx = buildBillingContext_();
  const result = calculateBillFromContext_(student, month, ctx, true);
  flushReceiptCounterIfNeeded_(ctx);
  return result;
}

function monthKey(value, tz) {
  const text = normalizeMonthLabel_(value, tz);
  const yearMonth = text.match(/^(\d{4})-(\d{1,2})$/);
  if (yearMonth) return yearMonth[1] + '-' + String(yearMonth[2]).padStart(2, '0');
  const date = new Date(text + ' 1');
  return isNaN(date.getTime()) ? text : date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
}

function previousMonthLabel_(month, tz) {
  const timeZone = tz || getSheetTimeZone_();
  const clean = normalizeMonthLabel_(month, timeZone);
  const date = new Date(clean + ' 1');
  if (isNaN(date.getTime())) return '';
  date.setMonth(date.getMonth() - 1);
  return Utilities.formatDate(date, timeZone, 'MMMM yyyy');
}

function nextMonthLabel_(month, tz) {
  const timeZone = tz || getSheetTimeZone_();
  const clean = normalizeMonthLabel_(month, timeZone);
  const date = new Date(clean + ' 1');
  if (isNaN(date.getTime())) return '';
  date.setMonth(date.getMonth() + 1);
  return Utilities.formatDate(date, timeZone, 'MMMM yyyy');
}

function previousBalance(studentId, month) {
  const tz = getSheetTimeZone_();
  const clean = normalizeMonthLabel_(month, tz);
  const allBills = records(sheetFor('Monthly_Billing'));
  const previous = previousMonthLabel_(clean, tz);
  const exact = previous ? findStudentBill_(allBills, studentId, previous, tz) : null;
  if (exact) return Number(exact.Remaining || 0) || 0;
  const targetMk = monthKey(clean, tz);
  const sidStr = String(studentId || '').trim();
  let best = null;
  let bestMk = '';
  allBills.forEach(function (b) {
    if (String(b.Student_ID || '').trim() !== sidStr) return;
    const mk = monthKey(b.Month_Year, tz);
    if (mk && mk < targetMk && (!best || mk > bestMk)) {
      best = b;
      bestMk = mk;
    }
  });
  return best ? (Number(best.Remaining || 0) || 0) : 0;
}

function writeBillEntryInContext_(ctx, entry, recordObj) {
  const headers = ctx.billHeaders;
  if (entry && entry.rowIndex >= 0) {
    const rowNum = entry.rowIndex + 2;
    const rowArr = rowFromRecord_(headers, recordObj, ctx.existingBillRows[entry.rowIndex]);
    ctx.existingBillRows[entry.rowIndex] = rowArr;
    ctx.billingSheet.getRange(rowNum, 1, 1, headers.length).setValues([rowArr]);
    return entry.rowIndex;
  }
  const rowArr = rowFromRecord_(headers, recordObj);
  ctx.billingSheet.appendRow(rowArr);
  const newIndex = ctx.existingBillRows.length;
  ctx.existingBillRows.push(rowArr);
  return newIndex;
}

function syncSubsequentBillsArrears_(studentId, fromMonth, preloadedCtx, identity) {
  const tz = (preloadedCtx && preloadedCtx.tz) || getSheetTimeZone_();
  const sid = String(studentId || '').trim();
  const cleanFrom = normalizeMonthLabel_(fromMonth, tz);
  if (!sid || !cleanFrom) return [];
  const ctx = preloadedCtx || buildBillingContext_(tz);
  const fromBill = findStudentBillInContext_(ctx, sid, cleanFrom);
  if (!fromBill) return [];

  const fromMk = monthKey(cleanFrom, tz);
  const studentBills = (ctx.billsByStudent && ctx.billsByStudent.get(sid)) || [];
  const subsequent = studentBills
    .filter(function (item) { return item && item.mk && item.mk > fromMk; })
    .sort(function (a, b) { return a.mk < b.mk ? -1 : (a.mk > b.mk ? 1 : 0); });
  if (!subsequent.length) return [];

  const updatedNormalized = [];
  let carryRemaining = Number(fromBill.Remaining || 0) || 0;

  subsequent.forEach(function (item) {
    const nextEntry = item.entry;
    const nextBill = nextEntry.record;
    const nextMonth = item.month;
    const isNoFee = String(nextBill.Payment_Status || '') === 'No Fee';
    const nextArrears = isNoFee ? 0 : carryRemaining;
    const netTuition = Math.max(0, Number(nextBill.Tuition || 0) - Number(nextBill.Sibling_Discount || 0));
    const charges = isNoFee ? 0 : (netTuition + Number(nextBill.Paper_Fund || 0) + Number(nextBill.Exam_Fee || 0) + Number(nextBill.Other || 0));
    const advCredit = (!isNoFee && Array.isArray(ctx.advanceCredits))
      ? ctx.advanceCredits.filter(function (c) {
          return (String(c.studentId || '') === sid || String(c.regNo || '') === sid)
            && normalizeMonthLabel_(c.toMonth, tz) === nextMonth;
        }).reduce(function (s, c) { return s + Number(c.amount || 0); }, 0)
      : 0;
    const nextTotalPayable = isNoFee ? 0 : (charges + nextArrears - advCredit);
    const nextReceived = Number(nextBill.Received || 0);
    const nextRemaining = isNoFee ? 0 : (nextTotalPayable < 0 ? (nextTotalPayable - nextReceived) : Math.max(0, nextTotalPayable - nextReceived));
    const nextStatus = isNoFee
      ? 'No Fee'
      : (nextRemaining <= 0 ? 'Paid' : nextReceived > 0 ? 'Partial' : 'Unpaid');
    const studentName = resolveStudentName_(sid, nextBill.Student_Name || (ctx.studentNameById && ctx.studentNameById[sid]));
    const updatedNext = Object.assign({}, nextBill, {
      Student_Name: studentName,
      Arrears: nextArrears,
      Total_Payable: nextTotalPayable,
      Remaining: nextRemaining,
      Payment_Status: nextStatus,
    });
    const rowIndex = writeBillEntryInContext_(ctx, nextEntry, updatedNext);
    const savedObj = { rowIndex: rowIndex, record: updatedNext };
    registerBillInContext_(ctx, sid, nextMonth, savedObj);
    updatedNormalized.push(normalizeBill(updatedNext, tz));
    if (!isNoFee) carryRemaining = nextRemaining;
  });

  return updatedNormalized;
}

function syncNextMonthArrears_(studentId, fromMonth, preloadedCtx, identity) {
  const list = syncSubsequentBillsArrears_(studentId, fromMonth, preloadedCtx, identity);
  return list.length ? list[0] : null;
}

function recordPaymentInContext_(ctx, data, identity, payMeta, deferLogsAndFlush) {
  const tz = ctx.tz;
  const studentId = String(data.studentId || '').trim();
  const amount = Number(data.amount);
  const month = normalizeMonthLabel_(data.month || '', tz);
  if (!studentId || !month || !Number.isFinite(amount) || amount <= 0) throw new Error('Choose a student, month and enter a payment greater than zero.');
  if (amount > 1000000) throw new Error('Payment amount cannot exceed Rs. 1,000,000.');

  const student = ctx.allStudents.find(function (s) { return String(s.Student_ID) === studentId; });
  if (student && isStudentNoFee_(student, ctx.settings)) {
    throw new Error('Cannot receive payments for No Fee student (' + student.Name + ').');
  }
  const studentName = (student && student.Name) || (ctx.studentNameById && ctx.studentNameById[studentId]) || resolveStudentName_(studentId);

  const ledgerIdTarget = studentId + '-' + month.replace(/\s+/g, '-');
  let billEntry = ctx.billsByLedgerId.get(ledgerIdTarget) || ctx.billsByStudentMonth.get(studentId + '|' + month);
  let bill = billEntry ? billEntry.record : null;
  const logEntries = [];

  if (!bill) {
    if (!student) throw new Error('Student not found.');
    const created = calculateBillFromContext_(student, month, ctx, true);
    created.Ledger_ID = ledgerIdTarget;
    created.Student_ID = studentId;
    created.Student_Name = studentName;
    created.Month_Year = month;
    const createdIdx = writeBillEntryInContext_(ctx, null, created);
    billEntry = { rowIndex: createdIdx, record: created };
    registerBillInContext_(ctx, studentId, month, billEntry);
    if (!deferLogsAndFlush) flushReceiptCounterIfNeeded_(ctx);
    logEntries.push({
      action: 'Generated bill',
      record: 'Monthly_Billing/' + ledgerIdTarget,
      studentName: studentName,
      oldValue: '',
      newValue: JSON.stringify(created),
    });
    bill = created;
  }

  const old = JSON.stringify(bill);
  const currentRemaining = Number(bill.Total_Payable || 0) - Number(bill.Received || 0);
  if (amount > Math.max(0, currentRemaining)) {
    throw new Error('Payment (Rs. ' + amount + ') cannot be greater than the remaining bill balance (Rs. ' + Math.max(0, currentRemaining) + ').');
  }

  const received = Number(bill.Received || 0) + amount;
  const rawRem = Number(bill.Total_Payable || 0) - received;
  const remaining = Number(bill.Total_Payable || 0) < 0 ? rawRem : Math.max(0, rawRem);
  const nextStatus = remaining <= 0 ? 'Paid' : (received > 0 ? 'Partial' : 'Unpaid');
  const next = Object.assign({}, bill, {
    Student_Name: studentName,
    Month_Year: month,
    Received: received,
    Remaining: remaining,
    Payment_Status: nextStatus,
  });
  const savedIdx = writeBillEntryInContext_(ctx, billEntry, next);
  const savedEntry = { rowIndex: savedIdx, record: next };
  registerBillInContext_(ctx, studentId, month, savedEntry);

  const paymentDate = normalizeIsoDate_(data.date || new Date(), tz);
  const familyId = String(data.familyId || (student && student.Family_ID) || '');
  const payment = {
    Payment_ID: Utilities.getUuid(),
    Family_ID: familyId,
    Student_ID: studentId,
    Student_Name: studentName,
    Month_Year: month,
    Amount: amount,
    Date: paymentDate,
    Time: payMeta.Time,
    Received_By: payMeta.Received_By,
    Receipt_No: bill.Receipt_No,
  };

  const cascadedBills = syncSubsequentBillsArrears_(studentId, month, ctx, identity);
  const nextBillNormalized = cascadedBills.length ? cascadedBills[0] : null;
  logEntries.push({
    action: 'Recorded payment',
    record: 'Monthly_Billing/' + bill.Ledger_ID,
    studentName: studentName,
    oldValue: old,
    newValue: JSON.stringify(Object.assign({}, next, { paidNow: amount, paymentDate: paymentDate, paymentId: payment.Payment_ID })),
  });

  const normalizedBill = Object.assign(normalizeBill(next, tz), { paymentDate: paymentDate });
  const normalizedPayment = normalizePayment(payment, tz);
  const sheetUpdates = [{
    studentId: studentId,
    month: month,
    bill: next,
    payment: { date: paymentDate, time: payment.Time, receivedBy: payment.Received_By },
  }];
  cascadedBills.forEach(function (cb) {
    sheetUpdates.push({
      studentId: studentId,
      month: cb.month,
      bill: cb,
      payment: null,
    });
  });
  return {
    paymentRecord: payment,
    normalizedPayment: normalizedPayment,
    normalizedBill: normalizedBill,
    nextBillNormalized: nextBillNormalized,
    cascadedBills: cascadedBills,
    logEntries: logEntries,
    sheetUpdates: sheetUpdates,
  };
}

function recordPayment(data, identity) {
  const idemKey = String(data.idempotencyKey || '').trim();
  if (idemKey) {
    const cached = CacheService.getScriptCache().get('ams-idem-' + idemKey);
    if (cached) return JSON.parse(cached);
  }
  const tz = getSheetTimeZone_();
  const ctx = buildBillingContext_(tz);
  const payMeta = getPaymentMeta_(identity, tz);
  const res = recordPaymentInContext_(ctx, data, identity, payMeta, false);

  appendMapped(sheetFor('Payments'), res.paymentRecord);
  appendLogsBatch_(identity, res.logEntries);
  syncYearlyFeeIncremental_(res.sheetUpdates, tz);

  const updatedBills = [res.normalizedBill].concat(res.cascadedBills || []);
  const response = Object.assign({}, res.normalizedBill, {
    payment: res.normalizedPayment,
    bill: res.normalizedBill,
    ...(res.nextBillNormalized ? { nextBill: res.nextBillNormalized } : {}),
    updatedBills: updatedBills,
  });
  if (idemKey) {
    try { CacheService.getScriptCache().put('ams-idem-' + idemKey, JSON.stringify(response), TOKEN_TTL_SECONDS); } catch (ignored) {}
  }
  return response;
}

function recordPaymentsBatch(data, identity) {
  const items = Array.isArray(data && data.items) ? data.items : [];
  if (!items.length) throw new Error('Enter at least one payment amount greater than zero.');
  const tz = getSheetTimeZone_();
  const ctx = buildBillingContext_(tz);
  const payMeta = getPaymentMeta_(identity, tz);
  const paymentsSheet = sheetFor('Payments');
  const paymentHeaders = sheetHeaders_(paymentsSheet);
  const paymentRows = [];
  const normalizedPayments = [];
  const updatedBillsMap = new Map();
  const allLogs = [];
  const sheetUpdates = [];

  items.forEach(function (item) {
    const idemKey = String((item && item.idempotencyKey) || '').trim();
    if (idemKey) {
      const cached = CacheService.getScriptCache().get('ams-idem-' + idemKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed.updatedBills)) {
          parsed.updatedBills.forEach(function (b) { updatedBillsMap.set(String(b.id), b); });
        } else {
          if (parsed.bill) updatedBillsMap.set(String(parsed.bill.id), parsed.bill);
          if (parsed.nextBill) updatedBillsMap.set(String(parsed.nextBill.id), parsed.nextBill);
        }
        if (parsed.payment) normalizedPayments.push(parsed.payment);
        return;
      }
    }
    const res = recordPaymentInContext_(ctx, item, identity, payMeta, true);
    paymentRows.push(rowFromRecord_(paymentHeaders, res.paymentRecord));
    normalizedPayments.push(res.normalizedPayment);
    updatedBillsMap.set(String(res.normalizedBill.id), res.normalizedBill);
    (res.cascadedBills || []).forEach(function (cb) {
      updatedBillsMap.set(String(cb.id), cb);
    });
    res.logEntries.forEach(function (entry) { allLogs.push(entry); });
    res.sheetUpdates.forEach(function (u) { sheetUpdates.push(u); });
    if (idemKey) {
      const singleResp = Object.assign({}, res.normalizedBill, {
        payment: res.normalizedPayment,
        bill: res.normalizedBill,
        ...(res.nextBillNormalized ? { nextBill: res.nextBillNormalized } : {}),
        updatedBills: [res.normalizedBill].concat(res.cascadedBills || []),
      });
      try { CacheService.getScriptCache().put('ams-idem-' + idemKey, JSON.stringify(singleResp), TOKEN_TTL_SECONDS); } catch (ignored) {}
    }
  });

  if (paymentRows.length) {
    paymentsSheet.getRange(paymentsSheet.getLastRow() + 1, 1, paymentRows.length, paymentHeaders.length).setValues(paymentRows);
  }
  flushReceiptCounterIfNeeded_(ctx);
  if (allLogs.length) appendLogsBatch_(identity, allLogs);
  if (sheetUpdates.length) syncYearlyFeeIncremental_(sheetUpdates, tz);

  return {
    count: normalizedPayments.length,
    bills: Array.from(updatedBillsMap.values()),
    payments: normalizedPayments,
  };
}

function lookupClassFlag_(mapObj, className) {
  if (!mapObj || typeof mapObj !== 'object') return { hasExplicit: false, value: false };
  const target = String(className || '').trim().toLowerCase();
  if (!target) return { hasExplicit: false, value: false };
  const keys = Object.keys(mapObj);
  for (let i = 0; i < keys.length; i += 1) {
    if (String(keys[i] || '').trim().toLowerCase() === target) {
      const val = mapObj[keys[i]];
      return { hasExplicit: true, value: val === true || String(val).toLowerCase() === 'true' };
    }
  }
  return { hasExplicit: false, value: false };
}

function saveMarks(data, identity) {
  const marks = Array.isArray(data.marks) ? data.marks : [data.record || data];
  if (!marks.length) throw new Error('There are no marks to save.');
  const tz = getSheetTimeZone_();
  const settings = settingsMap();
  const oralByClass = parseJsonSetting(settings.oralMarksEnabledByClass, {});
  const classYears = parseJsonSetting(settings.classAcademicYears, {});
  const defaultSession = normalizeSessionLabel_(settings.sessionLabel || settings.session || getCurrentYearInTz_(tz), tz);
  const subjectRows = records(sheetFor('Subjects_Config'));
  const studentNames = getStudentNameMap_();

  const prepared = marks.map(function (source) {
    const mark = Object.assign({}, source);
    mark.studentId = String(mark.studentId || '').trim();
    mark.className = String(mark.className || mark.Class || '').trim();
    mark.term = String(mark.term || '').trim();
    mark.subject = String(mark.subject || '').trim();
    const classLower = mark.className.toLowerCase();
    const subLower = mark.subject.toLowerCase();
    const written = Number(mark.written || 0);
    const oral = Number(mark.oral || 0);
    const classConfiguredRows = subjectRows.filter(function (item) {
      return String(item.Class || '').trim().toLowerCase() === classLower;
    });
    let subject = classConfiguredRows.find(function (item) {
      return String(item.Subject || '').trim().toLowerCase() === subLower;
    });
    if (!subject && !classConfiguredRows.length) {
      const cfg = DEFAULT_SUBJECTS.find(function (s) {
        return String(s.subject || '').trim().toLowerCase() === subLower;
      });
      if (cfg) {
        subject = { Class: mark.className, Subject: cfg.subject, Max_Written: cfg.maxWritten, Max_Oral: cfg.maxOral };
      }
    }
    if (!subject) throw new Error('This subject is not configured for the selected class.');
    const explicitOral = lookupClassFlag_(oralByClass, mark.className);
    const oralEnabled = explicitOral.hasExplicit
      ? explicitOral.value
      : (mark.maxOral !== undefined
        ? (Number(mark.maxOral) > 0 || Number(mark.oral || 0) > 0)
        : Number(subject.Max_Oral || 0) > 0);
    const classHasPositiveSubOral = classConfiguredRows.length
      ? classConfiguredRows.some(function (item) { return Number(item.Max_Oral || 0) > 0; })
      : Number(subject.Max_Oral || 0) > 0;
    const maxWritten = (subject.Max_Written !== undefined && subject.Max_Written !== '' && subject.Max_Written !== null)
      ? Number(subject.Max_Written)
      : 100;
    const rawSubOral = Number(subject.Max_Oral || 0);
    const maxOral = oralEnabled
      ? (rawSubOral > 0 ? rawSubOral : (classHasPositiveSubOral ? 0 : ((mark.maxOral !== undefined && Number(mark.maxOral) > 0) ? Number(mark.maxOral) : 50)))
      : 0;
    if (!mark.absent && (!Number.isFinite(written) || written < 0 || written > maxWritten)) throw new Error(mark.subject + ' Written marks must be between 0 and ' + maxWritten + '.');
    if (!mark.absent && oralEnabled && maxOral > 0 && (!Number.isFinite(oral) || oral < 0 || oral > maxOral)) throw new Error(mark.subject + ' Oral marks must be between 0 and ' + maxOral + '.');
    let fallbackClassSession = '';
    if (classYears && typeof classYears === 'object') {
      const cyKey = Object.keys(classYears).find(function (k) { return String(k || '').trim().toLowerCase() === classLower; });
      if (cyKey) fallbackClassSession = classYears[cyKey];
    }
    mark.session = normalizeSessionLabel_(mark.session || fallbackClassSession || defaultSession, tz);
    if (!mark.id) mark.id = [mark.studentId, mark.session, mark.term, mark.subject].join('-').replace(/\s+/g, '_');
    mark.maxWritten = maxWritten;
    mark.maxOral = maxOral;
    mark.written = mark.absent ? 0 : written;
    mark.oral = (mark.absent || !oralEnabled || maxOral <= 0) ? 0 : oral;
    mark.total = mark.written + mark.oral;
    mark.studentName = resolveStudentName_(mark.studentId, mark.studentName || studentNames[String(mark.studentId || '')]);
    return mark;
  });

  const marksSheet = sheetFor('Marks');
  const values = marksSheet.getDataRange().getValues();
  const headers = values.length ? values[0].map(function (h) { return String(h || '').trim(); }) : HEADERS.Marks.slice();
  const existingData = values.length > 1 ? values.slice(1) : [];
  const idCol = Math.max(0, headers.indexOf('Marks_ID'));
  const sidCol = headers.indexOf('Student_ID');
  const sessCol = headers.indexOf('Session');
  const termCol = headers.indexOf('Term_Type');
  const subCol = headers.indexOf('Subject');
  const makeCompositeKey = function (sid, sess, trm, sub) {
    return [
      String(sid || '').trim().toLowerCase(),
      canonicalSessionSpan_(normalizeSessionLabel_(sess || defaultSession, tz), getCurrentYearInTz_(tz)).toLowerCase(),
      String(trm || '').trim().toLowerCase(),
      String(sub || '').trim().toLowerCase(),
    ].join('|');
  };
  const rowIndicesById = new Map();
  const rowIndicesByComposite = new Map();
  existingData.forEach(function (row, idx) {
    const idVal = String(row[idCol] || '').trim();
    if (idVal) {
      if (!rowIndicesById.has(idVal)) rowIndicesById.set(idVal, []);
      rowIndicesById.get(idVal).push(idx);
    }
    if (sidCol >= 0 && termCol >= 0 && subCol >= 0) {
      const ck = makeCompositeKey(row[sidCol], sessCol >= 0 ? normalizeSessionLabel_(row[sessCol], tz) : defaultSession, row[termCol], row[subCol]);
      if (!rowIndicesByComposite.has(ck)) rowIndicesByComposite.set(ck, []);
      rowIndicesByComposite.get(ck).push(idx);
    }
  });

  const newRows = [];
  const logEntries = [];
  const savedNormalized = [];
  const duplicateIndicesToDelete = new Set();
  let updatedExisting = false;

  prepared.forEach(function (mark) {
    const mapped = mapRecord('Marks', mark);
    mapped.Class = mark.className;
    mapped.Session = mark.session;
    const id = String(mapped.Marks_ID || mark.id || '').trim();
    const ck = makeCompositeKey(mapped.Student_ID, mapped.Session, mapped.Term_Type, mapped.Subject);
    const candidateIndices = [];
    (rowIndicesById.get(id) || []).forEach(function (idx) {
      if (candidateIndices.indexOf(idx) < 0) candidateIndices.push(idx);
    });
    (rowIndicesByComposite.get(ck) || []).forEach(function (idx) {
      if (candidateIndices.indexOf(idx) < 0) candidateIndices.push(idx);
    });
    candidateIndices.sort(function (a, b) { return a - b; });

    const existingMatches = candidateIndices.filter(function (idx) { return idx < existingData.length; });
    if (existingMatches.length > 0) {
      const primaryIdx = existingMatches[0];
      const oldObj = rowToObject_(headers, existingData[primaryIdx]);
      if (!mapped.Marks_ID && existingData[primaryIdx][idCol]) {
        mapped.Marks_ID = String(existingData[primaryIdx][idCol]);
      }
      existingData[primaryIdx] = rowFromRecord_(headers, mapped, existingData[primaryIdx]);
      for (let d = 1; d < existingMatches.length; d += 1) {
        duplicateIndicesToDelete.add(existingMatches[d]);
      }
      rowIndicesById.set(String(mapped.Marks_ID || id), [primaryIdx]);
      rowIndicesByComposite.set(ck, [primaryIdx]);
      updatedExisting = true;
      logEntries.push({
        action: 'Updated record',
        record: 'Marks/' + mapped.Marks_ID,
        studentName: mapped.Student_Name,
        oldValue: JSON.stringify(oldObj),
        newValue: JSON.stringify(mapped),
      });
    } else if (candidateIndices.length > 0 && candidateIndices[0] >= existingData.length) {
      const batchIdx = candidateIndices[0] - existingData.length;
      newRows[batchIdx] = rowFromRecord_(headers, mapped);
    } else {
      const virtualIdx = existingData.length + newRows.length;
      rowIndicesById.set(id, [virtualIdx]);
      rowIndicesByComposite.set(ck, [virtualIdx]);
      newRows.push(rowFromRecord_(headers, mapped));
      logEntries.push({
        action: 'Created record',
        record: 'Marks/' + id,
        studentName: mapped.Student_Name,
        oldValue: '',
        newValue: JSON.stringify(mapped),
      });
    }
    savedNormalized.push(normalizeMark(mapped));
  });

  if (updatedExisting && existingData.length) {
    marksSheet.getRange(2, 1, existingData.length, headers.length).setValues(existingData);
  }
  if (duplicateIndicesToDelete.size > 0) {
    Array.from(duplicateIndicesToDelete).sort(function (a, b) { return b - a; }).forEach(function (idx) {
      marksSheet.deleteRow(idx + 2);
    });
  }
  if (newRows.length) {
    const startInsertRow = marksSheet.getLastRow() + 1;
    marksSheet.getRange(startInsertRow, 1, newRows.length, headers.length).setValues(newRows);
    if (sessCol >= 0) {
      safeCall_(marksSheet.getRange(startInsertRow, sessCol + 1, newRows.length, 1), 'setNumberFormat', ['@']);
    }
  }
  if (logEntries.length) appendLogsBatch_(identity, logEntries);
  syncYearlyMarksIncremental_(prepared, tz);

  return { marks: savedNormalized, saved: savedNormalized.length };
}

function importResults(data, identity) {
  const marks = Array.isArray(data.marks) ? data.marks : [];
  if (!marks.length) throw new Error('No exam marks found in the imported file.');
  const settings = settingsMap();
  const classYears = parseJsonSetting(settings.classAcademicYears, {});
  const defaultSession = String(data.session || settings.sessionLabel || settings.session || new Date().getFullYear());
  const marksSheet = sheetFor('Marks');
  const term = String(data.term || marks[0].term || 'First Term');
  const values = marksSheet.getDataRange().getValues();
  const headers = values.length ? values[0].map(function (h) { return String(h || '').trim(); }) : HEADERS.Marks.slice();
  const existingData = values.length > 1 ? values.slice(1) : [];
  const idCol = Math.max(0, headers.indexOf('Marks_ID'));
  const sidCol = headers.indexOf('Student_ID');
  const sessCol = headers.indexOf('Session');
  const termCol = headers.indexOf('Term_Type');
  const subCol = headers.indexOf('Subject');
  const makeCompositeKey = function (sid, sess, trm, sub) {
    return [
      String(sid || '').trim().toLowerCase(),
      String(sess || defaultSession).trim().toLowerCase(),
      String(trm || '').trim().toLowerCase(),
      String(sub || '').trim().toLowerCase(),
    ].join('|');
  };
  const rowIndexById = new Map();
  const rowIndexByComposite = new Map();
  existingData.forEach(function (row, idx) {
    const id = String(row[idCol] || '').trim();
    if (id) rowIndexById.set(id, idx);
    if (sidCol >= 0 && termCol >= 0 && subCol >= 0) {
      const ck = makeCompositeKey(row[sidCol], sessCol >= 0 ? row[sessCol] : defaultSession, row[termCol], row[subCol]);
      if (!rowIndexByComposite.has(ck)) rowIndexByComposite.set(ck, idx);
    }
  });

  const newRows = [];
  let updatedExisting = false;
  marks.forEach(function (source) {
    const sess = String(source.session || (classYears && classYears[source.className]) || defaultSession);
    const mark = Object.assign({}, source, { term: source.term || term, session: sess });
    if (!mark.id) mark.id = [mark.studentId, mark.session, mark.term, mark.subject].join('-').replace(/\s+/g, '_');
    mark.written = mark.absent ? 0 : Number(mark.written || 0);
    mark.oral = mark.absent ? 0 : Number(mark.oral || 0);
    mark.total = mark.written + mark.oral;
    const mapped = mapRecord('Marks', mark);
    const ck = makeCompositeKey(mapped.Student_ID, mapped.Session, mapped.Term_Type, mapped.Subject);
    const matchedIdx = rowIndexById.has(mark.id) ? rowIndexById.get(mark.id) : rowIndexByComposite.get(ck);
    if (matchedIdx !== undefined && matchedIdx < existingData.length) {
      if (!mapped.Marks_ID && existingData[matchedIdx][idCol]) mapped.Marks_ID = String(existingData[matchedIdx][idCol]);
      existingData[matchedIdx] = rowFromRecord_(headers, mapped, existingData[matchedIdx]);
      rowIndexById.set(String(mapped.Marks_ID || mark.id), matchedIdx);
      rowIndexByComposite.set(ck, matchedIdx);
      updatedExisting = true;
    } else if (matchedIdx !== undefined && matchedIdx >= existingData.length) {
      newRows[matchedIdx - existingData.length] = rowFromRecord_(headers, mapped);
    } else {
      const vIdx = existingData.length + newRows.length;
      rowIndexById.set(mark.id, vIdx);
      rowIndexByComposite.set(ck, vIdx);
      newRows.push(rowFromRecord_(headers, mapped));
    }
  });

  if (updatedExisting && existingData.length) {
    marksSheet.getRange(2, 1, existingData.length, headers.length).setValues(existingData);
  }
  if (newRows.length) {
    marksSheet.getRange(marksSheet.getLastRow() + 1, 1, newRows.length, headers.length).setValues(newRows);
  }
  syncAllTargetMarksSheets_();
  logActivity(identity, 'Imported Examination Results', 'Marks/' + term, '', String(marks.length) + ' marks');
  return { imported: marks.length, term: term };
}

function clearResultsTerm(data, identity) {
  const term = String(data.term || '');
  if (!term) throw new Error('Specify a term to clear.');
  const sheet = sheetFor('Marks');
  const all = records(sheet);
  const kept = term === '__ALL__' ? [] : all.filter(function (row) { return String(row.Term_Type) !== term; });
  replaceBackupRows('Marks', kept);
  syncAllTargetMarksSheets_();
  logActivity(identity, 'Cleared Exam Marks', 'Marks/' + term, String(all.length), String(kept.length));
  return { cleared: all.length - kept.length, term: term };
}

function listUsers() {
  const sheet = sheetFor('Users');
  ensureHeader(sheet, HEADERS.Users);
  const loaded = getUsersEntries_(sheet);
  return loaded.entries.map(function (entry) {
    const u = entry.record;
    const id = ensureUserRowId_(sheet, loaded.headers, entry);
    return {
      id: id,
      name: String(u.Name || '').replace(/[\u00a0\s]+/g, ' ').trim(),
      role: String(u.Role || 'Admin').trim().toLowerCase() === 'owner' ? 'Owner' : 'Admin',
      active: u.Active === undefined || u.Active === '' ? true : (u.Active === true || String(u.Active).trim().toLowerCase() !== 'false'),
      lastLogin: String(u.Last_Login || ''),
    };
  });
}

function saveUser(data, identity) {
  requireRole(identity, ['Owner']);
  const sheet = sheetFor('Users');
  ensureHeader(sheet, HEADERS.Users);
  const loaded = getUsersEntries_(sheet);
  const headers = loaded.headers;
  const entries = loaded.entries;
  const id = String(data.id || '').trim();
  const matchName = normalizePersonName_(data.targetName || data.name || '');
  const matchRole = String(data.targetRole || data.role || '').trim().toLowerCase();
  let existingEntry = id
    ? entries.find(function (entry) { return String(entry.record.User_ID || '').trim() === id; })
    : null;
  if (!existingEntry && !id && matchName && matchRole) {
    existingEntry = entries.find(function (entry) {
      return normalizePersonName_(entry.record.Name) === matchName
        && String(entry.record.Role || '').trim().toLowerCase() === matchRole;
    }) || null;
  }
  if (existingEntry) {
    const cur = existingEntry.record;
    const resolvedId = ensureUserRowId_(sheet, headers, existingEntry);
    const curRole = String(cur.Role || 'Admin').trim().toLowerCase() === 'owner' ? 'Owner' : 'Admin';
    const nextName = data.name !== undefined ? String(data.name).replace(/[\u00a0\s]+/g, ' ').trim() : String(cur.Name || '').replace(/[\u00a0\s]+/g, ' ').trim();
    const rawNextRole = data.role !== undefined ? String(data.role).trim() : curRole;
    const nextRole = rawNextRole.toLowerCase() === 'owner' ? 'Owner' : 'Admin';
    const nextActive = data.active !== undefined ? (data.active ? 'true' : 'false') : String(cur.Active === '' ? 'true' : cur.Active);
    if (!nextName) throw new Error('User name cannot be empty.');
    if (curRole === 'Owner' && (nextRole !== 'Owner' || nextActive === 'false')) {
      const otherOwners = entries.filter(function (entry) {
        const u = entry.record;
        return String(u.Role || '').trim().toLowerCase() === 'owner'
          && String(u.User_ID || '').trim() !== resolvedId
          && String(u.Active).trim().toLowerCase() !== 'false';
      });
      if (!otherOwners.length) throw new Error('At least one active Owner account must remain.');
    }
    let nextHash = String(cur.Password_Hash || '').trim();
    if (data.password) {
      if (String(data.password).length < 6) throw new Error('Password must be at least 6 characters.');
      const salt = Utilities.getUuid();
      nextHash = salt + '$' + hashPassword(salt, String(data.password));
    }
    const updatedRow = rowFromRecord_(headers, {
      User_ID: resolvedId,
      Name: nextName,
      Role: nextRole,
      Password_Hash: nextHash,
      Active: nextActive,
      Last_Login: String(cur.Last_Login || ''),
    }, existingEntry.rawRow);
    sheet.getRange(existingEntry.row, 1, 1, headers.length).setValues([updatedRow]);
    logActivity(identity, 'Updated user', 'Users/' + resolvedId, cur.Name + ' (' + curRole + ')', nextName + ' (' + nextRole + ')');
    return { id: resolvedId, name: nextName, role: nextRole, active: nextActive !== 'false', lastLogin: String(cur.Last_Login || '') };
  }
  const name = String(data.name || '').replace(/[\u00a0\s]+/g, ' ').trim();
  const role = String(data.role || 'Admin').trim().toLowerCase() === 'owner' ? 'Owner' : 'Admin';
  const password = String(data.password || '');
  if (!name || password.length < 6) throw new Error('Provide a user name and password (at least 6 characters).');
  if (entries.some(function (entry) { return normalizePersonName_(entry.record.Name) === normalizePersonName_(name); })) {
    throw new Error('A user with this name already exists.');
  }
  const newId = Utilities.getUuid();
  const salt = Utilities.getUuid();
  const hash = salt + '$' + hashPassword(salt, password);
  appendMapped(sheet, {
    User_ID: newId,
    Name: name,
    Role: role,
    Password_Hash: hash,
    Active: 'true',
    Last_Login: '',
  });
  logActivity(identity, 'Created user', 'Users/' + newId, '', name + ' (' + role + ')');
  return { id: newId, name: name, role: role, active: true, lastLogin: '' };
}

function deactivateUser(data, identity) {
  return saveUser({ id: data.userId || data.id, active: false }, identity);
}

function removeUser(data, identity) {
  const id = String(data.userId || data.id || '');
  const sheet = sheetFor('Users');
  const found = findByKey(sheet, 'User_ID', id);
  if (!found) throw new Error('User not found.');
  if (found.record.Role === 'Owner') {
    const otherOwners = records(sheet).filter(function (u) {
      return u.Role === 'Owner' && String(u.User_ID) !== id && String(u.Active).toLowerCase() !== 'false';
    });
    if (!otherOwners.length) throw new Error('Cannot remove the last active Owner account.');
  }
  sheet.deleteRow(found.row);
  logActivity(identity, 'Removed user', 'Users/' + id, String(found.record.Name || ''), '');
  return { removed: id };
}

function receiveFamilyPayment(data, identity) {
  const idemKey = String(data.idempotencyKey || '').trim();
  if (idemKey) {
    const cached = CacheService.getScriptCache().get('ams-idem-' + idemKey);
    if (cached) return JSON.parse(cached);
  }
  const tz = getSheetTimeZone_();
  const familyId = String(data.familyId || '').trim();
  const month = normalizeMonthLabel_(data.month || '', tz);
  const amount = Number(data.amount || 0);
  if (!familyId || !month || !Number.isFinite(amount) || amount <= 0) throw new Error('Select a family, month, and amount greater than zero.');
  if (amount > 1000000) throw new Error('Payment amount cannot exceed Rs. 1,000,000.');

  const ctx = buildBillingContext_(tz);
  const students = (ctx.activeStudentsByFamily[familyId] || []).filter(function (s) {
    return !isStudentNoFee_(s, ctx.settings);
  });
  if (!students.length) throw new Error('No fee-paying active students found for this family.');

  const paymentsSheet = sheetFor('Payments');
  const paymentHeaders = sheetHeaders_(paymentsSheet);
  const paymentDate = normalizeIsoDate_(data.date || new Date(), tz);
  const payMeta = getPaymentMeta_(identity, tz);
  let remainingToAllocate = amount;
  const newPaymentRecords = [];
  const newPaymentRows = [];
  const updatedBillsMap = new Map();
  const logEntries = [];
  const sheetUpdates = [];
  let billsUpdated = 0;

  students.forEach(function (student) {
    if (remainingToAllocate <= 0) return;
    const sid = String(student.Student_ID);
    const studentName = student.Name || (ctx.studentNameById && ctx.studentNameById[sid]) || '';
    const ledgerId = sid + '-' + month.replace(/\s+/g, '-');
    let billEntry = ctx.billsByLedgerId.get(ledgerId) || ctx.billsByStudentMonth.get(sid + '|' + month);
    let bill = billEntry ? billEntry.record : null;
    if (!bill) {
      const created = calculateBillFromContext_(student, month, ctx, true);
      created.Ledger_ID = ledgerId;
      created.Student_ID = sid;
      created.Student_Name = studentName;
      created.Month_Year = month;
      const createdIdx = writeBillEntryInContext_(ctx, null, created);
      billEntry = { rowIndex: createdIdx, record: created };
      logEntries.push({
        action: 'Generated bill',
        record: 'Monthly_Billing/' + ledgerId,
        studentName: studentName,
        oldValue: '',
        newValue: JSON.stringify(created),
      });
      bill = created;
      ctx.billsByLedgerId.set(ledgerId, billEntry);
      ctx.billsByStudentMonth.set(sid + '|' + month, billEntry);
    }
    const due = Math.max(0, Number(bill.Total_Payable || 0) - Number(bill.Received || 0));
    if (due <= 0) return;
    const pay = Math.min(due, remainingToAllocate);
    const oldStr = JSON.stringify(bill);
    const received = Number(bill.Received || 0) + pay;
    const rawRem = Number(bill.Total_Payable || 0) - received;
    const remaining = Number(bill.Total_Payable || 0) < 0 ? rawRem : Math.max(0, rawRem);
    const nextStatus = remaining <= 0 ? 'Paid' : (received > 0 ? 'Partial' : 'Unpaid');
    const nextBill = Object.assign({}, bill, {
      Student_Name: studentName,
      Month_Year: month,
      Received: received,
      Remaining: remaining,
      Payment_Status: nextStatus,
    });
    const savedIdx = writeBillEntryInContext_(ctx, billEntry, nextBill);
    const savedEntry = { rowIndex: savedIdx, record: nextBill };
    registerBillInContext_(ctx, sid, month, savedEntry);

    const normalizedBill = Object.assign(normalizeBill(nextBill, tz), { paymentDate: paymentDate });
    updatedBillsMap.set(String(normalizedBill.id), normalizedBill);

    const payment = {
      Payment_ID: Utilities.getUuid(),
      Family_ID: familyId,
      Student_ID: sid,
      Student_Name: studentName,
      Month_Year: month,
      Amount: pay,
      Date: paymentDate,
      Time: payMeta.Time,
      Received_By: payMeta.Received_By,
      Receipt_No: bill.Receipt_No,
    };
    newPaymentRecords.push(normalizePayment(payment, tz));
    newPaymentRows.push(rowFromRecord_(paymentHeaders, payment));
    sheetUpdates.push({
      studentId: sid,
      month: month,
      bill: nextBill,
      payment: { date: paymentDate, time: payMeta.Time, receivedBy: payMeta.Received_By },
    });
    logEntries.push({
      action: 'Recorded payment',
      record: 'Monthly_Billing/' + bill.Ledger_ID,
      studentName: studentName,
      oldValue: oldStr,
      newValue: JSON.stringify(Object.assign({}, nextBill, { paidNow: pay, paymentDate: paymentDate, paymentId: payment.Payment_ID })),
    });
    const cascadedFamilyBills = syncSubsequentBillsArrears_(sid, month, ctx, identity);
    cascadedFamilyBills.forEach(function (cb) {
      updatedBillsMap.set(String(cb.id), cb);
      sheetUpdates.push({
        studentId: sid,
        month: cb.month,
        bill: cb,
        payment: null,
      });
    });
    remainingToAllocate -= pay;
    billsUpdated += 1;
  });

  if (!billsUpdated) throw new Error('No pending bills found for this family in ' + month + '.');
  if (newPaymentRows.length) {
    paymentsSheet.getRange(paymentsSheet.getLastRow() + 1, 1, newPaymentRows.length, paymentHeaders.length).setValues(newPaymentRows);
  }
  flushReceiptCounterIfNeeded_(ctx);
  const allocated = amount - remainingToAllocate;
  logEntries.push({
    action: 'Family payment received',
    record: 'Families/' + familyId,
    oldValue: '',
    newValue: JSON.stringify({ month: month, allocated: allocated, billsUpdated: billsUpdated }),
  });
  appendLogsBatch_(identity, logEntries);
  if (sheetUpdates.length) syncYearlyFeeIncremental_(sheetUpdates, tz);

  const res = {
    allocated: allocated,
    billsUpdated: billsUpdated,
    bills: Array.from(updatedBillsMap.values()),
    payments: newPaymentRecords,
  };
  if (idemKey) {
    try { CacheService.getScriptCache().put('ams-idem-' + idemKey, JSON.stringify(res), TOKEN_TTL_SECONDS); } catch (ignored) {}
  }
  return res;
}

function carryOverpaymentForward(data, identity) {
  requireRole(identity, ['Owner']);
  const tz = getSheetTimeZone_();
  const studentId = String(data.studentId || '').trim();
  const month = normalizeMonthLabel_(data.month || '', tz);
  if (!studentId || !month) throw new Error('Choose a student and month to carry overpayment forward.');
  const settingsSheet = sheetFor('Settings');
  const existingSetting = findByKey(settingsSheet, 'Key', 'advanceCredits');
  const currentCredits = existingSetting ? parseJsonSetting(existingSetting.record.Value, []) : [];
  const nextCredits = Array.isArray(currentCredits) ? currentCredits.slice() : [];
  const toMonth = normalizeMonthLabel_(data.toMonth || nextMonthLabel_(month, tz), tz);
  const credit = data.credit || {
    id: Utilities.getUuid(),
    studentId: studentId,
    regNo: String(data.regNo || studentId),
    fromMonth: month,
    toMonth: toMonth,
    amount: Number(data.amount || 0),
    createdBy: identity.name,
    createdAt: new Date().toISOString(),
    reason: String(data.reason || ('Overpayment in ' + month + ' carried forward to ' + toMonth)),
  };
  if (Number(credit.amount || 0) <= 0) throw new Error('Overpayment amount must be greater than zero.');
  nextCredits.push(credit);
  const encoded = JSON.stringify(nextCredits);
  if (existingSetting) setCellByHeader_(settingsSheet, existingSetting.row, 'Value', encoded);
  else appendMapped(settingsSheet, { Key: 'advanceCredits', Value: encoded });
  if (toMonth) recalculateBills({ month: toMonth }, identity);
  logActivity(identity, 'Carried overpayment forward', 'Students/' + studentId, '', JSON.stringify(credit));
  return { credit: credit, advanceCredits: nextCredits };
}

function recalculateBills(data, identity) {
  const ctx = buildBillingContext_();
  const month = normalizeMonthLabel_(data.month || '', ctx.tz);
  if (!month) throw new Error('Specify a month to recalculate.');

  const billing = ctx.billingSheet;
  const headers = ctx.billHeaders;
  const rows = ctx.existingBillRows;
  let updatedCount = 0;

  ctx.activeStudents.forEach(function (student) {
    const sid = String(student.Student_ID);
    const targetLid = sid + '-' + month.replace(/\s+/g, '-');
    const entry = ctx.billsByLedgerId.get(targetLid) || ctx.billsByStudentMonth.get(sid + '|' + month);
    if (!entry) return;
    const existing = entry.record;
    const received = Number(existing.Received || 0);
    const fresh = calculateBillFromContext_(student, month, ctx, false);
    const isNoFee = fresh.Payment_Status === 'No Fee';
    const rawRem = fresh.Total_Payable - received;
    const remaining = isNoFee ? 0 : (fresh.Total_Payable < 0 ? rawRem : Math.max(0, rawRem));
    fresh.Ledger_ID = existing.Ledger_ID;
    fresh.Student_ID = sid;
    fresh.Student_Name = student.Name || ctx.studentNameById[sid] || '';
    fresh.Month_Year = month;
    fresh.Received = received;
    fresh.Remaining = remaining;
    fresh.Payment_Status = isNoFee
      ? 'No Fee'
      : (remaining <= 0 ? 'Paid' : received > 0 ? 'Partial' : 'Unpaid');
    fresh.Receipt_No = existing.Receipt_No || allocateReceiptFromContext_(ctx);
    const updatedRecord = Object.assign({}, fresh);
    rows[entry.rowIndex] = rowFromRecord_(headers, fresh, rows[entry.rowIndex]);
    registerBillInContext_(ctx, sid, month, { rowIndex: entry.rowIndex, record: updatedRecord });
    updatedCount += 1;
  });

  if (updatedCount > 0 && rows.length) {
    billing.getRange(2, 1, rows.length, headers.length).setValues(rows);
    flushReceiptCounterIfNeeded_(ctx);
    ctx.activeStudents.forEach(function (student) {
      const sid = String(student.Student_ID);
      if (findStudentBillInContext_(ctx, sid, month)) {
        syncSubsequentBillsArrears_(sid, month, ctx, identity);
      }
    });
    syncAllTargetFeeSheets_();
  }
  logActivity(identity, 'Recalculated bills', 'Monthly_Billing/' + month, '', String(updatedCount) + ' bills');
  return { updated: updatedCount, updatedCount: updatedCount, month: month };
}

function deletePayment(data, identity) {
  const tz = getSheetTimeZone_();
  const paymentId = String(data.paymentId || data.id || '');
  const sheet = sheetFor('Payments');
  const found = findByKey(sheet, 'Payment_ID', paymentId);
  if (!found) throw new Error('Payment record not found.');
  const rec = found.record;
  const studentName = resolveStudentName_(rec.Student_ID, rec.Student_Name);
  sheet.deleteRow(found.row);
  const ledger = sheetFor('Monthly_Billing');
  const recMonth = normalizeMonthLabel_(rec.Month_Year, tz);
  const b = findStudentBill_(records(ledger), rec.Student_ID, recMonth, tz);
  const updates = [];
  if (b) {
    const nextRecv = Math.max(0, Number(b.Received || 0) - Number(rec.Amount || 0));
    const totalPayable = Number(b.Total_Payable || 0);
    const nextRem = totalPayable < 0 ? (totalPayable - nextRecv) : Math.max(0, totalPayable - nextRecv);
    const status = nextRem <= 0 && totalPayable !== 0 ? 'Paid' : nextRecv > 0 ? 'Partial' : 'Unpaid';
    const nextBill = Object.assign({}, b, { Student_Name: studentName, Month_Year: recMonth, Received: nextRecv, Remaining: nextRem, Payment_Status: status });
    upsert(ledger, nextBill, null, b.Ledger_ID, 'Ledger_ID');
    const cascaded = syncSubsequentBillsArrears_(rec.Student_ID, recMonth, null, identity);
    updates.push({
      studentId: String(rec.Student_ID),
      month: recMonth,
      bill: nextBill,
      payment: nextRecv > 0 ? undefined : { date: '', time: '', receivedBy: '' },
    });
    cascaded.forEach(function (cb) {
      updates.push({ studentId: String(rec.Student_ID), month: cb.month, bill: cb, payment: null });
    });
  }
  if (updates.length) syncYearlyFeeIncremental_(updates, tz);
  logActivity(identity, 'Deleted payment', 'Payments/' + paymentId, JSON.stringify(rec), String(data.reason || ''), studentName);
  return { deleted: paymentId };
}

function editPayment(data, identity) {
  const tz = getSheetTimeZone_();
  const paymentId = String(data.paymentId || data.id || '');
  const newAmount = Number(data.newAmount);
  const newDate = normalizeIsoDate_(data.newDate || '', tz);
  const sheet = sheetFor('Payments');
  const found = findByKey(sheet, 'Payment_ID', paymentId);
  if (!found) throw new Error('Payment record not found.');
  const oldRec = found.record;
  const studentName = resolveStudentName_(oldRec.Student_ID, oldRec.Student_Name);
  const diff = newAmount - Number(oldRec.Amount || 0);
  const headers = sheetHeaders_(sheet);
  const payMeta = getPaymentMeta_(identity, tz);
  const finalDate = newDate || normalizeIsoDate_(oldRec.Date, tz);
  const updatedRow = rowFromRecord_(headers, {
    Student_Name: studentName,
    Amount: newAmount,
    Date: finalDate,
    Time: payMeta.Time,
    Received_By: payMeta.Received_By,
  }, found.rawRow);
  sheet.getRange(found.row, 1, 1, headers.length).setValues([updatedRow]);

  const ledger = sheetFor('Monthly_Billing');
  const recMonth = normalizeMonthLabel_(oldRec.Month_Year, tz);
  const b = findStudentBill_(records(ledger), oldRec.Student_ID, recMonth, tz);
  const updates = [];
  if (b) {
    const nextRecv = Math.max(0, Number(b.Received || 0) + diff);
    const totalPayable = Number(b.Total_Payable || 0);
    const nextRem = totalPayable < 0 ? (totalPayable - nextRecv) : Math.max(0, totalPayable - nextRecv);
    const status = nextRem <= 0 && totalPayable !== 0 ? 'Paid' : nextRecv > 0 ? 'Partial' : 'Unpaid';
    const nextBill = Object.assign({}, b, { Student_Name: studentName, Month_Year: recMonth, Received: nextRecv, Remaining: nextRem, Payment_Status: status });
    upsert(ledger, nextBill, null, b.Ledger_ID, 'Ledger_ID');
    const cascaded = syncSubsequentBillsArrears_(oldRec.Student_ID, recMonth, null, identity);
    updates.push({
      studentId: String(oldRec.Student_ID),
      month: recMonth,
      bill: nextBill,
      payment: { date: finalDate, time: payMeta.Time, receivedBy: payMeta.Received_By },
    });
    cascaded.forEach(function (cb) {
      updates.push({ studentId: String(oldRec.Student_ID), month: cb.month, bill: cb, payment: null });
    });
  }
  if (updates.length) syncYearlyFeeIncremental_(updates, tz);
  logActivity(identity, 'Edited payment', 'Payments/' + paymentId, JSON.stringify(oldRec), JSON.stringify({ amount: newAmount, date: newDate }), studentName);
  return { updated: paymentId };
}

function readmitStudent(data, identity) {
  const tz = getSheetTimeZone_();
  const studentId = String(data.studentId || data.id || '');
  const sheet = sheetFor('Students');
  const found = findByKey(sheet, 'Student_ID', studentId);
  if (!found) throw new Error('Student not found.');
  const next = Object.assign({}, found.record, {
    Status: 'Active',
    Class: data.className || found.record.Class,
    Roll_No: data.rollNo !== undefined ? data.rollNo : found.record.Roll_No,
    Leaving_Reason: '',
  });
  upsert(sheet, next, null, studentId, 'Student_ID');
  logActivity(identity, 'Student Re-admitted', 'Students/' + studentId, JSON.stringify(found.record), JSON.stringify(next), next.Name);
  syncYearlyStudentRowIncremental_(next, fatherForFamily(next.Family_ID), [], tz);
  return normalizeStudent(next, null, null, tz);
}

function saveSettings(data, identity) {
  const settings = data.settings || {};
  const ownerOnly = ['classOrder', 'schoolName', 'schoolAddress', 'schoolPhone', 'schoolEmail', 'principalName', 'adminName', 'schoolTagline', 'sessionLabel', 'sessionStartMonth', 'logo', 'regNoFormat', 'numberingPrefix', 'rollNoRule', 'familyIdFormat', 'receiptCounter', 'sessionTimeoutMinutes', 'rememberMe'];
  if (identity.role !== 'Owner' && Object.keys(settings).some(function (key) { return ownerOnly.indexOf(canonicalSettingsKey_(key)) >= 0 || ownerOnly.indexOf(key) >= 0; })) {
    throw new Error('Only the Owner can change one or more of these settings.');
  }
  const adminAllowed = ['feeRates', 'feeRateHistory', 'paperFundRates', 'examFeeRates', 'paperFundMonths', 'examFeeMonths', 'siblingDiscountEnabled', 'siblingDiscountChild', 'siblingDiscountPercent', 'maxDiscountPercent', 'noFeeStatuses', 'subjectsByClass', 'oralMarksEnabledByClass', 'grades', 'passPercentage', 'overallPassPercentage', 'subjectPassPercentage', 'defaultSubjectPassPercent', 'failedStudentsGetPosition', 'termNames', 'absentRule', 'slipsPerPage', 'resultCardsPerPage', 'printLayoutVersion', 'dueDateDay', 'urduSlipNote', 'showUrduSlipNote', 'schoolHeaderText'];
  if (identity.role !== 'Owner' && Object.keys(settings).some(function (key) { return adminAllowed.indexOf(key) < 0 && adminAllowed.indexOf(canonicalSettingsKey_(key)) < 0; })) {
    throw new Error('This setting is not available to Admin.');
  }
  const logEntries = [];

  let changedSubjects = false;
  if (settings.subjectsByClass) {
    const subSaveRes = saveSubjectsConfig({ subjectsByClass: settings.subjectsByClass, skipVisualSync: true }, identity);
    changedSubjects = Boolean(subSaveRes && subSaveRes.changed);
  } else if (settings.oralMarksEnabledByClass && typeof settings.oralMarksEnabledByClass === 'object') {
    const subSheet = sheetFor('Subjects_Config');
    const subValues = subSheet.getDataRange().getValues();
    if (subValues.length > 1) {
      const subHeaders = subValues[0].map(function (h) { return String(h || '').trim(); });
      const clsCol = subHeaders.indexOf('Class');
      const oralCol = subHeaders.indexOf('Max_Oral');
      if (clsCol >= 0 && oralCol >= 0) {
        const subRows = subValues.slice(1);
        const classHasPos = {};
        subRows.forEach(function (r) {
          const c = String(r[clsCol] || '').trim().toLowerCase();
          if (c && Number(r[oralCol] || 0) > 0) classHasPos[c] = true;
        });
        let changed = false;
        const oralFlagMap = settings.oralMarksEnabledByClass;
        subRows.forEach(function (r) {
          const c = String(r[clsCol] || '').trim();
          const flag = lookupClassFlag_(oralFlagMap, c);
          if (!flag.hasExplicit) return;
          const curOral = Number(r[oralCol] || 0);
          if (flag.value === false && curOral !== 0) {
            r[oralCol] = 0;
            changed = true;
          } else if (flag.value === true && !classHasPos[c.toLowerCase()] && curOral === 0) {
            r[oralCol] = 50;
            changed = true;
          }
        });
        if (changed) {
          subSheet.getRange(2, 1, subRows.length, subHeaders.length).setValues(subRows);
          changedSubjects = true;
        }
      }
    }
  }
  if (settings.feeRates || settings.paperFundRates || settings.examFeeRates) {
    const feeSheet = sheetFor('Fee_Structure');
    const feeValues = feeSheet.getDataRange().getValues();
    const feeHeaders = feeValues.length ? feeValues[0].map(function (h) { return String(h || '').trim(); }) : HEADERS.Fee_Structure.slice();
    const existingFeeData = feeValues.length > 1 ? feeValues.slice(1) : [];
    const clsCol = Math.max(0, feeHeaders.indexOf('Class'));
    const feeRowByClass = {};
    existingFeeData.forEach(function (rowArr, idx) {
      const cls = String(rowArr[clsCol] || '').trim();
      if (cls) feeRowByClass[cls] = { idx: idx, rec: rowToObject_(feeHeaders, rowArr) };
    });

    const classKeys = Object.keys(Object.assign({}, feeRowByClass, settings.feeRates || {}, settings.paperFundRates || {}, settings.examFeeRates || {}));
    const newFeeRows = [];
    let updatedExistingFees = false;
    classKeys.forEach(function (className) {
      if (!className) return;
      const existingEntry = feeRowByClass[className];
      const cur = existingEntry ? existingEntry.rec : {};
      const nextBase = settings.feeRates && settings.feeRates[className] !== undefined ? Number(settings.feeRates[className]) : Number(cur.Base_Tuition_Fee || 0);
      const nextPaper = settings.paperFundRates && settings.paperFundRates[className] !== undefined ? Number(settings.paperFundRates[className]) : Number(cur.Paper_Fund_Rate ?? settings.paperFundRate ?? 500);
      const nextExam = settings.examFeeRates && settings.examFeeRates[className] !== undefined ? Number(settings.examFeeRates[className]) : Number(cur.Exam_Fee_Rate ?? settings.examFeeRate ?? 0);
      const nextRec = {
        Class: className,
        Base_Tuition_Fee: nextBase,
        Paper_Fund_Rate: nextPaper,
        Exam_Fee_Rate: nextExam,
      };
      if (existingEntry) {
        if (
          Number(cur.Base_Tuition_Fee || 0) === nextBase &&
          Number(cur.Paper_Fund_Rate ?? 500) === nextPaper &&
          Number(cur.Exam_Fee_Rate ?? 0) === nextExam
        ) {
          return;
        }
        existingFeeData[existingEntry.idx] = rowFromRecord_(feeHeaders, nextRec, existingFeeData[existingEntry.idx]);
        updatedExistingFees = true;
      } else {
        newFeeRows.push(rowFromRecord_(feeHeaders, nextRec));
      }
      logEntries.push({
        action: existingEntry ? 'Updated record' : 'Created record',
        record: 'Fee_Structure/' + className,
        oldValue: existingEntry ? JSON.stringify(cur) : '',
        newValue: JSON.stringify(nextRec),
      });
    });
    if (updatedExistingFees && existingFeeData.length) {
      feeSheet.getRange(2, 1, existingFeeData.length, feeHeaders.length).setValues(existingFeeData);
    }
    if (newFeeRows.length) {
      feeSheet.getRange(feeSheet.getLastRow() + 1, 1, newFeeRows.length, feeHeaders.length).setValues(newFeeRows);
    }
  }

  const sheet = sheetFor('Settings');
  const sValues = sheet.getDataRange().getValues();
  const sHeaders = sValues.length ? sValues[0].map(function (h) { return String(h || '').trim(); }) : HEADERS.Settings.slice();
  const existingSData = sValues.length > 1 ? sValues.slice(1) : [];
  const keyCol = Math.max(0, sHeaders.indexOf('Key'));
  const valCol = Math.max(1, sHeaders.indexOf('Value'));
  const rowIndicesByKey = {};
  for (let i = 0; i < existingSData.length; i += 1) {
    const k = String(existingSData[i][keyCol] || '').trim();
    if (!k) continue;
    if (!rowIndicesByKey[k]) rowIndicesByKey[k] = [];
    rowIndicesByKey[k].push(i);
  }

  const newSettingsRows = [];
  let updatedSettingsSheet = false;
  const rowsToDeleteSet = new Set();
  REDUNDANT_STRUCTURAL_SETTINGS_KEYS_.forEach(function (rKey) {
    (rowIndicesByKey[rKey] || []).forEach(function (idx) {
      rowsToDeleteSet.add(idx + 2);
    });
  });

  const canonicalIncoming = {};
  Object.keys(settings).forEach(function (rawKey) {
    if (rawKey === 'dailyAutoBackupEnabled' || rawKey === 'backupFolderName') return;
    if (REDUNDANT_STRUCTURAL_SETTINGS_KEYS_.indexOf(rawKey) >= 0) return;
    const canonKey = canonicalSettingsKey_(rawKey);
    if (canonicalIncoming[canonKey] === undefined || rawKey === canonKey) {
      canonicalIncoming[canonKey] = settings[rawKey];
    }
  });

  // Also collapse any pre-existing duplicate, blank, or legacy-alias Settings rows (e.g., Receipt_Counter alongside receiptCounter)
  const existingGroupsByCanon = {};
  for (let i = 0; i < existingSData.length; i += 1) {
    const rawK = String(existingSData[i][keyCol] || '').trim();
    if (!rawK) {
      rowsToDeleteSet.add(i + 2);
      continue;
    }
    if (REDUNDANT_STRUCTURAL_SETTINGS_KEYS_.indexOf(rawK) >= 0) continue;
    const canonK = canonicalSettingsKey_(rawK);
    if (!existingGroupsByCanon[canonK]) existingGroupsByCanon[canonK] = [];
    existingGroupsByCanon[canonK].push({ idx: i, rawKey: rawK });
  }
  Object.keys(existingGroupsByCanon).forEach(function (canonK) {
    if (Object.prototype.hasOwnProperty.call(canonicalIncoming, canonK)) return;
    const group = existingGroupsByCanon[canonK];
    const hasAlias = group.some(function (g) { return g.rawKey !== canonK; });
    if (group.length <= 1 && !hasAlias) return;
    const exactRows = group.filter(function (g) { return g.rawKey === canonK; });
    const chosen = exactRows.length ? exactRows[exactRows.length - 1] : group[group.length - 1];
    const keptVal = existingSData[chosen.idx][valCol];
    const targetIdx = group[0].idx;
    existingSData[targetIdx] = rowFromRecord_(sHeaders, { Key: canonK, Value: keptVal }, existingSData[targetIdx]);
    updatedSettingsSheet = true;
    for (let d = 1; d < group.length; d += 1) {
      rowsToDeleteSet.add(group[d].idx + 2);
    }
  });

  const normSettingVal_ = function (raw) {
    const str = String(raw ?? '');
    try { return JSON.stringify(JSON.parse(str)); } catch (_ignored) { return str; }
  };
  const changedKeys = new Set();

  Object.keys(canonicalIncoming).forEach(function (key) {
    const rawVal = canonicalIncoming[key];
    const value = typeof rawVal === 'string' ? rawVal : JSON.stringify(rawVal);
    const matchingKeyNames = [key].concat(
      Object.keys(SETTINGS_KEY_ALIASES_).filter(function (alias) { return SETTINGS_KEY_ALIASES_[alias] === key; })
    );
    const allMatches = [];
    matchingKeyNames.forEach(function (kName) {
      (rowIndicesByKey[kName] || []).forEach(function (idx) { allMatches.push(idx); });
    });
    allMatches.sort(function (a, b) { return a - b; });
    const old = allMatches.length ? String(existingSData[allMatches[allMatches.length - 1]][valCol] ?? '') : '';
    const valueChanged = !allMatches.length || normSettingVal_(old) !== normSettingVal_(value);
    const needsRowCollapse = allMatches.length > 1 || (allMatches.length === 1 && String(existingSData[allMatches[0]][keyCol] || '') !== key);
    if (!valueChanged && !needsRowCollapse) {
      return;
    }
    const recordObj = { Key: key, Value: value };
    if (allMatches.length) {
      const targetIdx = allMatches[0];
      existingSData[targetIdx] = rowFromRecord_(sHeaders, recordObj, existingSData[targetIdx]);
      updatedSettingsSheet = true;
      for (let d = 1; d < allMatches.length; d += 1) {
        rowsToDeleteSet.add(allMatches[d] + 2);
      }
    } else {
      newSettingsRows.push(rowFromRecord_(sHeaders, recordObj));
    }
    if (valueChanged) {
      changedKeys.add(key);
      logEntries.push({
        action: 'Updated setting',
        record: 'Settings/' + key,
        oldValue: old,
        newValue: value,
      });
    }
  });

  if (rowsToDeleteSet.size > 0) {
    const survivingRows = [];
    for (let i = 0; i < existingSData.length; i += 1) {
      if (!rowsToDeleteSet.has(i + 2)) {
        survivingRows.push(existingSData[i]);
      }
    }
    const packedRows = survivingRows.concat(newSettingsRows);
    const prevLastRow = sheet.getLastRow();
    if (packedRows.length) {
      sheet.getRange(2, 1, packedRows.length, sHeaders.length).setValues(packedRows);
    }
    if (prevLastRow > packedRows.length + 1) {
      sheet.getRange(packedRows.length + 2, 1, prevLastRow - packedRows.length - 1, sHeaders.length).clearContent();
    }
  } else {
    if (updatedSettingsSheet && existingSData.length) {
      sheet.getRange(2, 1, existingSData.length, sHeaders.length).setValues(existingSData);
    }
    if (newSettingsRows.length) {
      sheet.getRange(sheet.getLastRow() + 1, 1, newSettingsRows.length, sHeaders.length).setValues(newSettingsRows);
    }
  }
  if (logEntries.length) appendLogsBatch_(identity, logEntries);

  const sessionChanged = changedKeys.has('sessionLabel') || changedKeys.has('session');
  const needsFullFeeSync = changedKeys.has('classOrder');
  const needsFullMarksSync = changedSubjects || changedKeys.has('classOrder') || changedKeys.has('termNames')
    || changedKeys.has('grades') || changedKeys.has('overallPassPercentage') || changedKeys.has('passPercentage')
    || changedKeys.has('defaultSubjectPassPercent') || changedKeys.has('subjectPassPercentage')
    || changedKeys.has('failedStudentsGetPosition') || changedKeys.has('absentRule')
    || changedKeys.has('oralMarksEnabledByClass') || changedKeys.has('classAcademicYears');

  if (needsFullFeeSync || needsFullMarksSync) {
    const preSync = buildYearlyPreloadedData_(getSheetTimeZone_(), {
      includeFeeData: needsFullFeeSync,
      includeMarksData: needsFullMarksSync,
    });
    if (needsFullFeeSync) syncAllTargetFeeSheets_(preSync);
    else if (sessionChanged) syncYearlyFeeSessionBanners_(preSync.tz, preSync.settings);
    if (needsFullMarksSync) syncAllTargetMarksSheets_(preSync);
    else if (sessionChanged) syncYearlyMarksSessionBanners_(preSync.tz, preSync.settings);
  } else if (sessionChanged) {
    const tzNow = getSheetTimeZone_();
    const curSettings = Object.assign({}, settingsMap(), canonicalIncoming);
    syncYearlyFeeSessionBanners_(tzNow, curSettings);
    syncYearlyMarksSessionBanners_(tzNow, curSettings);
  }
  return settings;
}

function saveSubjectsConfig(data, identity) {
  const config = data.subjectsByClass || {};
  const sheet = sheetFor('Subjects_Config');
  const headers = sheetHeaders_(sheet);
  const rows = [];
  Object.keys(config).forEach(function (className) {
    const subjects = config[className];
    if (!Array.isArray(subjects)) throw new Error('Subject settings for ' + className + ' must be a list.');
    const names = {};
    subjects.forEach(function (subject, index) {
      const name = String(subject.subject || '').trim();
      const written = Number(subject.maxWritten);
      const oral = Number(subject.maxOral);
      const key = name.toLowerCase();
      if (!name || names[key]) throw new Error(className + ' needs unique, non-empty subject names.');
      if (!Number.isFinite(written) || written < 0 || !Number.isFinite(oral) || oral < 0) throw new Error(className + ' subject maximums must be zero or greater.');
      names[key] = true;
      rows.push(rowFromRecord_(headers, {
        Class: className,
        Subject: name,
        Max_Written: written,
        Max_Oral: oral,
        Order: index + 1,
      }));
    });
  });
  const oldRecords = records(sheet);
  const normSubList = function (list) {
    return list.map(function (r) {
      return [
        String(r.Class || '').trim(),
        String(r.Subject || '').trim(),
        Number(r.Max_Written || 0),
        Number(r.Max_Oral || 0),
        Number(r.Order || 0),
      ];
    });
  };
  const newRecordsLike = rows.map(function (r) { return rowToObject_(headers, r); });
  const isSameConfig = JSON.stringify(normSubList(oldRecords)) === JSON.stringify(normSubList(newRecordsLike));
  const settings = sheetFor('Settings');
  const initialized = findByKey(settings, 'Key', 'Subjects_Config_Initialized');
  if (isSameConfig && initialized && String(initialized.record.Value || '') === 'true') {
    return { saved: rows.length, changed: false };
  }
  const oldValue = JSON.stringify(oldRecords);
  if (sheet.getLastRow() > 1) sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).clearContent();
  if (rows.length) sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
  if (!initialized) {
    appendMapped(settings, { Key: 'Subjects_Config_Initialized', Value: 'true' });
  } else if (String(initialized.record.Value || '') !== 'true') {
    setCellByHeader_(settings, initialized.row, 'Value', 'true');
  }
  if (!data || !data.skipVisualSync) syncAllTargetMarksSheets_();
  logActivity(identity, 'Updated class subjects', 'Subjects_Config', oldValue, JSON.stringify(rows));
  return { saved: rows.length, changed: true };
}

function nextAcademicYear_(yearLabel) {
  const match = String(yearLabel || '').match(/^(\d{4})\s*[-\u2013\u2014]\s*(\d{2,4})$/);
  if (match) {
    const start = parseInt(match[1], 10) + 1;
    const end = parseInt(match[2], 10) + 1;
    return start + '-' + String(end).slice(-2);
  }
  const single = parseInt(yearLabel, 10);
  if (Number.isFinite(single)) return String(single + 1);
  const now = new Date().getFullYear();
  return (now + 1) + '-' + String(now + 2).slice(-2);
}

function promoteClass(data, identity) {
  const source = String(data.fromClass || '');
  const target = String(data.toClass || '');
  const held = (data.holdStudentIds || []).map(String);
  if (!source || !target || source === target) throw new Error('Choose different from and to classes.');
  const isGraduating = target === 'Passed Out';
  const tz = getSheetTimeZone_();
  const sheet = sheetFor('Students');
  const headers = sheetHeaders_(sheet);
  const values = sheet.getDataRange().getValues();
  const dataRows = values.length > 1 ? values.slice(1) : [];

  let nextRollNo = 1;
  if (!isGraduating) {
    dataRows.forEach(function (rowArr) {
      const obj = rowToObject_(headers, rowArr);
      if (obj.Class === target && String(obj.Status || 'Active') === 'Active') {
        const rNum = Number(obj.Roll_No) || 0;
        if (rNum >= nextRollNo) nextRollNo = rNum + 1;
      }
    });
  }

  const todayIso = normalizeIsoDate_(new Date(), tz) || new Date().toISOString().slice(0, 10);
  const todayParts = todayIso.split('-');
  const displayDate = todayParts.length === 3 ? (todayParts[2] + '/' + todayParts[1] + '/' + todayParts[0]) : todayIso;

  const promoted = [];
  const logEntries = [];
  let changed = false;

  for (let i = 0; i < dataRows.length; i += 1) {
    const obj = rowToObject_(headers, dataRows[i]);
    if (obj.Class === source && obj.Status === 'Active' && held.indexOf(String(obj.Student_ID)) < 0) {
      const old = JSON.stringify(obj);
      const next = isGraduating
        ? Object.assign({}, obj, { Status: 'Passed Out', Status_Date: todayIso })
        : Object.assign({}, obj, { Class: target, Roll_No: String(nextRollNo++) });
      dataRows[i] = rowFromRecord_(headers, next, dataRows[i]);
      promoted.push(next);
      logEntries.push({
        action: isGraduating ? 'Graduated student' : 'Promoted student',
        record: 'Students/' + obj.Student_ID,
        studentName: obj.Name || '',
        oldValue: old,
        newValue: JSON.stringify(next),
      });
      changed = true;
    }
  }
  if (changed && dataRows.length) {
    sheet.getRange(2, 1, dataRows.length, headers.length).setValues(dataRows);
    const settingsSheet = sheetFor('Settings');
    const curSettings = settingsMap();
    const classAcademicYears = parseJsonSetting(curSettings.classAcademicYears, {});
    const classPromotions = parseJsonSetting(curSettings.classPromotions, {});
    const currentClassYear = String((classAcademicYears && classAcademicYears[source]) || curSettings.sessionLabel || curSettings.session || (new Date().getFullYear() + '-' + String(new Date().getFullYear() + 1).slice(-2)));
    const nextYear = nextAcademicYear_(currentClassYear);
    const nextYears = Object.assign({}, classAcademicYears || {});
    nextYears[source] = nextYear;
    const nextPromotions = Object.assign({}, classPromotions || {});
    nextPromotions[source] = {
      promotedOn: displayDate,
      promotedAt: todayIso,
      fromYear: currentClassYear,
      toYear: nextYear,
      count: promoted.length,
      heldCount: held.length,
      user: identity ? identity.name : 'Admin',
    };
    upsertSetting_(settingsSheet, 'classAcademicYears', JSON.stringify(nextYears));
    upsertSetting_(settingsSheet, 'classPromotions', JSON.stringify(nextPromotions));

    appendLogsBatch_(identity, logEntries);
    const pre = buildYearlyPreloadedData_(tz);
    syncAllTargetFeeSheets_(pre);
    syncAllTargetMarksSheets_(pre);
  }
  return promoted;
}

function setStatus(data, identity) {
  const tz = getSheetTimeZone_();
  const status = String(data.status || '');
  if (!['Passed Out', 'Left School', 'Active'].includes(status)) throw new Error('Choose Passed Out, Left School or Active.');
  if (status === 'Left School' && !String(data.reason || '').trim()) throw new Error('Enter a reason for leaving school.');
  const sheet = sheetFor('Students');
  const found = findByKey(sheet, 'Student_ID', String(data.studentId || ''));
  if (!found) throw new Error('Student not found.');
  const next = Object.assign({}, found.record, { Status: status, Status_Date: new Date().toISOString(), Leaving_Reason: String(data.reason || '') });
  upsert(sheet, next, null, next.Student_ID, 'Student_ID');
  logActivity(identity, 'Changed student status', 'Students/' + next.Student_ID, JSON.stringify(found.record), JSON.stringify(next), next.Name);
  syncYearlyStudentRowIncremental_(next, fatherForFamily(next.Family_ID), [], tz);
  return next;
}

function deleteStudent(data, identity) {
  requireRole(identity, ['Owner']);
  const sheet = sheetFor('Students');
  const found = findByKey(sheet, 'Student_ID', String(data.studentId || ''));
  if (!found) throw new Error('Student not found.');
  sheet.deleteRow(found.row);
  logActivity(identity, 'Deleted student', 'Students/' + data.studentId, JSON.stringify(found.record), '', found.record.Name || '');
  const pre = buildYearlyPreloadedData_(getSheetTimeZone_());
  syncAllTargetFeeSheets_(pre);
  syncAllTargetMarksSheets_(pre);
  return { deleted: String(data.studentId) };
}

function isRealFather_(name) {
  const norm = String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return Boolean(norm && norm !== '—' && norm !== '-' && norm !== 'n/a' && norm !== 'na' && norm !== 'unknown' && norm !== 'nil');
}

function normalizeFather_(name) {
  return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function importData(data, identity) {
  const rawStudents = Array.isArray(data.students) ? data.students : [];
  const rawBills = Array.isArray(data.bills) ? data.bills : [];
  const rawMarks = Array.isArray(data.marks) ? data.marks : [];
  if (!rawStudents.length && !rawBills.length && !rawMarks.length) {
    throw new Error('No student, bill, or marks rows found to import.');
  }

  const duplicateMode = String(data.duplicateMode || 'overwrite').toLowerCase();
  const removeDuplicates = Boolean(data.removeDuplicates);

  const seenInFile = new Set();
  const students = [];
  rawStudents.forEach(function (student) {
    const id = String(student.regNo || student.id || '').trim();
    if (!id) {
      throw new Error('Missing Reg. No. on one or more rows. Correct the input before import.');
    }
    if (seenInFile.has(id)) {
      if (removeDuplicates) return;
      throw new Error('Duplicate Reg. No. ' + id + '. Remove duplicates before import.');
    }
    seenInFile.add(id);
    students.push(student);
  });

  const studentsSheet = sheetFor('Students');
  const familiesSheet = sheetFor('Families');
  const billingSheet = sheetFor('Monthly_Billing');
  const paymentsSheet = sheetFor('Payments');
  const marksSheet = sheetFor('Marks');

  if (duplicateMode === 'replace') {
    if (studentsSheet.getLastRow() > 1) studentsSheet.getRange(2, 1, studentsSheet.getLastRow() - 1, sheetHeaders_(studentsSheet).length).clearContent();
    if (familiesSheet.getLastRow() > 1) familiesSheet.getRange(2, 1, familiesSheet.getLastRow() - 1, sheetHeaders_(familiesSheet).length).clearContent();
    if (billingSheet.getLastRow() > 1) billingSheet.getRange(2, 1, billingSheet.getLastRow() - 1, sheetHeaders_(billingSheet).length).clearContent();
    if (paymentsSheet.getLastRow() > 1) paymentsSheet.getRange(2, 1, paymentsSheet.getLastRow() - 1, sheetHeaders_(paymentsSheet).length).clearContent();
    if (rawMarks.length && marksSheet.getLastRow() > 1) {
      marksSheet.getRange(2, 1, marksSheet.getLastRow() - 1, sheetHeaders_(marksSheet).length).clearContent();
    }
    SpreadsheetApp.flush();
  }

  const studentValues = studentsSheet.getDataRange().getValues();
  const studentHeaders = studentValues.length ? studentValues[0].map(function (h) { return String(h || '').trim(); }) : HEADERS.Students.slice();
  const existingStudentRows = studentValues.length > 1 ? studentValues.slice(1) : [];
  const sColMap = headerIndexMap_(studentHeaders);
  const studentIdCol = sColMap.Student_ID !== undefined ? sColMap.Student_ID : 0;
  const studentClassCol = sColMap.Class !== undefined ? sColMap.Class : 0;
  const studentRollCol = sColMap.Roll_No !== undefined ? sColMap.Roll_No : 0;

  const existingIds = new Set();
  const studentRowIndexById = new Map();
  const classRollMax = {};

  existingStudentRows.forEach(function (row, idx) {
    const sid = String(row[studentIdCol] || '').trim();
    if (sid) {
      existingIds.add(sid);
      studentRowIndexById.set(sid, idx);
    }
    const cls = String(row[studentClassCol] || '');
    const r = Number(row[studentRollCol]) || 0;
    if (r > (classRollMax[cls] || 0)) classRollMax[cls] = r;
  });

  const targetStudents = duplicateMode === 'skip'
    ? students.filter(function (student) {
        const id = String(student.regNo || student.id || '').trim();
        return !existingIds.has(id);
      })
    : students;

  const skippedCount = students.length - targetStudents.length;
  if (rawStudents.length > 0 && !targetStudents.length) {
    logActivity(identity, 'Imported school records', 'Students', '', '0 new (' + skippedCount + ' duplicates skipped)');
    return { imported: 0, updated: 0, skipped: skippedCount, marksImported: 0 };
  }

  const familyValues = familiesSheet.getDataRange().getValues();
  const familyHeaders = familyValues.length ? familyValues[0].map(function (h) { return String(h || '').trim(); }) : HEADERS.Families.slice();
  const existingFamilyRows = familyValues.length > 1 ? familyValues.slice(1) : [];
  const fColMap = headerIndexMap_(familyHeaders);
  const fIdCol = fColMap.Family_ID !== undefined ? fColMap.Family_ID : 0;
  const fNameCol = fColMap.Father_Name !== undefined ? fColMap.Father_Name : 1;

  const familyIdByFather = new Map();
  const existingFamilyIds = new Set();
  const familyRowIndexById = new Map();
  let maxFamilyNum = 0;

  existingFamilyRows.forEach(function (row, idx) {
    const fid = String(row[fIdCol] || '').trim();
    const father = String(row[fNameCol] || '').trim();
    if (fid) {
      existingFamilyIds.add(fid);
      familyRowIndexById.set(fid, idx);
      if (isRealFather_(father)) {
        const norm = normalizeFather_(father);
        if (!familyIdByFather.has(norm)) familyIdByFather.set(norm, fid);
      }
    }
    const num = Number(fid.replace(/\D/g, '')) || 0;
    if (num > maxFamilyNum) maxFamilyNum = num;
  });

  targetStudents.forEach(function (s) {
    const num = Number(String(s.familyId || '').replace(/\D/g, '')) || 0;
    if (num > maxFamilyNum) maxFamilyNum = num;
  });

  const famFormat = settingsMap().familyIdFormat || 'F####';
  const newFamilyRows = [];
  let updatedFamilies = false;

  const nowIso = new Date().toISOString();
  const newStudentRows = [];
  let updatedStudentsCount = 0;
  let insertedStudentsCount = 0;
  const targetStudentIds = new Set();

  targetStudents.forEach(function (student) {
    const id = String(student.regNo || student.id || '').trim();
    targetStudentIds.add(id);
    const name = String(student.name || ('Student ' + id)).trim();
    const fatherName = String(student.fatherName || '').trim() || '—';
    const hasRealFather = isRealFather_(fatherName);
    const fKey = normalizeFather_(fatherName);
    const className = String(student.className || 'General').trim();
    const sex = String(student.sex || 'Male').trim();

    let familyId = String(student.familyId || '').trim();
    if (!familyId) {
      if (hasRealFather && familyIdByFather.has(fKey)) {
        familyId = familyIdByFather.get(fKey);
      } else {
        maxFamilyNum += 1;
        familyId = formatFamilyId(famFormat, maxFamilyNum);
        if (hasRealFather) familyIdByFather.set(fKey, familyId);
      }
    }

    if (!existingFamilyIds.has(familyId)) {
      existingFamilyIds.add(familyId);
      familyRowIndexById.set(familyId, existingFamilyRows.length + newFamilyRows.length);
      if (hasRealFather && !familyIdByFather.has(fKey)) familyIdByFather.set(fKey, familyId);
      newFamilyRows.push(rowFromRecord_(familyHeaders, {
        Family_ID: familyId,
        Father_Name: fatherName,
        Contact_No: '',
        Address: '',
        Created_On: nowIso,
      }));
    } else if (hasRealFather && duplicateMode === 'overwrite' && familyRowIndexById.has(familyId)) {
      const fIdx = familyRowIndexById.get(familyId);
      if (fIdx < existingFamilyRows.length && (!existingFamilyRows[fIdx][fNameCol] || existingFamilyRows[fIdx][fNameCol] === '—')) {
        existingFamilyRows[fIdx][fNameCol] = fatherName;
        updatedFamilies = true;
      }
    }

    let rollNo = String(student.rollNo || '').trim();
    if (!rollNo) {
      classRollMax[className] = (classRollMax[className] || 0) + 1;
      rollNo = String(classRollMax[className]);
    } else {
      const n = Number(rollNo) || 0;
      if (n > (classRollMax[className] || 0)) classRollMax[className] = n;
    }

    const mapped = mapRecord('Students', Object.assign({}, student, {
      id: id,
      regNo: id,
      name: name,
      fatherName: fatherName,
      className: className,
      sex: sex,
      familyId: familyId,
      rollNo: rollNo,
      status: student.status || 'Active',
    }));

    if (duplicateMode === 'overwrite' && studentRowIndexById.has(id)) {
      const sIdx = studentRowIndexById.get(id);
      existingStudentRows[sIdx] = rowFromRecord_(studentHeaders, mapped, existingStudentRows[sIdx]);
      updatedStudentsCount += 1;
    } else {
      studentRowIndexById.set(id, existingStudentRows.length + newStudentRows.length);
      newStudentRows.push(rowFromRecord_(studentHeaders, mapped));
      insertedStudentsCount += 1;
    }
  });

  if (updatedFamilies && existingFamilyRows.length) {
    familiesSheet.getRange(2, 1, existingFamilyRows.length, familyHeaders.length).setValues(existingFamilyRows);
  }
  if (newFamilyRows.length) {
    familiesSheet.getRange(familiesSheet.getLastRow() + 1, 1, newFamilyRows.length, familyHeaders.length).setValues(newFamilyRows);
  }
  if (updatedStudentsCount > 0 && existingStudentRows.length) {
    studentsSheet.getRange(2, 1, existingStudentRows.length, studentHeaders.length).setValues(existingStudentRows);
  }
  if (newStudentRows.length) {
    studentsSheet.getRange(studentsSheet.getLastRow() + 1, 1, newStudentRows.length, studentHeaders.length).setValues(newStudentRows);
  }

  const bills = rawBills;
  if (bills.length) {
    const billValues = billingSheet.getDataRange().getValues();
    const billHeaders = billValues.length ? billValues[0].map(function (h) { return String(h || '').trim(); }) : HEADERS.Monthly_Billing.slice();
    const existingBillRows = billValues.length > 1 ? billValues.slice(1) : [];
    const bIdCol = Math.max(0, billHeaders.indexOf('Ledger_ID'));
    const billIndexById = new Map();
    existingBillRows.forEach(function (r, idx) {
      const lid = String(r[bIdCol] || '').trim();
      if (lid) billIndexById.set(lid, idx);
    });
    const newBillRows = [];
    let updatedBills = false;

    bills.forEach(function (bill) {
      const sid = String(bill.studentId || bill.regNo || '').trim();
      if (duplicateMode === 'skip' && rawStudents.length > 0 && sid && !targetStudentIds.has(sid)) return;
      const lid = String(bill.id || (bill.studentId + '-' + String(bill.month || '').replace(/\s+/g, '-')));
      if (!lid) return;
      const mappedBill = mapRecord('Monthly_Billing', Object.assign({}, bill, { id: lid }));
      if (billIndexById.has(lid)) {
        if (duplicateMode === 'overwrite') {
          const bIdx = billIndexById.get(lid);
          existingBillRows[bIdx] = rowFromRecord_(billHeaders, mappedBill, existingBillRows[bIdx]);
          updatedBills = true;
        }
        return;
      }
      billIndexById.set(lid, existingBillRows.length + newBillRows.length);
      newBillRows.push(rowFromRecord_(billHeaders, mappedBill));
    });
    if (updatedBills && existingBillRows.length) {
      billingSheet.getRange(2, 1, existingBillRows.length, billHeaders.length).setValues(existingBillRows);
    }
    if (newBillRows.length) {
      billingSheet.getRange(billingSheet.getLastRow() + 1, 1, newBillRows.length, billHeaders.length).setValues(newBillRows);
    }
  }

  const payments = Array.isArray(data.payments) ? data.payments : [];
  if (payments.length) {
    const payValues = paymentsSheet.getDataRange().getValues();
    const payHeaders = payValues.length ? payValues[0].map(function (h) { return String(h || '').trim(); }) : HEADERS.Payments.slice();
    const existingPayRows = payValues.length > 1 ? payValues.slice(1) : [];
    const pIdCol = Math.max(0, payHeaders.indexOf('Payment_ID'));
    const payIndexById = new Map();
    existingPayRows.forEach(function (r, idx) {
      const pid = String(r[pIdCol] || '').trim();
      if (pid) payIndexById.set(pid, idx);
    });
    const newPayRows = [];
    let updatedPays = false;

    payments.forEach(function (pay) {
      const sid = String(pay.studentId || pay.regNo || '').trim();
      if (duplicateMode === 'skip' && rawStudents.length > 0 && sid && !targetStudentIds.has(sid)) return;
      const pid = String(pay.id || Utilities.getUuid());
      const mappedPay = mapRecord('Payments', Object.assign({}, pay, { id: pid }));
      if (payIndexById.has(pid)) {
        if (duplicateMode === 'overwrite') {
          const pIdx = payIndexById.get(pid);
          existingPayRows[pIdx] = rowFromRecord_(payHeaders, mappedPay, existingPayRows[pIdx]);
          updatedPays = true;
        }
        return;
      }
      payIndexById.set(pid, existingPayRows.length + newPayRows.length);
      newPayRows.push(rowFromRecord_(payHeaders, mappedPay));
    });
    if (updatedPays && existingPayRows.length) {
      paymentsSheet.getRange(2, 1, existingPayRows.length, payHeaders.length).setValues(existingPayRows);
    }
    if (newPayRows.length) {
      paymentsSheet.getRange(paymentsSheet.getLastRow() + 1, 1, newPayRows.length, payHeaders.length).setValues(newPayRows);
    }
  }

  let marksImportedCount = 0;
  if (rawMarks.length) {
    const markValues = marksSheet.getDataRange().getValues();
    const markHeaders = markValues.length ? markValues[0].map(function (h) { return String(h || '').trim(); }) : HEADERS.Marks.slice();
    const existingMarkRows = markValues.length > 1 ? markValues.slice(1) : [];
    const mIdCol = Math.max(0, markHeaders.indexOf('Marks_ID'));
    const markIndexById = new Map();
    existingMarkRows.forEach(function (r, idx) {
      const mid = String(r[mIdCol] || '').trim();
      if (mid) markIndexById.set(mid, idx);
    });
    const newMarkRows = [];
    let updatedMarks = false;

    rawMarks.forEach(function (source) {
      const sid = String(source.studentId || '').trim();
      if (duplicateMode === 'skip' && rawStudents.length > 0 && sid && !targetStudentIds.has(sid)) return;
      const term = String(source.term || 'First Term');
      const mid = String(source.id || (sid + '-' + term + '-' + source.subject).replace(/\s+/g, '_'));
      const written = source.absent ? 0 : Number(source.written || 0);
      const oral = source.absent ? 0 : Number(source.oral || 0);
      const mappedMark = mapRecord('Marks', Object.assign({}, source, {
        id: mid,
        term: term,
        written: written,
        oral: oral,
        total: written + oral,
      }));
      if (markIndexById.has(mid)) {
        if (duplicateMode === 'overwrite' || rawStudents.length === 0) {
          const mIdx = markIndexById.get(mid);
          existingMarkRows[mIdx] = rowFromRecord_(markHeaders, mappedMark, existingMarkRows[mIdx]);
          updatedMarks = true;
          marksImportedCount += 1;
        }
        return;
      }
      markIndexById.set(mid, existingMarkRows.length + newMarkRows.length);
      newMarkRows.push(rowFromRecord_(markHeaders, mappedMark));
      marksImportedCount += 1;
    });
    if (updatedMarks && existingMarkRows.length) {
      marksSheet.getRange(2, 1, existingMarkRows.length, markHeaders.length).setValues(existingMarkRows);
    }
    if (newMarkRows.length) {
      marksSheet.getRange(marksSheet.getLastRow() + 1, 1, newMarkRows.length, markHeaders.length).setValues(newMarkRows);
    }
  }

  let settingsSynced = false;
  if (data.settings) {
    const patch = {};
    if (data.settings.feeRates && Object.keys(data.settings.feeRates).length) patch.feeRates = data.settings.feeRates;
    if (data.settings.paperFundRates && Object.keys(data.settings.paperFundRates).length) patch.paperFundRates = data.settings.paperFundRates;
    if (data.settings.examFeeRates && Object.keys(data.settings.examFeeRates).length) patch.examFeeRates = data.settings.examFeeRates;
    if (data.settings.subjectsByClass) patch.subjectsByClass = data.settings.subjectsByClass;
    if (Object.keys(patch).length) {
      saveSettings({ settings: patch }, identity);
      settingsSynced = true;
    }
  }
  SpreadsheetApp.flush();
  const tzImport = getSheetTimeZone_();
  const ssImport = SpreadsheetApp.getActiveSpreadsheet();
  deduplicateBackendSheets_(ssImport, tzImport);
  const preImported = buildYearlyPreloadedData_(tzImport);
  const feeYearsImp = syncAllTargetFeeSheets_(preImported);
  const marksYearsImp = syncAllTargetMarksSheets_(preImported);
  cleanupObsoleteVisualSheets_(ssImport, feeYearsImp.concat(marksYearsImp));
  reorderSheetsCurrentYearFirst_(ssImport, tzImport);
  logActivity(
    identity,
    'Imported school records',
    'Students',
    '',
    insertedStudentsCount + ' added, ' + updatedStudentsCount + ' updated, ' + skippedCount + ' skipped, ' + marksImportedCount + ' marks (' + duplicateMode + ')'
  );
  return {
    imported: insertedStudentsCount,
    updated: updatedStudentsCount,
    skipped: skippedCount,
    marksImported: marksImportedCount,
    settingsSynced: settingsSynced,
  };
}

function restoreBackup(backup, identity) {
  if (!backup || !Array.isArray(backup.students) || !backup.settings) throw new Error('Choose a complete AMS backup file.');
  const settings = Object.assign({}, backup.settings);
  const lockedSet = new Set(Array.isArray(settings.discountLockedIds) ? settings.discountLockedIds.map(String) : []);
  const waivedSet = new Set(Array.isArray(settings.tuitionWaivedIds) ? settings.tuitionWaivedIds.map(String) : []);
  backup.students.forEach(function (st) {
    const sid = String(st.regNo || st.Student_ID || st.id || '').trim();
    if (!sid) return;
    if (st.discountLocked) lockedSet.add(sid);
    if (st.tuitionWaived) waivedSet.add(sid);
  });
  settings.discountLockedIds = Array.from(lockedSet);
  settings.tuitionWaivedIds = Array.from(waivedSet);
  if (Array.isArray(backup.advanceCredits)) {
    settings.advanceCredits = backup.advanceCredits;
  }
  const restoredNameMap = {};
  backup.students.forEach(function (st) {
    const sid = String(st.regNo || st.Student_ID || st.id || '').trim();
    const sname = String(st.name || st.Name || '').trim();
    if (sid && sname) restoredNameMap[sid] = sname;
  });
  _studentNameCache = restoredNameMap;
  replaceBackupRows('Students', backup.students.map(function (row) { return mapRecord('Students', row); }));
  const families = backup.families && backup.families.length
    ? backup.families
    : [...new Map(backup.students.map(function (student) {
      return [student.familyId, { id: student.familyId, familyId: student.familyId, fatherName: student.fatherName }];
    })).values()];
  replaceBackupRows('Families', families.map(function (row) { return mapRecord('Families', row); }));
  replaceBackupRows('Monthly_Billing', (backup.bills || []).map(function (row) { return mapRecord('Monthly_Billing', row); }));
  replaceBackupRows('Payments', (backup.payments || []).map(function (row) { return mapRecord('Payments', row); }));
  replaceBackupRows('Marks', (backup.marks || []).map(function (row) { return mapRecord('Marks', row); }));
  const subjects = [];
  Object.keys(settings.subjectsByClass || {}).forEach(function (className) {
    (settings.subjectsByClass[className] || []).forEach(function (subject, index) {
      subjects.push(mapRecord('Subjects_Config', Object.assign({}, subject, { className: className, order: index + 1 })));
    });
  });
  replaceBackupRows('Subjects_Config', subjects);
  const feeRows = Object.keys(settings.feeRates || {}).map(function (className) {
    return {
      Class: className,
      Base_Tuition_Fee: Number(settings.feeRates[className] || 0),
      Paper_Fund_Rate: Number((settings.paperFundRates || {})[className] || 0),
      Exam_Fee_Rate: Number((settings.examFeeRates || {})[className] || 0),
    };
  });
  replaceBackupRows('Fee_Structure', feeRows);
  const tz = getSheetTimeZone_();
  const ssRestore = SpreadsheetApp.getActiveSpreadsheet();
  migrateLegacySheetNames_(ssRestore, tz);
  const settingsMapDedup = new Map();
  Object.keys(settings).forEach(function (rawKey) {
    if (REDUNDANT_STRUCTURAL_SETTINGS_KEYS_.indexOf(rawKey) >= 0) return;
    if (rawKey === 'dailyAutoBackupEnabled' || rawKey === 'backupFolderName') return;
    const canonKey = canonicalSettingsKey_(rawKey);
    if (!settingsMapDedup.has(canonKey) || rawKey === canonKey) {
      settingsMapDedup.set(canonKey, typeof settings[rawKey] === 'string' ? settings[rawKey] : JSON.stringify(settings[rawKey]));
    }
  });
  const settingsRows = Array.from(settingsMapDedup.entries()).map(function (entry) {
    return { Key: entry[0], Value: entry[1] };
  });
  replaceBackupRows('Settings', settingsRows);
  const historyRows = (backup.history || []).map(function (entry) {
    const entryDate = entry.time ? new Date(entry.time) : new Date();
    const audit = getAuditMeta_({ name: entry.user || 'Owner' }, tz, isNaN(entryDate.getTime()) ? new Date() : entryDate);
    return {
      Log_ID: entry.id || Utilities.getUuid(),
      Time: entry.time || new Date().toISOString(),
      Date: audit.Updated_Date,
      Day: audit.Updated_Day,
      Change_Time: audit.Updated_Time,
      User: entry.user || 'Owner',
      Action: entry.action || '',
      Record: entry.record || '',
      Student_Name: extractStudentNameForLog_(entry.record || '', entry.studentName),
      Old_Value: JSON.stringify(entry.oldValue ?? ''),
      New_Value: JSON.stringify(entry.newValue ?? ''),
    };
  });
  replaceBackupRows('Activity_History', historyRows);
  const props = getScriptProps_();
  if (props) {
    try {
      props.setProperty('ams_data_version', String(settings.dataVersion || '1'));
      props.deleteProperty('ams_record_versions');
      props.deleteProperty('ams_bulk_version');
    } catch (ignored) {}
  }
  SpreadsheetApp.flush();
  logActivity(identity, 'Restored backup', 'School data', '', String(backup.students.length) + ' students');
  deduplicateBackendSheets_(ssRestore, tz);
  Object.keys(HEADERS).forEach(function (name) {
    const s = findExistingSheetByLogical_(ssRestore, name);
    if (s) {
      pruneLegacyAuditColumns_(s, name);
      applyCleanSheetVisuals_(s, name);
    }
  });
  const preRestored = buildYearlyPreloadedData_(tz);
  const restoredFeeYears = syncAllTargetFeeSheets_(preRestored);
  const restoredMarksYears = syncAllTargetMarksSheets_(preRestored);
  cleanupObsoleteVisualSheets_(ssRestore, restoredFeeYears.concat(restoredMarksYears));
  reorderSheetsCurrentYearFirst_(ssRestore, tz);
  markRolloverCompleted_(getCurrentYearInTz_(tz));
  return { restored: true, students: backup.students.length, families: families.length, bills: (backup.bills || []).length };
}

function replaceBackupRows(sheetName, rows) {
  const sheet = sheetFor(sheetName);
  const headers = sheetHeaders_(sheet);
  if (sheet.getLastRow() > 1) sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).clearContent();
  if (rows.length) {
    const expected = HEADERS[sheetName] || [];
    const values = rows.map(function (row) {
      if (Array.isArray(row)) {
        const obj = {};
        expected.forEach(function (h, idx) { obj[h] = row[idx] ?? ''; });
        return rowFromRecord_(headers, obj);
      }
      return rowFromRecord_(headers, row);
    });
    sheet.getRange(2, 1, rows.length, headers.length).setValues(values);
  }
}

function getOrCreateBackupFolder_() {
  const folders = DriveApp.getFoldersByName(BACKUP_FOLDER_NAME);
  if (folders.hasNext()) return folders.next();
  return DriveApp.createFolder(BACKUP_FOLDER_NAME);
}

function backupNow(identity) {
  const tz = getSheetTimeZone_();
  const now = new Date();
  const nowIso = now.toISOString();
  const stamp = Utilities.formatDate(now, tz, 'yyyy-MM-dd_HH-mm');
  const copy = SpreadsheetApp.getActiveSpreadsheet().copy('AMS-Backup-' + stamp);
  let folderUrl = copy.getUrl();
  try {
    const folder = getOrCreateBackupFolder_();
    const file = DriveApp.getFileById(copy.getId());
    file.moveTo(folder);
    folderUrl = folder.getUrl();
    const files = [];
    const iter = folder.getFiles();
    while (iter.hasNext()) {
      const f = iter.next();
      if (f.getName().indexOf('AMS-Backup-') === 0) files.push(f);
    }
    if (files.length > MAX_DRIVE_BACKUPS) {
      files.sort(function (a, b) { return b.getDateCreated().getTime() - a.getDateCreated().getTime(); });
      for (let i = MAX_DRIVE_BACKUPS; i < files.length; i++) {
        files[i].setTrashed(true);
      }
    }
  } catch (err) {
    // Fallback if DriveApp folder move was skipped
  }
  const settingsSheet = sheetFor('Settings');
  upsertSetting_(settingsSheet, 'lastAutoBackupAt', nowIso);
  upsertSetting_(settingsSheet, 'lastBackupUrl', copy.getUrl());
  upsertSetting_(settingsSheet, 'backupFolderUrl', folderUrl);
  logActivity(identity || { name: 'System', role: 'Owner' }, 'Created Google Drive backup', BACKUP_FOLDER_NAME + '/' + copy.getId(), '', copy.getUrl());
  SpreadsheetApp.flush();
  return {
    id: copy.getId(),
    url: copy.getUrl(),
    folderUrl: folderUrl,
    folderName: BACKUP_FOLDER_NAME,
    lastAutoBackupAt: nowIso,
  };
}

function exportXlsx(identity) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('The school spreadsheet is not available.');
  const tz = getSheetTimeZone_();
  const dateStr = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  const exportUrl = 'https://docs.google.com/spreadsheets/d/' + ss.getId() + '/export?format=xlsx';
  const resp = UrlFetchApp.fetch(exportUrl, {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true,
  });
  const status = typeof resp.getResponseCode === 'function' ? resp.getResponseCode() : 200;
  if (status !== 200) {
    throw new Error('Could not export Excel workbook (HTTP ' + status + '). Check Google Drive permissions for this script.');
  }
  const contentText = typeof resp.getContentText === 'function' ? resp.getContentText().slice(0, 200) : '';
  if (/^\s*<!doctype|^\s*<html/i.test(contentText)) {
    throw new Error('Google Drive returned an HTML page instead of an Excel workbook. Re-authorize Apps Script Drive access.');
  }
  const bytes = resp.getContent();
  if (!bytes || !bytes.length) {
    throw new Error('Exported Excel workbook was empty.');
  }
  if (bytes.length > 20 * 1024 * 1024) {
    throw new Error('Excel workbook exceeds the 20 MB download limit. Download directly from Google Sheets File -> Download -> Microsoft Excel (.xlsx).');
  }
  const filename = 'AMS-School-Backup-' + dateStr + '.xlsx';
  logActivity(identity || { name: 'System', role: 'Admin' }, 'Exported Excel (.xlsx) backup', filename, '', String(bytes.length) + ' bytes');
  SpreadsheetApp.flush();
  return {
    filename: filename,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    base64: Utilities.base64Encode(bytes),
    sizeBytes: bytes.length,
  };
}

function lockSheetAppOnly() {
  resetRequestCaches_();
  const tz = getSheetTimeZone_();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Open the school Google Sheet before locking.');
  const yearList = getTargetFeeSheetYears_(tz);
  const feeTabs = yearList.map(feeRegisterTabName_);
  const marksTabs = yearList.map(resultRegisterTabName_);
  const dataTabs = Object.keys(HEADERS).concat(feeTabs, marksTabs);
  let lockedCount = 0;
  dataTabs.forEach(function (name) {
    const sheet = HEADERS[name] ? sheetFor(name) : ss.getSheetByName(name);
    if (!sheet) return;
    try { sheet.setFrozenRows(HEADERS[name] ? 1 : 3); } catch (ignored) {}
    if (HEADERS[name]) formatTextColumns_(sheet);
    if (typeof sheet.protect === 'function') {
      const protection = sheet.protect();
      if (protection.setDescription) protection.setDescription('App-Only Mode: Edit through the AMS Web App only');
      if (protection.setWarningOnly) protection.setWarningOnly(false);
      try {
        const me = Session.getEffectiveUser ? Session.getEffectiveUser() : null;
        const meEmail = me && me.getEmail ? String(me.getEmail()).toLowerCase() : '';
        if (protection.getEditors && protection.removeEditors) {
          const editors = protection.getEditors() || [];
          const toRemove = editors.filter(function (ed) {
            const email = ed && ed.getEmail ? String(ed.getEmail()).toLowerCase() : '';
            return email && email !== meEmail;
          });
          if (toRemove.length) protection.removeEditors(toRemove);
        }
        if (protection.canDomainEdit && protection.canDomainEdit() && protection.setDomainEdit) {
          protection.setDomainEdit(false);
        }
      } catch (ignored) {}
      lockedCount += 1;
    }
  });
  const settingsSheet = sheetFor('Settings');
  const nowIso = new Date().toISOString();
  upsertSetting_(settingsSheet, 'sheetLocked', 'true');
  upsertSetting_(settingsSheet, 'sheetLockedAt', nowIso);
  bumpDataVersion_();
  logActivity({ name: 'Sheet Menu (Owner)', role: 'Owner' }, 'Locked Google Sheet (App-Only Mode)', 'All Data Tabs', '', lockedCount + ' canonical tabs protected');
  SpreadsheetApp.flush();
  try {
    SpreadsheetApp.getUi().alert('Sheet Locked (App-Only Mode)', lockedCount + ' data tabs are now protected against manual edits. Use the AMS Web App for all daily edits.', SpreadsheetApp.getUi().ButtonSet.OK);
  } catch (ignored) {}
  return { lockedTabs: lockedCount, sheetLocked: true, lockedAt: nowIso };
}

function backfillMissingStudentNames_(sheet, nameMap) {
  if (!sheet || sheet.getLastRow() < 2) return 0;
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return 0;
  const headers = values[0].map(function (h) { return String(h || '').trim(); });
  const idCol = headers.indexOf('Student_ID');
  const nameCol = headers.indexOf('Student_Name');
  if (idCol < 0 || nameCol < 0) return 0;
  let updated = 0;
  for (let i = 1; i < values.length; i += 1) {
    const sid = String(values[i][idCol] || '').trim();
    const curName = String(values[i][nameCol] || '').trim();
    if (sid && !curName && nameMap[sid]) {
      values[i][nameCol] = nameMap[sid];
      updated += 1;
    }
  }
  if (updated > 0) {
    sheet.getRange(2, 1, values.length - 1, headers.length).setValues(values.slice(1));
  }
  return updated;
}

function checkSheet() {
  resetRequestCaches_();
  const tz = getSheetTimeZone_();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('The school spreadsheet is not available.');
  migrateLegacySheetNames_(ss, tz);
  deduplicateBackendSheets_(ss, tz);
  Object.keys(HEADERS).forEach(function (name) {
    const s = findExistingSheetByLogical_(ss, name);
    if (s) {
      pruneLegacyAuditColumns_(s, name);
      ensureHeader(s, HEADERS[name]);
    }
  });
  const students = records(sheetFor('Students'));
  const nameMap = getStudentNameMap_();
  let backfilledNames = 0;
  backfilledNames += backfillMissingStudentNames_(sheetFor('Monthly_Billing'), nameMap);
  backfilledNames += backfillMissingStudentNames_(sheetFor('Payments'), nameMap);
  backfilledNames += backfillMissingStudentNames_(sheetFor('Marks'), nameMap);
  const families = records(sheetFor('Families'));
  const feeRows = records(sheetFor('Fee_Structure'));
  const bills = records(sheetFor('Monthly_Billing'));
  const payments = records(sheetFor('Payments'));
  const settings = settingsMap();
  const customClasses = parseJsonSetting(settings.classOrder, []);
  const knownClasses = new Set(SCHOOL_CLASSES.concat(Array.isArray(customClasses) ? customClasses : []));
  feeRows.forEach(function (r) { if (r.Class) knownClasses.add(String(r.Class)); });
  const familyIds = new Set(families.map(function (f) { return String(f.Family_ID || '').trim(); }).filter(Boolean));
  const seenStudentIds = new Map();
  const issues = [];
  const checkedAt = new Date().toISOString();

  students.forEach(function (s) {
    const sid = String(s.Student_ID || '').trim();
    const fid = String(s.Family_ID || '').trim();
    const cls = String(s.Class || '').trim();
    const status = String(s.Status || 'Active').trim();
    if (!sid) {
      issues.push({ Issue_Type: 'Missing Student_ID', Sheet: 'Students', Record: s.Name || '(blank)', Details: 'Student row has no Student_ID.', Checked_At: checkedAt });
      return;
    }
    if (seenStudentIds.has(sid)) {
      issues.push({ Issue_Type: 'Duplicate Student_ID', Sheet: 'Students', Record: sid, Details: 'Student_ID "' + sid + '" appears multiple times in Students.', Checked_At: checkedAt });
    } else {
      seenStudentIds.set(sid, true);
    }
    if (status === 'Active' && !fid) {
      issues.push({ Issue_Type: 'Missing Family_ID', Sheet: 'Students', Record: sid, Details: 'Active student "' + (s.Name || sid) + '" is missing a Family_ID.', Checked_At: checkedAt });
    } else if (status === 'Active' && fid && !familyIds.has(fid)) {
      issues.push({ Issue_Type: 'Missing Family Link', Sheet: 'Students', Record: sid, Details: 'Family_ID "' + fid + '" does not exist in Families tab.', Checked_At: checkedAt });
    }
    if (cls && !knownClasses.has(cls)) {
      issues.push({ Issue_Type: 'Unknown Class', Sheet: 'Students', Record: sid, Details: 'Class "' + cls + '" is not in SCHOOL_CLASSES or Fee_Structure.', Checked_At: checkedAt });
    }
  });

  const paymentSums = new Map();
  payments.forEach(function (p) {
    const sid = String(p.Student_ID || '').trim();
    const m = normalizeMonthLabel_(p.Month_Year || '', tz);
    if (!sid || !m) return;
    const key = sid + '|' + m;
    paymentSums.set(key, (paymentSums.get(key) || 0) + (Number(p.Amount || 0) || 0));
  });

  bills.forEach(function (b) {
    const lid = String(b.Ledger_ID || '').trim();
    const sid = String(b.Student_ID || '').trim();
    const m = normalizeMonthLabel_(b.Month_Year || '', tz);
    const totalPayable = Number(b.Total_Payable || 0) || 0;
    const billReceived = Number(b.Received || 0) || 0;
    const billRemaining = Number(b.Remaining || 0) || 0;
    const billStatus = String(b.Payment_Status || '').trim();
    const actualSum = paymentSums.get(sid + '|' + m) || 0;

    if (Math.abs(billReceived - actualSum) > 0.01) {
      issues.push({
        Issue_Type: 'Bill vs Payment Mismatch',
        Sheet: 'Monthly_Billing',
        Record: lid || (sid + '|' + m),
        Details: 'Monthly_Billing Received is Rs. ' + billReceived + ' but Payments total is Rs. ' + actualSum + '.',
        Checked_At: checkedAt,
      });
    }
    if (billStatus === 'No Fee') {
      if (Math.abs(billRemaining) > 0.01) {
        issues.push({
          Issue_Type: 'No Fee Remaining Mismatch',
          Sheet: 'Monthly_Billing',
          Record: lid || (sid + '|' + m),
          Details: 'No Fee bill has Remaining = Rs. ' + billRemaining + ' instead of 0.',
          Checked_At: checkedAt,
        });
      }
      return;
    }
    const expectedRem = totalPayable < 0 ? (totalPayable - billReceived) : Math.max(0, totalPayable - billReceived);
    const expectedStatus = expectedRem <= 0 ? 'Paid' : (billReceived > 0 ? 'Partial' : 'Unpaid');
    if (Math.abs(billRemaining - expectedRem) > 0.01 || billStatus !== expectedStatus) {
      issues.push({
        Issue_Type: 'Remaining / Status Mismatch',
        Sheet: 'Monthly_Billing',
        Record: lid || (sid + '|' + m),
        Details: 'Expected Remaining Rs. ' + expectedRem + ' (' + expectedStatus + '), found Rs. ' + billRemaining + ' (' + (billStatus || 'blank') + ').',
        Checked_At: checkedAt,
      });
    }
  });

  const keepYears = getTargetFeeSheetYears_(tz).concat(getTargetMarksSheetYears_(tz));
  const removedTabs = cleanupObsoleteVisualSheets_(ss, keepYears);
  reorderSheetsCurrentYearFirst_(ss, tz);
  markRolloverCompleted_(getCurrentYearInTz_(tz));
  logActivity({ name: 'Sheet Menu (Owner)', role: 'Owner' }, 'Checked Sheet integrity', 'Canonical Sheets', '', issues.length + ' issues found; ' + backfilledNames + ' student names filled; ' + removedTabs.length + ' redundant tabs removed');
  SpreadsheetApp.flush();
  try {
    const ui = SpreadsheetApp.getUi();
    const issuePreview = issues.slice(0, 8).map(function (it) { return '- ' + it.Sheet + ' (' + it.Record + '): ' + it.Details; }).join('\n');
    ui.alert('Sheet Integrity Check Complete', issues.length ? (issues.length + ' issue(s) found:\n' + issuePreview) : ('All checks passed! Zero issues found across the 10 canonical tabs.' + (removedTabs.length ? (' Removed ' + removedTabs.length + ' duplicate tab(s).') : '')), ui.ButtonSet.OK);
  } catch (ignored) {}
  return { issueCount: issues.length, issues: issues, checkedAt: checkedAt, backfilledNames: backfilledNames, removedTabs: removedTabs };
}

function repairBillsFromPayments(monthArg) {
  resetRequestCaches_();
  const tz = getSheetTimeZone_();
  let targetMonth = monthArg ? normalizeMonthLabel_(monthArg, tz) : '';
  if (!targetMonth) {
    const ui = getUiSafely_('Repair bills from payments');
    const resp = ui.prompt('Repair bills from payments', 'Enter the Month and Year to repair (e.g. December 2026):', ui.ButtonSet.OK_CANCEL);
    if (resp.getSelectedButton() !== ui.Button.OK) return null;
    targetMonth = normalizeMonthLabel_(resp.getResponseText().trim(), tz);
  }
  if (!targetMonth) throw new Error('Enter a valid Month and Year (for example December 2026).');

  const backupRes = backupNow({ name: 'Auto-Backup before Repair', role: 'Owner' });
  const payments = records(sheetFor('Payments'));
  const paymentSumByStudent = new Map();
  payments.forEach(function (p) {
    const m = normalizeMonthLabel_(p.Month_Year || '', tz);
    if (m !== targetMonth) return;
    const sid = String(p.Student_ID || '').trim();
    if (!sid) return;
    paymentSumByStudent.set(sid, (paymentSumByStudent.get(sid) || 0) + (Number(p.Amount || 0) || 0));
  });

  const ctx = buildBillingContext_(tz);
  const headers = ctx.billHeaders;
  const rows = ctx.existingBillRows;
  let repairedCount = 0;
  const repairedStudentIds = [];

  for (let i = 0; i < rows.length; i += 1) {
    const obj = rowToObject_(headers, rows[i]);
    if (normalizeMonthLabel_(obj.Month_Year || '', tz) !== targetMonth) continue;
    const sid = String(obj.Student_ID || '').trim();
    const actualReceived = paymentSumByStudent.get(sid) || 0;
    const isNoFee = String(obj.Payment_Status || '').trim() === 'No Fee';
    const totalPayable = Number(obj.Total_Payable || 0) || 0;
    const remaining = isNoFee ? 0 : (totalPayable < 0 ? (totalPayable - actualReceived) : Math.max(0, totalPayable - actualReceived));
    const status = isNoFee ? 'No Fee' : (remaining <= 0 ? 'Paid' : (actualReceived > 0 ? 'Partial' : 'Unpaid'));
    const nextRecord = Object.assign({}, obj, {
      Month_Year: targetMonth,
      Received: actualReceived,
      Remaining: remaining,
      Payment_Status: status,
    });
    rows[i] = rowFromRecord_(headers, nextRecord, rows[i]);
    ctx.billsByLedgerId.set(String(nextRecord.Ledger_ID || ''), { rowIndex: i, record: nextRecord });
    ctx.billsByStudentMonth.set(sid + '|' + targetMonth, { rowIndex: i, record: nextRecord });
    repairedStudentIds.push(sid);
    repairedCount += 1;
  }

  if (repairedCount > 0 && rows.length) {
    ctx.billingSheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
    repairedStudentIds.forEach(function (sid) {
      syncNextMonthArrears_(sid, targetMonth, ctx);
    });
    const parsedTarget = parseMonthYearPair_(targetMonth, tz);
    if (parsedTarget) syncYearlyFeeSheet_(parsedTarget.year);
  }
  const nextVer = bumpDataVersion_();
  recordWriteVersions_({ writeKeys: ['Monthly_Billing/' + targetMonth], isBulkWrite: true }, nextVer);
  logActivity({ name: 'Sheet Menu (Owner)', role: 'Owner' }, 'Repaired bills from payments', 'Monthly_Billing/' + targetMonth, '', repairedCount + ' bills repaired');
  SpreadsheetApp.flush();
  try {
    const ui = SpreadsheetApp.getUi();
    ui.alert('Bills Repaired', 'Auto-backup created first.\nRepaired ' + repairedCount + ' bill(s) for ' + targetMonth + ' using the Payments ledger.', ui.ButtonSet.OK);
  } catch (ignored) {}
  return { month: targetMonth, repairedCount: repairedCount, backupId: backupRes.id, backupUrl: backupRes.url, dataVersion: nextVer };
}

function runScheduledDailyBackup() {
  try {
    ensureCurrentYearRollover_(getSheetTimeZone_(), false);
  } catch (ignored) {}
  return backupNow({ name: 'Auto-Backup (Daily)', role: 'Owner' });
}

function enableDailyAutoBackup(identity) {
  const existing = ScriptApp.getProjectTriggers();
  existing.forEach(function (t) {
    if (t.getHandlerFunction() === 'runScheduledDailyBackup') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('runScheduledDailyBackup').timeBased().everyDays(1).atHour(23).create();
  try { CacheService.getScriptCache().put('ams-autobackup-enabled', '1', TOKEN_TTL_SECONDS); } catch (ignored) {}
  const folder = getOrCreateBackupFolder_();
  const settingsSheet = sheetFor('Settings');
  upsertSetting_(settingsSheet, 'backupFolderUrl', folder && folder.getUrl ? folder.getUrl() : '');
  logActivity(identity || { name: 'Sheet Menu (Owner)', role: 'Owner' }, 'Enabled Daily Auto-Backup (11 PM)', BACKUP_FOLDER_NAME, '', 'Active');
  SpreadsheetApp.flush();
  return { enabled: true, folder: BACKUP_FOLDER_NAME, folderUrl: folder && folder.getUrl ? folder.getUrl() : '', schedule: 'Daily at 11 PM' };
}

function disableDailyAutoBackup() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'runScheduledDailyBackup') ScriptApp.deleteTrigger(t);
  });
  try { CacheService.getScriptCache().put('ams-autobackup-enabled', '0', TOKEN_TTL_SECONDS); } catch (ignored) {}
  return { enabled: false };
}

function normalizeSettings(settings, preRead) {
  const stringSettingKeys = [
    'schoolName', 'schoolHeaderText', 'schoolAddress', 'schoolPhone',
    'schoolEmail', 'principalName', 'adminName', 'schoolTagline',
    'sessionLabel', 'sessionStartMonth', 'logo', 'regNoFormat',
    'numberingPrefix', 'rollNoRule', 'familyIdFormat', 'urduSlipNote',
    'absentRule', 'address', 'phone', 'session',
    'lastAutoBackupAt', 'lastBackupUrl', 'backupFolderUrl', 'sheetLockedAt', 'backupFolderName',
  ];
  const canonicalRaw = {};
  Object.keys(settings || {}).forEach(function (rawKey) {
    const canonKey = canonicalSettingsKey_(rawKey);
    if (canonKey && (canonicalRaw[canonKey] === undefined || rawKey === canonKey)) {
      canonicalRaw[canonKey] = settings[rawKey];
    }
  });
  const decoded = {};
  Object.keys(canonicalRaw).forEach(function (key) {
    const value = canonicalRaw[key];
    if (stringSettingKeys.indexOf(key) >= 0) {
      decoded[key] = value === null || value === undefined ? '' : String(value);
      return;
    }
    if (typeof value !== 'string') { decoded[key] = value; return; }
    try { decoded[key] = JSON.parse(value); }
    catch (error) { decoded[key] = value; }
  });
  const feeRates = {};
  const paperFundRates = {};
  const examFeeRates = {};
  const feeStructureRows = preRead && Array.isArray(preRead.feeRows) ? preRead.feeRows : records(sheetFor('Fee_Structure'));
  feeStructureRows.forEach(function (row) {
    const cls = String(row.Class || '').trim();
    if (!cls) return;
    feeRates[cls] = Number(row.Base_Tuition_Fee || 0);
    paperFundRates[cls] = Number(row.Paper_Fund_Rate || 0);
    examFeeRates[cls] = Number(row.Exam_Fee_Rate || 0);
  });
  const subjectRows = preRead && Array.isArray(preRead.subjectRows) ? preRead.subjectRows : records(sheetFor('Subjects_Config'));
  const subjectsByClass = {};
  SCHOOL_CLASSES.forEach(function (className) { subjectsByClass[className] = []; });
  subjectRows.forEach(function (row, index) {
    const className = String(row.Class || '').trim();
    if (!className) return;
    if (!subjectsByClass[className]) subjectsByClass[className] = [];
    subjectsByClass[className].push({
      subject: String(row.Subject || '').trim(),
      maxWritten: (row.Max_Written !== undefined && row.Max_Written !== '' && row.Max_Written !== null) ? Number(row.Max_Written) : 100,
      maxOral: (row.Max_Oral !== undefined && row.Max_Oral !== '' && row.Max_Oral !== null) ? Number(row.Max_Oral) : 0,
      order: Number(row.Order || index + 1),
    });
  });
  if (!subjectRows.length && canonicalRaw.Subjects_Config_Initialized !== 'true' && canonicalRaw.Subjects_Config_Initialized !== true) {
    SCHOOL_CLASSES.forEach(function (className) {
      subjectsByClass[className] = DEFAULT_SUBJECTS.map(function (subject, index) {
        return Object.assign({}, subject, { order: index + 1 });
      });
    });
  }
  Object.keys(subjectsByClass).forEach(function (className) {
    subjectsByClass[className].sort(function (a, b) { return a.order - b.order; });
  });
  const defaultGrades = [{ grade: 'A+', minimum: 80 }, { grade: 'A', minimum: 70 }, { grade: 'B', minimum: 60 }, { grade: 'C', minimum: 50 }, { grade: 'D', minimum: 40 }, { grade: 'F', minimum: 0 }];
  const parsedGrades = parseJsonSetting(canonicalRaw.grades, defaultGrades);
  const feeStructureAuthoritative = feeStructureRows.length > 0;
  const subjectsAuthoritative = subjectRows.length > 0 || canonicalRaw.Subjects_Config_Initialized === 'true' || canonicalRaw.Subjects_Config_Initialized === true;
  const effectiveFeeRates = feeStructureAuthoritative ? feeRates : (decoded.feeRates || feeRates);
  const effectivePaperRates = feeStructureAuthoritative ? paperFundRates : (decoded.paperFundRates || paperFundRates);
  const effectiveExamRates = feeStructureAuthoritative ? examFeeRates : (decoded.examFeeRates || examFeeRates);
  const effectiveSubjects = subjectsAuthoritative ? subjectsByClass : (decoded.subjectsByClass || subjectsByClass);
  REDUNDANT_STRUCTURAL_SETTINGS_KEYS_.forEach(function (rk) { delete decoded[rk]; });
  const out = Object.assign({
    paperFundMonths: parseJsonSetting(canonicalRaw.paperFundMonths, ['October', 'January', 'April']),
    paperFundRate: Number(canonicalRaw.paperFundRate !== undefined ? canonicalRaw.paperFundRate : 500),
    examFeeRate: Number(canonicalRaw.examFeeRate || 0),
    examFeeMonths: parseJsonSetting(canonicalRaw.examFeeMonths, []),
    slipsPerPage: Number(canonicalRaw.slipsPerPage !== undefined ? canonicalRaw.slipsPerPage : 3),
    resultCardsPerPage: canonicalRaw.resultCardsPerPage || 'auto',
    grades: Array.isArray(parsedGrades) && parsedGrades.length ? parsedGrades : defaultGrades,
    feeRates: effectiveFeeRates,
    paperFundRates: effectivePaperRates,
    examFeeRates: effectiveExamRates,
    subjectsByClass: effectiveSubjects,
    urduSlipNote: canonicalRaw.urduSlipNote || '',
  }, decoded);
  if (Number(out.printLayoutVersion || 0) < 2) {
    out.slipsPerPage = 3;
    out.resultCardsPerPage = 'auto';
    out.printLayoutVersion = 2;
  }
  if (out.passPercentage === undefined && out.overallPassPercentage !== undefined) {
    out.passPercentage = out.overallPassPercentage;
  } else if (out.overallPassPercentage === undefined && out.passPercentage !== undefined) {
    out.overallPassPercentage = out.passPercentage;
  }
  if (out.subjectPassPercentage === undefined && out.defaultSubjectPassPercent !== undefined) {
    out.subjectPassPercentage = out.defaultSubjectPassPercent;
  } else if (out.defaultSubjectPassPercent === undefined && out.subjectPassPercentage !== undefined) {
    out.defaultSubjectPassPercent = out.subjectPassPercentage;
  }
  return out;
}

function normalizeStudent(row, familiesById, settingsObj, tz) {
  const sid = String(row.Student_ID);
  const familyId = String(row.Family_ID || '');
  const fatherName = familiesById
    ? (familiesById[familyId] || '')
    : (familyId ? fatherForFamily(familyId) : '');
  const lockedIds = settingsObj && Array.isArray(settingsObj.discountLockedIds) ? settingsObj.discountLockedIds.map(String) : [];
  const waivedIds = settingsObj && Array.isArray(settingsObj.tuitionWaivedIds) ? settingsObj.tuitionWaivedIds.map(String) : [];
  return {
    id: sid,
    regNo: sid,
    name: row.Name,
    sex: row.Sex,
    fatherName: fatherName,
    familyId: familyId,
    className: row.Class,
    rollNo: String(row.Roll_No || ''),
    admissionDate: normalizeIsoDate_(row.Admission_Date, tz),
    exemptionStatus: row.Exemption_Status || '',
    discountPercent: Number(row.Discount_Percent || 0),
    discountLocked: lockedIds.indexOf(sid) >= 0,
    tuitionWaived: waivedIds.indexOf(sid) >= 0,
    photoLink: row.Photo_Link || '',
    status: row.Status || 'Active',
    leavingReason: row.Leaving_Reason || '',
  };
}

function fatherForFamily(familyId) {
  const fid = String(familyId || '');
  const family = records(sheetFor('Families')).find(function (row) { return String(row.Family_ID || '') === fid; });
  return family ? family.Father_Name : '';
}

function normalizeBill(row, tz) {
  return {
    id: row.Ledger_ID,
    studentId: String(row.Student_ID),
    month: normalizeMonthLabel_(row.Month_Year, tz),
    tuition: Number(row.Tuition || 0),
    siblingDiscount: Number(row.Sibling_Discount || 0),
    paperFund: Number(row.Paper_Fund || 0),
    examFee: Number(row.Exam_Fee || 0),
    other: Number(row.Other || 0),
    arrears: Number(row.Arrears || 0),
    totalPayable: Number(row.Total_Payable || 0),
    received: Number(row.Received || 0),
    remaining: Number(row.Remaining || 0),
    paymentStatus: row.Payment_Status,
    receiptNo: row.Receipt_No,
  };
}

function normalizeMark(row) {
  const isAbsent = row.Absent === true || String(row.Absent).toLowerCase() === 'true';
  const wholeTermAbsent = row.Whole_Term_Absent === true || String(row.Whole_Term_Absent).toLowerCase() === 'true';
  const isAb = isAbsent || wholeTermAbsent;
  const written = isAb ? 0 : Number(row.Written || 0);
  const oral = isAb ? 0 : Number(row.Oral || 0);
  const total = isAb ? 0 : ((row.Total !== undefined && row.Total !== '' && row.Total !== null) ? Number(row.Total || 0) : (written + oral));
  return {
    id: String(row.Marks_ID || '').trim(),
    studentId: String(row.Student_ID || '').trim(),
    className: String(row.Class || '').trim(),
    session: normalizeSessionLabel_(row.Session),
    term: String(row.Term_Type || '').trim(),
    subject: String(row.Subject || '').trim(),
    written: written,
    oral: oral,
    total: total,
    position: Number(row.Position || 0),
    absent: isAbsent,
    wholeTermAbsent: wholeTermAbsent,
  };
}

function normalizePayment(row, tz) {
  return {
    id: row.Payment_ID,
    familyId: String(row.Family_ID || ''),
    studentId: String(row.Student_ID),
    month: normalizeMonthLabel_(row.Month_Year, tz),
    amount: Number(row.Amount || 0),
    date: normalizeIsoDate_(row.Date, tz),
    time: String(row.Time || row.Updated_Time || ''),
    receivedBy: String(row.Received_By || row.Updated_By || ''),
    receiptNo: row.Receipt_No,
  };
}

function mapRecord(sheetName, record) {
  const sid = record.Student_ID || record.studentId || record.regNo || record.id;
  const studentName = (sheetName === 'Monthly_Billing' || sheetName === 'Payments' || sheetName === 'Marks')
    ? resolveStudentName_(sid, record.Student_Name || record.studentName || record.name)
    : '';
  const mapping = {
    Students: { Student_ID: record.Student_ID || record.regNo || record.id, Name: record.Name || record.name, Sex: record.Sex || record.sex, Family_ID: record.Family_ID || record.familyId, Class: record.Class || record.className, Roll_No: record.Roll_No || record.rollNo, Admission_Date: record.Admission_Date || record.admissionDate, Exemption_Status: record.Exemption_Status || record.exemptionStatus, Discount_Percent: record.Discount_Percent ?? record.discountPercent ?? 0, Photo_Link: record.Photo_Link || record.photoLink, Status: record.Status || record.status || 'Active', Status_Date: record.Status_Date || record.statusDate, Leaving_Reason: record.Leaving_Reason || record.leavingReason },
    Monthly_Billing: { Ledger_ID: record.Ledger_ID || record.id, Student_ID: record.Student_ID || record.studentId, Student_Name: studentName, Month_Year: record.Month_Year || record.month, Tuition: record.Tuition ?? record.tuition ?? 0, Sibling_Discount: record.Sibling_Discount ?? record.siblingDiscount ?? 0, Paper_Fund: record.Paper_Fund ?? record.paperFund ?? 0, Exam_Fee: record.Exam_Fee ?? record.examFee ?? 0, Other: record.Other ?? record.other ?? 0, Arrears: record.Arrears ?? record.arrears ?? record.previousRemaining ?? 0, Total_Payable: record.Total_Payable ?? record.totalPayable ?? 0, Received: record.Received ?? record.received ?? 0, Remaining: record.Remaining ?? record.remaining ?? 0, Payment_Status: record.Payment_Status || record.paymentStatus || '', Receipt_No: record.Receipt_No || record.receiptNo || '' },
    Marks: { Marks_ID: record.Marks_ID || record.id, Student_ID: record.Student_ID || record.studentId, Student_Name: studentName, Class: String(record.Class || record.className || '').trim(), Session: normalizeSessionLabel_(record.Session || record.session || String(new Date().getFullYear())), Term_Type: record.Term_Type || record.term, Subject: record.Subject || record.subject, Written: record.Written ?? record.written ?? 0, Oral: record.Oral ?? record.oral ?? 0, Total: record.Total ?? record.total ?? 0, Position: record.Position ?? record.position ?? 0, Absent: record.Absent ?? record.absent ?? false, Whole_Term_Absent: record.Whole_Term_Absent ?? record.wholeTermAbsent ?? false },
    Payments: { Payment_ID: record.Payment_ID || record.id, Family_ID: record.Family_ID || record.familyId, Student_ID: record.Student_ID || record.studentId, Student_Name: studentName, Month_Year: record.Month_Year || record.month, Amount: record.Amount ?? record.amount ?? 0, Date: record.Date || record.date, Time: record.Time || record.time || record.Updated_Time || '', Received_By: record.Received_By || record.receivedBy || record.Updated_By || '', Receipt_No: record.Receipt_No || record.receiptNo || '' },
    Families: { Family_ID: record.Family_ID || record.familyId || record.id, Father_Name: record.Father_Name || record.fatherName, Contact_No: record.Contact_No || record.contactNo, Address: record.Address || record.address, Created_On: record.Created_On || record.createdOn || new Date().toISOString() },
    Fee_Structure: { Class: record.Class || record.className, Base_Tuition_Fee: record.Base_Tuition_Fee ?? record.baseTuitionFee ?? 0, Paper_Fund_Rate: record.Paper_Fund_Rate ?? record.paperFundRate ?? 0, Exam_Fee_Rate: record.Exam_Fee_Rate ?? record.examFeeRate ?? 0 },
    Subjects_Config: { Class: String(record.Class || record.className || '').trim(), Subject: String(record.Subject || record.subject || '').trim(), Max_Written: (record.Max_Written ?? record.maxWritten) !== undefined && (record.Max_Written ?? record.maxWritten) !== '' ? Number(record.Max_Written ?? record.maxWritten) : 100, Max_Oral: (record.Max_Oral ?? record.maxOral) !== undefined && (record.Max_Oral ?? record.maxOral) !== '' ? Number(record.Max_Oral ?? record.maxOral) : 0, Order: record.Order ?? record.order ?? 1 },
  };
  return mapping[sheetName] || record;
}

function sheetHeaders_(sheet) {
  const rawName = sheet.getName();
  const logicalName = logicalSheetKey_(rawName);
  if (_headersCache[logicalName]) return _headersCache[logicalName];
  const lastCol = Math.max(sheet.getLastColumn(), 1);
  if (sheet.getLastRow() >= 1) {
    const row = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h || '').trim(); });
    if (row.some(Boolean)) {
      _headersCache[logicalName] = row;
      return row;
    }
  }
  const fallback = (HEADERS[logicalName] || HEADERS[rawName] || []).slice();
  _headersCache[logicalName] = fallback;
  return fallback;
}

function headerIndexMap_(headers) {
  const map = {};
  headers.forEach(function (h, idx) {
    const clean = String(h || '').trim();
    if (clean && map[clean] === undefined) map[clean] = idx;
  });
  return map;
}

function rowToObject_(headers, rowArr) {
  const obj = {};
  for (let i = 0; i < headers.length; i += 1) {
    const h = headers[i];
    if (h) obj[h] = rowArr[i];
  }
  return obj;
}

function rowFromRecord_(headers, recordObj, existingRowArr) {
  return headers.map(function (header, idx) {
    if (header && Object.prototype.hasOwnProperty.call(recordObj, header)) {
      return recordObj[header] === undefined || recordObj[header] === null ? '' : recordObj[header];
    }
    return existingRowArr && existingRowArr[idx] !== undefined ? existingRowArr[idx] : '';
  });
}

function setCellByHeader_(sheet, rowNumber, headerName, value) {
  const headers = sheetHeaders_(sheet);
  const idx = headers.indexOf(headerName);
  if (idx < 0) return;
  sheet.getRange(rowNumber, idx + 1).setValue(value);
}

function appendMapped(sheet, record) {
  const headers = sheetHeaders_(sheet);
  sheet.appendRow(rowFromRecord_(headers, record));
}

function upsert(sheet, record, identity, key, keyHeaderArg) {
  const rawSheetName = sheet.getName();
  const logicalName = logicalSheetKey_(rawSheetName);
  const keyHeader = keyHeaderArg || KEY_HEADER_BY_SHEET[logicalName] || (HEADERS[logicalName] && HEADERS[logicalName][0]);
  const keyValue = String(key || record[keyHeader] || record.Student_ID || record.Ledger_ID || record.Marks_ID || record.Payment_ID || record.Class || '');
  const found = findByKey(sheet, keyHeader, keyValue);
  const old = found ? JSON.stringify(found.record) : '';
  const headers = sheetHeaders_(sheet);
  const tz = getSheetTimeZone_();
  const payload = logicalName === 'Payments' && identity
    ? Object.assign({}, record, getPaymentMeta_(identity, tz))
    : record;
  const values = rowFromRecord_(headers, payload, found ? found.rawRow : null);
  if (found) sheet.getRange(found.row, 1, 1, values.length).setValues([values]);
  else sheet.appendRow(values);
  if (identity) logActivity(identity, found ? 'Updated record' : 'Created record', logicalName + '/' + keyValue, old, JSON.stringify(payload), payload.Student_Name || payload.Name);
  return payload;
}

function logActivity(identity, action, record, oldValue, newValue, studentName) {
  const tz = getSheetTimeZone_();
  const now = new Date();
  const audit = getAuditMeta_(identity, tz, now);
  appendMapped(sheetFor('Activity_History'), {
    Log_ID: Utilities.getUuid(),
    Time: now.toISOString(),
    Date: audit.Updated_Date,
    Day: audit.Updated_Day,
    Change_Time: audit.Updated_Time,
    User: audit.Updated_By,
    Action: action,
    Record: record,
    Student_Name: extractStudentNameForLog_(record, studentName),
    Old_Value: oldValue,
    New_Value: newValue,
  });
}

function appendLogsBatch_(identity, entries) {
  if (!entries || !entries.length) return;
  const sheet = sheetFor('Activity_History');
  const headers = sheetHeaders_(sheet);
  const tz = getSheetTimeZone_();
  const now = new Date();
  const nowIso = now.toISOString();
  const audit = getAuditMeta_(identity, tz, now);
  const rows = entries.map(function (entry) {
    return rowFromRecord_(headers, {
      Log_ID: Utilities.getUuid(),
      Time: nowIso,
      Date: audit.Updated_Date,
      Day: audit.Updated_Day,
      Change_Time: audit.Updated_Time,
      User: audit.Updated_By,
      Action: entry.action,
      Record: entry.record,
      Student_Name: extractStudentNameForLog_(entry.record, entry.studentName),
      Old_Value: entry.oldValue ?? '',
      New_Value: entry.newValue ?? '',
    });
  });
  sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, headers.length).setValues(rows);
}

function records(sheet) {
  const values = sheet.getDataRange().getValues();
  if (!values.length) return [];
  const headers = values[0].map(function (h) { return String(h || '').trim(); });
  if (headers.some(Boolean)) _headersCache[logicalSheetKey_(sheet.getName())] = headers;
  if (values.length < 2) return [];
  return values.slice(1).filter(function (row) { return row.some(function (value) { return value !== ''; }); }).map(function (row) {
    return rowToObject_(headers, row);
  });
}

function sheetFor(name) {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) throw new Error('The school spreadsheet is not available.');
  const logicalName = logicalSheetKey_(name);
  const canonicalName = resolveSheetTabName_(logicalName);
  let sheet = findExistingSheetByLogical_(spreadsheet, logicalName);
  if (sheet && sheet.getName() !== canonicalName && !spreadsheet.getSheetByName(canonicalName)) {
    safeCall_(sheet, 'setName', [canonicalName]);
  }
  const expected = HEADERS[logicalName] || null;
  if (!sheet && expected) {
    sheet = spreadsheet.insertSheet(canonicalName);
    ensureHeader(sheet, expected);
    _ensuredSheets[logicalName] = true;
    return sheet;
  }
  if (!sheet) throw new Error('The school sheet “' + canonicalName + '” could not be found.');
  if (!_ensuredSheets[logicalName]) {
    let cached = null;
    try { cached = CacheService.getScriptCache().get('ams-hdr-' + VERSION + '-' + logicalName); } catch (ignored) {}
    if (cached === '1') {
      _ensuredSheets[logicalName] = true;
    } else {
      ensureHeader(sheet, expected || []);
      _ensuredSheets[logicalName] = true;
    }
  }
  return sheet;
}

function ensureHeader(sheet, expectedHeaders) {
  if (!expectedHeaders || !expectedHeaders.length) return;
  const logicalName = logicalSheetKey_(sheet.getName());
  const lastCol = sheet.getLastColumn();
  if (sheet.getLastRow() === 0 || lastCol === 0) {
    sheet.getRange(1, 1, 1, expectedHeaders.length).setValues([expectedHeaders]);
    _headersCache[logicalName] = expectedHeaders.slice();
    try { CacheService.getScriptCache().put('ams-hdr-' + VERSION + '-' + logicalName, '1', TOKEN_TTL_SECONDS); } catch (ignored) {}
    return;
  }
  const current = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h || '').trim(); });
  if (!current.some(Boolean)) {
    sheet.getRange(1, 1, 1, expectedHeaders.length).setValues([expectedHeaders]);
    _headersCache[logicalName] = expectedHeaders.slice();
    try { CacheService.getScriptCache().put('ams-hdr-' + VERSION + '-' + logicalName, '1', TOKEN_TTL_SECONDS); } catch (ignored) {}
    return;
  }
  // Preserve existing column order and custom extra columns; only append missing expected headers at the end
  const existingSet = new Set(current.filter(Boolean));
  const missing = expectedHeaders.filter(function (h) { return !existingSet.has(h); });
  if (missing.length) {
    sheet.getRange(1, current.length + 1, 1, missing.length).setValues([missing]);
    _headersCache[logicalName] = current.concat(missing);
  } else {
    _headersCache[logicalName] = current;
  }
  try { CacheService.getScriptCache().put('ams-hdr-' + VERSION + '-' + logicalName, '1', TOKEN_TTL_SECONDS); } catch (ignored) {}
}

function pruneLegacyAuditColumns_(sheet, sheetName) {
  if (!sheet || sheet.getLastRow() < 1 || sheet.getLastColumn() < 1) return 0;
  const logicalName = logicalSheetKey_(sheetName || sheet.getName());
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  const currentHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h || '').trim(); });
  const hasLegacy = currentHeaders.some(function (h) { return LEGACY_AUDIT_COLS_.indexOf(h) >= 0; });
  if (!hasLegacy) return 0;

  if (logicalName === 'Payments') {
    const updTimeCol = currentHeaders.indexOf('Updated_Time');
    const updByCol = currentHeaders.indexOf('Updated_By');
    if (currentHeaders.indexOf('Time') < 0) {
      sheet.getRange(1, sheet.getLastColumn() + 1).setValue('Time');
      currentHeaders.push('Time');
    }
    if (currentHeaders.indexOf('Received_By') < 0) {
      sheet.getRange(1, sheet.getLastColumn() + 1).setValue('Received_By');
      currentHeaders.push('Received_By');
    }
    const timeCol = currentHeaders.indexOf('Time');
    const byCol = currentHeaders.indexOf('Received_By');
    if (lastRow >= 2 && (updTimeCol >= 0 || updByCol >= 0)) {
      const vals = sheet.getDataRange().getValues();
      let dirty = false;
      for (let i = 1; i < vals.length; i += 1) {
        if (updTimeCol >= 0 && timeCol >= 0 && !vals[i][timeCol] && vals[i][updTimeCol]) {
          vals[i][timeCol] = vals[i][updTimeCol];
          dirty = true;
        }
        if (updByCol >= 0 && byCol >= 0 && !vals[i][byCol] && vals[i][updByCol]) {
          vals[i][byCol] = vals[i][updByCol];
          dirty = true;
        }
      }
      if (dirty && timeCol >= 0) {
        sheet.getRange(2, timeCol + 1, vals.length - 1, 1).setValues(vals.slice(1).map(function (r) { return [r[timeCol] || '']; }));
      }
      if (dirty && byCol >= 0) {
        sheet.getRange(2, byCol + 1, vals.length - 1, 1).setValues(vals.slice(1).map(function (r) { return [r[byCol] || '']; }));
      }
    }
  }

  let removed = 0;
  if (typeof sheet.deleteColumn === 'function') {
    for (let c = currentHeaders.length - 1; c >= 0; c -= 1) {
      if (LEGACY_AUDIT_COLS_.indexOf(currentHeaders[c]) >= 0) {
        sheet.deleteColumn(c + 1);
        removed += 1;
      }
    }
  }
  delete _headersCache[logicalName];
  delete _ensuredSheets[logicalName];
  if (sheetName) {
    delete _headersCache[sheetName];
    delete _ensuredSheets[sheetName];
  }
  try { CacheService.getScriptCache().put('ams-hdr-' + VERSION + '-' + logicalName, '1', TOKEN_TTL_SECONDS); } catch (ignored) {}
  return removed;
}

function safeCall_(target, methodName, args) {
  if (!target || typeof target[methodName] !== 'function') return undefined;
  try {
    return target[methodName].apply(target, args || []);
  } catch (ignored) {
    return undefined;
  }
}

function getColLetter_(colNum) {
  let num = Number(colNum) || 1;
  let str = '';
  while (num > 0) {
    const rem = (num - 1) % 26;
    str = String.fromCharCode(65 + rem) + str;
    num = Math.floor((num - 1) / 26);
  }
  return str;
}

function parseMonthYearPair_(value, tz) {
  const label = normalizeMonthLabel_(value, tz);
  if (!label) return null;
  const parts = label.split(/\s+/);
  if (parts.length < 2) return null;
  const mIdx = MONTH_FULL_NAMES_.findIndex(function (m) { return m.toLowerCase() === parts[0].toLowerCase(); });
  const year = parseInt(parts[1], 10);
  if (mIdx < 0 || !Number.isFinite(year)) return null;
  return { year: year, monthIndex: mIdx, monthLabel: MONTH_FULL_NAMES_[mIdx] + ' ' + year };
}

function applyCleanSheetVisuals_(sheet, name) {
  try {
    if (!sheet) return;
    const logicalName = logicalSheetKey_(name || sheet.getName());
    safeCall_(sheet, 'setFrozenRows', [1]);
    const tabColors = {
      Students: '#0284C7',
      Families: '#0EA5E9',
      Fee_Structure: '#D97706',
      Monthly_Billing: '#2563EB',
      Payments: '#0D9488',
      Subjects_Config: '#4F46E5',
      Marks: '#6366F1',
      Activity_History: '#7C3AED',
      Users: '#334155',
      Settings: '#475569',
    };
    safeCall_(sheet, 'setTabColor', [tabColors[logicalName] || '#1E3A8A']);
    const headers = sheetHeaders_(sheet);
    const numCols = Math.max(headers.length, sheet.getLastColumn(), 1);
    const headerRange = sheet.getRange(1, 1, 1, numCols);
    safeCall_(headerRange, 'setBackground', ['#0F172A']);
    safeCall_(headerRange, 'setFontColor', ['#FFFFFF']);
    safeCall_(headerRange, 'setFontWeight', ['bold']);
    safeCall_(headerRange, 'setFontSize', [10]);
    safeCall_(headerRange, 'setVerticalAlignment', ['middle']);
    safeCall_(headerRange, 'setHorizontalAlignment', ['center']);
    safeCall_(sheet, 'setRowHeight', [1, 34]);
    if (!safeCall_(sheet, 'getFilter', [])) {
      safeCall_(headerRange, 'createFilter', []);
    }

    const colWidths = {
      Student_ID: 96, Name: 185, Student_Name: 185, Father_Name: 185, Sex: 74,
      Family_ID: 92, Class: 90, Roll_No: 76, Status: 100, Month_Year: 132,
      Admission_Date: 112, Exemption_Status: 120, Discount_Percent: 105,
      Photo_Link: 150, Status_Date: 120, Leaving_Reason: 180,
      Contact_No: 125, Address: 210, Created_On: 125,
      Base_Tuition_Fee: 115, Paper_Fund_Rate: 110, Exam_Fee_Rate: 110,
      Ledger_ID: 165, Payment_ID: 155, Marks_ID: 170, Receipt_No: 92,
      Tuition: 88, Sibling_Discount: 105, Paper_Fund: 92, Exam_Fee: 90,
      Other: 80, Arrears: 90, Total_Payable: 105, Received: 95,
      Remaining: 95, Payment_Status: 112,
      Action: 165, Record: 185, User: 145, Received_By: 155,
      Old_Value: 220, New_Value: 220, Key: 175, Value: 280,
      Log_ID: 145, Date: 105, Time: 102, Day: 102, Change_Time: 105, Amount: 95,
      Subject: 145, Max_Written: 96, Max_Oral: 88, Order: 70,
      Session: 92, Term_Type: 108, Written: 80, Oral: 76, Total: 82,
      Position: 78, Absent: 78, Whole_Term_Absent: 115,
      User_ID: 100, Role: 88, Password_Hash: 175, Active: 76, Last_Login: 135,
    };
    headers.forEach(function (h, idx) {
      safeCall_(sheet, 'setColumnWidth', [idx + 1, colWidths[h] || 120]);
    });

    const lastRow = sheet.getLastRow();
    if (lastRow >= 2) {
      const dataRange = sheet.getRange(2, 1, lastRow - 1, numCols);
      const dataValues = dataRange.getValues();
      const bgs = [];
      const fgs = [];
      const colIndexMap = {};
      headers.forEach(function (h, idx) { colIndexMap[h] = idx; });

      for (let r = 0; r < dataValues.length; r += 1) {
        const baseBg = r % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
        const rowBg = [];
        const rowFg = [];
        const rowArr = dataValues[r] || [];
        for (let c = 0; c < numCols; c += 1) {
          const h = headers[c] || '';
          const rawVal = rowArr[c];
          const strVal = String(rawVal === null || rawVal === undefined ? '' : rawVal).trim();
          let cellBg = baseBg;
          let cellFg = '#0F172A';

          if (h === 'Status') {
            if (strVal === 'Active') { cellBg = '#DCFCE7'; cellFg = '#166534'; }
            else if (strVal === 'Passed Out') { cellBg = '#FEF3C7'; cellFg = '#92400E'; }
            else if (strVal) { cellBg = '#FEE2E2'; cellFg = '#991B1B'; }
          } else if (h === 'Sex') {
            if (/^m/i.test(strVal)) { cellBg = '#DBEAFE'; cellFg = '#1E40AF'; }
            else if (/^f/i.test(strVal)) { cellBg = '#FCE7F3'; cellFg = '#9D174D'; }
          } else if (h === 'Payment_Status') {
            if (strVal === 'Paid') { cellBg = '#DCFCE7'; cellFg = '#166534'; }
            else if (strVal === 'Partial') { cellBg = '#FEF3C7'; cellFg = '#92400E'; }
            else if (strVal === 'No Fee') { cellBg = '#E0E7FF'; cellFg = '#3730A3'; }
            else if (strVal === 'Unpaid') { cellBg = '#FEE2E2'; cellFg = '#991B1B'; }
          } else if (h === 'Remaining') {
            const rem = Number(rawVal || 0);
            if (strVal !== '' && rem > 0) { cellBg = '#FEE2E2'; cellFg = '#991B1B'; }
            else if (strVal !== '') { cellBg = '#DCFCE7'; cellFg = '#166534'; }
          } else if (h === 'Received' || h === 'Amount') {
            if (Number(rawVal || 0) > 0) { cellBg = '#DBEAFE'; cellFg = '#1E40AF'; }
          } else if (h === 'Arrears') {
            if (Number(rawVal || 0) > 0) { cellBg = '#FEF9C3'; cellFg = '#854D0E'; }
          } else if (h === 'Total_Payable' || h === 'Total') {
            if (strVal !== '') { cellBg = '#FEF3C7'; cellFg = '#0F172A'; }
          } else if (h === 'Absent' || h === 'Whole_Term_Absent') {
            if (rawVal === true || /^true$/i.test(strVal)) { cellBg = '#FEF3C7'; cellFg = '#92400E'; }
          } else if (h === 'Active') {
            if (rawVal === true || /^true$/i.test(strVal)) { cellBg = '#DCFCE7'; cellFg = '#166534'; }
            else if (rawVal === false || /^false$/i.test(strVal)) { cellBg = '#FEE2E2'; cellFg = '#991B1B'; }
          }
          rowBg.push(cellBg);
          rowFg.push(cellFg);
        }
        bgs.push(rowBg);
        fgs.push(rowFg);
      }
      safeCall_(dataRange, 'setBackgrounds', [bgs]);
      safeCall_(dataRange, 'setFontColors', [fgs]);
      safeCall_(dataRange, 'setFontSize', [10]);
      safeCall_(dataRange, 'setVerticalAlignment', ['middle']);
      safeCall_(dataRange, 'setBorder', [true, true, true, true, true, true, '#CBD5E1', null]);

      const moneyCols = ['Base_Tuition_Fee', 'Paper_Fund_Rate', 'Exam_Fee_Rate', 'Tuition', 'Sibling_Discount', 'Paper_Fund', 'Exam_Fee', 'Other', 'Arrears', 'Total_Payable', 'Received', 'Remaining', 'Amount', 'Written', 'Oral', 'Total', 'Max_Written', 'Max_Oral'];
      const centerCols = ['Status', 'Sex', 'Payment_Status', 'Active', 'Absent', 'Whole_Term_Absent', 'Position', 'Roll_No', 'Class', 'Order'];
      const boldCols = ['Status', 'Payment_Status', 'Remaining', 'Total_Payable', 'Amount', 'Received'];
      headers.forEach(function (h, idx) {
        const colRange = sheet.getRange(2, idx + 1, lastRow - 1, 1);
        if (moneyCols.indexOf(h) >= 0) {
          safeCall_(colRange, 'setNumberFormat', ['#,##0']);
        }
        if (centerCols.indexOf(h) >= 0) {
          safeCall_(colRange, 'setHorizontalAlignment', ['center']);
        }
        if (boldCols.indexOf(h) >= 0) {
          safeCall_(colRange, 'setFontWeight', ['bold']);
        }
      });
    }
    formatTextColumns_(sheet);
  } catch (ignored) {}
}

function getTargetFeeSheetYears_(tz, extraYears) {
  const timeZone = tz || getSheetTimeZone_();
  const currentYear = getCurrentYearInTz_(timeZone);
  const yearSet = new Set([currentYear, currentYear + 1]);
  if (Array.isArray(extraYears)) {
    extraYears.forEach(function (y) {
      const n = Number(y);
      if (Number.isFinite(n) && n >= 2024 && n <= 2099) yearSet.add(n);
    });
  }
  return Array.from(yearSet).sort(function (a, b) { return a - b; });
}

function yearlyFeeMonthStartCol_(monthIdx) {
  return 9 + monthIdx * 9;
}

function buildYearlyPreloadedData_(tz, opts) {
  const options = opts || {};
  const includeFeeData = options.includeFeeData !== false;
  const includeMarksData = options.includeMarksData !== false;
  const timeZone = tz || getSheetTimeZone_();
  const familyRows = records(sheetFor('Families'));
  const familiesById = {};
  familyRows.forEach(function (fam) {
    familiesById[String(fam.Family_ID || '')] = fam.Father_Name || '';
  });
  const settings = {};
  records(sheetFor('Settings')).forEach(function (r) {
    const canonKey = canonicalSettingsKey_(r.Key);
    if (canonKey && (settings[canonKey] === undefined || r.Key === canonKey)) {
      settings[canonKey] = r.Value;
    }
  });
  const customOrder = parseJsonSetting(settings.classOrder, []);
  const feeClasses = records(sheetFor('Fee_Structure')).map(function (r) { return String(r.Class || '').trim(); }).filter(Boolean);
  const classOrderList = [];
  SCHOOL_CLASSES.concat(Array.isArray(customOrder) ? customOrder : [], feeClasses).forEach(function (c) {
    if (c && classOrderList.indexOf(c) < 0) classOrderList.push(c);
  });
  const students = records(sheetFor('Students')).map(function (r) {
    return Object.assign({}, r, { Father_Name: familiesById[String(r.Family_ID || '')] || '' });
  });
  const bills = includeFeeData ? records(sheetFor('Monthly_Billing')) : [];
  const payments = includeFeeData ? records(sheetFor('Payments')) : [];
  const marks = includeMarksData ? records(sheetFor('Marks')) : [];
  const subjectsConfig = includeMarksData ? records(sheetFor('Subjects_Config')) : [];
  return {
    tz: timeZone,
    settings: settings,
    classOrderList: classOrderList,
    students: students,
    bills: bills,
    payments: payments,
    marks: marks,
    subjectsConfig: subjectsConfig,
  };
}

function computeYearlyMonthTuple_(billObj, paymentInfo, carryForwardArrs) {
  if (billObj) {
    const arrs = Number(billObj.Arrears ?? billObj.arrears ?? 0) || 0;
    const total = Number(billObj.Total_Payable ?? billObj.totalPayable ?? 0) || 0;
    const fee = total - arrs;
    const rcv = Number(billObj.Received ?? billObj.received ?? 0) || 0;
    const bal = Number(billObj.Remaining ?? billObj.remaining ?? 0) || 0;
    const date = (paymentInfo && paymentInfo.date) || '';
    const time = (paymentInfo && paymentInfo.time) || '';
    const receivedBy = (paymentInfo && paymentInfo.receivedBy) || '';
    return [arrs, fee, total, rcv, bal, date, time, receivedBy];
  }
  if (paymentInfo) {
    return ['', '', '', Number(paymentInfo.totalPaid || 0) || '', '', paymentInfo.date || '', paymentInfo.time || '', paymentInfo.receivedBy || ''];
  }
  if (carryForwardArrs !== undefined && carryForwardArrs !== null && carryForwardArrs !== '') {
    const arrNum = Number(carryForwardArrs) || 0;
    return [arrNum, '', arrNum, '', arrNum, '', '', ''];
  }
  return ['', '', '', '', '', '', '', ''];
}

function syncYearlyFeeSheet_(yearArg, preloaded, options) {
  const year = Number(yearArg);
  if (!Number.isFinite(year) || year < 2024) return null;
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) return null;
  const tz = (preloaded && preloaded.tz) || getSheetTimeZone_();
  const data = preloaded || buildYearlyPreloadedData_(tz, { includeFeeData: true, includeMarksData: false });

  const tabName = feeRegisterTabName_(year);
  let sheet = ss.getSheetByName(tabName);
  let isNewSheet = false;
  if (!sheet) {
    const legacyFee = ss.getSheetByName(String(year));
    if (legacyFee) {
      safeCall_(legacyFee, 'setName', [tabName]);
      sheet = legacyFee;
    } else {
      sheet = ss.insertSheet(tabName);
      isNewSheet = true;
    }
  }

  const TOTAL_COLS = 8 + 12 * 8 + 11; // 115 columns
  const classOrderMap = {};
  data.classOrderList.forEach(function (c, idx) { classOrderMap[c] = idx; });

  const sortedStudents = data.students.slice().sort(function (a, b) {
    const sa = String(a.Status || 'Active') === 'Active' ? 0 : 1;
    const sb = String(b.Status || 'Active') === 'Active' ? 0 : 1;
    if (sa !== sb) return sa - sb;
    const ca = classOrderMap[String(a.Class || '')] !== undefined ? classOrderMap[String(a.Class || '')] : 999;
    const cb = classOrderMap[String(b.Class || '')] !== undefined ? classOrderMap[String(b.Class || '')] : 999;
    if (ca !== cb) return ca - cb;
    const ra = Number(a.Roll_No) || 999999;
    const rb = Number(b.Roll_No) || 999999;
    if (ra !== rb) return ra - rb;
    return String(a.Student_ID || '').localeCompare(String(b.Student_ID || ''), undefined, { numeric: true });
  });

  const yearStartKey = String(year) + '-01';
  const billMap = new Map();
  const latestPriorBillByStudent = new Map();
  data.bills.forEach(function (b) {
    const sid = String(b.Student_ID || '').trim();
    if (!sid) return;
    const parsed = parseMonthYearPair_(b.Month_Year, tz);
    if (parsed && parsed.year === year) {
      billMap.set(sid + '|' + parsed.monthIndex, b);
    }
    const mk = monthKey(b.Month_Year, tz);
    if (mk && mk < yearStartKey) {
      const existing = latestPriorBillByStudent.get(sid);
      if (!existing || mk > existing.mk) {
        latestPriorBillByStudent.set(sid, { mk: mk, bill: b });
      }
    }
  });

  const payMap = new Map();
  data.payments.forEach(function (p) {
    const sid = String(p.Student_ID || '').trim();
    const parsed = parseMonthYearPair_(p.Month_Year, tz);
    if (sid && parsed && parsed.year === year) {
      const k = sid + '|' + parsed.monthIndex;
      const prev = payMap.get(k);
      payMap.set(k, {
        totalPaid: (prev ? prev.totalPaid : 0) + (Number(p.Amount || 0) || 0),
        date: normalizeIsoDate_(p.Date, tz) || (prev ? prev.date : ''),
        time: String(p.Time || p.Updated_Time || '') || (prev ? prev.time : ''),
        receivedBy: String(p.Received_By || p.Updated_By || '') || (prev ? prev.receivedBy : ''),
      });
    }
  });

  const sessionSpanText = formatRegisterSessionLabel_(year, data.settings, tz);
  const baseHeaders = ['Status', 'Reg. No.', 'Student Name', 'Sex', "Father's Name", 'Family ID', 'Roll No.', 'Class'];
  const row1 = ['AMS MODEL SCHOOL — ' + tabName.toUpperCase() + ' (SESSION ' + sessionSpanText + ')', '', '', '', '', '', '', ''];
  const lastDataRow = Math.max(4, 3 + sortedStudents.length);
  const activeCount = sortedStudents.filter(function (s) { return String(s.Status || 'Active') === 'Active'; }).length;
  const row2 = [
    sortedStudents.length ? 'Active: ' + activeCount : 'Active: 0',
    sortedStudents.length ? '=COUNTA(B4:B' + lastDataRow + ')' : 0,
    'SESSION ' + sessionSpanText + ' · MONTHLY TOTALS',
    '', '', '', '', '',
  ];
  const row3 = baseHeaders.slice();

  for (let m = 0; m < 12; m += 1) {
    const shortM = MONTH_SHORT_NAMES_[m];
    const mLabels = [shortM + ' Arrs', shortM + ' Fee', shortM + ' Total', shortM + ' Rcv', shortM + ' Bal', shortM + ' Date', shortM + ' Time', shortM + ' Received By'];
    mLabels.forEach(function (lbl) {
      row3.push(lbl);
    });
    row1.push(MONTH_FULL_NAMES_[m].toUpperCase(), '', '', '', '', '', '', '');
    const sc = yearlyFeeMonthStartCol_(m);
    for (let offset = 0; offset < 5; offset += 1) {
      const colLet = getColLetter_(sc + offset);
      row2.push(sortedStudents.length ? '=SUM(' + colLet + '4:' + colLet + lastDataRow + ')' : 0);
    }
    row2.push('', '', '');
    if (m < 11) {
      row1.push('');
      row2.push('');
      row3.push('');
    }
  }

  const grid = [row1, row2, row3];
  const row1Bg = [];
  const row2Bg = [];
  const row3Bg = [];
  const row1Fg = [];
  const row2Fg = [];
  const row3Fg = [];
  for (let c = 0; c < TOTAL_COLS; c += 1) {
    const isDiv = c >= 8 && ((c - 8) % 9 === 8);
    row1Bg.push('#000000');
    row2Bg.push(isDiv ? '#000000' : '#991B1B');
    row3Bg.push(isDiv ? '#000000' : '#0F172A');
    row1Fg.push('#FFFFFF');
    row2Fg.push('#FFFFFF');
    row3Fg.push('#FFFFFF');
  }
  const bgGrid = [row1Bg, row2Bg, row3Bg];
  const fgGrid = [row1Fg, row2Fg, row3Fg];

  sortedStudents.forEach(function (stu, idx) {
    const sid = String(stu.Student_ID || '').trim();
    const status = String(stu.Status || 'Active');
    const rawSex = String(stu.Sex || '').trim();
    const shortSex = /^f/i.test(rawSex) ? 'F' : (/^m/i.test(rawSex) ? 'M' : rawSex);
    const dataRow = [
      status,
      sid,
      stu.Name || '',
      shortSex,
      stu.Father_Name || '',
      String(stu.Family_ID || ''),
      String(stu.Roll_No || ''),
      String(stu.Class || ''),
    ];
    const rowBg = [];
    const rowFg = [];
    const stripe = idx % 2 === 0;
    const identityBg = stripe ? '#FEF3C7' : '#FFFBEB';
    const statusBg = status === 'Active' ? '#16A34A' : (status === 'Passed Out' ? '#D97706' : '#DC2626');
    const sexBg = shortSex === 'M' ? '#1D4ED8' : (shortSex === 'F' ? '#DC2626' : identityBg);
    const sexFg = (shortSex === 'M' || shortSex === 'F') ? '#FFFFFF' : '#0F172A';

    rowBg.push(statusBg, identityBg, identityBg, sexBg, identityBg, identityBg, identityBg, identityBg);
    rowFg.push('#FFFFFF', '#0F172A', '#0F172A', sexFg, '#0F172A', '#0F172A', '#0F172A', '#0F172A');

    const priorClosing = latestPriorBillByStudent.get(sid);
    const fallbackPriorAmt = Number(stu.Previous_Year_Arrears ?? stu.previousYearArrears ?? stu.previousRemaining ?? 0) || 0;
    const janCarryForward = priorClosing
      ? (Number(priorClosing.bill.Remaining || 0) || 0)
      : (fallbackPriorAmt !== 0 ? fallbackPriorAmt : undefined);

    for (let m = 0; m < 12; m += 1) {
      const k = sid + '|' + m;
      const b = billMap.get(k);
      const p = payMap.get(k);
      const tuple = computeYearlyMonthTuple_(b, p, m === 0 ? janCarryForward : undefined);
      tuple.forEach(function (v) { dataRow.push(v); });
      const balVal = Number(tuple[4] || 0);
      const balBg = tuple[4] === '' ? '#F8FAFC' : (balVal > 0 ? '#FECACA' : '#DCFCE7');
      const balFg = balVal > 0 ? '#991B1B' : '#166534';
      rowBg.push('#FEF08A', '#BBF7D0', '#FDE68A', '#DBEAFE', balBg, '#EFF6FF', '#F1F5F9', '#F1F5F9');
      rowFg.push('#0F172A', '#0F172A', '#0F172A', '#1E40AF', balFg, '#334155', '#334155', '#334155');
      if (m < 11) {
        dataRow.push('');
        rowBg.push('#000000');
        rowFg.push('#000000');
      }
    }
    grid.push(dataRow);
    bgGrid.push(rowBg);
    fgGrid.push(rowFg);
  });

  const existingLastRow = sheet.getLastRow();
  const existingLastCol = sheet.getLastColumn();
  const existingA3 = existingLastRow >= 3 ? String(sheet.getRange(3, 1).getValue() || '').trim() : '';
  const needsFullFormat = Boolean(
    isNewSheet ||
    (options && options.forceFormat) ||
    existingA3 !== 'Status' ||
    existingLastCol < TOTAL_COLS ||
    existingLastRow < 4
  );

  if (existingLastRow > grid.length) {
    sheet.getRange(grid.length + 1, 1, existingLastRow - grid.length, TOTAL_COLS).clearContent();
  }
  sheet.getRange(1, 1, grid.length, TOTAL_COLS).setValues(grid);

  try {
    const fullRange = sheet.getRange(1, 1, grid.length, TOTAL_COLS);
    safeCall_(fullRange, 'setBackgrounds', [bgGrid]);
    safeCall_(fullRange, 'setFontColors', [fgGrid]);

    if (needsFullFormat) {
      safeCall_(sheet, 'setFrozenRows', [3]);
      safeCall_(sheet, 'setFrozenColumns', [8]);
      safeCall_(sheet, 'setTabColor', [year === getCurrentYearInTz_(tz) ? '#15803D' : '#0284C7']);
      const existingFilter = safeCall_(sheet, 'getFilter', []);
      if (existingFilter) {
        const filterRange = safeCall_(existingFilter, 'getRange', []);
        if (!filterRange || safeCall_(filterRange, 'getRow', []) !== 3) {
          safeCall_(existingFilter, 'remove', []);
        }
      }
      if (!safeCall_(sheet, 'getFilter', [])) {
        safeCall_(sheet.getRange(3, 1, 1, TOTAL_COLS), 'createFilter', []);
      }

      safeCall_(fullRange, 'setVerticalAlignment', ['middle']);
      safeCall_(fullRange, 'setFontSize', [10]);
      safeCall_(fullRange, 'setBorder', [true, true, true, true, true, true, '#334155', null]);

      safeCall_(sheet, 'setRowHeight', [1, 36]);
      safeCall_(sheet, 'setRowHeight', [2, 28]);
      safeCall_(sheet, 'setRowHeight', [3, 28]);
      safeCall_(sheet.getRange(1, 1, 3, TOTAL_COLS), 'setFontWeight', ['bold']);
      safeCall_(sheet.getRange(1, 1, 1, TOTAL_COLS), 'setFontSize', [17]);
      safeCall_(sheet.getRange(1, 1, 1, TOTAL_COLS), 'setHorizontalAlignment', ['center']);

      safeCall_(sheet.getRange(1, 1, 2, TOTAL_COLS), 'breakApart', []);
      safeCall_(sheet.getRange(1, 1, 1, 8), 'mergeAcross', []);
      safeCall_(sheet.getRange(1, 1, 1, 8), 'setFontSize', [12]);
      for (let m = 0; m < 12; m += 1) {
        const sc = yearlyFeeMonthStartCol_(m);
        safeCall_(sheet.getRange(1, sc, 1, 8), 'mergeAcross', []);
      }

      const idWidths = [74, 82, 180, 44, 180, 82, 62, 72];
      idWidths.forEach(function (w, idx) { safeCall_(sheet, 'setColumnWidth', [idx + 1, w]); });
      for (let m = 0; m < 12; m += 1) {
        const sc = yearlyFeeMonthStartCol_(m);
        const mWidths = [74, 74, 80, 74, 76, 94, 90, 132];
        mWidths.forEach(function (w, off) { safeCall_(sheet, 'setColumnWidth', [sc + off, w]); });
        if (m < 11) safeCall_(sheet, 'setColumnWidth', [sc + 8, 10]);
        safeCall_(sheet.getRange(2, sc, grid.length - 1, 5), 'setNumberFormat', ['#,##0']);
      }
      if (sortedStudents.length > 0) {
        safeCall_(sheet.getRange(4, 2, sortedStudents.length, 1), 'setNumberFormat', ['@']);
        safeCall_(sheet.getRange(4, 6, sortedStudents.length, 1), 'setNumberFormat', ['@']);
        safeCall_(sheet.getRange(4, 1, sortedStudents.length, 1), 'setFontWeight', ['bold']);
        safeCall_(sheet.getRange(4, 4, sortedStudents.length, 1), 'setFontWeight', ['bold']);
        safeCall_(sheet.getRange(4, 4, sortedStudents.length, 1), 'setHorizontalAlignment', ['center']);
      }
    } else if (grid.length > existingLastRow && sortedStudents.length > 0) {
      const addedStart = Math.max(4, existingLastRow + 1);
      const addedCount = grid.length - addedStart + 1;
      if (addedCount > 0) {
        const addedRange = sheet.getRange(addedStart, 1, addedCount, TOTAL_COLS);
        safeCall_(addedRange, 'setVerticalAlignment', ['middle']);
        safeCall_(addedRange, 'setFontSize', [10]);
        safeCall_(addedRange, 'setBorder', [true, true, true, true, true, true, '#334155', null]);
        safeCall_(sheet.getRange(addedStart, 2, addedCount, 1), 'setNumberFormat', ['@']);
        safeCall_(sheet.getRange(addedStart, 6, addedCount, 1), 'setNumberFormat', ['@']);
        safeCall_(sheet.getRange(addedStart, 1, addedCount, 1), 'setFontWeight', ['bold']);
        safeCall_(sheet.getRange(addedStart, 4, addedCount, 1), 'setFontWeight', ['bold']);
        safeCall_(sheet.getRange(addedStart, 4, addedCount, 1), 'setHorizontalAlignment', ['center']);
      }
    }
  } catch (ignored) {}
  return tabName;
}

function syncYearlyFeeSessionBanners_(tz, settingsObj) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) return [];
  const timeZone = tz || getSheetTimeZone_();
  const sObj = settingsObj || settingsMap();
  const years = getTargetFeeSheetYears_(timeZone);
  years.forEach(function (yr) {
    const tabName = feeRegisterTabName_(yr);
    const sheet = ss.getSheetByName(tabName);
    if (!sheet || sheet.getLastRow() < 4 || sheet.getLastColumn() < 115 || String(sheet.getRange(3, 1).getValue() || '').trim() !== 'Status') {
      syncYearlyFeeSheet_(yr);
      return;
    }
    const sessionSpanText = formatRegisterSessionLabel_(yr, sObj, timeZone);
    sheet.getRange(1, 1).setValue('AMS MODEL SCHOOL — ' + tabName.toUpperCase() + ' (SESSION ' + sessionSpanText + ')');
    sheet.getRange(2, 3).setValue('SESSION ' + sessionSpanText + ' · MONTHLY TOTALS');
  });
  return years;
}

function syncYearlyFeeMonthBlock_(yearArg, monthIndex, billRows, tz) {
  const year = Number(yearArg);
  if (!Number.isFinite(year) || year < 2024 || monthIndex < 0 || monthIndex > 11 || !billRows || !billRows.length) return false;
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) return false;
  const tabName = feeRegisterTabName_(year);
  const sheet = ss.getSheetByName(tabName);
  if (!sheet || sheet.getLastRow() < 4 || sheet.getLastColumn() < 115 || String(sheet.getRange(3, 1).getValue() || '').trim() !== 'Status') {
    return false;
  }
  const lastRow = sheet.getLastRow();
  const idColVals = sheet.getRange(4, 2, lastRow - 3, 1).getValues();
  const rowBySid = new Map();
  for (let i = 0; i < idColVals.length; i += 1) {
    const sid = String(idColVals[i][0] || '').trim();
    if (sid && !rowBySid.has(sid)) rowBySid.set(sid, i);
  }
  const billBySid = new Map();
  for (let i = 0; i < billRows.length; i += 1) {
    const b = billRows[i];
    const sid = String(b.Student_ID || b.studentId || '').trim();
    if (!sid) continue;
    if (!rowBySid.has(sid)) return false;
    billBySid.set(sid, b);
  }

  const startCol = yearlyFeeMonthStartCol_(monthIndex);
  const monthRange = sheet.getRange(4, startCol, lastRow - 3, 8);
  const monthVals = monthRange.getValues();
  const balColRange = sheet.getRange(4, startCol + 4, lastRow - 3, 1);
  const balBgs = [];
  const balFgs = [];
  for (let r = 0; r < monthVals.length; r += 1) {
    const sid = String(idColVals[r][0] || '').trim();
    const b = billBySid.get(sid);
    if (b) {
      const tuple = computeYearlyMonthTuple_(b, null);
      monthVals[r] = tuple;
    }
    const curBal = monthVals[r][4];
    const balNum = Number(curBal || 0);
    balBgs.push([curBal === '' ? '#F8FAFC' : (balNum > 0 ? '#FECACA' : '#DCFCE7')]);
    balFgs.push([balNum > 0 ? '#991B1B' : '#166534']);
  }
  monthRange.setValues(monthVals);
  safeCall_(balColRange, 'setBackgrounds', [balBgs]);
  safeCall_(balColRange, 'setFontColors', [balFgs]);

  if (monthIndex === 11) {
    const nextSheet = ss.getSheetByName(feeRegisterTabName_(year + 1));
    if (nextSheet && nextSheet.getLastRow() >= 4 && nextSheet.getLastColumn() >= 115) {
      const nextIdVals = nextSheet.getRange(4, 2, nextSheet.getLastRow() - 3, 1).getValues();
      const janStart = yearlyFeeMonthStartCol_(0);
      const janRange = nextSheet.getRange(4, janStart, nextSheet.getLastRow() - 3, 8);
      const janVals = janRange.getValues();
      let janDirty = false;
      for (let nr = 0; nr < janVals.length; nr += 1) {
        const nsid = String(nextIdVals[nr][0] || '').trim();
        const decBill = billBySid.get(nsid);
        if (decBill && (janVals[nr][1] === '' || janVals[nr][1] === null || janVals[nr][1] === undefined)) {
          janVals[nr] = computeYearlyMonthTuple_(null, null, Number(decBill.Remaining ?? decBill.remaining ?? 0) || 0);
          janDirty = true;
        }
      }
      if (janDirty) janRange.setValues(janVals);
    }
  }
  return true;
}

function syncAllTargetFeeSheets_(preloaded, options) {
  const tz = (preloaded && preloaded.tz) || getSheetTimeZone_();
  const data = preloaded || buildYearlyPreloadedData_(tz, { includeFeeData: true, includeMarksData: false });
  const extraYears = [];
  data.bills.forEach(function (b) {
    const p = parseMonthYearPair_(b.Month_Year, tz);
    if (p) extraYears.push(p.year);
  });
  data.payments.forEach(function (pRow) {
    const p = parseMonthYearPair_(pRow.Month_Year, tz);
    if (p) extraYears.push(p.year);
  });
  const years = getTargetFeeSheetYears_(tz, extraYears);
  years.forEach(function (yr) { syncYearlyFeeSheet_(yr, data, options); });
  return years;
}

function resolveResultGrade_(percentage, gradeBands) {
  const list = (Array.isArray(gradeBands) && gradeBands.length
    ? gradeBands
    : [{ grade: 'A+', minimum: 80 }, { grade: 'A', minimum: 70 }, { grade: 'B', minimum: 60 }, { grade: 'C', minimum: 50 }, { grade: 'D', minimum: 40 }, { grade: 'F', minimum: 0 }]
  ).slice().sort(function (a, b) { return Number(b.minimum || 0) - Number(a.minimum || 0); });
  for (let i = 0; i < list.length; i += 1) {
    if (percentage >= Number(list[i].minimum || 0)) return String(list[i].grade || 'F');
  }
  return list.length ? String(list[list.length - 1].grade || 'F') : 'F';
}

function formatTermBannerLabel_(termName) {
  const raw = String(termName || '').trim();
  if (!raw) return 'TERM';
  const upper = raw.toUpperCase();
  return /TERM$/i.test(upper) ? upper : (upper + ' TERM');
}

function extractMarksYear_(sessionVal, fallbackYear) {
  const raw = String(sessionVal || '').trim();
  const match = raw.match(/(20\d{2})/);
  if (match) return Number(match[1]);
  const fb = Number(fallbackYear);
  return Number.isFinite(fb) ? fb : new Date().getFullYear();
}

function getTargetMarksSheetYears_(tz, extraYears) {
  const baseYears = getTargetFeeSheetYears_(tz, []);
  const yearSet = new Set(baseYears);
  if (Array.isArray(extraYears)) {
    extraYears.forEach(function (y) {
      const n = Number(y);
      if (Number.isFinite(n) && n >= 2024 && n <= 2099) yearSet.add(n);
    });
  }
  return Array.from(yearSet).sort(function (a, b) { return a - b; });
}

function computeMarksMetricsForSet_(marksSubset, terms, sortedStudents, subjectsByClass, classAcademicYears, defaultSession, oralByClass, overallPassPercent, subjectPassPercent, parsedGrades, failedStudentsGetPosition, absentRule, tz) {
  const marksByStudentTerm = new Map();
  const marksByStudentTermSpan = new Map();
  const marksByStudentTermYear = new Map();
  const sessionsByTermClass = new Map();
  marksSubset.forEach(function (m) {
    const sid = String(m.Student_ID || '').trim();
    const termLower = String(m.Term_Type || '').trim().toLowerCase();
    const sess = normalizeSessionLabel_(m.Session || defaultSession, tz);
    const sessYr = extractMarksYear_(sess);
    const sessSpan = canonicalSessionSpan_(sess, sessYr);
    const clsLower = String(m.Class || '').trim().toLowerCase();
    if (!sid || !termLower) return;
    const k = sid + '|' + termLower + '|' + sess.toLowerCase();
    if (!marksByStudentTerm.has(k)) marksByStudentTerm.set(k, []);
    marksByStudentTerm.get(k).push(m);
    const sk = sid + '|' + termLower + '|span:' + sessSpan;
    if (!marksByStudentTermSpan.has(sk)) marksByStudentTermSpan.set(sk, []);
    marksByStudentTermSpan.get(sk).push(m);
    if (Number.isFinite(sessYr)) {
      const yk = sid + '|' + termLower + '|yr:' + sessYr;
      if (!marksByStudentTermYear.has(yk)) marksByStudentTermYear.set(yk, []);
      marksByStudentTermYear.get(yk).push(m);
    }
    const tck = termLower + '|' + clsLower;
    if (!sessionsByTermClass.has(tck) || sess > sessionsByTermClass.get(tck)) {
      sessionsByTermClass.set(tck, sess);
    }
  });

  const computedTermMetrics = new Map();
  const studentsByClass = {};
  sortedStudents.forEach(function (stu) {
    const cls = String(stu.Class || '').trim();
    if (!studentsByClass[cls]) studentsByClass[cls] = [];
    studentsByClass[cls].push(stu);
  });

  const subjectsByClassLower = {};
  Object.keys(subjectsByClass || {}).forEach(function (clsKey) {
    subjectsByClassLower[String(clsKey || '').trim().toLowerCase()] = subjectsByClass[clsKey];
  });

  const classHasPositiveOral = {};
  marksSubset.forEach(function (m) {
    const clsLower = String(m.Class || '').trim().toLowerCase();
    if (Number(m.Oral || 0) > 0) classHasPositiveOral[clsLower] = true;
  });

  terms.forEach(function (termName, termIdx) {
    const termLower = termName.toLowerCase();
    Object.keys(studentsByClass).forEach(function (cls) {
      const clsStudents = studentsByClass[cls];
      const clsLower = String(cls || '').trim().toLowerCase();
      const configuredSubs = subjectsByClass[cls] || subjectsByClassLower[clsLower];
      const classSubs = (configuredSubs && configuredSubs.length) ? configuredSubs : DEFAULT_SUBJECTS;
      const explicitOral = lookupClassFlag_(oralByClass, cls);
      const useOralForClass = explicitOral.hasExplicit
        ? explicitOral.value
        : Boolean(classHasPositiveOral[clsLower]);
      const classHasPositiveSubOral = classSubs.some(function (item) { return Number(item.maxOral || 0) > 0; });
      const classSubSet = new Set();
      const classSubMaxMap = {};
      classSubs.forEach(function (sCfg) {
        const subKey = String(sCfg.subject || '').trim().toLowerCase();
        if (!subKey) return;
        classSubSet.add(subKey);
        const rawSubOral = Number(sCfg.maxOral || 0);
        const effectiveOral = useOralForClass ? (rawSubOral > 0 ? rawSubOral : (classHasPositiveSubOral ? 0 : 50)) : 0;
        const maxWritten = (sCfg.maxWritten !== undefined && sCfg.maxWritten !== '' && sCfg.maxWritten !== null) ? Number(sCfg.maxWritten) : 100;
        classSubMaxMap[subKey] = maxWritten + effectiveOral;
      });
      let classYearCfg = '';
      if (classAcademicYears && typeof classAcademicYears === 'object') {
        const cyKey = Object.keys(classAcademicYears).find(function (k) { return String(k || '').trim().toLowerCase() === clsLower; });
        if (cyKey) classYearCfg = classAcademicYears[cyKey];
      }
      const targetSession = normalizeSessionLabel_(classYearCfg || sessionsByTermClass.get(termLower + '|' + clsLower) || defaultSession, tz);
      const targetYear = extractMarksYear_(targetSession);
      const targetSpan = canonicalSessionSpan_(targetSession, targetYear);

      const classEntries = [];
      clsStudents.forEach(function (stu) {
        const sid = String(stu.Student_ID || '').trim();
        let stuMarks = marksByStudentTerm.get(sid + '|' + termLower + '|' + targetSession.toLowerCase()) || [];
        if (!stuMarks.length && targetSpan) {
          stuMarks = marksByStudentTermSpan.get(sid + '|' + termLower + '|span:' + targetSpan) || [];
        }
        if (!stuMarks.length && Number.isFinite(targetYear)) {
          stuMarks = marksByStudentTermYear.get(sid + '|' + termLower + '|yr:' + targetYear) || [];
        }
        if (!stuMarks.length) {
          const fallbackSess = sessionsByTermClass.get(termLower + '|' + clsLower);
          if (fallbackSess) stuMarks = marksByStudentTerm.get(sid + '|' + termLower + '|' + fallbackSess.toLowerCase()) || [];
        }
        if (!stuMarks.length) return;

        const subValues = {};
        let hasAbsent = false;
        let hasSubjectFail = false;
        let allAbsent = true;
        let totalObtained = 0;
        let totalMax = 0;

        stuMarks.forEach(function (mRow) {
          const subKey = String(mRow.Subject || '').trim().toLowerCase();
          if (!subKey || !classSubSet.has(subKey)) return;
          const isAb = mRow.Absent === true || String(mRow.Absent).toLowerCase() === 'true' || mRow.Whole_Term_Absent === true || String(mRow.Whole_Term_Absent).toLowerCase() === 'true';
          if (isAb) hasAbsent = true;
          else allAbsent = false;

          const defaultSubMax = useOralForClass ? 150 : 100;
          const maxSub = classSubMaxMap[subKey] !== undefined ? classSubMaxMap[subKey] : defaultSubMax;
          const writtenVal = Number(mRow.Written || 0) || 0;
          const oralVal = useOralForClass ? (Number(mRow.Oral || 0) || 0) : 0;
          const obtained = isAb ? 0 : (writtenVal + oralVal);
          const passMarks = Math.floor(maxSub * (subjectPassPercent / 100));
          const subFailed = isAb || obtained < passMarks;
          if (subFailed) hasSubjectFail = true;

          subValues[subKey] = isAb ? { display: 'AB', failed: true, absent: true } : { display: obtained, failed: subFailed, absent: false };
          if (!(isAb && absentRule === 'excluded')) {
            totalObtained += obtained;
            totalMax += maxSub;
          }
        });

        const pct = totalMax > 0 ? Math.round((totalObtained / totalMax) * 1000) / 10 : 0;
        const isPassed = !allAbsent && !hasAbsent && !hasSubjectFail && pct >= overallPassPercent;
        const statusLabel = isPassed ? 'PASS' : (allAbsent ? 'ABSENT' : 'FAIL');
        const grade = resolveResultGrade_(pct, parsedGrades);

        classEntries.push({
          sid: sid,
          subValues: subValues,
          totalObtained: totalObtained,
          totalMax: totalMax,
          pct: pct,
          grade: grade,
          isPassed: isPassed,
          isAllAbsent: allAbsent,
          statusLabel: statusLabel,
          position: '-',
        });
      });

      const passing = classEntries.filter(function (e) { return e.isPassed; })
        .sort(function (a, b) { return b.totalObtained - a.totalObtained || b.pct - a.pct; });
      let prevScoreKey = null;
      let rank = 0;
      passing.forEach(function (e) {
        const scoreKey = String(e.totalObtained) + '|' + Number(e.pct || 0).toFixed(2);
        if (scoreKey !== prevScoreKey) {
          rank += 1;
          prevScoreKey = scoreKey;
        }
        e.position = rank;
      });

      if (failedStudentsGetPosition) {
        const failing = classEntries.filter(function (e) { return !e.isPassed; }).sort(function (a, b) {
          if (a.isAllAbsent && !b.isAllAbsent) return 1;
          if (!a.isAllAbsent && b.isAllAbsent) return -1;
          return b.totalObtained - a.totalObtained || b.pct - a.pct;
        });
        let failRank = rank;
        let prevFailScoreKey = null;
        failing.forEach(function (e) {
          const failKey = String(e.totalObtained) + '|' + Number(e.pct || 0).toFixed(2);
          if (failKey !== prevFailScoreKey) {
            failRank += 1;
            prevFailScoreKey = failKey;
          }
          e.position = failRank;
        });
      }

      classEntries.forEach(function (e) {
        computedTermMetrics.set(e.sid + '|' + termIdx, e);
      });
    });
  });

  const annualBySid = new Map();
  sortedStudents.forEach(function (stu) {
    const sid = String(stu.Student_ID || '').trim();
    if (!sid) return;
    const termEntries = [];
    terms.forEach(function (_termName, tIdx) {
      const entry = computedTermMetrics.get(sid + '|' + tIdx);
      if (entry) termEntries.push(entry);
    });
    if (!termEntries.length) return;
    let annObt = 0;
    let annMax = 0;
    let allPassed = true;
    let allAbsent = true;
    termEntries.forEach(function (e) {
      annObt += Number(e.totalObtained || 0);
      annMax += Number(e.totalMax || 0);
      if (!e.isPassed) allPassed = false;
      if (!e.isAllAbsent) allAbsent = false;
    });
    const annPct = annMax > 0 ? Math.round((annObt / annMax) * 1000) / 10 : 0;
    const annGrade = resolveResultGrade_(annPct, parsedGrades);
    const annPassed = allPassed && annPct >= overallPassPercent;
    const annStatus = annPassed ? 'PASS' : (allAbsent ? 'ABSENT' : 'FAIL');
    annualBySid.set(sid, {
      totalObtained: annObt,
      totalMax: annMax,
      pct: annPct,
      grade: annGrade,
      statusLabel: annStatus,
    });
  });

  return { computedTermMetrics: computedTermMetrics, annualBySid: annualBySid };
}

function buildResultRegisterTailRow_(stu, terms, orderedUniqueSubjects, subjectsByClass, computedTermMetrics, annualBySid, prevAnn, stripe) {
  const sid = String(stu.Student_ID || '').trim();
  const clsName = String(stu.Class || '').trim();
  const classSubsForStu = (subjectsByClass[clsName] && subjectsByClass[clsName].length) ? subjectsByClass[clsName] : DEFAULT_SUBJECTS;
  const classSubSetForStu = new Set(classSubsForStu.map(function (s) { return String(s.subject || '').trim().toLowerCase(); }));

  const termCells = [];
  const termBgs = [];
  const termFgs = [];

  terms.forEach(function (_termName, tIdx) {
    const res = computedTermMetrics.get(sid + '|' + tIdx);
    if (!res) {
      orderedUniqueSubjects.forEach(function (subName) {
        if (!classSubSetForStu.has(subName.toLowerCase())) {
          termCells.push('N/A');
          termBgs.push('#E2E8F0');
          termFgs.push('#64748B');
        } else {
          termCells.push('');
          termBgs.push(stripe ? '#FFFFFF' : '#F8FAFC');
          termFgs.push('#0F172A');
        }
      });
      for (let i = 0; i < 6; i += 1) {
        termCells.push('');
        termBgs.push(stripe ? '#FFFFFF' : '#F8FAFC');
        termFgs.push('#0F172A');
      }
    } else {
      orderedUniqueSubjects.forEach(function (subName) {
        if (!classSubSetForStu.has(subName.toLowerCase())) {
          termCells.push('N/A');
          termBgs.push('#E2E8F0');
          termFgs.push('#64748B');
          return;
        }
        const subInfo = res.subValues[subName.toLowerCase()];
        if (!subInfo) {
          termCells.push('');
          termBgs.push('#F8FAFC');
          termFgs.push('#64748B');
        } else if (subInfo.absent) {
          termCells.push('AB');
          termBgs.push('#FEF3C7');
          termFgs.push('#92400E');
        } else {
          termCells.push(subInfo.display);
          termBgs.push(subInfo.failed ? '#FEE2E2' : (stripe ? '#F8FAFC' : '#FFFFFF'));
          termFgs.push(subInfo.failed ? '#991B1B' : '#0F172A');
        }
      });
      termCells.push(res.totalObtained, res.totalMax, res.pct, res.grade, res.position, res.statusLabel);
      const statusCellBg = res.statusLabel === 'PASS' ? '#DCFCE7' : (res.statusLabel === 'ABSENT' ? '#FEF3C7' : '#FECACA');
      const statusCellFg = res.statusLabel === 'PASS' ? '#166534' : (res.statusLabel === 'ABSENT' ? '#92400E' : '#991B1B');
      termBgs.push('#DBEAFE', '#F1F5F9', '#FEF9C3', '#E0E7FF', '#F3E8FF', statusCellBg);
      termFgs.push('#1E40AF', '#334155', '#854D0E', '#3730A3', '#6B21A8', statusCellFg);
    }

    termCells.push('');
    termBgs.push('#000000');
    termFgs.push('#000000');
  });

  const curAnn = annualBySid.get(sid);
  const annualTailCells = [];
  const annualTailBgs = [];
  const annualTailFgs = [];
  if (!curAnn) {
    for (let k = 0; k < 5; k += 1) {
      annualTailCells.push('');
      annualTailBgs.push(stripe ? '#FFFFFF' : '#F8FAFC');
      annualTailFgs.push('#0F172A');
    }
  } else {
    annualTailCells.push(curAnn.totalObtained, curAnn.totalMax, curAnn.pct, curAnn.grade, curAnn.statusLabel);
    const annStatusBg = curAnn.statusLabel === 'PASS' ? '#DCFCE7' : (curAnn.statusLabel === 'ABSENT' ? '#FEF3C7' : '#FECACA');
    const annStatusFg = curAnn.statusLabel === 'PASS' ? '#166534' : (curAnn.statusLabel === 'ABSENT' ? '#92400E' : '#991B1B');
    annualTailBgs.push('#DBEAFE', '#F1F5F9', '#FEF9C3', '#E0E7FF', annStatusBg);
    annualTailFgs.push('#1E40AF', '#334155', '#854D0E', '#3730A3', annStatusFg);
  }

  return {
    termCells: termCells,
    termBgs: termBgs,
    termFgs: termFgs,
    prevCell: prevAnn ? prevAnn.pct : '',
    prevBg: prevAnn ? '#ECFEFF' : (stripe ? '#FFFFFF' : '#F8FAFC'),
    prevFg: prevAnn ? '#155E75' : '#64748B',
    annualTailCells: annualTailCells,
    annualTailBgs: annualTailBgs,
    annualTailFgs: annualTailFgs,
  };
}

function buildSubjectsLookup_(subjectsRows, allMarksRows, students, classOrderMap) {
  const subjectsByClass = {};
  const orderedUniqueSubjects = [];
  const seenSubLower = new Set();
  const addOrderedSubject = function (subName) {
    const s = String(subName || '').trim();
    if (!s) return;
    const lower = s.toLowerCase();
    if (!seenSubLower.has(lower)) {
      seenSubLower.add(lower);
      orderedUniqueSubjects.push(s);
    }
  };

  const sortedSubRows = subjectsRows.slice().sort(function (a, b) {
    const ca = classOrderMap[String(a.Class || '')] !== undefined ? classOrderMap[String(a.Class || '')] : 999;
    const cb = classOrderMap[String(b.Class || '')] !== undefined ? classOrderMap[String(b.Class || '')] : 999;
    if (ca !== cb) return ca - cb;
    return (Number(a.Order || 999)) - (Number(b.Order || 999));
  });

  sortedSubRows.forEach(function (row) {
    const cls = String(row.Class || '').trim();
    const sub = String(row.Subject || '').trim();
    if (!cls || !sub) return;
    if (!subjectsByClass[cls]) subjectsByClass[cls] = [];
    subjectsByClass[cls].push({
      subject: sub,
      maxWritten: (row.Max_Written !== undefined && row.Max_Written !== '' && row.Max_Written !== null) ? Number(row.Max_Written) : 100,
      maxOral: (row.Max_Oral !== undefined && row.Max_Oral !== '' && row.Max_Oral !== null) ? Number(row.Max_Oral) : 0,
    });
    addOrderedSubject(sub);
  });
  const usesDefaultSubjects = students.some(function (stu) {
    const cls = String(stu.Class || '').trim();
    return cls && !(subjectsByClass[cls] && subjectsByClass[cls].length);
  });
  allMarksRows.forEach(function (m) { addOrderedSubject(m.Subject); });
  if (!orderedUniqueSubjects.length || usesDefaultSubjects) {
    DEFAULT_SUBJECTS.forEach(function (s) { addOrderedSubject(s.subject); });
  }
  return { subjectsByClass: subjectsByClass, orderedUniqueSubjects: orderedUniqueSubjects };
}

function syncYearlyMarksSheet_(yearArg, preloaded, customTabName, options) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss) return null;
    const tz = (preloaded && preloaded.tz) || getSheetTimeZone_();
    const data = preloaded || buildYearlyPreloadedData_(tz, { includeFeeData: false, includeMarksData: true });

    const settingsObj = data.settings || {};
    const curYr = getCurrentYearInTz_(tz);
    const defaultSessionFallback = normalizeSessionLabel_(settingsObj.sessionLabel || settingsObj.session || curYr, tz);
    const fallbackYrNum = extractMarksYear_(defaultSessionFallback, curYr);
    const parsedYearArg = (yearArg !== null && yearArg !== undefined && yearArg !== '') ? Number(yearArg) : null;
    const targetYear = (parsedYearArg !== null && Number.isFinite(parsedYearArg) && parsedYearArg >= 2024) ? parsedYearArg : fallbackYrNum;
    const tabName = customTabName || resultRegisterTabName_(targetYear);
    let sheet = ss.getSheetByName(tabName);
    let isNewSheet = false;
    if (!sheet && !customTabName) {
      const legacyMarks = ss.getSheetByName('Marks ' + targetYear);
      if (legacyMarks) {
        safeCall_(legacyMarks, 'setName', [tabName]);
        sheet = legacyMarks;
      }
    }
    if (!sheet) {
      sheet = ss.insertSheet(tabName);
      isNewSheet = true;
    }

    const parsedTerms = parseJsonSetting(settingsObj.termNames, ['1st', '2nd', 'Final']);
    const terms = [];
    (Array.isArray(parsedTerms) && parsedTerms.length ? parsedTerms : ['1st', '2nd', 'Final']).forEach(function (t) {
      const clean = String(t || '').trim();
      if (clean && terms.indexOf(clean) < 0) terms.push(clean);
    });

    const allMarksRows = Array.isArray(data.marks) ? data.marks : records(sheetFor('Marks'));
    const subjectsRows = Array.isArray(data.subjectsConfig) ? data.subjectsConfig : records(sheetFor('Subjects_Config'));
    const defaultSession = normalizeSessionLabel_(settingsObj.sessionLabel || settingsObj.session || curYr, tz);
    const fallbackYear = extractMarksYear_(defaultSession, curYr);

    const marksRows = targetYear !== null
      ? allMarksRows.filter(function (m) { return extractMarksYear_(normalizeSessionLabel_(m.Session, tz) || defaultSession, fallbackYear) === targetYear; })
      : allMarksRows;

    marksRows.forEach(function (m) {
      const t = String(m.Term_Type || '').trim();
      if (t && !terms.some(function (x) { return x.toLowerCase() === t.toLowerCase(); })) {
        terms.push(t);
      }
    });

    const classOrderMap = {};
    data.classOrderList.forEach(function (c, idx) { classOrderMap[c] = idx; });

    const subLookup = buildSubjectsLookup_(subjectsRows, allMarksRows, data.students, classOrderMap);
    const subjectsByClass = subLookup.subjectsByClass;
    const orderedUniqueSubjects = subLookup.orderedUniqueSubjects;

    const parsedGrades = parseJsonSetting(settingsObj.grades || settingsObj.Grade_Bands, null);
    const overallPassPercent = Number(settingsObj.overallPassPercentage ?? settingsObj.passPercentage ?? 33);
    const subjectPassPercent = Number(settingsObj.defaultSubjectPassPercent ?? settingsObj.subjectPassPercentage ?? 33);
    const failedStudentsGetPosition = String(settingsObj.failedStudentsGetPosition) === 'true';
    const absentRule = String(settingsObj.absentRule || 'zero');
    const oralByClass = parseJsonSetting(settingsObj.oralMarksEnabledByClass, {});
    const classAcademicYears = parseJsonSetting(settingsObj.classAcademicYears, {});

    const sortedStudents = data.students.slice().sort(function (a, b) {
      const sa = String(a.Status || 'Active') === 'Active' ? 0 : 1;
      const sb = String(b.Status || 'Active') === 'Active' ? 0 : 1;
      if (sa !== sb) return sa - sb;
      const ca = classOrderMap[String(a.Class || '')] !== undefined ? classOrderMap[String(a.Class || '')] : 999;
      const cb = classOrderMap[String(b.Class || '')] !== undefined ? classOrderMap[String(b.Class || '')] : 999;
      if (ca !== cb) return ca - cb;
      const ra = Number(a.Roll_No) || 999999;
      const rb = Number(b.Roll_No) || 999999;
      if (ra !== rb) return ra - rb;
      return String(a.Student_ID || '').localeCompare(String(b.Student_ID || ''), undefined, { numeric: true });
    });

    const effectiveDefaultSession = targetYear !== null ? (targetYear + '-' + String(targetYear + 1).slice(-2)) : defaultSession;
    const effectiveClassYears = {};
    Object.keys(classAcademicYears || {}).forEach(function (cls) {
      if (targetYear === null || extractMarksYear_(classAcademicYears[cls], fallbackYear) === targetYear) {
        effectiveClassYears[cls] = classAcademicYears[cls];
      }
    });

    const metrics = computeMarksMetricsForSet_(
      marksRows,
      terms,
      sortedStudents,
      subjectsByClass,
      effectiveClassYears,
      effectiveDefaultSession,
      oralByClass,
      overallPassPercent,
      subjectPassPercent,
      parsedGrades,
      failedStudentsGetPosition,
      absentRule,
      tz
    );
    const computedTermMetrics = metrics.computedTermMetrics;
    const annualBySid = metrics.annualBySid;

    const prevRefYear = (targetYear !== null ? targetYear : fallbackYear) - 1;
    const prevMarksRows = allMarksRows.filter(function (m) {
      return extractMarksYear_(normalizeSessionLabel_(m.Session, tz) || defaultSession, fallbackYear) === prevRefYear;
    });
    const prevMetrics = prevMarksRows.length
      ? computeMarksMetricsForSet_(
        prevMarksRows,
        terms,
        sortedStudents,
        subjectsByClass,
        {},
        prevRefYear + '-' + String(prevRefYear + 1).slice(-2),
        oralByClass,
        overallPassPercent,
        subjectPassPercent,
        parsedGrades,
        failedStudentsGetPosition,
        absentRule,
        tz
      )
      : { annualBySid: new Map() };
    const prevAnnualBySid = prevMetrics.annualBySid;

    const termSpan = orderedUniqueSubjects.length + 6;
    const annualSpan = 6;
    const TOTAL_COLS = 8 + terms.length * (termSpan + 1) + annualSpan;
    const termStartCol = function (tIdx) {
      return 9 + tIdx * (termSpan + 1);
    };
    const annualStartCol = 9 + terms.length * (termSpan + 1);

    const sessionSpanText = formatRegisterSessionLabel_(targetYear !== null ? targetYear : fallbackYrNum, settingsObj, tz);
    const baseHeaders = ['Status', 'Reg. No.', 'Student Name', 'Sex', "Father's Name", 'Family ID', 'Roll No.', 'Class'];
    const bannerTitle = targetYear !== null
      ? ('AMS MODEL SCHOOL — RESULT REGISTER ' + targetYear + ' (SESSION ' + sessionSpanText + ')')
      : ('AMS MODEL SCHOOL — RESULT REGISTER (SESSION ' + sessionSpanText + ')');
    const row1 = [bannerTitle, '', '', '', '', '', '', ''];
    const lastDataRow = Math.max(4, 3 + sortedStudents.length);
    const activeCount = sortedStudents.filter(function (s) { return String(s.Status || 'Active') === 'Active'; }).length;
    const row2 = [
      sortedStudents.length ? 'Active: ' + activeCount : 'Active: 0',
      sortedStudents.length ? '=COUNTA(B4:B' + lastDataRow + ')' : 0,
      'SESSION ' + sessionSpanText + ' · TERM AVERAGES & PASS COUNT',
      '', '', '', '', '',
    ];
    const row3 = baseHeaders.slice();

    terms.forEach(function (termName, tIdx) {
      const sc = termStartCol(tIdx);
      const tLabels = orderedUniqueSubjects.concat(['Obt.', 'Max', '%', 'Grade', 'Pos', 'Result']);
      tLabels.forEach(function (lbl) {
        row3.push(lbl);
      });
      row1.push(formatTermBannerLabel_(termName));
      for (let i = 1; i < tLabels.length; i += 1) row1.push('');

      for (let i = 0; i < orderedUniqueSubjects.length + 3; i += 1) {
        const colLet = getColLetter_(sc + i);
        row2.push(sortedStudents.length ? '=IFERROR(ROUND(AVERAGE(' + colLet + '4:' + colLet + lastDataRow + '),1),0)' : 0);
      }
      const resLet = getColLetter_(sc + orderedUniqueSubjects.length + 5);
      row2.push('AVG', 'PASS:', sortedStudents.length ? '=COUNTIF(' + resLet + '4:' + resLet + lastDataRow + ',"PASS")' : 0);

      row1.push('');
      row2.push('');
      row3.push('');
    });

    const annualLabels = ['Prev Yr %', 'Annual Obt.', 'Annual Max', 'Annual %', 'Annual Grade', 'Annual Status'];
    annualLabels.forEach(function (lbl) {
      row3.push(lbl);
    });
    row1.push('ANNUAL LINK (' + sessionSpanText + ')');
    for (let a = 1; a < annualSpan; a += 1) row1.push('');
    for (let j = 0; j < 4; j += 1) {
      const annColLet = getColLetter_(annualStartCol + j);
      row2.push(sortedStudents.length ? '=IFERROR(ROUND(AVERAGE(' + annColLet + '4:' + annColLet + lastDataRow + '),1),0)' : 0);
    }
    const annStatusLet = getColLetter_(annualStartCol + 5);
    row2.push('PASS:', sortedStudents.length ? '=COUNTIF(' + annStatusLet + '4:' + annStatusLet + lastDataRow + ',"PASS")' : 0);

    const isDividerCol = function (zeroColIdx) {
      if (zeroColIdx < 8 || zeroColIdx >= annualStartCol - 1) return false;
      const offset = zeroColIdx - 8;
      return offset % (termSpan + 1) === termSpan;
    };

    const grid = [row1, row2, row3];
    const row1Bg = [];
    const row2Bg = [];
    const row3Bg = [];
    const row1Fg = [];
    const row2Fg = [];
    const row3Fg = [];
    for (let c = 0; c < TOTAL_COLS; c += 1) {
      const isDiv = isDividerCol(c);
      row1Bg.push('#000000');
      row2Bg.push(isDiv ? '#000000' : '#991B1B');
      row3Bg.push(isDiv ? '#000000' : '#0F172A');
      row1Fg.push('#FFFFFF');
      row2Fg.push('#FFFFFF');
      row3Fg.push('#FFFFFF');
    }
    const bgGrid = [row1Bg, row2Bg, row3Bg];
    const fgGrid = [row1Fg, row2Fg, row3Fg];

    sortedStudents.forEach(function (stu, idx) {
      const sid = String(stu.Student_ID || '').trim();
      const status = String(stu.Status || 'Active');
      const rawSex = String(stu.Sex || '').trim();
      const shortSex = /^f/i.test(rawSex) ? 'F' : (/^m/i.test(rawSex) ? 'M' : rawSex);
      const stripe = idx % 2 === 0;
      const identityBg = stripe ? '#FEF3C7' : '#FFFBEB';
      const statusBg = status === 'Active' ? '#16A34A' : (status === 'Passed Out' ? '#D97706' : '#DC2626');
      const sexBg = shortSex === 'M' ? '#1D4ED8' : (shortSex === 'F' ? '#DC2626' : identityBg);
      const sexFg = (shortSex === 'M' || shortSex === 'F') ? '#FFFFFF' : '#0F172A';

      const tail = buildResultRegisterTailRow_(
        stu,
        terms,
        orderedUniqueSubjects,
        subjectsByClass,
        computedTermMetrics,
        annualBySid,
        prevAnnualBySid.get(sid),
        stripe
      );

      const dataRow = [
        status,
        sid,
        stu.Name || '',
        shortSex,
        stu.Father_Name || '',
        String(stu.Family_ID || ''),
        String(stu.Roll_No || ''),
        String(stu.Class || ''),
      ].concat(tail.termCells, [tail.prevCell], tail.annualTailCells);

      const rowBg = [statusBg, identityBg, identityBg, sexBg, identityBg, identityBg, identityBg, identityBg]
        .concat(tail.termBgs, [tail.prevBg], tail.annualTailBgs);
      const rowFg = ['#FFFFFF', '#0F172A', '#0F172A', sexFg, '#0F172A', '#0F172A', '#0F172A', '#0F172A']
        .concat(tail.termFgs, [tail.prevFg], tail.annualTailFgs);

      grid.push(dataRow);
      bgGrid.push(rowBg);
      fgGrid.push(rowFg);
    });

    const existingLastRow = sheet.getLastRow();
    const existingLastCol = sheet.getLastColumn();
    const existingA3 = existingLastRow >= 3 ? String(sheet.getRange(3, 1).getValue() || '').trim() : '';
    const existingRow1Ann = (existingLastRow >= 1 && existingLastCol >= annualStartCol)
      ? String(sheet.getRange(1, annualStartCol).getValue() || '').trim()
      : '';
    const needsFullFormat = Boolean(
      isNewSheet ||
      (options && options.forceFormat) ||
      existingA3 !== 'Status' ||
      existingLastCol !== TOTAL_COLS ||
      existingLastRow < 4 ||
      existingRow1Ann.indexOf('ANNUAL LINK') !== 0
    );

    if (existingLastRow > 0 && existingLastCol > TOTAL_COLS) {
      const staleColsRange = sheet.getRange(1, TOTAL_COLS + 1, existingLastRow, existingLastCol - TOTAL_COLS);
      safeCall_(staleColsRange, 'breakApart', []);
      staleColsRange.clearContent();
      safeCall_(staleColsRange, 'setBackground', ['#FFFFFF']);
    }
    if (existingLastRow > grid.length) {
      sheet.getRange(grid.length + 1, 1, existingLastRow - grid.length, Math.max(TOTAL_COLS, existingLastCol)).clearContent();
    }
    sheet.getRange(1, 1, grid.length, TOTAL_COLS).setValues(grid);

    const fullRange = sheet.getRange(1, 1, grid.length, TOTAL_COLS);
    safeCall_(fullRange, 'setBackgrounds', [bgGrid]);
    safeCall_(fullRange, 'setFontColors', [fgGrid]);

    if (needsFullFormat) {
      safeCall_(sheet, 'setFrozenRows', [3]);
      safeCall_(sheet, 'setFrozenColumns', [8]);
      safeCall_(sheet, 'setTabColor', [targetYear === null ? '#4F46E5' : (targetYear === curYr ? '#0D9488' : '#0284C7')]);
      const existingFilter = safeCall_(sheet, 'getFilter', []);
      if (existingFilter) {
        const filterRange = safeCall_(existingFilter, 'getRange', []);
        if (!filterRange || safeCall_(filterRange, 'getRow', []) !== 3) {
          safeCall_(existingFilter, 'remove', []);
        }
      }
      if (!safeCall_(sheet, 'getFilter', [])) {
        safeCall_(sheet.getRange(3, 1, 1, TOTAL_COLS), 'createFilter', []);
      }

      safeCall_(fullRange, 'setVerticalAlignment', ['middle']);
      safeCall_(fullRange, 'setFontSize', [10]);
      safeCall_(fullRange, 'setBorder', [true, true, true, true, true, true, '#334155', null]);

      safeCall_(sheet, 'setRowHeight', [1, 36]);
      safeCall_(sheet, 'setRowHeight', [2, 28]);
      safeCall_(sheet, 'setRowHeight', [3, 28]);
      safeCall_(sheet.getRange(1, 1, 3, TOTAL_COLS), 'setFontWeight', ['bold']);
      safeCall_(sheet.getRange(1, 1, 1, TOTAL_COLS), 'setFontSize', [17]);
      safeCall_(sheet.getRange(1, 1, 1, TOTAL_COLS), 'setHorizontalAlignment', ['center']);

      safeCall_(sheet.getRange(1, 1, 2, TOTAL_COLS), 'breakApart', []);
      safeCall_(sheet.getRange(1, 1, 1, 8), 'mergeAcross', []);
      safeCall_(sheet.getRange(1, 1, 1, 8), 'setFontSize', [12]);
      terms.forEach(function (_termName, tIdx) {
        const sc = termStartCol(tIdx);
        safeCall_(sheet.getRange(1, sc, 1, termSpan), 'mergeAcross', []);
      });
      safeCall_(sheet.getRange(1, annualStartCol, 1, annualSpan), 'mergeAcross', []);

      const idWidths = [74, 82, 180, 44, 180, 82, 62, 72];
      idWidths.forEach(function (w, idx) { safeCall_(sheet, 'setColumnWidth', [idx + 1, w]); });
      if (TOTAL_COLS > 8) {
        safeCall_(sheet.getRange(2, 9, grid.length - 1, TOTAL_COLS - 8), 'setHorizontalAlignment', ['center']);
      }
      terms.forEach(function (_termName, tIdx) {
        const sc = termStartCol(tIdx);
        if (orderedUniqueSubjects.length > 0) {
          if (typeof sheet.setColumnWidths === 'function') {
            safeCall_(sheet, 'setColumnWidths', [sc, orderedUniqueSubjects.length, 68]);
          } else {
            orderedUniqueSubjects.forEach(function (_s, sIdx) {
              safeCall_(sheet, 'setColumnWidth', [sc + sIdx, 68]);
            });
          }
        }
        const tailWidths = [62, 58, 56, 56, 50, 74];
        tailWidths.forEach(function (w, off) {
          safeCall_(sheet, 'setColumnWidth', [sc + orderedUniqueSubjects.length + off, w]);
        });
        safeCall_(sheet.getRange(2, sc + orderedUniqueSubjects.length + 2, grid.length - 1, 1), 'setNumberFormat', ['0.0']);
        safeCall_(sheet.getRange(1, sc + termSpan, 1, 1), 'setBackground', ['#000000']);
        safeCall_(sheet, 'setColumnWidth', [sc + termSpan, 10]);
      });

      const annWidths = [68, 76, 76, 68, 80, 88];
      annWidths.forEach(function (w, off) {
        safeCall_(sheet, 'setColumnWidth', [annualStartCol + off, w]);
      });
      safeCall_(sheet.getRange(2, annualStartCol, grid.length - 1, 1), 'setNumberFormat', ['0.0']);
      safeCall_(sheet.getRange(2, annualStartCol + 3, grid.length - 1, 1), 'setNumberFormat', ['0.0']);

      if (sortedStudents.length > 0) {
        safeCall_(sheet.getRange(4, 2, sortedStudents.length, 1), 'setNumberFormat', ['@']);
        safeCall_(sheet.getRange(4, 6, sortedStudents.length, 1), 'setNumberFormat', ['@']);
        safeCall_(sheet.getRange(4, 1, sortedStudents.length, 1), 'setFontWeight', ['bold']);
        safeCall_(sheet.getRange(4, 4, sortedStudents.length, 1), 'setFontWeight', ['bold']);
        safeCall_(sheet.getRange(4, 4, sortedStudents.length, 1), 'setHorizontalAlignment', ['center']);
      }
    } else if (grid.length > existingLastRow && sortedStudents.length > 0) {
      const addedStart = Math.max(4, existingLastRow + 1);
      const addedCount = grid.length - addedStart + 1;
      if (addedCount > 0) {
        const addedRange = sheet.getRange(addedStart, 1, addedCount, TOTAL_COLS);
        safeCall_(addedRange, 'setVerticalAlignment', ['middle']);
        safeCall_(addedRange, 'setFontSize', [10]);
        safeCall_(addedRange, 'setBorder', [true, true, true, true, true, true, '#334155', null]);
        if (TOTAL_COLS > 8) {
          safeCall_(sheet.getRange(addedStart, 9, addedCount, TOTAL_COLS - 8), 'setHorizontalAlignment', ['center']);
        }
        safeCall_(sheet.getRange(addedStart, 2, addedCount, 1), 'setNumberFormat', ['@']);
        safeCall_(sheet.getRange(addedStart, 6, addedCount, 1), 'setNumberFormat', ['@']);
        safeCall_(sheet.getRange(addedStart, 1, addedCount, 1), 'setFontWeight', ['bold']);
        safeCall_(sheet.getRange(addedStart, 4, addedCount, 1), 'setFontWeight', ['bold']);
        safeCall_(sheet.getRange(addedStart, 4, addedCount, 1), 'setHorizontalAlignment', ['center']);
      }
    }
    return tabName;
  } catch (ignored) {
    return null;
  }
}

function deleteLegacyResultRegisterSheet_(ss) {
  try {
    const targetSs = ss || SpreadsheetApp.getActiveSpreadsheet();
    if (!targetSs) return false;
    const legacy = targetSs.getSheetByName('Result_Register');
    if (legacy && targetSs.getSheets().length > 1) {
      targetSs.deleteSheet(legacy);
      return true;
    }
  } catch (ignored) {}
  return false;
}

function syncResultRegisterSheet_(preloaded) {
  deleteLegacyResultRegisterSheet_();
  return syncAllTargetMarksSheets_(preloaded);
}

function syncYearlyMarksSessionBanners_(tz, settingsObj) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) return [];
  const timeZone = tz || getSheetTimeZone_();
  const sObj = settingsObj || settingsMap();
  const curYr = getCurrentYearInTz_(timeZone);
  const defaultSession = normalizeSessionLabel_(sObj.sessionLabel || sObj.session || '', timeZone);
  const fallbackYear = extractMarksYear_(defaultSession, curYr);
  const extraYears = defaultSession ? [fallbackYear] : [];
  const years = getTargetMarksSheetYears_(timeZone, extraYears);
  years.forEach(function (yr) {
    const tabName = resultRegisterTabName_(yr);
    const sheet = ss.getSheetByName(tabName);
    if (!sheet || sheet.getLastRow() < 4 || sheet.getLastColumn() < 15 || String(sheet.getRange(3, 1).getValue() || '').trim() !== 'Status') {
      syncYearlyMarksSheet_(yr);
      return;
    }
    const lastCol = sheet.getLastColumn();
    const row3Vals = sheet.getRange(3, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h || '').trim(); });
    const prevYrColIdx = row3Vals.indexOf('Prev Yr %');
    const sessionSpanText = formatRegisterSessionLabel_(yr, sObj, timeZone);
    sheet.getRange(1, 1).setValue('AMS MODEL SCHOOL — RESULT REGISTER ' + yr + ' (SESSION ' + sessionSpanText + ')');
    sheet.getRange(2, 3).setValue('SESSION ' + sessionSpanText + ' · TERM AVERAGES & PASS COUNT');
    if (prevYrColIdx >= 8) {
      sheet.getRange(1, prevYrColIdx + 1).setValue('ANNUAL LINK (' + sessionSpanText + ')');
    }
  });
  return years;
}

function syncAllTargetMarksSheets_(preloaded, options) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const tz = (preloaded && preloaded.tz) || getSheetTimeZone_();
  const data = preloaded || buildYearlyPreloadedData_(tz, { includeFeeData: false, includeMarksData: true });
  const settingsObj = data.settings || {};
  const curYr = getCurrentYearInTz_(tz);
  const defaultSession = normalizeSessionLabel_(settingsObj.sessionLabel || settingsObj.session || '', tz);
  const fallbackYear = extractMarksYear_(defaultSession, curYr);
  const extraYears = [];
  if (defaultSession) extraYears.push(fallbackYear);
  const classYears = parseJsonSetting(settingsObj.classAcademicYears, {});
  if (classYears && typeof classYears === 'object') {
    Object.keys(classYears).forEach(function (cls) {
      const yr = extractMarksYear_(classYears[cls], fallbackYear);
      if (Number.isFinite(yr)) extraYears.push(yr);
    });
  }
  const yearsWithMarks = new Set();
  (data.marks || []).forEach(function (m) {
    if (m) {
      const mYr = extractMarksYear_(normalizeSessionLabel_(m.Session || defaultSession, tz), fallbackYear);
      if (Number.isFinite(mYr)) {
        yearsWithMarks.add(mYr);
        if (m.Session) extraYears.push(mYr);
      }
    }
  });
  const years = getTargetMarksSheetYears_(tz, extraYears);
  const forceRun = Boolean(options && options.forceFormat);
  const expectedDataRows = 3 + (Array.isArray(data.students) ? data.students.length : 0);
  years.forEach(function (yr) {
    if (!forceRun && ss && !yearsWithMarks.has(yr) && !yearsWithMarks.has(yr - 1)) {
      const existing = ss.getSheetByName(resultRegisterTabName_(yr));
      if (existing && existing.getLastRow() === expectedDataRows && existing.getLastColumn() >= 15) {
        const a3 = String(existing.getRange(3, 1).getValue() || '').trim();
        const row3Vals = a3 === 'Status'
          ? existing.getRange(3, 1, 1, existing.getLastColumn()).getValues()[0].map(function (h) { return String(h || '').trim(); })
          : [];
        const prevYrColIdx = row3Vals.indexOf('Prev Yr %');
        const row1Ann = prevYrColIdx >= 8 ? String(existing.getRange(1, prevYrColIdx + 1).getValue() || '').trim() : '';
        if (a3 === 'Status' && prevYrColIdx >= 8 && row1Ann.indexOf('ANNUAL LINK') === 0) {
          const sessionSpanText = formatRegisterSessionLabel_(yr, settingsObj, tz);
          existing.getRange(1, 1).setValue('AMS MODEL SCHOOL — RESULT REGISTER ' + yr + ' (SESSION ' + sessionSpanText + ')');
          existing.getRange(2, 3).setValue('SESSION ' + sessionSpanText + ' · TERM AVERAGES & PASS COUNT');
          existing.getRange(1, prevYrColIdx + 1).setValue('ANNUAL LINK (' + sessionSpanText + ')');
          return;
        }
      }
    }
    syncYearlyMarksSheet_(yr, data, null, options);
  });
  return years;
}

function syncYearlyMarksIncremental_(savedMarks, tz) {
  if (!savedMarks || !savedMarks.length) return;
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) return;
  const timeZone = tz || getSheetTimeZone_();
  const curYr = getCurrentYearInTz_(timeZone);
  const settingsObj = settingsMap();
  const defaultSession = normalizeSessionLabel_(settingsObj.sessionLabel || settingsObj.session || curYr, timeZone);
  const fallbackYear = extractMarksYear_(defaultSession, curYr);

  const byYear = new Map();
  savedMarks.forEach(function (m) {
    if (!m || !m.studentId) return;
    const yr = extractMarksYear_(normalizeSessionLabel_(m.session || defaultSession, timeZone), fallbackYear);
    if (!byYear.has(yr)) byYear.set(yr, []);
    byYear.get(yr).push(m);
  });
  if (!byYear.size) return;

  const yearDescriptors = new Map();
  const needsFullYears = [];
  const incrementalYears = [];

  byYear.forEach(function (marksList, yr) {
    const tabName = resultRegisterTabName_(yr);
    const sheet = ss.getSheetByName(tabName);
    if (!sheet || sheet.getLastRow() < 4 || sheet.getLastColumn() < 15) {
      needsFullYears.push(yr);
      return;
    }
    const lastRow = sheet.getLastRow();
    const lastCol = sheet.getLastColumn();
    const topRows = sheet.getRange(1, 1, 3, lastCol).getValues();
    const row1Vals = topRows[0];
    const row3Vals = topRows[2].map(function (h) { return String(h || '').trim(); });
    if (row3Vals[0] !== 'Status' || row3Vals[1] !== 'Reg. No.') {
      needsFullYears.push(yr);
      return;
    }
    const annualIdx = row3Vals.indexOf('Prev Yr %');
    if (annualIdx < 9) {
      needsFullYears.push(yr);
      return;
    }

    let orderedUniqueSubjects = null;
    let termSpan = 0;
    const termBanners = [];
    let col = 8;
    let validLayout = true;
    while (col < annualIdx) {
      let obtIdx = -1;
      for (let c = col; c < annualIdx; c += 1) {
        if (row3Vals[c] === 'Obt.') {
          obtIdx = c;
          break;
        }
      }
      if (obtIdx <= col || obtIdx + 5 >= annualIdx) {
        validLayout = false;
        break;
      }
      if (row3Vals[obtIdx + 1] !== 'Max' || row3Vals[obtIdx + 2] !== '%' || row3Vals[obtIdx + 3] !== 'Grade' || row3Vals[obtIdx + 4] !== 'Pos' || row3Vals[obtIdx + 5] !== 'Result') {
        validLayout = false;
        break;
      }
      const subsSlice = row3Vals.slice(col, obtIdx);
      if (!orderedUniqueSubjects) {
        orderedUniqueSubjects = subsSlice;
        termSpan = orderedUniqueSubjects.length + 6;
      } else if (subsSlice.length !== orderedUniqueSubjects.length) {
        validLayout = false;
        break;
      }
      termBanners.push(String(row1Vals[col] || '').trim().toUpperCase());
      col = col + termSpan + 1;
    }
    if (!validLayout || !orderedUniqueSubjects || !termBanners.length) {
      needsFullYears.push(yr);
      return;
    }

    const idColValues = sheet.getRange(4, 2, lastRow - 3, 1).getValues();
    const rowBySid = new Map();
    for (let i = 0; i < idColValues.length; i += 1) {
      const sid = String(idColValues[i][0] || '').trim();
      if (sid && !rowBySid.has(sid)) rowBySid.set(sid, i + 4);
    }

    const subSetLower = new Set(orderedUniqueSubjects.map(function (s) { return s.toLowerCase(); }));
    const touchedClasses = new Set();
    const touchedStudentIds = new Set();
    for (let k = 0; k < marksList.length; k += 1) {
      const item = marksList[k];
      const sid = String(item.studentId || '').trim();
      if (!rowBySid.has(sid)) {
        needsFullYears.push(yr);
        return;
      }
      if (!subSetLower.has(String(item.subject || '').trim().toLowerCase())) {
        needsFullYears.push(yr);
        return;
      }
      const bannerExpected = formatTermBannerLabel_(item.term || '');
      if (termBanners.indexOf(bannerExpected) < 0) {
        needsFullYears.push(yr);
        return;
      }
      const cls = String(item.className || item.Class || '').trim();
      if (cls) touchedClasses.add(cls);
      touchedStudentIds.add(sid);
    }

    incrementalYears.push(yr);
    yearDescriptors.set(yr, {
      sheet: sheet,
      orderedUniqueSubjects: orderedUniqueSubjects,
      termBanners: termBanners,
      annualIdx: annualIdx,
      rowBySid: rowBySid,
      touchedClasses: touchedClasses,
      touchedStudentIds: touchedStudentIds,
    });
  });

  if (!needsFullYears.length && !incrementalYears.length) return;

  const allStudents = records(sheetFor('Students'));
  const allMarksRows = records(sheetFor('Marks'));
  const subjectsRows = records(sheetFor('Subjects_Config'));

  const classOrderMap = {};
  const customOrder = parseJsonSetting(settingsObj.classOrder, []);
  const classOrderList = [];
  SCHOOL_CLASSES.concat(Array.isArray(customOrder) ? customOrder : []).forEach(function (c) {
    if (c && classOrderList.indexOf(c) < 0) classOrderList.push(c);
  });
  classOrderList.forEach(function (c, idx) { classOrderMap[c] = idx; });

  if (needsFullYears.length) {
    const familyRows = records(sheetFor('Families'));
    const familiesById = {};
    familyRows.forEach(function (fam) { familiesById[String(fam.Family_ID || '')] = fam.Father_Name || ''; });
    const fullPreloaded = {
      tz: timeZone,
      settings: settingsObj,
      classOrderList: classOrderList,
      students: allStudents.map(function (r) { return Object.assign({}, r, { Father_Name: familiesById[String(r.Family_ID || '')] || '' }); }),
      bills: [],
      payments: [],
      marks: allMarksRows,
      subjectsConfig: subjectsRows,
    };
    needsFullYears.forEach(function (yr) { syncYearlyMarksSheet_(yr, fullPreloaded); });
  }

  if (!incrementalYears.length) return;

  const parsedTerms = parseJsonSetting(settingsObj.termNames, ['1st', '2nd', 'Final']);
  const baseTerms = [];
  (Array.isArray(parsedTerms) && parsedTerms.length ? parsedTerms : ['1st', '2nd', 'Final']).forEach(function (t) {
    const clean = String(t || '').trim();
    if (clean && baseTerms.indexOf(clean) < 0) baseTerms.push(clean);
  });
  const parsedGrades = parseJsonSetting(settingsObj.grades || settingsObj.Grade_Bands, null);
  const overallPassPercent = Number(settingsObj.overallPassPercentage ?? settingsObj.passPercentage ?? 33);
  const subjectPassPercent = Number(settingsObj.defaultSubjectPassPercent ?? settingsObj.subjectPassPercentage ?? 33);
  const failedStudentsGetPosition = String(settingsObj.failedStudentsGetPosition) === 'true';
  const absentRule = String(settingsObj.absentRule || 'zero');
  const oralByClass = parseJsonSetting(settingsObj.oralMarksEnabledByClass, {});
  const classAcademicYears = parseJsonSetting(settingsObj.classAcademicYears, {});
  const subLookup = buildSubjectsLookup_(subjectsRows, allMarksRows, allStudents, classOrderMap);
  const subjectsByClass = subLookup.subjectsByClass;

  incrementalYears.forEach(function (yr) {
    const desc = yearDescriptors.get(yr);
    const sheet = desc.sheet;
    const yearMarks = allMarksRows.filter(function (m) {
      return extractMarksYear_(normalizeSessionLabel_(m.Session, timeZone) || defaultSession, fallbackYear) === yr;
    });

    const termCandidates = baseTerms.slice();
    yearMarks.forEach(function (m) {
      const t = String(m.Term_Type || '').trim();
      if (t && !termCandidates.some(function (x) { return x.toLowerCase() === t.toLowerCase(); })) {
        termCandidates.push(t);
      }
    });
    const orderedTerms = desc.termBanners.map(function (bannerUpper) {
      const hit = termCandidates.find(function (t) { return formatTermBannerLabel_(t) === bannerUpper; });
      return hit || bannerUpper.replace(/\s+TERM$/i, '');
    });

    const affectedStudents = allStudents.filter(function (stu) {
      return desc.touchedStudentIds.has(String(stu.Student_ID || '').trim())
        || desc.touchedClasses.has(String(stu.Class || '').trim());
    });
    const effectiveDefaultSession = yr + '-' + String(yr + 1).slice(-2);
    const effectiveClassYears = {};
    Object.keys(classAcademicYears || {}).forEach(function (cls) {
      if (extractMarksYear_(classAcademicYears[cls], fallbackYear) === yr) {
        effectiveClassYears[cls] = classAcademicYears[cls];
      }
    });

    const metrics = computeMarksMetricsForSet_(
      yearMarks,
      orderedTerms,
      affectedStudents,
      subjectsByClass,
      effectiveClassYears,
      effectiveDefaultSession,
      oralByClass,
      overallPassPercent,
      subjectPassPercent,
      parsedGrades,
      failedStudentsGetPosition,
      absentRule,
      timeZone
    );

    const rowUpdates = [];
    affectedStudents.forEach(function (stu) {
      const sid = String(stu.Student_ID || '').trim();
      const rowNum = desc.rowBySid.get(sid);
      if (!rowNum) return;
      const stripe = (rowNum - 4) % 2 === 0;
      const tail = buildResultRegisterTailRow_(
        stu,
        orderedTerms,
        desc.orderedUniqueSubjects,
        subjectsByClass,
        metrics.computedTermMetrics,
        metrics.annualBySid,
        null,
        stripe
      );
      rowUpdates.push({ rowNum: rowNum, tail: tail });
    });
    rowUpdates.sort(function (a, b) { return a.rowNum - b.rowNum; });

    const termColsCount = desc.annualIdx - 8;
    const annTailStartCol = desc.annualIdx + 2;
    let runStartIdx = 0;
    while (runStartIdx < rowUpdates.length) {
      let runEndIdx = runStartIdx;
      while (runEndIdx + 1 < rowUpdates.length && rowUpdates[runEndIdx + 1].rowNum === rowUpdates[runEndIdx].rowNum + 1) {
        runEndIdx += 1;
      }
      const startRow = rowUpdates[runStartIdx].rowNum;
      const runLen = runEndIdx - runStartIdx + 1;
      const termValsBatch = [];
      const termBgsBatch = [];
      const termFgsBatch = [];
      const annValsBatch = [];
      const annBgsBatch = [];
      const annFgsBatch = [];
      for (let i = runStartIdx; i <= runEndIdx; i += 1) {
        const t = rowUpdates[i].tail;
        termValsBatch.push(t.termCells);
        termBgsBatch.push(t.termBgs);
        termFgsBatch.push(t.termFgs);
        annValsBatch.push(t.annualTailCells);
        annBgsBatch.push(t.annualTailBgs);
        annFgsBatch.push(t.annualTailFgs);
      }
      if (termColsCount > 0) {
        const termRange = sheet.getRange(startRow, 9, runLen, termColsCount);
        termRange.setValues(termValsBatch);
        safeCall_(termRange, 'setBackgrounds', [termBgsBatch]);
        safeCall_(termRange, 'setFontColors', [termFgsBatch]);
      }
      const annRange = sheet.getRange(startRow, annTailStartCol, runLen, 5);
      annRange.setValues(annValsBatch);
      safeCall_(annRange, 'setBackgrounds', [annBgsBatch]);
      safeCall_(annRange, 'setFontColors', [annFgsBatch]);
      runStartIdx = runEndIdx + 1;
    }

    const nextYearSheet = ss.getSheetByName(resultRegisterTabName_(yr + 1));
    if (nextYearSheet && nextYearSheet.getLastRow() >= 4 && nextYearSheet.getLastColumn() >= 9) {
      const nextRow3 = nextYearSheet.getRange(3, 1, 1, nextYearSheet.getLastColumn()).getValues()[0].map(function (h) { return String(h || '').trim(); });
      const prevPctColIdx = nextRow3.indexOf('Prev Yr %');
      if (prevPctColIdx >= 8) {
        const nextIdVals = nextYearSheet.getRange(4, 2, nextYearSheet.getLastRow() - 3, 1).getValues();
        const nextRowBySid = new Map();
        for (let j = 0; j < nextIdVals.length; j += 1) {
          const nsid = String(nextIdVals[j][0] || '').trim();
          if (nsid && !nextRowBySid.has(nsid)) nextRowBySid.set(nsid, j + 4);
        }
        desc.touchedStudentIds.forEach(function (sid) {
          const nextRowNum = nextRowBySid.get(sid);
          if (!nextRowNum) return;
          const curAnn = metrics.annualBySid.get(sid);
          nextYearSheet.getRange(nextRowNum, prevPctColIdx + 1).setValue(curAnn ? curAnn.pct : '');
        });
      }
    }
  });
}

function syncYearlyFeeIncremental_(updates, tz) {
  if (!updates || !updates.length) return;
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) return;
  const timeZone = tz || getSheetTimeZone_();
  const byYear = new Map();
  updates.forEach(function (item) {
    if (!item || !item.studentId || !item.month) return;
    const parsed = parseMonthYearPair_(item.month, timeZone);
    if (!parsed) return;
    if (!byYear.has(parsed.year)) byYear.set(parsed.year, new Map());
    byYear.get(parsed.year).set(String(item.studentId) + '|' + parsed.monthIndex, Object.assign({}, item, { monthIndex: parsed.monthIndex }));
  });

  byYear.forEach(function (entriesMap, year) {
    const tabName = feeRegisterTabName_(year);
    let sheet = ss.getSheetByName(tabName);
    if (!sheet) {
      const legacySheet = ss.getSheetByName(String(year));
      if (legacySheet) {
        safeCall_(legacySheet, 'setName', [tabName]);
        sheet = legacySheet;
      }
    }
    if (!sheet || sheet.getLastRow() < 4 || String(sheet.getRange(3, 1).getValue() || '').trim() !== 'Status') {
      syncYearlyFeeSheet_(year);
      return;
    }
    const lastRow = sheet.getLastRow();
    const idColValues = sheet.getRange(4, 2, lastRow - 3, 1).getValues();
    const rowBySid = new Map();
    for (let i = 0; i < idColValues.length; i += 1) {
      const sid = String(idColValues[i][0] || '').trim();
      if (sid && !rowBySid.has(sid)) rowBySid.set(sid, i + 4);
    }
    let missingStudent = false;
    const nextYearSheet = ss.getSheetByName(feeRegisterTabName_(year + 1));
    let nextRowBySid = null;
    if (nextYearSheet && nextYearSheet.getLastRow() >= 4) {
      const nextIdColValues = nextYearSheet.getRange(4, 2, nextYearSheet.getLastRow() - 3, 1).getValues();
      nextRowBySid = new Map();
      for (let j = 0; j < nextIdColValues.length; j += 1) {
        const nsid = String(nextIdColValues[j][0] || '').trim();
        if (nsid && !nextRowBySid.has(nsid)) nextRowBySid.set(nsid, j + 4);
      }
    }

    entriesMap.forEach(function (u) {
      const sidStr = String(u.studentId).trim();
      const rowNum = rowBySid.get(sidStr);
      if (!rowNum) {
        missingStudent = true;
        return;
      }
      const startCol = yearlyFeeMonthStartCol_(u.monthIndex);
      let payInfo = u.payment;
      if (payInfo === undefined || payInfo === null) {
        const existingTail = sheet.getRange(rowNum, startCol + 5, 1, 3).getValues()[0];
        payInfo = {
          date: existingTail[0] instanceof Date ? normalizeIsoDate_(existingTail[0], timeZone) : String(existingTail[0] || ''),
          time: String(existingTail[1] || ''),
          receivedBy: String(existingTail[2] || ''),
        };
      }
      const tuple = computeYearlyMonthTuple_(u.bill, payInfo);
      sheet.getRange(rowNum, startCol, 1, 8).setValues([tuple]);

      if (nextYearSheet && nextRowBySid && nextRowBySid.has(sidStr) && u.bill) {
        let isClosingBillInYear = u.monthIndex === 11;
        if (!isClosingBillInYear) {
          isClosingBillInYear = true;
          const rowSnapshot = sheet.getRange(rowNum, 1, 1, 115).getValues()[0];
          for (let laterM = u.monthIndex + 1; laterM < 12; laterM += 1) {
            const feeCell = rowSnapshot[(yearlyFeeMonthStartCol_(laterM) - 1) + 1];
            if (feeCell !== '' && feeCell !== null && feeCell !== undefined) {
              isClosingBillInYear = false;
              break;
            }
          }
        }
        if (isClosingBillInYear) {
          const nextRowNum = nextRowBySid.get(sidStr);
          const janStartCol = yearlyFeeMonthStartCol_(0);
          const janRow = nextYearSheet.getRange(nextRowNum, janStartCol, 1, 8).getValues()[0];
          if (janRow[1] === '' || janRow[1] === null || janRow[1] === undefined) {
            const carryTuple = computeYearlyMonthTuple_(null, null, Number(u.bill.Remaining ?? u.bill.remaining ?? 0) || 0);
            nextYearSheet.getRange(nextRowNum, janStartCol, 1, 8).setValues([carryTuple]);
          }
        }
      }
    });
    if (missingStudent) syncYearlyFeeSheet_(year);
  });
}

function syncYearlyStudentRowIncremental_(studentRecord, fatherName, updatedBills, tz) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) return;
  const timeZone = tz || getSheetTimeZone_();
  const sid = String(studentRecord.Student_ID || '').trim();
  if (!sid) return;
  const years = getTargetFeeSheetYears_(timeZone);
  const status = String(studentRecord.Status || 'Active');
  const rawSex = String(studentRecord.Sex || '').trim();
  const shortSex = /^f/i.test(rawSex) ? 'F' : (/^m/i.test(rawSex) ? 'M' : rawSex);
  const statusBg = status === 'Active' ? '#16A34A' : (status === 'Passed Out' ? '#D97706' : '#DC2626');
  const sexBg = shortSex === 'M' ? '#1D4ED8' : (shortSex === 'F' ? '#DC2626' : '');
  const idTuple = [
    status,
    sid,
    studentRecord.Name || '',
    shortSex,
    fatherName || '',
    String(studentRecord.Family_ID || ''),
    String(studentRecord.Roll_No || ''),
    String(studentRecord.Class || ''),
  ];

  const syncOrAppendOnSheet = function (tabName, kind) {
    const sheet = ss.getSheetByName(tabName);
    if (!sheet || sheet.getLastRow() < 4 || String(sheet.getRange(3, 1).getValue() || '').trim() !== 'Status') return false;
    const lastRow = sheet.getLastRow();
    const lastCol = sheet.getLastColumn();
    if (kind === 'fee' && lastCol < 115) return false;
    if (kind === 'marks' && lastCol < 15) return false;
    const idColValues = sheet.getRange(4, 2, lastRow - 3, 1).getValues();
    let rowNum = -1;
    for (let i = 0; i < idColValues.length; i += 1) {
      if (String(idColValues[i][0] || '').trim() === sid) {
        rowNum = i + 4;
        break;
      }
    }
    if (rowNum >= 4) {
      sheet.getRange(rowNum, 1, 1, 8).setValues([idTuple]);
      safeCall_(sheet.getRange(rowNum, 1, 1, 1), 'setBackground', [statusBg]);
      safeCall_(sheet.getRange(rowNum, 1, 1, 1), 'setFontColor', ['#FFFFFF']);
      if (sexBg) {
        safeCall_(sheet.getRange(rowNum, 4, 1, 1), 'setBackground', [sexBg]);
        safeCall_(sheet.getRange(rowNum, 4, 1, 1), 'setFontColor', ['#FFFFFF']);
      }
      return true;
    }

    // Append 1 styled row instead of rebuilding the entire 4-sheet workbook
    const newRowNum = lastRow + 1;
    const stripe = (newRowNum - 4) % 2 === 0;
    const identityBg = stripe ? '#FEF3C7' : '#FFFBEB';
    const effSexBg = sexBg || identityBg;
    const effSexFg = sexBg ? '#FFFFFF' : '#0F172A';
    const rowBg = [statusBg, identityBg, identityBg, effSexBg, identityBg, identityBg, identityBg, identityBg];
    const rowFg = ['#FFFFFF', '#0F172A', '#0F172A', effSexFg, '#0F172A', '#0F172A', '#0F172A', '#0F172A'];
    const rowData = idTuple.slice();

    if (kind === 'fee') {
      const totalCols = 115;
      for (let m = 0; m < 12; m += 1) {
        for (let k = 0; k < 8; k += 1) rowData.push('');
        rowBg.push('#FEF08A', '#BBF7D0', '#FDE68A', '#DBEAFE', '#F8FAFC', '#EFF6FF', '#F1F5F9', '#F1F5F9');
        rowFg.push('#0F172A', '#0F172A', '#0F172A', '#1E40AF', '#166534', '#334155', '#334155', '#334155');
        if (m < 11) {
          rowData.push('');
          rowBg.push('#000000');
          rowFg.push('#000000');
        }
      }
      const newRange = sheet.getRange(newRowNum, 1, 1, totalCols);
      newRange.setValues([rowData]);
      safeCall_(newRange, 'setBackgrounds', [[rowBg]]);
      safeCall_(newRange, 'setFontColors', [[rowFg]]);
      safeCall_(newRange, 'setVerticalAlignment', ['middle']);
      safeCall_(newRange, 'setFontSize', [10]);
      safeCall_(newRange, 'setBorder', [true, true, true, true, true, true, '#334155', null]);
      safeCall_(sheet.getRange(newRowNum, 2, 1, 1), 'setNumberFormat', ['@']);
      safeCall_(sheet.getRange(newRowNum, 6, 1, 1), 'setNumberFormat', ['@']);
      safeCall_(sheet.getRange(newRowNum, 1, 1, 1), 'setFontWeight', ['bold']);
      safeCall_(sheet.getRange(newRowNum, 4, 1, 1), 'setFontWeight', ['bold']);
      safeCall_(sheet.getRange(newRowNum, 4, 1, 1), 'setHorizontalAlignment', ['center']);
      const row2 = sheet.getRange(2, 1, 1, totalCols).getValues()[0];
      const statusColVals = sheet.getRange(4, 1, newRowNum - 3, 1).getValues();
      let activeCt = 0;
      for (let i = 0; i < statusColVals.length; i += 1) {
        if (String(statusColVals[i][0] || '') === 'Active') activeCt += 1;
      }
      row2[0] = 'Active: ' + activeCt;
      row2[1] = '=COUNTA(B4:B' + newRowNum + ')';
      for (let m = 0; m < 12; m += 1) {
        const sc = yearlyFeeMonthStartCol_(m);
        for (let off = 0; off < 5; off += 1) {
          const colLet = getColLetter_(sc + off);
          row2[(sc - 1) + off] = '=SUM(' + colLet + '4:' + colLet + newRowNum + ')';
        }
      }
      sheet.getRange(2, 1, 1, totalCols).setValues([row2]);
      return true;
    }

    // kind === 'marks'
    const row3Bg = sheet.getRange(3, 1, 1, lastCol).getBackgrounds ? sheet.getRange(3, 1, 1, lastCol).getBackgrounds()[0] : [];
    for (let c = 8; c < lastCol; c += 1) {
      rowData.push('');
      const isDiv = String(row3Bg[c] || '').toLowerCase() === '#000000';
      rowBg.push(isDiv ? '#000000' : (stripe ? '#FFFFFF' : '#F8FAFC'));
      rowFg.push('#0F172A');
    }
    const newMarksRange = sheet.getRange(newRowNum, 1, 1, lastCol);
    newMarksRange.setValues([rowData]);
    safeCall_(newMarksRange, 'setBackgrounds', [[rowBg]]);
    safeCall_(newMarksRange, 'setFontColors', [[rowFg]]);
    safeCall_(newMarksRange, 'setVerticalAlignment', ['middle']);
    safeCall_(newMarksRange, 'setFontSize', [10]);
    safeCall_(newMarksRange, 'setBorder', [true, true, true, true, true, true, '#334155', null]);
    safeCall_(sheet.getRange(newRowNum, 9, 1, lastCol - 8), 'setHorizontalAlignment', ['center']);
    safeCall_(sheet.getRange(newRowNum, 2, 1, 1), 'setNumberFormat', ['@']);
    safeCall_(sheet.getRange(newRowNum, 6, 1, 1), 'setNumberFormat', ['@']);
    safeCall_(sheet.getRange(newRowNum, 1, 1, 1), 'setFontWeight', ['bold']);
    safeCall_(sheet.getRange(newRowNum, 4, 1, 1), 'setFontWeight', ['bold']);
    safeCall_(sheet.getRange(newRowNum, 4, 1, 1), 'setHorizontalAlignment', ['center']);
    const statusColVals = sheet.getRange(4, 1, newRowNum - 3, 1).getValues();
    let activeCt = 0;
    for (let i = 0; i < statusColVals.length; i += 1) {
      if (String(statusColVals[i][0] || '') === 'Active') activeCt += 1;
    }
    sheet.getRange(2, 1, 1, 2).setValues([['Active: ' + activeCt, '=COUNTA(B4:B' + newRowNum + ')']]);
    return true;
  };

  const needsFullFeeYears = [];
  const needsFullMarksYears = [];
  years.forEach(function (year) {
    if (!syncOrAppendOnSheet(feeRegisterTabName_(year), 'fee')) needsFullFeeYears.push(year);
    if (!syncOrAppendOnSheet(resultRegisterTabName_(year), 'marks')) needsFullMarksYears.push(year);
  });

  if (needsFullFeeYears.length || needsFullMarksYears.length) {
    const preloaded = buildYearlyPreloadedData_(timeZone, {
      includeFeeData: needsFullFeeYears.length > 0,
      includeMarksData: needsFullMarksYears.length > 0,
    });
    needsFullFeeYears.forEach(function (yr) { syncYearlyFeeSheet_(yr, preloaded); });
    needsFullMarksYears.forEach(function (yr) { syncYearlyMarksSheet_(yr, preloaded); });
  }
  deleteLegacyResultRegisterSheet_(ss);
  if (Array.isArray(updatedBills) && updatedBills.length) {
    const billUpdates = updatedBills.map(function (b) {
      return {
        studentId: sid,
        month: normalizeMonthLabel_(b.Month_Year || b.month, timeZone),
        bill: b,
        payment: null,
      };
    });
    syncYearlyFeeIncremental_(billUpdates, timeZone);
  }
}

function migrateLegacySheetNames_(ss, tz) {
  const targetSs = ss || SpreadsheetApp.getActiveSpreadsheet();
  if (!targetSs) return [];
  const migrated = [];

  Object.keys(SHEET_TAB_NAMES_).forEach(function (logicalName) {
    const canonical = SHEET_TAB_NAMES_[logicalName];
    const aliases = LEGACY_SHEET_ALIASES_[logicalName] || [];
    aliases.forEach(function (alias) {
      if (!alias || alias === canonical) return;
      const legacySheet = targetSs.getSheetByName(alias);
      if (!legacySheet) return;
      const canonicalSheet = targetSs.getSheetByName(canonical);
      if (!canonicalSheet) {
        safeCall_(legacySheet, 'setName', [canonical]);
        migrated.push(alias + ' -> ' + canonical);
      } else {
        const legLastRow = legacySheet.getLastRow();
        if (legLastRow > 1) {
          const canLastRow = canonicalSheet.getLastRow();
          const legValues = legacySheet.getDataRange().getValues();
          const legHeaders = legValues[0].map(function (h) { return String(h || '').trim(); });
          if (canLastRow <= 1) {
            canonicalSheet.getRange(1, 1, legValues.length, legHeaders.length).setValues(legValues);
          } else {
            const canHeaders = sheetHeaders_(canonicalSheet);
            const keyHeader = KEY_HEADER_BY_SHEET[logicalName];
            const legKeyCol = keyHeader ? legHeaders.indexOf(keyHeader) : -1;
            const existingRows = canonicalSheet.getDataRange().getValues().slice(1);
            const existingKeys = new Set();
            if (keyHeader) {
              const canKeyCol = canHeaders.indexOf(keyHeader);
              if (canKeyCol >= 0) {
                existingRows.forEach(function (r) {
                  const k = String(r[canKeyCol] || '').trim();
                  if (k) existingKeys.add(k);
                });
              }
            }
            const toAppend = [];
            for (let i = 1; i < legValues.length; i += 1) {
              if (!legValues[i].some(function (v) { return v !== ''; })) continue;
              const obj = rowToObject_(legHeaders, legValues[i]);
              if (keyHeader && legKeyCol >= 0) {
                const k = String(legValues[i][legKeyCol] || '').trim();
                if (k && existingKeys.has(k)) continue;
                if (k) existingKeys.add(k);
              }
              toAppend.push(rowFromRecord_(canHeaders, obj));
            }
            if (toAppend.length) {
              canonicalSheet.getRange(canonicalSheet.getLastRow() + 1, 1, toAppend.length, canHeaders.length).setValues(toAppend);
            }
          }
        }
        if (targetSs.getSheets().length > 1) {
          safeCall_(targetSs, 'deleteSheet', [legacySheet]);
          migrated.push(alias + ' (merged & deleted)');
        }
      }
    });
  });

  targetSs.getSheets().slice().forEach(function (sh) {
    if (!sh) return;
    const rawName = String(sh.getName() || '').trim();
    let match = rawName.match(/^(20\d{2})$/);
    if (match) {
      const target = feeRegisterTabName_(match[1]);
      if (!targetSs.getSheetByName(target)) {
        safeCall_(sh, 'setName', [target]);
        migrated.push(rawName + ' -> ' + target);
      } else if (targetSs.getSheets().length > 1) {
        safeCall_(targetSs, 'deleteSheet', [sh]);
        migrated.push(rawName + ' (deleted)');
      }
      return;
    }
    match = rawName.match(/^Marks\s+(20\d{2})$/i);
    if (match) {
      const target = resultRegisterTabName_(match[1]);
      if (!targetSs.getSheetByName(target)) {
        safeCall_(sh, 'setName', [target]);
        migrated.push(rawName + ' -> ' + target);
      } else if (targetSs.getSheets().length > 1) {
        safeCall_(targetSs, 'deleteSheet', [sh]);
        migrated.push(rawName + ' (deleted)');
      }
    }
  });

  if (migrated.length) {
    _headersCache = {};
    _ensuredSheets = {};
  }
  return migrated;
}

function deduplicateBackendSheets_(ss, tz) {
  const targetSs = ss || SpreadsheetApp.getActiveSpreadsheet();
  if (!targetSs) return 0;
  const timeZone = tz || getSheetTimeZone_();
  let removed = 0;

  const dedupeSheetByKeyFn = function (logicalName, makeKeyFn, normalizeRowObjFn) {
    const sheet = findExistingSheetByLogical_(targetSs, logicalName);
    if (!sheet || sheet.getLastRow() < 2) return;
    const values = sheet.getDataRange().getValues();
    if (values.length < 2) return;
    const headers = values[0].map(function (h) { return String(h || '').trim(); });
    const totalCols = headers.length;
    const seen = new Map();
    const order = [];
    for (let i = 1; i < values.length; i += 1) {
      const rowArr = values[i];
      if (!rowArr.some(function (v) { return v !== ''; })) {
        removed += 1;
        continue;
      }
      const obj = rowToObject_(headers, rowArr);
      if (normalizeRowObjFn) normalizeRowObjFn(obj);
      const key = makeKeyFn(obj, i);
      if (!key) continue;
      if (seen.has(key)) {
        removed += 1;
        seen.set(key, rowFromRecord_(headers, obj));
      } else {
        seen.set(key, rowFromRecord_(headers, obj));
        order.push(key);
      }
    }
    const cleanRows = order.map(function (k) { return seen.get(k); });
    if (cleanRows.length !== values.length - 1 || normalizeRowObjFn) {
      if (cleanRows.length) {
        sheet.getRange(2, 1, cleanRows.length, totalCols).setValues(cleanRows);
      }
      for (let r = sheet.getLastRow(); r >= cleanRows.length + 2; r -= 1) {
        sheet.deleteRow(r);
      }
    }
  };

  // Deduplicate Fee_Structure, Subjects_Config, Settings (canonicalizing synonymous keys & stripping structural blobs)
  const feeSheet = findExistingSheetByLogical_(targetSs, 'Fee_Structure');
  const hasFeeRows = Boolean(feeSheet && feeSheet.getLastRow() >= 2);
  const subSheet = findExistingSheetByLogical_(targetSs, 'Subjects_Config');
  const hasSubRows = Boolean(subSheet && subSheet.getLastRow() >= 2);
  const settingsSheet = findExistingSheetByLogical_(targetSs, 'Settings');
  const rawSettingsMap = {};
  if (settingsSheet && settingsSheet.getLastRow() >= 2) {
    const sVals = settingsSheet.getDataRange().getValues();
    const sHdr = sVals[0].map(function (h) { return String(h || '').trim(); });
    const kCol = Math.max(0, sHdr.indexOf('Key'));
    const vCol = Math.max(1, sHdr.indexOf('Value'));
    const sMap = new Map();
    const sOrder = [];
    let dirty = false;
    for (let i = 1; i < sVals.length; i += 1) {
      const rawKey = String(sVals[i][kCol] || '').trim();
      if (!rawKey) { dirty = true; removed += 1; continue; }
      const canonKey = canonicalSettingsKey_(rawKey);
      const isExactCanon = rawKey === canonKey;
      if (!isExactCanon) dirty = true;
      rawSettingsMap[canonKey] = sVals[i][vCol];
      if (REDUNDANT_STRUCTURAL_SETTINGS_KEYS_.indexOf(canonKey) >= 0) {
        const isFeeKey = canonKey === 'feeRates' || canonKey === 'paperFundRates' || canonKey === 'examFeeRates';
        const isSubKey = canonKey === 'subjectsByClass';
        if ((isFeeKey && hasFeeRows) || (isSubKey && (hasSubRows || rawSettingsMap.Subjects_Config_Initialized === 'true'))) {
          dirty = true;
          removed += 1;
          continue;
        }
      }
      const nextRowObj = Object.assign({}, rowToObject_(sHdr, sVals[i]), { Key: canonKey });
      if (sMap.has(canonKey)) {
        dirty = true;
        removed += 1;
        const prevEntry = sMap.get(canonKey);
        if (isExactCanon || !prevEntry.isExactCanon) {
          sMap.set(canonKey, { obj: nextRowObj, isExactCanon: prevEntry.isExactCanon || isExactCanon });
        }
      } else {
        sMap.set(canonKey, { obj: nextRowObj, isExactCanon: isExactCanon });
        sOrder.push(canonKey);
      }
    }
    if (dirty) {
      const cleanedS = sOrder.map(function (k) { return rowFromRecord_(sHdr, sMap.get(k).obj); });
      if (cleanedS.length) {
        settingsSheet.getRange(2, 1, cleanedS.length, sHdr.length).setValues(cleanedS);
      }
      for (let r = settingsSheet.getLastRow(); r >= cleanedS.length + 2; r -= 1) {
        settingsSheet.deleteRow(r);
      }
    }
  }

  dedupeSheetByKeyFn('Fee_Structure', function (o) { return String(o.Class || '').trim().toLowerCase(); });
  dedupeSheetByKeyFn('Subjects_Config', function (o) {
    return String(o.Class || '').trim().toLowerCase() + '|' + String(o.Subject || '').trim().toLowerCase();
  });
  dedupeSheetByKeyFn('Students', function (o, idx) { return String(o.Student_ID || '').trim() || ('__row_' + idx); });
  dedupeSheetByKeyFn('Families', function (o, idx) { return String(o.Family_ID || '').trim() || ('__row_' + idx); });
  dedupeSheetByKeyFn('Users', function (o, idx) { return String(o.User_ID || '').trim() || ('__row_' + idx); });

  const nameMap = getStudentNameMap_();
  dedupeSheetByKeyFn('Monthly_Billing', function (o, idx) {
    const sid = String(o.Student_ID || '').trim();
    const m = normalizeMonthLabel_(o.Month_Year || '', timeZone);
    return (sid && m) ? (sid + '|' + m) : (String(o.Ledger_ID || '').trim() || ('__row_' + idx));
  }, function (o) {
    const sid = String(o.Student_ID || '').trim();
    const m = normalizeMonthLabel_(o.Month_Year || '', timeZone);
    if (m) o.Month_Year = m;
    if (sid && m && !String(o.Ledger_ID || '').trim()) {
      o.Ledger_ID = sid + '-' + m.replace(/\s+/g, '-');
    }
    if (!o.Student_Name && sid && nameMap[sid]) {
      o.Student_Name = nameMap[sid];
    }
  });

  dedupeSheetByKeyFn('Payments', function (o, idx) {
    return String(o.Payment_ID || '').trim() || ('__row_' + idx);
  }, function (o) {
    const sid = String(o.Student_ID || '').trim();
    const m = normalizeMonthLabel_(o.Month_Year || '', timeZone);
    if (m) o.Month_Year = m;
    if (!o.Student_Name && sid && nameMap[sid]) {
      o.Student_Name = nameMap[sid];
    }
  });

  const defSess = normalizeSessionLabel_(rawSettingsMap.sessionLabel || rawSettingsMap.session || getCurrentYearInTz_(timeZone), timeZone);
  dedupeSheetByKeyFn('Marks', function (o, idx) {
    const sid = String(o.Student_ID || '').trim().toLowerCase();
    const sess = normalizeSessionLabel_(o.Session || defSess, timeZone);
    const span = canonicalSessionSpan_(sess, extractMarksYear_(sess, getCurrentYearInTz_(timeZone))).toLowerCase();
    const trm = String(o.Term_Type || '').trim().toLowerCase();
    const sub = String(o.Subject || '').trim().toLowerCase();
    return (sid && trm && sub) ? [sid, span, trm, sub].join('|') : ('__row_' + idx);
  }, function (o) {
    if (o.Class !== undefined) o.Class = String(o.Class || '').trim();
    if (o.Session !== undefined) o.Session = normalizeSessionLabel_(o.Session || defSess, timeZone);
    if (!o.Student_Name && o.Student_ID && nameMap[String(o.Student_ID).trim()]) {
      o.Student_Name = nameMap[String(o.Student_ID).trim()];
    }
  });

  return removed;
}

function cleanupObsoleteVisualSheets_(ss, validYears) {
  const targetSs = ss || SpreadsheetApp.getActiveSpreadsheet();
  if (!targetSs) return [];
  const canonicalSet = new Set(Object.keys(SHEET_TAB_NAMES_).map(function (k) { return SHEET_TAB_NAMES_[k]; }));
  const validYearSet = new Set(Array.isArray(validYears) ? validYears.map(Number).filter(function (y) { return Number.isFinite(y); }) : []);
  const deletedNames = [];
  targetSs.getSheets().slice().forEach(function (sh) {
    if (!sh || targetSs.getSheets().length <= 1) return;
    const rawName = String(sh.getName() || '').trim();
    if (canonicalSet.has(rawName)) return;

    const feeRegMatch = rawName.match(/^Fee Register (20\d{2})$/i);
    if (feeRegMatch) {
      if (validYearSet.size === 0 || validYearSet.has(Number(feeRegMatch[1]))) return;
    }
    const resRegMatch = rawName.match(/^Result Register (20\d{2})$/i);
    if (resRegMatch) {
      if (validYearSet.size === 0 || validYearSet.has(Number(resRegMatch[1]))) return;
    }

    const isRedundantMirror =
      /^(?:Fee|Result)_Register(?:\s+20\d{2})?$/i.test(rawName) ||
      /^Marks[_ ]20\d{2}$/i.test(rawName) ||
      /^20\d{2}$/.test(rawName) ||
      /^Sheet[_ ]Check$/i.test(rawName);
    if (isRedundantMirror) {
      safeCall_(targetSs, 'deleteSheet', [sh]);
      deletedNames.push(rawName);
      return;
    }
    if (/^sheet\d*$/i.test(rawName)) {
      const lr = sh.getLastRow();
      const isEmpty = lr === 0 || (lr === 1 && sh.getDataRange().getValues()[0].every(function (v) { return v === ''; }));
      if (isEmpty) {
        safeCall_(targetSs, 'deleteSheet', [sh]);
        deletedNames.push(rawName);
      }
    }
  });
  return deletedNames;
}

function reorderSheetsCurrentYearFirst_(ss, tz) {
  const targetSs = ss || SpreadsheetApp.getActiveSpreadsheet();
  if (!targetSs || typeof targetSs.setActiveSheet !== 'function' || typeof targetSs.moveActiveSheet !== 'function') return [];
  const timeZone = tz || getSheetTimeZone_();
  const curYr = getCurrentYearInTz_(timeZone);
  const allSheets = targetSs.getSheets().slice();
  if (allSheets.length <= 1) return allSheets.map(function (s) { return s.getName(); });

  const feeYears = [];
  const resultYears = [];
  allSheets.forEach(function (s) {
    const n = String(s.getName() || '').trim();
    const fm = n.match(/^Fee Register (20\d{2})$/i);
    if (fm) feeYears.push(Number(fm[1]));
    const rm = n.match(/^Result Register (20\d{2})$/i);
    if (rm) resultYears.push(Number(rm[1]));
  });
  const allRegYears = Array.from(new Set(feeYears.concat(resultYears)));
  allRegYears.sort(function (a, b) {
    const rank = function (yr) {
      if (yr === curYr) return 0;
      if (yr === curYr + 1) return 1;
      if (yr > curYr + 1) return 2;
      return 3;
    };
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    return ra === 2 ? (a - b) : (b - a);
  });

  const desiredSheets = [];
  const usedNames = new Set();
  const pushSheet = function (s) {
    if (!s) return;
    const n = s.getName();
    if (!usedNames.has(n)) {
      usedNames.add(n);
      desiredSheets.push(s);
    }
  };

  allRegYears.forEach(function (yr) {
    pushSheet(targetSs.getSheetByName(feeRegisterTabName_(yr)));
    pushSheet(targetSs.getSheetByName(resultRegisterTabName_(yr)));
  });

  const coreOrder = [
    'Students',
    'Families',
    'Monthly Billing',
    'Payments',
    'Exam Marks',
    'Fee Structure',
    'Subjects Config',
    'Users',
    'Settings',
    'Activity History',
  ];
  coreOrder.forEach(function (tabName) {
    pushSheet(targetSs.getSheetByName(tabName));
  });
  allSheets.forEach(function (s) { pushSheet(s); });

  const currentArr = targetSs.getSheets().slice();
  desiredSheets.forEach(function (sheetObj, idx) {
    if (currentArr[idx] !== sheetObj) {
      safeCall_(targetSs, 'setActiveSheet', [sheetObj]);
      safeCall_(targetSs, 'moveActiveSheet', [idx + 1]);
      const oldIdx = currentArr.indexOf(sheetObj);
      if (oldIdx >= 0) currentArr.splice(oldIdx, 1);
      currentArr.splice(idx, 0, sheetObj);
    }
  });
  return desiredSheets.map(function (s) { return s.getName(); });
}

function markRolloverCompleted_(yr) {
  const marker = VERSION + ':yearly:' + String(yr);
  try { CacheService.getScriptCache().put('ams-rollover-marker', marker, TOKEN_TTL_SECONDS); } catch (ignored) {}
  const props = getScriptProps_();
  if (props) {
    try { props.setProperty('ams_rollover_marker', marker); } catch (ignored) {}
  }
}

function ensureCurrentYearRollover_(tz, force) {
  const timeZone = tz || getSheetTimeZone_();
  const currentYear = getCurrentYearInTz_(timeZone);
  const marker = VERSION + ':yearly:' + String(currentYear);
  const props = getScriptProps_();

  if (!force) {
    try {
      const cached = CacheService.getScriptCache().get('ams-rollover-marker');
      if (cached === marker) return { year: currentYear, ran: false };
    } catch (ignored) {}
    if (props) {
      try {
        if (props.getProperty('ams_rollover_marker') === marker) {
          try { CacheService.getScriptCache().put('ams-rollover-marker', marker, TOKEN_TTL_SECONDS); } catch (ignored) {}
          return { year: currentYear, ran: false };
        }
      } catch (ignored) {}
    }
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss || !isSheetsReady_()) return { year: currentYear, ran: false };

  let lock = null;
  let hasLock = false;
  try {
    lock = LockService.getScriptLock();
    hasLock = typeof lock.tryLock === 'function' ? lock.tryLock(3000) : (lock.waitLock(3000), true);
  } catch (ignored) {}
  try {
    if (!force && props) {
      try {
        if (props.getProperty('ams_rollover_marker') === marker) {
          return { year: currentYear, ran: false };
        }
      } catch (ignored) {}
    }
    const feeExists = Boolean(ss.getSheetByName(feeRegisterTabName_(currentYear)));
    const nextFeeExists = Boolean(ss.getSheetByName(feeRegisterTabName_(currentYear + 1)));
    const resExists = Boolean(ss.getSheetByName(resultRegisterTabName_(currentYear)));
    const nextResExists = Boolean(ss.getSheetByName(resultRegisterTabName_(currentYear + 1)));
    const firstTab = ss.getSheets()[0];
    const alreadyFirst = Boolean(firstTab && firstTab.getName() === feeRegisterTabName_(currentYear));

    const migratedTabs = migrateLegacySheetNames_(ss, timeZone);
    Object.keys(HEADERS).forEach(function (name) {
      const s = findExistingSheetByLogical_(ss, name);
      if (s) {
        pruneLegacyAuditColumns_(s, name);
        ensureHeader(s, HEADERS[name]);
      }
    });
    const dedupedRows = deduplicateBackendSheets_(ss, timeZone);

    if (!force && !migratedTabs.length && !dedupedRows && feeExists && nextFeeExists && resExists && nextResExists && alreadyFirst) {
      markRolloverCompleted_(currentYear);
      return { year: currentYear, ran: false };
    }

    const pre = buildYearlyPreloadedData_(timeZone, { includeFeeData: true, includeMarksData: true });
    const fYears = syncAllTargetFeeSheets_(pre);
    const mYears = syncAllTargetMarksSheets_(pre);
    const removedTabs = cleanupObsoleteVisualSheets_(ss, fYears.concat(mYears));
    const canonicalOrder = reorderSheetsCurrentYearFirst_(ss, timeZone);
    markRolloverCompleted_(currentYear);
    return {
      year: currentYear,
      ran: true,
      feeYears: fYears,
      marksYears: mYears,
      migratedTabs: migratedTabs,
      dedupedRows: dedupedRows,
      removedTabs: removedTabs,
      canonicalTabs: canonicalOrder,
    };
  } finally {
    if (hasLock && lock && typeof lock.releaseLock === 'function') {
      try { lock.releaseLock(); } catch (ignored) {}
    }
  }
}

function refreshVisualSheets(identity) {
  resetRequestCaches_();
  const tz = getSheetTimeZone_();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Open the school Google Sheet first.');
  const migratedTabs = migrateLegacySheetNames_(ss, tz);
  let prunedCols = 0;
  Object.keys(HEADERS).forEach(function (name) {
    const sheet = sheetFor(name);
    prunedCols += pruneLegacyAuditColumns_(sheet, name);
    ensureHeader(sheet, HEADERS[name]);
  });
  const dedupedRows = deduplicateBackendSheets_(ss, tz);
  const nameMap = getStudentNameMap_();
  let backfilledNames = 0;
  backfilledNames += backfillMissingStudentNames_(sheetFor('Monthly_Billing'), nameMap);
  backfilledNames += backfillMissingStudentNames_(sheetFor('Payments'), nameMap);
  backfilledNames += backfillMissingStudentNames_(sheetFor('Marks'), nameMap);
  Object.keys(HEADERS).forEach(function (name) {
    const s = findExistingSheetByLogical_(ss, name);
    if (s) applyCleanSheetVisuals_(s, name);
  });
  const preloaded = buildYearlyPreloadedData_(tz, { includeFeeData: true, includeMarksData: true });
  const years = syncAllTargetFeeSheets_(preloaded, { forceFormat: true });
  const marksYears = syncAllTargetMarksSheets_(preloaded, { forceFormat: true });
  const removedTabs = cleanupObsoleteVisualSheets_(ss, years.concat(marksYears));
  const canonicalTabs = reorderSheetsCurrentYearFirst_(ss, tz);
  markRolloverCompleted_(getCurrentYearInTz_(tz));
  SpreadsheetApp.flush();
  const feeTabs = years.map(feeRegisterTabName_);
  const marksTabs = marksYears.map(resultRegisterTabName_);
  const summaryTabs = feeTabs.concat(marksTabs);
  logActivity(identity || { name: 'Sheet Menu (Owner)', role: 'Owner' }, 'Refreshed visual sheets', 'Sheets/' + summaryTabs.join(','), '', 'Registers: ' + summaryTabs.join(', ') + '; removed: ' + (removedTabs.length ? removedTabs.join(', ') : 'none') + '; migrated: ' + migratedTabs.length + '; deduped rows: ' + dedupedRows + '; pruned audit cols: ' + prunedCols);
  try {
    const ui = SpreadsheetApp.getUi();
    ui.alert('Visual Sheets Updated', 'Formatted all canonical sheets (migrated ' + migratedTabs.length + ' tab(s), removed ' + removedTabs.length + ' duplicate tab(s), cleaned ' + dedupedRows + ' duplicate row(s), pruned ' + prunedCols + ' legacy col(s)) and refreshed Fee & Result registers (current year first): ' + summaryTabs.join(', ') + '.', ui.ButtonSet.OK);
  } catch (ignored) {}
  return { refreshed: true, version: VERSION, years: years, marksYears: marksYears, feeTabs: feeTabs, marksTabs: marksTabs, canonicalTabs: canonicalTabs, removedTabs: removedTabs, migratedTabs: migratedTabs, dedupedRows: dedupedRows, prunedColumns: prunedCols, backfilledNames: backfilledNames };
}

function settingsMap() {
  const result = {};
  records(sheetFor('Settings')).forEach(function (row) { result[row.Key] = row.Value; });
  return result;
}

function findLastByKey_(sheet, keyColOrHeader, value) {
  const values = sheet.getDataRange().getValues();
  if (!values.length) return null;
  const headers = values[0].map(function (h) { return String(h || '').trim(); });
  if (headers.some(Boolean)) _headersCache[logicalSheetKey_(sheet.getName())] = headers;
  let colIdx = 0;
  if (typeof keyColOrHeader === 'number') {
    colIdx = Math.max(0, keyColOrHeader - 1);
  } else {
    const foundIdx = headers.indexOf(String(keyColOrHeader || '').trim());
    if (foundIdx < 0) return null;
    colIdx = foundIdx;
  }
  for (let index = values.length - 1; index >= 1; index--) {
    if (String(values[index][colIdx]) === String(value)) {
      return {
        row: index + 1,
        rawRow: values[index],
        record: rowToObject_(headers, values[index]),
      };
    }
  }
  return null;
}

function upsertSetting_(sheet, key, value) {
  const values = sheet.getDataRange().getValues();
  const headers = values.length ? values[0].map(function (h) { return String(h || '').trim(); }) : ['Key', 'Value'];
  const keyCol = Math.max(0, headers.indexOf('Key'));
  const valCol = Math.max(1, headers.indexOf('Value'));
  const matchingRows = [];
  for (let i = 1; i < values.length; i += 1) {
    if (String(values[i][keyCol]) === String(key)) {
      matchingRows.push(i + 1);
    }
  }
  const oldVal = matchingRows.length ? String(values[matchingRows[matchingRows.length - 1] - 1][valCol] ?? '') : '';
  if (matchingRows.length) {
    const targetRow = matchingRows[0];
    sheet.getRange(targetRow, valCol + 1).setValue(value);
    for (let d = matchingRows.length - 1; d >= 1; d -= 1) {
      sheet.deleteRow(matchingRows[d]);
    }
  } else {
    appendMapped(sheet, { Key: key, Value: value });
  }
  return oldVal;
}

function formatTextColumns_(sheet) {
  try {
    const textCols = ['Student_ID', 'Family_ID', 'Roll_No', 'Month_Year', 'Session', 'Ledger_ID', 'Payment_ID', 'Marks_ID', 'Receipt_No'];
    const headers = sheetHeaders_(sheet);
    const maxRows = typeof sheet.getMaxRows === 'function' ? sheet.getMaxRows() : Math.max(sheet.getLastRow(), 2);
    if (maxRows < 2) return;
    headers.forEach(function (h, idx) {
      if (textCols.indexOf(h) >= 0) {
        const range = sheet.getRange(2, idx + 1, maxRows - 1, 1);
        if (range && typeof range.setNumberFormat === 'function') {
          range.setNumberFormat('@');
        }
      }
    });
  } catch (ignored) {}
}

function findByKey(sheet, keyColOrHeader, value) {
  const values = sheet.getDataRange().getValues();
  if (!values.length) return null;
  const headers = values[0].map(function (h) { return String(h || '').trim(); });
  if (headers.some(Boolean)) _headersCache[logicalSheetKey_(sheet.getName())] = headers;
  let colIdx = 0;
  if (typeof keyColOrHeader === 'number') {
    colIdx = Math.max(0, keyColOrHeader - 1);
  } else {
    const foundIdx = headers.indexOf(String(keyColOrHeader || '').trim());
    if (foundIdx < 0) return null;
    colIdx = foundIdx;
  }
  for (let index = 1; index < values.length; index++) {
    if (String(values[index][colIdx]) === String(value)) {
      return {
        row: index + 1,
        rawRow: values[index],
        record: rowToObject_(headers, values[index]),
      };
    }
  }
  return null;
}

function nextReceiptNumber(settings) {
  const sheet = sheetFor('Settings');
  const current = Number(settings.receiptCounter || settings.Receipt_Counter || 1);
  const key = settings.receiptCounter !== undefined ? 'receiptCounter' : 'Receipt_Counter';
  const found = findByKey(sheet, 'Key', key);
  if (found) setCellByHeader_(sheet, found.row, 'Value', String(current + 1));
  else appendMapped(sheet, { Key: key, Value: String(current + 1) });
  return current;
}

function authenticate(token) {
  if (!token) throw createSessionError_('Sign in to the school office to continue.');
  const cacheKey = 'ams-session-' + token;
  const session = CacheService.getScriptCache().get(cacheKey);
  if (!session) throw createSessionError_('Your session expired. Please sign in again.');
  try {
    CacheService.getScriptCache().put(cacheKey, session, TOKEN_TTL_SECONDS);
  } catch (ignored) {}
  return JSON.parse(session);
}

function requireRole(identity, roles) {
  if (!identity || roles.indexOf(identity.role) < 0) throw new Error('This action is restricted to ' + roles.join(' or ') + ' accounts.');
}

function hashPassword(salt, password) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + password));
}

function verifyPassword(stored, password) {
  const cleanStored = String(stored || '').trim();
  const parts = cleanStored.split('$');
  return parts.length === 2 && hashPassword(parts[0].trim(), String(password || '')) === parts[1].trim();
}

function parseJsonSetting(value, fallback) {
  try { return JSON.parse(value); } catch (ignored) { return fallback; }
}
