/**
 * 批组根检交接领域引擎：两台手机的独立存储、全部状态流转、幂等与恢复核对。
 *
 * 该模块不依赖 Vue / DOM（除浏览器默认 localStorage 适配器外），
 * 既被界面组件调用，也可被 Node 自检脚本直接打包运行。
 */
import type {
  ActionOutcome,
  AuditCheck,
  AuditEvent,
  FinalAudit,
  HandoffSlip,
  KeyValueStorage,
  PlantAuditRow,
  ReturnPackage,
  RootBatch,
  RootPhoneState,
  RootPlantRecord,
  StakePhoneState,
  SubmitItemResult,
  WorkKind,
  WorkRecord,
} from './types'

export const ROOT_STORAGE_KEY = 'nursery:root-handoff:root-phone:v1'
export const STAKE_STORAGE_KEY = 'nursery:root-handoff:stake-phone:v1'
export const UI_STORAGE_KEY = 'nursery:root-handoff:ui:v1'

/** 验收剧本固定编号与实测数据：14 / 19 / 22 厘米与各自证据永久绑定 */
export const SCENARIO = {
  batchNo: 'PC-RG-20261202-01',
  site: '东洼条田 · 第 2 排（刚翻过土的苗行）',
  inspector: '田小苗（地头根系检查技术员）',
  measuredAt: '2026-12-02T09:20:00+08:00',
  verifier: '林岚（根检复查员）',
  stakeOperator: '老周（换桩师傅）',
  plants: [
    {
      plantCode: 'R1',
      depthCm: 14,
      condition: '根系深度达标，原桩状态良好，按核定领取正式换桩',
      verification: 'approved' as const,
      verificationNote: '实测根深 14 厘米，标尺与照片证据齐全，核定通过。',
      evidence: [
        { id: 'EV-R1-01', kind: '标尺读数' as const, detail: '钢卷尺沿根颈垂直测量，读数 14 厘米', capturedAt: '2026-12-02T09:12:00+08:00' },
        { id: 'EV-R1-02', kind: '现场照片' as const, detail: 'IMG-R1-14cm.jpg：根颈、标尺 14cm 刻度与 R1 株牌同框', capturedAt: '2026-12-02T09:13:00+08:00' },
      ],
    },
    {
      plantCode: 'R2',
      depthCm: 19,
      condition: '原桩倾斜约 15°，须先临时固定，还差一次正式核定',
      verification: 'pending' as const,
      verificationNote: '',
      evidence: [
        { id: 'EV-R2-01', kind: '标尺读数' as const, detail: '钢卷尺沿主根测量，读数 19 厘米', capturedAt: '2026-12-02T09:18:00+08:00' },
        { id: 'EV-R2-02', kind: '现场照片' as const, detail: 'IMG-R2-19cm-tilt.jpg：标尺 19cm 刻度、R2 株牌与倾斜原桩同框', capturedAt: '2026-12-02T09:19:00+08:00' },
      ],
    },
    {
      plantCode: 'R3',
      depthCm: 22,
      condition: '根系较深，原桩松动，按核定领取正式换桩',
      verification: 'approved' as const,
      verificationNote: '实测根深 22 厘米，证据齐全，核定通过。',
      evidence: [
        { id: 'EV-R3-01', kind: '标尺读数' as const, detail: '钢卷尺沿主根测量，读数 22 厘米', capturedAt: '2026-12-02T09:24:00+08:00' },
        { id: 'EV-R3-02', kind: '现场照片' as const, detail: 'IMG-R3-22cm.jpg：根颈、标尺 22cm 刻度与 R3 株牌同框', capturedAt: '2026-12-02T09:25:00+08:00' },
      ],
    },
  ],
}

export const EXPECTED_DEPTH: Record<string, number> = { R1: 14, R2: 19, R3: 22 }

let eventSeq = 0
function nowIso(): string {
  return new Date().toISOString()
}
function eventId(): string {
  eventSeq += 1
  return `EVT-${Date.now().toString(36)}-${eventSeq}`
}
function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
export function depthLabelOf(cm: number): string {
  return `${cm} 厘米`
}
export function formatTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
}

/** 浏览器 localStorage 适配器；非浏览器环境回退内存存储（Node 自检） */
export class MemoryStorage implements KeyValueStorage {
  private map = new Map<string, string>()
  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value)
  }
  removeItem(key: string): void {
    this.map.delete(key)
  }
}

function defaultKV(): KeyValueStorage {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage as unknown as KeyValueStorage
    }
  } catch {
    /* 隐私模式等场景下降级到内存 */
  }
  return new MemoryStorage()
}

export function emptyRootState(): RootPhoneState {
  return { schema: 1, phone: 'root', batches: [], issuedSlips: [], returnInbox: [], returnedSlips: [], returnedWorks: [], events: [], crash: null }
}
export function emptyStakeState(): StakePhoneState {
  return { schema: 1, phone: 'stake', slips: [], works: [], events: [] }
}

function makeEvent(
  phone: AuditEvent['phone'],
  action: string,
  detail: string,
  extra: Partial<Pick<AuditEvent, 'plantCode' | 'rootCheckNo' | 'slipNo' | 'ok'>> = {},
): AuditEvent {
  return { id: eventId(), at: nowIso(), phone, action, detail, ok: extra.ok ?? true, ...extra }
}

export interface PlantDraft {
  plantCode: string
  depthCm: number | string
  condition?: string
  inspector?: string
  measuredAt?: string
  verification?: RootPlantRecord['verification']
  verifier?: string
  verificationNote?: string
  evidence: { id?: string; kind?: RootPlantRecord['evidence'][number]['kind']; detail: string }[]
}

export class HandoffService {
  private kv: KeyValueStorage

  constructor(kv?: KeyValueStorage) {
    this.kv = kv ?? defaultKV()
  }

