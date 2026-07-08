import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir, platform } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { Chalk } from 'chalk';

const execFileP = promisify(execFile);

const BIN_DIR = path.resolve(homedir(), '.config', 'fanyi', 'bin');
const BIN_PATH = path.join(BIN_DIR, 'dictlookup');
const SRC_PATH = path.join(BIN_DIR, 'dictlookup.swift');

const SWIFT_SRC = `import CoreServices
import Foundation

guard CommandLine.arguments.count >= 2 else { exit(1) }
let word = CommandLine.arguments[1]
let nsword = word as NSString
let range = CFRangeMake(0, nsword.length)
if let def = DCSCopyTextDefinition(nil, nsword as CFString, range)?.takeRetainedValue() {
  print(def)
}
`;

let prepared = null;

// 仅在 macOS 上工作；首次调用时把 swift 源码编译到本地并缓存,失败则永久退化为 null
async function prepare() {
  if (platform() !== 'darwin') return null;
  if (existsSync(BIN_PATH)) return BIN_PATH;
  try {
    if (!existsSync(BIN_DIR)) mkdirSync(BIN_DIR, { recursive: true });
    writeFileSync(SRC_PATH, SWIFT_SRC);
    await execFileP('swiftc', ['-O', SRC_PATH, '-o', BIN_PATH], { timeout: 30000 });
    return BIN_PATH;
  } catch (_) {
    return null;
  }
}

/**
 * 查询 macOS 系统词典,返回纯文本释义;失败或非 macOS 返回 null。
 * @param {string} word
 * @returns {Promise<string|null>}
 */
export async function lookup(word) {
  if (!word) return null;
  if (!prepared) prepared = prepare();
  const bin = await prepared;
  if (!bin) return null;
  try {
    const { stdout } = await execFileP(bin, [word], { timeout: 3000, maxBuffer: 1024 * 1024 });
    const text = (stdout || '').trim();
    return text || null;
  } catch (_) {
    return null;
  }
}

const POS_LIST = [
  'noun',
  'verb',
  'adjective',
  'adverb',
  'exclamation',
  'preposition',
  'pronoun',
  'conjunction',
  'determiner',
  'abbreviation',
];
// 这些段落归 LLM 详细解读,本地词典先呈现核心释义,遇到即截断
const STOP_SECTIONS = ['PHRASES', 'PHRASAL VERBS', 'DERIVATIVES', 'USAGE', 'ORIGIN'];

function parseHead(body) {
  // 形如 "word syl·la·ble | phonetic[, phonetic]... | rest"
  const m = body.match(/^(\S+)(?:\s\S+·\S+)?\s+\|\s+([^|]+?)\s+\|\s*(.*)$/s);
  if (m) return { word: m[1], phonetic: m[2].trim(), rest: m[3].trim() };
  // 没有标准音标段:词头取首词,其余作为 rest
  const idx = body.indexOf(' ');
  if (idx > 0) return { word: body.slice(0, idx), phonetic: '', rest: body.slice(idx + 1).trim() };
  return { word: body, phonetic: '', rest: '' };
}

function splitByPos(body) {
  const re = new RegExp(`(?:^|\\s)(${POS_LIST.join('|')})(?=\\s)`, 'g');
  const positions = [];
  let m;
  while ((m = re.exec(body)) !== null) {
    positions.push({ pos: m[1], start: m.index + (m[0].startsWith(' ') ? 1 : 0) });
  }
  if (!positions.length) return [{ pos: '', body }];
  const sections = [];
  for (let i = 0; i < positions.length; i++) {
    const s = positions[i].start + positions[i].pos.length;
    const e = i + 1 < positions.length ? positions[i + 1].start : body.length;
    sections.push({ pos: positions[i].pos, body: body.slice(s, e).trim() });
  }
  return sections;
}

// 从词性段中提取主义项的释义和首个例句
function extractFirstSense(secBody) {
  let s = secBody;
  // 剥离形态注释 (...) 与语法标签 [...]
  while (true) {
    const m = s.match(/^\([^)]*\)\s*|^\[[^\]]*\]\s*/);
    if (!m) break;
    s = s.slice(m[0].length);
  }
  // 若以 "1 " 开头,取第一个数字编号义项
  const numHead = s.match(/^1\s+([\s\S]+?)(?=\s\d+\s|$)/);
  let main = numHead ? numHead[1] : s;
  // 再剥一次紧跟数字编号后的标签
  while (true) {
    const m = main.match(/^\([^)]*\)\s*|^\[[^\]]*\]\s*/);
    if (!m) break;
    main = main.slice(m[0].length);
  }
  // 切到第一个子义项 ' • ' 之前
  const dotIdx = main.indexOf(' • ');
  if (dotIdx > 0) main = main.slice(0, dotIdx);
  // ': ' 切释义与例句
  const colonIdx = main.indexOf(': ');
  if (colonIdx === -1) return { def: main.trim(), example: null };
  const def = main.slice(0, colonIdx).trim();
  const example = (main.slice(colonIdx + 2).split(/\s\|\s/)[0] || '')
    .trim()
    .replace(/\.$/, '');
  return { def, example: example || null };
}

