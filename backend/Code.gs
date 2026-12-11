const VERSION = '2.3.1';
const BACKUP_FOLDER_NAME = 'AMS School Backups';
const MAX_DRIVE_BACKUPS = 60;
const TOKEN_TTL_SECONDS = 21600;
const HEADERS = {
  Families: ['Family_ID', 'Father_Name', 'Contact_No', 'Address', 'Created_On', 'Updated_By', 'Updated_Date', 'Updated_Day', 'Updated_Time'],
  Students: ['Student_ID', 'Name', 'Sex', 'Family_ID', 'Class', 'Roll_No', 'Admission_Date', 'Exemption_Status', 'Discount_Percent', 'Photo_Link', 'Status', 'Status_Date', 'Leaving_Reason', 'Updated_By', 'Updated_Date', 'Updated_Day', 'Updated_Time'],
  Fee_Structure: ['Class', 'Base_Tuition_Fee', 'Paper_Fund_Rate', 'Exam_Fee_Rate', 'Updated_By', 'Updated_Date', 'Updated_Day', 'Updated_Time'],
  Settings: ['Key', 'Value', 'Updated_By', 'Updated_Date', 'Updated_Day', 'Updated_Time'],
  Monthly_Billing: ['Ledger_ID', 'Student_ID', 'Student_Name', 'Month_Year', 'Tuition', 'Sibling_Discount', 'Paper_Fund', 'Exam_Fee', 'Other', 'Arrears', 'Total_Payable', 'Received', 'Remaining', 'Payment_Status', 'Receipt_No', 'Updated_By', 'Updated_Date', 'Updated_Day', 'Updated_Time'],
  Payments: ['Payment_ID', 'Family_ID', 'Student_ID', 'Student_Name', 'Month_Year', 'Amount', 'Date', 'Receipt_No', 'Updated_By', 'Updated_Date', 'Updated_Day', 'Updated_Time'],
  Subjects_Config: ['Class', 'Subject', 'Max_Written', 'Max_Oral', 'Order', 'Updated_By', 'Updated_Date', 'Updated_Day', 'Updated_Time'],
  Marks: ['Marks_ID', 'Student_ID', 'Student_Name', 'Class', 'Session', 'Term_Type', 'Subject', 'Written', 'Oral', 'Total', 'Position', 'Absent', 'Whole_Term_Absent', 'Updated_By', 'Updated_Date', 'Updated_Day', 'Updated_Time'],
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

function isSheetsReady_() {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss) return false;
    return Boolean(ss.getSheetByName('Users') && ss.getSheetByName('Students') && ss.getSheetByName('Settings'));
  } catch (ignored) {
    return false;
  }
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