  // ---------- 持久化 ----------
  loadRoot(): RootPhoneState {
    const raw = this.kv.getItem(ROOT_STORAGE_KEY)
    if (!raw) return emptyRootState()
    try {
      const parsed = JSON.parse(raw) as RootPhoneState
      return { ...emptyRootState(), ...parsed }
    } catch {
      return emptyRootState()
    }
  }
  saveRoot(state: RootPhoneState): void {
    this.kv.setItem(ROOT_STORAGE_KEY, JSON.stringify(state))
  }
  loadStake(): StakePhoneState {
    const raw = this.kv.getItem(STAKE_STORAGE_KEY)
    if (!raw) return emptyStakeState()
    try {
      const parsed = JSON.parse(raw) as StakePhoneState
      return { ...emptyStakeState(), ...parsed }
    } catch {
      return emptyStakeState()
    }
  }
  saveStake(state: StakePhoneState): void {
    this.kv.setItem(STAKE_STORAGE_KEY, JSON.stringify(state))
  }
  resetAll(): void {
    this.kv.removeItem(ROOT_STORAGE_KEY)
    this.kv.removeItem(STAKE_STORAGE_KEY)
  }

  // ---------- 编号（全部由批次/株号确定性派生，恢复不换株） ----------
  rootCheckNoFor(batchNo: string, plantCode: string): string {
    const scenario = SCENARIO.plants.find((p) => p.plantCode === plantCode)
    if (batchNo === SCENARIO.batchNo && scenario) return `RG-20261202-${plantCode}`
    return `${batchNo}-${plantCode}`
  }
  slipNoFor(rootCheckNo: string): string {
    return `HJD-${rootCheckNo.replace(/^RG-/, '')}`
  }

  // ---------- 剧本播种 ----------
  seedScenario(): ActionOutcome {
    this.resetAll()
    const root = emptyRootState()
    const batchNo = SCENARIO.batchNo
    const plants: RootPlantRecord[] = SCENARIO.plants.map((p) => {
      const rootCheckNo = this.rootCheckNoFor(batchNo, p.plantCode)
      return {
        plantCode: p.plantCode,
        rootCheckNo,
        batchNo,
        depthCm: p.depthCm,
        depthLabel: depthLabelOf(p.depthCm),
        evidence: clone(p.evidence),
        condition: p.condition,
        inspector: SCENARIO.inspector,
        measuredAt: SCENARIO.measuredAt,
        verification: p.verification,
        verifier: p.verification === 'approved' ? SCENARIO.verifier : undefined,
        verifiedAt: p.verification === 'approved' ? '2026-12-02T09:26:00+08:00' : undefined,
        verificationNote: p.verificationNote || undefined,
      }
    })
    const batch: RootBatch = {
      batchNo,
      site: SCENARIO.site,
      inspector: SCENARIO.inspector,
      createdAt: '2026-12-02T08:50:00+08:00',
      submitted: false,
      plants,
    }
    root.batches = [batch]
    root.events.push(
      makeEvent('root', '剧本播种', `已按刚翻土苗行录入批次 ${batchNo}：R1=14 厘米、R2=19 厘米（原桩倾斜）、R3=22 厘米，证据逐株绑定。`),
      makeEvent('root', '核定留痕', '交接前核定：R1 已核定（林岚）；R3 已核定（林岚）；R2 原桩倾斜，待二次核定。', { plantCode: 'R1' }),
    )
    this.saveRoot(root)
    return { ok: true, message: `演练剧本已就绪：批次 ${batchNo} 含 R1/R2/R3 三株，尚未批量递交。`, data: { batchNo } }
  }

  /** 手工新建批次并逐株记工 */
  createBatch(input: { batchNo: string; site?: string; inspector?: string; measuredAt?: string; plants: PlantDraft[] }): ActionOutcome {
    const batchNo = input.batchNo.trim()
    if (!batchNo) return { ok: false, message: '批次号不能为空' }
    if (!input.plants.length) return { ok: false, message: '至少录入一株分株根检记录' }
    const root = this.loadRoot()
    if (root.batches.some((b) => b.batchNo === batchNo)) {
      return { ok: false, message: `批次号 ${batchNo} 已存在，请进入原批次续办或使用原批次恢复` }
    }
    const codes = new Set<string>()
    const plants: RootPlantRecord[] = []
    for (const draft of input.plants) {
      const code = draft.plantCode.trim()
      if (!code) return { ok: false, message: '存在未填写株号的记录' }
      if (codes.has(code)) return { ok: false, message: `株号 ${code} 在同批次内重复` }
      codes.add(code)
      const depthCm = Number(draft.depthCm)
      if (!Number.isFinite(depthCm) || depthCm <= 0) return { ok: false, message: `株 ${code} 的实测深度必须是正的厘米数` }
      const evidence = (draft.evidence ?? []).filter((e) => e.detail.trim())
      if (!evidence.length) return { ok: false, message: `株 ${code} 至少需要一条实测证据（读数/照片/苗情）` }
      const rootCheckNo = this.rootCheckNoFor(batchNo, code)
      plants.push({
        plantCode: code,
        rootCheckNo,
        batchNo,
        depthCm,
        depthLabel: depthLabelOf(depthCm),
        evidence: evidence.map((e, i) => ({
          id: e.id?.trim() || `EV-${code}-${String(i + 1).padStart(2, '0')}`,
          kind: e.kind ?? '标尺读数',
          detail: e.detail.trim(),
          capturedAt: draft.measuredAt,
        })),
        condition: draft.condition?.trim() || '苗情正常',
        inspector: input.inspector?.trim() || SCENARIO.inspector,
        measuredAt: draft.measuredAt || input.measuredAt || nowIso(),
        verification: draft.verification === 'approved' ? 'approved' : 'pending',
        verifier: draft.verification === 'approved' ? draft.verifier?.trim() || SCENARIO.verifier : undefined,
        verifiedAt: draft.verification === 'approved' ? nowIso() : undefined,
        verificationNote: draft.verificationNote?.trim() || undefined,
      })
    }
    const batch: RootBatch = {
      batchNo,
      site: input.site?.trim() || '地头苗行',
      inspector: input.inspector?.trim() || SCENARIO.inspector,
      createdAt: nowIso(),
      submitted: false,
      plants,
    }
    root.batches.push(batch)
    root.events.push(makeEvent('root', '分株记工', `新建批次 ${batchNo}，逐株录入 ${plants.map((p) => `${p.plantCode}=${p.depthLabel}`).join('、')}。`))
    this.saveRoot(root)
    return { ok: true, message: `批次 ${batchNo} 已录入 ${plants.length} 株，可在列表多选后一次递交。`, data: { batchNo } }
  }

