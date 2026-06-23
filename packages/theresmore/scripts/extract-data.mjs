/**
 * 从参考文件中提取静态配置数据为 JSON 文件
 *
 * 主要从 main.js（游戏本体）提取所有数据。
 * 对于无法在 main.js 中找到的数据（如 tech 混合在 Xe 数组中），
 * 回退到 helper.js（社区辅助脚本）。
 *
 * 用法: node scripts/extract-data.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REF_DIR = join(__dirname, '../reference');
const DATA_DIR = join(__dirname, '../src/data');

mkdirSync(DATA_DIR, { recursive: true });

// ============================================================
// 核心提取工具
// ============================================================

function loadLines(fileName) {
  const content = readFileSync(join(REF_DIR, fileName), 'utf8');
  return content.split('\n');
}

/**
 * 从指定行号（1-based）开始，提取完整的 JS 数组/对象字面量
 */
function extractLiteral(lines, startLine) {
  let lineIdx = startLine - 1;
  let line = lines[lineIdx];
  let startCharIdx = line.indexOf('[');
  if (startCharIdx === -1) startCharIdx = line.indexOf('{');
  if (startCharIdx === -1) throw new Error(`Line ${startLine}: 找不到 [ 或 {`);

  const openChar = line[startCharIdx];
  const closeChar = openChar === '[' ? ']' : '}';

  let depth = 0;
  let inString = false;
  let stringChar = '';
  let result = '';

  for (let i = lineIdx; i < lines.length; i++) {
    const currentLine = lines[i];
    const startJ = (i === lineIdx) ? startCharIdx : 0;

    for (let j = startJ; j < currentLine.length; j++) {
      const ch = currentLine[j];
      const prev = j > 0 ? currentLine[j - 1] : '';

      if (inString) {
        result += ch;
        if (ch === stringChar && prev !== '\\') {
          inString = false;
        }
        continue;
      }

      if (ch === '"' || ch === "'" || ch === '`') {
        inString = true;
        stringChar = ch;
        result += ch;
        continue;
      }

      if (ch === openChar) depth++;
      else if (ch === closeChar) depth--;

      result += ch;

      if (depth === 0) return result;
    }
    result += '\n';
  }
  throw new Error(`从第 ${startLine} 行开始提取，未找到匹配的 ${closeChar}`);
}

/**
 * 扫描 main.js，通过 content-based 匹配找到数据数组
 *
 * 遍历所有 `<varname> = [` 或 `const <varname> = [` 的行，
 * 检查首个 entry 的 id 字段是否匹配目标，匹配则返回行号
 *
 * @param {string[]} lines
 * @param {string} expectedFirstId - 数组中第一个 entry 的 id 值
 * @returns {number} 1-based 行号
 */
function findArrayByFirstId(lines, expectedFirstId) {
  for (let i = 0; i < lines.length; i++) {
    // 匹配 (const)? <name> = [
    const m = lines[i].match(/(?:const\s+)?(\w+)\s*=\s*\[/);
    if (!m) continue;

    // 跳过内联数组：He = ["army", "defense", ...] 等
    // 真正的数据数组 [ 后必然换行
    const afterBracket = lines[i].slice(lines[i].indexOf('[') + 1).trim();
    if (afterBracket) continue;

    // 找到后续第一个 id
    for (let j = i + 1; j < Math.min(i + 15, lines.length); j++) {
      const idMatch = lines[j].match(/id:\s*"([^"]+)"/);
      if (idMatch) {
        if (idMatch[1] === expectedFirstId) {
          console.log(`  匹配: 变量 ${m[1]} 行 ${i + 1}，首 id: ${idMatch[1]}`);
          return i + 1;
        }
        break;
      }
    }
  }
  throw new Error(`找不到首 id 为 ${expectedFirstId} 的数据数组`);
}

// ============================================================
// 解析与输出
// ============================================================

function jsLiteralToJson(raw) {
  let str = raw
    .replace(/,(\s*[}\]])/g, '$1')
    .replace(/(\{|,)\s*([a-zA-Z_$][a-zA-Z0-9_$]*)\s*:/g, '$1"$2":')
    .replace(/'([^']*)'/g, '"$1"')
    .replace(/!0/g, 'true')
    .replace(/!1/g, 'false')
    .replace(/\/\/.*$/gm, '');

  return str;
}

function parseLiteral(literal, _label) {
  const jsonStr = jsLiteralToJson(literal);
  try {
    return JSON.parse(jsonStr);
  } catch (e) {
    console.log(`  ⚠️ JSON.parse 失败 (${e.message.slice(0, 60)})，尝试 Function 方式...`);
    try {
      return new Function(`return ${literal}`)();
    } catch (e2) {
      try {
        return new Function(`return ${jsonStr}`)();
      } catch (e3) {
        throw new Error(`解析失败: ${e.message} / ${e2.message}`);
      }
    }
  }
}

