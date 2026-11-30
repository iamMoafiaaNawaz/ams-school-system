import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import * as XLSX from 'xlsx';

const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';

function findChromiumExecutable() {
  const candidates = [
    '/root/.cache/ms-playwright',
    '/ms-playwright',
  ];
  for (const base of candidates) {
    if (!fs.existsSync(base)) continue;
    for (const dir of fs.readdirSync(base)) {
      if (dir.startsWith('chromium')) {
        const exe = path.join(base, dir, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
        if (fs.existsSync(exe)) return exe;
        const exe2 = path.join(base, dir, 'chrome-linux', 'chrome');
        if (fs.existsSync(exe2)) return exe2;
      }
    }
  }
  return undefined;
}

async function ensureSignedIn(page) {
  await page.waitForTimeout(800);
  const step1Btn = page.locator('button:has-text("Next: Set School Owner")');
  if (await step1Btn.count() > 0) {
    await step1Btn.first().click();
    await page.waitForTimeout(300);
  }
  const ownerPwdInputs = await page.locator('input[type="password"]').all();
  if (ownerPwdInputs.length >= 2 && (await page.locator('button:has-text("Next: Set")').count()) > 0) {
    const ownerName = page.locator('input[placeholder="Enter full name"]').first();
    if (await ownerName.count() > 0) await ownerName.fill('School Owner');
    await ownerPwdInputs[0].fill('admin1234');
    await ownerPwdInputs[1].fill('admin1234');
    await page.locator('button:has-text("Next: Set")').first().click();
    await page.waitForTimeout(500);

    const adminName = page.locator('input[placeholder*="administrator" i], input[placeholder="Enter full name"]').first();
    if (await adminName.count() > 0) await adminName.fill('School Admin');
    const adminPwdInputs = await page.locator('input[type="password"]').all();
    if (adminPwdInputs.length >= 2) {
      await adminPwdInputs[0].fill('admin1234');
      await adminPwdInputs[1].fill('admin1234');
    }
    await page.locator('button:has-text("Finish & Open School")').first().click();
    await page.waitForTimeout(1500);
  }

  const loginBtn = page.locator('button:has-text("Open school office")');
  if (await loginBtn.count() > 0) {
    const pwd = page.locator('input[type="password"]').first();
    await pwd.fill('admin1234');
    await loginBtn.first().click();
    await page.waitForTimeout(1500);
  }
}

async function run() {
  const executablePath = findChromiumExecutable();
  const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  const context = await browser.newContext({ viewport: { width: 1366, height: 860 } });
  const page = await context.newPage();

  const consoleErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  await page.goto(`${BASE_URL}/?testMode=true`, { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('ams-test-')) localStorage.removeItem(key);
    }
    sessionStorage.clear();
  });
  await page.reload({ waitUntil: 'networkidle' });
  await ensureSignedIn(page);

  // =========================================================================
  // 13.1: Receive full payment in Fee Register -> Verify Paid across screens
  // =========================================================================
  await page.locator('.sidebar button:has-text("Fee Register")').click();
  await page.waitForTimeout(800);

  const makeBillsBtn = page.locator('button:has-text("Make bills for this month")');
  if (await makeBillsBtn.count() > 0) {
    await makeBillsBtn.click();
    await page.waitForTimeout(1000);
  }

  const unpaidRow = page.locator('tbody tr[data-student-status="Unpaid"]').first();
  const studentId = await unpaidRow.getAttribute('data-student-id');
  const studentName = (await unpaidRow.locator('button').first().innerText()).trim();
  console.log(`13.1 Testing Unpaid student: ${studentName} (id=${studentId})`);

  const targetRow = page.locator(`tbody tr[data-student-id="${studentId}"]`).first();

  // Test 13.3 inline overpayment guard in Fee Register
  const payInput = targetRow.locator('input[data-number-field="true"]').first();
  await payInput.fill('999999');
  await targetRow.locator('text=/Exceeds remaining dues/i').waitFor({ state: 'visible', timeout: 3000 });

  // Pay in full
  await targetRow.locator('button:has-text("Paid in full")').click();
  await page.locator('button:has-text("Save payments")').click();
  await page.waitForTimeout(1000);

  const feeRegRow = page.locator(`tbody tr[data-student-id="${studentId}"]`).first();
  const feeRegStatus = await feeRegRow.getAttribute('data-student-status');
  if (feeRegStatus !== 'Paid') {
    throw new Error(`Expected Paid in Fee Register after full payment, got ${feeRegStatus}`);
  }

  // 13.2 Paid individual voucher prompt in Fee Register
  await feeRegRow.locator('button[aria-label^="Voucher for"]').click();
  await page.waitForTimeout(400);
  const receiptPromptVisible = await page.locator(`text=/has already paid for/i`).count();
  if (receiptPromptVisible === 0) {
    throw new Error('13.2 Paid student individual Voucher button did not show receipt confirmation dialog');
  }
  await page.locator('button:has-text("Close")').first().click();
  await page.waitForTimeout(300);

  // Check Students list reflects Paid
  await page.locator('.sidebar button:has-text("Students")').click();
  await page.waitForTimeout(600);
  const studentsRowText = await page.locator('tbody tr', { hasText: studentName }).first().innerText();
  if (!studentsRowText.includes('Paid')) {
    throw new Error(`13.1 Expected Paid on Students page for ${studentName}, got: ${studentsRowText}`);
  }

  // Check Bills & Print status and selection controls
  await page.locator('.sidebar button:has-text("Bills & Print")').click();
  await page.waitForTimeout(800);

  const counterText = await page.getByTestId('bills-counter-line').innerText();
  console.log(`13.2 Bills counter line: ${counterText}`);
  if (!counterText.includes('already paid')) {
    throw new Error(`Unexpected counter line: ${counterText}`);
  }

  // Expand Paid section and verify student is there with disabled checkbox
  await page.locator('summary:has-text("Not printed:")').first().click();
  const paidRowInBills = page.locator(`[data-voucher-student-id="${studentId}"]`).first();
  const paidRowText = await paidRowInBills.innerText();
  if (!paidRowText.includes('Paid')) {
    throw new Error(`13.1/13.2 Student should be Paid in Not Printed section, got: ${paidRowText}`);
  }
  const disabledCb = await paidRowInBills.locator('input[type="checkbox"]').isDisabled();
  if (!disabledCb) {
    throw new Error('13.2 Paid student checkbox in Bills & Print must be disabled');
  }

  // Verify selection controls (Clear selection disables Print)
  await page.locator('button:has-text("Clear selection")').click();
  const printBtn = page.locator('.print-station button.print-button').first();
  if (!(await printBtn.isDisabled())) {
    throw new Error('13.2 Preview & print button must be disabled when 0 selected');
  }
  await page.locator('button:has-text("Select all"):has-text("eligible students")').click();
  if (await printBtn.isDisabled()) {
    throw new Error('13.2 Preview & print button should be enabled after Select all eligible students');
  }
  console.log('13.1 & 13.2 PASS: Status consistent across Fee Register, Students & Bills & Print, selection controls working.');

  // =========================================================================
  // 13.3 Owner Fee Audit & Overpayment Resolution
  // =========================================================================
  await page.evaluate((sid) => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('ams-test-'));
    const data = JSON.parse(localStorage.getItem(key));
    const pay = (data.payments || []).find((p) => String(p.studentId) === String(sid));
    const bill = (data.bills || []).find((b) => String(b.studentId) === String(sid));
    if (pay && bill) {
      pay.amount = Number(bill.totalPayable || 1500) + 250;
      localStorage.setItem(key, JSON.stringify(data));
    }
  }, studentId);
  await page.reload({ waitUntil: 'networkidle' });
  await ensureSignedIn(page);

  await page.locator('.sidebar button:has-text("Reports")').click();
  await page.waitForTimeout(800);
  if ((await page.locator('text=/Overpaid by Rs\\. 250/i').count()) === 0) {
    throw new Error('13.3 Overpaid by Rs. 250 chip not visible on Reports');
  }
  await page.locator('button:has-text("Run Fee Audit")').click();
  await page.waitForTimeout(800);
  if ((await page.locator('text=/Overpayments Detected/i').count()) === 0) {
    throw new Error('13.3 Owner Fee Audit did not list Overpayments Detected');
  }
  await page.locator('button:has-text("Carry the extra amount forward as advance credit")').first().click();
  await page.waitForTimeout(800);
  if ((await page.locator('text=/Overpayments Detected/i').count()) > 0) {
    throw new Error('13.3 Overpayment remained flagged after carrying excess forward as credit');
  }
  console.log('13.3 PASS: Owner Fee Audit detected and resolved overpayment with advance credit.');

  // =========================================================================
  // Flexible Real Excel Workbook Import (No "Fee Entry" Sheet)
  // =========================================================================
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['Student Name', 'Father Name', 'Adm No', 'Class', 'Monthly Fee', 'Paid'],
    ['Hina Tariq', 'Tariq Ali', '8801', 'Five', 1500, 500],
    ['Bilal Tariq', 'Tariq Ali', '8802', 'Two', 1500, 1500],
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'Custom School Data');
  const tmpFile = path.join(os.tmpdir(), `ams-custom-import-${Date.now()}.xlsx`);
  fs.writeFileSync(tmpFile, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));

  await page.locator('.sidebar button:has-text("Excel Import")').first().click();
  await page.waitForTimeout(600);
  await page.locator('input[type="file"]').setInputFiles(tmpFile);
  await page.waitForTimeout(800);
  fs.unlinkSync(tmpFile);

  const previewHeading = await page.locator('.preview-toolbar').innerText();
  console.log(`Excel Import Preview: ${previewHeading}`);
  if (!previewHeading.includes('2 students found') || previewHeading.includes('Fee Entry')) {
    throw new Error(`Flexible Excel import failed: ${previewHeading}`);
  }
  console.log('Excel Import PASS: Custom workbook without "Fee Entry" sheet parsed & previewed cleanly.');

  await browser.close();

  if (consoleErrors.length > 0) {
    console.warn('Browser console errors encountered:', consoleErrors);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
