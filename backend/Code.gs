const VERSION = '2.0.0';
const BACKUP_FOLDER_NAME = 'AMS School Backups';
const MAX_DRIVE_BACKUPS = 60;
const TOKEN_TTL_SECONDS = 21600;
const HEADERS = {
  Families: ['Family_ID', 'Father_Name', 'Contact_No', 'Address', 'Created_On'],
  Students: ['Student_ID', 'Name', 'Sex', 'Family_ID', 'Class', 'Roll_No', 'Admission_Date', 'Exemption_Status', 'Discount_Percent', 'Photo_Link', 'Status', 'Status_Date', 'Leaving_Reason'],
  Fee_Structure: ['Class', 'Base_Tuition_Fee', 'Paper_Fund_Rate', 'Exam_Fee_Rate'],
  Settings: ['Key', 'Value'],
  Monthly_Billing: ['Ledger_ID', 'Student_ID', 'Month_Year', 'Tuition', 'Sibling_Discount', 'Paper_Fund', 'Exam_Fee', 'Other', 'Arrears', 'Total_Payable', 'Received', 'Remaining', 'Payment_Status', 'Receipt_No'],
  Payments: ['Payment_ID', 'Family_ID', 'Student_ID', 'Month_Year', 'Amount', 'Date', 'Receipt_No'],
  Subjects_Config: ['Class', 'Subject', 'Max_Written', 'Max_Oral', 'Order'],
  Marks: ['Marks_ID', 'Student_ID', 'Class', 'Session', 'Term_Type', 'Subject', 'Written', 'Oral', 'Total', 'Position', 'Absent', 'Whole_Term_Absent'],
  Users: ['User_ID', 'Name', 'Role', 'Password_Hash', 'Active', 'Last_Login'],
  Activity_History: ['Log_ID', 'Time', 'User', 'Action', 'Record', 'Old_Value', 'New_Value'],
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

function normalizeMonthLabel_(value) {
  if (value === null || value === undefined || value === '') return '';
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, getSheetTimeZone_(), 'MMMM yyyy');
  }
  const text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}T/.test(text)) {
    const d = new Date(text);
    if (!isNaN(d.getTime())) return Utilities.formatDate(d, getSheetTimeZone_(), 'MMMM yyyy');
  }
  return text;
}

function normalizeIsoDate_(value) {
  if (value === null || value === undefined || value === '') return '';
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, getSheetTimeZone_(), 'yyyy-MM-dd');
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

function updatePaymentDate(data, identity) {
  const studentId = String(data.studentId || '').trim();
  const month = normalizeMonthLabel_(data.month || '');
  const date = normalizeIsoDate_(data.date || '');
  if (!studentId || !month || !date) throw new Error('Choose a payment date to save.');
  const sheet = sheetFor('Payments');
  const matching = records(sheet).filter(function (payment) {
    return String(payment.Student_ID) === studentId && normalizeMonthLabel_(payment.Month_Year) === month;
  });
  if (!matching.length) throw new Error('There is no recorded payment for this bill to update.');
  const payment = matching[matching.length - 1];
  const found = findByKey(sheet, 1, payment.Payment_ID);
  const oldDate = normalizeIsoDate_(payment.Date);
  sheet.getRange(found.row, 6).setValue(date);
  logActivity(identity, 'Updated payment date', 'Payments/' + payment.Payment_ID, String(oldDate), date);
  return { updated: true, date: date };
}

function doGet(event) {
  const action = String(event.parameter.action || '');
  const callback = String(event.parameter.callback || '');
  if (action === 'ping') {
    const status = { ok: true, version: VERSION, sheetsReady: false, hasOwner: false, hasAdmin: false };
    try {
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      const userSheet = ss && ss.getSheetByName('Users');
      if (userSheet) {
        status.sheetsReady = true;
        const users = records(userSheet);
        status.hasOwner = users.some(function (u) { return String(u.Role || '').trim() === 'Owner' && String(u.Active).toLowerCase() !== 'false'; });
        status.hasAdmin = users.some(function (u) { return String(u.Role || '').trim() === 'Admin' && String(u.Active).toLowerCase() !== 'false'; });
      }
    } catch (ignored) {}
    return jsonResponse(status, callback);
  }
  if (!callback) return jsonResponse({ ok: false, error: 'Use the school app or include a JSONP callback.' });
  try {
    const identity = authenticate(event.parameter.token || '');
    if (action === 'getHistory') requireRole(identity, ['Owner']);
    if (action === 'getStudents' || action === 'getAllData' || action === 'getHistory' || action === 'getFeeRegister' || action === 'getResults') {
      return jsonResponse({ ok: true, data: readAction(action, event.parameter, identity) }, callback);
    }
    throw new Error('Unknown read action.');
  } catch (error) {
    return jsonResponse({ ok: false, error: error.message }, callback);
  }
}

function doPost(event) {
  let request;
  try {
    request = JSON.parse(event.postData.contents || '{}');
    const action = String(request.action || '');
    if (action === 'login') return jsonResponse({ ok: true, data: login(request.data || {}) });
    const identity = authenticate(request.token || '');
    if (action === 'getAllData' || action === 'getStudents' || action === 'getHistory' || action === 'getFeeRegister' || action === 'getResults') {
      if (action === 'getHistory') requireRole(identity, ['Owner']);
      return jsonResponse({ ok: true, data: readAction(action, request.data || {}, identity) });
    }
    const result = writeAction(action, request.data || {}, identity);
    return jsonResponse({ ok: true, data: result });
  } catch (error) {
    return jsonResponse({ ok: false, error: error.message || 'The request could not be completed.' });
  }
}

function setupSchoolSheets() {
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
    ['Grade_Bands', JSON.stringify([{ grade: 'A+', minimum: 80 }, { grade: 'A', minimum: 70 }, { grade: 'B', minimum: 60 }, { grade: 'C', minimum: 50 }, { grade: 'D', minimum: 40 }, { grade: 'F', minimum: 0 }])],
  ];
  const settings = spreadsheet.getSheetByName('Settings');
  defaults.forEach(function (pair) { if (!findByKey(settings, 1, pair[0])) settings.appendRow(pair); });
  seedFeeStructure();
  seedSubjectsConfig();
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
    sheet.appendRow([Utilities.getUuid(), name, 'Owner', salt + '$' + hashPassword(salt, password), 'true', '']);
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
  sheet.appendRow([Utilities.getUuid(), name, 'Admin', salt + '$' + hashPassword(salt, password), 'true', '']);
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
  Object.keys(rates).forEach(function (className) {
    if (!records(sheet).some(function (row) { return row.Class === className; })) sheet.appendRow([className, rates[className], 500, 0]);
  });
}

function seedSubjectsConfig() {
  const sheet = sheetFor('Subjects_Config');
  const settings = sheetFor('Settings');
  if (records(sheet).length || findByKey(settings, 1, 'Subjects_Config_Initialized')) return;
  const rows = [];
  SCHOOL_CLASSES.forEach(function (className) {
    DEFAULT_SUBJECTS.forEach(function (subject, index) {
      rows.push([className, subject.subject, subject.maxWritten, subject.maxOral, index + 1]);
    });
  });
  sheet.getRange(2, 1, rows.length, HEADERS.Subjects_Config.length).setValues(rows);
  settings.appendRow(['Subjects_Config_Initialized', 'true']);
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
  const found = findByKey(userSheet, 1, user.User_ID);
  if (found) userSheet.getRange(found.row, 6).setValue(new Date().toISOString());
  const token = Utilities.getUuid() + Utilities.getUuid();
  CacheService.getScriptCache().put('ams-session-' + token, JSON.stringify({ id: user.User_ID, name: user.Name, role: user.Role }), TOKEN_TTL_SECONDS);
  return { token: token, name: user.Name, role: user.Role };
}

