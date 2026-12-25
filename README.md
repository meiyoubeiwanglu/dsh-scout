<div align="center">
  <img src="plugin/icon.svg" width="76" height="76" alt="Skill Airlock">
  <h1>Skill Airlock</h1>
  <p><strong>让 DeepSeek Harness 按需借力公开技能市场，又不把不可信代码装进你的环境。</strong></p>
  <p>
    <a href="https://www.npmjs.com/package/dsh-skill-airlock"><img src="https://img.shields.io/npm/v/dsh-skill-airlock.svg?style=flat-square&label=npm" alt="npm 版本"></a>
    <a href="https://www.npmjs.com/package/dsh-skill-airlock"><img src="https://img.shields.io/npm/dm/dsh-skill-airlock.svg?style=flat-square&label=downloads" alt="npm 下载量"></a>
    <a href="https://github.com/meiyoubeiwanglu/dsh-skill-airlock/releases"><img src="https://img.shields.io/github/v/release/meiyoubeiwanglu/dsh-skill-airlock.svg?style=flat-square&label=release" alt="GitHub Release"></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-35628c.svg?style=flat-square" alt="MIT License"></a>
  </p>
  <p>
    <a href="#快速开始">快速开始</a> ·
    <a href="#功能一览">功能</a> ·
    <a href="#设置项">设置</a> ·
    <a href="#安全边界">安全边界</a> ·
    <a href="https://github.com/meiyoubeiwanglu/dsh-skill-airlock/releases">更新日志</a>
  </p>
</div>

---

Skill Airlock（技能气闸）是 DeepSeek Harness（DSH）的插件 + 随包技能：外部技能先进隔离舱，审计与复核通过才开闸，用完排空。它先判断「加一个技能能不能让结果更好」，再查已装技能、检索公开技能市场（ClawHub / skills.sh / SkillPie），只把**通过口碑门槛、独立静态审计与逐文件人工复核**的候选放进隔离区临时使用——不安装、不注册、不自动执行下载的代码。

<table>
<tr>
<td align="center">🎯<br><strong>只在有收益时才找技能</strong><br>简单问答、计算、查询直接完成，不为用技能而用技能</td>
<td align="center">🛡️<br><strong>不装、不注册、不执行</strong><br>候选只进隔离区，脚本要人工读懂后才按正常权限运行</td>
<td align="center">🧹<br><strong>用完自动回收</strong><br>保留窗口内可升格长驻留，空闲超时或删除会话即清理</td>
</tr>
</table>

## 界面

<table>
<tr>
<td align="center" valign="top"><img src="docs/screenshots/settings-light.png" width="430" alt="设置页（浅色）"><br><sub>设置 · 浅色</sub></td>
<td align="center" valign="top"><img src="docs/screenshots/settings-dark.png" width="430" alt="设置页（深色）"><br><sub>设置 · 深色</sub></td>
</tr>
<tr>
<td align="center" valign="top"><img src="docs/screenshots/history-dark.png" width="430" alt="调用历史（文件夹逐级浏览）"><br><sub>调用历史 · 工作区 → 会话 → 技能记录</sub></td>
<td align="center" valign="top"><img src="docs/screenshots/settings-mobile-dark.png" width="170" alt="设置页（窄屏）"><br><sub>窄屏</sub></td>
</tr>
</table>

设置页与侧边栏「技能气闸」共用同一套设置：推荐门槛、探索模式、长驻留开关、保留时间，以及按「工作区 → 会话 → 技能记录」逐级浏览的调用历史。主要标题的说明收在信息图标里，悬停或聚焦才展开。

## 工作方式

```mermaid
flowchart LR
  A[用户任务] --> B{加技能会更好?}
  B -- 否 --> C[直接完成]
  B -- 是 --> D[先查已装技能]
  D -- 够用 --> C
  D -- 有缺口 --> E[检索公开市场]
  E --> F{口碑门槛}
  F -- 不达标 --> G[放弃并说明缺口]
  F -- 达标 --> H[隔离下载 + 独立静态审计]
  H -- BLOCK --> G
  H -- CLEAN / REVIEW --> I[代理逐文件复核]
  I --> J[临时激活 · 仅本会话]
  J --> K[保留窗口内可升格长驻留]
  K --> L[空闲超时 / 删除会话 / 手动清理]
```

## 功能一览

