<template>
  <section class="audit-panel" data-testid="audit-panel">
    <header class="audit-head">
      <div>
        <h3>三株核对总览 · 根深 / 工序 / 一次正式换桩</h3>
        <p class="audit-sub">
          按原根检号对齐根检原记录、桩工独立留存联与重送归档联；任何恢复与重送都不改变 R1=14、R2=19、R3=22 厘米及其证据。
        </p>
      </div>
      <label class="batch-picker">
        <span>核对批次</span>
        <select v-model="batchChoice" data-testid="audit-batch-select">
          <option value="">自动（剧本/最新批次）</option>
          <option v-for="no in batchOptions" :key="no" :value="no">{{ no }}</option>
        </select>
      </label>
    </header>

    <div class="audit-banner" :class="audit.pass ? 'pass' : 'pending'" data-testid="audit-overall" :data-pass="String(audit.pass)">
      <strong>{{ audit.pass ? '✅ 验收核对全部通过' : '🟡 流程尚未走完，下列核对项实时更新' }}</strong>
      <span>共 {{ audit.checks.length }} 项核对，通过 {{ passedCount }} 项</span>
    </div>

    <div class="check-grid">
      <article v-for="check in audit.checks" :key="check.id" class="check-card" :class="{ ok: check.pass }" :data-testid="check.testId" :data-pass="String(check.pass)">
        <div class="check-title">
          <span class="check-icon">{{ check.pass ? '✓' : '…' }}</span>
          <strong>{{ check.label }}</strong>
        </div>
        <p>{{ check.detail }}</p>
      </article>
    </div>

    <h4 class="trace-title">分株联逐株追溯</h4>
    <div class="plant-grid">
      <article v-for="row in audit.plants" :key="row.plantCode" class="plant-card" :data-testid="`audit-plant-${row.plantCode}`">
        <header class="plant-head">
          <span class="plant-code" :class="`code-${row.plantCode}`">{{ row.plantCode }}</span>
          <div>
            <div class="plant-depth">{{ row.depthLabel }}</div>
            <div class="plant-no">原根检号 {{ row.rootCheckNo }}</div>
            <div class="plant-no">交接单 {{ row.slipNo }}</div>
          </div>
          <span class="verify-badge" :class="row.verified ? 'approved' : 'pending'">
            {{ row.verified ? '已核定' : '未核定' }}
          </span>
        </header>
        <ul class="evidence-list">
          <li v-for="ev in evidenceOf(row.plantCode)" :key="ev.id">
            <code>{{ ev.id }}</code> {{ ev.detail }}
          </li>
        </ul>
        <div class="count-chips">
          <span>核收 <b>{{ row.receiptCount }}</b></span>
          <span class="chip-temp">临时固定 <b>{{ row.temporaryCount }}</b></span>
          <span class="chip-formal">正式换桩 <b>{{ row.formalCount }}</b></span>
          <span>完工 <b>{{ row.completedCount }}</b></span>
        </div>
        <div v-if="row.formalItemNos.length" class="item-nos">正式桩号：{{ row.formalItemNos.join('、') }}</div>
        <details class="trace-details">
          <summary>查看工序时间线（{{ timelineOf(row.plantCode).length }} 条留痕）</summary>
          <ol class="timeline">
            <li v-for="(item, idx) in timelineOf(row.plantCode)" :key="idx" :class="{ blocked: !item.ok }">
              <time>{{ formatTime(item.at) }}</time>
              <span class="tl-phone">{{ item.phone === 'root' ? '根检手机' : item.phone === 'stake' ? '桩工手机' : '交接通道' }}</span>
              <span class="tl-title">{{ item.title }}</span>
              <span class="tl-detail">{{ item.detail }}</span>
            </li>
          </ol>
        </details>
      </article>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { formatTime, handoff } from '@/handoff/engine'
import type { RootPhoneState, StakePhoneState } from '@/handoff/types'

const props = defineProps<{ root: RootPhoneState; stake: StakePhoneState }>()

const batchChoice = ref('')
const batchOptions = computed(() => {
  const set = new Set<string>()
  props.root.batches.forEach((b) => set.add(b.batchNo))
  props.stake.slips.forEach((s) => set.add(s.batchNo))
  props.root.returnedSlips.forEach((s) => set.add(s.batchNo))
  return [...set]
})
const effectiveBatch = computed(() => batchChoice.value || undefined)
const audit = computed(() => handoff.buildAudit(effectiveBatch.value))
const passedCount = computed(() => audit.value.checks.filter((c) => c.pass).length)

function evidenceOf(code: string) {
  const batchNo = effectiveBatch.value
    ?? props.root.batches[0]?.batchNo
    ?? props.stake.slips[0]?.batchNo
    ?? 'PC-RG-20261202-01'
  const rootPlant = props.root.batches.flatMap((b) => (b.batchNo === batchNo ? b.plants : [])).find((p) => p.plantCode === code)
  if (rootPlant) return rootPlant.evidence
  const stakeSlip = props.stake.slips.find((s) => s.batchNo === batchNo && s.plantCode === code)
  if (stakeSlip) return stakeSlip.evidence
  return props.root.returnedSlips.find((s) => s.batchNo === batchNo && s.plantCode === code)?.evidence ?? []
}
function timelineOf(code: string) {
  const batchNo = effectiveBatch.value
    ?? props.root.batches[0]?.batchNo
    ?? props.stake.slips[0]?.batchNo
    ?? 'PC-RG-20261202-01'
  return handoff.plantTimeline(batchNo, code)
}
</script>

