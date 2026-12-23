# 开发笔记 / NOTES

> 维护口径（2026-12-23 更新，对应 v3.1.0）。**运行插件不需要本文件。**
> v1.x 的逐版本细节、踩坑过程已收进 `CHANGELOG.md`；这里只留当前仍然有效的约束、常数位置和排查入口。
> 3.0 计划见工作区 `docs/3.0-handoff.md` / `docs/3.0-plan.md`（不在本仓库里）。

## 文件结构

```
根目录    *.html（各窗口页面） / manifest.json + manifest.relative.json / 图标
assets/   所有 JS/CSS；background/*.js 是后台源码分段（按文件名固定顺序），
          background.core.js 是构建生成的整份兼容源，background.bundle.js 是浏览器加载的产物
          info/glance/track/hp-edit/initiative/dice*/portal* 等页面脚本为 ES 模块（源码）
          bundles/*.js 是 dev/build-pages.mjs 用 esbuild 生成的页面入口单文件（HTML 实际加载的）
data/     rules.js（离线规则索引：HP / 防御 / 先攻 / 速度）与 card-index.js（威能/专长索引）
vendor/   obr-sdk.js（Owlbear SDK，已内嵌，离线可用）
samples/  sample-card.json（示例角色卡，自测兜底用）
dev/      开发自测脚本（不上传也能跑：node dev/selftest.mjs）
docs/     NOTES.md（本文件）、COMPARE-FULL-SUITE.md（与 Full Suite 的对比）
```

## 改代码的注意事项

1. 改后台逻辑请改 `assets/background/*.js` 分段后运行 `node dev/build-background.mjs`（必须重建 bundle）：它会按文件名顺序拼接并生成 `assets/background.core.js` 与 `assets/background.bundle.js`，不要直接改生成物，否则会被覆盖。
2. 改页面脚本后运行 `node dev/build-pages.mjs` 重建 `assets/bundles/*.js`（首次 `cd dev; npm install`，只装开发依赖 esbuild；也可用 `ESBUILD_BINARY` 指原生二进制）。HTML 的 script / modulepreload 已经指向 `assets/bundles/<entry>.js`。`data/card-index.js` 仍是运行时按需动态加载，不进入口 bundle。
3. 改完跑 `node dev/selftest.mjs`（现在是 **14 条自测**：check / test-background / test-initiative / test-track / test-dice / test-geometry / test-import / test-glance2 / test-portal / check-syntax / test-v3 / test-v3-hp / test-v3-bind / test-v3-cleanup），必须 **14/14、exit 0**。`dev/check.mjs` 会额外 spawn `dev/test-info-click.mjs` 与 `dev/test-cards.mjs`。
4. `manifest.json` 的 `description` 不能超过 128 字符；**manifest 不要加 `action` 字段**（实测会导致加载失败）；仓库根必须有 `.nojekyll`。
5. **数据键名不要改**（`com.4enext-owlbear/hp`、`/init`、`/combat`、`/cardId`、`/in-init` 等），改了旧存档会丢。新键命名沿用 `NS + "/..."`。
6. `dev/fixtures/`（真实角色卡样例）与 `dev/certs/`（本地证书）永不提交、不进发布包。
7. 右键菜单 **不要用 token metadata 做 filter 条件**：OBR 对「键缺失」/嵌套 key 的过滤在各端表现不一致，曾导致玩家整套先攻菜单消失。菜单只按 `type=IMAGE`/`layer`/`roles` 过滤，状态在 `onClick` 里判断并提示。
8. 所有静态资源引用都要带 `?v=<PLUGIN_VERSION>` 做缓存穿透（HTML、源码 `import`、CSS）；bundle 文件名固定，跟 HTML 的 `?v=` 一起换缓存。

## 关键常数在哪