export function parseMacDict(raw) {
  // 截断到第一个停止段
  let body = raw;
  for (const stop of STOP_SECTIONS) {
    const idx = body.indexOf(` ${stop} `);
    if (idx > 0) {
      body = body.slice(0, idx);
      break;
    }
  }
  const head = parseHead(body);
  const rawSections = splitByPos(head.rest);
  const sections = rawSections
    .map((sec) => ({ pos: sec.pos, ...extractFirstSense(sec.body) }))
    .filter((sec) => sec.def);
  return { word: head.word, phonetic: head.phonetic, sections };
}

// 中文现代汉语词典格式: "词 拼音 [词性] 释义。[例句 | 例句]"; 多义项用 ①②③ 圆圈数字分隔
const CIRCLED_NUM_RE = /[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳]/g;
const CN_POS_RE = /^(前缀|后缀|名|动|形|副|代|介|连|数|量|拟|助|叹|象|语)\s+/;

function isChineseWord(word) {
  return /[一-龥]/.test(word);
}

function parseChineseSense(text) {
  let s = text.trim();
  let pos = '';
  const posMatch = s.match(CN_POS_RE);
  if (posMatch) {
    pos = posMatch[1];
    s = s.slice(posMatch[0].length);
  }
  // 整段以 。 结尾且无 | 时,通常整段都是释义(如苹果);否则最后一个 。 之后视为例句区
  const endsWithPeriod = /。$/.test(s);
  const hasPipe = s.includes('|');
  if (endsWithPeriod && !hasPipe) {
    return { pos, def: s.replace(/。$/, '').trim(), examples: [] };
  }
  const lastDot = s.lastIndexOf('。');
  if (lastDot < 0) return { pos, def: s.trim(), examples: [] };
  const def = s.slice(0, lastDot).trim();
  const examples = s
    .slice(lastDot + 1)
    .split(/\s*\|\s*/)
    .map((x) => x.trim())
    .filter(Boolean);
  return { pos, def, examples };
}

export function parseChineseDict(raw) {
  // 头部:汉字词 + 空格 + 拼音 + 空格 + 主体
  const parts = raw.split(/\s+/);
  if (parts.length < 2) return null;
  const word = parts[0];
  const phonetic = parts[1];
  const body = raw.slice(word.length + phonetic.length + 2).trim();
  // 多义项用圆圈数字分隔
  const senseTexts = CIRCLED_NUM_RE.test(body)
    ? body.split(CIRCLED_NUM_RE).map((s) => s.trim()).filter(Boolean)
    : [body];
  // 重置 lastIndex 以避免下次调用受 RegExp 全局状态影响
  CIRCLED_NUM_RE.lastIndex = 0;
  const senses = senseTexts.map(parseChineseSense).filter((s) => s.def);
  return { word, phonetic, senses };
}

function printChineseDict(raw, options) {
  const chalk = new Chalk({ level: options.color === false ? 0 : 3 });
  const data = parseChineseDict(raw);
  if (!data) {
    console.log(` ${chalk.green(raw)}`);
    console.log();
    console.log(` ${chalk.gray('-----')}`);
    console.log();
    return;
  }
  let head = ` ${data.word} `;
  if (data.phonetic) head += chalk.magenta(`[ ${data.phonetic} ]`);
  head += chalk.gray('  ~  macOS 词典');
  console.log(head);

  if (data.senses.length) {
    console.log();
    for (const sense of data.senses) {
      const posLabel = sense.pos ? `${chalk.green(sense.pos)} ` : '';
      console.log(` ${chalk.gray('-')} ${posLabel}${sense.def}`);
      for (const ex of sense.examples) {
        console.log(`   ${chalk.cyan(ex)}`);
      }
    }
  }
  console.log();
  console.log(` ${chalk.gray('-----')}`);
  console.log();
}

function printEnglishDict(raw, options) {
  const chalk = new Chalk({ level: options.color === false ? 0 : 3 });
  const data = parseMacDict(raw);

  let head = ` ${data.word} `;
  if (data.phonetic) head += chalk.magenta(`[ ${data.phonetic} ]`);
  head += chalk.gray('  ~  macOS 词典');
  console.log(head);

  if (data.sections.length) {
    console.log();
    for (const sec of data.sections) {
      const posLabel = sec.pos ? `${chalk.green(sec.pos)} ` : '';
      console.log(` ${chalk.gray('-')} ${posLabel}${sec.def}`);
      if (sec.example) console.log(`   ${chalk.cyan(sec.example)}`);
    }
  }
  console.log();
  console.log(` ${chalk.gray('-----')}`);
  console.log();
}

export function printMacDict(word, raw, options = {}) {
  if (isChineseWord(word)) {
    printChineseDict(raw, options);
  } else {
    printEnglishDict(raw, options);
  }
}
