/* 截取关键界面状态用于人工视觉检查 */
const { chromium } = require('playwright')
const fs = require('fs')
const OUT = '/workspace/verify/screenshots'
fs.mkdirSync(OUT, { recursive: true })
const HEADLESS_SHELL = `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1208/chrome-linux/headless_shell`

;(async () => {
  const browser = await chromium.launch({
    headless: true, executablePath: HEADLESS_SHELL,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  const context = await browser.newContext({ viewport: { width: 1440, height: 1200 }, deviceScaleFactor: 1 })
  const page = await context.newPage()
  await page.goto('http://127.0.0.1:5173/root-handoff', { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="root-handoff-page"]')
  await page.screenshot({ path: `${OUT}/01-initial.png`, fullPage: true })

  await page.click('[data-testid="scenario-seed"]')
  await page.waitForSelector('[data-testid="root-row-R3"]')
  await page.screenshot({ path: `${OUT}/02-root-seeded.png`, fullPage: true })

  await page.check('[data-testid="plant-check-R1"]')
  await page.check('[data-testid="plant-check-R2"]')
  await page.check('[data-testid="plant-check-R3"]')
  await page.click('[data-testid="submit-batch"]')
  await page.waitForSelector('[data-testid="submit-results-modal"]')
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${OUT}/03-submit-results.png`, fullPage: false })
  await page.click('[data-testid="handoff-results-slips"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="root-feedback"]')?.textContent?.includes('已交接 3 张'))
  await page.locator('[data-testid="submit-results-modal"] button:has-text("关闭")').click()

  await page.click('[data-testid="phone-tab-stake"]')
  await page.waitForSelector('[data-testid="stake-slip-R3"]')

  // 直接走一键剧本到终态截取最终界面
  await page.click('[data-testid="scenario-reset"]')
  await page.click('[data-testid="scenario-auto"]')
  await page.waitForSelector('[data-testid="audit-overall"][data-pass="true"]', { timeout: 60000 })
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${OUT}/04-audit-final.png`, fullPage: true })
  await page.click('[data-testid="phone-tab-root"]')
  await page.waitForSelector('[data-testid="root-phone-panel"]')
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${OUT}/05-root-final.png`, fullPage: true })
  await page.click('[data-testid="phone-tab-stake"]')
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${OUT}/06-stake-final.png`, fullPage: true })
  await browser.close()
  console.log('screenshots written to', OUT)
})().catch((e) => { console.error(e); process.exit(1) })