function getStudentNameMap_() {
  if (_studentNameCache) return _studentNameCache;
  const map = {};
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss && ss.getSheetByName('Students');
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
  Object.keys(HEADERS).forEach(function (name) {
    let sheet = spreadsheet.getSheetByName(name);
    if (!sheet) sheet = spreadsheet.insertSheet(name);
    ensureHeader(sheet, HEADERS[name]);
    sheet.setFrozenRows(1);
  });
  const defaults = [
    ['Paper_Fund_Months', JSON.stringify(['October', 'January', 'April'])],
    ['Paper_Fund_Rate', '500'], ['Exam_Fee_Rate', '0'], ['Exam_Fee_Months', '[]'],
    ['Slips_Per_Page', '4'], ['Receipt_Counter', '1'], ['Session', String(new Date().getFullYear())],
    ['dataVersion', '1'],
    ['Grade_Bands', JSON.stringify([{ grade: 'A+', minimum: 80 }, { grade: 'A', minimum: 70 }, { grade: 'B', minimum: 60 }, { grade: 'C', minimum: 50 }, { grade: 'D', minimum: 40 }, { grade: 'F', minimum: 0 }])],
  ];
  const settings = spreadsheet.getSheetByName('Settings');
  defaults.forEach(function (pair) {
    if (!findByKey(settings, 'Key', pair[0])) {
      appendMapped(settings, { Key: pair[0], Value: pair[1] });
    }
  });
  seedFeeStructure();
  seedSubjectsConfig();
  const props = getScriptProps_();
  if (props && !props.getProperty('ams_data_version')) {
    try { props.setProperty('ams_data_version', '1'); } catch (ignored) {}
  }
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

function login(data) {
  const name = String(data.name || '').trim().toLowerCase();
  const role = String(data.role || '').trim();
  if (!['Owner', 'Admin'].includes(role) || !data.password) throw new Error('Enter a valid Owner or Admin account and password.');
  const userSheet = sheetFor('Users');
  const users = records(userSheet);
  const roleUsers = users.filter(function (entry) { return String(entry.Role || '').trim() === role; });
  if (!roleUsers.length) {
    throw new Error('No ' + role + ' account exists yet in the Users sheet. Create one from Google Sheet menu "AMS School Office" or Owner Settings -> Users & security.');
  }
  const user = roleUsers.find(function (entry) { return String(entry.Name || '').trim().toLowerCase() === name; });
  if (!user || !verifyPassword(String(user.Password_Hash || ''), String(data.password))) throw new Error('The name, role or password is not correct.');
  if (user.Active === false || String(user.Active).toLowerCase() === 'false') {
    throw new Error('This account has been deactivated. Contact the school Owner.');
  }
  const found = findByKey(userSheet, 'User_ID', user.User_ID);
  if (found) {
    setCellByHeader_(userSheet, found.row, 'Last_Login', new Date().toISOString());
  }
  const token = Utilities.getUuid() + Utilities.getUuid();
  const payload = JSON.stringify({ id: user.User_ID, name: user.Name, role: user.Role });
  CacheService.getScriptCache().put('ams-session-' + token, payload, TOKEN_TTL_SECONDS);
  return {
    token: token,
    name: user.Name,
    role: user.Role,
    expiresAt: new Date(Date.now() + TOKEN_TTL_SECONDS * 1000).toISOString(),
  };
}

function getDataVersion_(settingsObj) {
  try {
    if (settingsObj && settingsObj.dataVersion !== undefined) {
      const v = parseInt(settingsObj.dataVersion, 10);
      return Number.isFinite(v) ? v : 0;
    }
    const props = getScriptProps_();
    if (props) {
      const propVal = props.getProperty('ams_data_version');
      if (propVal !== null && propVal !== '') {
        const pv = parseInt(propVal, 10);
        if (Number.isFinite(pv)) return pv;
      }
    }
    const settingsSheet = sheetFor('Settings');
    const found = findLastByKey_(settingsSheet, 'Key', 'dataVersion');
    const parsed = found ? parseInt(found.record.Value, 10) : 0;
    const clean = Number.isFinite(parsed) ? parsed : 0;
    if (props && clean > 0) {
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
    case 'saveMarks':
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
    const triggers = ScriptApp.getProjectTriggers();
    return Array.isArray(triggers) && triggers.some(function (t) {
      return t && typeof t.getHandlerFunction === 'function' && t.getHandlerFunction() === 'runScheduledDailyBackup';
    });
  } catch (ignored) {
    return false;
  }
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
  const result = {};
  Object.keys(COLLECTIONS).forEach(function (collection) {
    if (collection === 'users' || collection === 'families' || (collection === 'history' && identity.role !== 'Owner')) return;
    result[collection] = records(sheetFor(COLLECTIONS[collection]));
  });
  const rawSettings = {};
  result.settings.forEach(function (item) {
    rawSettings[item.Key] = item.Value;
  });
  const dataVersion = getDataVersion_(rawSettings);
  result.settings = normalizeSettings(rawSettings);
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
  result.bills = result.bills.map(function (row) { return normalizeBill(row, tz); });
  result.marks = result.marks.map(normalizeMark);
  result.payments = result.payments.map(function (row) { return normalizePayment(row, tz); });
  result.history = (result.history || []).map(function (entry) {
    return { id: entry.Log_ID, time: normalizeTimestamp_(entry.Time), user: entry.User, action: entry.Action, record: entry.Record, oldValue: entry.Old_Value, newValue: entry.New_Value };
  });
  const lastPaymentByBill = new Map();
  result.payments.forEach(function (payment) { lastPaymentByBill.set(payment.studentId + '|' + payment.month, payment); });
  result.bills = result.bills.map(function (bill) {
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
      case 'changePassword': result = changePassword(data, identity); break;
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
  const audit = getAuditMeta_(identity, tz);
  const studentName = resolveStudentName_(studentId, targetRec.Student_Name);
  const updatedRow = rowFromRecord_(headers, Object.assign({
    Date: date,
    Student_Name: studentName,
  }, audit), values[targetRow - 1]);
  sheet.getRange(targetRow, 1, 1, headers.length).setValues([updatedRow]);
  logActivity(identity, 'Updated payment date', 'Payments/' + (values[targetRow - 1][pidCol] || targetRec.Payment_ID), String(oldDate), date, studentName);
  return { updated: true, date: date };
}

function changePassword(data, identity) {
  const targetRole = String(data.targetRole || identity.role).trim();
  const targetUserId = String(data.targetUserId || '').trim();
  const password = String(data.newPassword || '');
  if (password.length < 6) throw new Error('Passwords must be at least 6 characters long.');
  if (targetRole !== identity.role && identity.role !== 'Owner') throw new Error('Admins can change only their own password.');
  if (!['Owner', 'Admin'].includes(targetRole)) throw new Error('Choose Owner or Admin.');
  const sheet = sheetFor('Users');
  const entries = records(sheet);
  let target = null;
  if (targetUserId) {
    target = entries.find(function (user) { return String(user.User_ID) === targetUserId && String(user.Role || '').trim() === targetRole; });
  }
  if (!target && targetRole === identity.role) {
    target = entries.find(function (user) { return String(user.User_ID) === String(identity.id); })
      || entries.find(function (user) {
        return String(user.Name || '').trim().toLowerCase() === String(identity.name || '').trim().toLowerCase()
          && String(user.Role || '').trim() === targetRole;
      });
  }
  if (!target && identity.role === 'Owner') {
    target = entries.find(function (user) { return String(user.Role || '').trim() === targetRole && String(user.Active).toLowerCase() !== 'false'; })
      || entries.find(function (user) { return String(user.Role || '').trim() === targetRole; });
  }
  if (!target) throw new Error('The requested ' + targetRole + ' account could not be found in the Users sheet.');
  if (targetRole === identity.role && !verifyPassword(String(target.Password_Hash || ''), String(data.currentPassword || ''))) {
    throw new Error('The current password is not correct.');
  }
  const found = findByKey(sheet, 'User_ID', target.User_ID);
  const salt = Utilities.getUuid();
  const next = salt + '$' + hashPassword(salt, password);
  setCellByHeader_(sheet, found.row, 'Password_Hash', next);
  logActivity(identity, 'Changed password', 'Users/' + targetRole + '/' + target.Name, '[stored securely]', '[updated securely]');
  return { changed: true, name: String(target.Name || ''), role: targetRole };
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
  const audit = getAuditMeta_(identity, tz);
  let familyId = String(student.familyId || student.Family_ID || '').trim();
  if (familyId) {
    const famSheet = sheetFor('Families');
    if (!findByKey(famSheet, 'Family_ID', familyId)) {
      appendMapped(famSheet, Object.assign({
        Family_ID: familyId,
        Father_Name: fatherName,
        Contact_No: '',
        Address: '',
        Created_On: new Date().toISOString(),
      }, audit));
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
  const record = Object.assign(mapRecord('Students', Object.assign({}, student, {
    id: id, regNo: id, name: name, fatherName: fatherName, className: className,
    sex: sex, familyId: familyId, status: student.status || 'Active', rollNo: rollNo,
  })), audit);
  const nextRowArr = rowFromRecord_(headers, record, existing ? existing.rawRow : null);
  if (existing) sheet.getRange(existing.row, 1, 1, nextRowArr.length).setValues([nextRowArr]);
  else sheet.appendRow(nextRowArr);
  if (_studentNameCache) _studentNameCache[id] = name;

  const updatedBills = [];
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
      Object.assign(fresh, audit);
      rows[i] = rowFromRecord_(bHeaders, fresh, rows[i]);
      updatedBills.push(normalizeBill(fresh, tz));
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
  const audit = identity ? getAuditMeta_(identity, tz || getSheetTimeZone_()) : {};
  appendMapped(sheet, Object.assign({
    Family_ID: id,
    Father_Name: fatherName,
    Contact_No: '',
    Address: '',
    Created_On: new Date().toISOString(),
  }, audit));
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
  const activeStudents = allStudents.filter(function (s) { return s.Status === 'Active'; });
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
    if (item.Class) result[item.Class] = Number(item.Base_Tuition_Fee || 0);
    return result;
  }, {});

  const billValues = billingSheet.getDataRange().getValues();
  const billHeaders = billValues.length ? billValues[0].map(function (h) { return String(h || '').trim(); }) : HEADERS.Monthly_Billing.slice();
  const existingBillRows = billValues.length > 1 ? billValues.slice(1) : [];
  const billsByLedgerId = new Map();
  const billsByStudentMonth = new Map();

  for (let i = 0; i < existingBillRows.length; i += 1) {
    const rowArr = existingBillRows[i];
    if (!rowArr.some(function (c) { return c !== ''; })) continue;
    const obj = rowToObject_(billHeaders, rowArr);
    const lid = String(obj.Ledger_ID || '').trim();
    const sid = String(obj.Student_ID || '').trim();
    const m = normalizeMonthLabel_(obj.Month_Year, timeZone);
    if (lid) billsByLedgerId.set(lid, { rowIndex: i, record: obj });
    if (sid && m) billsByStudentMonth.set(sid + '|' + m, { rowIndex: i, record: obj });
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
    receiptCounterKey: receiptCounterKey,
    initialReceiptCounter: initialReceiptCounter,
    receiptCounter: initialReceiptCounter,
    receiptCounterDirty: false,
  };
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

function calculateBillFromContext_(student, month, ctx, consumeReceipt) {
  const cleanMonth = normalizeMonthLabel_(month, ctx.tz);
  const studentFamilyId = String(student.Family_ID || '');
  const studentId = String(student.Student_ID || '');
  const family = ctx.activeStudentsByFamily[studentFamilyId] || [];
  const position = family.findIndex(function (item) { return String(item.Student_ID) === studentId; });
  const settings = ctx.settings;

  const billMonth = monthKey(cleanMonth, ctx.tz);
  const matchingRate = (Array.isArray(ctx.rateHistory) ? ctx.rateHistory : []).filter(function (entry) {
    return entry.effectiveFrom && monthKey(entry.effectiveFrom, ctx.tz) <= billMonth;
  }).sort(function (a, b) { return monthKey(a.effectiveFrom, ctx.tz).localeCompare(monthKey(b.effectiveFrom, ctx.tz)); }).pop();

  const rates = matchingRate && matchingRate.feeRates ? matchingRate.feeRates : ctx.storedRates;
  const noFee = isStudentNoFee_(student, settings);
  const rawDiscountNum = parseFloat(String(student.Discount_Percent || '0').replace(/%/g, '').trim()) || 0;
  const tuition = Number(rates[student.Class] || 0);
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
  const paperRates = matchingRate && matchingRate.paperFundRates ? matchingRate.paperFundRates : ctx.paperRatesSetting;
  const examRates = matchingRate && matchingRate.examFeeRates ? matchingRate.examFeeRates : ctx.examRatesSetting;
  const paperFund = !noFee && Array.isArray(ctx.paperMonths) && ctx.paperMonths.some(function (item) { return String(item).toLowerCase() === monthName; })
    ? Number(paperRates[student.Class] ?? settings.paperFundRate ?? settings.Paper_Fund_Rate ?? 0)
    : 0;
  const examFee = !noFee && Array.isArray(ctx.examMonths) && ctx.examMonths.some(function (item) { return String(item).toLowerCase() === monthName; })
    ? Number(examRates[student.Class] ?? settings.examFeeRate ?? settings.Exam_Fee_Rate ?? 0)
    : 0;

  const prevMonth = previousMonthLabel_(cleanMonth, ctx.tz);
  const prevBill = prevMonth ? findStudentBillInContext_(ctx, studentId, prevMonth) : null;
  const arrears = prevBill ? (Number(prevBill.Remaining || 0) || 0) : 0;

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

  const students = ctx.activeStudents.filter(function (student) {
    return !data.className || student.Class === data.className;
  });

  const newRows = [];
  const logEntries = [];
  let generated = 0;
  const audit = getAuditMeta_(identity, ctx.tz);

  students.forEach(function (student) {
    const sid = String(student.Student_ID);
    if (findStudentBillInContext_(ctx, sid, month)) return;
    const ledgerId = sid + '-' + month.replace(/\s+/g, '-');
    const row = calculateBillFromContext_(student, month, ctx, true);
    row.Ledger_ID = ledgerId;
    row.Student_ID = sid;
    row.Student_Name = student.Name || ctx.studentNameById[sid] || '';
    row.Month_Year = month;
    Object.assign(row, audit);
    newRows.push(rowFromRecord_(ctx.billHeaders, row));
    ctx.billsByLedgerId.set(ledgerId, { rowIndex: -1, record: row });
    ctx.billsByStudentMonth.set(sid + '|' + month, { rowIndex: -1, record: row });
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
  }
  return { generated: generated, month: month };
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
  const previous = previousMonthLabel_(month, tz);
  if (!previous) return 0;
  const bill = findStudentBill_(records(sheetFor('Monthly_Billing')), studentId, previous, tz);
  return bill ? (Number(bill.Remaining || 0) || 0) : 0;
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

function syncNextMonthArrears_(studentId, fromMonth, preloadedCtx, identity) {
  const tz = (preloadedCtx && preloadedCtx.tz) || getSheetTimeZone_();
  const cleanFrom = normalizeMonthLabel_(fromMonth, tz);
  const nextMonth = nextMonthLabel_(cleanFrom, tz);
  if (!nextMonth || nextMonth === cleanFrom) return null;
  const ctx = preloadedCtx || buildBillingContext_(tz);
  const fromBill = findStudentBillInContext_(ctx, studentId, cleanFrom);
  const nextEntry = ctx.billsByLedgerId.get(String(studentId) + '-' + nextMonth.replace(/\s+/g, '-'))
    || ctx.billsByStudentMonth.get(String(studentId) + '|' + nextMonth);
  if (!fromBill || !nextEntry) return null;
  const nextBill = nextEntry.record;
  const nextArrears = Number(fromBill.Remaining || 0) || 0;
  const netTuition = Math.max(0, Number(nextBill.Tuition || 0) - Number(nextBill.Sibling_Discount || 0));
  const charges = netTuition + Number(nextBill.Paper_Fund || 0) + Number(nextBill.Exam_Fee || 0) + Number(nextBill.Other || 0);
  const advCredit = Array.isArray(ctx.advanceCredits)
    ? ctx.advanceCredits.filter(function (c) {
        return (String(c.studentId || '') === String(studentId) || String(c.regNo || '') === String(studentId))
          && normalizeMonthLabel_(c.toMonth, tz) === nextMonth;
      }).reduce(function (s, c) { return s + Number(c.amount || 0); }, 0)
    : 0;
  const nextTotalPayable = charges + nextArrears - advCredit;
  const nextReceived = Number(nextBill.Received || 0);
  const nextRemaining = nextTotalPayable < 0 ? (nextTotalPayable - nextReceived) : Math.max(0, nextTotalPayable - nextReceived);
  const nextStatus = nextBill.Payment_Status === 'No Fee'
    ? 'No Fee'
    : (nextRemaining <= 0 ? 'Paid' : nextReceived > 0 ? 'Partial' : 'Unpaid');
  const audit = getAuditMeta_(identity, tz);
  const studentName = resolveStudentName_(studentId, nextBill.Student_Name || (ctx.studentNameById && ctx.studentNameById[String(studentId)]));
  const updatedNext = Object.assign({}, nextBill, {
    Student_Name: studentName,
    Arrears: nextArrears,
    Total_Payable: nextTotalPayable,
    Remaining: nextRemaining,
    Payment_Status: nextStatus,
  }, audit);
  const rowIndex = writeBillEntryInContext_(ctx, nextEntry, updatedNext);
  ctx.billsByLedgerId.set(String(updatedNext.Ledger_ID), { rowIndex: rowIndex, record: updatedNext });
  ctx.billsByStudentMonth.set(String(studentId) + '|' + nextMonth, { rowIndex: rowIndex, record: updatedNext });
  return normalizeBill(updatedNext, tz);
}

function recordPaymentInContext_(ctx, data, identity, audit, deferLogsAndFlush) {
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
    Object.assign(created, audit);
    const createdIdx = writeBillEntryInContext_(ctx, null, created);
    billEntry = { rowIndex: createdIdx, record: created };
    ctx.billsByLedgerId.set(ledgerIdTarget, billEntry);
    ctx.billsByStudentMonth.set(studentId + '|' + month, billEntry);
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
  }, audit);
  const savedIdx = writeBillEntryInContext_(ctx, billEntry, next);
  const savedEntry = { rowIndex: savedIdx, record: next };
  ctx.billsByLedgerId.set(String(next.Ledger_ID), savedEntry);
  ctx.billsByStudentMonth.set(studentId + '|' + month, savedEntry);

  const paymentDate = normalizeIsoDate_(data.date || new Date(), tz);
  const familyId = String(data.familyId || (student && student.Family_ID) || '');
  const payment = Object.assign({
    Payment_ID: Utilities.getUuid(),
    Family_ID: familyId,
    Student_ID: studentId,
    Student_Name: studentName,
    Month_Year: month,
    Amount: amount,
    Date: paymentDate,
    Receipt_No: bill.Receipt_No,
  }, audit);

  const nextBillNormalized = syncNextMonthArrears_(studentId, month, ctx, identity);
  logEntries.push({
    action: 'Recorded payment',
    record: 'Monthly_Billing/' + bill.Ledger_ID,
    studentName: studentName,
    oldValue: old,
    newValue: JSON.stringify(Object.assign({}, next, { paidNow: amount, paymentDate: paymentDate, paymentId: payment.Payment_ID })),
  });

  const normalizedBill = Object.assign(normalizeBill(next, tz), { paymentDate: paymentDate });
  const normalizedPayment = normalizePayment(payment, tz);
  return {
    paymentRecord: payment,
    normalizedPayment: normalizedPayment,
    normalizedBill: normalizedBill,
    nextBillNormalized: nextBillNormalized,
    logEntries: logEntries,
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
  const audit = getAuditMeta_(identity, tz);
  const res = recordPaymentInContext_(ctx, data, identity, audit, false);

  appendMapped(sheetFor('Payments'), res.paymentRecord);
  appendLogsBatch_(identity, res.logEntries);

  const updatedBills = [res.normalizedBill];
  if (res.nextBillNormalized) updatedBills.push(res.nextBillNormalized);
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
  const audit = getAuditMeta_(identity, tz);
  const paymentsSheet = sheetFor('Payments');
  const paymentHeaders = sheetHeaders_(paymentsSheet);
  const paymentRows = [];
  const normalizedPayments = [];
  const updatedBillsMap = new Map();
  const allLogs = [];

  items.forEach(function (item) {
    const idemKey = String((item && item.idempotencyKey) || '').trim();
    if (idemKey) {
      const cached = CacheService.getScriptCache().get('ams-idem-' + idemKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed.bill) updatedBillsMap.set(String(parsed.bill.id), parsed.bill);
        if (parsed.nextBill) updatedBillsMap.set(String(parsed.nextBill.id), parsed.nextBill);
        if (parsed.payment) normalizedPayments.push(parsed.payment);
        return;
      }
    }
    const res = recordPaymentInContext_(ctx, item, identity, audit, true);
    paymentRows.push(rowFromRecord_(paymentHeaders, res.paymentRecord));
    normalizedPayments.push(res.normalizedPayment);
    updatedBillsMap.set(String(res.normalizedBill.id), res.normalizedBill);
    if (res.nextBillNormalized) updatedBillsMap.set(String(res.nextBillNormalized.id), res.nextBillNormalized);
    res.logEntries.forEach(function (entry) { allLogs.push(entry); });
    if (idemKey) {
      const singleResp = Object.assign({}, res.normalizedBill, {
        payment: res.normalizedPayment,
        bill: res.normalizedBill,
        ...(res.nextBillNormalized ? { nextBill: res.nextBillNormalized } : {}),
      });
      try { CacheService.getScriptCache().put('ams-idem-' + idemKey, JSON.stringify(singleResp), TOKEN_TTL_SECONDS); } catch (ignored) {}
    }
  });

  if (paymentRows.length) {
    paymentsSheet.getRange(paymentsSheet.getLastRow() + 1, 1, paymentRows.length, paymentHeaders.length).setValues(paymentRows);
  }
  flushReceiptCounterIfNeeded_(ctx);
  if (allLogs.length) appendLogsBatch_(identity, allLogs);

  return {
    count: normalizedPayments.length,
    bills: Array.from(updatedBillsMap.values()),
    payments: normalizedPayments,
  };
}

function saveMarks(data, identity) {
  const marks = Array.isArray(data.marks) ? data.marks : [data.record || data];
  if (!marks.length) throw new Error('There are no marks to save.');
  const tz = getSheetTimeZone_();
  const audit = getAuditMeta_(identity, tz);
  const settings = settingsMap();
  const oralByClass = parseJsonSetting(settings.oralMarksEnabledByClass, {});
  const subjectRows = records(sheetFor('Subjects_Config'));
  const subjectsInitialized = settings.Subjects_Config_Initialized === 'true' || settings.Subjects_Config_Initialized === true;
  const studentNames = getStudentNameMap_();

  const prepared = marks.map(function (source) {
    const mark = Object.assign({}, source);
    const written = Number(mark.written || 0);
    const oral = Number(mark.oral || 0);
    let subject = subjectRows.find(function (item) {
      return String(item.Class || '') === String(mark.className || '')
        && String(item.Subject || '').trim().toLowerCase() === String(mark.subject || '').trim().toLowerCase();
    });
    if (!subject && !subjectRows.length && !subjectsInitialized) {
      const cfg = DEFAULT_SUBJECTS.find(function (s) {
        return String(s.subject || '').trim().toLowerCase() === String(mark.subject || '').trim().toLowerCase();
      });
      if (cfg) {
        subject = { Class: mark.className, Subject: cfg.subject, Max_Written: cfg.maxWritten, Max_Oral: cfg.maxOral };
      }
    }
    if (!subject) throw new Error('This subject is not configured for the selected class.');
    const oralEnabled = oralByClass[mark.className] === true || Number(subject.Max_Oral || 0) > 0;
    const maxWritten = Number(subject.Max_Written || 100);
    const maxOral = oralEnabled ? (Number(subject.Max_Oral || 0) || Number(mark.maxOral || 50)) : 0;
    if (!mark.absent && (!Number.isFinite(written) || written < 0 || written > maxWritten)) throw new Error(mark.subject + ' Written marks must be between 0 and ' + maxWritten + '.');
    if (!mark.absent && oral > 0 && (!Number.isFinite(oral) || oral < 0 || oral > maxOral)) throw new Error(mark.subject + ' Oral marks must be between 0 and ' + maxOral + '.');
    mark.maxWritten = maxWritten;
    mark.maxOral = maxOral;
    mark.written = mark.absent ? 0 : written;
    mark.oral = (mark.absent || !oralEnabled) ? 0 : oral;
    mark.total = mark.written + mark.oral;
    mark.studentName = resolveStudentName_(mark.studentId, mark.studentName || studentNames[String(mark.studentId || '')]);
    return mark;
  });

  const marksSheet = sheetFor('Marks');
  const values = marksSheet.getDataRange().getValues();
  const headers = values.length ? values[0].map(function (h) { return String(h || '').trim(); }) : HEADERS.Marks.slice();
  const existingData = values.length > 1 ? values.slice(1) : [];
  const idCol = Math.max(0, headers.indexOf('Marks_ID'));
  const rowIndexById = new Map();
  existingData.forEach(function (row, idx) {
    const id = String(row[idCol] || '');
    if (id) rowIndexById.set(id, idx);
  });

  const newRows = [];
  const logEntries = [];
  const savedNormalized = [];
  let updatedExisting = false;

  prepared.forEach(function (mark) {
    const mapped = Object.assign(mapRecord('Marks', mark), audit);
    const id = String(mapped.Marks_ID || mark.id || '');
    if (rowIndexById.has(id)) {
      const idx = rowIndexById.get(id);
      const oldObj = rowToObject_(headers, existingData[idx]);
      existingData[idx] = rowFromRecord_(headers, mapped, existingData[idx]);
      updatedExisting = true;
      logEntries.push({
        action: 'Updated record',
        record: 'Marks/' + id,
        studentName: mapped.Student_Name,
        oldValue: JSON.stringify(oldObj),
        newValue: JSON.stringify(mapped),
      });
    } else {
      rowIndexById.set(id, existingData.length + newRows.length);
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
  if (newRows.length) {
    marksSheet.getRange(marksSheet.getLastRow() + 1, 1, newRows.length, headers.length).setValues(newRows);
  }
  if (logEntries.length) appendLogsBatch_(identity, logEntries);

  return { marks: savedNormalized, saved: savedNormalized.length };
}

function importResults(data, identity) {
  const marks = Array.isArray(data.marks) ? data.marks : [];
  if (!marks.length) throw new Error('No exam marks found in the imported file.');
  const marksSheet = sheetFor('Marks');
  const term = String(data.term || marks[0].term || 'First Term');
  const values = marksSheet.getDataRange().getValues();
  const headers = values.length ? values[0].map(function (h) { return String(h || '').trim(); }) : HEADERS.Marks.slice();
  const existingData = values.length > 1 ? values.slice(1) : [];
  const idCol = Math.max(0, headers.indexOf('Marks_ID'));
  const rowIndexById = new Map();
  existingData.forEach(function (row, idx) {
    const id = String(row[idCol] || '');
    if (id) rowIndexById.set(id, idx);
  });

  const newRows = [];
  const audit = getAuditMeta_(identity, getSheetTimeZone_());
  let updatedExisting = false;
  marks.forEach(function (source) {
    const mark = Object.assign({}, source, { term: source.term || term });
    if (!mark.id) mark.id = [mark.studentId, mark.term, mark.subject].join('-').replace(/\s+/g, '_');
    mark.written = mark.absent ? 0 : Number(mark.written || 0);
    mark.oral = mark.absent ? 0 : Number(mark.oral || 0);
    mark.total = mark.written + mark.oral;
    const mapped = Object.assign(mapRecord('Marks', mark), audit);
    if (rowIndexById.has(mark.id)) {
      const idx = rowIndexById.get(mark.id);
      existingData[idx] = rowFromRecord_(headers, mapped, existingData[idx]);
      updatedExisting = true;
    } else {
      rowIndexById.set(mark.id, existingData.length + newRows.length);
      newRows.push(rowFromRecord_(headers, mapped));
    }
  });

  if (updatedExisting && existingData.length) {
    marksSheet.getRange(2, 1, existingData.length, headers.length).setValues(existingData);
  }
  if (newRows.length) {
    marksSheet.getRange(marksSheet.getLastRow() + 1, 1, newRows.length, headers.length).setValues(newRows);
  }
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
  logActivity(identity, 'Cleared Exam Marks', 'Marks/' + term, String(all.length), String(kept.length));
  return { cleared: all.length - kept.length, term: term };
}

function listUsers() {
  return records(sheetFor('Users')).map(function (u) {
    return {
      id: String(u.User_ID),
      name: String(u.Name || ''),
      role: String(u.Role || 'Admin'),
      active: u.Active === undefined || u.Active === '' ? true : (u.Active === true || String(u.Active).toLowerCase() !== 'false'),
      lastLogin: String(u.Last_Login || ''),
    };
  });
}

function saveUser(data, identity) {
  const sheet = sheetFor('Users');
  const all = records(sheet);
  const id = String(data.id || '').trim();
  const existing = id ? findByKey(sheet, 'User_ID', id) : null;
  if (existing) {
    const cur = existing.record;
    const nextName = data.name !== undefined ? String(data.name).trim() : String(cur.Name || '');
    const nextRole = data.role !== undefined ? String(data.role).trim() : String(cur.Role || 'Admin');
    const nextActive = data.active !== undefined ? (data.active ? 'true' : 'false') : String(cur.Active === '' ? 'true' : cur.Active);
    if (!nextName) throw new Error('User name cannot be empty.');
    if (cur.Role === 'Owner' && (nextRole !== 'Owner' || nextActive === 'false')) {
      const otherOwners = all.filter(function (u) {
        return u.Role === 'Owner' && String(u.User_ID) !== id && String(u.Active).toLowerCase() !== 'false';
      });
      if (!otherOwners.length) throw new Error('At least one active Owner account must remain.');
    }
    let nextHash = String(cur.Password_Hash || '');
    if (data.password) {
      if (String(data.password).length < 6) throw new Error('Password must be at least 6 characters.');
      const salt = Utilities.getUuid();
      nextHash = salt + '$' + hashPassword(salt, String(data.password));
    }
    const headers = sheetHeaders_(sheet);
    const updatedRow = rowFromRecord_(headers, {
      Name: nextName,
      Role: nextRole,
      Password_Hash: nextHash,
      Active: nextActive,
      Last_Login: String(cur.Last_Login || ''),
    }, existing.rawRow);
    sheet.getRange(existing.row, 1, 1, headers.length).setValues([updatedRow]);
    logActivity(identity, 'Updated user', 'Users/' + id, cur.Name + ' (' + cur.Role + ')', nextName + ' (' + nextRole + ')');
    return { id: id, name: nextName, role: nextRole, active: nextActive !== 'false', lastLogin: String(cur.Last_Login || '') };
  }
  const name = String(data.name || '').trim();
  const role = String(data.role || 'Admin').trim();
  const password = String(data.password || '');
  if (!name || password.length < 6) throw new Error('Provide a user name and password (at least 6 characters).');
  if (all.some(function (u) { return String(u.Name || '').trim().toLowerCase() === name.toLowerCase(); })) {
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
  const audit = getAuditMeta_(identity, tz);
  let remainingToAllocate = amount;
  const newPaymentRecords = [];
  const newPaymentRows = [];
  const updatedBillsMap = new Map();
  const logEntries = [];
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
      Object.assign(created, audit);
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
    }, audit);
    const savedIdx = writeBillEntryInContext_(ctx, billEntry, nextBill);
    const savedEntry = { rowIndex: savedIdx, record: nextBill };
    ctx.billsByLedgerId.set(String(nextBill.Ledger_ID), savedEntry);
    ctx.billsByStudentMonth.set(sid + '|' + month, savedEntry);

    const normalizedBill = Object.assign(normalizeBill(nextBill, tz), { paymentDate: paymentDate });
    updatedBillsMap.set(String(normalizedBill.id), normalizedBill);

    const payment = Object.assign({
      Payment_ID: Utilities.getUuid(),
      Family_ID: familyId,
      Student_ID: sid,
      Student_Name: studentName,
      Month_Year: month,
      Amount: pay,
      Date: paymentDate,
      Receipt_No: bill.Receipt_No,
    }, audit);
    newPaymentRecords.push(normalizePayment(payment, tz));
    newPaymentRows.push(rowFromRecord_(paymentHeaders, payment));
    logEntries.push({
      action: 'Recorded payment',
      record: 'Monthly_Billing/' + bill.Ledger_ID,
      studentName: studentName,
      oldValue: oldStr,
      newValue: JSON.stringify(Object.assign({}, nextBill, { paidNow: pay, paymentDate: paymentDate, paymentId: payment.Payment_ID })),
    });
    const nextMonthBill = syncNextMonthArrears_(sid, month, ctx, identity);
    if (nextMonthBill) updatedBillsMap.set(String(nextMonthBill.id), nextMonthBill);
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

  const audit = getAuditMeta_(identity, ctx.tz);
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
    Object.assign(fresh, audit);
    rows[entry.rowIndex] = rowFromRecord_(headers, fresh, rows[entry.rowIndex]);
    updatedCount += 1;
  });

  if (updatedCount > 0 && rows.length) {
    billing.getRange(2, 1, rows.length, headers.length).setValues(rows);
    flushReceiptCounterIfNeeded_(ctx);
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
  const audit = getAuditMeta_(identity, tz);
  if (b) {
    const nextRecv = Math.max(0, Number(b.Received || 0) - Number(rec.Amount || 0));
    const totalPayable = Number(b.Total_Payable || 0);
    const nextRem = totalPayable < 0 ? (totalPayable - nextRecv) : Math.max(0, totalPayable - nextRecv);
    const status = nextRem <= 0 && totalPayable !== 0 ? 'Paid' : nextRecv > 0 ? 'Partial' : 'Unpaid';
    upsert(ledger, Object.assign({}, b, { Student_Name: studentName, Month_Year: recMonth, Received: nextRecv, Remaining: nextRem, Payment_Status: status }, audit), null, b.Ledger_ID, 'Ledger_ID');
    syncNextMonthArrears_(rec.Student_ID, recMonth, null, identity);
  }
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
  const audit = getAuditMeta_(identity, tz);
  const updatedRow = rowFromRecord_(headers, Object.assign({
    Student_Name: studentName,
    Amount: newAmount,
    Date: newDate || normalizeIsoDate_(oldRec.Date, tz),
  }, audit), found.rawRow);
  sheet.getRange(found.row, 1, 1, headers.length).setValues([updatedRow]);

  const ledger = sheetFor('Monthly_Billing');
  const recMonth = normalizeMonthLabel_(oldRec.Month_Year, tz);
  const b = findStudentBill_(records(ledger), oldRec.Student_ID, recMonth, tz);
  if (b) {
    const nextRecv = Math.max(0, Number(b.Received || 0) + diff);
    const totalPayable = Number(b.Total_Payable || 0);
    const nextRem = totalPayable < 0 ? (totalPayable - nextRecv) : Math.max(0, totalPayable - nextRecv);
    const status = nextRem <= 0 && totalPayable !== 0 ? 'Paid' : nextRecv > 0 ? 'Partial' : 'Unpaid';
    upsert(ledger, Object.assign({}, b, { Student_Name: studentName, Month_Year: recMonth, Received: nextRecv, Remaining: nextRem, Payment_Status: status }, audit), null, b.Ledger_ID, 'Ledger_ID');
    syncNextMonthArrears_(oldRec.Student_ID, recMonth, null, identity);
  }
  logActivity(identity, 'Edited payment', 'Payments/' + paymentId, JSON.stringify(oldRec), JSON.stringify({ amount: newAmount, date: newDate }), studentName);
  return { updated: paymentId };
}

function readmitStudent(data, identity) {
  const tz = getSheetTimeZone_();
  const studentId = String(data.studentId || data.id || '');
  const sheet = sheetFor('Students');
  const found = findByKey(sheet, 'Student_ID', studentId);
  if (!found) throw new Error('Student not found.');
  const audit = getAuditMeta_(identity, tz);
  const next = Object.assign({}, found.record, {
    Status: 'Active',
    Class: data.className || found.record.Class,
    Roll_No: data.rollNo !== undefined ? data.rollNo : found.record.Roll_No,
    Leaving_Reason: '',
  }, audit);
  upsert(sheet, next, null, studentId, 'Student_ID');
  logActivity(identity, 'Student Re-admitted', 'Students/' + studentId, JSON.stringify(found.record), JSON.stringify(next), next.Name);
  return normalizeStudent(next, null, null, tz);
}

function saveSettings(data, identity) {
  const settings = data.settings || {};
  const ownerOnly = ['classOrder', 'schoolName', 'schoolAddress', 'schoolPhone', 'sessionLabel', 'sessionStartMonth', 'logo', 'regNoFormat', 'numberingPrefix', 'rollNoRule', 'familyIdFormat', 'receiptCounter', 'sessionTimeoutMinutes', 'rememberMe'];
  if (identity.role !== 'Owner' && Object.keys(settings).some(function (key) { return ownerOnly.indexOf(key) >= 0; })) {
    throw new Error('Only the Owner can change one or more of these settings.');
  }
  const adminAllowed = ['feeRates', 'feeRateHistory', 'paperFundRates', 'examFeeRates', 'paperFundMonths', 'examFeeMonths', 'siblingDiscountEnabled', 'siblingDiscountChild', 'siblingDiscountPercent', 'maxDiscountPercent', 'noFeeStatuses', 'subjectsByClass', 'oralMarksEnabledByClass', 'grades', 'passPercentage', 'overallPassPercentage', 'subjectPassPercentage', 'defaultSubjectPassPercent', 'failedStudentsGetPosition', 'termNames', 'absentRule', 'slipsPerPage', 'resultCardsPerPage', 'dueDateDay', 'urduSlipNote', 'showUrduSlipNote', 'schoolHeaderText'];
  if (identity.role !== 'Owner' && Object.keys(settings).some(function (key) { return adminAllowed.indexOf(key) < 0; })) {
    throw new Error('This setting is not available to Admin.');
  }
  const tz = getSheetTimeZone_();
  const audit = getAuditMeta_(identity, tz);
  const logEntries = [];

  if (settings.subjectsByClass) saveSubjectsConfig({ subjectsByClass: settings.subjectsByClass }, identity);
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
      const nextRec = Object.assign({
        Class: className,
        Base_Tuition_Fee: nextBase,
        Paper_Fund_Rate: nextPaper,
        Exam_Fee_Rate: nextExam,
      }, audit);
      if (existingEntry) {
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
    const k = String(existingSData[i][keyCol] || '');
    if (!k) continue;
    if (!rowIndicesByKey[k]) rowIndicesByKey[k] = [];
    rowIndicesByKey[k].push(i);
  }

  const newSettingsRows = [];
  let updatedSettingsSheet = false;
  const rowsToDelete = [];
  Object.keys(settings).forEach(function (key) {
    if (key === 'dailyAutoBackupEnabled' || key === 'backupFolderName') return;
    const value = typeof settings[key] === 'string' ? settings[key] : JSON.stringify(settings[key]);
    const matches = rowIndicesByKey[key] || [];
    const old = matches.length ? String(existingSData[matches[matches.length - 1]][valCol] ?? '') : '';
    const recordObj = Object.assign({ Key: key, Value: value }, audit);
    if (matches.length) {
      const targetIdx = matches[0];
      existingSData[targetIdx] = rowFromRecord_(sHeaders, recordObj, existingSData[targetIdx]);
      updatedSettingsSheet = true;
      for (let d = 1; d < matches.length; d += 1) {
        rowsToDelete.push(matches[d] + 2);
      }
    } else {
      newSettingsRows.push(rowFromRecord_(sHeaders, recordObj));
    }
    logEntries.push({
      action: 'Updated setting',
      record: 'Settings/' + key,
      oldValue: old,
      newValue: value,
    });
  });

  if (updatedSettingsSheet && existingSData.length) {
    sheet.getRange(2, 1, existingSData.length, sHeaders.length).setValues(existingSData);
  }
  if (rowsToDelete.length) {
    rowsToDelete.sort(function (a, b) { return b - a; }).forEach(function (r) { sheet.deleteRow(r); });
  }
  if (newSettingsRows.length) {
    sheet.getRange(sheet.getLastRow() + 1, 1, newSettingsRows.length, sHeaders.length).setValues(newSettingsRows);
  }
  if (logEntries.length) appendLogsBatch_(identity, logEntries);
  SpreadsheetApp.flush();
  return settings;
}

function saveSubjectsConfig(data, identity) {
  const config = data.subjectsByClass || {};
  const sheet = sheetFor('Subjects_Config');
  const headers = sheetHeaders_(sheet);
  const audit = getAuditMeta_(identity, getSheetTimeZone_());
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
      rows.push(rowFromRecord_(headers, Object.assign({
        Class: className,
        Subject: name,
        Max_Written: written,
        Max_Oral: oral,
        Order: index + 1,
      }, audit)));
    });
  });
  const oldValue = JSON.stringify(records(sheet));
  if (sheet.getLastRow() > 1) sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).clearContent();
  if (rows.length) sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
  const settings = sheetFor('Settings');
  const initialized = findByKey(settings, 'Key', 'Subjects_Config_Initialized');
  if (!initialized) {
    appendMapped(settings, { Key: 'Subjects_Config_Initialized', Value: 'true' });
  } else if (String(initialized.record.Value || '') !== 'true') {
    setCellByHeader_(settings, initialized.row, 'Value', 'true');
  }
  logActivity(identity, 'Updated class subjects', 'Subjects_Config', oldValue, JSON.stringify(rows));
  return { saved: rows.length };
}

function promoteClass(data, identity) {
  const source = String(data.fromClass || '');
  const target = String(data.toClass || '');
  const held = (data.holdStudentIds || []).map(String);
  if (!source || !target || source === target) throw new Error('Choose different from and to classes.');
  const sheet = sheetFor('Students');
  const headers = sheetHeaders_(sheet);
  const values = sheet.getDataRange().getValues();
  const dataRows = values.length > 1 ? values.slice(1) : [];
  const audit = getAuditMeta_(identity, getSheetTimeZone_());
  const promoted = [];
  const logEntries = [];
  let changed = false;

  for (let i = 0; i < dataRows.length; i += 1) {
    const obj = rowToObject_(headers, dataRows[i]);
    if (obj.Class === source && obj.Status === 'Active' && held.indexOf(String(obj.Student_ID)) < 0) {
      const old = JSON.stringify(obj);
      const next = Object.assign({}, obj, { Class: target, Roll_No: '' }, audit);
      dataRows[i] = rowFromRecord_(headers, next, dataRows[i]);
      promoted.push(next);
      logEntries.push({
        action: 'Promoted student',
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
    appendLogsBatch_(identity, logEntries);
  }
  return promoted;
}

function setStatus(data, identity) {
  const status = String(data.status || '');
  if (!['Passed Out', 'Left School', 'Active'].includes(status)) throw new Error('Choose Passed Out, Left School or Active.');
  if (status === 'Left School' && !String(data.reason || '').trim()) throw new Error('Enter a reason for leaving school.');
  const sheet = sheetFor('Students');
  const found = findByKey(sheet, 'Student_ID', String(data.studentId || ''));
  if (!found) throw new Error('Student not found.');
  const audit = getAuditMeta_(identity, getSheetTimeZone_());
  const next = Object.assign({}, found.record, { Status: status, Status_Date: new Date().toISOString(), Leaving_Reason: String(data.reason || '') }, audit);
  upsert(sheet, next, null, next.Student_ID, 'Student_ID');
  logActivity(identity, 'Changed student status', 'Students/' + next.Student_ID, JSON.stringify(found.record), JSON.stringify(next), next.Name);
  return next;
}

function deleteStudent(data, identity) {
  requireRole(identity, ['Owner']);
  const sheet = sheetFor('Students');
  const found = findByKey(sheet, 'Student_ID', String(data.studentId || ''));
  if (!found) throw new Error('Student not found.');
  sheet.deleteRow(found.row);
  logActivity(identity, 'Deleted student', 'Students/' + data.studentId, JSON.stringify(found.record), '', found.record.Name || '');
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
  const settingsRows = Object.keys(settings).map(function (key) {
    return {
      Key: key,
      Value: typeof settings[key] === 'string' ? settings[key] : JSON.stringify(settings[key]),
    };
  });
  replaceBackupRows('Settings', settingsRows);
  const tz = getSheetTimeZone_();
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
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Open the school Google Sheet before locking.');
  const dataTabs = Object.keys(HEADERS);
  let lockedCount = 0;
  dataTabs.forEach(function (name) {
    const sheet = sheetFor(name);
    try { sheet.setFrozenRows(1); } catch (ignored) {}
    formatTextColumns_(sheet);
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
  logActivity({ name: 'Sheet Menu (Owner)', role: 'Owner' }, 'Locked Google Sheet (App-Only Mode)', 'All Data Tabs', '', lockedCount + ' tabs protected');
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

  const checkHeaders = ['Issue_Type', 'Sheet', 'Record', 'Details', 'Checked_At'];
  let checkSheetObj = ss.getSheetByName('Sheet_Check');
  if (!checkSheetObj) checkSheetObj = ss.insertSheet('Sheet_Check');
  ensureHeader(checkSheetObj, checkHeaders);
  try { checkSheetObj.setFrozenRows(1); } catch (ignored) {}
  if (checkSheetObj.getLastRow() > 1) {
    checkSheetObj.getRange(2, 1, checkSheetObj.getLastRow() - 1, checkHeaders.length).clearContent();
  }
  if (issues.length) {
    const outRows = issues.map(function (item) { return rowFromRecord_(checkHeaders, item); });
    checkSheetObj.getRange(2, 1, outRows.length, checkHeaders.length).setValues(outRows);
  }
  logActivity({ name: 'Sheet Menu (Owner)', role: 'Owner' }, 'Checked Sheet integrity', 'Sheet_Check', '', issues.length + ' issues found; ' + backfilledNames + ' student names filled');
  SpreadsheetApp.flush();
  try {
    const ui = SpreadsheetApp.getUi();
    ui.alert('Sheet Integrity Check Complete', issues.length ? (issues.length + ' issue(s) written to the Sheet_Check tab.') : 'All checks passed! Zero issues found.', ui.ButtonSet.OK);
  } catch (ignored) {}
  return { issueCount: issues.length, issues: issues, checkedAt: checkedAt, backfilledNames: backfilledNames };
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
  return backupNow({ name: 'Auto-Backup (Daily)', role: 'Owner' });
}

function enableDailyAutoBackup(identity) {
  const existing = ScriptApp.getProjectTriggers();
  existing.forEach(function (t) {
    if (t.getHandlerFunction() === 'runScheduledDailyBackup') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('runScheduledDailyBackup').timeBased().everyDays(1).atHour(23).create();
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
  return { enabled: false };
}

function normalizeSettings(settings) {
  const stringSettingKeys = [
    'schoolName', 'schoolHeaderText', 'schoolAddress', 'schoolPhone',
    'sessionLabel', 'sessionStartMonth', 'logo', 'regNoFormat',
    'numberingPrefix', 'rollNoRule', 'familyIdFormat', 'urduSlipNote',
    'absentRule', 'address', 'phone', 'session',
    'lastAutoBackupAt', 'lastBackupUrl', 'backupFolderUrl', 'sheetLockedAt', 'backupFolderName',
  ];
  const decoded = {};
  Object.keys(settings).forEach(function (key) {
    const value = settings[key];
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
  records(sheetFor('Fee_Structure')).forEach(function (row) {
    if (!row.Class) return;
    feeRates[row.Class] = Number(row.Base_Tuition_Fee || 0);
    paperFundRates[row.Class] = Number(row.Paper_Fund_Rate || 0);
    examFeeRates[row.Class] = Number(row.Exam_Fee_Rate || 0);
  });
  const subjectRows = records(sheetFor('Subjects_Config'));
  const subjectsByClass = {};
  SCHOOL_CLASSES.forEach(function (className) { subjectsByClass[className] = []; });
  subjectRows.forEach(function (row, index) {
    const className = String(row.Class || '');
    if (!subjectsByClass[className]) subjectsByClass[className] = [];
    subjectsByClass[className].push({
      subject: String(row.Subject || ''),
      maxWritten: Number(row.Max_Written || 0),
      maxOral: Number(row.Max_Oral || 0),
      order: Number(row.Order || index + 1),
    });
  });
  if (!subjectRows.length && settings.Subjects_Config_Initialized !== 'true' && settings.Subjects_Config_Initialized !== true) {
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
  const parsedGrades = parseJsonSetting(settings.Grade_Bands, defaultGrades);
  return Object.assign({
    paperFundMonths: parseJsonSetting(settings.Paper_Fund_Months, ['October', 'January', 'April']),
    paperFundRate: Number(settings.Paper_Fund_Rate || 500),
    examFeeRate: Number(settings.Exam_Fee_Rate || 0),
    examFeeMonths: parseJsonSetting(settings.Exam_Fee_Months, []),
    slipsPerPage: Number(settings.Slips_Per_Page || 4),
    grades: Array.isArray(parsedGrades) && parsedGrades.length ? parsedGrades : defaultGrades,
    feeRates: feeRates,
    paperFundRates: paperFundRates,
    examFeeRates: examFeeRates,
    subjectsByClass: subjectsByClass,
    urduSlipNote: settings.Urdu_Slip_Note || '',
  }, decoded);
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
  return { id: row.Marks_ID, studentId: String(row.Student_ID), className: row.Class, session: String(row.Session || ''), term: row.Term_Type, subject: row.Subject, written: Number(row.Written || 0), oral: Number(row.Oral || 0), total: Number(row.Total || 0), position: Number(row.Position || 0), absent: row.Absent === true || String(row.Absent).toLowerCase() === 'true', wholeTermAbsent: row.Whole_Term_Absent === true || String(row.Whole_Term_Absent).toLowerCase() === 'true' };
}

function normalizePayment(row, tz) {
  return {
    id: row.Payment_ID,
    familyId: String(row.Family_ID || ''),
    studentId: String(row.Student_ID),
    month: normalizeMonthLabel_(row.Month_Year, tz),
    amount: Number(row.Amount || 0),
    date: normalizeIsoDate_(row.Date, tz),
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
    Marks: { Marks_ID: record.Marks_ID || record.id, Student_ID: record.Student_ID || record.studentId, Student_Name: studentName, Class: record.Class || record.className, Session: record.Session || record.session || String(new Date().getFullYear()), Term_Type: record.Term_Type || record.term, Subject: record.Subject || record.subject, Written: record.Written ?? record.written ?? 0, Oral: record.Oral ?? record.oral ?? 0, Total: record.Total ?? record.total ?? 0, Position: record.Position ?? record.position ?? 0, Absent: record.Absent ?? record.absent ?? false, Whole_Term_Absent: record.Whole_Term_Absent ?? record.wholeTermAbsent ?? false },
    Payments: { Payment_ID: record.Payment_ID || record.id, Family_ID: record.Family_ID || record.familyId, Student_ID: record.Student_ID || record.studentId, Student_Name: studentName, Month_Year: record.Month_Year || record.month, Amount: record.Amount ?? record.amount ?? 0, Date: record.Date || record.date, Receipt_No: record.Receipt_No || record.receiptNo || '' },
    Families: { Family_ID: record.Family_ID || record.familyId || record.id, Father_Name: record.Father_Name || record.fatherName, Contact_No: record.Contact_No || record.contactNo, Address: record.Address || record.address, Created_On: record.Created_On || record.createdOn || new Date().toISOString() },
    Fee_Structure: { Class: record.Class || record.className, Base_Tuition_Fee: record.Base_Tuition_Fee ?? record.baseTuitionFee ?? 0, Paper_Fund_Rate: record.Paper_Fund_Rate ?? record.paperFundRate ?? 0, Exam_Fee_Rate: record.Exam_Fee_Rate ?? record.examFeeRate ?? 0 },
    Subjects_Config: { Class: record.Class || record.className, Subject: record.Subject || record.subject, Max_Written: record.Max_Written ?? record.maxWritten ?? 100, Max_Oral: record.Max_Oral ?? record.maxOral ?? 50, Order: record.Order ?? record.order ?? 1 },
  };
  return mapping[sheetName] || record;
}

function sheetHeaders_(sheet) {
  const sheetName = sheet.getName();
  if (_headersCache[sheetName]) return _headersCache[sheetName];
  const lastCol = Math.max(sheet.getLastColumn(), 1);
  if (sheet.getLastRow() >= 1) {
    const row = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h || '').trim(); });
    if (row.some(Boolean)) {
      _headersCache[sheetName] = row;
      return row;
    }
  }
  const fallback = (HEADERS[sheetName] || []).slice();
  _headersCache[sheetName] = fallback;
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
  const sheetName = sheet.getName();
  const keyHeader = keyHeaderArg || KEY_HEADER_BY_SHEET[sheetName] || HEADERS[sheetName][0];
  const keyValue = String(key || record[keyHeader] || record.Student_ID || record.Ledger_ID || record.Marks_ID || record.Payment_ID || record.Class || '');
  const found = findByKey(sheet, keyHeader, keyValue);
  const old = found ? JSON.stringify(found.record) : '';
  const headers = sheetHeaders_(sheet);
  const payload = identity ? Object.assign({}, record, getAuditMeta_(identity, getSheetTimeZone_())) : record;
  const values = rowFromRecord_(headers, payload, found ? found.rawRow : null);
  if (found) sheet.getRange(found.row, 1, 1, values.length).setValues([values]);
  else sheet.appendRow(values);
  if (identity) logActivity(identity, found ? 'Updated record' : 'Created record', sheetName + '/' + keyValue, old, JSON.stringify(payload), payload.Student_Name || payload.Name);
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
  if (headers.some(Boolean)) _headersCache[sheet.getName()] = headers;
  if (values.length < 2) return [];
  return values.slice(1).filter(function (row) { return row.some(function (value) { return value !== ''; }); }).map(function (row) {
    return rowToObject_(headers, row);
  });
}

function sheetFor(name) {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) throw new Error('The school spreadsheet is not available.');
  let sheet = spreadsheet.getSheetByName(name);
  if (!sheet && HEADERS[name]) {
    sheet = spreadsheet.insertSheet(name);
    ensureHeader(sheet, HEADERS[name]);
    _ensuredSheets[name] = true;
    return sheet;
  }
  if (!sheet) throw new Error('The school sheet “' + name + '” could not be found.');
  if (!_ensuredSheets[name]) {
    let cached = null;
    try { cached = CacheService.getScriptCache().get('ams-hdr-' + VERSION + '-' + name); } catch (ignored) {}
    if (cached === '1') {
      _ensuredSheets[name] = true;
    } else {
      ensureHeader(sheet, HEADERS[name] || []);
      _ensuredSheets[name] = true;
    }
  }
  return sheet;
}

function ensureHeader(sheet, expectedHeaders) {
  if (!expectedHeaders || !expectedHeaders.length) return;
  const sheetName = sheet.getName();
  const lastCol = sheet.getLastColumn();
  if (sheet.getLastRow() === 0 || lastCol === 0) {
    sheet.getRange(1, 1, 1, expectedHeaders.length).setValues([expectedHeaders]);
    _headersCache[sheetName] = expectedHeaders.slice();
    try { CacheService.getScriptCache().put('ams-hdr-' + VERSION + '-' + sheetName, '1', TOKEN_TTL_SECONDS); } catch (ignored) {}
    return;
  }
  const current = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h || '').trim(); });
  if (!current.some(Boolean)) {
    sheet.getRange(1, 1, 1, expectedHeaders.length).setValues([expectedHeaders]);
    _headersCache[sheetName] = expectedHeaders.slice();
    try { CacheService.getScriptCache().put('ams-hdr-' + VERSION + '-' + sheetName, '1', TOKEN_TTL_SECONDS); } catch (ignored) {}
    return;
  }
  // Preserve existing column order and custom extra columns; only append missing expected headers at the end
  const existingSet = new Set(current.filter(Boolean));
  const missing = expectedHeaders.filter(function (h) { return !existingSet.has(h); });
  if (missing.length) {
    sheet.getRange(1, current.length + 1, 1, missing.length).setValues([missing]);
    _headersCache[sheetName] = current.concat(missing);
  } else {
    _headersCache[sheetName] = current;
  }
  try { CacheService.getScriptCache().put('ams-hdr-' + VERSION + '-' + sheetName, '1', TOKEN_TTL_SECONDS); } catch (ignored) {}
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
  if (headers.some(Boolean)) _headersCache[sheet.getName()] = headers;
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
    const textCols = ['Student_ID', 'Family_ID', 'Roll_No', 'Month_Year', 'Ledger_ID', 'Payment_ID', 'Marks_ID', 'Receipt_No'];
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
  if (headers.some(Boolean)) _headersCache[sheet.getName()] = headers;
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
  const parts = stored.split('$');
  return parts.length === 2 && hashPassword(parts[0], password) === parts[1];
}

function parseJsonSetting(value, fallback) {
  try { return JSON.parse(value); } catch (ignored) { return fallback; }
}
