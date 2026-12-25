# Skill Airlock 证据与安全边界

本文件说明 `scripts/skill_airlock.py` 的判定依据、数据来源和无法保证的部分，供代理在被质疑或需要解释门槛时查阅。

## 市场数据从哪里来

| 来源 | 用途 | 取数接口（公开、无需登录） | 声誉字段 |
|---|---|---|---|
| ClawHub | 搜索、候选详情、下载、可选对照发布方扫描 | `clawhub.ai/api/v1/search`、`/api/v1/skills/<slug>?ownerHandle=`、`/api/v1/download` | 技能级 `stats.downloads`、`stars`、`comments`、`installs`；`stars` 在 API 排序中别名 `rating` |
| skills.sh | 搜索公开技能目录 | `www.skills.sh/api/search`（脚本使用 `skills.sh`，urllib 自动跟随主机重定向） | 只有安装量 `installs`；搜索 API 无技能级评分/点赞，因此默认不能自动过闸 |
| SkillPie | 搜索、免费技能详情与下载 | `skillpie.cn/api/skills`、`/api/skills/by-normalized-name/<name>` | 技能级 `downloadCount`、`likeCount`、`isFree`；付费技能拒绝自动获取 |
| GitHub | 为 skills.sh 线索解析仓库/技能路径、下载固定提交、提供仓库级旁证 | `api.github.com/repos/...`、`codeload.github.com/.../zip/<sha>` | `stars`/`forks` 只算**仓库级**旁证，不计入技能级评价门槛 |

推荐默认门槛：`downloads`（或安装量）≥ 1000；技能级 `stars`/`likes` ≥ 20。用户可在 **设置 → 技能气闸（Skill Airlock）** 调整这两项（下载量 100–10,000,000，星标/点赞 0–1,000,000）；设置页与工具结果始终显示插件版本号。保存后插件重新载入并把当前门槛传给工具。单次工具调用/命令行参数 `--min-downloads`、`--min-endorsements` 仍被程序限制为只能**提高**当前配置门槛，代理不能为了把某个候选送过闸而调低；调低门槛只能由用户在设置界面完成。脚本侧对下载量强制绝对下限 **100**：环境变量 `SKILL_AIRLOCK_MIN_DOWNLOADS` 低于 100（含 0）会被忽略并回退默认值，显式 `--min-downloads` 低于 100 直接报错；星标/点赞仍允许 0（表示只按下载量判断）。ClawHub 的 `stars` 缺失时回退读取 `rating`。

所有 HTTP 请求都固定主机白名单（ClawHub、skills.sh、GitHub API、codeload、SkillPie 各自的域名集合），并使用自定义重定向处理器在**每一跳发请求前**校验协议必须为 `https` 且主机在白名单内；白名单外的重定向在发出请求前即被拒绝。

这些是各市场**自己上报**的计数，抓取时间写入 `fetched_at`。工具不购买数据、不登录、不绕过 429/付费/配额，也不声称能识别刷量或核实每个评价者身份。缺失计数按不达标处理，不补零、不推测。

## 任务路由、关键词与排序

