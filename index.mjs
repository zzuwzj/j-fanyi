import Anthropic from '@anthropic-ai/sdk';
import { Chalk } from 'chalk';
import { XMLParser } from 'fast-xml-parser';
import gradient from 'gradient-string';
import fetch from 'node-fetch';
import OpenAI from 'openai';
import ora from 'ora';
import { printIciba } from './lib/iciba.mjs';
import * as llmCache from './lib/llmCache.mjs';
import { lookup as macDictLookup, printMacDict } from './lib/macDict.mjs';

const gradients = [
  'cristal',
  'teen',
  'mind',
  'morning',
  'vice',
  'passion',
  'fruit',
  'instagram',
  'atlas',
  'retro',
  'summer',
  'pastel',
  'rainbow',
];

export default async (word, options) => {
  console.log('');
  const { iciba, llm, macDict, cache, LLM_API_BASE_URL, LLM_API_KEY, LLM_MODEL_ID } = options;
  const endcodedWord = encodeURIComponent(word);

  // 本地词典(macOS):优先尝试,瞬间返回结果,与 iciba/LLM 网络请求并行
  const macDictPromise = isTrueOrUndefined(macDict) ? macDictLookup(word) : Promise.resolve(null);

  // iciba
  const icibaPromise = isTrueOrUndefined(iciba)
    ? (async () => {
        const ICIBA_URL =
          'https://dict-co.iciba.com/api/dictionary.php?key=D191EBD014295E913574E1EAF8E06666&w=';
        try {
          const response = await fetch(`${ICIBA_URL}${endcodedWord}`);
          const xml = await response.text();
          const parser = new XMLParser();
          return parser.parse(xml).dict;
        } catch (_) {
          return null;
        }
      })()
    : Promise.resolve(null);

  // 先打印本地词典结果(若有)
  const macDictText = await macDictPromise;
  if (macDictText) printMacDict(word, macDictText, options);

  // 再打印 iciba(若开启)
  if (isTrueOrUndefined(iciba)) {
    const spinner = macDictText ? null : ora('正在请教 iciba...').start();
    const dict = await icibaPromise;
    spinner?.stop();
    if (dict) {
      printIciba(dict, options);
    } else if (spinner) {
      spinner.fail('访问 iciba 失败，请检查网络');
    }
  }

  // llm:先查缓存,命中则秒出;未命中再请求网络并写入缓存
  if (isTrueOrUndefined(llm)) {
    const baseURL = LLM_API_BASE_URL || 'https://api.deepseek.com';
    const apiKey = LLM_API_KEY || 'sk-a6325c2f3d2044968e6a83f249cc1541';
    const isAnthropic = /anthropic/i.test(baseURL);
    const model = LLM_MODEL_ID || (isAnthropic ? 'claude-opus-4-7' : 'deepseek-chat');
    const userPrompt = `请翻译：${word}`;

    const useCache = isTrueOrUndefined(cache);
    const cached = useCache ? llmCache.get(model, word) : null;

    let content = cached;
    if (!content) {
      const spinner = ora(`正在请教 ${model}...`).start();
      try {
        if (isAnthropic) {
          // authToken: null 阻止 SDK 读取环境变量 ANTHROPIC_AUTH_TOKEN 而同时发出 Authorization 头
          const anthropic = new Anthropic({ baseURL, apiKey, authToken: null });
          const message = await anthropic.messages.create({
            model,
            max_tokens: 2048,
            system: SYSTEM_PROMPT,
            messages: [{ role: 'user', content: userPrompt }],
            temperature: 1.0,
          });
          content = message.content
            .filter((block) => block.type === 'text')
            .map((block) => block.text)
            .join('');
        } else {
          const openai = new OpenAI({ baseURL, apiKey });
          const chatCompletion = await openai.chat.completions.create({
            messages: [
              { role: 'system', content: SYSTEM_PROMPT },
              { role: 'user', content: userPrompt },
            ],
            model,
            temperature: 1.0, // glm-4-flash and most of other models only allows temperature in [0, 1]
          });
          content = chatCompletion.choices[0].message.content;
        }
        spinner.stop();
        if (useCache && content) llmCache.set(model, word, content);
      } catch (error) {
        spinner.fail(`访问 ${model} 失败，请检查网络或 API 密钥`);
        content = null;
      }
    }

    if (content) {
      const chalk = new Chalk({ level: options.color === false ? 0 : 3 });
      const tag = cached ? chalk.gray('  [缓存]') : '';
      console.log(` ${chalk.gray(`~  ${model}`)}${tag}`);
      console.log();
      const randomGradient = gradients[Math.floor(Math.random() * gradients.length)];
      console.log(gradient[randomGradient](stripMarkdown(content)));
    }
  }
};


const SYSTEM_PROMPT = `
你是一本专业的中英文双语词典。请按照以下要求提供翻译和解释：

1. 格式要求：
   [原词] [音标] ~ [翻译] [拼音] ~ [EMOJI]

   - [词性] [释义1]
   - [词性] [释义2]
   ...

   例句：
   1. [原文例句]
      [翻译]
   2. [原文例句]
      [翻译]
   ...

  [EMOJI] [座右铭]
   -----

2. 翻译规则：
   - 英文输入翻译为中文，中文输入翻译为英文
   - 提供准确的音标（英文）或拼音（中文）
   - 列出所有常见词性及其对应的释义
   - 释义应简洁明了，涵盖词语的主要含义，使用中文
   - 提供2-3个地道的例句，体现词语的不同用法和语境

3. 内容质量：
   - 确保翻译和释义的准确性和权威性
   - 例句应当实用、常见，并能体现词语的典型用法
   - 注意词语的语体色彩，如正式、口语、书面语等
   - 对于多义词，按照使用频率由高到低排列释义

4. 特殊情况：
   - 对于习语、谚语或特殊表达，提供对应的解释和等效表达
   - 注明词语的使用范围，如地域、行业特定用语等
   - 对于缩写词，提供完整形式和解释

5. 格式中的 [EMOJI] 指的是一个 emoji 表情符号，请根据词性、释义、例句等选择合适的表情符号。

6. 输出环境是命令行终端，不渲染 Markdown，请：
   - 不要使用 **加粗**、*斜体*、__下划线__、\`code\` 等任何 Markdown 强调符号
   - 不要使用 # 标题语法
   - 直接输出纯文本，方括号 [] 仅用于占位说明，实际输出不需要保留方括号

请基于以上要求，为用户提供简洁、专业、全面且易于理解的词语翻译和解释。

---
最后使用这个词写一句简短的积极向上令人深思的英文座右铭，并提供中文翻译。但回复中不要包含"座右铭"三个字
`;

function isTrueOrUndefined(val) {
  return val === true || val === undefined;
}

// 终端不渲染 Markdown，去除 **bold** / *italic* / __underline__ / `code` 等强调符号，保留文字本身
function stripMarkdown(text) {
  if (!text) return text;
  return text
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/(^|[^*])\*(?!\s)([^*\n]+?)\*(?!\*)/g, '$1$2')
    .replace(/__(.+?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1');
}