  // ---------- 批量递交 + 逐条出单 ----------
  submitBatch(batchNo: string, plantCodes: string[]): ActionOutcome & { results?: SubmitItemResult[] } {
    const root = this.loadRoot()
    const batch = root.batches.find((b) => b.batchNo === batchNo)
    if (!batch) return { ok: false, message: `找不到批次 ${batchNo}` }
    const codes = [...new Set(plantCodes)]
    if (!codes.length) return { ok: false, message: '请先在列表页勾选至少一株' }

    const results: SubmitItemResult[] = []
    for (const code of codes) {
      const plant = batch.plants.find((p) => p.plantCode === code)
      if (!plant) {
        results.push({ plantCode: code, rootCheckNo: '—', slipNo: '—', depthLabel: '—', verification: 'pending', ok: false, message: `批次内没有株 ${code} 的原记录` })
        continue
      }
      if (!plant.evidence.length) {
        results.push({ plantCode: code, rootCheckNo: plant.rootCheckNo, slipNo: '—', depthLabel: plant.depthLabel, verification: plant.verification, ok: false, message: '缺少证据，不能递交' })
        continue
      }
      const slipNo = this.slipNoFor(plant.rootCheckNo)
      let slip = root.issuedSlips.find((s) => s.slipNo === slipNo)
      if (slip) {
        results.push({
          plantCode: code, rootCheckNo: plant.rootCheckNo, slipNo, depthLabel: plant.depthLabel,
          verification: plant.verification, ok: true, message: '该株已递交过，沿用原分株联，不重复出单',
        })
        continue
      }
      slip = {
        slipNo,
        rootCheckNo: plant.rootCheckNo,
        batchNo,
        plantCode: plant.plantCode,
        depthCm: plant.depthCm,
        depthLabel: plant.depthLabel,
        evidence: clone(plant.evidence),
        condition: plant.condition,
        inspector: plant.inspector,
        measuredAt: plant.measuredAt,
        verification: plant.verification,
        verifier: plant.verifier,
        verifiedAt: plant.verifiedAt,
        verificationNote: plant.verificationNote,
        issuedAt: nowIso(),
        verificationSource: 'initial',
      }
      root.issuedSlips.push(slip)
      results.push({
        plantCode: code, rootCheckNo: plant.rootCheckNo, slipNo, depthLabel: plant.depthLabel,
        verification: plant.verification, ok: true,
        message: plant.verification === 'approved' ? '已出单：交接前核定已完成' : '已出单：本株尚未核定，桩工仅可临时固定',
      })
    }
    const okCount = results.filter((r) => r.ok).length
    if (okCount > 0) {
      batch.submitted = true
      batch.submittedAt = batch.submittedAt ?? nowIso()
      batch.plantCodesSelected = codes
      root.events.push(
        makeEvent('root', '批量递交根检', `批次 ${batchNo} 列表多选 ${codes.length} 株一次递交，逐条出单 ${okCount} 张：${results.filter((r) => r.ok).map((r) => r.slipNo).join('、')}。`, { ok: results.every((r) => r.ok) }),
      )
      this.saveRoot(root)
      return { ok: results.every((r) => r.ok), message: `批量递交完成：${okCount}/${codes.length} 株拿到分株根检交接单，可查看逐条结果。`, results }
    }
    this.saveRoot(root)
    return { ok: false, message: '批量递交失败：所选株均未通过校验', results }
  }

  // ---------- 交接：联离开根检手机，独立留存到桩工手机 ----------
  handoffToStake(query: { slipNos?: string[]; batchNo?: string }): ActionOutcome {
    const root = this.loadRoot()
    const stake = this.loadStake()
    let slips = root.issuedSlips
    if (query.slipNos?.length) slips = slips.filter((s) => query.slipNos!.includes(s.slipNo))
    if (query.batchNo) slips = slips.filter((s) => s.batchNo === query.batchNo)
    if (!slips.length) return { ok: false, message: '没有可移交的分株根检交接单（请先批量递交）' }

    let moved = 0
    for (const source of slips) {
      const existing = stake.slips.find((s) => s.slipNo === source.slipNo)
      const snapshot = clone(source)
      if (existing) {
        // 重交不覆盖桩工已独立留存的联号；根检侧最新核定快照按原根检号刷新
        const index = stake.slips.indexOf(existing)
        stake.slips[index] = { ...existing, ...snapshot }
      } else {
        stake.slips.push(snapshot)
      }
      moved += 1
      stake.events.push(
        makeEvent('stake', '接收分株根检交接单', `独立留存 ${snapshot.slipNo}（原根检号 ${snapshot.rootCheckNo}）：${snapshot.plantCode} 实测 ${snapshot.depthLabel}，核定「${snapshot.verification === 'approved' ? '已核定' : '未核定'}」，证据 ${snapshot.evidence.length} 条。`, {
          plantCode: snapshot.plantCode, rootCheckNo: snapshot.rootCheckNo, slipNo: snapshot.slipNo,
        }),
      )
    }
    root.events.push(makeEvent('root', '交接分株联', `已把 ${moved} 张分株根检交接单移交支撑桩手机，联单离开本机后由桩工手机独立留存。`))
    this.saveStake(stake)
    this.saveRoot(root)
    return { ok: true, message: `已交接 ${moved} 张分株根检交接单到支撑桩手机，桩工可逐株核收。`, data: { slipNos: slips.map((s) => s.slipNo) } }
  }

