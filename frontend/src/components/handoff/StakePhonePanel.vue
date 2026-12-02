<template>
  <div class="phone-screen stake-screen" data-testid="stake-phone-panel">
    <div class="phone-topbar stake-topbar">
      <span class="phone-device">🔧 支撑桩手机</span>
      <label class="operator-box">换桩师傅
        <input v-model="operator" data-testid="stake-operator" />
      </label>
      <span class="storage-dot stake-dot">分株联独立留存</span>
    </div>

    <div v-if="feedback" class="feedback" :class="feedback.ok ? 'is-ok' : 'is-err'" data-testid="stake-feedback" role="status">
      {{ feedback.message }}
    </div>

    <section class="card">
      <div class="card-head">
        <div>
          <h3>分株根检交接单 · 逐株核收与换桩</h3>
          <p class="card-desc">联单离开根检手机后由本机独立留存：可查原根检号、实测深度、核定与执行记录。未核定株仅可登记临时固定，正式换桩必须凭该株自己的核定。</p>
        </div>
        <div class="card-actions">
          <label class="batch-select-wrap">
            <span>批次过滤</span>
            <select v-model="batchFilter" data-testid="stake-batch-select">
              <option value="">全部批次</option>
              <option v-for="no in batchOptions" :key="no" :value="no">{{ no }}</option>
            </select>
          </label>
          <button class="btn primary" type="button" data-testid="stake-receive-all" @click="receiveAllVisible">核收本批全部联</button>
          <button class="btn" type="button" data-testid="stake-resend-used" @click="resendUsed">重送已用原联（R1/R3）</button>
        </div>
      </div>

      <div v-if="!filteredSlips.length" class="empty-state">
        支撑桩手机还没有交接单。请在根检手机批量递交后，于递交结果或交接单区执行「交接 … 到桩工手机」。
      </div>

      <div class="slip-grid">
        <article v-for="slip in filteredSlips" :key="slip.slipNo" class="stake-slip" :class="{ used: isUsed(slip.slipNo) }" :data-testid="`stake-slip-${slip.plantCode}`">
          <header class="slip-head">
            <span class="plant-badge" :class="`code-${slip.plantCode}`">{{ slip.plantCode }}</span>
            <div class="slip-title">
              <strong>分株根检交接单</strong>
              <code>{{ slip.slipNo }}</code>
            </div>
            <span class="verify-badge" :class="slip.verification === 'approved' ? 'approved' : 'pending'" :data-testid="`stake-verify-${slip.plantCode}`">
              {{ slip.verification === 'approved' ? '本株已核定' : '本株未核定' }}
            </span>
          </header>

          <dl class="slip-fields">
            <div><dt>原根检号</dt><dd class="mono">{{ slip.rootCheckNo }}</dd></div>
            <div><dt>所属批次</dt><dd class="mono">{{ slip.batchNo }}</dd></div>
            <div><dt>实测深度</dt><dd><strong class="depth">{{ slip.depthLabel }}</strong></dd></div>
            <div><dt>检查人</dt><dd>{{ slip.inspector }}</dd></div>
          </dl>

          <ul class="evidence-list">
            <li v-for="ev in slip.evidence" :key="ev.id"><code>{{ ev.id }}</code>{{ ev.detail }}</li>
          </ul>
          <p class="condition-line">苗情/原桩：{{ slip.condition }}</p>
          <p v-if="slip.verification === 'approved' && slip.verifier" class="verify-note">核定：{{ slip.verifier }}<template v-if="slip.verificationNote">｜{{ slip.verificationNote }}</template></p>
          <p v-else class="verify-warn" :data-testid="`stake-unverified-warn-${slip.plantCode}`">
            ⛔ 该株尚未完成自己的核定：只可登记临时固定；点击「领取正式换桩」会被规则拦截。
          </p>

          <div class="process-chips" :data-testid="`stake-process-${slip.plantCode}`">
            <span v-for="w in worksOf(slip.slipNo)" :key="w.id" class="process-chip" :class="`kind-${w.kind}`">
              <b>{{ w.kind }}</b><template v-if="w.itemNo"> · {{ w.itemNo }}</template>
              <time>{{ formatTime(w.at) }}</time>
            </span>
            <span v-if="!worksOf(slip.slipNo).length" class="muted">尚未核收 / 作业</span>
          </div>

          <div class="action-grid">
            <button class="btn" type="button" :data-testid="`stake-receive-${slip.plantCode}`" @click="doReceive(slip)">核收交接单</button>
            <button class="btn warn" type="button" :data-testid="`stake-temp-${slip.plantCode}`" @click="doTemp(slip)">登记临时固定</button>
            <button class="btn primary" type="button" :data-testid="`stake-formal-${slip.plantCode}`" @click="doFormal(slip)">领取正式换桩</button>
            <button class="btn" type="button" :data-testid="`stake-complete-${slip.plantCode}`" @click="doComplete(slip)">完工登记</button>
            <button class="btn ghost" type="button" :data-testid="`stake-resend-${slip.plantCode}`" @click="doResend(slip)">重送原联给根检手机</button>
          </div>
          <div v-if="isUsed(slip.slipNo)" class="used-strip" :data-testid="`used-ribbon-${slip.plantCode}`">
            ✅ 已用分株联 · 原正式换桩仅 1 次，恢复/重送不重复派工
          </div>
        </article>
      </div>
    </section>

    <section class="card">
      <div class="card-head">
        <div>
          <h3>逐株工序台账（核收 / 临时固定 / 正式换桩 / 完工，分账登记）</h3>
          <p class="card-desc">每条记录带确定性联号+工序号，重复操作只回执、不重复落账。</p>
        </div>
      </div>
      <div class="table-scroll">
        <table class="data-table works-table" data-testid="stake-works-table">
          <thead>
            <tr><th>时间</th><th>株</th><th>工序</th><th>联单 / 原根检号</th><th>件号</th><th>操作人</th><th>明细</th></tr>
          </thead>
          <tbody>
            <tr v-for="w in [...state.works].reverse()" :key="w.id" :data-testid="`stake-work-row-${w.plantCode}-${w.kind}`">
              <td class="mono">{{ formatTime(w.at) }}</td>
              <td><strong>{{ w.plantCode }}</strong></td>
              <td><span class="work-kind" :class="`kind-${w.kind}`">{{ w.kind }}</span></td>
              <td class="mono">{{ w.slipNo }}<br />{{ w.rootCheckNo }}</td>
              <td class="mono">{{ w.itemNo ?? '—' }}</td>
              <td>{{ w.operator }}</td>
              <td class="work-detail">{{ w.detail }}</td>
            </tr>
            <tr v-if="!state.works.length"><td colspan="7" class="empty-state">暂无工序记录</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <details class="card event-card">
      <summary>支撑桩手机留痕（{{ state.events.length }} 条，含被拦截的申领）</summary>
      <ul class="event-list" data-testid="stake-events">
        <li v-for="e in [...state.events].reverse()" :key="e.id" :class="{ bad: !e.ok }">
          <time>{{ formatTime(e.at) }}</time><b>{{ e.action }}</b><span>{{ e.detail }}</span>
        </li>
      </ul>
    </details>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { formatTime, handoff, SCENARIO } from '@/handoff/engine'
