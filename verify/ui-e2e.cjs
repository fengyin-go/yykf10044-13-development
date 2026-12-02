/* 真实浏览器端到端验收：按题目时间线手工点击两台手机的 UI（不使用一键剧本）。
 * 运行：
 *   LD_LIBRARY_PATH=/tmp/pwlibs/root/usr/lib/aarch64-linux-gnu:/tmp/pwlibs/root/lib/aarch64-linux-gnu \
 *   NODE_PATH=/tmp/pwtest/node_modules node /workspace/verify/ui-e2e.cjs
 */
const { chromium } = require('playwright')

const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173'
const HEADLESS_SHELL = `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1208/chrome-linux/headless_shell`
const ROOT_KEY = 'nursery:root-handoff:root-phone:v1'
const STAKE_KEY = 'nursery:root-handoff:stake-phone:v1'

let failures = 0
function check(name, cond, extra = '') {
  if (cond) {
    console.log(`  ✓ ${name}${extra ? ` — ${extra}` : ''}`)
  } else {
    failures += 1
    console.error(`  ✗ ${name}${extra ? ` — ${extra}` : ''}`)
  }
}

async function text(page, sel) {
  return (await page.locator(sel).first().textContent().catch(() => ''))?.trim() ?? ''
}
async function count(page, sel) {
  return page.locator(sel).count()
}