| 功能 | 说明 |
| --- | --- |
| 收益路由 | 本地判断任务是否值得找技能；标准模式保守，探索模式放宽「是否开始检索」，两者都不降低任何安全门槛 |
| 已装优先（能力卡） | `route` 自动附带 DSH 当前会话技能目录的已装候选与匹配证据；`scan-installed` 合并注册表与磁盘扫描，用磁盘能力卡回填适用场景、禁配边界、交付物与内容哈希，并为磁盘独有技能保留名额。候选只作建议，读完 `SKILL.md` 再决定，缺口才上市场 |
| 三市场检索 | 并发查询 ClawHub、skills.sh、SkillPie；合格候选按下载量、技能级星标/点赞与查询覆盖加权排序 |
| 隔离与独立审计 | 安全解包、哈希校验、路径与体积限制、静态规则检测；市场自带扫描只作旁证 |
| 逐文件复核闸门 | 代理必须读完 `SKILL.md` 与全部代码、主动文本、配置与文本文件才能激活；高危发现不可绕过 |
| 临时激活与保留窗口 | 单次任务结束后先保留（默认 5 分钟），方便改为长驻留；到期自动回收 |
| 长驻留（可选） | 同一会话跨回合复用；默认关闭，开启时需二次风险确认 |
| 回合栏与简介页 | 回合尾部显示临时技能与状态，可查看简介、切换模式、打开原技能页面 |
| 调用历史 | 本机记录按工作区 → 会话 → 技能逐级浏览，可搜索并复用已审计技能 |
| 自动清理与防误伤 | 删除会话前先核验；其他会话仍在用的副本不会被删；重启不会误清理 |
| 设置界面 | 动态保存即时生效；主要标题说明收进信息图标；遵守「减少动态效果」 |

## 快速开始

**要求**：DeepSeek Harness（桌面或 Web profile）、Python 3（仅标准库）。