function readAction(action, params, identity) {
  const familyRows = records(sheetFor('Families'));
  const familiesById = {};
  familyRows.forEach(function (fam) {
    familiesById[String(fam.Family_ID || '')] = fam.Father_Name || '';
  });
  if (action === 'getStudents') return records(sheetFor('Students')).filter(function (student) {
    return !params.className || student.Class === params.className;
  }).map(function (row) { return normalizeStudent(row, familiesById); });
  if (action === 'getHistory') return records(sheetFor('Activity_History')).map(function (entry) {
    return { id: entry.Log_ID, time: normalizeTimestamp_(entry.Time), user: entry.User, action: entry.Action, record: entry.Record, oldValue: entry.Old_Value, newValue: entry.New_Value };
  });
  if (action === 'getFeeRegister') {
    const targetMonth = normalizeMonthLabel_(params.month || '');
    return records(sheetFor('Monthly_Billing')).filter(function (bill) {
      return (!targetMonth || normalizeMonthLabel_(bill.Month_Year) === targetMonth) && (!params.className || records(sheetFor('Students')).some(function (student) { return String(student.Student_ID) === String(bill.Student_ID) && student.Class === params.className; }));
    }).map(normalizeBill);
  }
  if (action === 'getResults') return records(sheetFor('Marks')).filter(function (mark) {
    return (!params.className || mark.Class === params.className) && (!params.term || mark.Term_Type === params.term);
  }).map(normalizeMark);
  const result = {};
  Object.keys(COLLECTIONS).forEach(function (collection) {
    if (collection === 'users' || (collection === 'history' && identity.role !== 'Owner')) return;
    result[collection] = records(sheetFor(COLLECTIONS[collection]));
  });
  const settings = {};
  result.settings.forEach(function (item) {
    settings[item.Key] = item.Value;
  });
  result.settings = normalizeSettings(settings);
  result._officialSeedVersion = result.settings.officialSeedVersion || '';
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
  result.students = result.students.map(function (row) { return normalizeStudent(row, familiesById, result.settings); });
  result.bills = result.bills.map(normalizeBill);
  result.marks = result.marks.map(normalizeMark);
  result.payments = result.payments.map(normalizePayment);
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
    let result;
    switch (action) {
      case 'saveStudent': result = saveStudent(data.student || data, identity, data.mode || 'update'); break;
      case 'saveRecord': result = saveRecord(data, identity); break;
      case 'generateBills': result = generateBills(data, identity); break;
      case 'recalculateBills': result = recalculateBills(data, identity); break;
      case 'recordPayment': result = recordPayment(data, identity); break;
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
      case 'backupNow': requireRole(identity, ['Owner']); result = backupNow(identity); break;
      case 'restoreBackup': requireRole(identity, ['Owner']); result = restoreBackup(data.backup || {}, identity); break;
      default: throw new Error('Unknown write action: ' + action);
    }
    return result;
  } finally {
    lock.releaseLock();
  }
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
  const found = findByKey(sheet, 1, target.User_ID);
  const salt = Utilities.getUuid();
  const next = salt + '$' + hashPassword(salt, password);
  sheet.getRange(found.row, 4).setValue(next);
  logActivity(identity, 'Changed password', 'Users/' + targetRole + '/' + target.Name, '[stored securely]', '[updated securely]');
  return { changed: true, name: String(target.Name || ''), role: targetRole };
}

function saveRecord(data, identity) {
  const collection = String(data.collection || '');
  const allowed = { students: 'Students', families: 'Families', feeStructure: 'Fee_Structure', bills: 'Monthly_Billing', payments: 'Payments', subjects: 'Subjects_Config', marks: 'Marks' };
  const sheetName = allowed[collection];
  if (!sheetName) throw new Error('This data collection cannot be changed.');
  if (collection === 'students') return saveStudent(data.record || {}, identity);
  return upsert(sheetFor(sheetName), mapRecord(sheetName, data.record || {}), identity, collection);
}

function updateStudentFlagListSetting_(key, studentId, flagValue) {
  const settingsSheet = sheetFor('Settings');
  const existing = findByKey(settingsSheet, 1, key);
  const currentList = existing ? parseJsonSetting(existing.record.Value, []) : [];
  const nextSet = new Set(Array.isArray(currentList) ? currentList.map(String) : []);
  if (flagValue) nextSet.add(String(studentId));
  else nextSet.delete(String(studentId));
  const encoded = JSON.stringify(Array.from(nextSet));
  if (existing) settingsSheet.getRange(existing.row, 2).setValue(encoded);
  else settingsSheet.appendRow([key, encoded]);
}

function saveStudent(student, identity, mode) {
  const id = String(student.regNo || student.Student_ID || student.id || '').trim();
  const name = String(student.name || student.Name || '').trim();
  const fatherName = String(student.fatherName || student.Father_Name || '').trim();
  const className = String(student.className || student.Class || '').trim();
  const sex = String(student.sex || student.Sex || '').trim();
  if (!name || !id || !fatherName || !className || !sex) throw new Error('Enter the student name, Reg. No., father’s name, class and sex.');
  const sheet = sheetFor('Students');
  const existing = findByKey(sheet, 1, id);
  if (existing && mode === 'create') throw new Error('That Reg. No. is already in use. Please choose a unique number.');
  const old = existing ? JSON.stringify(existing.record) : '';
  let familyId = String(student.familyId || student.Family_ID || '').trim();
  if (familyId) {
    const famSheet = sheetFor('Families');
    if (!findByKey(famSheet, 1, familyId)) {
      famSheet.appendRow([familyId, fatherName, '', '', new Date().toISOString()]);
    }
  } else {
    familyId = findOrCreateFamily(fatherName);
  }
  const classRolls = records(sheet).filter(function (row) {
    return row.Class === className && String(row.Student_ID) !== id;
  }).map(function (row) { return Number(row.Roll_No) || 0; });
  const rollNo = student.rollNo || (existing && existing.record.Class === className && existing.record.Roll_No)
    || String(Math.max(0, ...classRolls) + 1);
  if (student.discountLocked !== undefined) {
    updateStudentFlagListSetting_('discountLockedIds', id, Boolean(student.discountLocked));
  }
  if (student.tuitionWaived !== undefined) {
    updateStudentFlagListSetting_('tuitionWaivedIds', id, Boolean(student.tuitionWaived));
  }
  const record = mapRecord('Students', Object.assign({}, student, {
    id: id, regNo: id, name: name, fatherName: fatherName, className: className,
    sex: sex, familyId: familyId, status: student.status || 'Active', rollNo: rollNo,
  }));
  upsert(sheet, record, null, id);
  if (existing) {
    const billing = sheetFor('Monthly_Billing');
    records(billing).forEach(function (bill) {
      if (String(bill.Student_ID) !== id || Number(bill.Received || 0) > 0) return;
      const cleanMonth = normalizeMonthLabel_(bill.Month_Year);
      const fresh = calculateBill(record, cleanMonth);
      fresh.Ledger_ID = bill.Ledger_ID;
      fresh.Student_ID = id;
      fresh.Month_Year = cleanMonth;
      fresh.Received = 0;
      fresh.Remaining = fresh.Total_Payable;
      fresh.Receipt_No = bill.Receipt_No || fresh.Receipt_No;
      upsert(billing, fresh, null, bill.Ledger_ID);
    });
  }
  logActivity(identity, existing ? 'Updated student' : 'Added student', 'Students/' + id, old, JSON.stringify(record));
  return normalizeStudent(record);
}

