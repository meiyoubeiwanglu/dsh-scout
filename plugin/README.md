# Skill Scout 插件 1.5.2

为 DeepSeek Harness 提供“先已装、后市场、审计后单任务临时试用”的能力路由。插件同时注册：

- `skill-scout` 运行时技能：模型通过 `skill` 工具按需加载完整工作流。
- `skill_scout` 工具：在 DSH 内执行已安装技能扫描、三市场检索、候选隔离审计、复核激活与清理。
- 一条路由系统提示：先判断是否需要技能。简单问候/基础问答/定义/计算/教程/推荐与普通网页搜索直接完成；PPT（含误拼 `ptt`）、Word/PDF、Excel、数据分析、编程、游戏、大范围文件处理先检查已装技能，有缺口时调用 `skill_scout route` 并加载 `skill-scout`。
- 设置侧栏独立节 **技能侦察 / Skill Scout**：调整推荐准入门槛、展示版本号与保存反馈。
- 回合尾部条目 **临时技能 / Temporary skills**：在 `conversation.chat.turnTail` 中显示本回合经 `skill_scout activate` 临时调用的市场技能，并标记「使用中 / 已清理」。

## 设置界面

打开 DSH 的 **设置 → 技能侦察（Settings → Skill Scout）** 即可使用：

- **推荐下载量**：整数，100–10,000,000，默认 1,000。
- **推荐星标 / 点赞**：整数，0–1,000,000，默认 20；设为 0 表示只按下载量判断。
- 设置页标题牌和工具结果始终显示当前插件版本（`v1.5.2`），不提供隐藏开关。
- 页面实时显示「当前草稿门槛」与是否低于/高于推荐值；提供保存、放弃更改、恢复推荐值、只读/错误/成功状态。

保存通过 DSH `configForms` 写入当前 profile 的配置并重载插件；工具参数 schema、系统提示中的当前门槛与 Python 子进程环境变量同步更新。单次工具调用或 CLI 参数仍只能提高当前门槛，不能低于设置页里的值。

## 回合尾部临时技能栏

插件向 `conversation.chat.turnTail` 槽位注册 `skill-scout/temporary-skills`（order 110），与 `dsh-mnemon` 的「本回合技能」并列显示。`skill_scout activate` 成功后，宿主按当前会话与回合记录临时技能的显示名、来源和激活时间；`cleanup` 后历史条目仍保留在该回合尾部，状态变为「已清理」。记录保存在 `~/.dsh/skill-scout/turn-skills.json`（可用 `SKILL_SCOUT_HOME` 重定向），客户端通过 `/dsh-skill-scout-turn-skills` 只读 RPC 获取当前会话记录。未使用临时技能的回合不会渲染该条目。

## 使用

直接让代理执行任务，或点名使用 `skill-scout`。代理会先查看 `available_skills`；需要客观判断任务类型时调用 `skill_scout` 工具 `route`：

| 步骤 | 工具参数 `command`（命令） | 作用 |
|---|---|---|
| 0 | `route`（任务路由） | **仅本地**分类任务：`needs_skill=false` 时直接完成；`true` 时返回类别、规范化关键词与最多 4 组 `suggested_queries`。覆盖 `ptt→ppt`、Word/PDF/Excel、数据、编程、游戏、大范围文件，以及从插件与技能市场反向调研得到的 UI/视觉与 3D 设计、图像、视频/动画、音频/音乐、写作文案、营销/SEO/社媒、深度研究、教育、金融财务、法律合规、自动化、数据库、记忆/上下文/笔记、翻译/本地化、安全审计/Git 等主题 |
| 1 | `scan-installed`（扫描已装） | 补充扫描用户级技能目录，并带入通用能力关键词 |
| 2 | `search`（搜索） | 并发查询 ClawHub、skills.sh、SkillPie；使用设置页当前门槛（推荐默认：下载/安装量 ≥ 1000、技能级星标/点赞 ≥ 20）；按口碑与相关性排序 |
| 3 | `inspect`（隔离检查） | 固定版本下载到 `~/.dsh/skill-scout/quarantine`，校验并独立审计 |
| 4 | 读取暂存文件 | 代理亲自读 `SKILL.md` 与全部代码、主动文本、配置文件 |
| 5 | `activate`（临时激活） | 校验口碑、文件哈希、审计结论与复核清单；记录单任务激活 |
| 6 | `cleanup`（清理） | 删除隔离副本；绝不删除已安装技能 |

`route` 参数：`task`（用户任务文本，最多 4000 字；只做本地分类，不访问网络）。`search` 常用参数：`query`（优先使用 `route.suggested_queries`，1–4 组通用能力词）、`limit`、`max_results`。直接调用 `search` 时也会把 `ptt` 规范为 `ppt`。`search` 结果中，`reputation.eligible=true` 的候选排在前面；合格候选按 `recommendation.score`（下载/安装量 45% + 技能级 stars/likes 35% + 查询覆盖 20%）排序，分数只是市场自报数据的透明启发式，不是质量或安全保证。

`inspect` 使用 `target`：`clawhub:owner/slug[@version]`、`github:owner/repo[@ref][::subdir]`、`skills.sh:id` 或 `skillpie:name`。`activate` 需要 `candidate_id`、`reviewed_files`、至少 20 字的 `notes`；静态审计返回 `REVIEW`（需复核）时还需 `acknowledge_review: true`，`BLOCK`（阻断）不可覆盖。

## 数据与权限

- 仅 `search` / `inspect` 访问公开网络；`route` 只在本地运行，输出只含类别与通用关键词，不回传原始任务文本。搜索词会发给上述三个市场，禁止放入密钥、客户名、私有代码或本地路径。
- 下载只进入 `~/.dsh/skill-scout/quarantine`（可用环境变量 `SKILL_SCOUT_HOME` 重定向），不写入技能目录、不修改 DSH 配置。
- 插件把其自带的 Python 标准库脚本作为子进程运行，默认使用 `python`（Windows）或 `python3`（其他系统）；可用 `SKILL_SCOUT_PYTHON` 指定解释器。仅声明配置 schema 使用 `@deepseek-ai/schemastery`，无需构建步骤。
- 工具不执行下载技能中的任何代码；单任务临时调用是让模型读取隔离区 `SKILL.md` 作为任务参考，附带脚本只在人工读懂后按任务正常权限运行。

## 限制

- 市场计数由市场自报，未独立验证评价者身份或防刷量；缺失技能级评价的来源（如 skills.sh 搜索 API）只能作线索。
- 任务路由是确定性关键词/正则启发式，可能误判边界表达；遇到歧义时以用户明确要求和任务实际交付物为准，不要为简单任务强行搜索。`recommendation.score` 把点赞数当评价代理，不代表独立质量评分。
- 静态规则是启发式，可能漏报新型混淆或逻辑后门，也可能对正常网络/环境访问给出 `REVIEW`。`CLEAN`（未命中已知规则）不等于安全证明。
- Windows 没有内核级脚本沙箱；运行时依赖本机可用的 Python 3。
- 关闭或卸载插件会移除运行时技能、工具、提示、设置页和回合尾部临时技能栏，但不会删除隔离区缓存；隔离区可手动用 `skill_scout` 的 `cleanup`（`all: true`）清理。

详细规则见 `skill/references/security-policy.md`。

## License

[MIT](LICENSE)