| 要调什么 | 去哪改 |
|---|---|
| token 血条/四防的位置与尺寸 | `assets/background/50-hpbar.js` 的 `HP_RING_*`（环径 7s / 环厚、48 段）与 `DEF_*`（直径 22s / 四角内缩 8s / 颜色）；几何集中在 `barLayout()`（`getItemBounds` 中心/边界 → 环/四防位置、文字自适应降字号） |
| `hp-edit` 血条编辑窗 | `hp-edit.html` / `assets/hp-edit-page.js` / `assets/hp-edit-core.js`（表单、写入校验、权限/可见性判断、首屏 token 数据）；后台打开/跟随逻辑在 `assets/background/20-windows.js` 的 hpEdit 段 |
| 先攻条尺寸 | `assets/background/20-windows.js` 的 `STRIP_H_ALLOWED` / `stripSizeFor`（折叠 120×40，展开 720×170/180/200，仅视口太窄时缩到下限）；页面只发 `{op:"size"}` 与指针位移，后台用同一 popover id 重开 |
| 骰子动画手感 | `assets/dice-core.js` 的 `FX_*` 时间/尺寸常数 + `assets/ui.css` 末尾 `@keyframes fx-*` |
| 窗口默认尺寸 | `assets/background/20-windows.js` 的 `WINS` 表（各 popover 的默认宽高/注册；v3.1 已无 marks 配置窗） |
| 速览布局/掩码 | `assets/glance.js`（`renderGlanceHTML` / `deriveGlance`）、`assets/glance.css`、`assets/info.js`（自动高度、窗口模式、掩码开关） |
| 状态挂载 | `assets/marks-core.js`（固定 12 状态 / 两列布局 / AC 盾标锚点 / 圆角矩形点集 / 50% 黑底参数 / v3.1.3 格数缩放 `layoutMarkLabels(..., gridDpi)`）、`assets/marks-picker-page.js` + `marks-picker.html`（嵌在右键菜单里的选择器）、`assets/marks.css`；后台同步 / 旧 TEXT 补框在 `assets/background/80-marks-diag.js` 的 `syncMarksScene`。v3.1.2 起必须传 OBR `getItemBounds` 的真实 bounds（不要用 token.width*scale），右缘=盾标最右，全挂最低处=盾标顶上方 5px。v3.1.3 起 background 用 `sceneDpi()`、picker 用 `OBR.scene.grid.getDpi()` 传入 `layoutMarkLabels` 第 4 参；k=clamp((短边/dpi)/2,0.35,3)（2×2×1.0，1×1×0.5），所有字号/框/间距/圆角/描边/盾标间隙同乘 k；不要漏传 gridDpi（不传按 150 兜底，grid 300 时会差一倍）。v3.1.4 起 `scene.items.onChange` 也 scheduleMarksSync（260ms）→ token 拖动 / 缩放后自动重排；metadata `layoutSig` 判等，没变就不 updateItems，`scene.items.onChange` 的自激循环已用 test-background 验证不会发生 |

## 数据键（v2.5 起）