1. **安装**（任选其一）
   - 插件管理器直接安装 npm 包名：`dsh-skill-airlock`（旧包 `dsh-skill-scout` 停止更新，先移除旧包再安装）
   - 从 [GitHub Releases](https://github.com/meiyoubeiwanglu/dsh-skill-airlock/releases) 下载 `.tgz` / `.zip` 后安装固定版本
   - 本地开发：把 `plugin/` 目录加入插件管理器
2. **按需调整**：打开 **设置 → 技能气闸**，可改推荐门槛、探索模式、长驻留与保留时间（默认值即推荐值）。
3. **直接提需求**：代理会自行判断是否需要技能。也可以点名，例如「用 skill-airlock 找一个做 PPT 的技能」。

## 从 Skill Scout 升级（1.8.0）

自 1.8.0 起，项目由 **Skill Scout** 更名为 **Skill Airlock**：

| 项目 | 旧名称（≤ 1.7.5） | 新名称（≥ 1.8.0） |
| --- | --- | --- |
| npm 包 | `dsh-skill-scout` | `dsh-skill-airlock` |
| 原生工具 | `skill_scout` | `skill_airlock` |
| 运行时技能 | `skill-scout` | `skill-airlock` |
| 设置入口 | 设置 → 技能侦察 | 设置 → 技能气闸 |
| 本机数据目录 | `~/.dsh/skill-scout` | `~/.dsh/skill-airlock`（旧目录仍有数据且新目录没有数据时继续沿用旧目录） |
| 环境变量 | `SKILL_SCOUT_*` | `SKILL_AIRLOCK_*`（旧变量仍可识别） |

- 卸载旧包并安装新包；旧包不再发布更新。
- 已有的隔离区与调用记录会继续使用，不会被迁移删除或丢失；想迁到新目录，在 DSH 未运行时把旧目录内容移入 `~/.dsh/skill-airlock` 即可。
- 模型调用名改为 `skill_airlock`；如果旧提示词或自定义预设里点名了 `skill-scout`，请改为 `skill-airlock`。
- 旧包留下的自定义门槛、探索模式与长驻留开关保存在旧的 `skill-scout` 配置行里，不会自动迁移到新的 `skill-airlock` 行（新行使用默认值）；升级后请在 **设置 → 技能气闸** 中核对并按需重新设置。调用历史与隔离候选不受配置行变化影响。

### 1.8.1 运行时修复

修复在真实 DSH 桌面宿主中设置页显示「只读 / 配置服务不可用」、调用历史读取失败的问题：设置页会等待稍晚加载的配置服务并在就绪后自动刷新；宿主 RPC 会等 `connection` 与 `webServer` 都可用后再注册路由，冷启动后调用历史与回合尾部条目恢复正常。界面、配置字段和历史数据格式不变。

### 1.9.0 已装技能匹配增强（技能 1.7.0）

- **先查已装更准确**：`route` 与 `scan-installed` 接入 DSH 当前会话技能目录；`scan-installed` 同时读取磁盘 `SKILL.md` 的适用场景（含 `whenToUse` frontmatter）、禁配边界、交付物、显式调用限制和内容哈希作为紧凑证据，并按 DSH 的 `project > user` 目录优先级去重。自身运行时技能不会推荐给自己。`route` 只返回注册表摘要证据且不返回本机绝对路径；`scan-installed` 会用磁盘能力卡回填同名的注册表项，最多保留 4 个磁盘独有候选名额（总上限 20）。
- **候选不是选择**：匹配分数只帮助排序；`route` 以任务词为主、建议检索词为低权重补充，弱相关候选在明显更优候选存在时会被过滤。仍须用 `skill` 工具读取完整 `SKILL.md`；`explicit_only` 是基于文本的软提示，可能漏判或误判，不是宿主强制闸门；`not_for` 边界要尊重，只有缺口才检索公开市场。
- **按交付物组织技能**：技能工作流新增轻量步骤，多交付物任务拆成 2–6 个可检查单元分别找技能，不强制给简单单元挂技能，也不另建审批流程；汇报区分“发现候选 / 临时激活 / 实际采用 / 交付验证”。

## 设置项

| 设置 | 默认 | 说明 |
| --- | --- | --- |
| 推荐下载量 | 1,000 | 低于此值的候选不会自动获得资格（范围 100–10,000,000） |
| 推荐星标 / 点赞 | 20 | 技能级评价门槛；设为 0 表示只按下载量判断 |
| 探索模式 | 关闭 | 放宽「是否开始检索」，不降低准入、审计与复核要求 |
| 长驻留模式 | 关闭 | 开启需二次风险确认；之后才允许把临时技能设为长驻留 |
| 单次临时保留时间 | 5 分钟 | 任务结束后先保留，范围 1–60 分钟 |
| 长驻留兜底时间 | 1,440 分钟 | 长驻留技能空闲超时后的兜底回收时间 |

## 安全边界

| 会做 | 不会做 |
| --- | --- |
| 只把候选暂存到 `~/.dsh/skill-airlock/quarantine`（沿用旧数据目录时为其内的 `quarantine`） | 不写入任何技能目录、不注册、不安装 |
| 校验文件哈希、拒绝路径穿越与符号链接、限制体积与文件数 | 不执行下载的代码，不自动运行候选脚本 |
| 用独立静态审计 + 代理逐文件复核作为激活门 | 不把「扫描无发现」当作安全证明 |
| 只标记并清理本会话的记录与副本 | 不删除其他会话仍在使用的副本 |
| 历史只保存技能元数据与工作区/会话标签 | 不保存任务正文、消息内容或附件 |

> 搜索关键词会发送给公开市场 API，请不要在需求里放入密钥、客户信息或私有代码。

<details>
<summary>数据位置与目录结构</summary>

| 路径 | 内容 |
| --- | --- |
| `~/.dsh/skill-airlock/quarantine/<candidate-id>/` | 隔离区候选（`report.json`、`activation.json`、`skill/`） |
| `~/.dsh/skill-airlock/turn-skills.json` | 本机临时技能调用记录（最多 200 条） |
| `plugin/` | DSH 插件：宿主、生命周期、设置界面与内置技能副本 |
| `skill/` | 随包技能源码：`SKILL.md`、Python 工具、安全策略与测试 |
| `dist/` | 历次发布包（npm tarball 与离线压缩包） |

</details>

<details>
<summary>开发与测试</summary>

```bash
cd plugin && node --test tests/*.test.mjs     # 宿主、客户端与组件行为测试
cd ../skill && python -m unittest discover -s tests   # 技能与审计工具测试
```

更详细的说明见 [插件说明](plugin/README.md)、[技能说明](skill/README.md) 与 [安全策略](skill/references/security-policy.md)。

</details>

<details>
<summary>常见问题</summary>

**简单任务会被拖慢吗？** 不会。路由是纯本地判断，问候、基础问答、简单计算、纯查询与推荐清单直接跳过。

**找不到合格技能怎么办？** 代理会说明查过哪些来源、卡在哪个条件，然后改用通用能力完成任务，不会降低门槛。

**长驻留有什么风险？** 它不增加权限，只延长暴露时间；隔离文件在激活后不会每回合重新校验哈希。建议只在确实需要多轮复用时开启。

**如何彻底清理？** 在回合栏或简介页清理单个技能；删除会话会清理该会话的记录；隔离副本在空闲超时后自动回收。

</details>

---

<div align="center">
  <sub>MIT License · <a href="https://github.com/meiyoubeiwanglu/dsh-skill-airlock/releases">Releases</a> · <a href="https://www.npmjs.com/package/dsh-skill-airlock">npm</a> · <a href="https://github.com/meiyoubeiwanglu/dsh-skill-airlock/issues">Issues</a></sub>
</div>