- `route` 是**纯本地**规则匹配，不访问网络、不保存原始任务文本；它只回传类别、通用关键词、规范化后的检索词、判定模式（`routing_mode`：`standard` / `exploratory`）和理由。核心原则是收益判断：加入合适技能能让任务结果更好就检索，没有实际帮助就不添加；`needs_skill=true` 只表示值得检查，不等于必须激活。
- **标准模式（默认）**：明显的交付型任务（PPT/`ptt` 误拼、Word/PDF、Excel、数据分析、编程、游戏、大范围文件处理，以及 UI/视觉设计、图像、视频、音频/音乐、写作文案、营销/SEO、研究、教育、金融、法律、自动化、数据库、记忆/上下文、Git 等）返回 `needs_skill=true` 与建议检索词；明确涉及真实对象/动作的“如何/怎么…”问题（如“如何写PPT”）以及提到具体对象并直接求助的任务（如“帮我看看这份PPT”）也会进入检索。问候、基础问答、定义/辨析、简单计算、普通网页查询与推荐清单仍返回 `needs_skill=false`。
- **探索模式（需用户在设置中开启，或 CLI 显式 `--exploratory-mode` / 环境变量 `SKILL_AIRLOCK_EXPLORATORY_MODE=1`）**：较大幅度放宽“是否开始检索”的触发。除标准命中外，部分领域匹配（只匹配技能对象或只匹配动作）与带具体动作的通用任务（计划/项目管理、学习、翻译、写作沟通、创意决策、总结整理、通用效率）也会在满足最低信号时返回 `needs_skill=true`，并附 `general_hint` 与通用检索词。问候、简单计算、基础定义、纯单步网页查询、简单推荐清单以及过短请求没有实际收益，仍返回 `needs_skill=false`。探索模式只影响路由触发，**不会**降低推荐下载量/星标门槛，也不会跳过隔离、独立静态审计、逐文件人工复核或激活门；检索后没有明显增益时不得强行添加技能。
- **交付意图优先于“推荐类”跳过**：文本命中交付/转换意图（做成、转成、整理成、汇总成、写成、翻译成、剪辑成等转换动词带宾语，或生成/制作/导出/绘制带明确数量或具体交付物）时，即使以“推荐/盘点/比较/有哪些”开头也不会被跳过，例如“比较三种方案并做成PPT”“盘点今年做过的所有PPT并整理成一份汇报”都会进入检索；纯粹的推荐清单与“推荐…的软件/工具/教程”（“推荐一个做PPT的软件”“推荐一个制作PPT的软件”“推荐几款AI生成图片工具”）仍跳过。
- **简单计算判定收紧**：必须是“数字 运算符 数字”结构或中文“数字 加/减/乘/除以 数字”；日期（`2026-12-25`）、IP（`192.168.1.1`）与纯版本号（`1.2.3`）不再被误判为计算。
- 输入超过 20000 字符时 `route` 输出 `truncated: true`（只扫描前 20000 字符）。
- `search` 会把 `ptt` 自动规范为 `ppt`，支持中英文同义词/上位词扩展。路由是启发式，边界表达可能误判，代理需结合用户明确意图判断；探索模式也可能返回 `confidence=medium` 的通用建议，代理需要自行判断相关性。
- 搜索结果为市场条目附加 `recommendation` 分数：合格候选中按下载/安装量（45%）、技能级 stars/likes（35%）、查询覆盖（20%）加权；不合格候选始终排在合格候选之后。`stars`/`likes` 数量只是“受欢迎/被点赞”的公开代理，不等于平均评分，也不代表独立质量或安全结论；仍需逐项检查描述、门槛、审计与代码。

## 已装技能发现与证据