import type { ActionOutcome, HandoffSlip, StakePhoneState, WorkRecord } from '@/handoff/types'

const props = defineProps<{ state: StakePhoneState }>()
const emit = defineEmits<{ changed: [] }>()

const operator = ref(SCENARIO.stakeOperator)
const feedback = ref<{ ok: boolean; message: string } | null>(null)
const batchFilter = ref('')
const batchOptions = computed(() => [...new Set(props.state.slips.map((s) => s.batchNo))])
watch(
  batchOptions,
  (options) => {
    if (!batchFilter.value && options.includes(SCENARIO.batchNo)) batchFilter.value = SCENARIO.batchNo
    else if (!batchFilter.value && options.length === 1) batchFilter.value = options[0]
  },
  { immediate: true },
)
const filteredSlips = computed(() => (batchFilter.value ? props.state.slips.filter((s) => s.batchNo === batchFilter.value) : props.state.slips))

function notify(outcome: ActionOutcome) {
  feedback.value = { ok: outcome.ok, message: outcome.message }
  emit('changed')
}
function worksOf(slipNo: string): WorkRecord[] {
  return props.state.works.filter((w) => w.slipNo === slipNo)
}
function isUsed(slipNo: string): boolean {
  return props.state.works.some((w) => w.slipNo === slipNo && w.kind === '完工登记')
}