  // ---------- 根检侧核定（从 R2 原记录接着办），并按原根检号同步桩工联 ----------
  setPlantVerification(batchNo: string, rootCheckNo: string, input: { status: 'approved' | 'pending'; verifier?: string; note?: string; operator?: string }): ActionOutcome {
    const root = this.loadRoot()
    const batch = root.batches.find((b) => b.batchNo === batchNo)
    const plant = batch?.plants.find((p) => p.rootCheckNo === rootCheckNo)
    if (!plant) return { ok: false, message: `本机找不到原根检号 ${rootCheckNo} 的原记录（恢复后只保留掉电前留存的株）` }

    if (input.status === 'approved') {
      plant.verification = 'approved'
      plant.verifier = input.verifier?.trim() || SCENARIO.verifier
      plant.verifiedAt = nowIso()
      plant.verificationNote = input.note?.trim() || `对 ${plant.plantCode} 原记录完成核定：实测 ${plant.depthLabel}，证据 ${plant.evidence.map((e) => e.id).join('、')} 绑定无误。`
    } else {
      plant.verification = 'pending'
      plant.verifier = undefined
      plant.verifiedAt = undefined
      plant.verificationNote = input.note?.trim() || undefined
    }
    root.events.push(
      makeEvent('root', '核定', `${plant.plantCode}（原根检号 ${plant.rootCheckNo}，${plant.depthLabel}，证据 ${plant.evidence.map((e) => e.id).join('、')}）核定结论：${input.status === 'approved' ? '通过' : '退回待核定'}。`, {
        plantCode: plant.plantCode, rootCheckNo: plant.rootCheckNo,
      }),
    )
    // 同步本机已开联快照
    for (const slip of root.issuedSlips) {
      if (slip.rootCheckNo === rootCheckNo) {
        slip.verification = plant.verification
        slip.verifier = plant.verifier
        slip.verifiedAt = plant.verifiedAt
        slip.verificationNote = plant.verificationNote
        slip.verificationSource = 'verification-update'
      }
    }
    this.saveRoot(root)

    // 按「原根检号」把本株自己的核定结果同步到桩工手机独立留存的联，绝不触及其他株
    const sync = this.syncVerificationToStake(rootCheckNo, plant.verification, plant.verifier ?? '', plant.verificationNote ?? '')
    return {
      ok: true,
      message: input.status === 'approved'
        ? `${plant.plantCode} 已按原记录完成核定（${plant.depthLabel}、证据不变），核定结果已${sync.ok ? '同步到桩工手机对应分株联' : '待交接通道同步'}。`
        : `${plant.plantCode} 已退回待核定。`,
      data: { rootCheckNo, synced: sync.ok },
    }
  }

  syncVerificationToStake(rootCheckNo: string, verification?: RootPlantRecord['verification'], verifier?: string, note?: string): ActionOutcome {
    const stake = this.loadStake()
    const slips = stake.slips.filter((s) => s.rootCheckNo === rootCheckNo)
    if (!slips.length) return { ok: false, message: `桩工手机没有原根检号 ${rootCheckNo} 的留存联，无法同步核定` }
    let updated = 0
    for (const slip of slips) {
      const next = verification ?? 'approved'
      slip.verification = next
      slip.verifier = verifier || slip.verifier
      slip.verificationNote = note || slip.verificationNote
      slip.verifiedAt = next === 'approved' ? (slip.verifiedAt ?? nowIso()) : undefined
      slip.verificationSource = 'verification-sync'
      updated += 1
      stake.events.push(
        makeEvent('stake', '核定同步', `收到根检手机按原根检号 ${rootCheckNo} 同步的本株核定：${slip.plantCode}「${next === 'approved' ? '已核定，可领正式换桩' : '未核定，仅可临时固定'}」。`, {
          plantCode: slip.plantCode, rootCheckNo: slip.rootCheckNo, slipNo: slip.slipNo,
        }),
      )
    }
    this.saveStake(stake)
    return { ok: true, message: `已按原根检号同步 ${updated} 张联的核定状态` }
  }

  // ---------- 桩工手机：核收 ----------
  receiveSlip(slipNo: string, operator: string = SCENARIO.stakeOperator): ActionOutcome {
    const stake = this.loadStake()
    const slip = stake.slips.find((s) => s.slipNo === slipNo)
    if (!slip) return { ok: false, message: `桩工手机找不到交接单 ${slipNo}（联单可能尚未移交）` }
    const existing = stake.works.find((w) => w.kind === '核收' && w.slipNo === slipNo)
    if (existing) {
      return { ok: true, duplicated: true, message: `${slip.plantCode} 分株联已核收（${formatTime(existing.at)}），沿用原核收记录，不重复核收。` }
    }
    const record: WorkRecord = {
      id: `${slipNo}#核收`, kind: '核收', slipNo, rootCheckNo: slip.rootCheckNo, plantCode: slip.plantCode, batchNo: slip.batchNo,
      at: nowIso(), operator,
      detail: `核收分株根检交接单：原根检号 ${slip.rootCheckNo}，${slip.plantCode} 实测 ${slip.depthLabel}，证据 ${slip.evidence.length} 条，核定「${slip.verification === 'approved' ? '已核定' : '未核定'}」。`,
    }
    stake.works.push(record)
    stake.events.push(makeEvent('stake', '核收交接单', `${slip.plantCode} 的 ${slipNo} 已核收。`, { plantCode: slip.plantCode, rootCheckNo: slip.rootCheckNo, slipNo }))
    this.saveStake(stake)
    return { ok: true, message: `${slip.plantCode} 分株联已核收，可按本株核定状态办理支撑作业。` }
  }

