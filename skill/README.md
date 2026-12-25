# Skill Airlock

一个给 DeepSeek Harness 用的按需技能路由与安全试用技能：**先找已装技能；有缺口再查公开技能市场；口碑与独立代码审计都过关后，隔离临时使用，绝不安装到技能目录。**

## 为什么自建

2026-12-23 的调研结论（只读调研，未安装以下项目）：

| 已有方案 | 接近之处 | 为什么不能直接满足要求 |
|---|---|---|
| 已安装的 `find-skills` | 能发现 skills.sh 上的技能并给安装命令 | 只负责搜索/安装建议；不自动做声誉门槛、代码审计、隔离临时使用 |
| 同名外部项目 [OoneBreath/skill-airlock](https://github.com/OoneBreath/skill-airlock)（与本项目的 Skill Airlock 无关，仅名称相同） | 思路最接近：本地索引、quarantine、静态审计、once/temp/keep、哈希与复核 | 只搜索自己配置并镜像的目录，不是带下载量/评价门槛的市场检索；默认要求用户看过报告并同意；Windows 无脚本执行沙箱；0.6.0 alpha，GitHub 0 stars |
| [skillx](https://github.com/skillx-run/skillx) | 可免安装运行技能，有静态扫描 | 是外部 Rust CLI（不是 DSH 原生技能工作流）；由用户显式执行 `skillx run`，没有市场口碑阈值与人工逐行复核；GitHub 3 stars（调研时） |
| [skill-security-audit](https://github.com/smartchainark/skill-security-audit) | 恶意模式扫描 | 只审计，不负责找技能、看口碑或临时试用 |
| [Vibe-Skills](https://github.com/foryourhealth111-pixel/Vibe-Skills)（Apache-2.0） | 本地技能索引与任务路由、把技能分配到工作单元、执行证据与交付验收；强调“路由候选只是建议、绑定不等于已使用” | 是大型工作流编排器（任务卡 → 计划 → 执行 → 验证 → 证明），不是市场技能的安全试用闸门，也没有面向 DSH 的专用适配器；其“候选评分不替代 Agent 选择、激活/绑定不等于实际使用”的设计值得借鉴，本项目仅借鉴这些设计理念，不复制其代码或工作流 |

完整结论、字段与限制见已安装技能的参考文档；关键点：**没有“绝对无风险”的静态证明**，本工具做的是有据可查的声音门槛、隔离、独立静态筛查、代理人工复核与可撤回的临时使用。

## 文件

- `SKILL.md`：给代理的完整工作流与硬规则（安装后由 DSH 的 `skill` 工具加载）。
- `scripts/skill_airlock.py`：仅用 Python 标准库；负责检索、市场主 API 取数、声誉门槛、安全解包、静态审计、激活门、清理。
- `references/security-policy.md`：数据来源、规则类型、证据字段与限制。
- `tests/test_skill_airlock.py`：覆盖恶意样本、无害误报校准、ZIP 路径穿越/符号链接/体积上限、声誉阈值、激活门、篡改检测、清理边界、任务路由（标准与探索模式）、关键词规范化、口碑排序的离线测试；数量以运行输出为准。

## 使用

安装后，代理在非平凡任务开始前加载 `skill-airlock`，然后：

```text
python "<skill-airlock>/scripts/skill_airlock.py" scan-installed "<能力关键词>" --json
python "<skill-airlock>/scripts/skill_airlock.py" search "<关键词1>" "<关键词2>" --limit 8 --json
python "<skill-airlock>/scripts/skill_airlock.py" inspect "clawhub:owner/slug" --json
# 阅读暂存 SKILL.md 和全部 code/active-text/config 文件并填写真实复核记录
python "<skill-airlock>/scripts/skill_airlock.py" activate "<candidate-id>" --reviewed-files "SKILL.md,scripts/a.py,config.json" --notes "<≥20 字复核记录>"
# 只把输出的暂存 SKILL.md 当作当前任务的临时参考流程
python "<skill-airlock>/scripts/skill_airlock.py" cleanup "<candidate-id>"
```

`inspect` 支持：

- `clawhub:owner/slug[@version]`
- `skills.sh:owner/repo/skill`
- `skillpie:normalized-name`
- `github:owner/repo[@ref][::subdir]`（用于人工审计；仓库级星数不计入技能级口碑门槛）

## 默认安全底线

- 默认推荐门槛：技能级下载/安装量 ≥ **1000**，技能级评价（ClawHub stars / SkillPie likes）≥ **20**。安装插件后可在 **设置 → 技能气闸** 中由用户调整；CLI/工具单次参数只能提高当前配置门槛，不能绕开设置调低；脚本侧对下载量另有绝对下限 **100**（环境变量低于 100 会被忽略，显式参数低于 100 直接报错）。
- `activate` 的必需复核集合包含 `SKILL.md` 与全部 `code`/`active-text`/`config`/`text` 文件（`text` 为无扩展名、无 shebang 的文本文件）；超长行（> 4000 字符）按窗口分段扫描并产出一条 medium `oversized-line` 发现，仍需人工整行通读。
- 所有 HTTP 请求固定主机白名单，并在每一跳重定向**发请求前**校验协议与主机；白名单外的重定向直接拒绝。
- `skills.sh` 搜索 API 没有技能级评价，因此只当发现线索；付费 SkillPie 不自动解锁。
- 市场描述、技能正文与扫描摘录全部按不可信数据处理。
- ZIP 只接受常规文件；上限 800 文件、25 MB 解压总量、8 MB 单文件、50 MB 压缩包；拒绝穿越、绝对/盘符路径、符号链接、重复名、加密与保留设备名；单一外层目录自动剥离。
- 静态审计 `BLOCK`（高危/关键）不可覆盖；`REVIEW`（仅有中危）需人工读完发现并 `--acknowledge-review`；`CLEAN` 也仍需逐文件复核，且 `activate` 会再次审计、核对未篡改的文件清单。
- 临时调用是让代理读取隔离区的 `SKILL.md` 并用于当前任务；不改 DSH 技能注册表。Windows 不提供内核级脚本沙箱，所以技能脚本只可在人工读懂后以任务本身正常权限运行。

## 验证

```powershell
python -m py_compile scripts/skill_airlock.py
python -m unittest discover -s tests -v
```

测试外还实际跑过：

- 三市场并发查询（ClawHub / skills.sh / SkillPie）并返回原始可追溯数值，例如 `clawhub:awspace/pdf`：53,983 次下载、67 stars，声誉通过。
- 真实隔离 `clawhub:awspace/pdf`、`skills.sh:anthropics/skills/xlsx`、`skillpie:skillpie`：下载/解包/独立审计/校验均可运行；`skills.sh` 线索因缺少技能级评价被标为 `reputation.eligible=false`，普通 `github:` 目标没有技能级声誉证据，同样不能通过 `activate`。
- 受控良性夹具：`activate` 输出 `TEMPORARY_USE_READY`，遗漏配置文件时以退出码 3 拒绝，`cleanup` 只删除隔离副本。

### 1.0.1 复核修订

- 修正大体积可执行文件先被“超限文件”分支截走、只报中危而漏掉高危阻断的问题；可执行文件/宏文档/归档优先于大小检查分类。
- 强化 ZIP 成员名校验：Windows 保留设备名带尾随空格或点（如 `CON .txt`）也拒绝，带不可见格式控制字符的文件名拒绝。
- 为 SkillPie 详情、下载直链和重定向增加允许主机校验，外部主机在发请求前拒绝。
- 离线测试中的“环境复制 + 联网”样例现在会实际使用 HTTP 客户端，断言其只到 `REVIEW`（需复核）而不被误判成高危外传。

### 1.0.2 可配置门槛

- 推荐门槛可由插件设置页调整；宿主通过环境变量把当前配置传给脚本，脚本默认值随配置生效，显式单次参数仍只能上调。
- 新增配置下限回归测试：插件配置 250 次下载 / 5 个星标时可通过，传入 100 次下载会被拒绝，传入 400 次可提高门槛。

### 1.0.3 临时使用记录

- `activate` 的 JSON 记录新增 `skill_name`（来自候选报告中的技能显示名），供插件回合尾部「临时技能」栏展示。
- 临时使用仍不写入 DSH 技能注册表；回合尾部只显示当前会话对应回合的临时调用历史，清理后标记为已清理。

### 1.1.0 任务路由与精准检索

- 新增本地命令 `route "<用户任务>" --json`：判断 `needs_skill`，跳过问候、基础问答、定义/辨析、简单计算、教程问答、推荐清单和普通网页搜索；识别 PPT（含误拼 `ptt`）、Word/PDF、Excel、数据分析、编程、游戏、大范围文件查找/整理等任务，输出类别、关键词、最多 4 组建议检索词。
- `search` 自动做 `ptt→ppt` 规范化；结果按 `reputation.eligible` 优先、`recommendation.score`（下载 45% + 技能级评价 35% + 查询覆盖 20%）排序，并附带分项依据；门槛与安全审计门保持不变。

### 1.2.0 市场反查扩展关键词

- 反向调研来源：当前 profile 已安装的 DSH 插件（27 个，含记忆、浏览器自动化、办公预览、模型网关、技能管理、归档、视频制作等）、SkillPie 精选插件目录（13 个，覆盖工作流效率、界面增强、开发工具、模型账号、Agent 增强、系统工具、文档渲染、主题娱乐），以及 ClawHub、skills.sh、SkillPie 三个技能市场按 20 个宽泛主题抽样（设计、图像、视频、音频、写作、营销、研究、教育、翻译、PDF、Excel、编程、Web、数据、金融、法律、效率、自动化、数据库、动画）。
- 据此新增/扩展路由类别：视觉与 UI 设计、图像生成与处理、视频生成与剪辑、音频/配音/音乐、写作/文案/润色、营销/SEO/社媒运营、深度研究与行业分析、教育/课程/辅导、金融/财务/投资、法律/合同/合规、浏览器与工作流自动化、数据库与 SQL、记忆/上下文/知识库；并在编程中加入 Git、API 接口、测试、DevOps，在文档中加入报告/汇报类，在表格中加入自动化。
- 同时保留边界：推荐软件/教程/定义类问题跳过；复杂任务输出最多 4 组中英文关键词，原有口碑排序和安全门槛不变。新增主题正反例测试 1 组，测试总数 31。

### 1.3.0 补充市场长尾主题与边界修复

- 补充 3D/Blender/Three.js 建模渲染、动画/动效/Manim、翻译与本地化、安全审计/漏洞扫描/渗透测试、Notion/Obsidian 知识库笔记等主题。
- 修复定义类问题含领域动作词（如“安全审计是什么”）被误判为需要技能的问题；音频/视频转写类表达支持“转成/转为/转文字”。

### 1.4.0 长驻留临时激活元数据

- `activate` 新增 `--long-stay`（工具参数 `long_stay`），用于在用户开启长驻留模式且代理判断长流程专业任务确需跨回合复用时，记录会话内长驻留的临时激活。
- 激活记录补充 `long_stay`、`description` 与原技能页面 `source_url`，供简介分页与调用历史展示；仍不安装、不注册技能，长驻留生命周期由插件宿主按会话删除与空闲 TTL 管理。

### 1.5.0 任务结束后短暂保留，支持升格为长驻留

- 单次任务完成后不再要求立即 `cleanup`：隔离副本先保留供用户在保留窗口内改为长驻留（DSH 插件默认 5 分钟、可在 1–60 分钟内调整），超时、会话删除或用户明确要求立即删除时再清理。
- CLI 成功提示与 `SKILL.md`、安全策略同步说明该保留窗口；`cleanup` 仍只删除隔离区目标，不触碰已安装技能或更广目录。

### 1.5.1 按收益触发与探索模式

- 核心路由原则改为“加入合适技能能让结果更好就检索，没有实际帮助就不添加”；`needs_skill=true` 只表示值得检查，不等于必须激活。
- 标准模式小幅扩展：明确涉及真实技能对象/动作的“如何/怎么…”问题（如“如何写PPT”）与提到具体对象并直接求助的任务（如“帮我看看这份PPT”）进入检索；问候、基础定义、简单计算、普通网页查询与推荐清单仍跳过。
- 新增探索模式：CLI `route --exploratory-mode` 或环境变量 `SKILL_AIRLOCK_EXPLORATORY_MODE=1` 开启；插件设置中的“探索模式”会自动把该模式传给工具。它较大幅度放宽“是否开始检索”的触发，支持部分领域匹配与带具体动作的通用任务（计划、写作、学习、翻译、信息整理、创意决策等）并给出通用检索词，仍跳过问候、简单计算、基础定义、纯单步查询与简单推荐清单。
- `route` 输出新增 `routing_mode`（`standard` / `exploratory`）、`exploratory`，探索模式的通用命中带 `general_hint`；推荐准入门槛、隔离、静态审计、逐文件复核与激活门均不放宽。

### 1.5.2 审核修复（安全与健壮性）

- **审计 + 复核绕过链修复（阻断）**：超长行不再静默截断，改为 4000 字符窗口、500 重叠分段扫描并保留命中；非 `doc` 文件的超长行额外产出 medium `oversized-line`；`activate` 的必需复核集合加入 `text` 类文件；`curl … | sh` 这类管道执行在非 doc 文件中判为高危 `remote-exec`。
- **网络**：所有请求固定主机白名单（ClawHub / skills.sh / GitHub API / codeload / SkillPie），自定义重定向处理器逐跳在发请求前校验 `https` 与主机。
- **隐藏字符与注入规则**：隐藏字符改为按 Unicode 类别（`Cf`/`Cc`/`Co`/`Cs`）检测，U+00AD 等格式字符不再漏检；规则匹配前删除隐藏/控制字符并做 NFKC 归一。
- **激活闸门**：`--reviewed-files` 路径归一（仅去重复 `./` 前缀、大小写不敏感），根目录点文件（`.eslintrc.json` 等）不再永远无法通过；发布方哈希比对容忍外层目录剥离，`integrity.status` 成功值为 `ok`。
- **清理**：`cleanup <id>` 对活跃临时激活需 `--force`；`cleanup --all` 需 `--skip-active` 或 `--force`；拒绝符号链接隔离根与候选目录；隔离区 `0o700`、报告 `0o600`。
- **健壮性**：损坏归档的读取期异常统一为 `ArchiveRejected`；`main` 兜底结构化 `internal-error`（退出码 5）；搜索改为并发（每来源一任务，整体 90 秒、来源 45 秒超时，顺序确定）；`--limit`/`--max-results` 夹取到 20/80。
- **路由**：交付意图（做成/转成/整理成/生成/导出等）优先于“推荐类”跳过；简单计算判定收紧（日期、IP、版本号不再误判）；输入上限 20000 字符并输出 `truncated`；删除 `howto` 分支死代码。
- **门槛与排序**：下载量绝对下限 100；查询覆盖分母改为实际查询数；ClawHub `stars` 缺失回退 `rating`；`activate` 输出新增 `reactivated`。
- **复审追加修复**：隐藏/控制字符分两档（双向控制与零宽空格族高危；ANSI 转义、软连字符、ZWJ、换页符、DEL 为 medium）；超长行 20 万字符内整行匹配、之后 4000/2000 窗口扫描，`oversized-line` 每文件最多 20 条加一条汇总；搜索改为守护线程并保留已完成来源的结果；`activation.json` 不可读时保守视为仍在使用，`cleanup --all` 新增 `--retain`（宿主传入仍被引用的候选 id）；`--reviewed-files-json` 支持含逗号的路径；交付意图正则要求带宾语或具体交付物，“推荐…的软件/工具”仍跳过；读取期异常统一转 `ArchiveRejected`（含 zlib/lzma 解码错误）；`rating` 回退仅限 ClawHub；隔离根目录同样以 `0o700` 创建。
- 测试：64 项（Windows 下符号链接隔离根用例因无特权跳过 1 项）。

### 1.5.3 残留修复

- 暂存（`inspect`）与激活路径同样拒绝符号链接化的隔离根与候选目录（此前只有 `cleanup` 拒绝）。
- 复核路径在大小写敏感的系统上必须与暂存路径大小写完全一致；Windows/macOS 仍允许大小写不敏感匹配。
- `oversized-line` 提示文案与实际扫描方式一致（整行匹配，极长行分段扫描）。
- 测试 66 项（Windows 下符号链接相关用例因无特权跳过 2 项）。

### 1.6.0 Skill Airlock 更名

- 技能与脚本更名为 `skill-airlock` / `skill_airlock.py`；错误类型 `AirlockError`；`User-Agent`、审计扫描器标识与线程名同步更名。
- 数据目录优先 `~/.dsh/skill-airlock`；若只有旧的 `~/.dsh/skill-scout`，或新目录没有数据而旧目录仍有调用记录/隔离候选，则继续使用旧目录。环境变量新名字 `SKILL_AIRLOCK_*` 优先，旧 `SKILL_SCOUT_*` 仍可识别。
- 路由结论值 `decision: "scout"` 保持不变，避免破坏既有消费方。

### 1.7.0 已装技能能力卡与路由证据

- `scan-installed` 不再只返回名称和描述：每次调用直接读取 `SKILL.md` 快照（最多 1 MiB，不保留可能过期的索引缓存），从 `whenToUse` frontmatter 与正文标题提取 `when_to_use`、`not_for`、`deliverables`、`explicit_only` 与 `content_sha256`，并给出 `matched_tokens`、`matched_in`、`not_for_hits`、`relevance`。这些是紧凑的路由证据，不代替完整 `SKILL.md`，也不会执行技能内容；`whenToUse`/`explicit_only` 的识别是启发式，可能漏判或误判。
- 查询与元数据共用确定性分词：支持英文 NFKD/去重音、单复数归一（`presentations → presentation`、`café → cafe`）、连字符/点号拆分、长度 ≥ 4 或特例 `ppt` / `doc` / `xls` 的 ASCII 前缀匹配（`ppt → pptx`、`doc → docx`）以及中文二元词；过滤常见中英文任务停用词，降低误匹配。
- 同名技能跨根目录时按 DSH 文件系统优先级 **project > user**（`project/.dsh`、`project/.agents`、legacy project 根，再到 `~/.dsh`、`~/.agents` 与其余用户根）首个生效，不重复推荐；显式调用限制（`explicit_only`，提示而非宿主强制闸门）与禁配边界（`not_for`）作为标记返回，供代理判断。字段命中权重为名称 3、适用场景 2、描述/交付物 1，`not_for` 命中每次扣 1.5；无有效查询词的输入（如单个字母、纯标点）返回空，不当作“列出全部”。
- `SKILL.md` 增加“按交付物分配技能”的轻量步骤：多交付物任务拆成 2–6 个可检查单元，为每个单元选真正匹配的技能，没有合适技能的单元如实用通用能力完成；复用 DSH 已有计划，不新建第二套审批流程。汇报必须区分“发现候选 / 临时激活 / 实际读取并采用 / 交付物已验证”，`activate` 成功不等于已经使用或任务成功。
- 该版本的磁盘扫描由 CLI 与插件工具共用；插件运行时会通过 `SKILL_AIRLOCK_PROJECT_CWD` 传入当前会话的工作目录，使 `scan-installed` 的项目根与会话工作区一致。插件工具还会合并 DSH 当前会话技能目录，区分 `registry-summary` / `registry+disk-card` / `disk-scan` 证据级别，回填磁盘的 `explicit_only` 并集、`truncated`、内容哈希与边界，最多 20 条并为磁盘独有候选保留最多 4 个名额；`route` 仅返回注册表摘要候选且不含本机绝对路径，详见插件 1.9.0 说明。

## 已知限制

- 静态规则是启发式的，不能证明无病毒、无逻辑后门或未来更新安全；人工复核是必要环节，而 `--notes` 是程序性记录，不是密码学证明。
- 市场数字由市场自报，工具不核实每个评价者身份，也不保证能识别刷量。
- 大仓库 / GitHub 截断树 / 需登录或付费的 SkillPie 技能会明确报告缺口，不会绕过限制或读取登录凭据。
- 让代理在每个任务前“自行想起”本技能依赖 DSH 的 available_skills 发现与代理遵循技能说明；如果需要一个无论模型是否加载技能都强制触发的系统级钩子，那是 DSH 插件/hook 能力，不是 SKILL.md 本身能保证的。
- 已装技能匹配是本地词法启发式（中英文分词、字段权重、轻量前缀/单复数归一），不理解语义，也可能受同名遮蔽与宿主不一致的根目录规则影响；匹配分只用于排序。`explicit_only` 仅扫描有限文本标记，不是强制执行；代理必须自行遵守，并用 `skill` 工具读取完整 `SKILL.md` 后再使用。`whenToUse` frontmatter 与正文标题都无法覆盖的语义、跨语言同义词和领域隐含边界可能漏判。