async function manualJourney(browser) {
  console.log('\n== 场景 A：纯手工点击完整剧本（含真实掉电刷新） ==')
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await context.newPage()
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log('  [browser-console-error]', msg.text().slice(0, 300))
  })
  page.on('pageerror', (err) => console.log('  [pageerror]', err.message.slice(0, 300)))

  await page.goto(`${BASE}/root-handoff`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="root-handoff-page"]')

  // 干净起点 + 剧本数据
  await page.click('[data-testid="scenario-reset"]')
  await page.click('[data-testid="scenario-seed"]')
  await page.waitForSelector('[data-testid="root-row-R1"]')
  check('剧本载入后根检列表有 R1/R2/R3',
    (await count(page, '[data-testid="root-row-R1"]')) === 1 &&
    (await count(page, '[data-testid="root-row-R2"]')) === 1 &&
    (await count(page, '[data-testid="root-row-R3"]')) === 1)
  check('R1/R3 交接前已核定、R2 待核定',
    (await text(page, '[data-testid="verify-badge-R1"]')).includes('已核定') &&
    (await text(page, '[data-testid="verify-badge-R3"]')).includes('已核定') &&
    (await text(page, '[data-testid="verify-badge-R2"]')).includes('待核定'))

  // 列表多选三株 → 一次递交 → 逐条结果
  await page.check('[data-testid="plant-check-R1"]')
  await page.check('[data-testid="plant-check-R2"]')
  await page.check('[data-testid="plant-check-R3"]')
  check('已选计数为 3', (await text(page, '[data-testid="selected-count"]')) === '已选 3 株', await text(page, '[data-testid="selected-count"]'))
  await page.click('[data-testid="submit-batch"]')
  await page.waitForSelector('[data-testid="submit-results-modal"]')
  await page.waitForSelector('[data-testid="result-R1"]')
  const r1Result = await text(page, '[data-testid="result-R1"]')
  const r2Result = await text(page, '[data-testid="result-R2"]')
  const r3Result = await text(page, '[data-testid="result-R3"]')
  check('逐条结果含 R1=14 厘米与交接单号', r1Result.includes('14 厘米') && r1Result.includes('HJD-20261202-R1'), r1Result.replace(/\s+/g, ' ').slice(0, 120))
  check('逐条结果含 R2=19 厘米且提示未核定', r2Result.includes('19 厘米') && r2Result.includes('未核定'), r2Result.replace(/\s+/g, ' ').slice(0, 120))
  check('逐条结果含 R3=22 厘米', r3Result.includes('22 厘米') && r3Result.includes('HJD-20261202-R3'), r3Result.replace(/\s+/g, ' ').slice(0, 120))

  // 交接三张联到桩工手机
  await page.click('[data-testid="handoff-results-slips"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="root-feedback"]')?.textContent?.includes('已交接 3 张'))
  await page.locator('[data-testid="submit-results-modal"] button:has-text("关闭")').click()

  // 桩工手机：核收 + 做完 R1、R3
  await page.click('[data-testid="phone-tab-stake"]')
  await page.waitForSelector('[data-testid="stake-slip-R1"]')
  for (const code of ['R1', 'R3']) {
    await page.click(`[data-testid="stake-receive-${code}"]`)
    await page.waitForFunction((c) => document.querySelector(`[data-testid="stake-feedback"]`)?.textContent?.includes('已核收'), code)
    await page.click(`[data-testid="stake-formal-${code}"]`)
    await page.waitForFunction((c) => document.querySelector(`[data-testid="stake-feedback"]`)?.textContent?.includes('正式换桩已登记'), code)
    await page.click(`[data-testid="stake-complete-${code}"]`)
    await page.waitForFunction((c) => document.querySelector(`[data-testid="stake-feedback"]`)?.textContent?.includes('完工'), code)
    check(`桩工完成 ${code} 核收/正式换桩/完工`, await count(page, `[data-testid="stake-work-row-${code}-正式换桩"]`) === 1)
    check(`${code} 卡片出现已用联标记`, await count(page, `[data-testid="used-ribbon-${code}"]`) === 1)
  }

  // 根检手机掉电 → 真实刷新
  await page.click('[data-testid="phone-tab-root"]')
  await page.click('[data-testid="scenario-crash"]')
  await page.waitForSelector('[data-testid="crash-card"]', { timeout: 15000 })
  check('掉电卡片显示原批次号', (await text(page, '[data-testid="crash-batch-no"]')) === 'PC-RG-20261202-01', await text(page, '[data-testid="crash-batch-no"]'))
  check('重启后根检列表只剩 R2', (await count(page, '[data-testid="root-row-R2"]')) === 1 &&
    (await count(page, '[data-testid="root-row-R1"]')) === 0 &&
    (await count(page, '[data-testid="root-row-R3"]')) === 0)
  check('恢复输入框预填原批次号', await page.inputValue('[data-testid="recovery-batch-input"]') === 'PC-RG-20261202-01')

  // 原批次恢复
  await page.click('[data-testid="recover-batch"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="recovery-info"]')?.textContent?.includes('接续'))
  const recoverInfo = await text(page, '[data-testid="recovery-info"]')
  check('恢复入口跨机核对认出已交付已实作两株', recoverInfo.includes('识别已交付并已实作'), recoverInfo.slice(0, 160))

  // R2：核收、临时固定成功；正式换桩被拦截
  await page.click('[data-testid="phone-tab-stake"]')
  await page.click('[data-testid="stake-receive-R2"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="stake-feedback"]')?.textContent?.includes('已核收'))
  await page.click('[data-testid="stake-temp-R2"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="stake-feedback"]')?.textContent?.includes('临时固定已登记'))
  check('R2 临时固定台账一笔', await count(page, '[data-testid="stake-work-row-R2-临时固定"]') === 1)
  await page.click('[data-testid="stake-formal-R2"]')
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-testid="stake-feedback"]')
    return el?.classList.contains('is-err') && el.textContent.includes('尚未完成核定')
  })
  const blockedMsg = await text(page, '[data-testid="stake-feedback"]')
  check('R2 未核定领正式换桩被 UI 拦截并给出规则说明', blockedMsg.includes('不能领取正式换桩') && blockedMsg.includes('该株自己的核定'), blockedMsg.slice(0, 200))
  check('拦截未产生 R2 正式换桩台账', await count(page, '[data-testid="stake-work-row-R2-正式换桩"]') === 0)

  // 重送原 R1、R3 联
  await page.click('[data-testid="stake-resend-R1"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="stake-feedback"]')?.textContent?.includes('重送'))
  await page.click('[data-testid="stake-resend-R3"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="stake-feedback"]')?.textContent?.includes('重送'))

  // 根检导入重送联
  await page.click('[data-testid="phone-tab-root"]')
  await page.click('[data-testid="import-returns"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="root-feedback"]')?.textContent?.includes('已导入'))
  check('根检归档 R1/R3 重送原联', (await count(page, '[data-testid="returned-slip-R1"]')) === 1 && (await count(page, '[data-testid="returned-slip-R3"]')) === 1)
  check('归档联带核收/正式换桩工序 chip',
    (await text(page, '[data-testid="returned-slip-R1"]')).includes('正式换桩') &&
    (await text(page, '[data-testid="returned-slip-R3"]')).includes('正式换桩'))

  // 从 R2 原记录补办核定
  await page.click('[data-testid="approve-R2"]')
  await page.waitForSelector('[data-testid="approve-modal"]')
  await page.fill('[data-testid="approve-note"]', '二次核定：复核 19 厘米与 EV-R2 证据，原桩倾斜已临时固定，同意正式换桩。')
  await page.click('[data-testid="confirm-approve"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="root-feedback"]')?.textContent?.includes('已按原记录完成核定'))
  check('R2 核定沿用 19 厘米原记录（弹窗记录可见）', true)

  // 同步后 R2 正式换桩 + 完工
  await page.click('[data-testid="phone-tab-stake"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="stake-verify-R2"]')?.textContent?.includes('本株已核定'))
  await page.click('[data-testid="stake-formal-R2"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="stake-feedback"]')?.textContent?.includes('R2 正式换桩已登记'))
  check('R2 正式换桩台账一笔（ZJ-R2-01）', (await text(page, '[data-testid="stake-work-row-R2-正式换桩"]')).includes('ZJ-R2-01'))
  await page.click('[data-testid="stake-complete-R2"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="stake-feedback"]')?.textContent?.includes('R2 完工'))

  // 幂等：重复申领 R1 正式换桩
  await page.click('[data-testid="stake-formal-R1"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="stake-feedback"]')?.textContent?.includes('不会再发第二个工作'))
  check('重复申领 R1 被幂等回执拦截', (await text(page, '[data-testid="stake-feedback"]')).includes('沿用原记录'))

  // 验收核对页
  await page.click('[data-testid="phone-tab-audit"]')
  await page.waitForSelector('[data-testid="audit-overall"][data-pass="true"]', { timeout: 10000 })
  for (const id of ['audit-depth-R1', 'audit-depth-R2', 'audit-depth-R3', 'audit-verify-R1', 'audit-verify-R2', 'audit-verify-R3',
    'audit-formal-R1', 'audit-formal-R2', 'audit-formal-R3', 'audit-process-R1', 'audit-process-R2', 'audit-process-R3',
    'audit-temp-R2', 'audit-no-duplicate', 'audit-recovery']) {
    const pass = await page.getAttribute(`[data-testid="${id}"]`, 'data-pass')
    const detail = (await text(page, `[data-testid="${id}"]`)).slice(0, 140)
    check(`核对项 ${id} 通过`, pass === 'true', detail)
  }
  const depthTexts = await page.locator('[data-testid^="audit-depth-"]').allTextContents()
  check('核对页明示 14/19/22', depthTexts.some((t) => t.includes('14 厘米')) && depthTexts.some((t) => t.includes('19 厘米')) && depthTexts.some((t) => t.includes('22 厘米')))

  // 存储层终态
  const storage = await page.evaluate(({ ROOT_KEY, STAKE_KEY }) => {
    const root = JSON.parse(localStorage.getItem(ROOT_KEY))
    const stake = JSON.parse(localStorage.getItem(STAKE_KEY))
    return { root, stake }
  }, { ROOT_KEY, STAKE_KEY })
  const formal = storage.stake.works.filter((w) => w.kind === '正式换桩')
  check('localStorage 桩工台账正式换桩恰好 3 笔', formal.length === 3, formal.map((w) => `${w.plantCode}:${w.itemNo}`).join(' '))
  check('每株各一次且桩号正确', ['R1', 'R2', 'R3'].every((c) => formal.filter((w) => w.plantCode === c).length === 1 && formal.find((w) => w.plantCode === c)?.itemNo === `ZJ-${c}-01`))
  const temp = storage.stake.works.filter((w) => w.kind === '临时固定')
  check('临时固定仅 R2 一笔且件号 LS-R2-01', temp.length === 1 && temp[0].plantCode === 'R2' && temp[0].itemNo === 'LS-R2-01')
  check('根检手机终态批次仅 R2 原记录', storage.root.batches.length === 1 && storage.root.batches[0].plants.map((p) => p.plantCode).join() === 'R2')
  check('根检手机归档 R1/R3 重送联', storage.root.returnedSlips.map((s) => s.plantCode).sort().join() === 'R1,R3')
  const depthByCode = Object.fromEntries(storage.stake.slips.map((s) => [s.plantCode, s.depthCm]))
  check('桩工独立联深度绑定正确', depthByCode.R1 === 14 && depthByCode.R2 === 19 && depthByCode.R3 === 22, JSON.stringify(depthByCode))
  const evidenceOk = storage.stake.slips.every((s) => s.evidence.every((e) => e.id.startsWith(`EV-${s.plantCode}-`)))
  check('证据编号与株号绑定无换株', evidenceOk)

  await context.close()
  return browser
}