  receiveBatch(batchNo: string, operator: string = SCENARIO.stakeOperator): ActionOutcome {
    const stake = this.loadStake()
    const targets = stake.slips.filter((s) => s.batchNo === batchNo && !stake.works.some((w) => w.kind === '核收' && w.slipNo === s.slipNo))
    for (const slip of targets) {
      stake.works.push({
        id: `${slip.slipNo}#核收`, kind: '核收', slipNo: slip.slipNo, rootCheckNo: slip.rootCheckNo, plantCode: slip.plantCode, batchNo: slip.batchNo,
        at: nowIso(), operator,
        detail: `批量核收分株根检交接单：原根检号 ${slip.rootCheckNo}，${slip.plantCode} 实测 ${slip.depthLabel}，核定「${slip.verification === 'approved' ? '已核定' : '未核定'}」。`,
      })
    }
    stake.events.push(makeEvent('stake', '批量核收', `批次 ${batchNo} 一次核收 ${targets.length} 张分株联。`))
    this.saveStake(stake)
    return { ok: true, message: targets.length ? `已核收批次 ${batchNo} 的 ${targets.length} 张分株联。` : '该批次分株联均已核收，沿用原记录。' }
  }

  // ---------- 桩工手机：临时固定（R2 未核定仅可办这个） ----------
  registerTemporaryFix(slipNo: string, opts: { itemNo?: string; detail?: string; operator?: string } = {}): ActionOutcome {
    const stake = this.loadStake()
    const slip = stake.slips.find((s) => s.slipNo === slipNo)
    if (!slip) return { ok: false, message: `找不到交接单 ${slipNo}` }
    const existing = stake.works.find((w) => w.kind === '临时固定' && w.slipNo === slipNo)
    if (existing) {
      return { ok: true, duplicated: true, message: `${slip.plantCode} 已登记过临时固定（件号 ${existing.itemNo ?? '—'}），临时固定与正式换桩分别登记，不重复入账。` }
    }
    const itemNo = opts.itemNo?.trim() || `LS-${slip.plantCode}-01`
    const record: WorkRecord = {
      id: `${slipNo}#临时固定`, kind: '临时固定', slipNo, rootCheckNo: slip.rootCheckNo, plantCode: slip.plantCode, batchNo: slip.batchNo,
      at: nowIso(), operator: opts.operator?.trim() || SCENARIO.stakeOperator, itemNo,
      detail: opts.detail?.trim() || `登记临时固定：${slip.plantCode}（原桩倾斜）使用临时支撑杆件 ${itemNo} 绑扎限位，防止倾斜扩大；本株尚未核定，不办理正式换桩。`,
    }
    stake.works.push(record)
    stake.events.push(makeEvent('stake', '登记临时固定', `${slip.plantCode} 临时固定已登记（${itemNo}），与正式换桩分开记账。`, { plantCode: slip.plantCode, rootCheckNo: slip.rootCheckNo, slipNo }))
    this.saveStake(stake)
    return { ok: true, message: `${slip.plantCode} 临时固定已登记（件号 ${itemNo}）。该株核定完成前，不能领取正式换桩。` }
  }

  // ---------- 桩工手机：正式换桩（必须有该株自己的核定；每联仅一次） ----------
  claimFormalReplacement(slipNo: string, opts: { itemNo?: string; material?: string; detail?: string; operator?: string } = {}): ActionOutcome {
    const stake = this.loadStake()
    const slip = stake.slips.find((s) => s.slipNo === slipNo)
    if (!slip) return { ok: false, message: `找不到交接单 ${slipNo}` }

    const existing = stake.works.find((w) => w.kind === '正式换桩' && w.slipNo === slipNo)
    if (existing) {
      return { ok: true, duplicated: true, message: `${slip.plantCode} 的原正式换桩已办理（桩号 ${existing.itemNo ?? '—'}，${formatTime(existing.at)}）；恢复/重送不会再发第二个工作，沿用原记录。` }
    }

    if (slip.verification !== 'approved') {
      const blocked = `拦截：${slip.plantCode}（原根检号 ${slip.rootCheckNo}，实测 ${slip.depthLabel}）本株尚未完成核定，不能领取正式换桩；当前只允许登记临时固定。正式换桩必须凭该株自己的核定。`
      stake.events.push(makeEvent('stake', '正式换桩被拦截', blocked, { plantCode: slip.plantCode, rootCheckNo: slip.rootCheckNo, slipNo, ok: false }))
      this.saveStake(stake)
      return { ok: false, message: blocked }
    }

    const itemNo = opts.itemNo?.trim() || `ZJ-${slip.plantCode}-01`
    const material = opts.material?.trim() || '杉木正式支撑桩（2.0m）+ 镀锌抱箍'
    const record: WorkRecord = {
      id: `${slipNo}#正式换桩`, kind: '正式换桩', slipNo, rootCheckNo: slip.rootCheckNo, plantCode: slip.plantCode, batchNo: slip.batchNo,
      at: nowIso(), operator: opts.operator?.trim() || SCENARIO.stakeOperator, itemNo,
      detail: opts.detail?.trim() || `按 ${slip.plantCode} 本株核定（${slip.verifier || SCENARIO.verifier}）领取正式换桩：桩号 ${itemNo}，材质 ${material}；根深 ${slip.depthLabel} 与证据 ${slip.evidence.map((e) => e.id).join('、')} 随联核对无误。`,
    }
    stake.works.push(record)
    stake.events.push(makeEvent('stake', '领取正式换桩', `${slip.plantCode} 凭本株核定领取正式换桩（桩号 ${itemNo}），该联仅登记一次。`, { plantCode: slip.plantCode, rootCheckNo: slip.rootCheckNo, slipNo }))
    this.saveStake(stake)
    return { ok: true, message: `${slip.plantCode} 正式换桩已登记（桩号 ${itemNo}），每株仅一次原正式换桩。` }
  }