| 键 | 位置 | 说明 |
|---|---|---|
| `com.4enext-owlbear/cards` | room metadata | 精简卡名单（`packCard` 短键）；全桌共享、跨场景可见；受 16KB 预算约束 |
| `com.4enext-owlbear/card` | scene item metadata | 当前场景的完整角色卡（隐藏 ATTACHMENT item），字段不裁剪 |
| `4enext/cards-local` | localStorage | 两边都写不进时的本机兜底 |
| `com.4enext-owlbear/cardId` | token metadata | token 绑定的卡片 id |
| `com.4enext-owlbear/hp` | token metadata | `{cur,max,temp,surges,surgesMax,defenses,locked,hide,init?}`；血条渲染与血条窗读写 |
| `.../hp-bar/enabled` | token metadata | 手动「添加血条组件」开关（独立键） |
| `com.4enext-owlbear/init` | token metadata | **先攻条目 v2**：`{v:2,d20,bonus,init,tb,hidden,ownerId,updatedAt}`；旧版是加值数字或 `{bonus,cardId}` 缓存，读取兼容 |
| `com.4enext-owlbear/combat` | scene metadata | 先攻战斗态：`{v:1,phase,round,surprise,activeId,updatedAt,migratedAt?}` |
| `com.4enext-owlbear/initiative` | room/scene metadata | 旧整份先攻名单（仅迁移前只读回退 / 迁移源；新代码不再写） |
| `.../in-init` | token metadata | 「已在先攻」布尔镜像（右键菜单互斥用；GM 写全桌、玩家写自己） |
| `.../init-preset` | token metadata | 血条窗「先攻」预设（= 先攻加值） |
| `.../init-bonus` | token metadata | v3.0 独立先攻加值缓存 `{v:1,bonus,cardId,updatedAt}`；移出/解绑后重新加入用它兜底 |
| `.../marks` | room metadata（满则 scene） | v3.0 的旧状态配置（**v3.1 起不再读取 / 不再写入**；可留作历史，不影响固定 12 状态） |
| `.../mark` | CURVE / TEXT item metadata | v3.1 状态项 `{v:2,kind:"box"|"text",tokenId,labelId,name,color,size,updatedAt}`；同一状态 = 一个同色 CURVE 圆角框 + 一个 TEXT，均 `attachedTo` token。旧 v1 TEXT 仍可识别，sync 时自动补框并升 v2 |
| `.../portal` 等 | token / scene metadata | 传送门 |
| `4enext/dice-history/<roomId>` | localStorage | 骰子记录（≤100 条，按房间隔离）；旧房间 `com.4enext-owlbear/rolls` 只作迁移残留 |
| `4enext/init-backup/<roomId>` | localStorage | 旧先攻名单迁移前备份 |

先攻页面/后台各有一份读写（`assets/initiative.js` 与 `background.core.js` 的 `initRead/initWrite`）：**按差异写**——只 `updateItems` 真正变化的 token，移出时删/还原条目，战斗态只在 phase/round/surprise/activeId 变化时写 scene。修改任一边时注意两边字段、键名、上限（40 条）一致。

## 房间数据为什么必须精简（v1.7.15，16 kB 上限）

Owlbear 的 room metadata 有 **16KB 上限**，而 `setMetadata` 是**合并写**：合并后整份文档超限，这次写入直接被拒（不是只拒一个键）。早期把整份角色卡 JSON 塞进 `cards` 后，单卡 4~50KB，一旦超限，之后**加入先攻 / 改加值 / 回合推进 / 骰子历史 / 资源标记全部写不进**且界面像「点了没反应」。

现在的规则：

1. 房间只放**精简名单**（`assets/cards-core.js` 的 `packCard` 只保留渲染/推导真正读到的字段；新增字段必须同时改 `packCard` + `unpackCard`，`dev/test-cards.mjs` 会逐字段对比）；完整卡放当前场景隐藏 item；还写不进才降级本机 localStorage。
2. 写房间一定走预算：页面用 `common.js` 的 `writeRoomKey`，后台用 `roomWriteGuarded`；超过 `ROOM_MAX_BYTES`（14KB）不写并弹 `ROOM_FULL_MESSAGE`（错误提示，非静默）。
3. 骰子历史不再写房间（v1.9.2 起本机保存 + 广播，最多 100 条）；先攻名单也不再占房间整份（v2.5 起 per-token + scene combat）。
4. 设置页「数据与权限」可看用量并清理（骰子历史 / 角色卡 / 本机设置）。

## 透明浮层与点击

- 需要点击/输入/拖动的浮层一律用 **`OBR.popover.open`**；**`modal + disablePointerEvents` 会连整层输入都吃掉**，只能用于纯展示（投骰动画）。教训：modal + disablePointerEvents 不能用于需要交互的浮层。真机上受 OBR 限制，外壳为半透明卡片（`.strip.shell-card`）——可用性优先于完全透明。
- 先攻条背景为什么这么写（v1.7.14）：`initiative.html` 在 `<head>` 用内联脚本把 `background:transparent!important` 写进 `html/body` 的 **style 属性**（inline `!important` 高于任何选择器 `!important`），配 `<meta name="darkreader-lock">` 和 `:root` 透明规则；popover 参数照 Full Suite：`POSITION` + `hidePaper:true` + `disableClickAway:true`。只有控制行 `.strip-ctl` 与卡片 `.initiative-item` 有底色。**不要改回 modal**。
- 速览窗点击回归（v1.7.13）：速览页的 `[data-act]` 点击走 `document` 捕获阶段事件委托；所有容器/按钮显式 `pointer-events:auto` 兜底，样式表里不给速览容器链写 `none`。

