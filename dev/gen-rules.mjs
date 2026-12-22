// 生成 data/rules.js：把 4E NEXT 的规则数据裁剪成插件离线可用的紧凑索引。
//
// 这个脚本只是「开发时跑一次」的工具，插件运行完全不需要它（产物已提交在 data/ 里）。
// 输入（v3.0.0 起支持 4E NEXT 0.5 的分离目录）：
//   · 数据：--data <dir> 或环境变量 FOUR_E_DATA → 含 categories/{class,race,equipment}.json 的目录
//     （例如 4E-Patch/work/out050-full/renderer/data；也接受 categories 目录本身）
//   · 源码：--src <dir> 或环境变量 FOUR_E_SRC → 含 web/src/lib/baseitems-data.ts 与 baseitems.ts 的源码根
//     （例如 4E-Patch/work/diff-050/src-050）
//   旧的 FOUR_E_SRC=../archive/4E-NEXT-main（out/categories + web/src/lib）仍可用。
// 输出：data/rules.js（ESM，直接 import，无需 fetch、无需构建）
//
// 用法：node dev/gen-rules.mjs [--data <dir>] [--src <dir>] [--out <file>] [--check]
//   node dev/sync-rules.mjs 是同一入口的同步封装（带 counts / diff 摘要）。
//   --check 只比对 data/rules.js 是否与源一致（不一致 exit 1，不写文件）；默认写之前先备份旧 rules。
// 幂等：generatedAt 取 categories 的 manifest.generatedAt（没有就沿用旧文件），重复执行字节相同。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, "..");
const DEFAULT_OUT = path.join(ROOT, "data", "rules.js");
const LEGACY_SRC = path.resolve(ROOT, "../archive/4E-NEXT-main");

// ---- 参数 / 数据源定位 ----
export function parseRulesArgs(argv) {
  const opts = { data: "", src: "", out: "", check: false, backup: "", noBackup: false, quiet: false };
  for (let i = 0; i < argv.length; i++) {
    const a = String(argv[i] || "");
    let key = a;
    let val = null;
    const eq = a.indexOf("=");
    if (a.startsWith("--") && eq > 0) { key = a.slice(0, eq); val = a.slice(eq + 1); }
    if (key === "--data" || key === "--src" || key === "--out") {
      if (val == null) val = argv[++i] || "";
      opts[key.slice(2)] = val;
    } else if (key === "--backup") {
      if (val == null && argv[i + 1] && !String(argv[i + 1]).startsWith("--")) val = argv[++i];
      opts.backup = val || "";
    } else if (key === "--no-backup") opts.noBackup = true;
    else if (key === "--check") opts.check = true;
    else if (key === "--quiet") opts.quiet = true;
    else if (key === "--help" || key === "-h") opts.help = true;
    else if (a) throw new Error("不认识的参数：" + a + "（可用 --data/--src/--out/--check/--backup/--help）");
  }
  return opts;
}

function dataCandidates(dir) {
  return [
    dir,
    path.join(dir, "categories"),
    path.join(dir, "data", "categories"),
    path.join(dir, "renderer", "data", "categories"),
    path.join(dir, "renderer", "data"),
    path.join(dir, "out", "categories"),
    path.join(dir, "out"),
  ];
}

/** 找 categories 目录（class/race/equipment 三个 JSON 都在才算）。 */
export function locateDataDir(options = {}) {
  const inputs = [options.data, process.env.FOUR_E_DATA, LEGACY_SRC].filter(Boolean);
  for (const raw of inputs) {
    const base = path.resolve(String(raw));
    for (const c of dataCandidates(base)) {
      if (["class", "race", "equipment"].every(function (n) { return fs.existsSync(path.join(c, n + ".json")); })) return c;
    }
  }
  throw new Error("找不到规则分类数据：需要 categories/{class,race,equipment}.json。用 --data 或 FOUR_E_DATA 指向 4E NEXT 的 data 目录（例如 .../renderer/data）。");
}

function findFileDeep(dir, fileName, maxDepth = 6) {
  let level = [dir];
  for (let d = 0; d <= maxDepth && level.length; d++) {
    const next = [];
    for (const cur of level) {
      let entries;
      try { entries = fs.readdirSync(cur, { withFileTypes: true }); } catch (e) { continue; }
      for (const e of entries) {
        if (e.isFile() && e.name === fileName) return path.join(cur, fileName);
        if (e.isDirectory() && !/^(node_modules|\.git|dist|archive)$/.test(e.name)) next.push(path.join(cur, e.name));
      }
    }
    level = next;
  }
  return "";
}