function extractAndSaveById(lines, firstId, fileName, label) {
  console.log(`提取 ${label || fileName} (首 id: ${firstId})...`);
  const line = findArrayByFirstId(lines, firstId);
  const literal = extractLiteral(lines, line);
  console.log(`  字面量长度: ${literal.length} 字符`);

  const data = parseLiteral(literal, firstId);
  const outPath = join(DATA_DIR, fileName);
  writeFileSync(outPath, JSON.stringify(data, null, 2), 'utf8');
  const count = Array.isArray(data) ? data.length : Object.keys(data).length;
  console.log(`  ✅ 已保存: ${fileName} (${count} 项)`);
}

/** 从 helper.js 用 var 模式提取（回退方案） */
function extractFromHelper(varName, fileName) {
  console.log(`提取 ${varName} (来自 helper.js)...`);
  const helperLines = loadLines('helper.js');
  const pattern = new RegExp(`^\\s*var\\s+${varName}\\s*=\\s*[\\[{]`);
  for (let i = 0; i < helperLines.length; i++) {
    if (pattern.test(helperLines[i])) {
      const literal = extractLiteral(helperLines, i + 1);
      const data = parseLiteral(literal, varName);
      writeFileSync(join(DATA_DIR, fileName), JSON.stringify(data, null, 2), 'utf8');
      const count = Array.isArray(data) ? data.length : Object.keys(data).length;
      console.log(`  ✅ 已保存: ${fileName} (${count} 项，来源 helper.js)`);
      return;
    }
  }
  throw new Error(`helper.js 中找不到 var ${varName}`);
}

// ============================================================
// 主流程
// ============================================================

console.log('=== 从 main.js 提取静态配置数据 ===\n');

const mainLines = loadLines('main.js');

// --- 从 main.js 提取的数据 ---
// 通过 content-based 匹配找到每个数组

// 建筑数据 (Ne)
extractAndSaveById(mainLines, 'common_house', 'buildings.json', '建筑数据');

// 地点/敌人数据 (Ce)
extractAndSaveById(mainLines, 'ancient_burial_place', 'locations.json', '地点数据');

// 阵营数据 (qe)
extractAndSaveById(mainLines, 'nightdale_protectorate', 'factions.json', '阵营数据');

// 法术/祈祷数据 (Ve)
extractAndSaveById(mainLines, 'praise_gods', 'spells.json', '法术数据');

// 成就数据 (fe) - 需要 const 模式
console.log('\n提取 成就数据 (fe)...');
const feLine = findArrayByFirstId(mainLines, 'prestige');
const feLiteral = extractLiteral(mainLines, feLine);
const feData = parseLiteral(feLiteral, 'fe');
let totalAch = 0;
const rarityCount = {};
for (const group of feData) {
  if (group.ach) {
    totalAch += group.ach.length;
    for (const ach of group.ach) {
      rarityCount[ach.rarity] = (rarityCount[ach.rarity] || 0) + 1;
    }
  }
}
writeFileSync(join(DATA_DIR, 'achievements.json'), JSON.stringify(feData, null, 2), 'utf8');
console.log(`  ✅ 已保存: achievements.json (${feData.length} 个分组，${totalAch} 个成就)`);
console.log(`     稀有度分布: ${JSON.stringify(rarityCount)}`);

// --- 从 helper.js 提取的数据（回退） ---
// tech 数据在 main.js 中混合在 Xe 数组里，无法干净提取，回退到 helper.js
// 单位数据 (a) 在 webpack module 2039 中，也用 helper.js

console.log('\n=== 从 helper.js 提取回退数据 ===\n');

extractFromHelper('tech', 'tech.json');
extractFromHelper('units', 'units.json');

// i18n 中文翻译表（从 main.js 提取的完整 i18n 对象）
console.log('\n提取 i18n-zh (从 main.js 完整 i18n 对象)...');
try {
  // 查找 bui_common_house 的位置，然后回退找到 const a = {
  for (let i = 0; i < mainLines.length; i++) {
    const m = mainLines[i].match(/bui_common_house:\s*"/);
    if (m) {
      // 回退到 const <name> = {
      let objLine = null;
      for (let j = i - 1; j >= Math.max(0, i - 600); j--) {
        if (mainLines[j].match(/const\s+\w+\s*=\s*\{/)) {
          objLine = j + 1;
          break;
        }
      }
      if (objLine) {
        const varMatch = mainLines[objLine - 1].match(/const\s+(\w+)\s*=\s*\{/);
        console.log(`  匹配: 变量 ${varMatch[1]} 行 ${objLine}`);
        const literal = extractLiteral(mainLines, objLine);
        const data = parseLiteral(literal, 'i18n');
        writeFileSync(join(DATA_DIR, 'i18n-zh.json'), JSON.stringify(data, null, 2), 'utf8');
        console.log(`  ✅ 已保存: i18n-zh.json (${Object.keys(data).length} 项)`);
      }
      break;
    }
  }
} catch (e) {
  console.error(`  ❌ i18n 提取失败: ${e.message}`);
}

console.log('\n=== 提取完成 ===');
