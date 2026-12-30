# PPT Breeze for Codex

[中文说明](https://github.com/gzlll0124/ppt-breeze/tree/main) · [English guide](https://github.com/gzlll0124/ppt-breeze/blob/main/README.en.md) · [Standalone ZIP](https://github.com/gzlll0124/ppt-breeze/releases/latest/download/ppt-breeze.zip) · [Privacy](https://github.com/gzlll0124/ppt-breeze/blob/main/PRIVACY.md)

**PPT Breeze 0.5.1** builds editable PowerPoint decks for research talks in English or Chinese. This branch distributes the same skill as the [standalone release](https://github.com/gzlll0124/ppt-breeze/releases/tag/v0.5.1) through a [Git-backed Codex marketplace](https://developers.openai.com/plugins/build/plugins). The project maintains this source independently of OpenAI’s public directory.

## Install

Use one installation method. If you already have the standalone skill, you can keep using it. For a fresh plugin install, use a version of the Codex CLI with `codex plugin` support and Node.js 18 or later.

```sh
codex plugin marketplace add gzlll0124/ppt-breeze --ref marketplace
codex plugin add ppt-breeze@ppt-breeze-github
```

Open a new conversation and select PPT Breeze in the skills list. Its full skill name can appear as `ppt-breeze:ppt-breeze`. Attach your material and specify the audience, language, duration and main takeaway.

## 中文安装说明

这个分支供支持 `codex plugin` 的客户端使用。若已安装独立技能，直接沿用即可。首次安装插件时依次运行上面两条命令，新开对话，选择 PPT Breeze，附上材料和汇报要求。

主分支与插件共用同一份技能，生成文件需要 Node.js 18 或更高版本。插件不包含远程服务、账号系统或第三方登录。使用 Codex 本身仍需可用的服务和相应权限。

[安装清单](.agents/plugins/marketplace.json) · [插件信息](plugins/ppt-breeze/plugin.json) · [制作规范](plugins/ppt-breeze/skills/ppt-breeze/SKILL.md) · [反馈问题](https://github.com/gzlll0124/ppt-breeze/issues)

