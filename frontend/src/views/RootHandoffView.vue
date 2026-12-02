<template>
  <section class="handoff-page" data-testid="root-handoff-page">
    <header class="handoff-hero">
      <div>
        <h2>批组根检复查 · 分株根检交接</h2>
        <p class="page-desc">
          一排刚翻过土的苗逐株看根：根检手机同批录入 R1、R2、R3（14 / 19 / 22 厘米与证据逐株绑定），
          多选一次批量递交，逐株拿《分株根检交接单》；支撑桩手机凭各株自己的核定核收、登记临时固定或领取正式换桩，
          完工按原联登记并回传。掉电重开后用原批次恢复，已交付已实作的 R1、R3 不重复派工。
        </p>
      </div>
      <div class="hero-flow" aria-label="业务流程">
        <span>① 分株记工</span><i>→</i><span>② 批量递交出联</span><i>→</i>
        <span>③ 桩工核收</span><i>→</i><span>④ 核定/固定/换桩</span><i>→</i><span>⑤ 完工回传·恢复核对</span>
      </div>
    </header>

    <!-- 演练控制台：把题目中的验收剧本做成可重复的一键入口 -->
    <section class="console-card" data-testid="scenario-console">
      <div class="console-head">
        <strong>🧪 演练 / 验收控制台</strong>
        <span class="console-hint">两台「手机」使用各自独立的 localStorage 存储键；下列按钮可复现题目全程（也可完全手工操作两台手机）。</span>
      </div>
      <div class="console-actions">
        <button class="btn" type="button" data-testid="scenario-reset" :disabled="running" @click="resetScenario">重置全部演练数据</button>
        <button class="btn" type="button" data-testid="scenario-seed" :disabled="running" @click="seedScenario">载入 R1/R2/R3 剧本（待递交）</button>
        <button class="btn warn" type="button" data-testid="scenario-crash" :disabled="running" @click="crashAndRestart">模拟根检手机掉电重启</button>
        <button class="btn primary" type="button" data-testid="scenario-auto" :disabled="running" @click="runFullScript">
          {{ running ? '剧本执行中…' : '▶ 一键演完整段验收剧本' }}
        </button>
        <span v-if="scriptSummary" class="script-summary" :class="scriptPass ? 'ok' : 'bad'" data-testid="script-summary">{{ scriptSummary }}</span>
      </div>
      <div v-if="scriptLog.length" class="script-log" data-testid="script-log">
        <div v-for="step in scriptLog" :key="step.seq" class="script-line" :class="lineClass(step)">
          <span class="script-seq">{{ String(step.seq).padStart(2, '0') }}</span>
          <span class="script-phase">[{{ step.phase }}]</span>
          <span class="script-text">{{ step.text }}</span>
          <span class="script-msg">{{ step.message }}</span>
        </div>
      </div>
    </section>

    <!-- 手机 / 核对切换 -->
    <nav class="phone-tabs" role="tablist" aria-label="手机切换">
      <button
        v-for="tab in tabs"
        :key="tab.key"
        type="button"
        role="tab"
        :aria-selected="role === tab.key"
        class="phone-tab"
        :class="{ active: role === tab.key }"
        :data-testid="`phone-tab-${tab.key}`"
        @click="switchRole(tab.key)"
      >
        <span class="tab-icon">{{ tab.icon }}</span>{{ tab.label }}
        <em v-if="tab.key === 'root' && root.crash" class="tab-badge">掉电恢复</em>
        <em v-if="tab.key === 'audit' && auditPass" class="tab-badge ok">全部通过</em>
      </button>
    </nav>

    <RootPhonePanel v-if="role === 'root'" :state="root" @changed="refresh" />
    <StakePhonePanel v-else-if="role === 'stake'" :state="stake" @changed="refresh" />
    <AuditPanel v-else :root="root" :stake="stake" />

    <footer class="handoff-foot">
      <span>根检存储键 <code>nursery:root-handoff:root-phone:v1</code></span>
      <span>桩工存储键 <code>nursery:root-handoff:stake-phone:v1</code></span>
      <span>刷新页面数据仍在；「重置全部演练数据」可回到空白。</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import RootPhonePanel from '@/components/handoff/RootPhonePanel.vue'
