# 4eNEXT to Owlbear

把 **4E NEXT** 导出的角色卡带进 [Owlbear Rodeo](https://www.owlbear.rodeo/)：在枭熊里查看速览、绑定 token、追踪血量与资源、使用先攻条和骰子。

- 当前版本：**v2.5.8**
- 纯静态：HTML + 原生 JS + CSS，**不需要 npm、不需要构建、不需要服务器**
- 兼容 4E NEXT **0.4.1–0.4.4** 的导出 JSON（0.4.4 实卡速览数值已核对一致）；4E NEXT 0.5 适配在 3.0 计划中
- 更新历史见 [CHANGELOG.md](CHANGELOG.md)

## ⭐ 安装地址（复制这一行）

```
https://yzzj66.github.io/4e-obr-cards/manifest.json
```

**在 Owlbear Rodeo 里怎么加：**

1. 打开 `https://www.owlbear.rodeo/extensions`（或进入房间 → Extensions）
2. 点 **Add Extension**（+）→ 粘贴上面的地址 → 确认
3. 刷新房间：工具/右键菜单会出现本插件的入口

> 如果之前装过旧版本：先在扩展列表里 **REMOVE**，再重新 Add。
> Owlbear 会缓存 manifest，直接刷新不会换版本；也可以把地址写成
> `https://yzzj66.github.io/4e-obr-cards/manifest.json?v=<版本号>` 强制拿新版本。

## 功能一览

| 功能 | 说明 |
|---|---|
| **速览面板** | 选中已绑定角色卡的 token 自动弹出（紧凑模式 400px）；右键 token →「速览」打开完整模式（660px）。显示 HP / 临时生命 / 回复力 / 血怒 / 四防（AC·强韧·反射·意志）/ 六属性 / 技能 / 攻击与伤害 / 威能 / 装备 / 专长等，外观对齐 4E NEXT 速览页 |
| **角色卡导入与绑定** | 全屏幕板（工具栏「角色卡」）支持拖拽 / 选择 4E NEXT 导出的单角色 JSON 或全量备份、粘贴导入、管理卡片、导出 JSON；卡片可绑定到当前选中的 token，右键 token 也可绑定。同名卡重新导入会覆盖更新，已绑定的 token 不会丢 |
| **血条与血条编辑窗** | token 上绘制环形血条 + 四角四防 + AC 盾（4E 样式）；选中带血条的 token 可直接打开血条编辑窗改 HP / 临时生命 / 四防 / 先攻预设；右键可「添加血条组件」「移除血条组件」。GM 始终可改；玩家在共享数据开启时（token 未锁定）可改自己创建的 token |
| **先攻条** | 屏幕顶部先攻条（折叠/展开）：战斗准备 / 突袭 / 战斗开始 / 下一回合 / 结束战斗 / 一键清空；GM 可拖动排序、改加值、点卡片设为当前；右键 token「加入先攻 / 隐形加入先攻 / 移出先攻」；玩家可加入/移出自己创建的 token 并掷先攻；先攻掷骰会在全桌播放骰子动画并写入骰子记录 |
| **骰子与骰子记录** | 独立骰子窗口：d4–d100、表达式（`2d6+5`、`-1d6`、`adv()`、`dis()`、`max()`、`min()`、`reset()`、`burst()`、`repeat()`）、4E 战斗优势 +2、重击（4E 口径：伤害骰取满）、4E 预设（攻击/伤害/技能）；「本次结果」固定在窗口底部；投掷结果**团队共享**（全桌看到同一结果和骰子动画）；骰子记录窗口显示本机最近记录（每房间最多 100 条，默认 4 条、可展开） |
| **资源与临时状态追踪** | 速览里：威能 / 专长 / 装备点一下变「已用」再点恢复；行动点 / 里程碑 / 灵能点加减；短休 / 长休恢复对应标记；HP 受伤 / 治疗与临时生命；共享数据开关 |
| **传送门** | GM 用工具栏传送门工具在地图画传送门 / 目的地、右键编辑；玩家拖 token 进传送门可被传送到目的地（含落点选择） |
| **设置** | 设置窗口查看版本、数据与权限（房间数据占用、清理骰子历史、清空角色卡、重置本机设置等） |

## 快速上手

1. **GM 导入角色卡**：点工具栏「角色卡」图标 → 拖入 4E NEXT 导出的 JSON（或全量备份）→ 卡片出现在列表。
2. **绑定 token**：右键地图上的图片 token →「绑定 4E NEXT 角色卡」→ 选择卡片；或先选中 token 再在面板里一键绑定。
3. **看速览**：左键选中已绑定的 token，速览从小面板弹出；右键 token →「速览」看完整版。标题栏可拖动；「共享数据」开启后全桌可见精确数字，关闭时玩家只看到血量比例（自己创建的 token 不受此限制）。
4. **加血条**：命中/受伤直接在速览里改 HP，token 上会出现血条；或右键 token「添加血条组件」手动填 HP / 临时 / 四防 / 先攻。
5. **先攻**：右键 token「加入先攻」；GM 在顶部先攻条点「战斗准备」让大家掷先攻，再点「开始战斗」；轮到谁就点卡片或「下一回合」。玩家点自己先攻卡上的「结束」可请求结束回合（由 GM 客户端落笔）。

## 玩家能做什么

- 玩家可以：绑定 / 加入先攻 / 移出先攻**自己创建的 token**、掷自己的先攻、打开速览、在共享数据开启时编辑自己 token 的血条、使用骰子、使用传送门、查看先攻条。
- 只有 GM 可以：隐形加入先攻、修改先攻的回合/轮次/当前行动者（玩家结束回合是请求 GM 落笔）、清空先攻、导入/删除/清空角色卡总库、编辑别人的 token、编辑传送门。
- 玩法提示：「隐形加入先攻」只隐藏先攻条目，**不会**把 token 本身藏起来（4E 暗掷语义）。

## 数据存在哪（以及为什么）

Owlbear 的房间 metadata 只有 **16KB** 上限，所以本插件按体积和共享范围分层存数据：

| 数据 | 位置 |
|---|---|
| 角色卡 | 房间 metadata 放**精简名单**（全桌共享、用于绑定和速览）；当前场景的隐藏 item 放**完整卡**（字段不被裁剪、跟随场景）；两边都写不进时兜底到本机 localStorage |
| 先攻条目 | **每个 token 自己的 item metadata**（`com.4enext-owlbear/init`，含 d20、加值、合计、隐藏、所有者等） |
| 先攻战斗态 | 场景 metadata（阶段 / 轮次 / 突袭 / 当前 token） |
| 血量 / 血条 / 传送门 / 先攻预设 | token 的 item metadata |
| 骰子记录 | 本机 localStorage（按房间隔离，最多 100 条，不占房间数据） |

已知限制：

- **换场景后完整角色卡看不到**（房间只剩精简名单；绑定关系与速览主要数值仍可用）。需要完整字段时在当前场景重新导入一次。卡库跨场景同步是 3.0 的待办。
- 旧版本残留数据（如早期骰子历史键）可能占用房间空间，设置窗口可查看并清理。
- GitHub Pages 偶发网络丢包会让页面模块加载较慢；速览页等待超过 15 秒只提示不强制关窗，稍等或关掉重开即可。
- 0.4.5 已取消，4E NEXT 将直接发布 0.5；**0.5 的新字段（抗性 / 豁免记录等）与「状态挂载」功能都计划在 3.0 实现**。

## 故障排查

- **改了版本没生效**：Owlbear 缓存 manifest，请到 Extensions 里 **REMOVE** 旧扩展后重新 Add，回房间按 `Ctrl+Shift+R`。
- **速览 / 血条窗加载慢或空白**：先看 F12 控制台里 `[4enext]` 开头的日志；网络恢复后关闭窗口重开。如页面一直空白，多半是静态资源没加载成功，重开或检查网络/代理。
- **先攻条不见了**：点左侧工具栏的「先攻条」图标手动打开；点过 ✕ 只影响本次页面会话，刷新/重进房间会恢复自动打开。
- **先攻加值不对**：右键 token 重新绑定一次角色卡；或直接在先攻条顶部/卡片上改加值。移出再加入后加值变 0 是已知 bug，计划在 3.0 修复。
- **速览里显示 `?`**：说明你看的不是自己创建的 token，且对方没有开启「共享数据」（或 token 设了隐藏）；GM 始终可见。

## 开发与自测

本目录就是插件的全部文件（`manifest.json` 在根，资源在 `assets/`、`data/`、`vendor/`、`samples/`）。

```powershell
node dev\build-background.mjs   # 改过 assets/background.core.js 后必须重建 bundle
node dev\selftest.mjs           # 全套自测，必须 10/10、exit 0
node dev\serve-https.mjs        # 本地 HTTPS 预览（默认 https://localhost:8443）
```

发布由仓库外的工作区脚本完成：`package-plugin.ps1` 打包 `deploy` / `source` 两个 zip，`push-github.mjs` 通过 GitHub API 推送。发布后需核对线上 manifest 版本。

结构要点：

- `assets/background.core.js` → 构建为 `assets/background.bundle.js`（经典脚本）；页面脚本为 ES 模块；所有静态资源带 `?v=<版本>` 做缓存穿透。
- 版本号要同步：`manifest.json` / `manifest.relative.json`（含 `?v=`）、`assets/common.js` + `assets/background.core.js` 的 `PLUGIN_VERSION`、所有 HTML 引用、`README.md` 顶部；改完重建 bundle 并跑自测。
- 维护口径与常数位置见 [docs/NOTES.md](docs/NOTES.md)；与 Full Suite 的逐项比对见 [docs/COMPARE-FULL-SUITE.md](docs/COMPARE-FULL-SUITE.md)。
- `dev/fixtures/` 与 `dev/certs/` 含真实角色数据 / 本地证书，**不进仓库**（发布脚本已排除）。
- 自测不依赖浏览器（假 OBR / 假 DOM）；真机验证请用 Owlbear 房间 + 两个客户端（GM / 玩家）。

## 参考与致谢

- 参考实现（行为对齐，不拷贝代码）：[FullPeople/obr-suite](https://github.com/FullPeople/obr-suite)（先攻条、骰子、血条、角色卡等做法）
- 角色卡数据来源：[4E NEXT](https://github.com/NorthOpen/4E-NEXT)（导出 JSON 格式）
- 使用了 Owlbear Rodeo 官方 SDK（`vendor/obr-sdk.js`，已随包内嵌，离线可用）
- 3.0 计划中的「状态挂载」功能参考 [Marked! · Battle-System](https://extensions.owlbear.rodeo/marked) 的设计