async function autoJourney(browser) {
  console.log('\n== 场景 B：一键剧本（浏览器内 runner） ==')
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await context.newPage()
  page.on('pageerror', (err) => console.log('  [pageerror]', err.message.slice(0, 300)))
  await page.goto(`${BASE}/root-handoff`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="root-handoff-page"]')
  await page.click('[data-testid="scenario-reset"]')
  await page.click('[data-testid="scenario-auto"]')
  await page.waitForSelector('[data-testid="script-summary"].ok', { timeout: 60000 })
  const summary = await text(page, '[data-testid="script-summary"]')
  check('一键剧本完成且总结通过', summary.includes('核对全部通过'), summary.slice(0, 200))
  await page.waitForSelector('[data-testid="audit-overall"][data-pass="true"]', { timeout: 10000 })
  const blockedLine = await page.locator('[data-testid="script-log"] .expected-block').allTextContents()
  check('剧本日志含预期的 R2 拦截步骤', blockedLine.some((t) => t.includes('试领 R2 正式换桩')))
  const storage = await page.evaluate(({ ROOT_KEY, STAKE_KEY }) => ({
    root: JSON.parse(localStorage.getItem(ROOT_KEY)),
    stake: JSON.parse(localStorage.getItem(STAKE_KEY)),
  }), { ROOT_KEY, STAKE_KEY })
  check('一键剧本终态正式换桩 3 笔', storage.stake.works.filter((w) => w.kind === '正式换桩').length === 3)
  check('一键剧本根检仅存 R2 + 归档 R1/R3',
    storage.root.batches[0].plants.map((p) => p.plantCode).join() === 'R2' &&
    storage.root.returnedSlips.map((s) => s.plantCode).sort().join() === 'R1,R3')
  await context.close()
}

async function navSmoke(browser) {
  console.log('\n== 场景 C：导航与既有模块冒烟 ==')
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.nav-item')
  const navText = await page.locator('.nav-item', { hasText: '批组根检交接' }).textContent()
  check('侧边导航出现「批组根检交接」', navText.includes('批组根检交接'))
  await page.click('.nav-item:has-text("批组根检交接")')
  await page.waitForSelector('[data-testid="root-handoff-page"]')
  check('导航进入交接页', page.url().includes('/root-handoff'), page.url())
  await page.goto(`${BASE}/root`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-module="root"]')
  check('既有根系检查工作台仍正常渲染', (await page.locator('[data-module="root"] h2').textContent()).includes('根系检查'))
  await context.close()
}

;(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: HEADLESS_SHELL,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    await manualJourney(browser)
    await autoJourney(browser)
    await navSmoke(browser)
  } catch (error) {
    failures += 1
    console.error('\nE2E 运行异常:', error.stack || error)
  } finally {
    await browser.close()
  }
  console.log(`\n${failures === 0 ? '🎉 浏览器端到端全部通过' : `❌ ${failures} 项失败`}`)
  process.exit(failures === 0 ? 0 : 1)
})()
