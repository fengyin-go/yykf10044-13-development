import { createRouter, createWebHistory } from 'vue-router'

import Overview from '@/views/Overview.vue'
import RootHandoffView from '@/views/RootHandoffView.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    // 批组根检复查：分株根检交接单与两台手机恢复流程（静态路由优先于模块通配）
    { path: '/root-handoff', name: 'root-handoff', component: RootHandoffView },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
  ],
})

export default router
