<div align="center">

# Fānyì (翻译) ✨ Remix

A 🇨🇳 and 🇺🇸🇬🇧 translator in your command line, powered by iciba、macOS 系统词典、以及多家大模型 (Claude / DeepSeek / 任意 OpenAI 兼容服务)。

> 本仓库由 [@afc163/fanyi](https://github.com/afc163/fanyi) (v9.0.0) 复刻改造而来，在保留原有简洁顺手体验的基础上，新增了 macOS 系统词典集成、LLM 结果本地缓存，以及多模型（含 Anthropic Claude）支持。

[![NPM version][npm-image]][npm-url]
[![build status][github-actions-image]][github-actions-url]

[npm-image]: http://img.shields.io/npm/v/j-fanyi.svg?style=flat-square
[npm-url]: http://npmjs.org/package/j-fanyi
[github-actions-image]: https://github.com/zzuwzj/j-fanyi/actions/workflows/test.yml/badge.svg
[github-actions-url]: https://github.com/zzuwzj/j-fanyi/actions/workflows/test.yml

![](https://github.com/user-attachments/assets/edf0d6f7-a3d1-496d-9422-71522198d61c)

</div>

## 这版改了什么

以 [afc163/fanyi v9.0.0](https://github.com/afc163/fanyi/releases/tag/v9.0.0) 为基线，本仓库主要做了如下改造：

- 🍎 **新增 macOS 系统词典集成**：在 macOS 上优先调用系统自带 Dictionary（通过 Swift `DCSCopyTextDefinition` 实现），查词极速、离线可用、释义权威，查不到再回退 iciba。
- ⚡ **新增 LLM 结果本地缓存**：大模型翻译结果按 `模型 + 关键词` 落盘到 `~/.config/fanyi/cache/`，重复查询秒出结果且不消耗 API 额度，命中时标注 `[缓存]`。
- 🤖 **扩展大模型支持**：在原有 DeepSeek 基础上新增 [Anthropic Claude](https://www.anthropic.com) 支持，按 `LLM_API_BASE_URL` 自动识别 Provider（含 `anthropic` 关键字走 Claude SDK，否则走 OpenAI 兼容协议）。默认模型分别为 `claude-opus-4-7` / `deepseek-chat`。
- 💾 **配置项增强**：新增 `macDict`、`cache` 开关，可按需关闭系统词典或缓存。
- 🧱 依赖与工程化沿用上游（biome + vitest + husky + lint-staged），保持代码风格统一。

## Install

```bash
$ git clone https://github.com/zzuwzj/j-fanyi.git
$ cd j-fanyi
$ npm install        # 或 bun install
```

安装依赖后，通过仓库根目录直接运行。建议把命令软链到 PATH，或用 `npm link`/`bun link` 全局注册 `fanyi`、`fy` 两个可执行命令：

```bash
$ npm link           # 注册 fanyi / fy 到全局
```

## Usage

```bash
$ node bin/fanyi.mjs word
```

若已执行过 `npm link`，可直接使用：

```bash
$ fanyi word
```

For short:

```bash
$ fy word
```

翻译数据来自 [iciba.com](https://iciba.com)、macOS 系统词典（仅 macOS）以及大模型，仅支持中英文互译。

查单个词：

```bash
$ fanyi love
```

查多个词：

```bash
$ fanyi make love
```

支持中文，甚至是整句：

```bash
$ fanyi 和谐
$ fanyi 子非鱼焉知鱼之乐
```

查看历史查询：

```bash
$ fanyi list
```

```js
2022-08-17
   test
     n. 试验；考验；测验；化验；
     vt. 测验；考查；考验；勘探；
     vi. 受试验；受测验；受考验；测得结果；
```

## Configuration

配置文件位于 `~/.config/fanyi/.fanyirc`，使用子命令 `fanyi config set <key> <value>` 进行设置。

```bash
$ fanyi config list                                   // 查看所有配置项
$ fanyi config set iciba false                        // 全局关闭 iciba
$ fanyi config set llm false                          // 全局关闭大模型翻译
$ fanyi config set macDict false                      // 关闭 macOS 系统词典
$ fanyi config set color false                        // 关闭彩色输出
$ fanyi config set cache false                        // 关闭 LLM 结果缓存
$ fanyi config set LLM_API_BASE_URL your-api-base-url // 设置 API Base URL
$ fanyi config set LLM_API_KEY your-api-key           // 设置 API Key
$ fanyi config set LLM_MODEL_ID your-model-id         // 设置模型 ID
```

### 大模型 Provider 选择

- 若仅设置了 `LLM_API_KEY`，其余留空：默认调用 [DeepSeek 平台](https://platform.deepseek.com) 的 `deepseek-chat`。
- 若 `LLM_API_BASE_URL` 中包含 `anthropic`：走 [Anthropic Claude](https://www.anthropic.com)，默认模型 `claude-opus-4-7`。
- 其它情况按 [OpenAI 兼容协议](https://platform.openai.com/docs/api-reference/chat/create) 调用，需自行设置好 `LLM_API_KEY`、`LLM_API_BASE_URL`、`LLM_MODEL_ID`。

## Credits

本项目复刻自 [@afc163/fanyi](https://github.com/afc163/fanyi)，感谢原作者对所有翻译爱好者的贡献 🙏。