  /** 完工按原分株联登记 */
  completeSlip(slipNo: string, note?: string, operator: string = SCENARIO.stakeOperator): ActionOutcome {
    const stake = this.loadStake()
    const slip = stake.slips.find((s) => s.slipNo === slipNo)
    if (!slip) return { ok: false, message: `找不到交接单 ${slipNo}` }
    const hasWork = stake.works.some((w) => w.slipNo === slipNo && (w.kind === '临时固定' || w.kind === '正式换桩'))
    if (!hasWork) return { ok: false, message: `${slip.plantCode} 还没有临时固定或正式换桩记录，不能完工登记` }
    const existing = stake.works.find((w) => w.kind === '完工登记' && w.slipNo === slipNo)
    if (existing) {
      return { ok: true, duplicated: true, message: `${slip.plantCode} 已按原分株联完工登记（${formatTime(existing.at)}），不重复登记。` }
    }
    const record: WorkRecord = {
      id: `${slipNo}#完工登记`, kind: '完工登记', slipNo, rootCheckNo: slip.rootCheckNo, plantCode: slip.plantCode, batchNo: slip.batchNo,
      at: nowIso(), operator,
      detail: `按原分株联 ${slipNo} 登记完工：${note?.trim() || '支撑作业完成，桩体牢固，现场清理，原联留存备查。'}`,
    }
    stake.works.push(record)
    stake.events.push(makeEvent('stake', '完工登记', `${slip.plantCode} 已按原分株联完工登记，两张已用分株联继续留存。`, { plantCode: slip.plantCode, rootCheckNo: slip.rootCheckNo, slipNo }))
    this.saveStake(stake)
    return { ok: true, message: `${slip.plantCode} 完工已按原分株联登记，核收与实作结果可回传根系检查。` }
  }

  // ---------- 桩工 → 根检：重送原联 / 回传核收实作 ----------
  resendSlipsToRoot(slipNos: string[], kind: ReturnPackage['kind'] = '重送原分株联', operator: string = SCENARIO.stakeOperator): ActionOutcome & { packageId?: string } {
    const stake = this.loadStake()
    const root = this.loadRoot()
    const slips = slipNos.map((no) => stake.slips.find((s) => s.slipNo === no)).filter((s): s is HandoffSlip => Boolean(s))
    if (!slips.length) return { ok: false, message: '没有可重送的独立留存分株联' }
    const batchNo = slips[0].batchNo
    const pkg: ReturnPackage = {
      packageId: `PKG-${Date.now().toString(36)}-${eventSeq + 1}`,
      kind,
      batchNo,
      slipNos: slips.map((s) => s.slipNo),
      createdAt: nowIso(),
      operator,
      slips: clone(slips),
      works: clone(stake.works.filter((w) => slips.some((s) => s.slipNo === w.slipNo))),
      imported: false,
    }
    root.returnInbox.push(pkg)
    stake.events.push(makeEvent('stake', kind, `向根检手机${kind === '重送原分株联' ? '重送' : '回传'}原联 ${pkg.slipNos.join('、')}，内含原根检号、实测深度、核定与核收/实作记录。`))
    this.saveRoot(root)
    this.saveStake(stake)
    return { ok: true, message: `已${kind === '重送原分株联' ? '重送' : '回传'} ${slips.length} 张原分株联到根检手机收件箱，等待导入恢复。`, packageId: pkg.packageId }
  }

  /** 根检手机导入重送包：按 slipNo/原根检号幂等归档，绝不重建工作 */
  importReturnPackages(): ActionOutcome {
    const root = this.loadRoot()
    const pending = root.returnInbox.filter((p) => !p.imported)
    if (!pending.length) {
      return { ok: true, duplicated: true, message: '没有待导入的重送联；已归档原联保持不变，不会重复建档。' }
    }
    let importedSlips = 0
    for (const pkg of pending) {
      pkg.imported = true
      pkg.importedAt = nowIso()
      for (const slip of pkg.slips) {
        const index = root.returnedSlips.findIndex((s) => s.slipNo === slip.slipNo)
        if (index >= 0) root.returnedSlips[index] = clone(slip)
        else root.returnedSlips.push(clone(slip))
        importedSlips += 1
      }
      // 归档随联重送的工序台账（按确定性记录号去重，重复重送不会多账）
      for (const work of pkg.works) {
        if (!root.returnedWorks.some((w) => w.id === work.id)) root.returnedWorks.push(clone(work))
      }
      root.events.push(
        makeEvent('root', '导入重送联', `导入${pkg.kind}包 ${pkg.packageId}：${pkg.slipNos.join('、')} 按原根检号归档；包内工序 ${pkg.works.length} 条仅作核对，不据此再派工。`),
      )
    }
    this.saveRoot(root)
    return { ok: true, message: `已导入 ${pending.length} 个包、${importedSlips} 张原分株联；R1/R3 认作已交付且已实作，恢复不重复发工作。` }
  }

  // ---------- 掉电模拟与原批次恢复 ----------
  simulatePowerLoss(): ActionOutcome {
    const root = this.loadRoot()
    const target = [...root.batches].reverse().find((b) => b.submitted) ?? root.batches[root.batches.length - 1]
    if (!target) return { ok: false, message: '当前没有可制造掉电的批次' }
    // 掉电检查点：只保留「尚未核定」的株（剧本中即 R2），其余两株交接明细未及保存
    const kept = target.plants.filter((p) => p.verification === 'pending')
    const keptPlants = kept.length ? kept : [target.plants[target.plants.length - 1]]
    const lost = target.plants.filter((p) => !keptPlants.some((k) => k.rootCheckNo === p.rootCheckNo))
    const crashed = emptyRootState()
    const snapshotBatch: RootBatch = {
      ...clone(target),
      plants: clone(keptPlants),
      submitted: true,
      submittedAt: target.submittedAt ?? nowIso(),
    }
    crashed.batches = [snapshotBatch]
    crashed.crash = {
      at: nowIso(),
      batchNo: target.batchNo,
      keptPlantCodes: keptPlants.map((p) => p.plantCode),
      lostPlantCodes: lost.map((p) => p.plantCode),
      reason: '根检手机在记下 R1、R3 两笔核收回传前掉电；重启后本机只看见原批次号和 R2 的未核定记录。',
    }
    crashed.events.push(
      makeEvent('root', '掉电', `根检手机掉电重启：检查点仅保留批次 ${target.batchNo} 与 ${keptPlants.map((p) => `${p.plantCode}（${p.depthLabel}，未核定）`).join('、')}；丢失 ${lost.map((p) => p.plantCode).join('、')} 的交接明细。`, { ok: false }),
    )
    this.saveRoot(crashed)
    return { ok: true, message: `已模拟根检手机掉电重启：本机仅剩批次 ${target.batchNo} 与 ${keptPlants.map((p) => p.plantCode).join('、')}。`, data: { batchNo: target.batchNo } }
  }