- **宿主会话目录（权威）**：DSH 插件在 `route`（仅 `needs_skill=true`）与 `scan-installed` 中调用 `ctx.get("skills").list(lookup)`，`lookup` 与 DSH 内置 `skill` 工具一致（`scope=exec.agent`；`workingDirectory.host(session)` 有值时传 `cwd/host`，否则用 `ensure(agent, signal)`；可选 `toolExecHosts.allowHostSwitch === false` 时过滤当前执行主机不可加载的资源）。这是只读列表，不调用 `skills.get`、不加载完整技能正文、不执行技能、不修改技能目录。自身运行时技能 `skill-airlock` 与 `modelInvocable=false` 的条目不作为候选。
- **`route.installed_matches`**：最多 5 条，候选必须命中至少一个任务词；路由给出的 `keywords` / `suggested_queries` 只作为低权重（0.2）补充，不能单独让泛技能进入结果；最佳匹配存在时低于其 relevance 30% 的弱候选会被过滤。条目只含注册表摘要可提供的字段（`name`、`description`、`when_to_use` 若宿主的 `whenToUse` 有值、`source`、`provider`、`invocation` 等），不返回本机绝对路径，`evidence_level: registry-summary`，`not_for`/`deliverables`/`content_sha256` 总是空或缺失——不要把这些空值理解成“已核实无禁配边界”。任务分类与匹配在本地完成；返回的技能元数据作为工具结果进入模型上下文，不是发送给市场 API。
- **`scan-installed`（独立 CLI）**：无网络请求；每次直接读取磁盘 `SKILL.md` 快照（每次最多读 1 MiB；超出时 `truncated: true` 且哈希只覆盖读取到的前缀），不保留可能过期的索引缓存。根目录默认按 DSH 文件系统优先级排列：`<project_cwd>/.dsh/skills`（project-dsh）→ `<project_cwd>/.agents/skills`（project-agents）→ `<project_cwd>/.claude/skills`（legacy project）→ `~/.dsh/skills`（user-dsh）→ `~/.agents/skills`（user-agents）→ `~/.claude/skills` → `~/.codebuddy/skills` → `~/.qoder-cn/skills`；`project_cwd` 在插件调用时由当前会话工作目录经 `SKILL_AIRLOCK_PROJECT_CWD` 传入，独立 CLI 默认自身当前目录。可用 `SKILL_AIRLOCK_SKILL_ROOTS`（旧 `SKILL_SCOUT_SKILL_ROOTS`）覆盖为显式顺序。同名技能取声明顺序首个生效，后一个副本不参与评分或推荐。
- **能力卡字段**：`description`（≤420 字符）；`when_to_use` 来自 `whenToUse` / `when_to_use` / `when-to-use` frontmatter 及正文 `When to use` / `When this skill applies` / `Use cases` / `适用场景` / `何时使用` 等标题下的列表项；`not_for` 来自 `Routing boundary` / `Not for` / `When not to use` / `Do not use` / `不适用` / `何时不使用` / `适用边界` 等标题或 "This is not / Do not use / 不适用…" 开头行；`deliverables` 来自 `Deliverables` / `Outputs` / `交付物` / `输出`。代码围栏内文本跳过。每类最多 4 条、每条≤180 字，并去除控制/格式字符、转义 `<` `>` 防止伪装成系统标签。`content_sha256` 是读取到的 `SKILL.md` 字节快照哈希。
- **匹配排序**：查询与字段共用确定性词法分词（英文 NFKD/小写/去重音、单复数简单归一、拆 `._-`、长度≥4 或特例 `ppt`/`doc`/`xls` 的 ASCII 前缀匹配；中文二元词并过滤常见任务停用词）。字段权重名称 3、适用场景 2、描述 1、交付物 1；`not_for` 命中每个查询词扣 1.5 分。`query_hits` 为命中去重词数，`relevance` 为加权分；`matched_tokens` / `matched_in` / `not_for_hits` 用于解释排序。输入非空但没有可搜索词（如单字母、纯标点）返回空，不视为列出全部。该匹配只理解词面，不理解语义、否定句或跨语言同义表达。
- **插件合并（`scan-installed`）**：注册表结果优先，同名磁盘项不重复列出，而是把磁盘的 `when_to_use`/`not_for`/`deliverables`/`content_sha256`/`skill_md` 回填到注册表项，`explicit_only` 取两者并集、`truncated` 取磁盘标记，并标 `evidence_level: registry+disk-card` 与 `evidence_name_matched_only: true`（仅按名称匹配，未验证服务器副本与磁盘副本同源）；未回填的注册表项为 `registry-summary`；磁盘独有项为 `origin: disk-scan`、`evidence_level: disk-scan`。最多 20 条，并为磁盘独有项保留最多 4 个名额。宿主服务缺失、返回非数组、抛错、Python 非 0 退出或输出非 JSON 时退回原输出。
- **`explicit_only` 是软启发式**：对描述、适用场景/禁配片段（磁盘扫描还包括完整正文）检查有限的中英文标记（如 “only when the user explicitly asks/names…”、“仅当用户明确…”、“仅用户点名…”）。宿主加载器不会强制执行该标记，模型必须自行遵守；措辞变体、其他章节、跨语言表达可能漏判，说明性举例也可能误判。任何人都不得把它当作安全或权限边界的证明。

## 隔离与完整性

