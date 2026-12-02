# 批组根检交接 —— 验收自检脚本

这些脚本验证 `frontend/src/handoff/` 实现的题目剧本（R1=14cm、R2=19cm、R3=22cm，
证据逐株绑定；批量递交出联；R2 未核定仅可临时固定；掉电恢复认出 R1/R3 已实作；
每株恰好一次正式换桩；重复重送/申领幂等）。

## 1. 引擎级断言（无需浏览器）

```bash
cd /workspace
./frontend/node_modules/.bin/esbuild verify/handoff-check.ts \
  --bundle --platform=node --format=esm --outfile=/tmp/handoff-check.mjs
node /tmp/handoff-check.mjs
```

使用内存 `KeyValueStorage` 直接跑 `runAcceptanceScript`，并额外断言两个 localStorage
键的终态与重复冲击后的计数。

## 2. 浏览器端到端（Playwright）

先启动前端：

```bash
cd /workspace/frontend
npm run dev          # http://127.0.0.1:5173/root-handoff
```

在另一个终端：

```bash
# Playwright 装在 /tmp/pwtest（不污染项目 package.json）
LD_LIBRARY_PATH=/tmp/pwlibs/root/usr/lib/aarch64-linux-gnu:/tmp/pwlibs/root/lib/aarch64-linux-gnu \
NODE_PATH=/tmp/pwtest/node_modules node /workspace/verify/ui-e2e.cjs
```

`ui-e2e.cjs` 包含三组场景：

- **A 纯手工点击**：载入剧本 → 多选三株递交 → 逐条结果 → 交接 → 桩工做完 R1/R3 →
  控制台「模拟根检手机掉电重启」（真实 `location.reload()`）→ 原批次恢复 →
  R2 临时固定 + 正式换桩被拦截 → 重送 R1/R3 原联 → 导入 → R2 原记录核定 →
  R2 正式换桩/完工 → 重复申领幂等 → 验收核对 15 项 + localStorage 终态断言。
- **B 一键剧本**：点击页面内「▶ 一键演完整段验收剧本」，验证浏览器内 runner 与日志。
- **C 导航冒烟**：侧边栏入口、`/root-handoff` 路由、既有 `/root` 工作台不受影响。

`shots.cjs` 截取关键界面到 `screenshots/`。

### 无 root 的 Debian 容器里跑 Chromium

本机是 Debian 12 arm64 且无 sudo，Playwright 浏览器缺少系统库时，把 deb 解到私有目录：

```bash
mkdir -p /tmp/pwlibs/lists/partial /tmp/pwlibs/cache/archives/partial /tmp/pwlibs/debs /tmp/pwlibs/root
apt-get update -o Dir::State::Lists=/tmp/pwlibs/lists -o Dir::Cache=/tmp/pwlibs/cache
cd /tmp/pwlibs/debs
apt-get download -o Dir::State::Lists=/tmp/pwlibs/lists -o Dir::Cache=/tmp/pwlibs/cache \
  libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libasound2 libatk1.0-0 libatspi2.0-0 \
  libdbus-1-3 libgbm1 libnspr4 libnss3 libxkbcommon0 libxi6 libdrm2 libwayland-server0
for f in *.deb; do dpkg-deb -x "$f" /tmp/pwlibs/root; done
# 中文截图字体（可选）
apt-get download -o Dir::State::Lists=/tmp/pwlibs/lists fonts-wqy-zenhei
dpkg-deb -x fonts-wqy-zenhei*.deb /tmp/pwlibs/fontroot
cp /tmp/pwlibs/fontroot/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc ~/.local/share/fonts/
fc-cache -f ~/.local/share/fonts
```

运行时把 `/tmp/pwlibs/root/usr/lib/aarch64-linux-gnu` 与
`/tmp/pwlibs/root/lib/aarch64-linux-gnu` 加入 `LD_LIBRARY_PATH`，并让 Playwright 使用
`~/.cache/ms-playwright/chromium_headless_shell-*/chrome-linux/headless_shell`
（脚本已内置 `executablePath`）。
