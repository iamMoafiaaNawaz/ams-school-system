import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const screenshotsDir = path.join(__dirname, 'screenshots');
if (!fs.existsSync(screenshotsDir)) {
  fs.mkdirSync(screenshotsDir, { recursive: true });
}

// Find possible dev server log paths
const possibleLogPaths = [
  'C:\\Users\\HC\\.gemini\\antigravity\\brain\\e8741dcf-8a90-4437-abaa-5d21607fbae8\\.system_generated\\tasks\\task-1733.log'
];

function getRecentDevServerLog() {
  for (const logPath of possibleLogPaths) {
    if (fs.existsSync(logPath)) {
      try {
        const content = fs.readFileSync(logPath, 'utf8');
        const lines = content.split('\n');
        return lines.slice(-20).join('\n');
      } catch (e) {
        return `Error reading log: ${e.message}`;
      }
    }
  }
  return 'No dev server log file found';
}

async function run() {
  console.log('--- STARTING PLAYWRIGHT CHECK-PAGES ---');
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      channel: 'chrome'
    });
  } catch (err) {
    console.log('Failed to launch with channel "chrome", trying default chromium:', err.message);
    browser = await chromium.launch({ headless: true });
  }

  const context = await browser.newContext({
    viewport: { width: 1366, height: 768 }
  });
  const page = await context.newPage();

  const consoleMessages = [];
  const pageErrors = [];

  page.on('console', (msg) => {
    const type = msg.type();
    if (type === 'error' || type === 'warning') {
      consoleMessages.push({ type, text: msg.text(), location: msg.location() });
    }
  });

  page.on('pageerror', (err) => {
    pageErrors.push({
      message: err.message,
      stack: err.stack,
      name: err.name
    });
  });

  console.log('Navigating to http://localhost:5173/?testMode=true...');
  await page.goto('http://localhost:5173/?testMode=true', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  // Check if first-time password setup is visible
  const isFirstRun = await page.$('text=Create Owner Password') || 
                     await page.$('text=First-time setup') || 
                     await page.$('text=Step 1 of 2') || 
                     await page.$('text=Step 1 of 3') || 
                     await page.$('text=Welcome to Your School System') || 
                     await page.$('label:has-text("Owner password")');
  if (isFirstRun) {
    console.log('First-time setup detected. Completing initial setup...');
    // Step 1: School Name if present
    const step1Btn = await page.$('button:has-text("Next: Set School Owner")');
    if (step1Btn) {
      await step1Btn.click();
      await page.waitForTimeout(600);
    }
    // Step 2: Owner
    const ownerNameInput = await page.$('input[placeholder="Enter full name"]');
    if (ownerNameInput) await ownerNameInput.fill('School Owner');
    const inputsStep1 = await page.$$('input[type="password"]');
    if (inputsStep1.length >= 2) {
      await inputsStep1[0].fill('admin1234');
      await inputsStep1[1].fill('admin1234');
      const nextBtn = await page.$('button:has-text("Next: Set School Administrator"), button:has-text("Next: Set Admin Password"), button[type="submit"]');
      if (nextBtn) await nextBtn.click();
      await page.waitForTimeout(1000);
    }
    // Step 3: Admin
    const adminNameInput = await page.$('input[placeholder="Enter administrator full name"]');
    if (adminNameInput) await adminNameInput.fill('School Admin');
    const inputsStep2 = await page.$$('input[type="password"]');
    if (inputsStep2.length >= 2) {
      await inputsStep2[0].fill('admin1234');
      await inputsStep2[1].fill('admin1234');
      const finishBtn = await page.$('button:has-text("Finish & Open School"), button[type="submit"]');
      if (finishBtn) await finishBtn.click();
      await page.waitForTimeout(2000);
    }
  }

  // Check if login screen is visible
  const isLogin = await page.$('text=Welcome back') || 
                  await page.$('text=Sign in to AMS Model School') || 
                  await page.$('button:has-text("Open school office")') ||
                  await page.$('input[type="password"]');
  if (isLogin) {
    console.log('Login screen detected. Signing in as Owner...');
    // Select Owner card if available
    const ownerCard = await page.$('button:has-text("Owner")');
    if (ownerCard) {
      await ownerCard.click();
      await page.waitForTimeout(200);
    }
    const pwdInput = await page.$('input[type="password"]');
    if (pwdInput) {
      await pwdInput.fill('admin1234');
      const signInBtn = await page.$('button:has-text("Open school office"), button:has-text("Sign in"), button[type="submit"]');
      if (signInBtn) await signInBtn.click();
      await page.waitForTimeout(2000);
    }
  }

  const pagesToTest = [
    'Dashboard',
    'Students',
    'Fee Register',
    'Bills & Print',
    'Results',
    'Promotion',
    'Settings',
    'Reports',
    'History',
    'Excel Import'
  ];

  const resultsSummary = [];

  for (const pageName of pagesToTest) {
    console.log(`\n========================================`);
    console.log(`TESTING PAGE: ${pageName}`);
    console.log(`========================================`);

    // Clear buffer for this page
    const pageConsoleMessages = [];
    const pageErrorsThisStep = [];

    const consoleListener = (msg) => {
      const type = msg.type();
      if (type === 'error' || type === 'warning') {
        pageConsoleMessages.push({ type, text: msg.text(), location: msg.location() });
      }
    };
    const errorListener = (err) => {
      pageErrorsThisStep.push({ message: err.message, stack: err.stack, name: err.name });
    };

    page.on('console', consoleListener);
    page.on('pageerror', errorListener);

    // Click the sidebar navigation item
    console.log(`Clicking sidebar item: ${pageName}...`);
    // Find button with exact or matching text in sidebar
    const navBtn = await page.$(`.sidebar button:has-text("${pageName}")`) ||
                   await page.$(`nav button:has-text("${pageName}")`) ||
                   await page.$(`button.nav-link:has-text("${pageName}")`);

    if (navBtn) {
      await navBtn.click();
    } else {
      console.log(`WARNING: Sidebar button for "${pageName}" not found! Trying generic selector...`);
      const genericBtn = await page.$(`button:has-text("${pageName}")`);
      if (genericBtn) await genericBtn.click();
    }

    // Wait 3 seconds per requirements
    await page.waitForTimeout(3000);

    page.off('console', consoleListener);
    page.off('pageerror', errorListener);

    // Inspect page content area
    const contentArea = await page.$('.page-content, main, .main-column');
    let isContentEmpty = false;
    let contentText = '';
    let contentHtml = '';
    if (contentArea) {
      contentText = (await contentArea.innerText()).trim();
      contentHtml = (await contentArea.innerHTML()).trim();
      isContentEmpty = contentText.length === 0;
    } else {
      isContentEmpty = true;
    }

    // Check for ErrorBoundary display
    const errorBoundary = await page.$('.error-boundary') || await page.$('text=Something went wrong');
    let errorBoundaryText = '';
    if (errorBoundary) {
      errorBoundaryText = await errorBoundary.innerText();
    }

    // Screenshot
    const screenshotPath = path.join(screenshotsDir, `${pageName.replace(/[^a-zA-Z0-9]/g, '_')}.png`);
    await page.screenshot({ path: screenshotPath, fullPage: true });

    // Dev server terminal output
    const devServerLogSnippet = getRecentDevServerLog();

    console.log(`Page Content Empty?: ${isContentEmpty}`);
    console.log(`Page Content Preview (first 100 chars): ${JSON.stringify(contentText.slice(0, 100))}`);
    if (errorBoundaryText) {
      console.log(`Error Boundary Detected! Text:\n${errorBoundaryText}`);
    }

    console.log(`Console Errors/Warnings (${pageConsoleMessages.length}):`);
    pageConsoleMessages.forEach((m, idx) => {
      console.log(`  [${idx + 1}] [${m.type.toUpperCase()}] ${m.text}`);
      if (m.location?.url) console.log(`      at ${m.location.url}:${m.location.lineNumber}:${m.location.columnNumber}`);
    });

    console.log(`Uncaught Page Errors (${pageErrorsThisStep.length}):`);
    pageErrorsThisStep.forEach((e, idx) => {
      console.log(`  [${idx + 1}] ${e.name}: ${e.message}`);
      if (e.stack) console.log(`      Stack:\n${e.stack}`);
    });

    console.log(`Recent Dev Server Terminal Output:\n${devServerLogSnippet}`);
    console.log(`Screenshot saved to: ${screenshotPath}`);

    // Horizontal scroll check at 1366px
    const scrollInfo = await page.evaluate(() => {
      const scrollWidth = document.documentElement.scrollWidth;
      const clientWidth = window.innerWidth;
      return {
        scrollWidth,
        clientWidth,
        hasHorizontalScroll: scrollWidth > clientWidth
      };
    });

    resultsSummary.push({
      pageName,
      isEmpty: isContentEmpty,
      hasErrorBoundary: !!errorBoundaryText,
      consoleErrors: pageConsoleMessages.filter(m => m.type === 'error').length,
      pageErrors: pageErrorsThisStep.length,
      hasHorizontalScroll: scrollInfo.hasHorizontalScroll,
      preview: contentText.slice(0, 80)
    });
  }

  console.log('\n========================================');
  console.log('SUMMARY OF ALL PAGES:');
  console.log('========================================');
  console.table(resultsSummary);

  await browser.close();
}

run().catch((err) => {
  console.error('Fatal script error:', err);
  process.exit(1);
});