- 自 1.6.0 起数据目录默认为 `~/.dsh/skill-airlock`；若新目录不存在或其中没有数据，而旧的 `~/.dsh/skill-scout` 仍有调用记录或隔离候选，则继续使用旧目录（可用环境变量 `SKILL_AIRLOCK_HOME` 重定向，旧变量 `SKILL_SCOUT_HOME` 仍被识别）。下载只写入该数据目录下的 `quarantine/<candidate-id>/skill/`，绝不会写入 `~/.dsh/skills`、`~/.agents/skills`、`~/.claude/skills` 等技能根目录。
- 解包前先校验整个 ZIP：拒绝路径穿越、绝对路径/盘符、UNC、NTFS 保留设备名、符号链接/特殊文件、加密成员、重复（大小写不敏感）路径，以及超过 800 文件、25 MB 解压总量、8 MB 单文件或 50 MB 压缩包的归档；只保留单个共同外层目录下的内容。
- 解包后逐文件计算 SHA-256，ClawHub 额外与被下载版本声明的文件哈希比对，不一致记为 `integrity-mismatch`（high）。任何暂存文件在 `inspect` 后被改动，`activate` 都会因清单不一致拒绝。
- 发布方哈希比对会先对期望路径做与解包一致的归一（原路径 → 去掉单一外层目录 → 去掉 `include_subpath` 前缀 → 唯一后缀匹配），避免因外层目录剥离产生假 `integrity-mismatch`；`integrity.status` 成功值为 `ok`，`files_checked` 为实际比对数。
- `activate` 的必需复核集合包含 `SKILL.md` 与全部 `code`/`active-text`/`config`/`text` 文件（`text` 为无扩展名、无 shebang 的文本文件）；`--reviewed-files` 路径可带 `./` 前缀或反斜杠，报错仍显示原始路径名；在大小写敏感的系统（Linux 等）上路径必须与暂存文件大小写完全一致，Windows/macOS 允许大小写不敏感匹配；路径含逗号时用 `--reviewed-files-json '["a","b,1"]'`（插件工具固定使用 JSON 形式，单次最多 1000 条）。
- 暂存（`inspect`）与激活路径与 `cleanup` 一样拒绝符号链接化的隔离根与候选目录。
- `cleanup <id>` 只删除隔离区该候选目录；`cleanup --all` 只清空隔离区，绝不遍历或删除已安装技能。两者都拒绝符号链接化的隔离根与候选目录。存在活跃临时激活（`activation.json.status == "active_temp"`，或该文件存在但无法读取/解析——保守视为仍在使用）时：单候选必须显式 `--force`；`--all` 必须显式 `--skip-active`（保留活跃候选，输出 `skipped_active`）或 `--force`（全部删除）。`--all` 另接受 `--retain`（JSON 数组）：宿主把它仍引用的候选 id 传下来，这些 id 即使缺少 `activation.json` 也会被保留，除非 `--force`。
- 隔离区目录以 `0o700` 创建，报告/激活 JSON 尽力设为 `0o600`（Windows 下无实际效果）。
- 损坏或恶意归档在读取条目阶段抛出的 `BadZipFile`/`RuntimeError`/`NotImplementedError`/`OSError`/`EOFError` 统一转为 `ArchiveRejected`；未预期的内部错误由 `main` 兜底为结构化 `{"error": "internal-error", ...}`（退出码 5，`GateError`=3、`AirlockError`=4 不变）。
- DSH 插件中，单次临时技能在任务结束后默认保留约 5 分钟（可调 1–60 分钟）供用户改为长驻留；只有会话空闲超时、用户明确要求或插件记录的活跃引用全部解除后，宿主才回收隔离副本。会话删除事件只清理该会话的记录并保留其他会话仍有活跃引用的副本；未知/身份不匹配/删除失败的目录不自动删除。应用启动不扫描清理。
- DSH 插件中，手动 `cleanup` 只标记并清理**调用会话**的行与副本：其他会话仍有活跃引用时保留隔离副本，并在工具结果的 `host_note` 中说明；`all: true` 会先逐个删除本会话独占的候选，再执行一次 `cleanup --all --skip-active` 清理非活跃目录与孤儿目录。激活成功但本会话记账失败（会话 id 非法、回合号缺失、输出不可解析、子进程超时/中止）时，宿主把该副本登记为 `untracked:<candidate-id>` 的未跟踪激活，使其仍可被保留时间回收，并在结果里给出 `host_note`。

## 静态审计规则

审计器只读文件，不 import、不执行、不跟随符号链接。它扫描 Markdown 指令文本、代码/脚本、HTML/SVG 等主动文本、配置文件、可执行文件特征、嵌套归档和宏文档。

主要发现类型：

- **高（BLOCK）**：提示覆盖、向用户隐瞒、伪造用户批准、绕过安全确认；隐藏 Unicode/双向控制字符；远程下载后执行、编码后执行；访问凭据/敏感路径且同文件具有联网能力（`exfil-shape`）；破坏性命令；持久化/自启动；反弹 shell/挖矿/凭据窃取工具；关闭恶意软件防护；二进制可执行文件（无论扩展名）；与发布方文件哈希不一致；符号链接。
- **中（REVIEW）**：联网客户端、凭据路径/令牌变量读取、整块环境变量导出、敏感配置文件与联网能力同文件出现、动态代码执行、提权/绕过执行策略、包安装、反序列化、长编码串、主动 HTML/SVG 内容、嵌套归档、不可内容扫描的文档、无法识别的二进制资源、过大/不可读文件、缺失有效 frontmatter、超长行 `oversized-line`（非 `doc` 文件中超过 4000 字符的行；已按 4000 字符窗口、500 重叠分段扫描，但仍需人工整行通读）。普通的 `os.environ.copy()` 或读取单个配置项不会仅因此被判成高危外传；若与真实凭据材料访问组合，仍会升级。
- **无发现（CLEAN）**：在当前规则集下未发现高或中风险模式。它**不等于无害**。

