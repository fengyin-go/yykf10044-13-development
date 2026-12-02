/**
 * 批组根检交接 —— 引擎级验收自检（Node，不依赖浏览器）。
 * 用法：
 *   ./frontend/node_modules/.bin/esbuild verify/handoff-check.ts --bundle --platform=node --format=esm --outfile=/tmp/handoff-check.mjs
 *   node /tmp/handoff-check.mjs
 */
import { HandoffService, MemoryStorage, SCENARIO } from '../frontend/src/handoff/engine'
import { runAcceptanceScript } from '../frontend/src/handoff/script'

const failures: string[] = []
function assert(cond: boolean, label: string, detail = '') {
  if (cond) {
    console.log(`  ✓ ${label}${detail ? ` — ${detail}` : ''}`)
  } else {
    failures.push(`${label}${detail ? ` — ${detail}` : ''}`)
    console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`)
  }
}

async function main() {
  const service = new HandoffService(new MemoryStorage())
  const result = await runAcceptanceScript(service, { delay: 0 })

  console.log('\n== 剧本步骤 ==')
  for (const step of result.steps) {
    const mark = step.ok ? (step.expected === false ? '⊘' : '✓') : '✗'
    console.log(`${String(step.seq).padStart(2)} ${mark} [${step.phase}] ${step.text}${step.message ? ` → ${step.message}` : ''}`)
  }

  console.log('\n== 关键规则 ==')
  assert(result.blockedR2Formal, 'R2 未核定试领正式换桩被拦截')
  assert(result.duplicateGuards.length === 4, '幂等回执齐全', `${result.duplicateGuards.length}`)

  const audit = result.audit
  console.log('\n== 最终核对 ==')
  for (const check of audit.checks) {
    console.log(`${check.pass ? '✓' : '✗'} [${check.testId}] ${check.label} | ${check.detail}`)
    assert(check.pass, check.label, check.detail)
  }
  assert(audit.pass, '总验收全部通过')

  const byCode = Object.fromEntries(audit.plants.map((p) => [p.plantCode, p]))
  assert(byCode.R1.depthCm === 14, 'R1 深度恒为 14 厘米', String(byCode.R1.depthCm))
  assert(byCode.R2.depthCm === 19, 'R2 深度恒为 19 厘米', String(byCode.R2.depthCm))
  assert(byCode.R3.depthCm === 22, 'R3 深度恒为 22 厘米', String(byCode.R3.depthCm))
  assert(byCode.R1.evidenceIds.join(',') === 'EV-R1-01,EV-R1-02', 'R1 证据不换株', byCode.R1.evidenceIds.join(','))
  assert(byCode.R2.evidenceIds.join(',') === 'EV-R2-01,EV-R2-02', 'R2 证据不换株', byCode.R2.evidenceIds.join(','))
  assert(byCode.R3.evidenceIds.join(',') === 'EV-R3-01,EV-R3-02', 'R3 证据不换株', byCode.R3.evidenceIds.join(','))
  for (const code of ['R1', 'R2', 'R3']) {
    assert(byCode[code].formalCount === 1, `${code} 各只有一次正式换桩`, `count=${byCode[code].formalCount} items=${byCode[code].formalItemNos.join(',')}`)
  }
  assert(byCode.R2.temporaryCount === 1, 'R2 临时固定恰好一笔且分账登记')
  assert(byCode.R2.verified, 'R2 最终凭原记录核定通过')

  // 独立存储拓扑检查：根检手机掉电检查点确实只有批次号 + R2
  const root = service.loadRoot()
  assert(root.batches.length === 1 && root.batches[0].batchNo === SCENARIO.batchNo, '根检手机仅存原批次号')
  assert(root.batches[0].plants.map((p) => p.plantCode).join(',') === 'R2', '根检手机仅见 R2')
  assert(root.returnedSlips.map((s) => s.plantCode).sort().join(',') === 'R1,R3', 'R1/R3 以重送原联归档')
  const stake = service.loadStake()
  assert(stake.slips.length === 3, '桩工手机独立留存三张分株联')
  const formalWorks = stake.works.filter((w) => w.kind === '正式换桩')
  assert(formalWorks.length === 3, '桩工台账正式换桩合计 3 笔（每株一笔）', formalWorks.map((w) => `${w.plantCode}:${w.itemNo}`).join(' '))
  const tempWorks = stake.works.filter((w) => w.kind === '临时固定')
  assert(tempWorks.length === 1 && tempWorks[0].plantCode === 'R2', '临时固定仅 R2 一笔')

  // 再跑一次重复导入/重复申领，确认存储层计数仍稳定
  service.importReturnPackages()
  service.claimFormalReplacement(`HJD-20261202-R2`, { itemNo: 'ZJ-R2-01' })
  const audit2 = service.buildAudit(SCENARIO.batchNo)
  assert(audit2.pass, '重复冲击后验收仍全部通过')
  const formal2 = service.loadStake().works.filter((w) => w.kind === '正式换桩')
  assert(formal2.length === 3, '重复冲击后正式换桩仍为 3 笔', String(formal2.length))

  if (failures.length) {
    console.error(`\n❌ ${failures.length} 项断言失败`)
    process.exit(1)
  }
  console.log('\n🎉 引擎验收剧本全部断言通过')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
