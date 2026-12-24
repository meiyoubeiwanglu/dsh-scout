# Skill Scout

用于 DeepSeek Harness（DSH）的按需技能路由与安全试用插件/技能：**先查已安装技能，再检索公开技能市场；口碑与独立代码审计通过后，只在隔离区临时使用，不安装到技能目录。**

## 仓库内容

| 路径 | 说明 |
| --- | --- |
| `plugin/` | DSH 插件 `dsh-skill-scout` 1.5.1：运行时技能、`skill_scout` 原生工具、任务路由与关键词排序、设置页、回合尾部临时技能栏与测试 |
| `skill/` | 技能 1.3.0 独立源码：`SKILL.md`、任务路由/关键词规范化/口碑排序、Python 标准库审计工具、安全策略与测试 |
| `dist/` | 当前发布包：`dsh-skill-scout-1.5.1.tgz`（npm tarball）、`dsh-skill-scout-1.5.1.zip`、`skill-scout-1.3.0.zip` |

更详细的说明：

- [插件说明](plugin/README.md)
- [技能说明](skill/README.md)
- [安全策略与限制](skill/references/security-policy.md)

## 功能

- **已装优先**：先读取 DSH 当前技能目录；`scan-installed` 补充扫描用户级技能目录。
- **任务路由与关键词识别**：`route` 命令在本地判断任务是否需要技能。简单问候、基础问答、定义辨析、简单计算、教程问答、推荐清单和普通网页搜索直接跳过；除 PPT（含常见误拼 `ptt`）、Word/PDF、Excel、数据分析、编程、游戏、大范围文件处理外，已根据实际插件与三个技能市场反向调研，扩展到视觉/UI 与 3D 设计、图像、视频/动画、音频/配音/音乐、写作文案、营销/SEO/社媒、深度研究、教育课程、金融财务、法律合规、浏览器/工作流自动化、数据库/SQL、记忆/上下文/知识库/笔记、翻译/本地化、安全审计/Git 等主题，并输出规范化关键词与最多 4 组检索词。
- **公开市场检索**：查询 ClawHub、skills.sh、SkillPie 公共 API；默认推荐门槛为下载/安装量 ≥ 1000、技能级星标/点赞 ≥ 20。
- **口碑优先排序**：合格候选先于不合格候选；合格结果按 `recommendation.score` 排序——下载/安装量 45% + 技能级 stars/likes 35% + 查询覆盖 20%，同时返回分项便于人工判断。
- **设置界面**：DSH **设置 → 技能侦察（Skill Scout）** 可调整推荐下载量与星标/点赞门槛；**版本号始终显示**。
- **回合尾部提示**：通过 `conversation.chat.turnTail` 增加「临时技能」条目，显示本回合由 `skill_scout activate` 临时调用的市场技能及「使用中 / 已清理」状态；与 `dsh-mnemon` 的「本回合技能」并排显示。
- **门槛联动**：保存后插件重载，工具参数 schema、系统提示与 Python 进程环境变量同步使用新门槛；单次工具调用只能提高当前门槛。
- **隔离与审计**：安全解包、哈希校验、路径/符号链接/体积限制、静态规则检测、人工复核门与单任务临时激活；任务结束清理隔离副本。
- **不自动安装第三方技能**：候选只进入 `~/.dsh/skill-scout/quarantine`，不写入技能目录、不自动执行下载代码。

## 安装

### 从 npm 安装

DSH 插件管理器可直接安装 npm 包名：

```text
dsh-skill-scout
```

或指定版本 `dsh-skill-scout@1.5.1`。发布信息见 [npmjs.com/package/dsh-skill-scout](https://www.npmjs.com/package/dsh-skill-scout)。

### 从 GitHub Releases 安装

在 [GitHub Releases](https://github.com/meiyoubeiwanglu/dsh-skill-scout/releases) 下载 `dsh-skill-scout-1.5.1.tgz` 或离线压缩包后，通过 DSH 插件管理器安装固定版本。

### 从本地目录安装

在 DSH 中用插件管理器安装本地目录 `plugin/`（绝对路径），或通过 **Plugins → Add plugin** 选择 `plugin` 目录。安装依赖需要能解析 `@deepseek-ai/schemastery` 与 Python 3。

## 设置

打开 **设置 → 技能侦察（Skill Scout）**：

- 推荐下载量：100–10,000,000，默认 1,000。
- 推荐星标 / 点赞：0–1,000,000，默认 20；设为 0 表示只按下载量判断。
- 版本号：固定在页面版本牌和工具结果中显示，不提供隐藏开关。

## 测试

```bash
cd plugin
node --test tests/plugin.test.mjs

cd ../skill
python -m unittest discover -s tests
```

插件侧 14 项测试，技能侧 31 项测试。插件测试还包含本地 UI harness（`plugin/tests/ui-harness.html`）与真实 React 渲染截图。

## 安全边界

- 静态规则是启发式的，`CLEAN`（未命中已知规则）不等于绝对安全；人工复核仍必需。
- 市场数据由市场自报，不能保证识别刷量。
- Windows 上没有内核级脚本沙箱；第三方技能附带脚本仅在人工读懂后按任务正常权限运行。
- 工具搜索词会发送给公开市场，禁止放入密钥、客户信息或私有代码。

## License

本项目采用 [MIT License](LICENSE)。

## 来源

本项目为自建实现，调研时参考了公开项目的功能定位（见技能 README），未复制其代码。
