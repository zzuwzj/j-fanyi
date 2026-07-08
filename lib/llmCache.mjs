import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const CACHE_ROOT = path.resolve(homedir(), '.config', 'fanyi', 'cache');

// 把 model id 与 word 都做成文件名安全字符,避免 / : 等带来路径穿越或非法字符
function safe(name) {
  return String(name).replace(/[^\w一-龥.\-]+/g, '_').slice(0, 200) || '_';
}

function cachePath(model, word) {
  return path.join(CACHE_ROOT, safe(model), `${safe(word)}.txt`);
}

export function get(model, word) {
  const p = cachePath(model, word);
  if (!existsSync(p)) return null;
  try {
    const text = readFileSync(p, 'utf-8');
    return text || null;
  } catch (_) {
    return null;
  }
}

export function set(model, word, content) {
  if (!content) return;
  const p = cachePath(model, word);
  const dir = path.dirname(p);
  try {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(p, content);
  } catch (_) {}
}