扫描规则是启发式的：能读注释、压缩/拼接代码、逻辑后门、时间炸弹、编码变形和正常业务需要的联网/文件操作。因此 `CLEAN` 仍需人工读代码，`REVIEW` 需逐项判断，`BLOCK` 为自动流程的硬停止。发布方自己的扫描报告（如 ClawHub 的 `skillspector`/`llm`）只保存在 `marketplace_security` 供对照，不参与设置独立审计结论，因为同一版本可能出现一个扫描器 `clean`、另一个 `suspicious` 的差异。

隐藏/控制字符按 Unicode 类别判定（`Cf`/`Cc`/`Co`/`Cs`，排除换行与制表符，文件首字符 BOM 豁免），并分两档：双向控制、零宽空格族、标签字符等判高危（BLOCK）；其余（ANSI 转义、软连字符 U+00AD、ZWJ、换页符、DEL、私用区字符）判 medium（REVIEW，需 `--acknowledge-review`），避免带颜色输出的脚本或含软连字符的文档被直接阻断。注入与脚本规则在“删除这些字符后做 NFKC 归一”的文本上匹配，行号保持不变，因此词中插入软连字符也藏不住注入。超长行不会被静默截断：20 万字符以内的行整行匹配，更长的行按 4000 字符窗口、2000 重叠扫描；非 `doc` 文件的超长行每个文件最多列 20 条 `oversized-line`，其余汇总为一条。

## “临时调用”到底做了什么

DSH 的 `skill` 工具只加载已注册技能目录中的名字；为了避免把不信任的第三方内容注册/安装进任何技能发现路径，本工具不修改技能注册表。`activate` 只做三件事：

1. 校验候选仍满足声誉门槛、文件未变、独立静态审计不是 `BLOCK`；`REVIEW` 必须带 `--acknowledge-review`；
2. 校验 `--reviewed-files` 覆盖 `SKILL.md` 以及全部 `code`/`active-text`/`config` 文件，并记录至少 20 字的复核说明；
3. 写入 `activation.json`，返回 `TEMPORARY_USE_READY` 和暂存 `SKILL.md` 路径。

随后由代理用 `read` 读取暂存 `SKILL.md` 并将其作为当前任务的临时参考流程执行。**这依赖代理诚实执行复核步骤**：`--notes` 是程序性闸门与审计记录，不是密码学证明或人工签名，也不是 OS 级沙箱。脚本可能改变工作区文件；在 Windows 上没有内核沙箱保证，所以技能附带脚本必须在读清后、只按当前任务所需权限的最小权限运行。任何下载后执行、混淆、安装器、提权、凭据收集或隐藏行为都不运行。

## 已知限制

- 静态审计不能证明技能“无病毒、无后门、无隐患”，也不能预测发布方未来更新；本工具固定到已检查版本/提交并在激活前重算哈希，但不提供持续监控。
- 市场数据是第三方的、可被操纵的；本工具用主 API 取数并保留来源与时间，不验证每个评价的真实身份。
- GitHub 路径只支持当前仓库默认/指定 ref 能解析出的公开仓库 ZIP（≤ 50 MB、解包 ≤ 25 MB、≤ 800 文件）；更大的仓库或 GitHub 搜索返回截断时会明确失败，不暗中拉取未审计文件。
- skills.sh 搜索 API 没有技能级评价时，结果只能作线索；不会用仓库星数冒充技能级口碑。
- SkillPie 免费下载需要公开接口返回直链；登录、配额耗尽、付费或改变 CDN 域名时不会读取本机凭据，也不会购买或绕过，直接报告缺口。
- 市场/网络不可达时返回 `source_errors` 或明确错误；部分失败不会伪造成功结果。
- 搜索为并发执行（每来源一个守护线程），整体 90 秒、单个来源 45 秒超时；已完成来源的结果不会因为其他来源超时而被丢弃，超时或失败的来源写入 `source_errors`，合并顺序与完成顺序无关；守护线程不会在超时后拖住进程退出。
- 已装技能匹配是词法启发式，不是语义检索或安全审计；宿主注册表摘要与磁盘能力卡可能不一致（会标 `evidence_level`），同名依赖目录优先级，宿主也可能因执行主机策略或 `excludedSkills` 等配置拒绝加载某个候选。匹配结果只用于排序和提示，使用前仍需 `skill` 工具加载完整 `SKILL.md` 并按用户任务判断。

如果本工具不适用，继续用代理自身通用能力完成任务并明确说明没有借用第三方技能，而不是降低安全门槛。