/** 找 baseitems-data.ts 与 baseitems.ts（0.5 源码根是 .../src-050，里面是 web/src/lib/…）。 */
export function locateSrcFiles(options = {}) {
  const inputs = [options.src, process.env.FOUR_E_SRC, LEGACY_SRC].filter(Boolean);
  for (const raw of inputs) {
    const base = path.resolve(String(raw));
    if (!fs.existsSync(base)) continue;
    for (const dir of [
      path.join(base, "web", "src", "lib"),
      path.join(base, "src", "lib"),
      path.join(base, "lib"),
      base,
    ]) {
      const dataFile = path.join(dir, "baseitems-data.ts");
      const srcFile = path.join(dir, "baseitems.ts");
      if (fs.existsSync(dataFile) && fs.existsSync(srcFile)) return { dataFile: dataFile, srcFile: srcFile };
    }
    const found = findFileDeep(base, "baseitems-data.ts");
    if (found) {
      const dir = path.dirname(found);
      const srcFile = path.join(dir, "baseitems.ts");
      if (fs.existsSync(srcFile)) return { dataFile: found, srcFile: srcFile };
    }
  }
  throw new Error("找不到基础物品源码：需要 web/src/lib/baseitems-data.ts 与 baseitems.ts。用 --src 或 FOUR_E_SRC 指向 4E NEXT 源码根（例如 .../src-050）。");
}