function doReceive(slip: HandoffSlip) {
  notify(handoff.receiveSlip(slip.slipNo, operator.value))
}
function doTemp(slip: HandoffSlip) {
  notify(handoff.registerTemporaryFix(slip.slipNo, { operator: operator.value }))
}
function doFormal(slip: HandoffSlip) {
  notify(handoff.claimFormalReplacement(slip.slipNo, { operator: operator.value }))
}
function doComplete(slip: HandoffSlip) {
  notify(handoff.completeSlip(slip.slipNo, undefined, operator.value))
}
function doResend(slip: HandoffSlip) {
  notify(handoff.resendSlipsToRoot([slip.slipNo], '重送原分株联', operator.value))
}
function receiveAllVisible() {
  if (batchFilter.value) {
    notify(handoff.receiveBatch(batchFilter.value, operator.value))
    return
  }
  const batches = [...new Set(filteredSlips.value.map((s) => s.batchNo))]
  let last: ActionOutcome = { ok: true, message: '没有需要核收的联' }
  for (const no of batches) last = handoff.receiveBatch(no, operator.value)
  notify(last)
}
function resendUsed() {
  const used = filteredSlips.value.filter((s) => isUsed(s.slipNo))
  if (!used.length) {
    feedback.value = { ok: false, message: '当前批次还没有已完工的分株联可重送' }
    return
  }
  notify(handoff.resendSlipsToRoot(used.map((s) => s.slipNo), '重送原分株联', operator.value))
}
</script>