function findOrCreateFamily(fatherName) {
  if (!fatherName.trim()) throw new Error('Father’s name is required to create a family.');
  const sheet = sheetFor('Families');
  const existing = records(sheet).find(function (family) { return String(family.Father_Name).trim().toLowerCase() === fatherName.trim().toLowerCase(); });
  if (existing) return existing.Family_ID;
  const nextNumber = records(sheet).reduce(function (maximum, family) {
    return Math.max(maximum, Number(String(family.Family_ID || '').replace(/\D/g, '')) || 0);
  }, 0) + 1;
  const id = formatFamilyId(settingsMap().familyIdFormat || 'F####', nextNumber);
  sheet.appendRow([id, fatherName, '', '', new Date().toISOString()]);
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

function findStudentBill_(bills, studentId, month) {
  const sid = String(studentId || '').trim();
  const cleanMonth = normalizeMonthLabel_(month);
  const targetLedgerId = sid + '-' + cleanMonth.replace(/\s+/g, '-');
  return bills.find(function (b) {
    return String(b.Ledger_ID) === targetLedgerId
      || (String(b.Student_ID) === sid && normalizeMonthLabel_(b.Month_Year) === cleanMonth);
  }) || null;
}

function generateBills(data, identity) {
  const students = records(sheetFor('Students')).filter(function (student) { return student.Status === 'Active' && (!data.className || student.Class === data.className); });
  const billing = sheetFor('Monthly_Billing');
  const existingBills = records(billing);
  const month = normalizeMonthLabel_(data.month || '');
  if (!month) throw new Error('Choose a month before making bills.');
  let generated = 0;
  students.forEach(function (student) {
    if (findStudentBill_(existingBills, student.Student_ID, month)) return;
    const ledgerId = String(student.Student_ID) + '-' + month.replace(/\s+/g, '-');
    const row = calculateBill(student, month);
    row.Ledger_ID = ledgerId;
    row.Student_ID = String(student.Student_ID);
    row.Month_Year = month;
    upsert(billing, row, null, ledgerId);
    logActivity(identity, 'Generated bill', 'Monthly_Billing/' + ledgerId, '', JSON.stringify(row));
    generated += 1;
  });
  return { generated: generated, month: month };
}

function calculateBill(student, month) {
  const cleanMonth = normalizeMonthLabel_(month);
  const studentFamilyId = String(student.Family_ID || '');
  const studentId = String(student.Student_ID || '');
  const family = records(sheetFor('Students')).filter(function (item) {
    return String(item.Family_ID || '') === studentFamilyId && item.Status === 'Active';
  }).sort(function (a, b) {
    return String(a.Student_ID).localeCompare(String(b.Student_ID), undefined, { numeric: true });
  });
  const position = family.findIndex(function (item) { return String(item.Student_ID) === studentId; });
  const settings = settingsMap();
  const storedRates = records(sheetFor('Fee_Structure')).reduce(function (result, item) {
    result[item.Class] = Number(item.Base_Tuition_Fee || 0);
    return result;
  }, {});
  const rateHistory = parseJsonSetting(settings.feeRateHistory || settings.Fee_Rate_History, []);
  const billMonth = monthKey(cleanMonth);
  const matchingRate = (Array.isArray(rateHistory) ? rateHistory : []).filter(function (entry) {
    return entry.effectiveFrom && monthKey(entry.effectiveFrom) <= billMonth;
  }).sort(function (a, b) { return monthKey(a.effectiveFrom).localeCompare(monthKey(b.effectiveFrom)); }).pop();
  const rates = matchingRate && matchingRate.feeRates
    ? matchingRate.feeRates
    : storedRates;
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
  const paperMonths = parseJsonSetting(settings.paperFundMonths || settings.Paper_Fund_Months, []);
  const monthName = cleanMonth.split(' ')[0].toLowerCase();
  const paperRates = matchingRate && matchingRate.paperFundRates
    ? matchingRate.paperFundRates
    : parseJsonSetting(settings.paperFundRates || settings.Paper_Fund_Rates, {});
  const examRates = matchingRate && matchingRate.examFeeRates
    ? matchingRate.examFeeRates
    : parseJsonSetting(settings.examFeeRates || settings.Exam_Fee_Rates, {});
  const paperFund = !noFee && Array.isArray(paperMonths) && paperMonths.some(function (item) { return String(item).toLowerCase() === monthName; })
    ? Number(paperRates[student.Class] ?? settings.paperFundRate ?? settings.Paper_Fund_Rate ?? 0)
    : 0;
  const examMonths = parseJsonSetting(settings.examFeeMonths || settings.Exam_Fee_Months, []);
  const examFee = !noFee && Array.isArray(examMonths) && examMonths.some(function (item) { return String(item).toLowerCase() === monthName; })
    ? Number(examRates[student.Class] ?? settings.examFeeRate ?? settings.Exam_Fee_Rate ?? 0)
    : 0;
  const arrears = previousBalance(studentId, cleanMonth);
  const other = noFee ? 0 : Math.max(0, Number(student.Other || 0));
  const advanceCredits = parseJsonSetting(settings.advanceCredits, []);
  const advCredit = Array.isArray(advanceCredits)
    ? advanceCredits.filter(function (c) {
        return (String(c.studentId || '') === studentId || String(c.regNo || '') === studentId)
          && normalizeMonthLabel_(c.toMonth) === cleanMonth;
      }).reduce(function (s, c) { return s + Number(c.amount || 0); }, 0)
    : 0;
  const total = noFee ? 0 : Math.max(0, Math.max(0, tuition - siblingDiscount) + paperFund + examFee + other + arrears - advCredit);
  return {
    Tuition: noFee ? 0 : tuition, Sibling_Discount: noFee ? 0 : siblingDiscount,
    Paper_Fund: paperFund, Exam_Fee: examFee,
    Other: other, Arrears: noFee ? 0 : arrears, Total_Payable: total,
    Received: 0, Remaining: total, Payment_Status: noFee ? 'No Fee' : (total === 0 ? 'Paid' : 'Unpaid'), Receipt_No: nextReceiptNumber(settings),
  };
}

function monthKey(value) {
  const text = normalizeMonthLabel_(value);
  const yearMonth = text.match(/^(\d{4})-(\d{1,2})$/);
  if (yearMonth) return yearMonth[1] + '-' + String(yearMonth[2]).padStart(2, '0');
  const date = new Date(text + ' 1');
  return isNaN(date.getTime()) ? text : date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
}

function previousMonthLabel_(month) {
  const clean = normalizeMonthLabel_(month);
  const date = new Date(clean + ' 1');
  if (isNaN(date.getTime())) return '';
  date.setMonth(date.getMonth() - 1);
  return Utilities.formatDate(date, getSheetTimeZone_(), 'MMMM yyyy');
}

function nextMonthLabel_(month) {
  const clean = normalizeMonthLabel_(month);
  const date = new Date(clean + ' 1');
  if (isNaN(date.getTime())) return '';
  date.setMonth(date.getMonth() + 1);
  return Utilities.formatDate(date, getSheetTimeZone_(), 'MMMM yyyy');
}

function previousBalance(studentId, month) {
  const previous = previousMonthLabel_(month);
  if (!previous) return 0;
  const bill = findStudentBill_(records(sheetFor('Monthly_Billing')), studentId, previous);
  return bill ? Math.max(0, Number(bill.Remaining || 0)) : 0;
}

function syncNextMonthArrears_(studentId, fromMonth) {
  const cleanFrom = normalizeMonthLabel_(fromMonth);
  const nextMonth = nextMonthLabel_(cleanFrom);
  if (!nextMonth || nextMonth === cleanFrom) return;
  const ledger = sheetFor('Monthly_Billing');
  const allBills = records(ledger);
  const fromBill = findStudentBill_(allBills, studentId, cleanFrom);
  const nextBill = findStudentBill_(allBills, studentId, nextMonth);
  if (!fromBill || !nextBill) return;
  const nextArrears = Math.max(0, Number(fromBill.Remaining || 0));
  const netTuition = Math.max(0, Number(nextBill.Tuition || 0) - Number(nextBill.Sibling_Discount || 0));
  const charges = netTuition + Number(nextBill.Paper_Fund || 0) + Number(nextBill.Exam_Fee || 0) + Number(nextBill.Other || 0);
  const settings = settingsMap();
  const advanceCredits = parseJsonSetting(settings.advanceCredits, []);
  const advCredit = Array.isArray(advanceCredits)
    ? advanceCredits.filter(function (c) {
        return (String(c.studentId || '') === String(studentId) || String(c.regNo || '') === String(studentId))
          && normalizeMonthLabel_(c.toMonth) === nextMonth;
      }).reduce(function (s, c) { return s + Number(c.amount || 0); }, 0)
    : 0;
  const nextTotalPayable = Math.max(0, charges + nextArrears - advCredit);
  const nextReceived = Number(nextBill.Received || 0);
  const nextRemaining = Math.max(0, nextTotalPayable - nextReceived);
  const nextStatus = nextBill.Payment_Status === 'No Fee'
    ? 'No Fee'
    : (nextRemaining === 0 ? 'Paid' : nextReceived > 0 ? 'Partial' : 'Unpaid');
  const updatedNext = Object.assign({}, nextBill, {
    Arrears: nextArrears,
    Total_Payable: nextTotalPayable,
    Remaining: nextRemaining,
    Payment_Status: nextStatus,
  });
  upsert(ledger, updatedNext, null, nextBill.Ledger_ID);
}

function recordPayment(data, identity) {
  const idemKey = String(data.idempotencyKey || '').trim();
  if (idemKey) {
    const cached = CacheService.getScriptCache().get('ams-idem-' + idemKey);
    if (cached) return JSON.parse(cached);
  }
  const studentId = String(data.studentId || '').trim();
  const amount = Number(data.amount);
  const month = normalizeMonthLabel_(data.month || '');
  if (!studentId || !month || !Number.isFinite(amount) || amount <= 0) throw new Error('Choose a student, month and enter a payment greater than zero.');
  if (amount > 1000000) throw new Error('Payment amount cannot exceed Rs. 1,000,000.');

  const students = records(sheetFor('Students'));
  const student = students.find(function (s) { return String(s.Student_ID) === studentId; });
  const settings = settingsMap();
  if (student && isStudentNoFee_(student, settings)) {
    throw new Error('Cannot receive payments for No Fee student (' + student.Name + ').');
  }

  const ledger = sheetFor('Monthly_Billing');
  let bill = findStudentBill_(records(ledger), studentId, month);
  if (!bill) {
    if (!student) throw new Error('Student not found.');
    const ledgerId = studentId + '-' + month.replace(/\s+/g, '-');
    const created = calculateBill(student, month);
    created.Ledger_ID = ledgerId;
    created.Student_ID = studentId;
    created.Month_Year = month;
    upsert(ledger, created, null, ledgerId);
    logActivity(identity, 'Generated bill', 'Monthly_Billing/' + ledgerId, '', JSON.stringify(created));
    bill = created;
  }

  const old = JSON.stringify(bill);
  const currentRemaining = Math.max(0, Number(bill.Total_Payable || 0) - Number(bill.Received || 0));
  if (amount > currentRemaining) {
    throw new Error('Payment (Rs. ' + amount + ') cannot be greater than the remaining bill balance (Rs. ' + currentRemaining + ').');
  }

  const received = Number(bill.Received || 0) + amount;
  const remaining = Math.max(0, Number(bill.Total_Payable || 0) - received);
  const nextStatus = remaining === 0 ? 'Paid' : (received > 0 ? 'Partial' : 'Unpaid');
  const next = Object.assign({}, bill, {
    Month_Year: month,
    Received: received,
    Remaining: remaining,
    Payment_Status: nextStatus,
  });
  upsert(ledger, next, null, bill.Ledger_ID);

  const paymentDate = normalizeIsoDate_(data.date || new Date());
  const familyId = String(data.familyId || (student && student.Family_ID) || '');
  const payment = {
    Payment_ID: Utilities.getUuid(),
    Family_ID: familyId,
    Student_ID: studentId,
    Month_Year: month,
    Amount: amount,
    Date: paymentDate,
    Receipt_No: bill.Receipt_No,
  };
  appendMapped(sheetFor('Payments'), payment);
  syncNextMonthArrears_(studentId, month);
  logActivity(
    identity,
    'Recorded payment',
    'Monthly_Billing/' + bill.Ledger_ID,
    old,
    JSON.stringify(Object.assign({}, next, { paidNow: amount, paymentDate: paymentDate, paymentId: payment.Payment_ID }))
  );

  const normalizedBill = Object.assign(normalizeBill(next), { paymentDate: paymentDate });
  const response = Object.assign({}, normalizedBill, {
    payment: normalizePayment(payment),
    bill: normalizedBill,
  });
  if (idemKey) {
    try { CacheService.getScriptCache().put('ams-idem-' + idemKey, JSON.stringify(response), TOKEN_TTL_SECONDS); } catch (ignored) {}
  }
  return response;
}

function saveMarks(data, identity) {
  const marks = Array.isArray(data.marks) ? data.marks : [data.record || data];
  if (!marks.length) throw new Error('There are no marks to save.');
  const settings = settingsMap();
  const oralByClass = parseJsonSetting(settings.oralMarksEnabledByClass, {});
  const subjectRows = records(sheetFor('Subjects_Config'));
  const normalizedSettings = normalizeSettings(settings);
  const prepared = marks.map(function (source) {
    const mark = Object.assign({}, source);
    const written = Number(mark.written || 0);
    const oral = Number(mark.oral || 0);
    let subject = subjectRows.find(function (item) {
      return String(item.Class || '') === String(mark.className || '')
        && String(item.Subject || '').trim().toLowerCase() === String(mark.subject || '').trim().toLowerCase();
    });
    if (!subject && normalizedSettings.subjectsByClass && Array.isArray(normalizedSettings.subjectsByClass[mark.className])) {
      const cfg = normalizedSettings.subjectsByClass[mark.className].find(function (s) {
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
    return mark;
  });
  return prepared.map(function (mark) {
    return upsert(sheetFor('Marks'), mapRecord('Marks', mark), identity, mark.id);
  });
}

function importResults(data, identity) {
  const marks = Array.isArray(data.marks) ? data.marks : [];
  if (!marks.length) throw new Error('No exam marks found in the imported file.');
  const marksSheet = sheetFor('Marks');
  const term = String(data.term || marks[0].term || 'First Term');
  const values = marksSheet.getDataRange().getValues();
  const headers = values.length ? values[0].map(String) : HEADERS.Marks;
  const existingData = values.length > 1 ? values.slice(1) : [];
  const rowIndexById = new Map();
  existingData.forEach(function (row, idx) {
    const id = String(row[0] || '');
    if (id) rowIndexById.set(id, idx);
  });

  const newRows = [];
  let updatedExisting = false;
  marks.forEach(function (source) {
    const mark = Object.assign({}, source, { term: source.term || term });
    if (!mark.id) mark.id = [mark.studentId, mark.term, mark.subject].join('-').replace(/\s+/g, '_');
    mark.written = mark.absent ? 0 : Number(mark.written || 0);
    mark.oral = mark.absent ? 0 : Number(mark.oral || 0);
    mark.total = mark.written + mark.oral;
    const mapped = mapRecord('Marks', mark);
    const rowArr = headers.map(function (h) { return mapped[h] ?? ''; });
    if (rowIndexById.has(mark.id)) {
      existingData[rowIndexById.get(mark.id)] = rowArr;
      updatedExisting = true;
    } else {
      rowIndexById.set(mark.id, existingData.length + newRows.length);
      newRows.push(rowArr);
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
  const existing = id ? findByKey(sheet, 1, id) : null;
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
    sheet.getRange(existing.row, 2, 1, 5).setValues([[nextName, nextRole, nextHash, nextActive, String(cur.Last_Login || '')]]);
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
  sheet.appendRow([newId, name, role, hash, 'true', '']);
  logActivity(identity, 'Created user', 'Users/' + newId, '', name + ' (' + role + ')');
  return { id: newId, name: name, role: role, active: true, lastLogin: '' };
}

function deactivateUser(data, identity) {
  return saveUser({ id: data.userId || data.id, active: false }, identity);
}

function removeUser(data, identity) {
  const id = String(data.userId || data.id || '');
  const sheet = sheetFor('Users');
  const found = findByKey(sheet, 1, id);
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
  const familyId = String(data.familyId || '').trim();
  const month = normalizeMonthLabel_(data.month || '');
  const amount = Number(data.amount || 0);
  if (!familyId || !month || !Number.isFinite(amount) || amount <= 0) throw new Error('Select a family, month, and amount greater than zero.');
  if (amount > 1000000) throw new Error('Payment amount cannot exceed Rs. 1,000,000.');
  const settings = settingsMap();
  const students = records(sheetFor('Students')).filter(function (s) {
    return String(s.Family_ID) === familyId && s.Status === 'Active' && !isStudentNoFee_(s, settings);
  });
  if (!students.length) throw new Error('No fee-paying active students found for this family.');
  const ledger = sheetFor('Monthly_Billing');
  const bills = records(ledger);
  let remainingToAllocate = amount;
  const updated = [];
  students.forEach(function (student) {
    if (remainingToAllocate <= 0) return;
    let bill = findStudentBill_(bills, student.Student_ID, month);
    if (!bill) {
      const ledgerId = String(student.Student_ID) + '-' + month.replace(/\s+/g, '-');
      const created = calculateBill(student, month);
      created.Ledger_ID = ledgerId;
      created.Student_ID = String(student.Student_ID);
      created.Month_Year = month;
      upsert(ledger, created, null, ledgerId);
      logActivity(identity, 'Generated bill', 'Monthly_Billing/' + ledgerId, '', JSON.stringify(created));
      bill = created;
    }
    const due = Math.max(0, Number(bill.Total_Payable || 0) - Number(bill.Received || 0));
    if (due <= 0) return;
    const pay = Math.min(due, remainingToAllocate);
    updated.push(recordPayment({ studentId: student.Student_ID, familyId: familyId, month: month, amount: pay, date: data.date }, identity));
    remainingToAllocate -= pay;
  });
  if (!updated.length) throw new Error('No pending bills found for this family in ' + month + '.');
  const allocated = amount - remainingToAllocate;
  logActivity(identity, 'Family payment received', 'Families/' + familyId, '', JSON.stringify({ month: month, allocated: allocated, billsUpdated: updated.length }));
  const res = { allocated: allocated, billsUpdated: updated.length, payments: updated.map(function (u) { return u.payment; }) };
  if (idemKey) {
    try { CacheService.getScriptCache().put('ams-idem-' + idemKey, JSON.stringify(res), TOKEN_TTL_SECONDS); } catch (ignored) {}
  }
  return res;
}

function carryOverpaymentForward(data, identity) {
  requireRole(identity, ['Owner']);
  const studentId = String(data.studentId || '').trim();
  const month = normalizeMonthLabel_(data.month || '');
  if (!studentId || !month) throw new Error('Choose a student and month to carry overpayment forward.');
  const settingsSheet = sheetFor('Settings');
  const existingSetting = findByKey(settingsSheet, 1, 'advanceCredits');
  const currentCredits = existingSetting ? parseJsonSetting(existingSetting.record.Value, []) : [];
  const nextCredits = Array.isArray(currentCredits) ? currentCredits.slice() : [];
  const toMonth = normalizeMonthLabel_(data.toMonth || nextMonthLabel_(month));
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
  if (existingSetting) settingsSheet.getRange(existingSetting.row, 2).setValue(encoded);
  else settingsSheet.appendRow(['advanceCredits', encoded]);
  if (toMonth) recalculateBills({ month: toMonth }, identity);
  logActivity(identity, 'Carried overpayment forward', 'Students/' + studentId, '', JSON.stringify(credit));
  return { credit: credit, advanceCredits: nextCredits };
}

function recalculateBills(data, identity) {
  const month = normalizeMonthLabel_(data.month || '');
  if (!month) throw new Error('Specify a month to recalculate.');
  const billing = sheetFor('Monthly_Billing');
  const existingBills = records(billing);
  const students = records(sheetFor('Students')).filter(function (s) { return s.Status === 'Active'; });
  let updatedCount = 0;
  students.forEach(function (student) {
    const existing = findStudentBill_(existingBills, student.Student_ID, month);
    if (!existing) return;
    const received = Number(existing.Received || 0);
    const fresh = calculateBill(student, month);
    const remaining = fresh.Total_Payable === 0 ? 0 : Math.max(0, fresh.Total_Payable - received);
    fresh.Ledger_ID = existing.Ledger_ID;
    fresh.Student_ID = String(student.Student_ID);
    fresh.Month_Year = month;
    fresh.Received = received;
    fresh.Remaining = remaining;
    fresh.Payment_Status = fresh.Total_Payable === 0 && fresh.Payment_Status === 'No Fee'
      ? 'No Fee'
      : (remaining === 0 ? 'Paid' : received > 0 ? 'Partial' : 'Unpaid');
    fresh.Receipt_No = existing.Receipt_No || fresh.Receipt_No;
    upsert(billing, fresh, null, existing.Ledger_ID);
    updatedCount += 1;
  });
  logActivity(identity, 'Recalculated bills', 'Monthly_Billing/' + month, '', String(updatedCount) + ' bills');
  return { updated: updatedCount, updatedCount: updatedCount, month: month };
}

function deletePayment(data, identity) {
  const paymentId = String(data.paymentId || data.id || '');
  const sheet = sheetFor('Payments');
  const found = findByKey(sheet, 1, paymentId);
  if (!found) throw new Error('Payment record not found.');
  const rec = found.record;
  sheet.deleteRow(found.row);
  const ledger = sheetFor('Monthly_Billing');
  const recMonth = normalizeMonthLabel_(rec.Month_Year);
  const b = findStudentBill_(records(ledger), rec.Student_ID, recMonth);
  if (b) {
    const nextRecv = Math.max(0, Number(b.Received || 0) - Number(rec.Amount || 0));
    const nextRem = Math.max(0, Number(b.Total_Payable || 0) - nextRecv);
    const status = nextRem === 0 && Number(b.Total_Payable || 0) > 0 ? 'Paid' : nextRecv > 0 ? 'Partial' : 'Unpaid';
    upsert(ledger, Object.assign({}, b, { Month_Year: recMonth, Received: nextRecv, Remaining: nextRem, Payment_Status: status }), null, b.Ledger_ID);
    syncNextMonthArrears_(rec.Student_ID, recMonth);
  }
  logActivity(identity, 'Deleted payment', 'Payments/' + paymentId, JSON.stringify(rec), String(data.reason || ''));
  return { deleted: paymentId };
}

function editPayment(data, identity) {
  const paymentId = String(data.paymentId || data.id || '');
  const newAmount = Number(data.newAmount);
  const newDate = normalizeIsoDate_(data.newDate || '');
  const sheet = sheetFor('Payments');
  const found = findByKey(sheet, 1, paymentId);
  if (!found) throw new Error('Payment record not found.');
  const oldRec = found.record;
  const diff = newAmount - Number(oldRec.Amount || 0);
  sheet.getRange(found.row, 5, 1, 2).setValues([[newAmount, newDate || normalizeIsoDate_(oldRec.Date)]]);
  const ledger = sheetFor('Monthly_Billing');
  const recMonth = normalizeMonthLabel_(oldRec.Month_Year);
  const b = findStudentBill_(records(ledger), oldRec.Student_ID, recMonth);
  if (b) {
    const nextRecv = Math.max(0, Number(b.Received || 0) + diff);
    const nextRem = Math.max(0, Number(b.Total_Payable || 0) - nextRecv);
    const status = nextRem === 0 && Number(b.Total_Payable || 0) > 0 ? 'Paid' : nextRecv > 0 ? 'Partial' : 'Unpaid';
    upsert(ledger, Object.assign({}, b, { Month_Year: recMonth, Received: nextRecv, Remaining: nextRem, Payment_Status: status }), null, b.Ledger_ID);
    syncNextMonthArrears_(oldRec.Student_ID, recMonth);
  }
  logActivity(identity, 'Edited payment', 'Payments/' + paymentId, JSON.stringify(oldRec), JSON.stringify({ amount: newAmount, date: newDate }));
  return { updated: paymentId };
}

function readmitStudent(data, identity) {
  const studentId = String(data.studentId || data.id || '');
  const sheet = sheetFor('Students');
  const found = findByKey(sheet, 1, studentId);
  if (!found) throw new Error('Student not found.');
  const next = Object.assign({}, found.record, {
    Status: 'Active',
    Class: data.className || found.record.Class,
    Roll_No: data.rollNo !== undefined ? data.rollNo : found.record.Roll_No,
    Leaving_Reason: '',
  });
  upsert(sheet, next, null, studentId);
  logActivity(identity, 'Student Re-admitted', 'Students/' + studentId, JSON.stringify(found.record), JSON.stringify(next));
  return normalizeStudent(next);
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
  const sheet = sheetFor('Settings');
  if (settings.subjectsByClass) saveSubjectsConfig({ subjectsByClass: settings.subjectsByClass }, identity);
  if (settings.feeRates || settings.paperFundRates || settings.examFeeRates) {
    const feeSheet = sheetFor('Fee_Structure');
    const existingFeeRows = records(feeSheet);
    const feeMap = {};
    existingFeeRows.forEach(function (row) { feeMap[row.Class] = row; });
    const classKeys = Object.keys(Object.assign({}, feeMap, settings.feeRates || {}, settings.paperFundRates || {}, settings.examFeeRates || {}));
    classKeys.forEach(function (className) {
      if (!className) return;
      const cur = feeMap[className] || {};
      const nextBase = settings.feeRates && settings.feeRates[className] !== undefined ? Number(settings.feeRates[className]) : Number(cur.Base_Tuition_Fee || 0);
      const nextPaper = settings.paperFundRates && settings.paperFundRates[className] !== undefined ? Number(settings.paperFundRates[className]) : Number(cur.Paper_Fund_Rate ?? settings.paperFundRate ?? 500);
      const nextExam = settings.examFeeRates && settings.examFeeRates[className] !== undefined ? Number(settings.examFeeRates[className]) : Number(cur.Exam_Fee_Rate ?? settings.examFeeRate ?? 0);
      upsert(feeSheet, {
        Class: className,
        Base_Tuition_Fee: nextBase,
        Paper_Fund_Rate: nextPaper,
        Exam_Fee_Rate: nextExam,
      }, identity, className);
    });
  }
  Object.keys(settings).forEach(function (key) {
    const value = typeof settings[key] === 'string' ? settings[key] : JSON.stringify(settings[key]);
    const existing = findByKey(sheet, 1, key);
    const old = existing ? String(existing.record.Value) : '';
    if (existing) sheet.getRange(existing.row, 2).setValue(value);
    else sheet.appendRow([key, value]);
    logActivity(identity, 'Updated setting', 'Settings/' + key, old, value);
  });
  SpreadsheetApp.flush();
  return settings;
}

function saveSubjectsConfig(data, identity) {
  const config = data.subjectsByClass || {};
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
      rows.push([className, name, written, oral, index + 1]);
    });
  });
  const sheet = sheetFor('Subjects_Config');
  const oldValue = JSON.stringify(records(sheet));
  if (sheet.getLastRow() > 1) sheet.getRange(2, 1, sheet.getLastRow() - 1, HEADERS.Subjects_Config.length).clearContent();
  if (rows.length) sheet.getRange(2, 1, rows.length, HEADERS.Subjects_Config.length).setValues(rows);
  const settings = sheetFor('Settings');
  const initialized = findByKey(settings, 1, 'Subjects_Config_Initialized');
  if (initialized) settings.getRange(initialized.row, 2).setValue('true');
  else settings.appendRow(['Subjects_Config_Initialized', 'true']);
  logActivity(identity, 'Updated class subjects', 'Subjects_Config', oldValue, JSON.stringify(rows));
  return { saved: rows.length };
}

function promoteClass(data, identity) {
  const source = String(data.fromClass || '');
  const target = String(data.toClass || '');
  const held = (data.holdStudentIds || []).map(String);
  if (!source || !target || source === target) throw new Error('Choose different from and to classes.');
  const sheet = sheetFor('Students');
  const students = records(sheet).filter(function (student) { return student.Class === source && student.Status === 'Active' && held.indexOf(String(student.Student_ID)) < 0; });
  const result = students.map(function (student) {
    const old = JSON.stringify(student);
    const next = Object.assign({}, student, { Class: target, Roll_No: '' });
    upsert(sheet, next, null, student.Student_ID);
    logActivity(identity, 'Promoted student', 'Students/' + student.Student_ID, old, JSON.stringify(next));
    return next;
  });
  return result;
}

function setStatus(data, identity) {
  const status = String(data.status || '');
  if (!['Passed Out', 'Left School', 'Active'].includes(status)) throw new Error('Choose Passed Out, Left School or Active.');
  if (status === 'Left School' && !String(data.reason || '').trim()) throw new Error('Enter a reason for leaving school.');
  const sheet = sheetFor('Students');
  const found = findByKey(sheet, 1, String(data.studentId || ''));
  if (!found) throw new Error('Student not found.');
  const next = Object.assign({}, found.record, { Status: status, Status_Date: new Date().toISOString(), Leaving_Reason: String(data.reason || '') });
  upsert(sheet, next, null, next.Student_ID);
  logActivity(identity, 'Changed student status', 'Students/' + next.Student_ID, JSON.stringify(found.record), JSON.stringify(next));
  return next;
}

function deleteStudent(data, identity) {
  requireRole(identity, ['Owner']);
  const sheet = sheetFor('Students');
  const found = findByKey(sheet, 1, String(data.studentId || ''));
  if (!found) throw new Error('Student not found.');
  sheet.deleteRow(found.row);
  logActivity(identity, 'Deleted student', 'Students/' + data.studentId, JSON.stringify(found.record), '');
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
      throw new Error('Missing Reg. No. on one or more rows. Correct the workbook before import.');
    }
    if (seenInFile.has(id)) {
      if (removeDuplicates) return;
      throw new Error('Duplicate Reg. No. ' + id + ' inside the Excel file. Remove duplicates before import.');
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
    if (studentsSheet.getLastRow() > 1) studentsSheet.getRange(2, 1, studentsSheet.getLastRow() - 1, HEADERS.Students.length).clearContent();
    if (familiesSheet.getLastRow() > 1) familiesSheet.getRange(2, 1, familiesSheet.getLastRow() - 1, HEADERS.Families.length).clearContent();
    if (billingSheet.getLastRow() > 1) billingSheet.getRange(2, 1, billingSheet.getLastRow() - 1, HEADERS.Monthly_Billing.length).clearContent();
    if (paymentsSheet.getLastRow() > 1) paymentsSheet.getRange(2, 1, paymentsSheet.getLastRow() - 1, HEADERS.Payments.length).clearContent();
    if (rawMarks.length && marksSheet.getLastRow() > 1) {
      marksSheet.getRange(2, 1, marksSheet.getLastRow() - 1, HEADERS.Marks.length).clearContent();
    }
    SpreadsheetApp.flush();
  }

  const studentValues = studentsSheet.getDataRange().getValues();
  const studentHeaders = studentValues.length ? studentValues[0].map(String) : HEADERS.Students;
  const existingStudentRows = studentValues.length > 1 ? studentValues.slice(1) : [];
  const studentIdCol = Math.max(0, studentHeaders.indexOf('Student_ID'));
  const studentFamilyCol = Math.max(0, studentHeaders.indexOf('Family_ID'));
  const studentClassCol = Math.max(0, studentHeaders.indexOf('Class'));
  const studentRollCol = Math.max(0, studentHeaders.indexOf('Roll_No'));

  const existingIds = new Set();
  const studentRowIndexById = new Map();
  const familyMemberIds = new Map();
  const classRollMax = {};

  existingStudentRows.forEach(function (row, idx) {
    const sid = String(row[studentIdCol] || '').trim();
    const fid = String(row[studentFamilyCol] || '').trim();
    if (sid) {
      existingIds.add(sid);
      studentRowIndexById.set(sid, idx);
      if (fid) {
        if (!familyMemberIds.has(fid)) familyMemberIds.set(fid, new Set());
        familyMemberIds.get(fid).add(sid);
      }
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
    logActivity(identity, 'Imported Excel workbook', 'Students', '', '0 new (' + skippedCount + ' duplicates skipped)');
    return { imported: 0, updated: 0, skipped: skippedCount, marksImported: 0 };
  }

  // Prepare Families lookup and batch rows with Father_Name collision protection
  const familyValues = familiesSheet.getDataRange().getValues();
  const familyHeaders = familyValues.length ? familyValues[0].map(String) : HEADERS.Families;
  const existingFamilyRows = familyValues.length > 1 ? familyValues.slice(1) : [];
  const familyIdByFather = new Map();
  const familyFatherNorm = new Map();
  const existingFamilyIds = new Set();
  const familyRowIndexById = new Map();
  let maxFamilyNum = 0;

  existingFamilyRows.forEach(function (row, idx) {
    const fid = String(row[0] || '').trim();
    const father = String(row[1] || '').trim();
    if (fid) {
      existingFamilyIds.add(fid);
      familyRowIndexById.set(fid, idx);
      if (isRealFather_(father)) {
        const norm = normalizeFather_(father);
        familyFatherNorm.set(fid, norm);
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
  const reassignedFamilyByStudent = new Map();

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
      if (hasRealFather) {
        familyFatherNorm.set(familyId, fKey);
        if (!familyIdByFather.has(fKey)) familyIdByFather.set(fKey, familyId);
      }
      newFamilyRows.push([familyId, fatherName, '', '', nowIso]);
    } else if (hasRealFather) {
      const existingFamNorm = familyFatherNorm.get(familyId);
      const membersSet = familyMemberIds.get(familyId);
      const isSoleMemberUpdate = duplicateMode === 'overwrite'
        && studentRowIndexById.has(id)
        && (!membersSet || (membersSet.size <= 1 && membersSet.has(id)));

      if (existingFamNorm && existingFamNorm !== fKey && !isSoleMemberUpdate) {
        // Collision protection: NEVER overwrite another existing family's Father_Name!
        let safeFamilyId = familyIdByFather.get(fKey);
        if (!safeFamilyId) {
          maxFamilyNum += 1;
          safeFamilyId = formatFamilyId(famFormat, maxFamilyNum);
          existingFamilyIds.add(safeFamilyId);
          familyIdByFather.set(fKey, safeFamilyId);
          familyFatherNorm.set(safeFamilyId, fKey);
          newFamilyRows.push([safeFamilyId, fatherName, '', '', nowIso]);
        }
        familyId = safeFamilyId;
        reassignedFamilyByStudent.set(id, safeFamilyId);
      } else if ((!existingFamNorm || isSoleMemberUpdate) && familyRowIndexById.has(familyId)) {
        const fIdx = familyRowIndexById.get(familyId);
        if (fIdx < existingFamilyRows.length && String(existingFamilyRows[fIdx][1] || '') !== fatherName) {
          existingFamilyRows[fIdx][1] = fatherName;
          updatedFamilies = true;
        }
        familyFatherNorm.set(familyId, fKey);
        if (!familyIdByFather.has(fKey)) familyIdByFather.set(fKey, familyId);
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
    const rowArr = studentHeaders.map(function (h) { return mapped[h] ?? ''; });

    if (duplicateMode === 'overwrite' && studentRowIndexById.has(id)) {
      existingStudentRows[studentRowIndexById.get(id)] = rowArr;
      updatedStudentsCount += 1;
    } else {
      studentRowIndexById.set(id, existingStudentRows.length + newStudentRows.length);
      newStudentRows.push(rowArr);
      insertedStudentsCount += 1;
    }
  });

  if (updatedFamilies && existingFamilyRows.length) {
    familiesSheet.getRange(2, 1, existingFamilyRows.length, familyHeaders.length).setValues(existingFamilyRows);
  }
  if (newFamilyRows.length) {
    familiesSheet.getRange(familiesSheet.getLastRow() + 1, 1, newFamilyRows.length, HEADERS.Families.length).setValues(newFamilyRows);
  }
  if (updatedStudentsCount > 0 && existingStudentRows.length) {
    studentsSheet.getRange(2, 1, existingStudentRows.length, studentHeaders.length).setValues(existingStudentRows);
  }
  if (newStudentRows.length) {
    studentsSheet.getRange(studentsSheet.getLastRow() + 1, 1, newStudentRows.length, studentHeaders.length).setValues(newStudentRows);
  }

  // Batch import bills if supplied
  const bills = rawBills;
  if (bills.length) {
    const billValues = billingSheet.getDataRange().getValues();
    const billHeaders = billValues.length ? billValues[0].map(String) : HEADERS.Monthly_Billing;
    const existingBillRows = billValues.length > 1 ? billValues.slice(1) : [];
    const billIndexById = new Map();
    existingBillRows.forEach(function (r, idx) {
      const lid = String(r[0] || '').trim();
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
      const rowArr = billHeaders.map(function (h) { return mappedBill[h] ?? ''; });
      if (billIndexById.has(lid)) {
        if (duplicateMode === 'overwrite') {
          existingBillRows[billIndexById.get(lid)] = rowArr;
          updatedBills = true;
        }
        return;
      }
      billIndexById.set(lid, existingBillRows.length + newBillRows.length);
      newBillRows.push(rowArr);
    });
    if (updatedBills && existingBillRows.length) {
      billingSheet.getRange(2, 1, existingBillRows.length, billHeaders.length).setValues(existingBillRows);
    }
    if (newBillRows.length) {
      billingSheet.getRange(billingSheet.getLastRow() + 1, 1, newBillRows.length, billHeaders.length).setValues(newBillRows);
    }
  }

  // Batch import payments if supplied
  const payments = Array.isArray(data.payments) ? data.payments : [];
  if (payments.length) {
    const payValues = paymentsSheet.getDataRange().getValues();
    const payHeaders = payValues.length ? payValues[0].map(String) : HEADERS.Payments;
    const existingPayRows = payValues.length > 1 ? payValues.slice(1) : [];
    const payIndexById = new Map();
    existingPayRows.forEach(function (r, idx) {
      const pid = String(r[0] || '').trim();
      if (pid) payIndexById.set(pid, idx);
    });
    const newPayRows = [];
    let updatedPays = false;

    payments.forEach(function (pay) {
      const sid = String(pay.studentId || pay.regNo || '').trim();
      if (duplicateMode === 'skip' && rawStudents.length > 0 && sid && !targetStudentIds.has(sid)) return;
      const pid = String(pay.id || Utilities.getUuid());
      const safeFamilyId = reassignedFamilyByStudent.has(sid) ? reassignedFamilyByStudent.get(sid) : pay.familyId;
      const mappedPay = mapRecord('Payments', Object.assign({}, pay, { id: pid, familyId: safeFamilyId }));
      const rowArr = payHeaders.map(function (h) { return mappedPay[h] ?? ''; });
      if (payIndexById.has(pid)) {
        if (duplicateMode === 'overwrite') {
          existingPayRows[payIndexById.get(pid)] = rowArr;
          updatedPays = true;
        }
        return;
      }
      payIndexById.set(pid, existingPayRows.length + newPayRows.length);
      newPayRows.push(rowArr);
    });
    if (updatedPays && existingPayRows.length) {
      paymentsSheet.getRange(2, 1, existingPayRows.length, payHeaders.length).setValues(existingPayRows);
    }
    if (newPayRows.length) {
      paymentsSheet.getRange(paymentsSheet.getLastRow() + 1, 1, newPayRows.length, payHeaders.length).setValues(newPayRows);
    }
  }

  // Batch import exam marks if supplied (multi-sheet Gazette / Results)
  let marksImportedCount = 0;
  if (rawMarks.length) {
    const markValues = marksSheet.getDataRange().getValues();
    const markHeaders = markValues.length ? markValues[0].map(String) : HEADERS.Marks;
    const existingMarkRows = markValues.length > 1 ? markValues.slice(1) : [];
    const markIndexById = new Map();
    existingMarkRows.forEach(function (r, idx) {
      const mid = String(r[0] || '').trim();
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
      const rowArr = markHeaders.map(function (h) { return mappedMark[h] ?? ''; });
      if (markIndexById.has(mid)) {
        if (duplicateMode === 'overwrite' || rawStudents.length === 0) {
          existingMarkRows[markIndexById.get(mid)] = rowArr;
          updatedMarks = true;
          marksImportedCount += 1;
        }
        return;
      }
      markIndexById.set(mid, existingMarkRows.length + newMarkRows.length);
      newMarkRows.push(rowArr);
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
    'Imported Excel workbook',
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
  if (backup._officialSeedVersion && !settings.officialSeedVersion) {
    settings.officialSeedVersion = backup._officialSeedVersion;
  }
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
    return [className, Number(settings.feeRates[className] || 0), Number((settings.paperFundRates || {})[className] || 0), Number((settings.examFeeRates || {})[className] || 0)];
  });
  replaceBackupRows('Fee_Structure', feeRows);
  const settingsRows = Object.keys(settings).map(function (key) {
    return [key, typeof settings[key] === 'string' ? settings[key] : JSON.stringify(settings[key])];
  });
  replaceBackupRows('Settings', settingsRows);
  const historyRows = (backup.history || []).map(function (entry) {
    return [entry.id || Utilities.getUuid(), entry.time || new Date().toISOString(), entry.user || 'Owner', entry.action || '', entry.record || '', JSON.stringify(entry.oldValue ?? ''), JSON.stringify(entry.newValue ?? '')];
  });
  replaceBackupRows('Activity_History', historyRows);
  SpreadsheetApp.flush();
  logActivity(identity, 'Restored backup', 'School data', '', String(backup.students.length) + ' students');
  return { restored: true, students: backup.students.length, families: families.length, bills: (backup.bills || []).length };
}

function replaceBackupRows(sheetName, rows) {
  const sheet = sheetFor(sheetName);
  if (sheet.getLastRow() > 1) sheet.getRange(2, 1, sheet.getLastRow() - 1, HEADERS[sheetName].length).clearContent();
  if (rows.length) sheet.getRange(2, 1, rows.length, HEADERS[sheetName].length).setValues(rows.map(function (row) {
    if (Array.isArray(row)) return HEADERS[sheetName].map(function (_, index) { return row[index] ?? ''; });
    return HEADERS[sheetName].map(function (header) { return row[header] ?? ''; });
  }));
}

function getOrCreateBackupFolder_() {
  const folders = DriveApp.getFoldersByName(BACKUP_FOLDER_NAME);
  if (folders.hasNext()) return folders.next();
  return DriveApp.createFolder(BACKUP_FOLDER_NAME);
}

function backupNow(identity) {
  const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd_HH-mm');
  const copy = SpreadsheetApp.getActiveSpreadsheet().copy('AMS-Backup-' + stamp);
  let folderUrl = copy.getUrl();
  try {
    const folder = getOrCreateBackupFolder_();
    const file = DriveApp.getFileById(copy.getId());
    file.moveTo(folder);
    folderUrl = folder.getUrl();
    // Retain latest MAX_DRIVE_BACKUPS snapshots inside the backup folder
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
  logActivity(identity || { name: 'System', role: 'Owner' }, 'Created Google Drive backup', BACKUP_FOLDER_NAME + '/' + copy.getId(), '', copy.getUrl());
  return { id: copy.getId(), url: copy.getUrl(), folderUrl: folderUrl, folderName: BACKUP_FOLDER_NAME };
}

function runScheduledDailyBackup() {
  return backupNow({ name: 'Auto-Backup (Daily)', role: 'Owner' });
}

function enableDailyAutoBackup() {
  const existing = ScriptApp.getProjectTriggers();
  existing.forEach(function (t) {
    if (t.getHandlerFunction() === 'runScheduledDailyBackup') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('runScheduledDailyBackup').timeBased().everyDays(1).atHour(23).create();
  getOrCreateBackupFolder_();
  return { enabled: true, folder: BACKUP_FOLDER_NAME, schedule: 'Daily at 11 PM' };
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
    'absentRule', 'officialSeedVersion', 'address', 'phone', 'session',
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

function normalizeStudent(row, familiesById, settingsObj) {
  const sid = String(row.Student_ID);
  const familyId = String(row.Family_ID || '');
  const fatherName = familiesById && familiesById[familyId] !== undefined
    ? familiesById[familyId]
    : fatherForFamily(familyId);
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
    admissionDate: normalizeIsoDate_(row.Admission_Date),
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

function normalizeBill(row) {
  return {
    id: row.Ledger_ID,
    studentId: String(row.Student_ID),
    month: normalizeMonthLabel_(row.Month_Year),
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

function normalizePayment(row) {
  return {
    id: row.Payment_ID,
    familyId: String(row.Family_ID || ''),
    studentId: String(row.Student_ID),
    month: normalizeMonthLabel_(row.Month_Year),
    amount: Number(row.Amount || 0),
    date: normalizeIsoDate_(row.Date),
    receiptNo: row.Receipt_No,
  };
}

function mapRecord(sheetName, record) {
  const mapping = {
    Students: { Student_ID: record.Student_ID || record.regNo || record.id, Name: record.Name || record.name, Sex: record.Sex || record.sex, Family_ID: record.Family_ID || record.familyId, Class: record.Class || record.className, Roll_No: record.Roll_No || record.rollNo, Admission_Date: record.Admission_Date || record.admissionDate, Exemption_Status: record.Exemption_Status || record.exemptionStatus, Discount_Percent: record.Discount_Percent ?? record.discountPercent ?? 0, Photo_Link: record.Photo_Link || record.photoLink, Status: record.Status || record.status || 'Active', Status_Date: record.Status_Date || record.statusDate, Leaving_Reason: record.Leaving_Reason || record.leavingReason },
    Monthly_Billing: { Ledger_ID: record.Ledger_ID || record.id, Student_ID: record.Student_ID || record.studentId, Month_Year: record.Month_Year || record.month, Tuition: record.Tuition ?? record.tuition ?? 0, Sibling_Discount: record.Sibling_Discount ?? record.siblingDiscount ?? 0, Paper_Fund: record.Paper_Fund ?? record.paperFund ?? 0, Exam_Fee: record.Exam_Fee ?? record.examFee ?? 0, Other: record.Other ?? record.other ?? 0, Arrears: record.Arrears ?? record.arrears ?? record.previousRemaining ?? 0, Total_Payable: record.Total_Payable ?? record.totalPayable ?? 0, Received: record.Received ?? record.received ?? 0, Remaining: record.Remaining ?? record.remaining ?? 0, Payment_Status: record.Payment_Status || record.paymentStatus || '', Receipt_No: record.Receipt_No || record.receiptNo || '' },
    Marks: { Marks_ID: record.Marks_ID || record.id, Student_ID: record.Student_ID || record.studentId, Class: record.Class || record.className, Session: record.Session || record.session || String(new Date().getFullYear()), Term_Type: record.Term_Type || record.term, Subject: record.Subject || record.subject, Written: record.Written ?? record.written ?? 0, Oral: record.Oral ?? record.oral ?? 0, Total: record.Total ?? record.total ?? 0, Position: record.Position ?? record.position ?? 0, Absent: record.Absent ?? record.absent ?? false, Whole_Term_Absent: record.Whole_Term_Absent ?? record.wholeTermAbsent ?? false },
    Payments: { Payment_ID: record.Payment_ID || record.id, Family_ID: record.Family_ID || record.familyId, Student_ID: record.Student_ID || record.studentId, Month_Year: record.Month_Year || record.month, Amount: record.Amount ?? record.amount ?? 0, Date: record.Date || record.date, Receipt_No: record.Receipt_No || record.receiptNo || '' },
    Families: { Family_ID: record.Family_ID || record.familyId || record.id, Father_Name: record.Father_Name || record.fatherName, Contact_No: record.Contact_No || record.contactNo, Address: record.Address || record.address, Created_On: record.Created_On || record.createdOn || new Date().toISOString() },
    Fee_Structure: { Class: record.Class || record.className, Base_Tuition_Fee: record.Base_Tuition_Fee ?? record.baseTuitionFee ?? 0, Paper_Fund_Rate: record.Paper_Fund_Rate ?? record.paperFundRate ?? 0, Exam_Fee_Rate: record.Exam_Fee_Rate ?? record.examFeeRate ?? 0 },
    Subjects_Config: { Class: record.Class || record.className, Subject: record.Subject || record.subject, Max_Written: record.Max_Written ?? record.maxWritten ?? 100, Max_Oral: record.Max_Oral ?? record.maxOral ?? 50, Order: record.Order ?? record.order ?? 1 },
  };
  return mapping[sheetName] || record;
}

function appendMapped(sheet, record) {
  const values = HEADERS[sheet.getName()].map(function (header) { return record[header] ?? ''; });
  sheet.appendRow(values);
}

function upsert(sheet, record, identity, key) {
  const keyValue = String(key || record.Student_ID || record.Ledger_ID || record.Marks_ID || record.Payment_ID || record.Class || '');
  const found = findByKey(sheet, 1, keyValue);
  const old = found ? JSON.stringify(found.record) : '';
  const values = HEADERS[sheet.getName()].map(function (header) { return record[header] ?? ''; });
  if (found) sheet.getRange(found.row, 1, 1, values.length).setValues([values]);
  else sheet.appendRow(values);
  if (identity) logActivity(identity, found ? 'Updated record' : 'Created record', sheet.getName() + '/' + keyValue, old, JSON.stringify(record));
  return record;
}

function logActivity(identity, action, record, oldValue, newValue) {
  appendMapped(sheetFor('Activity_History'), {
    Log_ID: Utilities.getUuid(), Time: new Date().toISOString(), User: identity.name,
    Action: action, Record: record, Old_Value: oldValue, New_Value: newValue,
  });
}

function records(sheet) {
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  const headers = values[0].map(String);
  return values.slice(1).filter(function (row) { return row.some(function (value) { return value !== ''; }); }).map(function (row) {
    return headers.reduce(function (record, header, index) { record[header] = row[index]; return record; }, {});
  });
}

function sheetFor(name) {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) throw new Error('The school spreadsheet is not available.');
  let sheet = spreadsheet.getSheetByName(name);
  if (!sheet && HEADERS[name]) {
    sheet = spreadsheet.insertSheet(name);
    ensureHeader(sheet, HEADERS[name]);
  }
  if (!sheet) throw new Error('The school sheet “' + name + '” could not be found.');
  ensureHeader(sheet, HEADERS[name] || []);
  return sheet;
}

function ensureHeader(sheet, headers) {
  if (!headers.length) return;
  const width = Math.max(sheet.getLastColumn(), headers.length);
  const current = width ? sheet.getRange(1, 1, 1, width).getValues()[0] : [];
  if (headers.every(function (header, index) { return current[index] === header; })) return;
  if (sheet.getName() === 'Subjects_Config'
      && current[0] === 'Class'
      && current[1] === 'Subject'
      && current[2] === 'Max_Written'
      && current[3] === 'Max_Oral'
      && !current[4]) {
    sheet.getRange(1, 5).setValue('Order');
    return;
  }
  if (sheet.getName() === 'Marks'
      && HEADERS.Marks.slice(0, 10).every(function (header, index) { return current[index] === header; })
      && !current[10] && !current[11]) {
    sheet.getRange(1, 11, 1, 2).setValues([['Absent', 'Whole_Term_Absent']]);
    return;
  }
  if (sheet.getName() === 'Users'
      && HEADERS.Users.slice(0, 4).every(function (header, index) { return current[index] === header; })
      && !current[4] && !current[5]) {
    sheet.getRange(1, 5, 1, 2).setValues([['Active', 'Last_Login']]);
    return;
  }
  if (sheet.getLastRow() > 0 && current.some(String)) throw new Error('The header row in “' + sheet.getName() + '” does not match the expected schema.');
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
}

function settingsMap() {
  const result = {};
  records(sheetFor('Settings')).forEach(function (row) { result[row.Key] = row.Value; });
  return result;
}

function findByKey(sheet, column, value) {
  const values = sheet.getDataRange().getValues();
  for (let index = 1; index < values.length; index++) {
    if (String(values[index][column - 1]) === String(value)) {
      return {
        row: index + 1,
        record: values[index].reduce(function (result, item, columnIndex) { result[values[0][columnIndex]] = item; return result; }, {}),
      };
    }
  }
  return null;
}

function nextReceiptNumber(settings) {
  const sheet = sheetFor('Settings');
  const current = Number(settings.receiptCounter || settings.Receipt_Counter || 1);
  const key = settings.receiptCounter !== undefined ? 'receiptCounter' : 'Receipt_Counter';
  const found = findByKey(sheet, 1, key);
  if (found) sheet.getRange(found.row, 2).setValue(String(current + 1));
  else sheet.appendRow([key, String(current + 1)]);
  return current;
}

function authenticate(token) {
  if (!token) throw new Error('Sign in to the school office to continue.');
  const session = CacheService.getScriptCache().get('ams-session-' + token);
  if (!session) throw new Error('Your session expired. Sign in again.');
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
