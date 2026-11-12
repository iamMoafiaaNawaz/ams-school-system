import { chromium } from 'playwright';

async function reproduce() {
  console.log('--- REPRODUCING FEE RECEIVE ISSUE ---');
  let browser;
  try {
    browser = await chromium.launch({ headless: true, channel: 'chrome' });
  } catch (e) {
    browser = await chromium.launch({ headless: true });
  }
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await context.newPage();

  page.on('console', msg => {
    if (msg.type() === 'error' || msg.text().includes('Could not save')) {
      console.log(`[BROWSER ${msg.type()}]`, msg.text());
    }
  });

  await page.goto('http://localhost:5173/?testMode=true', { waitUntil: 'networkidle' });

  // Helper to ensure signed in
  async function ensureSignedIn() {
    const isSetup = await page.$('text=Create Owner Password');
    if (isSetup) {
      const pwdInputs = await page.$$('input[type="password"]');
      await pwdInputs[0].fill('admin1234');
      await pwdInputs[1].fill('admin1234');
      await (await page.$('button:has-text("Next")')).click();
      await page.waitForTimeout(500);
      const pwdInputs2 = await page.$$('input[type="password"]');
      await pwdInputs2[0].fill('admin1234');
      await pwdInputs2[1].fill('admin1234');
      await (await page.$('button:has-text("Finish")')).click();
      await page.waitForTimeout(1500);
    }

    const isLogin = await page.$('button:has-text("Open school office")');
    if (isLogin) {
      const pwd = await page.$('input[type="password"]');
      if (pwd) {
        await pwd.fill('admin1234');
        await (await page.$('button:has-text("Open school office")')).click();
        await page.waitForTimeout(1500);
      }
    }
  }

  await ensureSignedIn();

  // Navigate to Fee Register
  await (await page.$('.sidebar button:has-text("Fee Register")')).click();
  await page.waitForTimeout(1500);

  // Check what month is selected
  const monthText = await page.locator('.month-picker-btn, button:has-text("2026"), button:has-text("2027")').first().innerText();
  console.log(`Current Month in Fee Register: ${monthText.replace(/\n/g, ' ')}`);

  // Find a student who is Unpaid or has received 0
  const rows = page.locator('tbody tr');
  const count = await rows.count();
  let targetRow = null;
  let targetIndex = -1;
  let targetStudentName = '';

  for (let i = 0; i < count; i++) {
    const row = rows.nth(i);
    const text = await row.innerText();
    if (text.includes('Unpaid') && !text.includes('No Fee')) {
      targetRow = row;
      targetIndex = i;
      targetStudentName = (await row.locator('.font-bold').first().innerText()).trim();
      break;
    }
  }

  if (!targetRow) {
    targetRow = rows.first();
    targetIndex = 0;
    targetStudentName = (await targetRow.locator('.font-bold').first().innerText()).trim();
  }

  console.log(`Target student: ${targetStudentName} (row index ${targetIndex})`);

  const beforeReceived = await targetRow.locator('input[type="text"]').first().inputValue();
  const beforeCells = await targetRow.locator('td').allInnerTexts();
  console.log('\n--- VALUES BEFORE EDIT ---');
  console.log(`- Received input: "${beforeReceived}"`);
  console.log(`- Remaining cell: "${beforeCells[6]}"`);
  console.log(`- Status cell: "${beforeCells[7]}"`);

  // Type 1000 in Received input
  const receivedInput = targetRow.locator('input[type="text"]').first();
  await receivedInput.fill('1000');
  await page.waitForTimeout(500);

  // Read draft state before saving
  const draftReceived = await receivedInput.inputValue();
  const draftCells = await targetRow.locator('td').allInnerTexts();
  console.log('\n--- VALUES AFTER TYPING (before Save) ---');
  console.log(`- Received input: "${draftReceived}"`);
  console.log(`- Remaining cell: "${draftCells[6]}"`);
  console.log(`- Status cell: "${draftCells[7]}"`);

  // Click Save payments
  console.log('\nClicking "Save payments"...');
  const saveBtn = page.locator('button:has-text("Save payments")');
  await saveBtn.click();
  await page.waitForTimeout(2000);

  // Read values immediately after save
  const afterCells = await targetRow.locator('td').allInnerTexts();
  const afterReceivedInput = await targetRow.locator('input[type="text"]').first().inputValue();
  console.log('\n--- VALUES IMMEDIATELY AFTER SAVE ---');
  console.log(`- Received input: "${afterReceivedInput}"`);
  console.log(`- Remaining cell: "${afterCells[6]}"`);
  console.log(`- Status cell: "${afterCells[7]}"`);

  // Reload page
  console.log('\nReloading page...');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  await ensureSignedIn();

  // Navigate to Fee Register
  await (await page.$('.sidebar button:has-text("Fee Register")')).click();
  await page.waitForTimeout(1500);

  // Find the same student
  const reloadRows = page.locator('tbody tr');
  const reloadRow = reloadRows.nth(targetIndex);
  const reloadCells = await reloadRow.locator('td').allInnerTexts();
  const reloadReceivedInput = await reloadRow.locator('input[type="text"]').first().inputValue();
  console.log('\n--- VALUES AFTER RELOAD ---');
  console.log(`- Received input: "${reloadReceivedInput}"`);
  console.log(`- Remaining cell: "${reloadCells[6]}"`);
  console.log(`- Status cell: "${reloadCells[7]}"`);

  console.log('\n----------------------------------------');
  if (reloadReceivedInput === '1000') {
    console.log('RESULT: Payment WAS persisted after reload.');
  } else {
    console.log(`RESULT BUG REPRODUCED: Payment was NOT persisted! Expected "1000", got "${reloadReceivedInput}". Status is "${reloadCells[7]}".`);
  }
  console.log('----------------------------------------\n');

  await browser.close();
}

reproduce().catch(err => {
  console.error('Reproduce script error:', err);
  process.exit(1);
});
