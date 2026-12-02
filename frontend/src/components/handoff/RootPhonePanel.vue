<template>
  <div class="phone-screen root-screen" data-testid="root-phone-panel">
    <div class="phone-topbar">
      <span class="phone-device">📱 根检手机</span>
      <span class="phone-owner">地头技术员 · 分株根检记工</span>
      <span class="storage-dot" title="数据保存在本机独立存储键 nursery:root-handoff:root-phone:v1">本机留存</span>
    </div>

    <div v-if="feedback" class="feedback" :class="feedback.ok ? 'is-ok' : 'is-err'" data-testid="root-feedback" role="status">
      {{ feedback.message }}
    </div>

    <!-- 掉电重启后的原批次恢复入口 -->
    <section v-if="state.crash" class="crash-card" data-testid="crash-card">
      <h3>⚠️ 根检手机曾掉电重启</h3>
      <p>{{ state.crash.reason }}</p>
      <dl class="crash-meta">
        <div><dt>原批次号</dt><dd data-testid="crash-batch-no">{{ state.crash.batchNo }}</dd></div>
        <div><dt>检查点保留</dt><dd>{{ state.crash.keptPlantCodes.join('、') }}（未核定原记录）</dd></div>
        <div><dt>未保存明细</dt><dd>{{ state.crash.lostPlantCodes.join('、') }}（联已在桩工手机独立留存）</dd></div>
      </dl>
      <div class="recovery-row">
        <input v-model="recoveryBatchNo" data-testid="recovery-batch-input" aria-label="原批次号" placeholder="输入原批次号" />
        <button class="btn primary" type="button" data-testid="recover-batch" @click="doRecover">用原批次恢复</button>
      </div>
      <p v-if="recoverInfo" class="recover-info" data-testid="recovery-info">{{ recoverInfo }}</p>
    </section>

    <!-- 批次列表 + 多选递交 -->
    <section class="card">
      <div class="card-head">
        <div>
          <h3>根系检查列表 · 分株记工</h3>
          <p class="card-desc">同批录入、列表多选，一次批量递交后逐株出具《分株根检交接单》。</p>
        </div>
        <div class="card-actions">
          <label class="batch-select-wrap">
            <span>当前批次</span>
            <select v-model="activeBatchNo" data-testid="root-batch-select" @change="selectedCodes = []">
              <option v-for="b in state.batches" :key="b.batchNo" :value="b.batchNo">
                {{ b.batchNo }}（{{ b.plants.length }} 株{{ b.submitted ? '·已递交' : '·未递交' }}）
              </option>
            </select>
          </label>
          <button class="btn primary" type="button" data-testid="open-create-batch" @click="openCreate">＋ 新建批次 / 分株记工</button>
        </div>
      </div>

      <div v-if="activeBatch" class="table-scroll">
        <table class="data-table root-table" data-testid="root-plant-table">
          <thead>
            <tr>
              <th class="col-check"><input type="checkbox" :checked="allSelected" data-testid="select-all-plants" aria-label="全选" @change="toggleAll(($event.target as HTMLInputElement).checked)" /></th>
              <th>株号</th>
              <th>原根检号</th>
              <th>实测深度</th>
              <th>证据</th>
              <th>苗情 / 原桩情况</th>
              <th>本株核定</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="plant in activeBatch.plants" :key="plant.rootCheckNo" :data-testid="`root-row-${plant.plantCode}`">
              <td class="col-check">
                <input type="checkbox" :checked="selectedCodes.includes(plant.plantCode)" :data-testid="`plant-check-${plant.plantCode}`"
                  @change="togglePlant(plant.plantCode, ($event.target as HTMLInputElement).checked)" />
              </td>
              <td><strong>{{ plant.plantCode }}</strong></td>
              <td class="mono">{{ plant.rootCheckNo }}</td>
              <td><strong class="depth">{{ plant.depthLabel }}</strong></td>
              <td>
                <span v-for="ev in plant.evidence" :key="ev.id" class="ev-tag" :title="ev.detail">
                  <code>{{ ev.id }}</code>{{ ev.kind }}
                </span>
              </td>
              <td class="condition-cell">{{ plant.condition }}</td>
              <td>
                <span class="verify-badge" :class="plant.verification === 'approved' ? 'approved' : 'pending'" :data-testid="`verify-badge-${plant.plantCode}`">
                  {{ plant.verification === 'approved' ? `已核定${plant.verifier ? '·' + plant.verifier.split('（')[0] : ''}` : '待核定' }}
                </span>
              </td>
              <td class="row-actions">
                <button class="link" type="button" :data-testid="`approve-${plant.plantCode}`" @click="openApprove(plant)">
                  {{ plant.verification === 'approved' ? '查看 / 续办核定' : '办理核定' }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-else class="empty-state">本机还没有根检批次，可先「新建批次 / 分株记工」，或在顶部演练控制台载入 R1/R2/R3 剧本。</div>

      <div class="submit-bar">
        <span class="selected-count" data-testid="selected-count">已选 {{ selectedCodes.length }} 株</span>
        <button class="btn primary" type="button" data-testid="submit-batch" :disabled="!selectedCodes.length" @click="doSubmit">
          批量递交根检（{{ selectedCodes.length }} 株）→ 生成交接单
        </button>
      </div>
    </section>

    <!-- 本机开出的交接单 -->
    <section v-if="state.issuedSlips.length" class="card">
      <div class="card-head">
        <div>
          <h3>分株根检交接单（本机开出联）</h3>
          <p class="card-desc">递交后逐株出单；交接动作完成后，联单即在支撑桩手机独立留存。</p>
        </div>
        <button class="btn" type="button" data-testid="handoff-all" @click="handoffAll">
          交接当前批次全部联到桩工手机
        </button>
      </div>
      <div class="slip-grid">
        <article v-for="slip in state.issuedSlips" :key="slip.slipNo" class="slip-card" :data-testid="`root-slip-${slip.plantCode}`">
          <header>
            <strong>{{ slip.plantCode }}</strong>
            <code>{{ slip.slipNo }}</code>
            <span class="verify-badge" :class="slip.verification === 'approved' ? 'approved' : 'pending'">
              {{ slip.verification === 'approved' ? '已核定' : '未核定' }}
            </span>
          </header>
          <p>原根检号 <code>{{ slip.rootCheckNo }}</code>｜实测 <b>{{ slip.depthLabel }}</b></p>
          <p class="slip-ev">证据：{{ slip.evidence.map((e) => e.id).join('、') }}</p>
          <footer>
            <span class="muted">开出 {{ formatTime(slip.issuedAt) }}</span>
            <button class="link" type="button" :data-testid="`root-handoff-${slip.plantCode}`" @click="handoffOne(slip.slipNo)">移交此联</button>
          </footer>
        </article>
      </div>
    </section>

    <!-- 桩工重送 / 回传收件箱与归档 -->
    <section class="card">
      <div class="card-head">
        <div>
          <h3>桩工重送原联 · 恢复归档</h3>
          <p class="card-desc">掉电后由支撑桩手机重送的 R1/R3 原联在此导入；按原根检号归档，只核对、不重新派工。</p>
        </div>
        <button class="btn primary" type="button" data-testid="import-returns" @click="doImport">
          导入重送原联（{{ pendingPackages.length }} 个待导入包）
        </button>
      </div>

      <div v-for="pkg in pendingPackages" :key="pkg.packageId" class="package-row" data-testid="return-package">
        <div>
          <strong>{{ pkg.kind }}</strong>
          <span class="mono">{{ pkg.packageId }}</span>
          <span class="muted">{{ formatTime(pkg.createdAt) }} · {{ pkg.operator }}</span>
        </div>
        <div class="package-slips">{{ pkg.slipNos.join('、') }}（含核收与实作 {{ pkg.works.length }} 条）</div>
      </div>

      <div v-if="state.returnedSlips.length" class="slip-grid">
        <article v-for="slip in state.returnedSlips" :key="slip.slipNo" class="slip-card returned" :data-testid="`returned-slip-${slip.plantCode}`">
          <header>
            <strong>{{ slip.plantCode }} · 重送原联</strong>
            <code>{{ slip.slipNo }}</code>
            <span class="verify-badge" :class="slip.verification === 'approved' ? 'approved' : 'pending'">
              {{ slip.verification === 'approved' ? '已核定' : '未核定' }}
            </span>
          </header>
          <p>原根检号 <code>{{ slip.rootCheckNo }}</code>｜实测 <b>{{ slip.depthLabel }}</b>｜证据 {{ slip.evidence.map((e) => e.id).join('、') }}</p>
          <div class="returned-works">
            <span v-for="w in returnedWorksOf(slip.slipNo)" :key="w.id" class="work-chip" :class="`work-${w.kind}`">
              {{ w.kind }}<template v-if="w.itemNo">·{{ w.itemNo }}</template>
            </span>
            <span v-if="!returnedWorksOf(slip.slipNo).length" class="muted">包内无工序记录</span>
          </div>
          <details class="slip-trace">
            <summary>沿联查看核收与实作</summary>
            <ul>
              <li v-for="w in returnedWorksOf(slip.slipNo)" :key="w.id">
                <time>{{ formatTime(w.at) }}</time> <b>{{ w.kind }}</b>（{{ w.operator }}）：{{ w.detail }}
              </li>
            </ul>
          </details>
        </article>
      </div>
      <p v-if="!state.returnInbox.length && !state.returnedSlips.length" class="empty-state">暂无重送联。掉电恢复后，可在支撑桩手机上对已用分株联执行「重送原联给根检手机」。</p>
    </section>

    <!-- 本机留痕 -->
    <details class="card event-card">
      <summary>根检手机本机留痕（{{ state.events.length }} 条）</summary>
      <ul class="event-list" data-testid="root-events">
        <li v-for="e in [...state.events].reverse()" :key="e.id" :class="{ bad: !e.ok }">
          <time>{{ formatTime(e.at) }}</time>
          <b>{{ e.action }}</b>
          <span>{{ e.detail }}</span>
        </li>
      </ul>
    </details>

    <!-- 新建批次弹窗 -->
    <div v-if="showCreate" class="modal-backdrop" data-testid="create-batch-modal" @click.self="showCreate = false">
      <form class="modal wide" @submit.prevent="submitCreate">
        <h3>新建批组分株记工</h3>
        <div class="form-grid">
          <label class="create-field"><span>批次号 *</span><input v-model="form.batchNo" data-testid="create-batch-no" placeholder="如 PC-RG-20261202-02" required /></label>
          <label class="create-field"><span>地块 / 苗行</span><input v-model="form.site" data-testid="create-site" placeholder="如 东洼条田 · 第 2 排" /></label>
          <label class="create-field"><span>技术员</span><input v-model="form.inspector" data-testid="create-inspector" /></label>
          <label class="create-field"><span>检查时间</span><input v-model="form.measuredAt" type="datetime-local" data-testid="create-time" /></label>
        </div>

        <div v-for="(plant, pi) in form.plants" :key="pi" class="plant-form">
          <div class="plant-form-head">
            <strong>第 {{ pi + 1 }} 株</strong>
            <button class="link danger" type="button" :disabled="form.plants.length === 1" @click="form.plants.splice(pi, 1)">移除该株</button>
          </div>
          <div class="form-grid">
            <label class="create-field"><span>株号 *</span><input v-model="plant.plantCode" :data-testid="`draft-code-${pi}`" placeholder="R1" required /></label>
            <label class="create-field"><span>实测深度（厘米）*</span><input v-model="plant.depthCm" :data-testid="`draft-depth-${pi}`" type="number" min="1" step="0.1" placeholder="14" required /></label>
            <label class="create-field"><span>交接时核定</span>
              <select v-model="plant.verification" :data-testid="`draft-verify-${pi}`">
                <option value="pending">待核定（仅可临时固定）</option>
                <option value="approved">已核定（可正式换桩）</option>
              </select>
            </label>
            <label class="create-field wide-field"><span>苗情 / 原桩情况</span><input v-model="plant.condition" :data-testid="`draft-condition-${pi}`" placeholder="如 原桩倾斜约 15°" /></label>
          </div>
          <div v-for="(ev, ei) in plant.evidences" :key="ei" class="evidence-row">
            <select v-model="ev.kind" :data-testid="`draft-ev-kind-${pi}-${ei}`">
              <option>标尺读数</option><option>现场照片</option><option>苗情记录</option>
            </select>
            <input v-model="ev.detail" :data-testid="`draft-ev-detail-${pi}-${ei}`" placeholder="证据描述，如 钢卷尺读数 14 厘米 / IMG-R1-14cm.jpg" />
            <button class="link danger" type="button" @click="plant.evidences.splice(ei, 1)">删除</button>
          </div>
          <button class="link" type="button" :data-testid="`add-evidence-${pi}`" @click="plant.evidences.push({ kind: '标尺读数', detail: '' })">＋ 添加证据</button>
        </div>

        <div class="modal-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn" type="button" data-testid="add-draft-plant" @click="addDraftPlant">＋ 添加一株</button>
          <button class="btn primary" type="submit" data-testid="submit-create-batch">保存批次与分株记录</button>
        </div>
      </form>
    </div>

    <!-- 核定弹窗 -->
    <div v-if="approveTarget" class="modal-backdrop" data-testid="approve-modal" @click.self="approveTarget = null">
      <div class="modal">
        <h3>办理 {{ approveTarget.plantCode }} 本株核定</h3>
        <div class="approve-record">
          <p>原根检号 <code>{{ approveTarget.rootCheckNo }}</code>｜批次 {{ approveTarget.batchNo }}</p>
          <p>实测深度：<strong class="depth">{{ approveTarget.depthLabel }}</strong>（恢复时沿用此原记录，不得换株）</p>
          <p>证据：</p>
          <ul>
            <li v-for="ev in approveTarget.evidence" :key="ev.id"><code>{{ ev.id }}</code> {{ ev.detail }}</li>
          </ul>
          <p class="muted">{{ approveTarget.condition }}</p>
        </div>
        <label class="create-field"><span>核定意见</span>
          <textarea v-model="approveNote" rows="3" data-testid="approve-note" placeholder="如：复核 19 厘米与证据，原桩倾斜已临时固定，同意正式换桩"></textarea>
        </label>
        <div class="modal-actions">
          <button class="btn" type="button" @click="approveTarget = null">取消</button>
          <button class="btn" type="button" data-testid="reject-plant" @click="confirmApprove('pending')">退回待核定</button>
          <button class="btn primary" type="button" data-testid="confirm-approve" @click="confirmApprove('approved')">核定通过并同步桩工联</button>
        </div>
      </div>
    </div>

    <!-- 逐条递交结果弹窗 -->
    <div v-if="showResults" class="modal-backdrop" data-testid="submit-results-modal" @click.self="showResults = false">
      <div class="modal wide">
        <h3>批量递交 · 逐条结果</h3>
        <p class="card-desc">{{ submitMessage }}</p>
        <div class="result-list" data-testid="submit-results">
          <article v-for="r in results" :key="`${r.plantCode}-${r.slipNo}`" class="result-row" :class="r.ok ? 'ok' : 'bad'" :data-testid="`result-${r.plantCode}`">
            <span class="result-mark">{{ r.ok ? '✓' : '✗' }}</span>
            <div class="result-main">
              <strong>{{ r.plantCode }}</strong>
              <span class="mono">{{ r.slipNo }}（原根检号 {{ r.rootCheckNo }}）</span>
              <span>{{ r.depthLabel }}｜{{ r.verification === 'approved' ? '交接时已核定' : '尚未核定' }}</span>
              <p>{{ r.message }}</p>
            </div>
          </article>
        </div>
        <div class="modal-actions">
          <button class="btn" type="button" @click="showResults = false">关闭</button>
          <button class="btn primary" type="button" data-testid="handoff-results-slips" @click="handoffResults">
            交接上述分株联到支撑桩手机 →
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { formatTime, handoff } from '@/handoff/engine'
import type { ActionOutcome, RootPhoneState, RootPlantRecord, SubmitItemResult } from '@/handoff/types'

const props = defineProps<{ state: RootPhoneState }>()
const emit = defineEmits<{ changed: [] }>()

const feedback = ref<{ ok: boolean; message: string } | null>(null)
const activeBatchNo = ref(props.state.batches[props.state.batches.length - 1]?.batchNo ?? '')
watch(
  () => props.state.batches.map((b) => b.batchNo).join('|'),
  () => {
    if (!props.state.batches.some((b) => b.batchNo === activeBatchNo.value)) {
      activeBatchNo.value = props.state.batches[props.state.batches.length - 1]?.batchNo ?? ''
    }
  },
)
const activeBatch = computed(() => props.state.batches.find((b) => b.batchNo === activeBatchNo.value) ?? null)

const selectedCodes = ref<string[]>([])
const allSelected = computed({
  get: () => Boolean(activeBatch.value && activeBatch.value.plants.length && activeBatch.value.plants.every((p) => selectedCodes.value.includes(p.plantCode))),
  set: () => undefined,
})
function togglePlant(code: string, checked: boolean) {
  if (checked) {
    if (!selectedCodes.value.includes(code)) selectedCodes.value = [...selectedCodes.value, code]
  } else {
    selectedCodes.value = selectedCodes.value.filter((c) => c !== code)
  }
}
function toggleAll(checked: boolean) {
  selectedCodes.value = checked && activeBatch.value ? activeBatch.value.plants.map((p) => p.plantCode) : []
}

function notify(outcome: ActionOutcome) {
  feedback.value = { ok: outcome.ok, message: outcome.message }
  emit('changed')
}

const showCreate = ref(false)
interface DraftEvidence { kind: '标尺读数' | '现场照片' | '苗情记录'; detail: string }
interface DraftPlant { plantCode: string; depthCm: string; condition: string; verification: 'pending' | 'approved'; verifier: string; evidences: DraftEvidence[] }
const form = reactive({ batchNo: '', site: '', inspector: '', measuredAt: '', plants: [] as DraftPlant[] })
function todayCode() {
  const d = new Date()
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
  return `PC-RG-${ymd}-02`
}
function emptyPlant(): DraftPlant {
  return { plantCode: '', depthCm: '', condition: '', verification: 'pending', verifier: '', evidences: [{ kind: '标尺读数', detail: '' }] }
}
function openCreate() {
  form.batchNo = todayCode()
  form.site = ''
  form.inspector = ''
  form.measuredAt = ''
  form.plants = [emptyPlant()]
  feedback.value = null
  showCreate.value = true
}
function addDraftPlant() {
  form.plants.push(emptyPlant())
}
function submitCreate() {
  const outcome = handoff.createBatch({
    batchNo: form.batchNo,
    site: form.site,
    inspector: form.inspector,
    measuredAt: form.measuredAt ? new Date(form.measuredAt).toISOString() : undefined,
    plants: form.plants.map((p) => ({
      plantCode: p.plantCode,
      depthCm: p.depthCm,
      condition: p.condition,
      verification: p.verification,
      verifier: p.verifier,
      evidence: p.evidences.map((e) => ({ kind: e.kind, detail: e.detail })),
    })),
  })
  notify(outcome)
  if (outcome.ok) {
    showCreate.value = false
    activeBatchNo.value = form.batchNo.trim()
    selectedCodes.value = []
  }
}

const showResults = ref(false)
const results = ref<SubmitItemResult[]>([])
const submitMessage = ref('')
function doSubmit() {
  if (!activeBatch.value) return
  if (!selectedCodes.value.length) {
    feedback.value = { ok: false, message: '请先在列表勾选至少一株' }
    return
  }
  const outcome = handoff.submitBatch(activeBatchNo.value, selectedCodes.value) as ActionOutcome & { results?: SubmitItemResult[] }
  results.value = outcome.results ?? []
  submitMessage.value = outcome.message
  showResults.value = true
  notify(outcome)
}
function handoffResults() {
  const nos = results.value.filter((r) => r.ok && r.slipNo !== '—').map((r) => r.slipNo)
  if (!nos.length) {
    feedback.value = { ok: false, message: '没有可交接的联单' }
    return
  }
  notify(handoff.handoffToStake({ slipNos: nos }))
}
function handoffAll() {
  if (!activeBatch.value) return
  notify(handoff.handoffToStake({ batchNo: activeBatchNo.value }))
}
function handoffOne(slipNo: string) {
  notify(handoff.handoffToStake({ slipNos: [slipNo] }))
}

const approveTarget = ref<RootPlantRecord | null>(null)
const approveNote = ref('')
function openApprove(plant: RootPlantRecord) {
  approveTarget.value = plant
  approveNote.value = plant.verificationNote ?? ''
}
function confirmApprove(status: 'approved' | 'pending') {
  if (!approveTarget.value) return
  const target = approveTarget.value
  const outcome = handoff.setPlantVerification(target.batchNo, target.rootCheckNo, { status, note: approveNote.value })
  approveTarget.value = null
  notify(outcome)
}

const recoveryBatchNo = ref(props.state.crash?.batchNo ?? '')
const recoverInfo = ref('')
function doRecover() {
  const no = recoveryBatchNo.value.trim()
  if (!no) {
    feedback.value = { ok: false, message: '请输入原批次号' }
    return
  }
  const outcome = handoff.recoverBatch(no)
  recoverInfo.value = outcome.ok ? outcome.message : ''
  notify(outcome)
}

const pendingPackages = computed(() => props.state.returnInbox.filter((p) => !p.imported))
function doImport() {
  notify(handoff.importReturnPackages())
}
function returnedWorksOf(slipNo: string) {
  return props.state.returnedWorks.filter((w) => w.slipNo === slipNo)
}
</script>

<style scoped>
.phone-screen { background: #f7faf8; border: 1px solid #cfdbd5; border-radius: 18px; overflow: hidden; }
.phone-topbar { display: flex; align-items: center; gap: 10px; padding: 12px 16px; background: #173c32; color: #e7f2ec; font-size: 13px; flex-wrap: wrap; }
.phone-device { font-weight: 700; font-size: 15px; }
.phone-owner { color: #b9d4c7; }
.storage-dot { margin-left: auto; font-size: 11px; background: #2c5a4a; border: 1px solid #3f725f; padding: 2px 9px; border-radius: 999px; }
.feedback { margin: 12px 16px 0; padding: 10px 14px; border-radius: 10px; font-size: 13px; line-height: 1.6; }
.feedback.is-ok { background: #e7f5ec; border: 1px solid #9bd3ac; color: #16503a; }
.feedback.is-err { background: #fdecec; border: 1px solid #f0b4b4; color: #9b1c1c; }
.crash-card { margin: 14px 16px 0; border: 1px solid #e0a96d; background: #fff7ec; border-radius: 12px; padding: 14px 16px; }
.crash-card h3 { margin: 0 0 6px; font-size: 16px; color: #8a4b08; }
.crash-card p { margin: 4px 0; font-size: 13px; line-height: 1.6; color: #6b4413; }
.crash-meta { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 8px; margin: 10px 0; }
.crash-meta dt { font-size: 11px; color: #9a6b2f; }
.crash-meta dd { margin: 2px 0 0; font-size: 13px; font-weight: 600; }
.recovery-row { display: flex; gap: 8px; margin-top: 8px; }
.recovery-row input { flex: 1; min-width: 0; padding: 9px 12px; border: 1px solid #c9a06a; border-radius: 8px; font: inherit; }
.recover-info { color: #16503a !important; background: #eaf6ee; border-radius: 8px; padding: 8px 10px; }
.card { margin: 14px 16px; background: #fff; border: 1px solid #d7e0da; border-radius: 14px; padding: 14px 16px; }
.card-head { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; flex-wrap: wrap; margin-bottom: 10px; }
.card-head h3 { margin: 0 0 3px; font-size: 16px; }
.card-desc { margin: 0; font-size: 12.5px; color: #50665e; line-height: 1.6; max-width: 640px; }
.card-actions { display: flex; gap: 10px; align-items: flex-end; flex-wrap: wrap; }
.batch-select-wrap { display: flex; flex-direction: column; gap: 3px; font-size: 11.5px; color: #50665e; }
.batch-select-wrap select { padding: 8px 10px; border: 1px solid #9eafa4; border-radius: 8px; font: inherit; min-width: 230px; }
.table-scroll { overflow-x: auto; border: 1px solid #e2e8e4; border-radius: 10px; }
.root-table { min-width: 900px; }
.col-check { width: 36px; text-align: center; }
.col-check input { width: 16px; height: 16px; accent-color: #175849; }
.mono { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 11.5px; color: #43564d; }
.depth { color: #175849; font-size: 14px; }
.ev-tag { display: inline-flex; align-items: center; gap: 3px; margin: 1px 4px 1px 0; font-size: 11px; background: #eef4f0; border-radius: 6px; padding: 2px 6px; color: #335044; white-space: nowrap; }
.ev-tag code { background: #dce9e1; border-radius: 4px; padding: 0 4px; font-size: 10.5px; }
.condition-cell { min-width: 150px; font-size: 12px; color: #42544b; }
.verify-badge { font-size: 11.5px; padding: 3px 9px; border-radius: 999px; white-space: nowrap; display: inline-block; }
.verify-badge.approved { background: #e3f4ea; color: #166534; border: 1px solid #a7d8bb; }
.verify-badge.pending { background: #fdeedd; color: #9a5b06; border: 1px solid #f0cd94; }
.submit-bar { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-top: 12px; flex-wrap: wrap; }
.selected-count { font-size: 13px; color: #50665e; }
.slip-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 10px; }
.slip-card { border: 1px solid #d7e0da; border-radius: 12px; padding: 12px; background: #fcfefc; display: flex; flex-direction: column; gap: 6px; }
.slip-card.returned { border-color: #9ec7b2; background: #f4faf6; }
.slip-card header { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.slip-card header code { font-size: 11px; color: #50665e; }
.slip-card header .verify-badge { margin-left: auto; }
.slip-card p { margin: 0; font-size: 12.5px; line-height: 1.6; }
.slip-ev { color: #42544b; }
.slip-card footer { display: flex; justify-content: space-between; align-items: center; margin-top: auto; }
.muted { color: #64748b; font-size: 11.5px; }
.package-row { display: flex; justify-content: space-between; gap: 10px; align-items: center; border: 1px dashed #9ec7b2; background: #f4faf6; border-radius: 10px; padding: 10px 12px; margin-bottom: 8px; flex-wrap: wrap; }
.package-row > div:first-child { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font-size: 13px; }
.package-slips { font-size: 12px; color: #16503a; }
.returned-works { display: flex; flex-wrap: wrap; gap: 5px; }
.work-chip { font-size: 11px; border-radius: 999px; padding: 2px 9px; background: #e6efff; color: #1e40af; }
.work-chip.work-临时固定 { background: #fdf0dd; color: #92580a; }
.work-chip.work-完工登记 { background: #e7f5ec; color: #166534; }
.slip-trace summary { cursor: pointer; font-size: 12px; color: #175849; font-weight: 600; }
.slip-trace ul { margin: 8px 0 0; padding-left: 18px; font-size: 12px; line-height: 1.7; color: #42544b; }
.slip-trace time { color: #64748b; font-family: ui-monospace, monospace; margin-right: 6px; }
.event-card summary { cursor: pointer; font-weight: 700; font-size: 14px; }
.event-list { list-style: none; margin: 10px 0 0; padding: 0; max-height: 260px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; }
.event-list li { display: grid; grid-template-columns: 140px 110px 1fr; gap: 8px; font-size: 12px; line-height: 1.6; background: #f6f8f7; border-radius: 8px; padding: 6px 10px; }
.event-list li.bad { background: #fdf2f2; }
.event-list time { color: #64748b; font-family: ui-monospace, monospace; }
.event-list b { color: #175849; }
.modal.wide { width: min(860px, 100%); }
.form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; }
.wide-field { grid-column: 1 / -1; }
.plant-form { border: 1px solid #d7e0da; border-radius: 10px; padding: 12px; margin: 12px 0; background: #fbfdfb; }
.plant-form-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
.evidence-row { display: grid; grid-template-columns: 110px 1fr auto; gap: 8px; margin: 6px 0; align-items: center; }
.evidence-row select, .evidence-row input { padding: 8px; border: 1px solid #9eafa4; border-radius: 6px; font: inherit; font-size: 13px; width: 100%; }
.modal-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px; flex-wrap: wrap; }
.link.danger { color: #b42318; }
.approve-record { background: #f6faf7; border: 1px solid #d7e0da; border-radius: 10px; padding: 10px 14px; font-size: 13px; line-height: 1.7; }
.approve-record ul { margin: 4px 0; padding-left: 18px; }
.approve-record code { background: #e1ebe5; border-radius: 4px; padding: 1px 5px; font-size: 11px; }
.result-list { display: flex; flex-direction: column; gap: 8px; margin: 12px 0; max-height: 52vh; overflow-y: auto; }
.result-row { display: flex; gap: 10px; border-radius: 10px; padding: 10px 12px; border: 1px solid; }
.result-row.ok { background: #f4faf6; border-color: #b7dcc4; }
.result-row.bad { background: #fdf2f2; border-color: #f0b4b4; }
.result-mark { width: 24px; height: 24px; border-radius: 50%; display: grid; place-items: center; font-weight: 700; flex: none; }
.result-row.ok .result-mark { background: #2f9e63; color: #fff; }
.result-row.bad .result-mark { background: #dc2626; color: #fff; }
.result-main { display: flex; flex-direction: column; gap: 2px; font-size: 13px; }
.result-main p { margin: 2px 0 0; color: #42544b; font-size: 12.5px; }
@media (max-width: 720px) {
  .phone-topbar .storage-dot { margin-left: 0; }
  .recovery-row { flex-direction: column; }
  .evidence-row { grid-template-columns: 1fr; }
  .event-list li { grid-template-columns: 1fr; }
}
</style>
