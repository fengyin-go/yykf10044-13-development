# 苗木标记本

育苗技术员在田间离线标记苗木生长、虫害观测和土壤样本，回到网络后核对本机留存记录。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 样地登记 | `plot` | 样地 | 样地编号、地理位置、面积亩数 |
| 苗木标记 | `seedling` | 苗木 | 苗木编号、树种名称、种植日期 |
| 生长记录 | `growth` | 生长记录 | 记录日期、株高变化、胸径变化 |
| 虫害观测 | `pest` | 虫害观测 | 观测日期、虫害种类、危害等级 |
| 土壤样本 | `soil` | 土壤样本 | 采样日期、采样深度、酸碱度pH |
| 现场拍照 | `photo` | 现场拍照 | 拍摄日期、拍摄对象、照片描述 |
| 浇水日志 | `water` | 浇水日志 | 浇水日期、浇水量升、浇水方式 |
| 施肥记录 | `fertilizer` | 施肥记录 | 施肥日期、肥料种类、施用量克 |
| 移栽记录 | `transplant` | 移栽记录 | 移栽日期、移出样地、移入样地 |
| 死亡报告 | `death` | 死亡报告 | 死亡日期、死亡原因、处置方式 |
| 树种目录 | `species` | 树种 | 树种名称、科属分类、适宜土壤 |
| 供苗记录 | `supplier` | 供苗记录 | 供应商名称、供苗批次、供苗数量 |
| 苗圃分区 | `zone` | 苗圃分区 | 分区编号、分区面积、灌溉方式 |
| 气候记录 | `climate` | 气候记录 | 记录日期、最高温度、最低温度 |
| 修剪记录 | `pruning` | 修剪记录 | 修剪日期、修剪类型、修剪强度 |
| 支撑桩 | `stake` | 支撑桩 | 桩体编号、安装日期、桩体材质 |
| 覆根记录 | `mulch` | 覆根记录 | 覆根日期、覆盖材料、覆盖厚度 |
| 根系检查 | `root` | 根系检查 | 检查日期、根系深度、须根密度 |
| 冠幅测量 | `canopy` | 冠幅测量 | 测量日期、东西冠幅、南北冠幅 |
| 采种记录 | `seed` | 采种记录 | 采集日期、母树编号、种子数量 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `nursery-marker:entries` 这一项，或调用 `resetModule(模块)`。

## 批组根检复查 · 分株根检交接（`/root-handoff`）

针对「一排刚翻过土的苗逐株看根」补齐的批组根检复查闭环，入口在侧边栏
「批组根检交接」，也可从「根系检查」页右上角「批组根检交接」进入。

- **根检手机**（`frontend/src/components/handoff/RootPhonePanel.vue`）：同批逐株记工
  （株号、实测深度厘米、标尺/照片/苗情证据、原桩情况、本株核定）；列表多选三株后
  「批量递交根检」，一次提交弹出**逐条结果**，每株生成《分株根检交接单》
  （单号 `HJD-20261202-Rx`、原根检号 `RG-20261202-Rx`，深度 14/19/22 厘米与
  `EV-Rx-*` 证据按原根检号永久绑定）。
- **交接与桩工手机**（`StakePhonePanel.vue`）：联单移交后写入桩工手机独立存储键，
  可查原根检号、实测深度、核定与执行记录；逐株「核收」→ 未核定株只能
  「登记临时固定」（如 `LS-R2-01`），「领取正式换桩」（如 `ZJ-Rx-01`）由引擎强制
  校验**该株自己的核定**，临时固定与正式换桩分账登记，完工按原联登记。
- **掉电恢复**：控制台「模拟根检手机掉电重启」会把根检手机检查点回放到题目状态
  （本机仅余原批次号 `PC-RG-20261202-01` 与 R2 未核定记录，并真实刷新页面）；
  「用原批次恢复」按批次号接续并跨机核对桩工独立留存联。桩工「重送原 R1、R3
  分株联」后，根检「导入重送原联」按联号幂等归档，认出 R1/R3 已交付且已实作，
  **不重建派工**；R2 从原记录补办核定并按原根检号同步桩工联后，才能领 R2 正式换桩。
- **验收核对页**（`AuditPanel.vue`）：15 项实时核对（三株根深/证据不换株、各自核定、
  每株恰好一次正式换桩、R2 临时固定分账、无重复派工、恢复认出 R1/R3），并提供逐株
  工序时间线。
- 演练控制台提供「载入 R1/R2/R3 剧本（待递交）」与「▶ 一键演完整段验收剧本」
  （`frontend/src/handoff/script.ts`，24 步，含 R2 正式换桩被拦截与重复幂等冲击）。
- 领域引擎在 `frontend/src/handoff/engine.ts`（无 Vue/DOM 依赖，存储可注入内存实现），
  两台手机分别持久化于 `nursery:root-handoff:root-phone:v1` 与
  `nursery:root-handoff:stake-phone:v1`，与通用模块的 `nursery-marker:entries` 互不影响。

### 自检

```bash
# 引擎级剧本断言（Node + 项目自带 esbuild，无需浏览器）
./frontend/node_modules/.bin/esbuild verify/handoff-check.ts \
  --bundle --platform=node --format=esm --outfile=/tmp/handoff-check.mjs && node /tmp/handoff-check.mjs

# 真实浏览器端到端（需先启动 npm run dev；verify/ui-e2e.cjs 用 Playwright 驱动完整手工流程）
node verify/ui-e2e.cjs
```

浏览器 E2E 依赖 Playwright 与 Chromium；离线容器缺系统库时，可把 deb 依赖解到私有目录后
用 `LD_LIBRARY_PATH` 运行（见 `verify/README.md`）。
