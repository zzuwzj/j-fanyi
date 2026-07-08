# 项目文件说明

`fanyi` 是一个命令行中英文翻译工具，数据源包括 macOS 系统词典、iciba 在线词典以及大语言模型（默认 DeepSeek，兼容 OpenAI 接口与 Anthropic 接口）。本文档说明仓库内每个文件/目录的作用。

## 目录总览

```
.
├── bin/              # CLI 入口
├── lib/              # 业务模块
├── tests/            # 单元测试
├── .github/          # GitHub 平台配置（CI、Dependabot、赞助）
├── .husky/           # Git 钩子
├── index.mjs         # 翻译主流程
├── package.json      # npm 包描述与依赖
├── bun.lockb         # bun 锁文件
├── biome.json        # Biome 代码风格 / Lint 配置
├── _config.yml       # GitHub Pages（jekyll）主题
├── .gitignore        # Git 忽略规则
├── README.md         # 项目说明
├── LICENSE           # MIT 许可证
└── FILES.md          # 本文档
```

## 顶层文件

### `index.mjs`
翻译主入口（CLI 默认行为调用的模块）。流程：

1. 并行启动三路查询：macOS 系统词典（`macDictLookup`）、iciba（XML 解析）、大模型（OpenAI 或 Anthropic SDK）。
2. 优先打印本地词典结果（毫秒返回）。
3. 然后打印 iciba 结果，配带 spinner（`ora`）。
4. 大模型结果走本地缓存（命中标记 `[缓存]`），未命中再请求；输出时随机挑选一个 `gradient-string` 渐变方案上色。
5. 内置 `SYSTEM_PROMPT` 约束模型按固定格式输出（音标、释义、例句、emoji 座右铭），并显式禁用 Markdown；客户端 `stripMarkdown` 兜底剥离强调符号。

### `package.json`
npm 包描述：
- `name: fanyi`，`version: 10.0.0`，`type: module`（全部 ESM）。
- `bin` 暴露两个命令：`fanyi` 与短别名 `fy`，均指向 `bin/fanyi.mjs`。
- 运行依赖：`@anthropic-ai/sdk`、`openai`、`commander`、`chalk`、`ora`、`gradient-string`、`fast-xml-parser`、`node-fetch`、`update-notifier`、`dayjs`。
- 开发依赖：`vitest`（测试）、`c8`（覆盖率）、`@biomejs/biome`（lint/format）、`husky` + `lint-staged`、`np`（发布）。
- 脚本：`test` / `coverage` / `lint` / `format` / `prepare`（安装 husky）/ `prepublishOnly`（np 检查）。

### `bun.lockb`
bun 包管理器的二进制锁文件，用于固定依赖版本。CI 中以 `bun i` 安装。

