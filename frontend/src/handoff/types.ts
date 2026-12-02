/**
 * 批组根检复查 · 分株根检交接 —— 领域模型
 *
 * 两台「手机」各自独立持久化：
 * - 根检手机：批次分株根检记录、本机开出的分株根检交接单、掉电恢复与重送联导入
 * - 支撑桩手机：独立留存的分株联、核收 / 临时固定 / 正式换桩 / 完工登记台账
 *
 * 所有跨机核对都以「原根检号 rootCheckNo」为主键，绝不按数组顺序或株号猜测，
 * 因此恢复时 R1=14cm、R2=19cm、R3=22cm 及其证据不会换株。
 */

/** 核定状态：R1/R3 交接前已核定；R2 原桩倾斜，还差一次核定 */
export type VerificationStatus = 'pending' | 'approved'

/** 证据条目：实测深度必须与证据绑定在同一株记录上 */
export interface RootEvidence {
  id: string
  kind: '标尺读数' | '现场照片' | '苗情记录'
  detail: string
  capturedAt?: string
}

/** 根检手机上的一株原始根检记录（恢复后 R2 仍是这一条原记录） */
export interface RootPlantRecord {
  plantCode: string
  rootCheckNo: string
  batchNo: string
  depthCm: number
  depthLabel: string
  evidence: RootEvidence[]
  condition: string
  inspector: string
  measuredAt: string
  verification: VerificationStatus
  verifier?: string
  verifiedAt?: string
  verificationNote?: string
}

/** 同批录入的一个根检批次（列表页多选提交的单位） */
export interface RootBatch {
  batchNo: string
  site: string
  inspector: string
  createdAt: string
  submitted: boolean
  submittedAt?: string
  plantCodesSelected?: string[]
  plants: RootPlantRecord[]
}

/** 台账工序类型：核收、临时固定、正式换桩、完工登记、核定、重送/导入等留痕 */
export type WorkKind =
  | '核收'
  | '临时固定'
  | '正式换桩'
  | '完工登记'
  | '核定'
  | '交接移交'
  | '重送原联'
  | '导入重送联'
  | '掉电'
  | '批次恢复'
  | '核定同步'

export interface WorkRecord {
  /** 确定性幂等号，例如 HJD-...-R1#正式换桩 */
  id: string
  kind: WorkKind
  slipNo?: string
  rootCheckNo?: string
  plantCode?: string
  batchNo?: string
  at: string
  operator: string
  detail: string
  /** 领取的桩体 / 临时固定件编号 */
  itemNo?: string
  /** 该工序是否为重复请求被幂等吞掉（仅用于回执说明，不重复落账） */
  duplicated?: boolean
}

/** 分株根检交接单：离开根检手机后，在桩工手机上独立留存的联 */
export interface HandoffSlip {
  slipNo: string
  rootCheckNo: string
  batchNo: string
  plantCode: string
  depthCm: number
  depthLabel: string
  evidence: RootEvidence[]
  condition: string
  inspector: string
  measuredAt: string
  /** 交接时的核定快照；R2 核定后通过「核定同步」按原根检号更新 */
  verification: VerificationStatus
  verifier?: string
  verifiedAt?: string
  verificationNote?: string
  issuedAt: string
  /** 最近一次同步来源（initial / verification-sync） */
  verificationSource?: string
}

/** 桩工手机上的重送 / 回传包：把独立留存的原联连同工序台账送回根检手机 */
export interface ReturnPackage {
  packageId: string
  kind: '重送原分株联' | '核收实作回传'
  batchNo: string
  slipNos: string[]
  createdAt: string
  operator: string
  /** 包内每一张联的完整快照（含当时的工序记录） */
  slips: HandoffSlip[]
  works: WorkRecord[]
  imported: boolean
  importedAt?: string
}

export interface AuditEvent {
  id: string
  at: string
  phone: 'root' | 'stake' | 'relay'
  action: string
  detail: string
  plantCode?: string
  rootCheckNo?: string
  slipNo?: string
  ok: boolean
}

export interface CrashSnapshot {
  at: string
  batchNo: string
  keptPlantCodes: string[]
  lostPlantCodes: string[]
  reason: string
  recoveredAt?: string
}

/** 根检手机持久化状态（独立存储键） */
export interface RootPhoneState {
  schema: 1
  phone: 'root'
  batches: RootBatch[]
  /** 本机开出的交接单原件（掉电快照会清空未及保存的部分） */
  issuedSlips: HandoffSlip[]
  /** 桩工重送 / 回传、尚未导入的包 */
  returnInbox: ReturnPackage[]
  /** 已导入归档的重送原联（按 slipNo 幂等合并） */
  returnedSlips: HandoffSlip[]
  /** 随重送包一并归档的核收/实作工序记录（根检侧沿联可查） */
  returnedWorks: WorkRecord[]
  events: AuditEvent[]
  crash: CrashSnapshot | null
}

/** 支撑桩手机持久化状态（独立存储键） */
export interface StakePhoneState {
  schema: 1
  phone: 'stake'
  /** 独立留存的全部分株联（交接后不再依赖根检手机） */
  slips: HandoffSlip[]
  /** 逐株工序台账（append-only，确定性幂等） */
  works: WorkRecord[]
  events: AuditEvent[]
}

export type PhoneRole = 'root' | 'stake'

export interface ActionOutcome {
  ok: boolean
  message: string
  duplicated?: boolean
  data?: Record<string, unknown>
}

export interface SubmitItemResult {
  plantCode: string
  rootCheckNo: string
  slipNo: string
  depthLabel: string
  verification: VerificationStatus
  ok: boolean
  message: string
}

export interface AuditCheck {
  id: string
  label: string
  pass: boolean
  detail: string
  testId: string
}

export interface FinalAudit {
  checks: AuditCheck[]
  pass: boolean
  plants: PlantAuditRow[]
}

export interface PlantAuditRow {
  plantCode: string
  rootCheckNo: string
  slipNo: string
  depthCm: number
  depthLabel: string
  evidenceIds: string[]
  evidenceText: string
  verification: VerificationStatus
  verified: boolean
  receiptCount: number
  temporaryCount: number
  formalCount: number
  completedCount: number
  formalItemNos: string[]
  source: 'root-record' | 'returned-slip' | 'stake-slip' | 'missing'
  consistent: boolean
}

/** 存储最小接口：浏览器用 localStorage，Node 自检用内存实现 */
export interface KeyValueStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}