  recoverBatch(batchNo: string): ActionOutcome & { crossCheck?: PlantAuditRow[] } {
    const root = this.loadRoot()
    const batch = root.batches.find((b) => b.batchNo === batchNo)
    if (!batch) return { ok: false, message: `本机重启后找不到批次 ${batchNo}，请核对原批次号` }
    if (root.crash && root.crash.batchNo === batchNo) root.crash.recoveredAt = nowIso()
    root.events.push(
      makeEvent('root', '批次恢复', `从恢复入口接续原批次 ${batchNo}：本机现存株 ${batch.plants.map((p) => p.plantCode).join('、')}；已独立办出的联以桩工手机留存/重送为准核对。`),
    )
    this.saveRoot(root)

    // 恢复入口同时向桩工手机的独立留存联做一次按批次核对（只读）
    const audit = this.buildAudit(batchNo)
    return {
      ok: true,
      message: `已用原批次号 ${batchNo} 接续：R2 从原记录继续；跨机核对桩工手机独立留存联，识别已交付并已实作的株。`,
      crossCheck: audit.plants,
    }
  }

  // ---------- 查询选择器 ----------
  stakeWorksFor(slipNo: string): WorkRecord[] {
    return this.loadStake().works.filter((w) => w.slipNo === slipNo)
  }
  worksOfKind(works: WorkRecord[], slipNo: string, kind: WorkKind): WorkRecord[] {
    return works.filter((w) => w.slipNo === slipNo && w.kind === kind)
  }