### `biome.json`
[Biome](https://biomejs.dev) 配置，统一替代 ESLint + Prettier：
- 缩进 2 空格、最大行宽 100、单引号。
- 启用导入排序、formatter、linter（推荐规则）。
- 忽略 `coverage/` 目录。

### `_config.yml`
GitHub Pages 使用 Jekyll 渲染时的主题配置，仅一行：`theme: jekyll-theme-hacker`。

### `.gitignore`
Git 忽略规则。覆盖编辑器临时文件（`.idea/`、`.swp`）、构建产物（`coverage`）、依赖目录（`node_modules/`）、各类锁文件（`package-lock.json`、`pnpm-lock.yaml`，仅保留 `bun.lockb`）等。

### `README.md`
面向用户的项目主页，包含徽章、版本变更说明、安装方式（`npm i fanyi -g` 或 `bun i fanyi -g`）、常用命令演示与全局配置说明。

### `LICENSE`
MIT 许可证。

## `bin/`

### `bin/fanyi.mjs`
CLI 入口（package.json `bin` 字段指向）。
- 使用 `commander` 注册三类命令：
  - 默认：`fanyi <words...>` → 调用 `index.mjs` 翻译。
  - `fanyi config list / set <key> <value>` → 配置增删查（颜色、是否开启 iciba/llm、LLM API 地址 / Key / Model）。
  - `fanyi list [-d someDay] [-r recentDays] [-all]` → 查看历史查询记录。
- 启动时通过 `update-notifier` 提示新版本。
- shebang 使用 `--no-deprecation` 屏蔽 Node 弃用警告。

## `lib/`

### `lib/config.mjs`
全局配置读写。配置文件位于 `~/.config/fanyi/.fanyirc`（JSON）。提供 `load` / `write` / `getConfigPath` 三个 API；`write` 是浅合并并落盘，附带带颜色的写入回显。

### `lib/iciba.mjs`
渲染 iciba 接口返回的字典对象：词条、英美音标、词性 + 释义、例句（高亮关键词），输出后调用 `saveHistory` 把当前条目写入历史记录。

### `lib/llmCache.mjs`
大模型结果的本地文件缓存。
- 缓存目录：`~/.config/fanyi/cache/<model>/<word>.txt`。
- `safe()` 把模型名与单词中非 `\w` / 中文 / `.` / `-` 的字符替换成下划线，避免路径穿越，并截断到 200 字符。
- 提供 `get` / `set`，失败均静默吞掉。

### `lib/macDict.mjs`
macOS 系统词典查询与渲染（仅 macOS 生效）。
- 首次调用时把内置 Swift 源码（调用 `DCSCopyTextDefinition`）写到 `~/.config/fanyi/bin/dictlookup.swift`，用 `swiftc -O` 编译为可执行 `dictlookup`，之后每次直接 `execFile` 调用，结果用 `prepared` Promise 缓存到进程内。
- 解析双语：
  - 英文释义按词性 `noun/verb/...` 切段，截到 `PHRASES/DERIVATIVES/...` 之前；每段提取首义项与首例句。
  - 中文释义按汉典格式切：词头 + 拼音 + 多义项（`①②③` 圆圈数字分隔），词性识别 `名/动/形/副...`，例句以 `|` 分隔。
- `printMacDict` 根据词形分发到对应渲染器，统一带 `~ macOS 词典` 标记。

### `lib/searchHistory.mjs`
查询历史的持久化与展示。
- 历史文件：`~/.config/fanyi/searchHistory.txt`，按 `day-YYYY-MM-DD:` 分块、词条以两空格缩进写释义。
- `saveHistory(word, means)`：当天已查同一单词则跳过；否则追加；新的一天则插入新的日期分隔块。
- `searchList(args)`：支持 `--show-file`（显示历史文件路径）、`--recentDays`（最近 N 天）、`--someDay`（指定日期）三种查询，未指定时默认当天。

### `lib/utils.mjs`
工具函数。仅有一个 `ensureFileSync(filePath)`：递归创建父目录，并在文件不存在时写入空内容。

## `tests/`

### `tests/index.test.ts`
基于 vitest 的端到端 CLI 测试，通过 `child_process.fork` 跑 `bin/fanyi.mjs` 并断言 stdout：
- 翻译 `hello` 输出包含 iciba 词条头。
- 无参数与 `-h` 走快照（snapshot）比对。
- `config set color/iciba` 写入回显正确，颜色开关切换 ANSI 转义序列。
- `config list` 输出包含 `.config/fanyi/.fanyirc`。
- `list` 输出包含 `fanyi history:`。
- `ant love` 不应触发 “访问 iciba 失败”。

### `tests/__snapshots__/index.test.ts.snap`
vitest 自动维护的快照文件，对应 `-h` 与无参数两条用例的预期 stdout。

## `.github/`

### `.github/workflows/test.yml`
主 CI：`push` 与 `pull_request` 到 `main` 时触发，矩阵 Node 16/18/20，使用 bun 安装；依次跑 `bun run lint`、`bun run coverage`，并把覆盖率上传 Codecov。

### `.github/workflows/echo.yml`
最小 PR 流水线：仅 `echo` 出 PR 发起人的 GitHub 用户名（占位/示例用途）。

### `.github/dependabot.yml`
让 Dependabot 每周扫描根目录的 npm 依赖并自动开 PR 升级。

### `.github/FUNDING.yml`
GitHub 仓库右上角“赞助”按钮配置。当前只填了 `ko_fi: afc163`。

## `.husky/`

### `.husky/pre-commit`
husky 安装后写入的 Git pre-commit 钩子，内容只有一行 `lint-staged`，由 `package.json` 的 `lint-staged` 字段触发 Biome 自动 fix 暂存区中的 `.js/.mjs/.ts/.json/.yml`。

> 同目录下原始仓库还存在 `.husky/_/`，是 husky 安装后自动生成的内部脚本，已在拷贝时排除。

## 其他注意

- `.git/`：本仓库自身的 git 仓库元数据，与源码无关，未从原始 `fanyi` 拷贝。
- `.claude/`：本机 Claude Code 工具的本地配置，已在拷贝时排除。
- `node_modules/`：未拷贝；首次使用前请运行 `bun i`（或 `npm i`）安装依赖。