## 速览 / 血条 / 骰子要点

- 速览双模式：选择 token 自动弹紧凑（400px）；右键「速览」开完整（660px）；同一 popover，页面自动测高并广播 `CH_INFO_SIZE`，后台记住 `infoGeom`。模式不匹配时后台关掉重开；加载失败不自动关窗（15s 只 WARNING）。
- 速览掩码：非 GM 看**别人** locked/hide 的 token → HP 与四防显示 `?`（条仍按比例）；看自己创建的 token 不掩码；GM 全见。`hp.hide` 永远掩码（除非 GM）。
- 速览数值来源：`deriveGlance(char, rules, live)`；卡数据用 `getCardsInfo` 读（房间 → 场景 → 本机合并）；`data/rules.js` 是 4E NEXT 规则快照（由 `dev/gen-rules.mjs` 生成）；索引 `data/card-index.js` 懒加载，失败只缺动作标签。
- 血条：`scene.local` 自绘（不写场景）；token 上环形血条 + 四角四防；`hp-edit` 窗自动保存；`hp.locked` 默认 true（非 GM 只读/掩码），可编辑者为 GM 或 token 创建者（未锁定时）。
- 骰子：纯函数在 `assets/dice-core.js`（可 Node 直测）；`dice-page.js` 投掷后广播 `CH_ROLL`（写入各端本机历史）+ 开 `effect.html` 动画；重击是 4E 口径「伤害骰取满」；先攻掷骰也广播 `CH_DICE_ROLL`/`CH_ROLL`。

## 测试与开发流程（2026-12 起）

- 工作区仓库（`D:\deepseek\4eNEXT to Owlbear`）用便携 git 做本地留痕：`D:\deepseek\tools\git\cmd\git.exe`（不在 PATH，用全路径）；默认不 push，发布仍走 `tools/push-github.mjs`。
- 新功能/重构按 **superpowers** 流程：Brainstorm（一次一个问题）→ 设计文档 → 任务计划 → 子 Agent TDD（先失败测试再实现）→ spec/质量评审 → 收尾。简单 bug 按 `diagnosing-bugs` 的系统化调试先复现取证再修。
- 真机验证用内置浏览器插件（`dsh_browser_*`）操作 Owlbear 房间；遇到 Cloudflare 验证交用户 takeover。玩家端/多端权限由用户配合测试。
- 文档分工：本仓库 `README.md` 面向使用者（简洁、按功能组织，更新历史只写进 `CHANGELOG.md`）；`docs/NOTES.md` 面向维护者；工作区 `docs/` 放交接/计划/协作规范。
- 测试夹具（`dev/fixtures/`）不进仓库，`dev/selftest.mjs` 在无夹具时用 `samples/sample-card.json` 兜底；0.4.4 回归样例 `fitz-0.4.4-export.json` 仅在本地存在时跑。

## 历史文档去哪了

- 旧版 `docs/_briefs/*`、`ui-tweaks-v121.md`、`hp-bar-and-tracking.md`、`owlbear-debug.md` 属 v1.x 时期的开发记录，已移到工作区 `archive/2026-11-dev-snapshots/`，不再随仓库发布；需要查旧细节看 `CHANGELOG.md` 或归档。
- `docs/COMPARE-FULL-SUITE.md` 保留为用户要求的 Full Suite 对比记录；其主体写于 v1.8.0，之后的变化（骰子历史本机化、先攻 per-token、血条样式等）以本文件和 `CHANGELOG.md` 为准。