<style scoped>
.audit-panel { background: #fff; border: 1px solid var(--border, #cfdbd5); border-radius: 14px; padding: 18px; }
.audit-head { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; flex-wrap: wrap; }
.audit-head h3 { margin: 0 0 4px; font-size: 18px; }
.audit-sub { margin: 0; color: var(--muted, #50665e); font-size: 13px; line-height: 1.6; max-width: 760px; }
.batch-picker { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted, #50665e); }
.batch-picker select { padding: 8px 10px; border: 1px solid #9eafa4; border-radius: 8px; font: inherit; min-width: 220px; }
.audit-banner { display: flex; justify-content: space-between; gap: 12px; align-items: center; margin: 14px 0; padding: 12px 16px; border-radius: 10px; font-size: 14px; flex-wrap: wrap; }
.audit-banner.pass { background: #e8f5ec; border: 1px solid #9bd3ac; color: #16503a; }
.audit-banner.pending { background: #fdf3e3; border: 1px solid #e6c98f; color: #7a5310; }
.check-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 10px; }
.check-card { border: 1px solid #e2e8e4; border-radius: 10px; padding: 12px; background: #fbfdfb; }
.check-card.ok { border-color: #b7dcc4; background: #f4faf6; }
.check-title { display: flex; gap: 8px; align-items: center; font-size: 14px; }
.check-icon { width: 22px; height: 22px; border-radius: 50%; display: inline-grid; place-items: center; background: #d8dee6; color: #475569; font-weight: 700; flex: none; }
.check-card.ok .check-icon { background: #2f9e63; color: #fff; }
.check-card p { margin: 8px 0 0; font-size: 12.5px; line-height: 1.65; color: #42544b; }
.trace-title { margin: 22px 0 10px; font-size: 16px; }
.plant-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 12px; }
.plant-card { border: 1px solid #d7e0da; border-radius: 12px; padding: 14px; background: #fcfefc; }
.plant-head { display: flex; gap: 12px; align-items: flex-start; }
.plant-code { width: 46px; height: 46px; border-radius: 12px; display: grid; place-items: center; font: 700 18px/1 "IBM Plex Mono", monospace; color: #fff; flex: none; }
.code-R1 { background: #2f7d5b; }
.code-R2 { background: #b45309; }
.code-R3 { background: #1d4ed8; }
.plant-depth { font-size: 20px; font-weight: 700; }
.plant-no { font-size: 11.5px; color: var(--muted, #50665e); font-family: ui-monospace, monospace; }
.verify-badge { margin-left: auto; font-size: 12px; padding: 3px 10px; border-radius: 999px; white-space: nowrap; }
.verify-badge.approved { background: #e3f4ea; color: #166534; border: 1px solid #a7d8bb; }
.verify-badge.pending { background: #fdeedd; color: #9a5b06; border: 1px solid #f0cd94; }
.evidence-list { list-style: none; margin: 10px 0; padding: 0; display: flex; flex-direction: column; gap: 5px; }
.evidence-list li { font-size: 12px; line-height: 1.55; color: #3f5148; background: #f2f6f3; border-radius: 8px; padding: 7px 9px; }
.evidence-list code { background: #e1ebe5; border-radius: 4px; padding: 1px 5px; margin-right: 6px; font-size: 11px; }
.count-chips { display: flex; flex-wrap: wrap; gap: 6px; font-size: 12px; }
.count-chips span { background: #eef2f7; border-radius: 999px; padding: 3px 10px; color: #334155; }
.count-chips b { font-family: ui-monospace, monospace; }
.count-chips .chip-temp { background: #fdf0dd; color: #92580a; }
.count-chips .chip-formal { background: #e6efff; color: #1e40af; }
.item-nos { margin-top: 8px; font-size: 12px; color: #1e40af; font-family: ui-monospace, monospace; }
.trace-details { margin-top: 10px; }
.trace-details summary { cursor: pointer; font-size: 12.5px; color: #175849; font-weight: 600; }
.timeline { list-style: none; margin: 10px 0 0; padding: 0; max-height: 260px; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; }
.timeline li { display: grid; grid-template-columns: 96px 64px 84px 1fr; gap: 8px; font-size: 11.5px; line-height: 1.5; border-left: 3px solid #b7dcc4; background: #f6faf7; padding: 6px 8px; border-radius: 0 8px 8px 0; }
.timeline li.blocked { border-left-color: #dc2626; background: #fdf2f2; }
.timeline time { color: #64748b; font-family: ui-monospace, monospace; }
.tl-phone { color: #175849; font-weight: 700; }
.tl-title { font-weight: 700; }
.tl-detail { color: #475569; }
@media (max-width: 720px) {
  .timeline li { grid-template-columns: 1fr; gap: 2px; }
}
</style>
