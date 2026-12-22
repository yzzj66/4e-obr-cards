// 3.0（任务 A/16）：规则数据同步入口 —— gen-rules.mjs 的一层封装。
//
// 从 4E NEXT 0.5 的数据 / 源码重新生成 data/rules.js：
//   · --data  0.5 的 data 目录（categories/{class,race,equipment}.json）
//             例：D:\deepseek\4E-Patch\work\out050-full\renderer\data
//   · --src   0.5 的源码根（web/src/lib/baseitems-data.ts + baseitems.ts）
//             例：D:\deepseek\4E-Patch\work\diff-050\src-050
//   · --check 只比对，不写文件（一致 exit 0，不一致 exit 1）
//   · --backup <路径> 覆盖默认备份位置（默认 archive/rules-backup/rules-<当前插件版本>.js）
//   · 也可用环境变量 FOUR_E_DATA / FOUR_E_SRC 代替 --data / --src。
//
// 幂等：generatedAt 取数据目录 manifest 的 generatedAt（不是当前时间），连续跑两次第二次「无变化」。
// 每次写盘前打印 counts 与 diff 摘要；旧 data/rules.js 先备份（archive 不进 git / 发布包）。
// 用法：node dev/sync-rules.mjs --data <dir> --src <dir> [--check] [--backup <file>]
import { runRulesCli } from "./gen-rules.mjs";

try {
  process.exitCode = runRulesCli(process.argv.slice(2));
} catch (e) {
  console.error("[rules] " + (e && e.message ? e.message : e));
  process.exitCode = 1;
}