<style scoped>
.phone-screen { background: #fbf8f4; border: 1px solid #e0d3c2; border-radius: 18px; overflow: hidden; }
.phone-topbar { display: flex; align-items: center; gap: 12px; padding: 12px 16px; background: #5b3a1e; color: #f6ecdf; font-size: 13px; flex-wrap: wrap; }
.stake-topbar { background: linear-gradient(90deg, #5b3a1e, #7a4f27); }
.phone-device { font-weight: 700; font-size: 15px; }
.operator-box { display: flex; align-items: center; gap: 6px; font-size: 12px; color: #e8d5bd; }
.operator-box input { width: 150px; padding: 6px 9px; border-radius: 7px; border: 1px solid #b99a74; font: inherit; font-size: 13px; }
.storage-dot { margin-left: auto; font-size: 11px; background: #7a4f27; border: 1px solid #b98a55; padding: 2px 9px; border-radius: 999px; }
.feedback { margin: 12px 16px 0; padding: 10px 14px; border-radius: 10px; font-size: 13px; line-height: 1.6; }
.feedback.is-ok { background: #e7f5ec; border: 1px solid #9bd3ac; color: #16503a; }
.feedback.is-err { background: #fdecec; border: 1px solid #f0b4b4; color: #9b1c1c; }
.card { margin: 14px 16px; background: #fff; border: 1px solid #e7ddd0; border-radius: 14px; padding: 14px 16px; }
.card-head { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; flex-wrap: wrap; margin-bottom: 10px; }
.card-head h3 { margin: 0 0 3px; font-size: 16px; }
.card-desc { margin: 0; font-size: 12.5px; color: #6b5d4c; line-height: 1.6; max-width: 680px; }
.card-actions { display: flex; gap: 8px; align-items: flex-end; flex-wrap: wrap; }
.batch-select-wrap { display: flex; flex-direction: column; gap: 3px; font-size: 11.5px; color: #6b5d4c; }
.batch-select-wrap select { padding: 8px 10px; border: 1px solid #c3ab8c; border-radius: 8px; font: inherit; min-width: 200px; }
.btn.warn { background: #b45309; border-color: #b45309; color: #fff; }
.btn.ghost { background: transparent; }
.slip-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 12px; }
.stake-slip { border: 1px solid #e3d8c8; border-radius: 14px; padding: 14px; background: #fffdfa; display: flex; flex-direction: column; gap: 9px; position: relative; }
.stake-slip.used { border-color: #9bd3ac; box-shadow: inset 0 3px 0 #2f9e63; }
.slip-head { display: flex; align-items: center; gap: 10px; }
.plant-badge { width: 42px; height: 42px; border-radius: 12px; display: grid; place-items: center; font: 700 17px/1 "IBM Plex Mono", monospace; color: #fff; flex: none; }
.code-R1 { background: #2f7d5b; }
.code-R2 { background: #b45309; }
.code-R3 { background: #1d4ed8; }
.slip-title { display: flex; flex-direction: column; }
.slip-title strong { font-size: 14px; }
.slip-title code { font-size: 11px; color: #6b5d4c; }
.verify-badge { margin-left: auto; font-size: 11.5px; padding: 3px 9px; border-radius: 999px; white-space: nowrap; }
.verify-badge.approved { background: #e3f4ea; color: #166534; border: 1px solid #a7d8bb; }
.verify-badge.pending { background: #fdeedd; color: #9a5b06; border: 1px solid #f0cd94; }
.slip-fields { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 12px; margin: 0; }
.slip-fields dt { font-size: 11px; color: #8a7a66; }
.slip-fields dd { margin: 1px 0 0; font-size: 12.5px; }
.mono { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 11.5px; color: #4b4034; word-break: break-all; }
.depth { color: #8a4b08; font-size: 14px; }
.evidence-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.evidence-list li { font-size: 12px; line-height: 1.55; color: #4b4034; background: #f7f1e8; border-radius: 8px; padding: 6px 9px; }
.evidence-list code { background: #ecdcc6; border-radius: 4px; padding: 1px 5px; margin-right: 6px; font-size: 10.5px; }
.condition-line { margin: 0; font-size: 12px; color: #5f5140; }
.verify-note { margin: 0; font-size: 12px; color: #166534; background: #eef8f1; border-radius: 8px; padding: 7px 9px; line-height: 1.6; }
.verify-warn { margin: 0; font-size: 12px; color: #9a5b06; background: #fdf3e3; border: 1px dashed #e0b978; border-radius: 8px; padding: 7px 9px; line-height: 1.6; }
.process-chips { display: flex; flex-wrap: wrap; gap: 5px; }
.process-chip { display: inline-flex; align-items: baseline; gap: 4px; font-size: 11px; border-radius: 999px; padding: 3px 9px; background: #eef2f7; color: #334155; }
.process-chip time { color: #8a7a66; font-size: 10px; font-family: ui-monospace, monospace; }
.process-chip.kind-核收 { background: #e8eefc; color: #1e40af; }
.process-chip.kind-临时固定 { background: #fdf0dd; color: #92580a; }
.process-chip.kind-正式换桩 { background: #e3f4ea; color: #166534; }
.process-chip.kind-完工登记 { background: #dcfce7; color: #14532d; }
.action-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 7px; }
.action-grid .btn { min-height: 38px; padding: 6px 8px; font-size: 12.5px; }
.used-strip { margin-top: 2px; background: #e3f4ea; border: 1px solid #9bd3ac; color: #16503a; border-radius: 9px; padding: 7px 10px; font-size: 12px; font-weight: 600; line-height: 1.5; }
.table-scroll { overflow-x: auto; border: 1px solid #e7ddd0; border-radius: 10px; }
.works-table { min-width: 900px; }
.work-kind { font-size: 11.5px; padding: 2px 8px; border-radius: 999px; white-space: nowrap; }
.work-kind.kind-核收 { background: #e8eefc; color: #1e40af; }
.work-kind.kind-临时固定 { background: #fdf0dd; color: #92580a; }
.work-kind.kind-正式换桩 { background: #e3f4ea; color: #166534; }
.work-kind.kind-完工登记 { background: #dcfce7; color: #14532d; }
.work-detail { min-width: 260px; font-size: 12px; line-height: 1.6; color: #4b4034; }
.event-card summary { cursor: pointer; font-weight: 700; font-size: 14px; }
.event-list { list-style: none; margin: 10px 0 0; padding: 0; max-height: 260px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; }
.event-list li { display: grid; grid-template-columns: 140px 120px 1fr; gap: 8px; font-size: 12px; line-height: 1.6; background: #faf7f2; border-radius: 8px; padding: 6px 10px; }
.event-list li.bad { background: #fdf2f2; }
.event-list time { color: #8a7a66; font-family: ui-monospace, monospace; }
.event-list b { color: #5b3a1e; }
.muted { color: #8a7a66; font-size: 11.5px; }
@media (max-width: 720px) {
  .storage-dot { margin-left: 0; }
  .slip-fields { grid-template-columns: 1fr; }
  .event-list li { grid-template-columns: 1fr; }
}
</style>
