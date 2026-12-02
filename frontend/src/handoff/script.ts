/**
 * 验收剧本：严格按题目描述的时间线执行，供界面「一键演完整段验收」与
 * 仓外/自检脚本复用同一套引擎动作，避免两套实现漂移。
 *
 * 时间线：
 *  1. 播种 R1=14 / R2=19 / R3=22（R1、R3 已核定，R2 待核定）
 *  2. 根检列表多选三株，一次批量递交，逐条出交接单
 *  3. 三张联交接给支撑桩手机独立留存
 *  4. 桩工核收并做完 R1、R3（各一次正式换桩 + 完工），保留两张已用联
 *  5. 根检手机掉电：仅余原批次号与 R2
 *  6. 用原批次恢复；跨机核对识别 R1/R3 已交付已实作
 *  7. R2 试领临时固定（成功）与正式换桩（被本株核定规则拦截）
 *  8. 桩工重送原 R1、R3 分株联；根检导入归档，不重复派工
 *  9. 从 R2 原记录补办核定并同步；R2 领正式换桩、完工
 * 10. 重复重送/重复领取验证幂等；输出最终核对
 */
import { HandoffService, SCENARIO } from './engine'
import type { FinalAudit } from './types'

export interface ScriptStep {
  seq: number
  phase: string
  text: string
  ok: boolean
  expected?: boolean
  message?: string
}

export interface ScriptResult {
  steps: ScriptStep[]
  audit: FinalAudit
  blockedR2Formal: boolean
  duplicateGuards: string[]
}

export interface ScriptOptions {
  delay?: number
  onStep?: (step: ScriptStep) => void
  onChange?: () => void
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export async function runAcceptanceScript(service: HandoffService, options: ScriptOptions = {}): Promise<ScriptResult> {
  const steps: ScriptStep[] = []
  const delay = options.delay ?? 0
  let seq = 0
  const log = (phase: string, text: string, outcome: { ok: boolean; message: string }, extra: Partial<ScriptStep> = {}) => {
    seq += 1
    const step: ScriptStep = { seq, phase, text, ok: outcome.ok, message: outcome.message, ...extra }
    steps.push(step)
    options.onStep?.(step)
    options.onChange?.()
    return step
  }
  const tick = async () => {
    if (delay > 0) await wait(delay)
  }

  const batchNo = SCENARIO.batchNo
  const slipNo = (code: string) => `HJD-20261202-${code}`

  // 1. 重置 + 播种
  log('准备', '重置两台手机并载入 R1/R2/R3 剧本数据', service.seedScenario())
  await tick()

  // 2. 多选三株一次递交
  const submit = service.submitBatch(batchNo, ['R1', 'R2', 'R3'])
  log('根检手机', '列表多选 R1/R2/R3，一次批量递交并查看逐条结果', submit)
  await tick()

  // 3. 批量交接三张分株联
  log('交接', '把 R1/R2/R3 分株根检交接单移交支撑桩手机', service.handoffToStake({ batchNo }))
  await tick()

  // 4a. 桩工核收 R1、R3 并完成两株作业
  log('桩工手机', '核收 R1 分株联', service.receiveSlip(slipNo('R1')))
  log('桩工手机', 'R1 凭已核定领取正式换桩（桩号 ZJ-R1-01）', service.claimFormalReplacement(slipNo('R1'), { itemNo: 'ZJ-R1-01' }))
  log('桩工手机', 'R1 按原分株联完工登记', service.completeSlip(slipNo('R1')))
  log('桩工手机', '核收 R3 分株联', service.receiveSlip(slipNo('R3')))
  log('桩工手机', 'R3 凭已核定领取正式换桩（桩号 ZJ-R3-01）', service.claimFormalReplacement(slipNo('R3'), { itemNo: 'ZJ-R3-01' }))
  log('桩工手机', 'R3 按原分株联完工登记', service.completeSlip(slipNo('R3')))
  await tick()

  // 5. 根检手机掉电重启（检查点只剩批次号 + R2）
  log('掉电', '根检手机在记下两笔核收前掉电，模拟重启', service.simulatePowerLoss())
  await tick()

  // 6. 原批次恢复
  log('恢复', `用原批次号 ${batchNo} 进入恢复入口并跨机核对独立留存联`, service.recoverBatch(batchNo))
  await tick()

  // 7. R2：核收联、临时固定成功；正式换桩必须被拦截
  log('桩工手机', '核收 R2 分株联（恢复后续办）', service.receiveSlip(slipNo('R2')))
  const temp = service.registerTemporaryFix(slipNo('R2'), { itemNo: 'LS-R2-01' })
  log('桩工手机', 'R2 未核定，登记临时固定 LS-R2-01', temp)
  const blocked = service.claimFormalReplacement(slipNo('R2'), { itemNo: 'ZJ-R2-01' })
  log('桩工手机', '试领 R2 正式换桩（本株未核定，应被拦截）', blocked, { expected: !blocked.ok })
  await tick()

  // 8. 桩工重送原 R1/R3 联 → 根检导入
  const resend = service.resendSlipsToRoot([slipNo('R1'), slipNo('R3')])
  log('桩工手机', '重送原 R1、R3 分株联（含核收与实作记录）', resend)
  const imported = service.importReturnPackages()
  log('根检手机', '导入重送的 R1/R3 原分株联，恢复归档', imported)
  await tick()

  // 9. R2 原记录补办核定（深度 19 / 证据不变），同步桩工后领正式换桩、完工
  const approve = service.setPlantVerification(batchNo, `RG-20261202-R2`, {
    status: 'approved',
    verifier: SCENARIO.verifier,
    note: '二次核定：复核 R2 实测根深 19 厘米与 EV-R2-01/EV-R2-02 证据，原桩倾斜已临时固定，同意本株正式换桩。',
  })
  log('根检手机', '从 R2 原记录接着办核定（19 厘米与证据不变）并同步桩工联', approve)
  const r2Formal = service.claimFormalReplacement(slipNo('R2'), { itemNo: 'ZJ-R2-01' })
  log('桩工手机', 'R2 核定到位后领取正式换桩 ZJ-R2-01', r2Formal)
  log('桩工手机', 'R2 按原分株联完工登记', service.completeSlip(slipNo('R2')))
  await tick()

  // 10. 幂等性反复冲击：重送、导入、重复领取、重复完工都不得产生第二笔
  const dupResend = service.resendSlipsToRoot([slipNo('R1'), slipNo('R3')])
  log('幂等', '再次重送 R1/R3 原联', dupResend)
  const dupImport = service.importReturnPackages()
  log('幂等', '再次导入重送包', dupImport)
  const dupFormalR1 = service.claimFormalReplacement(slipNo('R1'), { itemNo: 'ZJ-R1-01' })
  log('幂等', '恢复后再次为 R1 申领正式换桩（应沿用原记录）', dupFormalR1, { expected: dupFormalR1.duplicated === true })
  const dupCompleteR3 = service.completeSlip(slipNo('R3'))
  log('幂等', '再次为 R3 完工登记（应沿用原记录）', dupCompleteR3, { expected: dupCompleteR3.duplicated === true })
  const dupTempR2 = service.registerTemporaryFix(slipNo('R2'))
  log('幂等', '再次登记 R2 临时固定（应沿用原记录）', dupTempR2, { expected: dupTempR2.duplicated === true })

  const audit = service.buildAudit(batchNo)
  const duplicateGuards = [
    dupFormalR1.message,
    dupCompleteR3.message,
    dupTempR2.message,
    dupImport.message,
  ]
  return { steps, audit, blockedR2Formal: blocked.ok === false, duplicateGuards }
}