import StakePhonePanel from '@/components/handoff/StakePhonePanel.vue'
import AuditPanel from '@/components/handoff/AuditPanel.vue'
import { handoff, UI_STORAGE_KEY } from '@/handoff/engine'
import { runAcceptanceScript, type ScriptStep } from '@/handoff/script'
import type { PhoneRole, RootPhoneState, StakePhoneState } from '@/handoff/types'

type TabKey = PhoneRole | 'audit'
const tabs: { key: TabKey; label: string; icon: string }[] = [
  { key: 'root', label: '根检手机', icon: '📱' },
  { key: 'stake', label: '支撑桩手机', icon: '🔧' },
  { key: 'audit', label: '验收核对', icon: '✅' },
]

const root = ref<RootPhoneState>(handoff.loadRoot())
const stake = ref<StakePhoneState>(handoff.loadStake())
const role = ref<TabKey>('root')

function readRole(): TabKey {
  try {
    const raw = window.localStorage.getItem(UI_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as { role?: TabKey }
      if (parsed.role === 'root' || parsed.role === 'stake' || parsed.role === 'audit') return parsed.role
    }
  } catch {
    /* ignore */
  }
  return 'root'
}
function switchRole(next: TabKey) {
  role.value = next
  try {
    window.localStorage.setItem(UI_STORAGE_KEY, JSON.stringify({ role: next }))
  } catch {
    /* ignore */
  }
}

function refresh() {
  root.value = handoff.loadRoot()
  stake.value = handoff.loadStake()
}

const auditPass = computed(() => handoff.buildAudit().pass)

// 跨标签页 / 跨窗口改动时刷新（模拟两台手机各自打开页面的情形）
function onStorage(event: StorageEvent) {
  if (event.key === 'nursery:root-handoff:root-phone:v1' || event.key === 'nursery:root-handoff:stake-phone:v1') refresh()
}
onMounted(() => {
  role.value = readRole()
  window.addEventListener('storage', onStorage)
})
onUnmounted(() => window.removeEventListener('storage', onStorage))

// ---------- 控制台动作 ----------
const running = ref(false)
const scriptLog = ref<ScriptStep[]>([])
const scriptSummary = ref('')
const scriptPass = ref(false)

function resetScenario() {
  handoff.resetAll()
  scriptLog.value = []
  scriptSummary.value = ''
  refresh()
  switchRole('root')
}
function seedScenario() {
  const outcome = handoff.seedScenario()
  scriptLog.value = [{ seq: 1, phase: '准备', text: '载入 R1/R2/R3 剧本数据', ok: outcome.ok, message: outcome.message }]
  scriptSummary.value = ''
  refresh()
  switchRole('root')
}
function crashAndRestart() {
  const outcome = handoff.simulatePowerLoss()
  if (!outcome.ok) {
    scriptSummary.value = outcome.message
    scriptPass.value = false
    return
  }
  // 真实重启：重新加载页面，根检面板将按掉电检查点显示恢复入口
  window.setTimeout(() => window.location.reload(), 350)
}

async function runFullScript() {
  if (running.value) return
  running.value = true
  scriptLog.value = []
  scriptSummary.value = ''
  switchRole('root')
  try {
    const result = await runAcceptanceScript(handoff, {
      delay: 220,
      onStep: (step) => {
        scriptLog.value = [...scriptLog.value, step]
      },
      onChange: refresh,
    })
    refresh()
    scriptPass.value = result.audit.pass && result.blockedR2Formal
    scriptSummary.value = result.audit.pass
      ? `剧本走完：${result.steps.length} 步；R2 未核定正式换桩被正确拦截；三株根深 14/19/22、证据绑定、各一次正式换桩，核对全部通过。`
      : `剧本走完，但有核对项未通过，请查看「验收核对」。`
    switchRole('audit')
  } catch (error) {
    scriptSummary.value = `剧本执行异常：${error instanceof Error ? error.message : String(error)}`
    scriptPass.value = false
  } finally {
    running.value = false
  }
}

