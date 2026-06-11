/**
 * 从 helper.js 中提取静态配置数据为 JSON 文件
 * 用法: node scripts/extract-data.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const HELPER_PATH = join(__dirname, '../reference/helper.js');
const DATA_DIR = join(__dirname, '../src/data');

mkdirSync(DATA_DIR, { recursive: true });

const content = readFileSync(HELPER_PATH, 'utf8');
const lines = content.split('\n');

/**
 * 从指定行号开始，提取完整的 JS 数组/对象字面量
 * @param {number} startLine - 1-based 行号，`var xxx = [` 所在行
 * @returns {string} 从 `[` 到匹配 `]` 的完整字符串
 */
function extractLiteral(startLine) {
  // 找到第一个 [ 或 {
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
 * 找到 `var <name> =` 所在的行号（1-based）
 */
function findVarLine(varName) {
  const pattern = new RegExp(`^\\s*var\\s+${varName}\\s*=\\s*[\\[{]`);
  for (let i = 0; i < lines.length; i++) {
    if (pattern.test(lines[i])) return i + 1; // 1-based
  }
  throw new Error(`找不到 var ${varName}`);
}

/**
 * 提取并保存数据
 */
function extractAndSave(varName, fileName) {
  console.log(`提取 ${varName}...`);
  const line = findVarLine(varName);
  console.log(`  起始行: ${line}`);
  const literal = extractLiteral(line);
  console.log(`  字面量长度: ${literal.length} 字符`);

  // 将 JS 字面量转为合法 JSON
  // 1. 去除键名引号周围的多余空格
  // 2. 确保所有键名都有双引号
  let jsonStr = literal
    // 给没有引号的键名加双引号
    .replace(/(\{|,)\s*([a-zA-Z_$][a-zA-Z0-9_$]*)\s*:/g, '$1"$2":')
    // 单引号值转双引号（简单处理，假设值中没有嵌套引号）
    .replace(/'([^']*)'/g, '"$1"');

  try {
    const data = JSON.parse(jsonStr);
    const outPath = join(DATA_DIR, fileName);
    writeFileSync(outPath, JSON.stringify(data, null, 2), 'utf8');
    console.log(`  ✅ 已保存: ${fileName} (${Array.isArray(data) ? data.length : Object.keys(data).length} 项)`);
  } catch (e) {
    // JSON 解析失败时，尝试用 Function 执行（处理 JS 特有语法）
    console.log(`  ⚠️ JSON.parse 失败，尝试 Function 方式: ${e.message.slice(0, 100)}`);
    try {
      const data = new Function(`return ${literal}`)();
      const outPath = join(DATA_DIR, fileName);
      writeFileSync(outPath, JSON.stringify(data, null, 2), 'utf8');
      console.log(`  ✅ 已保存: ${fileName} (${Array.isArray(data) ? data.length : Object.keys(data).length} 项)`);
    } catch (e2) {
      console.error(`  ❌ 提取失败: ${e2.message}`);
    }
  }
}

// 执行提取
console.log('=== 从 helper.js 提取静态配置数据 ===\n');

extractAndSave('buildings', 'buildings.json');
extractAndSave('tech', 'tech.json');
extractAndSave('units', 'units.json');
extractAndSave('factions', 'factions.json');
extractAndSave('locations', 'locations.json');
extractAndSave('spells', 'spells.json');

// DICT 中文映射单独处理（变量名是 const 不是 var）
console.log('\n提取 i18n-zh (DICT)...');
const dictLine = lines.findIndex(l => l.includes('var DICT = {'));
if (dictLine !== -1) {
  const literal = extractLiteral(dictLine + 1);
  try {
    const data = new Function(`return ${literal}`)();
    writeFileSync(join(DATA_DIR, 'i18n-zh.json'), JSON.stringify(data, null, 2), 'utf8');
    console.log(`  ✅ 已保存: i18n-zh.json (${Object.keys(data).length} 项)`);
  } catch (e) {
    console.error(`  ❌ DICT 提取失败: ${e.message}`);
  }
}

console.log('\n=== 提取完成 ===');