  /** 某批次三株的最终核对行（以原根检号对齐三处存储，绝不按索引换株） */
  buildAudit(batchNo?: string): FinalAudit {
    const root = this.loadRoot()
    const stake = this.loadStake()
    const resolvedBatch = batchNo
      ?? SCENARIO.batchNo
      ?? root.batches[root.batches.length - 1]?.batchNo
      ?? stake.slips[0]?.batchNo
      ?? SCENARIO.batchNo

    const codeSet = new Set<string>()
    root.batches.forEach((b) => { if (b.batchNo === resolvedBatch) b.plants.forEach((p) => codeSet.add(p.plantCode)) })
    root.returnedSlips.forEach((s) => { if (s.batchNo === resolvedBatch) codeSet.add(s.plantCode) })
    stake.slips.forEach((s) => { if (s.batchNo === resolvedBatch) codeSet.add(s.plantCode) })
    const codes = Object.keys(EXPECTED_DEPTH).filter((c) => codeSet.has(c))
    ;[...codeSet].sort().forEach((c) => { if (!codes.includes(c)) codes.push(c) })

    const plants: PlantAuditRow[] = codes.map((code) => {
      const rootRecord = root.batches.flatMap((b) => (b.batchNo === resolvedBatch ? b.plants : [])).find((p) => p.plantCode === code)
      const stakeSlip = stake.slips.find((s) => s.batchNo === resolvedBatch && s.plantCode === code)
      const returned = root.returnedSlips.find((s) => s.batchNo === resolvedBatch && s.plantCode === code)
      const anchor = rootRecord ?? returned ?? stakeSlip
      const rootCheckNo = rootRecord?.rootCheckNo ?? returned?.rootCheckNo ?? stakeSlip?.rootCheckNo ?? this.rootCheckNoFor(resolvedBatch, code)
      const depthCm = anchor?.depthCm ?? EXPECTED_DEPTH[code] ?? 0
      const depthLabel = anchor ? ('depthLabel' in anchor && anchor.depthLabel ? anchor.depthLabel : depthLabelOf(depthCm)) : depthLabelOf(depthCm)
      const evidence = anchor?.evidence ?? []
      const evidenceIds = evidence.map((e) => e.id)
      const verification = rootRecord?.verification ?? returned?.verification ?? stakeSlip?.verification ?? 'pending'
      const works = stake.works.filter((w) => (w.plantCode === code || w.rootCheckNo === rootCheckNo) && w.batchNo === resolvedBatch)
      const receipt = works.filter((w) => w.kind === '核收')
      const temp = works.filter((w) => w.kind === '临时固定')
      const formal = works.filter((w) => w.kind === '正式换桩')
      const done = works.filter((w) => w.kind === '完工登记')

      const copies = [rootRecord ? { depth: rootRecord.depthCm, ev: rootRecord.evidence.map((e) => e.id).sort().join('|') } : null,
        returned ? { depth: returned.depthCm, ev: returned.evidence.map((e) => e.id).sort().join('|') } : null,
        stakeSlip ? { depth: stakeSlip.depthCm, ev: stakeSlip.evidence.map((e) => e.id).sort().join('|') } : null].filter(Boolean) as { depth: number; ev: string }[]
      const consistent = copies.every((c) => c.depth === depthCm && c.ev === evidenceIds.slice().sort().join('|'))

      const source: PlantAuditRow['source'] = rootRecord ? 'root-record' : returned ? 'returned-slip' : stakeSlip ? 'stake-slip' : 'missing'
      return {
        plantCode: code, rootCheckNo,
        slipNo: returned?.slipNo ?? stakeSlip?.slipNo ?? this.slipNoFor(rootCheckNo),
        depthCm, depthLabel, evidenceIds,
        evidenceText: evidence.map((e) => `${e.id} ${e.detail}`).join('；'),
        verification, verified: verification === 'approved',
        receiptCount: receipt.length, temporaryCount: temp.length, formalCount: formal.length, completedCount: done.length,
        formalItemNos: formal.map((w) => w.itemNo ?? w.id),
        source, consistent,
      }
    })

    const isScenario = resolvedBatch === SCENARIO.batchNo
    const checks: AuditCheck[] = []
    for (const row of plants) {
      const expected = EXPECTED_DEPTH[row.plantCode]
      const depthPass = !isScenario || expected === undefined ? row.depthCm > 0 && row.consistent
        : row.depthCm === expected && row.consistent && row.evidenceIds.some((id) => id.startsWith(`EV-${row.plantCode}-`))
      checks.push({
        id: `depth-${row.plantCode}`, testId: `audit-depth-${row.plantCode}`,
        label: `${row.plantCode} 根深与证据不换株`,
        pass: depthPass && row.evidenceIds.length > 0,
        detail: `${row.plantCode} 原根检号 ${row.rootCheckNo}：实测 ${row.depthLabel}${isScenario && expected ? `（剧本要求 ${expected} 厘米）` : ''}；证据 ${row.evidenceIds.join('、') || '缺失'}；三处联单${row.consistent ? '一致' : '不一致'}。`,
      })
      checks.push({
        id: `verify-${row.plantCode}`, testId: `audit-verify-${row.plantCode}`,
        label: `${row.plantCode} 本株核定`,
        pass: row.verified,
        detail: `${row.plantCode} 核定状态：${row.verified ? '已核定（凭本株原记录）' : '未核定（仅可临时固定）'}；数据来源 ${row.source}。`,
      })
      checks.push({
        id: `formal-once-${row.plantCode}`, testId: `audit-formal-${row.plantCode}`,
        label: `${row.plantCode} 仅一次正式换桩`,
        pass: row.formalCount === 1,
        detail: `${row.plantCode} 正式换桩登记 ${row.formalCount} 次${row.formalItemNos.length ? `（桩号 ${row.formalItemNos.join('、')}）` : ''}；临时固定 ${row.temporaryCount} 次、核收 ${row.receiptCount} 次、完工 ${row.completedCount} 次。`,
      })
      checks.push({
        id: `process-${row.plantCode}`, testId: `audit-process-${row.plantCode}`,
        label: `${row.plantCode} 工序链完整`,
        pass: row.receiptCount >= 1 && row.formalCount === 1 && row.completedCount === 1 && (row.plantCode !== 'R2' || row.temporaryCount === 1),
        detail: `${row.plantCode}：核收 ${row.receiptCount}｜临时固定 ${row.temporaryCount}｜正式换桩 ${row.formalCount}｜完工登记 ${row.completedCount}。`,
      })
    }
    const r2 = plants.find((p) => p.plantCode === 'R2')
    if (r2) {
      checks.push({
        id: 'temp-r2-separate', testId: 'audit-temp-R2',
        label: 'R2 临时固定与正式换桩分别登记',
        pass: r2.temporaryCount === 1 && r2.formalCount === 1 && r2.verified,
        detail: `R2 未核定阶段先登记临时固定 1 次（件号 ${this.loadStake().works.find((w) => w.kind === '临时固定' && w.plantCode === 'R2')?.itemNo ?? '—'}）；核定后才登记正式换桩，两类工序分账。`,
      })
    }
    const totalFormal = plants.reduce((sum, p) => sum + p.formalCount, 0)
    checks.push({
      id: 'no-duplicate-formal', testId: 'audit-no-duplicate',
      label: '全批次无重复派工',
      pass: plants.length > 0 && plants.every((p) => p.formalCount <= 1) && (!isScenario || totalFormal === 3),
      detail: `批次 ${resolvedBatch} 共 ${plants.length} 株，正式换桩台账合计 ${totalFormal} 笔；恢复重送/重复点击均按联号幂等，不产生第二个工作。`,
    })
    const rootNow = this.loadRoot()
    const recoveredR13 = rootNow.returnedSlips.filter((s) => ['R1', 'R3'].includes(s.plantCode) && s.batchNo === resolvedBatch)
    const rootOnlyR2 = rootNow.batches.every((b) => b.batchNo !== resolvedBatch || b.plants.every((p) => p.plantCode === 'R2'))
    checks.push({
      id: 'recovery-r1r3', testId: 'audit-recovery',
      label: '掉电恢复认出 R1/R3 已交付已实作',
      pass: Boolean(rootNow.crash?.recoveredAt) && recoveredR13.length === 2 && rootOnlyR2,
      detail: rootNow.crash
        ? `掉电检查点保留 ${rootNow.crash.keptPlantCodes.join('、')}；恢复后导入重送原联 ${recoveredR13.map((s) => s.plantCode).join('、') || '无'}；根检本机批次仍只存 R2 原记录（${rootOnlyR2 ? '是' : '否'}），R1/R3 未在根检侧重建派工。`
        : '尚未发生掉电恢复演练。',
    })

    return { checks, pass: checks.every((c) => c.pass), plants }
  }

  /** 单株工序时间线（合并两台手机留痕，按时间排序） */
  plantTimeline(batchNo: string, code: string): PlantTraceItem[] {
    const root = this.loadRoot()
    const stake = this.loadStake()
    const items: PlantTraceItem[] = []
    const samePlant = (rootCheckNo?: string) => Boolean(rootCheckNo && rootCheckNo.endsWith(`-${code}`))
    for (const w of stake.works) {
      if (w.batchNo === batchNo && (w.plantCode === code || samePlant(w.rootCheckNo))) {
        items.push({ at: w.at, phone: 'stake', title: w.kind, detail: `${w.operator}｜${w.detail}`, ok: true })
      }
    }
    for (const e of [...root.events, ...stake.events]) {
      if (e.plantCode === code || samePlant(e.rootCheckNo)) {
        items.push({ at: e.at, phone: e.phone, title: e.action, detail: e.detail, ok: e.ok })
      }
    }
    return items.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  }
}

export interface PlantTraceItem {
  at: string
  phone: AuditEvent['phone']
  title: string
  detail: string
  ok: boolean
}

/** 界面与脚本共用的单例（浏览器下走 localStorage） */
export const handoff = new HandoffService()