function versionNear(startDir) {
  let dir = path.resolve(startDir);
  for (let i = 0; i < 8; i++) {
    const p = path.join(dir, "package.json");
    try {
      if (fs.existsSync(p)) {
        const j = JSON.parse(fs.readFileSync(p, "utf8"));
        if (j && /^4enext/i.test(String(j.name || "")) && typeof j.version === "string" && j.version) return j.version;
      }
    } catch (e) { /* 坏 package.json：继续往上找 */ }
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return "";
}

// ---- 与 4E NEXT 相同的解析口径（web/src/sheet/character.ts）----
const num = (text, re) => {
  const m = text.match(re);
  return m ? parseFloat(m[1]) : 0;
};
function parseClassStats(text) {
  const out = {
    baseHp: num(text, /起始HP：[^0-9]*(\d+(?:\.\d+)?)/),
    hpPerLevel: num(text, /每级增加HP：[^0-9]*(\d+(?:\.\d+)?)/),
    surges: num(text, /每日回复力：[^0-9]*(\d+(?:\.\d+)?)/),
    fort: 0, ref: 0, will: 0
  };
  /* v2.5.8：只认「防御加值：+N强韧/反射/意志」，不要把正文里其它 +N 误当职业防御。
   * 选择型（+1强韧或意志）：固定三防列保持 0 —— 选择的加值见 parseClassDefenseChoice（第 11 列）。 */
  const line = /防御加值[：:]\s*''?\s*\+(\d+)\s*([^\n''"]+)/.exec(text);
  if (!line) return out;
  const n = parseInt(line[1], 10);
  const clause = line[2];
  if (/或/.test(clause)) return out;
  for (const [k, zh] of [["fort", "强韧"], ["ref", "反射"], ["will", "意志"]]) {
    if (clause.indexOf(zh) >= 0) out[k] = n;
  }
  return out;
}
/** v3.0.0（0.5）：选择型防御（+1强韧或意志 → "1:fort|will"，选项顺序 = 0.5 的缺省优先顺序）。
 * 与 0.5 parseClassDefenseSpec 同口径：整行同值 + 含「或」。固定三防列仍由 parseClassStats 保持 0。 */
function parseClassDefenseChoice(text) {
  const raw = /防御加值[：:]\s*''?([^\n]*)/.exec(text);
  if (!raw) return "";
  const line = raw[1].replace(/''/g, "").trim();
  if (line.indexOf("或") < 0) return "";
  const pluses = [...line.matchAll(/\+(\d+)\s*(强韧|反射|意志)/g)];
  if (new Set(pluses.map(function (m) { return m[1]; })).size > 1) return "";
  const options = [];
  for (const m of line.matchAll(/强韧|反射|意志/g)) {
    const key = m[0] === "强韧" ? "fort" : m[0] === "反射" ? "ref" : "will";
    if (options.indexOf(key) < 0) options.push(key);
  }
  if (!options.length) return "";
  const value = pluses[0] ? parseInt(pluses[0][1], 10) : 1;
  return value + ":" + options.join("|");
}
function parseBuiltinTrainedSkills(text) {
  const m = text.match(/受训技能：([^。\n]*)/);
  if (!m) return [];
  return m[1].replace(/''/g, "").split(/[、，，,]/).map((s) => s.trim()).filter(Boolean);
}
function parseRaceDefenses(text) {
  const out = {};
  /* v2.5.8：人类写作「人类防御奖励：你在强韧、反射和意志上获得+1种族加值」，需合并解析。 */
  const all = /(?:防御奖励|防御加值)[：:]?[^\n]{0,20}?你在([^\n。]{0,40}?)上获得\s*\+?(\d+)\s*种族加值/.exec(text);
  if (all) {
    const n = parseInt(all[2], 10);
    for (const [k, zh] of [["fort", "强韧"], ["ref", "反射"], ["will", "意志"]]) {
      if (all[1].indexOf(zh) >= 0) out[k] = n;
    }
    if (Object.keys(out).length) return out;
  }
  for (const [k, zh] of [["fort", "强韧"], ["ref", "反射"], ["will", "意志"]]) {
    const m = text.match(new RegExp("你在" + zh + "上获得\\+?(\\d+)种族加值"));
    if (m) out[k] = parseInt(m[1], 10);
  }
  return out;
}
function extractProficiencyTokens(value) {
  const v = value
    .replace(/^(你)?获得/, "")
    .replace(/的擅长\s*$/, "")
    .replace(/^所有/, "")
    .replace(/武器$/, "")
    .replace(/简易和军用/g, "简易，军用")
    .replace(/军用和优异/g, "军用，优异")
    .trim();
  return v.split(/[，,、和及与]+/).map((s) => s.trim()).filter(Boolean);
}
function weaponProfTokens(text) {
  const out = [];
  for (const m of text.matchAll(/^''?[\u4e00-\u9fff]*武器擅长[：:]\s*''?([^\n]+)/gm)) {
    const val = m[1].trim();
    if (!/[\u4e00-\u9fff]/.test(val)) continue;
    for (const t of extractProficiencyTokens(val)) if (t && !out.includes(t)) out.push(t);
  }
  return out;
}
function implementGroups(text) {
  const m = text.match(/^''?法器[：:]\s*''?([^\n]+)/m);
  if (!m) return [];
  return m[1].split(/[，,、和及与]+/).map((s) => s.trim()).filter(Boolean);
}

// ---- 基础物品：从 TS 源码里取出数据数组（数组本身是纯 JS 字面量）----
function evalArrayAfter(src, marker) {
  const start = src.indexOf(marker);
  if (start < 0) throw new Error("找不到标记：" + marker);
  // 跳过类型注解里的 []（如 `BASE_WEAPONS: BaseWeapon[] = [`）
  const eq = src.indexOf("=", start);
  const open = src.indexOf("[", eq < 0 ? start : eq);
  let depth = 0, i = open;
  for (; i < src.length; i++) {
    if (src[i] === "[") depth++;
    else if (src[i] === "]") { depth--; if (depth === 0) break; }
  }
  const literal = src.slice(open, i + 1);
  return new Function("return (" + literal + ");")();
}

const ABILITY_ZH = { 力量: "str", 体质: "con", 敏捷: "dex", 智力: "int", 感知: "wis", 魅力: "cha" };

// ---- 武器擅长白名单（同 web/src/sheet/proficiency.ts）----
const FEAT_PROFICIENCY = {
  "矮人武器特训": ["斧", "锤"],
  "牛头人武器才能": ["战斧", "手斧", "战锤", "飞锤"],
  "侏儒武器训练": ["简易锤", "军用锤", "简易镐", "军用镐"],
  "索离诺尔标志": ["军用锤", "军用斧", "军用镐"],
  "雅灵士兵": ["矛"],
  "收割者之镰": ["镰刀", "巨镰"],
  "月弓潜行者": ["短弓"],
  "致力月弓": ["短弓"],
  "长鞭训练": ["长鞭"],
  "塔兰塔武器特训": ["塔兰塔回旋镖", "塔兰塔长镰", "塔兰塔弯刀"],
  "图拉斯武器特训": ["寇派斯弯刀", "多头鞭", "镰刀", "巨镰", "弯刀", "弯刃大刀"],
  "瓦伦纳武器特训": ["弯刀", "双头弯刀", "弯刃大刀"],
  "瓦伦纳骑手训练": ["简易矛", "军用矛"],
  "希恩德瑞克武器特训": ["卓尔长刀", "希恩德瑞克回旋镖"],
  "螳螂人武器大师": ["双头尖矛", "三刃镖"],
  "水沫聚合战士": ["捕网"],
  "偷袭之杖": ["木棍"],
  "小刀精通": ["反曲刀", "拳匕"],
  "天国戟兵": ["长柄刀", "长戟"],
};

function enhanceTargetOf(text) {
  const clean = String(text || "")
    .replace(/<<[^>]*>>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, " ")
    .replace(/\s+/g, " ");
  const m = clean.match(/增强\s*[：:]\s*(.{0,20}?)(?=\s*(?:特性|威能|重击|特效|辅助威能|攻击威能|辅助|诅咒|$))/);
  return m ? m[1].trim().replace(/[。，、；;]+$/, "") : "";
}

/** 读旧 data/rules.js 里的 RULES 对象（解析失败返回 null，不影响生成）。 */
export function parseRulesText(text) {
  try {
    const m = /export const RULES = ([\s\S]*?);\s*export default RULES;/.exec(String(text || ""));
    if (!m) return null;
    return JSON.parse(m[1]);
  } catch (e) {
    return null;
  }
}

export function ruleCounts(rules) {
  if (!rules) return {};
  return {
    classes: Object.keys(rules.classes || {}).length,
    races: Object.keys(rules.races || {}).length,
    weapons: (rules.weapons || []).length,
    armors: (rules.armors || []).length,
    shields: (rules.shields || []).length,
    implements: (rules.implements || []).length,
    equips: Object.keys(rules.equips || {}).length,
    featProf: Object.keys(rules.featProf || {}).length,
  };
}

function mapDiff(a, b) {
  a = a || {};
  b = b || {};
  const added = [], removed = [], changed = [];
  for (const k of Object.keys(b)) if (!(k in a)) added.push(k);
  for (const k of Object.keys(a)) if (!(k in b)) removed.push(k);
  for (const k of Object.keys(b)) if (k in a && JSON.stringify(a[k]) !== JSON.stringify(b[k])) changed.push(k);
  return { added, removed, changed };
}
function arrDiff(a, b) {
  a = a || [];
  b = b || [];
  const n = Math.max(a.length, b.length);
  const changed = [];
  for (let i = 0; i < n; i++) if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) changed.push(i);
  return { before: a.length, after: b.length, changed: changed.length };
}

/** counts 之外的分区 diff 摘要（按 key 的 map 给名字，数组只给变更数量）。 */
export function diffRules(oldRules, newRules) {
  if (!oldRules || !newRules) return null;
  return {
    classes: mapDiff(oldRules.classes, newRules.classes),
    races: mapDiff(oldRules.races, newRules.races),
    equips: mapDiff(oldRules.equips, newRules.equips),
    featProf: mapDiff(oldRules.featProf, newRules.featProf),
    weapons: arrDiff(oldRules.weapons, newRules.weapons),
    armors: arrDiff(oldRules.armors, newRules.armors),
    shields: arrDiff(oldRules.shields, newRules.shields),
    implements: arrDiff(oldRules.implements, newRules.implements),
  };
}

/** 把 diff 压成几行人能看懂的摘要（不打印整张表）。 */
export function formatDiffSummary(diff, maxNames = 8) {
  if (!diff) return "（没有可对比的旧 data/rules.js）";
  const lines = [];
  for (const key of ["classes", "races", "equips", "featProf"]) {
    const d = diff[key];
    const total = d.changed.length + d.added.length + d.removed.length;
    if (!total) continue;
    const names = d.changed.concat(d.added, d.removed).slice(0, maxNames);
    lines.push("  " + key + ": 变更 " + d.changed.length + " / 新增 " + d.added.length + " / 删除 " + d.removed.length +
      (names.length ? " → " + names.join("、") + (total > names.length ? " …" : "") : ""));
  }
  for (const key of ["weapons", "armors", "shields", "implements"]) {
    const d = diff[key];
    if (d.before !== d.after || d.changed) lines.push("  " + key + ": " + d.before + " → " + d.after + "，变更 " + d.changed + " 项");
  }
  return lines.length ? lines.join("\n") : "  （无字段级差异）";
}

const pickWeapon = (w) => ({ n: w.name, p: w.prof, d: w.dice, c: w.category, g: w.group, r: w.range || "" });
const pickArmor = (a) => ({ n: a.name, ac: a.ac, c: a.category, k: a.check, s: a.speed, x: a.special || "" });

/** 核心生成：读出 0.5 数据/源码，返回 body（可直接写盘）、rules 与 counts。 */
export function buildRules(options = {}) {
  const catsDir = locateDataDir(options);
  const srcFiles = locateSrcFiles(options);
  const outPath = options.out ? path.resolve(options.out) : DEFAULT_OUT;
  const prevText = fs.existsSync(outPath) ? fs.readFileSync(outPath, "utf8") : "";
  const prevRules = parseRulesText(prevText);

  const baseDataSrc = fs.readFileSync(srcFiles.dataFile, "utf8");
  const baseSrc = fs.readFileSync(srcFiles.srcFile, "utf8");
  const BASE_WEAPONS = evalArrayAfter(baseDataSrc, "BASE_WEAPONS");
  const BASE_ARMORS = evalArrayAfter(baseDataSrc, "BASE_ARMORS");
  const BASE_SHIELDS = evalArrayAfter(baseSrc, "BASE_SHIELDS");
  const BASE_IMPLEMENTS = evalArrayAfter(baseSrc, "BASE_IMPLEMENTS");

  // ---- 类别 / 种族 / 装备 ----
  const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
  const classes = readJson(path.join(catsDir, "class.json"));
  const races = readJson(path.join(catsDir, "race.json"));
  const equipment = readJson(path.join(catsDir, "equipment.json"));
  if (!Array.isArray(classes) || !classes.length || !Array.isArray(races) || !races.length) {
    throw new Error("categories 数据不完整（class / race 为空）");
  }

  const classMap = {};
  for (const c of classes) {
    const s = parseClassStats(c.sourceText || "");
    classMap[c.id] = [
      s.baseHp, s.hpPerLevel, s.surges, s.fort, s.ref, s.will,
      /^!!\s*技能巧手 Skill Versatility/m.test(c.sourceText || "") ? 1 : 0,
      parseBuiltinTrainedSkills(c.sourceText || "").join("|"),
      weaponProfTokens(c.sourceText || "").join("|"),
      implementGroups(c.sourceText || "").join("|"),
      // v3.0.0（0.5）：选择型防御加值存在第 11 列（0.4.x 旧 rules 没有这一列 → 读作无选择型）
      parseClassDefenseChoice(c.sourceText || ""),
    ];
  }

  const raceMap = {};
  for (const r of races) {
    const d = parseRaceDefenses(r.sourceText || "");
    const one = ABILITY_ZH[String(r.abilityOne || "").trim()] || "";
    const two = String(r.abilityTwo || "").split("或").map((s) => ABILITY_ZH[s.trim()] || "").filter(Boolean);
    raceMap[r.id] = [
      one, two.join("|"), r.size || "", r.speed || "", r.vision || "",
      d.fort || 0, d.ref || 0, d.will || 0,
      weaponProfTokens(r.sourceText || "").join("|"),
      implementGroups(r.sourceText || "").join("|"),
    ];
  }

  // ---- 装备：id -> [等级列表, 增强指向]（增强指向用于防御增强加值，与 defense.ts 同口径）----
  const equipMap = {};
  for (const e of equipment) {
    if (!e.id) continue;
    const lv = String(e.itemLevel || e.fields?.["item-level"] || "").trim();
    if (!lv) continue;
    const target = enhanceTargetOf(e.details || e.fields?.details || "");
    equipMap[e.id] = target ? [lv, target] : [lv];
  }

  const version = versionNear(path.dirname(srcFiles.dataFile)) || versionNear(path.dirname(catsDir)) ||
    versionNear(path.dirname(path.dirname(path.dirname(path.dirname(catsDir))))) || "";
  let generatedAt = "";
  try {
    const mf = JSON.parse(fs.readFileSync(path.join(path.dirname(catsDir), "manifest.json"), "utf8"));
    if (mf && typeof mf.generatedAt === "string") generatedAt = mf.generatedAt;
  } catch (e) { /* 没有 manifest 就沿用旧的 generatedAt */ }
  if (!generatedAt && prevRules && typeof prevRules.generatedAt === "string") generatedAt = prevRules.generatedAt;

  const source = (version ? "4E NEXT " + version : "4E NEXT") + " (categories + web/src/lib/baseitems*.ts)";
  const out = {
    v: 1,
    generatedAt: generatedAt,
    source: source,
    sourceVersion: version,
    abilityZh: ABILITY_ZH,
    classes: classMap,
    races: raceMap,
    weapons: BASE_WEAPONS.map(pickWeapon),
    armors: BASE_ARMORS.map(pickArmor),
    shields: BASE_SHIELDS.map((s) => ({ n: s.name, ac: s.ac })),
    implements: BASE_IMPLEMENTS.map((i) => ({ n: i.name, c: i.category, p: i.price, s: i.superior ? 1 : 0 })),
    equips: equipMap,
    featProf: FEAT_PROFICIENCY,
  };

  const body = "// 自动生成，请勿手改：node dev/sync-rules.mjs（或 node dev/gen-rules.mjs）\n" +
    "// 数据来源：4E NEXT " + (version || "?") + " 的规则分类数据（class / race / equipment）与基础物品表\n" +
    "export const RULES = " + JSON.stringify(out) + ";\n" +
    "export default RULES;\n";
  return {
    outPath: outPath,
    body: body,
    rules: out,
    counts: ruleCounts(out),
    version: version,
    source: source,
    catsDir: catsDir,
    srcFiles: srcFiles,
    previousText: prevText,
    previousRules: prevRules,
  };
}

/** 默认备份路径：工作区 archive/rules-backup/rules-<当前插件版本>.js（archive 不进发布包/git）。 */
export function defaultBackupPath() {
  let v = "";
  try { v = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8")).version || ""; } catch (e) { /* */ }
  return path.resolve(ROOT, "../../archive/rules-backup/rules-" + (v || "old") + ".js");
}

/** 共用 CLI：gen-rules.mjs / sync-rules.mjs 都走这里。返回值 = 进程退出码。 */
export function runRulesCli(argv, log) {
  const say = log || console.log;
  const opts = parseRulesArgs(argv);
  if (opts.help) {
    say("用法：node dev/sync-rules.mjs [--data <4E-NEXT data 目录>] [--src <4E-NEXT 源码根>] [--check] [--backup <路径>] [--out <文件>]");
    return 0;
  }
  const built = buildRules(opts);
  const oldText = built.previousText;
  const diff = diffRules(built.previousRules, built.rules);
  const counts = built.counts;
  say("counts: " + JSON.stringify(counts));
  say("source: " + built.source + (built.version ? "（版本 " + built.version + "）" : ""));
  say("diff:\n" + formatDiffSummary(diff));
  const same = oldText === built.body;
  if (opts.check) {
    if (same) { say("check: data/rules.js 已是最新（无需改动）"); return 0; }
    say("check: data/rules.js 与数据源不一致（重新运行 node dev/sync-rules.mjs 可更新）");
    return 1;
  }
  if (same) {
    say("无变化：data/rules.js 已是该数据源的生成结果（幂等）");
    return 0;
  }
  if (oldText && !opts.noBackup) {
    const bak = opts.backup ? path.resolve(opts.backup) : defaultBackupPath();
    try {
      fs.mkdirSync(path.dirname(bak), { recursive: true });
      fs.writeFileSync(bak, oldText, "utf8");
      say("备份旧 rules → " + bak);
    } catch (e) {
      say("备份旧 rules 失败（不阻断生成）：" + (e && e.message ? e.message : e));
    }
  }
  fs.mkdirSync(path.dirname(built.outPath), { recursive: true });
  fs.writeFileSync(built.outPath, built.body, "utf8");
  say("wrote " + built.outPath + " " + (fs.statSync(built.outPath).size / 1024).toFixed(1) + " KB");
  return 0;
}

function isMain() {
  try {
    return !!process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch (e) {
    return false;
  }
}
if (isMain()) {
  try {
    process.exitCode = runRulesCli(process.argv.slice(2));
  } catch (e) {
    console.error("[rules] " + (e && e.message ? e.message : e));
    process.exitCode = 1;
  }
}
