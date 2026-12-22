// 生成 0.5 回归夹具：
//   · dev/fixtures/fitz-0.5.0-export.json —— 本机 4E NEXT 0.5 存档里「费兹 Fitz」的真实导出（只清掉立绘，fixtures 不进 git）
//   · samples/sample-0.5-card.json        —— 从 samples/sample-card.json 脱敏合成的 0.5 字段样例（给 CI / 无夹具时用）
//
// 用法：node dev/make-sample-05.mjs（真实夹具读不到存档就跳过；sample-0.5 总会重写）
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, "..");
const STORE = process.env.FOUR_E_STORAGE || path.join(os.homedir(), "AppData/Roaming/4enext-desktop/storage.json");

function buildExport(char, exportedAt) {
  return {
    app: "4enext",
    format: 1,
    mode: "standard",
    exportedAt: exportedAt,
    pages: {
      character: char,
      reserve: { spellbook: char.spellbook || [], backpack: char.backpack || [] },
      overview: {},
      background: char.creation || {}
    }
  };
}

/* ---- 1) 真实 0.5 夹具（仅本机；fixtures 被 .gitignore 排除）---- */
if (fs.existsSync(STORE)) {
  const raw = JSON.parse(fs.readFileSync(STORE, "utf8"));
  const cards = JSON.parse(raw["4enext.cards.v1"]);
  const card = cards.find(function (c) {
    return c && (c.name === "费兹 Fitz" || /^费兹(\s|$)/.test(String(c.name || "")));
  });
  if (card && card.char) {
    const char = JSON.parse(JSON.stringify(card.char));
    /* 立绘 base64 又大又私人：old 0.4.4 夹具也清成 null。 */
    char.portraitOriginal = null;
    char.portraitCropped = null;
    const out = path.join(ROOT, "dev", "fixtures", "fitz-0.5.0-export.json");
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const save = buildExport(char, new Date(card.updatedAt || Date.now()).toISOString());
    fs.writeFileSync(out, JSON.stringify(save, null, 2) + "\n", "utf8");
    console.log("wrote", out, (fs.statSync(out).size / 1024).toFixed(1) + " KB", "|", char.name, "Lv" + char.level);
  } else {
    console.log("skip：storage.json 里没有「费兹 Fitz」");
  }
} else {
  console.log("skip：读不到 " + STORE);
}

/* ---- 2) 脱敏样例：在现有 sample-card 上补 0.5 字段与数值样例 ---- */
{
  const samplePath = path.join(ROOT, "samples", "sample-card.json");
  const save = JSON.parse(fs.readFileSync(samplePath, "utf8"));
  const char = save.pages && save.pages.character ? save.pages.character : save.character;
  if (!char) throw new Error("samples/sample-card.json 里没有 character");
  save.mode = "standard";
  save.exportedAt = "2026-12-22T00:00:00.000Z";
  char.resistances = [{ type: "火焰", value: 5 }];
  char.saveBonuses = [{ label: "毒素", value: 5 }, { label: "恐惧", value: -2 }];
  char.glanceNotes = ["备注一"];
  char.weaponDieSteps = { 0: 2 };
  char.hybridDefenseChoices = { "职": "fort" };
  char.extraSlotEnhance = { "other:0": 2 };
  char.subraceId = "例";
  char.raceChoices = { "选": "选项" };
  char.raceElementalSoul = "魂";
  if (char.combatMods && char.combatMods.damages && char.combatMods.damages[0]) char.combatMods.damages[0].dieUp = 1;
  const out = path.join(ROOT, "samples", "sample-0.5-card.json");
  fs.writeFileSync(out, JSON.stringify(save, null, 2) + "\n", "utf8");
  console.log("wrote", out, (fs.statSync(out).size / 1024).toFixed(1) + " KB");
}