function lineClass(step: ScriptStep): string {
  if (!step.ok && step.expected) return 'expected-block'
  return step.ok ? 'line-ok' : 'line-bad'
}
</script>

<style scoped>
.handoff-page { display: flex; flex-direction: column; gap: 14px; }
.handoff-hero { background: linear-gradient(120deg, #173c32, #235c49); color: #eef6f1; border-radius: 16px; padding: 22px 26px; }
.handoff-hero h2 { color: #fff; margin: 0 0 8px; font-size: clamp(22px, 3vw, 30px); }
.handoff-hero .page-desc { color: #cfe3d8; max-width: 980px; font-size: 13.5px; line-height: 1.8; margin: 0; }
.hero-flow { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 14px; font-size: 12.5px; }
.hero-flow span { background: rgba(255, 255, 255, 0.12); border: 1px solid rgba(255, 255, 255, 0.22); padding: 5px 12px; border-radius: 999px; }
.hero-flow i { font-style: normal; color: #a9cfbd; }
.console-card { background: #fff; border: 1px solid #cfdbd5; border-radius: 14px; padding: 14px 18px; }
.console-head { display: flex; gap: 12px; align-items: baseline; flex-wrap: wrap; margin-bottom: 10px; }
.console-head strong { font-size: 15px; color: #173c32; }
.console-hint { font-size: 12px; color: #50665e; }
.console-actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.btn.warn { background: #b45309; border-color: #b45309; color: #fff; }
.script-summary { font-size: 12.5px; padding: 6px 12px; border-radius: 999px; }
.script-summary.ok { background: #e7f5ec; color: #16503a; border: 1px solid #9bd3ac; }
.script-summary.bad { background: #fdecec; color: #9b1c1c; border: 1px solid #f0b4b4; }
.script-log { margin-top: 12px; background: #1e293b; color: #d7e3dc; border-radius: 10px; padding: 10px 12px; max-height: 300px; overflow-y: auto; font-family: ui-monospace, SFMono-Regular, monospace; font-size: 11.5px; display: flex; flex-direction: column; gap: 3px; }
.script-line { display: grid; grid-template-columns: 34px 96px 220px 1fr; gap: 8px; line-height: 1.55; }
.script-seq { color: #7dd3a8; }
.script-phase { color: #93c5fd; }
.script-msg { color: #9fb3aa; }
.script-line.line-bad .script-text { color: #fca5a5; }
.script-line.expected-block .script-text { color: #fcd34d; }
.phone-tabs { display: flex; gap: 8px; flex-wrap: wrap; }
.phone-tab { position: relative; display: inline-flex; align-items: center; gap: 8px; min-height: 46px; padding: 0 22px; border-radius: 999px; border: 1px solid #cfdbd5; background: #fff; font-size: 14px; font-weight: 600; color: #344e40; cursor: pointer; }
.phone-tab.active { background: #175849; border-color: #175849; color: #fff; box-shadow: 0 6px 16px rgba(23, 88, 73, 0.25); }
.tab-icon { font-size: 17px; }
.tab-badge { font-style: normal; font-size: 10.5px; background: #b45309; color: #fff; border-radius: 999px; padding: 1px 8px; }
.tab-badge.ok { background: #2f9e63; }
.handoff-foot { display: flex; gap: 18px; flex-wrap: wrap; font-size: 12px; color: #50665e; padding: 4px 6px 18px; }
.handoff-foot code { background: #e6ede7; border-radius: 4px; padding: 1px 6px; font-size: 11px; }
@media (max-width: 820px) {
  .script-line { grid-template-columns: 30px 1fr; }
  .script-phase { grid-column: 2; }
  .script-text, .script-msg { grid-column: 2; }
}
</style>
