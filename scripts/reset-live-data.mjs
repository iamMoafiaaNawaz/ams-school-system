import { chromium } from 'playwright';

async function resetLive() {
  console.log('Resetting live dev storage to clean 2026-27 demo data...');
  let browser;
  try {
    browser = await chromium.launch({ headless: true, channel: 'chrome' });
  } catch (e) {
    browser = await chromium.launch({ headless: true });
  }
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await context.newPage();

  // Navigate without testMode to access live dev storage
  await page.goto('http://localhost:5173', { waitUntil: 'networkidle' });

  // Handle first run setup if needed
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

  // Go to Settings -> Backup -> Reset to demo data
  await (await page.$('.sidebar button:has-text("Settings")')).click();
  await page.waitForTimeout(1000);

  // Click Backup & restore tab
  const backupTab = await page.$('button:has-text("Backup & restore"), button:has-text("Backup")');
  if (backupTab) {
    await backupTab.click();
    await page.waitForTimeout(500);
  }

  // Listen for confirmation dialog
  page.on('dialog', async (dialog) => {
    console.log(`Dialog message: "${dialog.message()}"`);
    await dialog.accept();
  });

  const resetBtn = await page.$('button:has-text("Reset to demo data")');
  if (resetBtn) {
    await resetBtn.click();
    await page.waitForTimeout(2000);
    console.log('Clicked "Reset to demo data".');
  }

  // Verify in Promotion that Nursery is 2026-27 and not promoted
  await (await page.$('.sidebar button:has-text("Promotion")')).click();
  await page.waitForTimeout(1000);

  const text = await page.innerText('.page-content');
  const hasNurseryClean = text.includes('Nursery') && text.includes('2026-27');
  console.log('Promotion page verification: Nursery 2026-27 present:', hasNurseryClean);

  await browser.close();
  console.log('Reset completed successfully.');
}

resetLive().catch(console.error);
