window.__ModuleLoader__.load({
  id: "dsh-skill-airlock",
  factory(require) {
    const React = require("react");
    const h = React.createElement;

    const PLUGIN_VERSION = "1.8.1";
    const SECTION_ID = "skill-airlock";
    // Releases up to 1.7.5 registered the settings section under "skill-scout".
    // The host settings namespace follows the id of the running profile entry,
    // so an upgraded package that still runs under the old entry id is served
    // there; both ids are probed, the new one first.
    const LEGACY_SECTION_IDS = Object.freeze(["skill-scout"]);
    const SCOPE_KEYS = Object.freeze([
      SECTION_ID,
      ...LEGACY_SECTION_IDS,
      `include:${SECTION_ID}`,
      `include:${LEGACY_SECTION_IDS[0]}`,
      "dsh-skill-airlock",
      "dsh-skill-scout",
      `${SECTION_ID}#${SECTION_ID}`,
      `${LEGACY_SECTION_IDS[0]}#${LEGACY_SECTION_IDS[0]}`,
    ]);
    const TURN_SKILLS_CHANNEL = "/dsh-skill-airlock-turn-skills";
    const RECOMMENDED = Object.freeze({ minDownloads: 1000, minStars: 20 });
    const LIMITS = Object.freeze({
      minDownloads: { min: 100, max: 10_000_000 },
      minStars: { min: 0, max: 1_000_000 },
      tempTtlMinutes: { min: 1, max: 60 },
      longStayTtlMinutes: { min: 5, max: 43200 },
    });
    const FALLBACK_SNAPSHOT = Object.freeze({
      value: RECOMMENDED,
      writable: false,
      status: "unavailable",
    });

    const COPY = {
      zh: {
        sectionTitle: "技能气闸",
        eyebrow: "SKILL AIRLOCK / 推荐准入控制",
        title: "推荐准入条件",
        subtitle: "决定市场候选何时有资格进入隔离审计。这里只调整推荐门槛；隔离、静态审计、逐文件复核仍会照常执行。",
        scopeTitle: "技能生效范围",
        scopeHelp: "按收益决定是否开始检索：加入合适技能能让任务结果更好，就启用技能气闸并检索；不会带来实际帮助就不添加技能。默认标准判定较保守，只覆盖典型高价值任务与明确的交付物请求；开启下方探索模式后，会较大幅度放宽“是否值得检索”的判定，把更多存在改进机会的任务纳入检索，但仍跳过问候、简单计算、基础定义、纯查询等零收益场景。探索模式不会降低候选的推荐准入门槛、隔离审计、逐文件复核或激活门槛。",
        exploratoryLabel: "探索模式",
        exploratoryHint: "放宽触发判定：即使不是典型技能任务，只要存在借助技能改善结果的可能，也会先检查已装技能并检索候选；搜索信号只表示“值得看看”，没有明显增益就不添加技能。仅放宽检索触发，不降低推荐门槛、隔离审计与逐文件复核要求。",
        exploratoryOn: "已开启",
        exploratoryOff: "已关闭",
        versionLabel: "插件版本",
        loading: "正在读取当前配置…",
        enabled: "已启用",
        readOnlyShort: "只读",
        readOnly: "当前配置是只读或配置服务不可用，暂时无法保存；工具栏显示的仍是本机当前值。",
        panelTitle: "门槛账本",
        ledgerHelp: "本地 profile 配置。这里设置市场候选的推荐下载量与技能级星标/点赞门槛；低于门槛的候选不会自动进入隔离审计。单次工具调用只能提高、不能降低这里的门槛。",
        downloadsLabel: "推荐下载量",
        downloadsHint: "达到该下载或安装量的候选才可能自动获得资格；推荐值 1,000。",
        downloadsUnit: "次",
        starsLabel: "推荐星标 / 点赞",
        starsHint: "ClawHub 统计技能级星标，SkillPie 统计点赞。推荐值 20；设为 0 表示只按下载量判断。",
        starsUnit: "星标",
        recommended: "推荐",
        previewLabel: "当前草稿门槛",
        preview: "下载/安装 ≥ {downloads} · 星标/点赞 ≥ {stars}",
        previewNoStars: "下载/安装 ≥ {downloads} · 不要求星标/点赞",
        previewInvalid: "等待有效的门槛输入",
        atRecommended: "使用推荐门槛",
        relaxed: "低于推荐值，会放宽准入范围",
        strict: "高于推荐值，候选更少但更稳妥",
        save: "保存设置",
        saving: "保存并重载中…",
        discard: "放弃更改",
        reset: "恢复推荐值",
        dirty: "有未保存的更改",
        inSync: "已与宿主配置同步",
        saved: "已保存，工具与提示词已应用新设置",
        saveFailed: "保存未确认写入，配置没有生效；草稿已保留，可重试。",
        savePartial: "部分设置已生效（{fields}），其余未写入；草稿已保留，可重试。",
        invalid: "请输入 {min}–{max} 的整数",
        invalidFix: "请先修正标红的字段再保存。",
        footerNote: "保存后立即应用到工具校验、提示词与后台清理；已隔离候选和已安装技能不会被改动。",
        longLifeTitle: "临时技能生命周期",
        longLifeHelp: "任务结束后保留 · 会话清理 · 长驻留。临时技能仍不会安装到技能目录。单次任务结束后会先保留一小段时间，方便在回合栏或简介页改为长驻留；会话空闲超时后自动回收，删除会话时立即清理相关记录，并保护仍在运行或仍被其他会话引用的技能。",
        longStayLabel: "长驻留模式",
        longStayHint: "开启后，代理会判断长流程专业任务是否需要跨回合反复使用，并可将临时技能设为长驻留；也可在回合栏或简介页手动切换。关闭后不再允许设为长驻留。",
        longStayOn: "已开启",
        longStayOff: "已关闭",
        longStayConfirmTitle: "开启长驻留模式？",
        longStayRiskTitle: "开启前请确认你了解这些风险",
        longStayConfirmLead: "开启后，临时技能可在同一会话的多个回合持续使用，直到你恢复单次、清理，或会话空闲超过长驻留兜底时间。",
        longStayRiskDuration: "暴露时间更长：单次临时默认约 5 分钟后自动回收；长驻留默认空闲 24 小时才回收。若复核漏掉提示注入或逻辑后门，影响会持续更久。",
        longStayRiskIntegrity: "隔离文件在激活后不会每回合重新校验哈希；保留越久，本地文件被同用户权限进程改动后的影响时间越长。",
        longStayRiskBoundary: "不会安装或注册到技能目录，也不会获得额外权限；它仍是隔离区中的临时参考流程，是否可信取决于市场口碑、静态审计与逐文件复核。",
        longStayConfirmNote: "建议只在确实需要多轮复用同一专业技能的流程中开启，并在任务完成后恢复单次或清理。",
        longStayCancel: "保持关闭",
        longStayConfirm: "我已了解风险，开启",
        ttlShortLabel: "单次临时保留时间",
        ttlShortHint: "单次任务结束后先保留，方便改为长驻留；会话空闲且该技能没有任何活跃引用时，超过此时间自动清理。范围 1–60 分钟，默认 5。",
        ttlLongLabel: "长驻留兜底时间",
        ttlLongHint: "长驻留技能在会话空闲超过此时间后自动清理；删除会话仍然立即清理。范围 5–43200 分钟，默认 1440（24 小时）。",
        ttlUnit: "分钟",
        tailLabel: "临时技能",
        tailActive: "使用中",
        tailCleaned: "已清理",
        tailAria: "本回合临时调用的市场技能",
        tailResident: "长驻留",
        tailSingle: "单次临时",
        tailView: "查看简介",
        tailToggleResident: "设为长驻留",
        tailToggleSingle: "恢复单次临时",
        tailToggleDisabledOff: "需先在技能气闸设置开启长驻留模式",
        tailToggleDisabledCleaned: "技能已清理，无法切换",
        tailMenuAria: "临时技能操作",
        tailWorking: "处理中…",
        tailError: "操作未生效，请重试",
        tailHint: "悬停可查看简介或切换长驻留",
        detailBack: "返回技能气闸",
        detailEyebrow: "SKILL AIRLOCK / 临时技能简介",
        detailTitle: "临时技能简介",
        detailSubtitle: "查看隔离区里临时使用的技能。它不会安装或注册到技能目录。",
        detailDescription: "技能简介",
        detailNoDescription: "该技能未提供可展示的简介。",
        detailSource: "原技能页面",
        detailOpenSource: "打开原技能页面",
        detailTarget: "技能目标",
        detailMode: "使用模式",
        detailStatus: "当前状态",
        detailActivated: "激活时间",
        detailLastUsed: "最近使用",
        detailExpiry: "空闲兜底",
        detailExpiryValue: "任务结束后保留约 {minutes} 分钟；空闲超时自动清理",
        detailModeSingleValue: "单次临时",
        detailModeResidentValue: "长驻留",
        detailStatusActive: "使用中",
        detailStatusCleaned: "已清理",
        detailToggleToResident: "设为长驻留",
        detailToggleToSingle: "恢复单次临时",
        detailToggleBusy: "切换中…",
        detailToggleOffHint: "长驻留模式当前关闭；返回技能气闸的设置中开启后才能设为长驻留。",
        detailToggleCleanedHint: "该临时技能已清理，不能再切换模式。",
        detailMissing: "找不到这条临时技能记录。",
        detailLoading: "正在读取技能简介…",
        detailReadOnly: "当前无法读取技能简介。",
        detailGone: "该临时技能记录已不存在（可能已清理，或所属会话已删除）。",
        detailExternalNote: "原技能页面在新窗口打开，内容属于外部来源。",
        workspaceTitle: "技能气闸",
        workspaceSubtitle: "查看临时技能简介与推荐准入设置。",
        workspaceBack: "返回对话",
        workspaceRefresh: "刷新",
        historyTitle: "临时技能调用历史",
        historyHelp: "按「工作区 → 会话 → 技能记录」逐级浏览。历史来自本机临时技能激活记录，最多 200 条；账本只保存技能元数据，不保存原始任务文本，但会显示宿主提供的会话标题（可能由首条消息生成）与工作区路径。搜索会跨全部工作区查找；打开简介复用技能前仍会重新走审计与激活流程。",
        historyHelpAria: "临时技能调用历史说明",
        historySearchPlaceholder: "搜索技能、来源、简介、会话或工作区…",
        historySearchAria: "搜索临时技能调用历史",
        historyCountAll: "共 {count} 条记录",
        historyCountSearch: "找到 {count} 条记录",
        historyLoading: "正在读取调用历史…",
        historyEmpty: "还没有临时技能调用记录。",
        historyNoMatch: "没有匹配的临时技能记录。",
        historyLoadError: "读取调用历史失败，稍后重试。",
        historyActive: "使用中",
        historyCleaned: "已清理",
        historyResident: "长驻留",
        historySingle: "单次临时",
        historyOpenHint: "打开这条技能的简介",
        historyRefresh: "刷新历史",
        historyRefreshing: "刷新中…",
        historySource: "来源",
        historyUnassignedWorkspace: "未归属工作区",
        historySessionFallback: "会话 {id}",
        historyUnknownSession: "未知会话",
        historyWorkspaceFolderMeta: "{sessions} 个会话 · {records} 条记录",
        historySessionFolderMeta: "{records} 条记录",
        historySessionActiveMeta: "{active} 条使用中",
        historyBreadcrumbAria: "历史浏览路径",
        historyBreadcrumbRoot: "全部工作区",
        historySearchContext: "搜索结果 · 全部工作区",
      },
      en: {
        sectionTitle: "Skill Airlock",
        eyebrow: "SKILL AIRLOCK / ROUTING CONTROL",
        title: "Recommendation floors",
        subtitle: "Decide when a marketplace candidate is eligible for quarantined review. These thresholds do not skip isolation, static audit, or file-by-file code review.",
        scopeTitle: "Skill trigger scope",
        scopeHelp: "Decide by expected benefit whether to start searching: if adding an appropriate skill could make the task result better, activate Skill Airlock and search; if it would add no real value, do not add a skill. Standard judgment stays conservative and covers typical high-value tasks and explicit deliverable requests. Turning on Exploration mode below significantly relaxes the 'worth searching' threshold so more tasks with a plausible improvement opportunity are checked, while greetings, simple arithmetic, basic definitions, and pure lookups still gain nothing and are skipped. Exploration mode never lowers recommendation floors, isolation, static audit, file-by-file review, or activation gates.",
        exploratoryLabel: "Exploration mode",
        exploratoryHint: "Relaxes the trigger: even outside typical skill categories, if a skill could plausibly improve the result, first check installed skills and search candidates. A search signal only means 'worth checking'; if nothing clearly helps, do not add a skill. Only the search trigger is relaxed—recommendation floors, isolation, audit, and file-by-file review are unchanged.",
        exploratoryOn: "On",
        exploratoryOff: "Off",
        versionLabel: "Plugin version",
        loading: "Reading current configuration…",
        enabled: "Enabled",
        readOnlyShort: "Read-only",
        readOnly: "Configuration is read-only or the form service is unavailable. Values below still reflect the active host configuration.",
        panelTitle: "Threshold ledger",
        ledgerHelp: "Local profile configuration. Set the recommended downloads/installs and skill-level stars/likes floors; candidates below a floor do not automatically qualify for quarantined review. A single tool call may raise these floors but never lower them.",
        downloadsLabel: "Recommended downloads",
        downloadsHint: "A candidate needs at least this many downloads or installs to qualify automatically. Recommended: 1,000.",
        downloadsUnit: "downloads",
        starsLabel: "Recommended stars / likes",
        starsHint: "ClawHub uses skill-level stars; SkillPie uses likes. Recommended: 20. Set to 0 to judge by downloads alone.",
        starsUnit: "stars",
        recommended: "Recommended",
        previewLabel: "Current draft floor",
        preview: "downloads/installs ≥ {downloads} · stars/likes ≥ {stars}",
        previewNoStars: "downloads/installs ≥ {downloads} · no star/like requirement",
        previewInvalid: "Waiting for valid floor inputs",
        atRecommended: "Using recommended floors",
        relaxed: "Below recommended values; admission is broader",
        strict: "Above recommended values; fewer candidates, stricter admission",
        save: "Save settings",
        saving: "Saving and reloading…",
        discard: "Discard changes",
        reset: "Restore recommended",
        dirty: "Unsaved changes",
        inSync: "Synced with host configuration",
        saved: "Saved. Tools and guidance now use the new settings.",
        saveFailed: "Save was not confirmed; configuration did not change. Your draft is kept for retry.",
        savePartial: "Some settings took effect ({fields}); the rest were not written. Your draft is kept for retry.",
        invalid: "Enter a whole number from {min} to {max}",
        invalidFix: "Fix the highlighted fields before saving.",
        footerNote: "Saving applies immediately to tool validation, prompts and background cleanup; quarantined candidates and installed skills are untouched.",
        longLifeTitle: "Temporary skill lifecycle",
        longLifeHelp: "Post-task retention · session cleanup · long-stay. Temporary skills are never installed into skill directories. A single-task skill is kept briefly after its task ends so it can be promoted to long-stay from the session bar or details page; an idle timeout reclaims it, deleting the session cleans its records, and skills still running or referenced by another session are protected.",
        longStayLabel: "Long-stay mode",
        longStayHint: "When enabled, the agent may keep a temporary skill for a long-horizon professional task that genuinely spans multiple turns, and you can toggle it from the session bar or details page. When disabled, long-stay cannot be enabled.",
        longStayOn: "On",
        longStayOff: "Off",
        longStayConfirmTitle: "Turn on long-stay mode?",
        longStayRiskTitle: "Confirm that you understand the risks",
        longStayConfirmLead: "When enabled, a temporary skill can stay usable for multiple turns in the same session until you switch it back, clean it up, or the session stays idle past the long-stay timeout.",
        longStayRiskDuration: "Longer exposure: a single-task skill is normally reclaimed after about 5 idle minutes, while long-stay defaults to 24 idle hours. If review missed prompt injection or a logic backdoor, its influence lasts much longer.",
        longStayRiskIntegrity: "Quarantined files are not re-hashed on every turn after activation; the longer retention lasts, the longer a same-user local modification could influence later turns.",
        longStayRiskBoundary: "It is still never installed or registered and gains no extra permissions. It remains a temporary reference from quarantine; trust still depends on marketplace reputation, static audit, and file-by-file review.",
        longStayConfirmNote: "Enable it only for workflows that genuinely reuse the same professional skill across multiple turns, and restore single-use or clean up when the task is done.",
        longStayCancel: "Keep it off",
        longStayConfirm: "I understand the risks; enable",
        ttlShortLabel: "Single-task retention",
        ttlShortHint: "Kept after a single task ends so it can be promoted to long-stay; cleaned after this many idle minutes once no active reference remains. Range 1–60; default 5.",
        ttlLongLabel: "Long-stay idle fallback",
        ttlLongHint: "Clean a long-stay skill after the session has been idle this long; deleting the session still cleans immediately. Range 5–43200; default 1440 (24 hours).",
        ttlUnit: "min",
        tailLabel: "Temporary skills",
        tailActive: "in use",
        tailCleaned: "cleaned",
        tailAria: "Marketplace skills temporarily used in this turn",
        tailResident: "Long-stay",
        tailSingle: "Single-use",
        tailView: "View details",
        tailToggleResident: "Switch to long-stay",
        tailToggleSingle: "Switch to single-use",
        tailToggleDisabledOff: "Enable long-stay mode in Skill Airlock settings first",
        tailToggleDisabledCleaned: "Skill is cleaned; mode cannot be changed",
        tailMenuAria: "Temporary skill actions",
        tailWorking: "Working…",
        tailError: "Change did not take effect; try again",
        tailHint: "Hover for details or to toggle long-stay",
        detailBack: "Back to Skill Airlock",
        detailEyebrow: "SKILL AIRLOCK / TEMPORARY SKILL DETAILS",
        detailTitle: "Temporary skill details",
        detailSubtitle: "Inspect the marketplace skill used temporarily from quarantine. It is never installed or registered in your skill catalog.",
        detailDescription: "Description",
        detailNoDescription: "This skill did not provide a description.",
        detailSource: "Original skill page",
        detailOpenSource: "Open original skill page",
        detailTarget: "Target",
        detailMode: "Usage mode",
        detailStatus: "Status",
        detailActivated: "Activated",
        detailLastUsed: "Last used",
        detailExpiry: "Idle fallback",
        detailExpiryValue: "Kept about {minutes} min after the task ends; cleaned on idle timeout",
        detailModeSingleValue: "Single-use",
        detailModeResidentValue: "Long-stay",
        detailStatusActive: "In use",
        detailStatusCleaned: "Cleaned",
        detailToggleToResident: "Switch to long-stay",
        detailToggleToSingle: "Switch to single-use",
        detailToggleBusy: "Switching…",
        detailToggleOffHint: "Long-stay mode is off. Turn it on in Skill Airlock settings before switching.",
        detailToggleCleanedHint: "This temporary skill is already cleaned; its mode cannot be changed.",
        detailMissing: "This temporary skill record could not be found.",
        detailLoading: "Reading skill details…",
        detailReadOnly: "Skill details are currently unavailable.",
        detailGone: "This temporary skill record no longer exists (it may have been cleaned up, or its session was deleted).",
        detailExternalNote: "The original skill page opens in a new window and is external content.",
        workspaceTitle: "Skill Airlock",
        workspaceSubtitle: "Inspect temporary skill details and recommendation settings.",
        workspaceBack: "Back to conversation",
        workspaceRefresh: "Refresh",
        historyTitle: "Temporary skill history",
        historyHelp: "Browse local temporary skill records as Workspace → Session → skill record. History keeps up to 200 entries; the ledger stores skill metadata only and never raw task text, but it does show the session title supplied by the host (which may be generated from the first message) and the workspace path. Search looks across all workspaces; opening a skill for reuse still goes through audit and activation again.",
        historyHelpAria: "About temporary skill history",
        historySearchPlaceholder: "Search skill, source, description, session or workspace…",
        historySearchAria: "Search temporary skill history",
        historyCountAll: "{count} records",
        historyCountSearch: "{count} matches",
        historyLoading: "Reading history…",
        historyEmpty: "No temporary skill activations have been recorded yet.",
        historyNoMatch: "No temporary skill records match this search.",
        historyLoadError: "Could not read activation history. Try again later.",
        historyActive: "In use",
        historyCleaned: "Cleaned",
        historyResident: "Long-stay",
        historySingle: "Single-use",
        historyOpenHint: "Open this skill's details",
        historyRefresh: "Refresh history",
        historyRefreshing: "Refreshing…",
        historySource: "Source",
        historyUnassignedWorkspace: "No workspace",
        historySessionFallback: "Session {id}",
        historyUnknownSession: "Unknown session",
        historyWorkspaceFolderMeta: "{sessions} sessions · {records} records",
        historySessionFolderMeta: "{records} records",
        historySessionActiveMeta: "{active} in use",
        historyBreadcrumbAria: "History path",
        historyBreadcrumbRoot: "All workspaces",
        historySearchContext: "Search results · all workspaces",
      },
    };

    const CSS = `
      .dsc-root {
        --dsc-line: var(--dsw-alias-border-l1, transparent);
        --dsc-strong-line: var(--dsw-alias-border-l2, transparent);
        --dsc-text: var(--dsw-alias-label-primary, inherit);
        --dsc-muted: var(--dsw-alias-label-secondary, inherit);
        --dsc-faint: var(--dsw-alias-label-secondary, inherit);
        --dsc-brand: var(--dsw-alias-brand-primary, #d99a2b);
        --dsc-brand-soft: color-mix(in srgb, var(--dsc-brand) 12%, transparent);
        --dsc-brand-line: color-mix(in srgb, var(--dsc-brand) 36%, transparent);
        --dsc-ok: var(--dsw-alias-state-success-primary, #34d399);
        --dsc-warn: var(--dsw-alias-state-warn-primary, #fbbf24);
        --dsc-err: var(--dsw-alias-state-error-primary, #f87171);
        color: var(--dsc-text);
        display: grid;
        gap: 18px;
        width: 100%;
        max-width: 880px;
        padding: 0 0 28px;
        box-sizing: border-box;
        font-family: inherit;
      }
      .dsc-root *, .dsc-root *::before, .dsc-root *::after { box-sizing: border-box; }
      .dsc-root button, .dsc-root input { font: inherit; }
      .dsc-hero {
        position: relative;
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: end;
        gap: 24px;
        padding: 26px 26px 24px 30px;
        border: 1px solid var(--dsc-line);
        border-radius: 20px;
        overflow: hidden;
        background:
          radial-gradient(120% 150% at 100% 0%, var(--dsc-brand-soft), transparent 62%),
          linear-gradient(135deg, var(--dsw-alias-bg-layer-1, transparent), var(--dsw-alias-bg-layer-2, transparent));
        background-size: 220% 220%;
        background-position: 0% 50%;
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, .05), 0 20px 44px -34px rgba(0, 0, 0, .5);
        transition: border-color .24s ease, box-shadow .24s ease;
      }
      .dsc-hero:hover { border-color: var(--dsc-strong-line); box-shadow: inset 0 1px 0 rgba(255, 255, 255, .05), 0 24px 48px -30px color-mix(in srgb, var(--dsc-brand) 45%, transparent); }
      .dsc-hero::before {
        content: "";
        position: absolute;
        inset: 0 auto 0 0;
        width: 5px;
        background: linear-gradient(180deg, var(--dsc-brand), color-mix(in srgb, var(--dsc-brand) 20%, transparent));
        box-shadow: 0 0 22px var(--dsc-brand-soft);
        opacity: .92;
      }
      .dsc-hero::after {
        content: "";
        position: absolute;
        right: -70px;
        top: -110px;
        width: 220px;
        height: 220px;
        border-radius: 50%;
        border: 1px solid var(--dsc-strong-line);
        background: radial-gradient(circle at 35% 35%, color-mix(in srgb, var(--dsc-brand) 18%, transparent), transparent 68%);
        box-shadow: 0 0 70px -12px var(--dsc-brand-soft);
        opacity: .6;
        pointer-events: none;
      }
      .dsc-hero-main { position: relative; z-index: 1; display: grid; gap: 9px; min-width: 0; }
      .dsc-eyebrow {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        width: fit-content;
        margin: 0;
        padding: 4px 11px 4px 8px;
        border: 1px solid var(--dsc-line);
        border-radius: 999px;
        background: color-mix(in srgb, var(--dsw-alias-bg-base, transparent) 70%, transparent);
        font-family: ui-monospace, "Cascadia Mono", "SFMono-Regular", Consolas, monospace;
        font-size: 10px;
        line-height: 1.4;
        letter-spacing: .14em;
        color: var(--dsc-muted);
      }
      .dsc-mark { flex: none; display: inline-flex; color: var(--dsw-alias-brand-primary, currentColor); }
      .dsc-title {
        margin: 0;
        font-size: clamp(22px, 3vw, 30px);
        line-height: 1.15;
        font-weight: 680;
        letter-spacing: -.03em;
        color: var(--dsc-text);
      }
      .dsc-subtitle {
        margin: 0;
        max-width: 64ch;
        font-size: 13px;
        line-height: 1.65;
        color: var(--dsc-muted);
      }
      .dsc-version {
        position: relative;
        z-index: 1;
        display: grid;
        gap: 4px;
        align-content: center;
        min-width: 132px;
        padding: 12px 16px;
        border: 1px solid var(--dsc-strong-line);
        border-radius: 14px;
        background: color-mix(in srgb, var(--dsw-alias-bg-base, transparent) 82%, transparent);
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, .06);
        transition: transform .24s cubic-bezier(.16, 1, .3, 1), box-shadow .24s ease, border-color .24s ease;
      }
      .dsc-version:hover { transform: translateY(-2px); border-color: var(--dsc-brand-line); box-shadow: inset 0 1px 0 rgba(255, 255, 255, .06), 0 12px 26px -18px var(--dsc-brand); }
      .dsc-version small {
        font-size: 10px;
        letter-spacing: .06em;
        color: var(--dsc-muted);
      }
      .dsc-version strong {
        font-family: ui-monospace, "Cascadia Mono", "SFMono-Regular", Consolas, monospace;
        font-size: 19px;
        line-height: 1.2;
        font-weight: 650;
        letter-spacing: -.02em;
        font-variant-numeric: tabular-nums;
        color: var(--dsc-text);
      }
      .dsc-banner {
        display: flex;
        gap: 10px;
        align-items: flex-start;
        padding: 11px 14px;
        border: 1px solid var(--dsc-strong-line);
        border-radius: 12px;
        font-size: 12px;
        line-height: 1.6;
        color: var(--dsc-muted);
        background: var(--dsw-alias-bg-layer-2, transparent);
      }
      .dsc-panel {
        position: relative;
        overflow: hidden;
        border: 1px solid var(--dsc-line);
        border-radius: 16px;
        background: var(--dsw-alias-bg-layer-1, transparent);
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, .04), 0 16px 36px -32px rgba(0, 0, 0, .5);
        transition: border-color .24s ease, box-shadow .24s ease;
      }
      .dsc-panel:hover { border-color: var(--dsc-strong-line); box-shadow: inset 0 1px 0 rgba(255, 255, 255, .04), 0 20px 42px -30px rgba(0, 0, 0, .55); }
      .dsc-panel-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 14px;
        padding: 14px 22px;
        border-bottom: 1px solid var(--dsc-line);
        background: linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-bg-layer-2, transparent) 60%, transparent), transparent);
      }
      .dsc-panel-heading { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; min-width: 0; }
      .dsc-panel-title { font-size: 13.5px; font-weight: 660; letter-spacing: -.005em; color: var(--dsc-text); }
      .dsc-panel-meta {
        font-family: ui-monospace, "Cascadia Mono", "SFMono-Regular", Consolas, monospace;
        font-size: 10px;
        letter-spacing: .04em;
        color: var(--dsc-faint);
      }
      .dsc-state {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        flex: none;
        font-size: 11px;
        color: var(--dsc-muted);
      }
      .dsc-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: var(--dsw-alias-state-idle-primary, currentColor);
      }
      .dsc-state[data-live="true"] .dsc-dot { background: var(--dsw-alias-state-success-primary, currentColor); }
      .dsc-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .dsc-field { padding: 20px 22px 22px; min-width: 0; border-bottom: 1px solid var(--dsc-line); }
      .dsc-field + .dsc-field { border-left: 1px solid var(--dsc-line); }
      .dsc-field-label {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        margin: 0 0 12px;
        font-size: 13px;
        line-height: 1.4;
        font-weight: 620;
        color: var(--dsc-text);
      }
      .dsc-recommended {
        flex: none;
        padding: 2px 9px;
        border: 1px solid var(--dsc-line);
        border-radius: 999px;
        background: var(--dsw-alias-bg-layer-2, transparent);
        font-family: ui-monospace, "Cascadia Mono", "SFMono-Regular", Consolas, monospace;
        font-size: 10px;
        font-weight: 500;
        letter-spacing: .02em;
        color: var(--dsc-muted);
      }
      .dsc-input-row {
        display: flex;
        align-items: center;
        gap: 8px;
        height: 46px;
        padding: 0 13px 0 0;
        border: 1px solid var(--dsc-strong-line);
        border-radius: 12px;
        background: var(--dsw-alias-bg-base, transparent);
        transition: border-color .16s ease, box-shadow .16s ease;
      }
      .dsc-input {
        flex: 1 1 auto;
        min-width: 0;
        height: 100%;
        padding: 0 13px;
        border: 0;
        border-radius: 12px 0 0 12px;
        background: transparent;
        color: var(--dsc-text);
        font-size: 18px;
        line-height: 1.2;
        font-weight: 650;
        font-variant-numeric: tabular-nums;
        outline: none;
      }
      .dsc-input[aria-invalid="true"] { color: var(--dsc-err); }
      .dsc-input:disabled { opacity: .58; cursor: not-allowed; }
      .dsc-unit { flex: none; font-size: 12px; color: var(--dsc-muted); }
      .dsc-hint { margin: 9px 0 0; font-size: 12px; line-height: 1.65; color: var(--dsc-muted); }
      .dsc-error { margin: 6px 0 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-state-error-primary, currentColor); }
      .dsc-preview {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 10px 16px;
        margin: 0 22px 18px;
        padding: 12px 14px;
        border: 1px dashed var(--dsc-strong-line);
        border-radius: 12px;
        background: color-mix(in srgb, var(--dsw-alias-bg-layer-2, transparent) 72%, transparent);
        font-family: ui-monospace, "Cascadia Mono", "SFMono-Regular", Consolas, monospace;
        font-size: 12px;
        line-height: 1.6;
        font-variant-numeric: tabular-nums;
      }
      .dsc-preview small { font-family: inherit; font-size: 10px; letter-spacing: .06em; color: var(--dsc-muted); text-transform: uppercase; }
      .dsc-preview strong { display: inline-block; margin-left: 6px; padding: 2px 9px; border-radius: 8px; background: var(--dsc-brand-soft); color: var(--dsc-text); font-weight: 620; }
      .dsc-preview-note { font-family: inherit; font-size: 11px; color: var(--dsc-muted); }
      .dsc-preview-note[data-tone="warn"] { color: var(--dsw-alias-state-warn-primary, currentColor); }
      .dsc-footer { display: grid; gap: 14px; padding: 18px 22px 22px; }
      .dsc-feedback {
        display: flex;
        align-items: center;
        gap: 8px;
        min-height: 22px;
        margin: 0;
        font-size: 12px;
        line-height: 1.55;
        color: var(--dsc-muted);
      }
      .dsc-feedback::before { content: ""; flex: none; width: 6px; height: 6px; border-radius: 50%; background: currentColor; opacity: .5; }
      .dsc-feedback[data-tone="success"] { color: var(--dsc-ok); }
      .dsc-feedback[data-tone="success"]::before { content: "✓"; width: auto; height: auto; background: none; opacity: 1; font-weight: 700; }
      .dsc-feedback[data-tone="error"] { color: var(--dsc-err); }
      .dsc-feedback[data-tone="error"]::before, .dsc-feedback[data-tone="warn"]::before { content: "!"; display: inline-flex; align-items: center; justify-content: center; width: 14px; height: 14px; border: 1px solid currentColor; border-radius: 50%; background: none; opacity: 1; font-size: 9px; font-weight: 700; }
      .dsc-feedback[data-tone="warn"] { color: var(--dsc-warn); }
      .dsc-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 9px; }
      .dsc-button {
        min-height: 42px;
        padding: 0 18px;
        border: 1px solid var(--dsc-strong-line);
        border-radius: 12px;
        background: transparent;
        color: var(--dsc-text);
        font-size: 13px;
        line-height: 1.2;
        font-weight: 600;
        cursor: pointer;
        transition: transform .16s ease, background .16s ease, border-color .16s ease, opacity .16s ease;
      }
      .dsc-button:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2, transparent); border-color: var(--dsw-alias-label-secondary, var(--dsc-strong-line)); transform: translateY(-1px); }
      .dsc-button:active:not(:disabled) { transform: translateY(0); }
      .dsc-button:focus-visible { outline: 2px solid var(--dsc-brand); outline-offset: 2px; }
      .dsc-button:disabled { opacity: .45; cursor: not-allowed; }
      .dsc-button-primary {
        position: relative;
        overflow: hidden;
        border-color: var(--dsw-alias-brand-primary, currentColor);
        background: linear-gradient(180deg, color-mix(in srgb, var(--dsc-brand) 20%, transparent), color-mix(in srgb, var(--dsc-brand) 8%, transparent));
        color: var(--dsw-alias-label-primary, inherit);
        box-shadow: inset 0 -3px 0 0 var(--dsw-alias-brand-primary, currentColor), 0 12px 24px -20px var(--dsc-brand);
        font-weight: 700;
      }
      .dsc-button-primary:hover:not(:disabled) { background: linear-gradient(180deg, color-mix(in srgb, var(--dsc-brand) 28%, transparent), color-mix(in srgb, var(--dsc-brand) 12%, transparent)); }
      .dsc-footer-note { margin: 0; font-size: 11px; line-height: 1.6; color: var(--dsc-faint); }
      .dsc-loading { display: flex; align-items: center; gap: 12px; padding: 24px 20px; font-size: 13px; color: var(--dsc-muted); }
      .dsc-skeleton { width: 16px; height: 16px; flex: none; border-radius: 50%; border: 2px solid var(--dsc-strong-line); border-top-color: var(--dsw-alias-brand-primary, currentColor); }
      .dsc-switch-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; padding: 18px 22px; border-bottom: 1px solid var(--dsc-line); transition: background .18s ease; }
      .dsc-switch-row:hover { background: color-mix(in srgb, var(--dsw-alias-bg-layer-2, transparent) 45%, transparent); }
      .dsc-switch-copy { display: grid; gap: 6px; min-width: 0; }
      .dsc-switch-title { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; font-size: 13px; line-height: 1.4; font-weight: 600; color: var(--dsc-text); }
      .dsc-switch-state { padding: 2px 9px; border: 1px solid var(--dsc-strong-line); border-radius: 999px; font-size: 10px; font-weight: 550; color: var(--dsc-muted); transition: color .18s ease, border-color .18s ease, background .18s ease; }
      .dsc-switch-state[data-on="true"] { border-color: var(--dsc-brand-line); background: var(--dsc-brand-soft); color: var(--dsc-brand); }
      .dsc-switch { position: relative; flex: none; display: inline-flex; align-items: center; width: 46px; height: 26px; cursor: pointer; }
      .dsc-switch input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
      .dsc-switch-track { position: relative; width: 46px; height: 26px; border: 1px solid var(--dsc-strong-line); border-radius: 999px; background: var(--dsw-alias-bg-layer-2, transparent); transition: background .22s ease, border-color .22s ease, box-shadow .22s ease; }
      .dsc-switch-track::after { content: ""; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%; background: var(--dsw-alias-label-secondary, currentColor); transition: transform .24s cubic-bezier(.34, 1.56, .64, 1), background .22s ease; }
      .dsc-switch input:checked + .dsc-switch-track { border-color: var(--dsw-alias-brand-primary, currentColor); background: color-mix(in srgb, var(--dsw-alias-brand-primary, #d99a2b) 28%, transparent); box-shadow: 0 0 0 4px color-mix(in srgb, var(--dsw-alias-brand-primary, #d99a2b) 16%, transparent); }
      .dsc-switch input:checked + .dsc-switch-track::after { transform: translateX(20px); background: var(--dsw-alias-brand-primary, currentColor); }
      .dsc-switch input:focus-visible + .dsc-switch-track { outline: 2px solid var(--dsw-alias-brand-primary, currentColor); outline-offset: 2px; }
      .dsc-switch input:disabled + .dsc-switch-track { opacity: .48; cursor: not-allowed; }
      .dsc-ttl-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .dsc-ttl-grid .dsc-field { border-bottom: 0; }
      .dsc-panel-heading::before { content: ""; flex: none; width: 3px; height: 15px; border-radius: 2px; background: linear-gradient(180deg, var(--dsc-brand), color-mix(in srgb, var(--dsc-brand) 25%, transparent)); }
      .dsc-input-row:hover { border-color: var(--dsw-alias-label-secondary, var(--dsc-strong-line)); }
      .dsc-input-row:focus-within { border-color: var(--dsc-brand); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsc-brand) 22%, transparent); }
      .dsc-input-row:has(.dsc-input[aria-invalid="true"]) { border-color: var(--dsc-err); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsc-err) 18%, transparent); }
      .dsc-help-title { display: inline-flex; align-items: center; flex: 0 0 auto; gap: 7px; max-width: 100%; margin: -2px -4px; padding: 2px 4px; border-radius: 6px; white-space: nowrap; cursor: help; outline: none; }
      .dsc-help-title:focus-visible { box-shadow: 0 0 0 2px var(--dsw-alias-brand-primary, currentColor); }
      .dsc-tip-mark { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 15px; height: 15px; border: 1px solid var(--dsc-strong-line, rgba(128, 128, 128, .42)); border-radius: 50%; font-family: ui-monospace, "Cascadia Mono", Consolas, monospace; font-size: 10px; line-height: 1; font-weight: 600; color: var(--dsc-muted, var(--dsw-alias-label-secondary, inherit)); transition: color .18s ease, border-color .18s ease, background .18s ease; }
      .dsc-help-title:hover .dsc-tip-mark, .dsc-help-title:focus-within .dsc-tip-mark { color: var(--dsw-alias-brand-primary, currentColor); border-color: var(--dsw-alias-brand-primary, currentColor); background: color-mix(in srgb, var(--dsw-alias-brand-primary, #d99a2b) 13%, transparent); }
      .dsc-help-layer { position: fixed; inset: 0; z-index: 2147483000; pointer-events: none; }
      .dsc-root > .dsc-help-layer { animation: none; }
      .dsc-help-tooltip { position: fixed; z-index: 2147483000; display: block; padding: 12px 14px; border: 1px solid rgba(255, 255, 255, .18); border-radius: 12px; background: #161b18; color: #f2f5f1; box-shadow: 0 14px 36px rgba(0, 0, 0, .5); font-family: inherit; font-size: 12px; font-weight: 400; line-height: 1.7; letter-spacing: 0; white-space: normal; text-align: left; pointer-events: auto; }
      .dsc-history-body { display: grid; gap: 10px; padding: 16px 20px 20px; }
      .dsc-history-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
      .dsc-history-search { flex: 1 1 220px; min-width: 0; height: 38px; padding: 0 12px; border: 1px solid var(--dsc-strong-line); border-radius: 10px; background: var(--dsw-alias-bg-base, transparent); color: var(--dsc-text); font-size: 12px; outline: none; transition: border-color .18s ease, box-shadow .18s ease; }
      .dsc-history-search:focus-visible { border-color: var(--dsw-alias-brand-primary, currentColor); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary, #d99a2b) 22%, transparent); }
      .dsc-history-count { font-size: 11px; color: var(--dsc-muted); white-space: nowrap; }
      .dsc-sr-only { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap; border: 0; }
      .dsc-history-breadcrumb { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; min-width: 0; font-size: 11px; line-height: 1.5; color: var(--dsc-muted); }
      .dsc-history-crumb { max-width: min(100%, 340px); padding: 3px 7px; border: 0; border-radius: 6px; background: transparent; color: inherit; cursor: pointer; font: inherit; line-height: 1.45; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; transition: background .16s ease, color .16s ease; }
      .dsc-history-crumb:hover { color: var(--dsc-text); background: var(--dsw-alias-bg-layer-2, transparent); }
      .dsc-history-crumb[aria-current="page"] { color: var(--dsc-text); font-weight: 600; cursor: default; }
      .dsc-history-crumb[aria-current="page"]:hover { background: transparent; }
      .dsc-history-crumb-sep { flex: none; opacity: .45; user-select: none; }
      .dsc-folder-list { display: grid; gap: 6px; }
      .dsc-folder-row { display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto; align-items: center; gap: 11px; width: 100%; padding: 11px 12px; border: 1px solid var(--dsc-line); border-radius: 12px; background: transparent; color: inherit; text-align: left; cursor: pointer; font: inherit; transition: background .18s ease, border-color .18s ease, transform .18s ease; }
      .dsc-folder-row:hover, .dsc-folder-row:focus-visible { background: var(--dsw-alias-bg-layer-2, transparent); border-color: var(--dsc-strong-line); outline: none; transform: translateX(3px); }
      .dsc-folder-icon { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 34px; height: 34px; border: 1px solid var(--dsc-brand-line); border-radius: 10px; background: linear-gradient(145deg, color-mix(in srgb, var(--dsc-brand) 20%, transparent), color-mix(in srgb, var(--dsc-brand) 6%, transparent)); color: var(--dsc-brand); }
      .dsc-folder-main { display: grid; gap: 2px; min-width: 0; }
      .dsc-folder-title { font-size: 12.5px; line-height: 1.45; font-weight: 600; color: var(--dsc-text); overflow-wrap: anywhere; }
      .dsc-folder-sub { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ui-monospace, "Cascadia Mono", Consolas, monospace; font-size: 10px; color: var(--dsc-muted); }
      .dsc-folder-meta { display: grid; justify-items: end; gap: 2px; font-size: 10.5px; line-height: 1.5; color: var(--dsc-muted); text-align: right; white-space: nowrap; }
      .dsc-folder-meta strong { font-size: 10.5px; font-weight: 600; color: var(--dsc-text); }
      .dsc-folder-active { color: var(--dsw-alias-state-success-primary, currentColor); font-size: 10px; }
      .dsc-folder-chevron { display: inline-flex; color: var(--dsc-muted); opacity: .72; transition: transform .18s ease, opacity .18s ease, color .18s ease; }
      .dsc-folder-row:hover .dsc-folder-chevron, .dsc-folder-row:focus-visible .dsc-folder-chevron { transform: translateX(2px); opacity: 1; color: var(--dsw-alias-brand-primary, currentColor); }
      .dsc-history-list { display: grid; gap: 6px; }
      .dsc-history-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: start; gap: 10px; width: 100%; padding: 10px 12px; border: 1px solid var(--dsc-line); border-radius: 10px; background: transparent; color: inherit; text-align: left; cursor: pointer; font: inherit; transition: background .18s ease, border-color .18s ease, transform .18s ease; }
      .dsc-history-row:hover, .dsc-history-row:focus-visible { background: var(--dsw-alias-bg-layer-2, transparent); border-color: var(--dsc-strong-line); outline: none; transform: translateX(2px); }
      .dsc-history-main { display: grid; gap: 3px; min-width: 0; }
      .dsc-history-name { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; }
      .dsc-history-context { display: block; font-size: 10.5px; line-height: 1.5; color: var(--dsc-muted); overflow-wrap: anywhere; }
      .dsc-history-target { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ui-monospace, "Cascadia Mono", Consolas, monospace; font-size: 10px; color: var(--dsc-muted); }
      .dsc-history-desc { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: 11px; line-height: 1.55; color: var(--dsc-muted); }
      .dsc-history-side { display: grid; justify-items: end; gap: 4px; font-size: 10px; color: var(--dsc-muted); white-space: nowrap; }
      .dsc-history-badge { display: inline-flex; padding: 1px 6px; border: 1px solid var(--dsc-strong-line); border-radius: 999px; font-size: 10px; line-height: 15px; font-weight: 500; color: var(--dsc-muted); }
      .dsc-history-badge[data-tone="active"] { color: var(--dsw-alias-state-success-primary, currentColor); }
      .dsc-history-badge[data-tone="resident"] { color: var(--dsw-alias-brand-primary, currentColor); }
      .dsc-history-empty { margin: 0; padding: 14px 4px; font-size: 12px; color: var(--dsc-muted); }
      .dsc-modal-backdrop {
        --dsc-line: var(--dsw-alias-border-l1, rgba(128, 128, 128, .28));
        --dsc-strong-line: var(--dsw-alias-border-l2, rgba(128, 128, 128, .42));
        --dsc-text: var(--dsw-alias-label-primary, inherit);
        --dsc-muted: var(--dsw-alias-label-secondary, inherit);
        --dsc-faint: var(--dsw-alias-label-secondary, inherit);
        position: fixed; inset: 0; z-index: 2147483100; display: flex; align-items: center; justify-content: center; padding: 24px; background: rgba(0, 0, 0, .48); backdrop-filter: blur(3px);
      }
      .dsc-modal { width: min(580px, 100%); max-height: min(84vh, 720px); overflow: auto; display: grid; gap: 14px; padding: 22px; border: 1px solid var(--dsc-strong-line); border-radius: 18px; background: var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-base, #1f1f1f)); color: var(--dsc-text); box-shadow: 0 24px 80px rgba(0, 0, 0, .48); font-family: inherit; font-size: 13px; line-height: 1.6; }
      .dsc-modal *, .dsc-modal *::before, .dsc-modal *::after { box-sizing: border-box; }
      .dsc-modal button { font: inherit; }
      .dsc-modal-head { display: flex; align-items: flex-start; gap: 12px; }
      .dsc-modal-mark { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary, #fbbf24) 50%, transparent); border-radius: 10px; background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #fbbf24) 14%, transparent); color: var(--dsw-alias-state-warn-primary, #fbbf24); font-size: 18px; font-weight: 700; line-height: 1; }
      .dsc-modal-head-copy { display: grid; gap: 4px; min-width: 0; }
      .dsc-modal-title { margin: 0; font-size: 17px; line-height: 1.3; font-weight: 650; color: var(--dsc-text); }
      .dsc-modal-lead { margin: 0; font-size: 12px; line-height: 1.65; color: var(--dsc-muted); }
      .dsc-modal-risk-title { margin: 0; font-size: 11px; font-weight: 650; letter-spacing: .04em; color: var(--dsc-text); }
      .dsc-modal-risks { margin: 0; padding: 0; display: grid; gap: 8px; list-style: none; }
      .dsc-modal-risks li { position: relative; margin: 0; padding: 10px 12px 10px 30px; border: 1px solid var(--dsc-line); border-radius: 10px; background: color-mix(in srgb, var(--dsw-alias-bg-layer-2, transparent) 62%, transparent); font-size: 12px; line-height: 1.65; color: var(--dsc-text); }
      .dsc-modal-risks li::before { content: "!"; position: absolute; left: 12px; top: 11px; display: inline-flex; align-items: center; justify-content: center; width: 13px; height: 13px; border: 1px solid currentColor; border-radius: 50%; color: var(--dsw-alias-state-warn-primary, #fbbf24); font-size: 9px; line-height: 1; font-weight: 700; }
      .dsc-modal-note { margin: 0; padding: 10px 12px; border-left: 2px solid var(--dsw-alias-brand-primary, currentColor); border-radius: 0 8px 8px 0; background: color-mix(in srgb, var(--dsw-alias-brand-primary, #d99a2b) 8%, transparent); font-size: 11.5px; line-height: 1.65; color: var(--dsc-muted); }
      .dsc-modal-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 9px; }
      .dsc-modal-actions .dsc-button { min-height: 42px; }
      .dsc-modal-confirm { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #fbbf24) 55%, transparent); box-shadow: inset 0 -3px 0 0 color-mix(in srgb, var(--dsw-alias-state-warn-primary, #fbbf24) 70%, transparent); }
      .dsc-modal-confirm:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #fbbf24) 10%, transparent); }
      @media (prefers-reduced-motion: no-preference) {
        .dsc-root > * { animation: dsc-rise .34s cubic-bezier(.16, 1, .3, 1) both; }
        .dsc-root > *:nth-child(2) { animation-delay: 55ms; }
        .dsc-root > *:nth-child(3) { animation-delay: 105ms; }
        .dsc-root > *:nth-child(4) { animation-delay: 155ms; }
        .dsc-root > *:nth-child(5) { animation-delay: 205ms; }
        .dsc-root > .dsc-hero { animation: dsc-rise .34s cubic-bezier(.16, 1, .3, 1) both, dsc-hero-glow 8s ease-in-out .5s infinite alternate; }
        .dsc-hero::after { animation: dsc-orbit 9s ease-in-out infinite alternate; }
        .dsc-state[data-live="true"] .dsc-dot { animation: dsc-live-pulse 2.4s ease-out infinite; }
        .dsc-preview-note[data-tone="warn"] { animation: dsc-breathe 1.9s ease-in-out infinite; }
        .dsc-feedback[data-tone="success"] { animation: dsc-rise .24s cubic-bezier(.16, 1, .3, 1) both; }
        .dsc-button-primary::after { content: ""; position: absolute; top: 0; bottom: 0; left: -75%; width: 45%; background: linear-gradient(90deg, transparent, rgba(255, 255, 255, .24), transparent); transform: skewX(-18deg); opacity: 0; pointer-events: none; }
        .dsc-button-primary:hover:not(:disabled)::after { opacity: 1; animation: dsc-sheen 1.1s ease-out; }
        .dsc-modal-backdrop { animation: dsc-fade-in .18s ease both; }
        .dsc-help-tooltip { animation: dsc-tip-in .16s ease both; }
        .dsc-modal { animation: dsc-modal-in .24s cubic-bezier(.16, 1, .3, 1) both; }
        .dsc-folder-row { animation: dsc-rise .24s cubic-bezier(.16, 1, .3, 1) both; }
        .dsc-folder-row:nth-child(2) { animation-delay: 35ms; }
        .dsc-folder-row:nth-child(3) { animation-delay: 70ms; }
        .dsc-folder-row:nth-child(4) { animation-delay: 105ms; }
        .dsc-skeleton { animation: dsc-spin .9s linear infinite; }
      }
      @media (prefers-reduced-motion: reduce) {
        .dsc-button, .dsc-version, .dsc-panel, .dsc-input-row, .dsc-switch-row, .dsc-switch-state, .dsc-folder-row, .dsc-history-row, .dsc-folder-chevron, .dsc-switch-track, .dsc-switch-track::after, .dsc-help-tooltip { transition: none; }
        .dsc-button:hover:not(:disabled), .dsc-button:active:not(:disabled), .dsc-version:hover, .dsc-folder-row:hover, .dsc-folder-row:focus-visible, .dsc-history-row:hover, .dsc-history-row:focus-visible, .dsc-folder-row:hover .dsc-folder-chevron, .dsc-folder-row:focus-visible .dsc-folder-chevron, .dsc-switch input:checked + .dsc-switch-track::after { transform: none; }
        .dsc-root > *, .dsc-root > .dsc-hero, .dsc-hero::after, .dsc-state[data-live="true"] .dsc-dot, .dsc-preview-note[data-tone="warn"], .dsc-feedback[data-tone="success"], .dsc-modal-backdrop, .dsc-modal, .dsc-help-tooltip, .dsc-folder-row, .dsc-skeleton, .dsc-button-primary:hover:not(:disabled)::after { animation: none; }
      }
      @keyframes dsc-rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
      @keyframes dsc-spin { to { transform: rotate(360deg); } }
      @keyframes dsc-hero-glow { from { background-position: 0% 50%; } to { background-position: 100% 50%; } }
      @keyframes dsc-orbit { from { transform: translate(0, 0) scale(1); opacity: .48; } to { transform: translate(-14px, 18px) scale(1.1); opacity: .7; } }
      @keyframes dsc-live-pulse { 0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--dsw-alias-state-success-primary, #34d399) 55%, transparent); } 70%, 100% { box-shadow: 0 0 0 5px transparent; } }
      @keyframes dsc-breathe { 0%, 100% { opacity: 1; } 50% { opacity: .62; } }
      @keyframes dsc-sheen { from { left: -75%; } to { left: 130%; } }
      @keyframes dsc-fade-in { from { opacity: 0; } to { opacity: 1; } }
      @keyframes dsc-tip-in { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: none; } }
      @keyframes dsc-modal-in { from { opacity: 0; transform: translateY(10px) scale(.985); } to { opacity: 1; transform: none; } }
      @media (max-width: 640px) {
        .dsc-hero { grid-template-columns: 1fr; padding: 20px 18px 18px 22px; gap: 16px; }
        .dsc-version { justify-self: start; min-width: 106px; }
        .dsc-grid { grid-template-columns: 1fr; }
        .dsc-ttl-grid { grid-template-columns: 1fr; }
        .dsc-field + .dsc-field { border-left: 0; }
        .dsc-field { padding: 17px 16px; }
        .dsc-panel-head { padding: 12px 16px; align-items: flex-start; }
        .dsc-preview { margin: 0 16px 14px; }
        .dsc-switch-row { padding: 16px; }
        .dsc-input-row { height: 44px; }
        .dsc-modal-backdrop { padding: 14px; }
        .dsc-modal { padding: 18px; }
        .dsc-folder-meta { display: none; }
        .dsc-folder-row { grid-template-columns: auto minmax(0, 1fr) auto; }
        .dsc-history-crumb { max-width: 180px; }
        .dsc-footer { padding: 16px; }
        .dsc-actions { justify-content: stretch; }
        .dsc-button { flex: 1 1 auto; }
        .dsc-button-primary { flex-basis: 100%; }
      }
    `;

    const WORKSPACE_PANEL_ID = "skill-airlock";
    const DEFAULT_LIFECYCLE = Object.freeze({
      longStayEnabled: false,
      tempTtlMinutes: 5,
      longStayTtlMinutes: 1440,
    });

    const tailEvents = { revision: 0, listeners: new Set() };
    function bumpTailRevision() {
      tailEvents.revision += 1;
      for (const listener of Array.from(tailEvents.listeners)) {
        try { listener(); } catch {}
      }
    }
    function subscribeTailEvents(listener) {
      tailEvents.listeners.add(listener);
      return () => tailEvents.listeners.delete(listener);
    }
    function getTailRevision() {
      return tailEvents.revision;
    }

    // One shared timer for every TTL-driven refresh: components only ask for a
    // wake-up and the earliest due time wins, so overlapping panels cannot
    // multiply timers or re-enter loading.
    const tailScheduler = { timer: undefined, dueAt: Infinity, usesWindow: false };
    function clearTailRefresh() {
      if (tailScheduler.timer !== undefined) {
        try {
          if (tailScheduler.usesWindow && typeof window !== "undefined" && typeof window.clearTimeout === "function") window.clearTimeout(tailScheduler.timer);
          else clearTimeout(tailScheduler.timer);
        } catch {}
        tailScheduler.timer = undefined;
      }
      tailScheduler.dueAt = Infinity;
    }
    function requestTailRefresh(delayMs) {
      const delay = typeof delayMs === "number" && Number.isFinite(delayMs) ? Math.max(0, Math.round(delayMs)) : NaN;
      if (!Number.isFinite(delay)) return undefined;
      const dueAt = Date.now() + delay;
      if (tailScheduler.timer !== undefined && dueAt >= tailScheduler.dueAt) return tailScheduler.dueAt;
      clearTailRefresh();
      const usesWindow = typeof window !== "undefined" && typeof window.setTimeout === "function";
      const fire = () => {
        tailScheduler.timer = undefined;
        tailScheduler.dueAt = Infinity;
        bumpTailRevision();
      };
      tailScheduler.usesWindow = usesWindow;
      tailScheduler.dueAt = dueAt;
      tailScheduler.timer = usesWindow ? window.setTimeout(fire, delay) : setTimeout(fire, delay);
      try {
        if (tailScheduler.timer && typeof tailScheduler.timer.unref === "function") tailScheduler.timer.unref();
      } catch {}
      return dueAt;
    }

    // Instance-scoped DOM ids: React.useId when the host React provides it,
    // otherwise a module-level counter keeps every mounted copy unique.
    let instanceIdCounter = 0;
    function useInstanceSuffix() {
      const generated = typeof React.useId === "function" ? React.useId() : undefined;
      const fallback = React.useRef(null);
      if (!fallback.current) {
        instanceIdCounter += 1;
        fallback.current = "i" + instanceIdCounter;
      }
      const raw = generated === undefined || generated === null || String(generated) === "" ? "" : String(generated);
      // The counter is always appended, so two ids that differ only in stripped
      // punctuation can never collapse into the same DOM id.
      const cleaned = raw.replace(/[^A-Za-z0-9_-]/g, "");
      return cleaned ? cleaned + "-" + fallback.current : fallback.current;
    }
    function useDomId(prefix) {
      const suffix = useInstanceSuffix();
      return prefix ? prefix + "-" + suffix : suffix;
    }

    // Styles live in <head> and are never removed on unmount, so a remount
    // (settings ↔ workspace, panel switch) cannot flash unstyled content.
    const sharedStyles = new Map();
    function ensureSharedStyle(id, css) {
      if (typeof id !== "string" || !id) return null;
      const doc = typeof document !== "undefined" ? document : null;
      const head = doc && doc.head ? doc.head : null;
      if (!head || typeof doc.createElement !== "function") return null;
      let entry = sharedStyles.get(id);
      if (!entry) {
        let element = null;
        try {
          element = typeof head.querySelector === "function" ? head.querySelector('style[data-dsc-style="' + id + '"]') : null;
        } catch { element = null; }
        if (!element) {
          element = doc.createElement("style");
          if (typeof element.setAttribute === "function") element.setAttribute("data-dsc-style", id);
          element.textContent = typeof css === "string" ? css : "";
          head.appendChild(element);
        }
        entry = { count: 0, element };
        sharedStyles.set(id, entry);
      }
      entry.count += 1;
      return entry.element;
    }
    function useSharedStyle(id, css) {
      // Inject during render as well: an effect runs after paint and would leave
      // the first frame unstyled.
      ensureSharedStyle(id, css);
      React.useEffect(() => {
        ensureSharedStyle(id, css);
      }, [id, css]);
    }

    const detailStore = { detail: null, listeners: new Set() };
    function subscribeDetail(listener) {
      detailStore.listeners.add(listener);
      return () => detailStore.listeners.delete(listener);
    }
    function getDetail() {
      return detailStore.detail;
    }
    function setDetail(detail) {
      detailStore.detail = detail && typeof detail === "object" ? detail : null;
      for (const listener of Array.from(detailStore.listeners)) {
        try { listener(); } catch {}
      }
    }
    const detailLauncher = { open: null };
    function openSkillDetails(detail) {
      setDetail(detail);
      try {
        if (typeof detailLauncher.open === "function") detailLauncher.open(WORKSPACE_PANEL_ID);
      } catch {}
    }

    function normalizeLifecycleSettings(raw) {
      const value = raw && typeof raw === "object" ? raw : {};
      const number = (input, fallback, min, max) => {
        const num = typeof input === "number" && Number.isFinite(input) ? Math.round(input) : fallback;
        return Math.min(max, Math.max(min, num));
      };
      return {
        longStayEnabled: value.longStayEnabled === true,
        tempTtlMinutes: number(value.tempTtlMinutes, DEFAULT_LIFECYCLE.tempTtlMinutes, 1, 60),
        longStayTtlMinutes: number(value.longStayTtlMinutes, DEFAULT_LIFECYCLE.longStayTtlMinutes, 5, 43200),
      };
    }

    async function callSkillRpc(connection, endpoint, payload) {
      if (!connection?.rpc || typeof connection.rpc.call !== "function") throw new Error("RPC unavailable");
      const response = await connection.rpc.call(TURN_SKILLS_CHANNEL, endpoint, payload);
      if (response && response.ok === false) {
        throw new Error(response.error?.message || response.error?.code || "RPC failed");
      }
      return response?.ok === true ? (response.value ?? response) : response;
    }

    function formatLocalTime(value, lang) {
      const ms = typeof value === "string" && value ? Date.parse(value) : NaN;
      if (!Number.isFinite(ms)) return "—";
      try {
        return new Date(ms).toLocaleString(lang === "zh" ? "zh-CN" : "en-US", {
          month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
        });
      } catch {
        return new Date(ms).toISOString();
      }
    }

    function nextLifecycleRefreshDelay(rows, settings, nowMs = Date.now()) {
      let next = Infinity;
      for (const row of rows || []) {
        if (!row || row.status !== "active") continue;
        const last = Date.parse(row.last_used_at || row.activated_at || "");
        if (!Number.isFinite(last)) continue;
        const minutes = row.mode === "resident" && settings.longStayEnabled ? settings.longStayTtlMinutes : settings.tempTtlMinutes;
        const ttlMs = Number(minutes) * 60_000;
        if (Number.isFinite(ttlMs) && ttlMs > 0) next = Math.min(next, last + ttlMs);
      }
      if (!Number.isFinite(next)) return undefined;
      // Wake right after the expected cleanup, then retry gently while a running
      // session or another active reference legitimately delays reclamation.
      return next > nowMs ? Math.min(300_000, Math.max(1000, next - nowMs + 1500)) : 60_000;
    }

    let ReactDOM = null;
    try { ReactDOM = require("react-dom"); } catch {}

    function HelpTitle(props) {
      const [tip, setTip] = React.useState(null);
      const closeTimer = React.useRef();
      const focusedRef = React.useRef(false);
      const clearTimer = () => {
        if (closeTimer.current !== undefined) {
          clearTimeout(closeTimer.current);
          closeTimer.current = undefined;
        }
      };
      const showTip = (event) => {
        clearTimer();
        const rect = event?.currentTarget?.getBoundingClientRect?.();
        const winWidth = typeof window !== "undefined" && Number.isFinite(window.innerWidth) ? window.innerWidth : 1024;
        const winHeight = typeof window !== "undefined" && Number.isFinite(window.innerHeight) ? window.innerHeight : 768;
        const width = Math.min(520, Math.max(220, winWidth - 24));
        const left = Math.max(12, Math.min(rect?.left ?? 16, winWidth - width - 12));
        const estimated = Math.min(280, 78 + Math.ceil(String(props.help || "").length / 40) * 21 + 24);
        let top = (rect?.bottom ?? 40) + 10;
        if (top + estimated > winHeight - 12) top = Math.max(12, (rect?.top ?? 40) - estimated - 10);
        const directLayer = (container) => {
          if (!container) return null;
          return Array.from(container.children || []).find((child) => child.classList?.contains("dsc-help-layer")) || null;
        };
        const trigger = event?.currentTarget;
        const layer = directLayer(trigger?.closest?.(".dsc-root"))
          || directLayer(trigger?.closest?.(".dsc-workspace-inner"))
          || (typeof document !== "undefined" ? document.querySelector(".dsc-help-layer") : null);
        setTip({ left, top, width, layer });
      };
      const scheduleHide = () => {
        clearTimer();
        closeTimer.current = setTimeout(() => {
          closeTimer.current = undefined;
          if (focusedRef.current) return;
          setTip(null);
        }, 140);
      };
      React.useEffect(() => () => clearTimer(), []);
      React.useEffect(() => {
        if (!tip) return undefined;
        const onKey = (event) => {
          if (event.key === "Escape") {
            clearTimer();
            setTip(null);
          }
        };
        const hideOnScroll = () => {
          clearTimer();
          setTip(null);
        };
        if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
          window.addEventListener("keydown", onKey);
          window.addEventListener("scroll", hideOnScroll, true);
        }
        return () => {
          if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
            window.removeEventListener("keydown", onKey);
            window.removeEventListener("scroll", hideOnScroll, true);
          }
        };
      }, [tip]);

      const generatedTipId = useDomId("dsc-help-tooltip");
      const Wrapper = props.wrapper || "span";
      const TitleTag = props.titleTag || "span";
      const tipId = props.tipId || generatedTipId;
      const trigger = h(Wrapper, {
        className: "dsc-help-title" + (props.className ? " " + props.className : ""),
        tabIndex: 0,
        "aria-describedby": tip ? tipId : undefined,
        onMouseEnter: showTip,
        onMouseLeave: scheduleHide,
        onFocus: (event) => {
          focusedRef.current = true;
          showTip(event);
        },
        onBlur: () => {
          focusedRef.current = false;
          scheduleHide();
        },
      },
        h(TitleTag, { className: props.titleClass || "dsc-panel-title", id: props.titleId }, props.title),
        h("span", { className: "dsc-tip-mark", "aria-hidden": "true" }, "i"),
      );
      const tooltip = tip ? h("span", {
        id: tipId,
        role: "tooltip",
        className: "dsc-help-tooltip",
        style: { left: tip.left + "px", top: tip.top + "px", width: tip.width + "px" },
        onMouseEnter: clearTimer,
        onMouseLeave: scheduleHide,
      }, props.help) : null;
      const target = tip?.layer;
      const overlay = tooltip && target && target.isConnected && ReactDOM && typeof ReactDOM.createPortal === "function"
        ? ReactDOM.createPortal(tooltip, target)
        : tooltip;
      return h(React.Fragment, null, trigger, overlay);
    }

    const TURN_TAIL_CSS = `
      .dsc-tt-root {
        position: relative;
        min-width: 0;
        max-width: 100%;
        min-height: 24px;
        display: flex;
        align-items: center;
        gap: 6px;
        margin: 2px 0;
        padding: 0 6px;
        color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary, inherit));
        font-size: 12px;
        line-height: 18px;
      }
      .dsc-tt-mark { flex: none; display: inline-flex; }
      .dsc-tt-label { flex: none; font-weight: 500; }
      .dsc-tt-items { display: inline-flex; align-items: center; gap: 4px; min-width: 0; overflow: visible; flex-wrap: wrap; }
      .dsc-tt-wrap { position: relative; display: inline-flex; align-items: center; min-width: 0; }
      .dsc-tt-item {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        min-width: 0;
        max-width: 320px;
        padding: 1px 6px;
        border: 1px solid transparent;
        border-radius: var(--dsw-radius-sm, 5px);
        background: transparent;
        color: var(--dsw-alias-label-secondary, inherit);
        font: inherit;
        font-size: 12px;
        line-height: 20px;
        white-space: nowrap;
        cursor: default;
      }
      .dsc-tt-wrap:hover .dsc-tt-item, .dsc-tt-item[aria-expanded="true"] {
        background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2, transparent));
        border-color: var(--dsw-alias-border-l2, var(--dsc-line, transparent));
      }
      .dsc-tt-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .dsc-tt-state { flex: none; font-size: 11px; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary, inherit)); }
      .dsc-tt-item[data-status="active"] .dsc-tt-state { color: var(--dsw-alias-state-success-primary, var(--dsw-alias-label-secondary, inherit)); }
      .dsc-tt-badge {
        flex: none;
        padding: 0 5px;
        border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary, #d99a2b) 46%, transparent);
        border-radius: 999px;
        background: color-mix(in srgb, var(--dsw-alias-brand-primary, #d99a2b) 12%, transparent);
        color: var(--dsw-alias-brand-primary, inherit);
        font-size: 10px;
        line-height: 15px;
        font-weight: 600;
        letter-spacing: .02em;
      }
      .dsc-tt-error { flex: none; font-size: 11px; color: var(--dsw-alias-state-error-primary, inherit); }
      .dsc-tt-menu-wrap {
        position: fixed;
        z-index: 2147483000;
        display: grid;
        gap: 3px;
        width: max-content;
        min-width: 208px;
        max-width: min(300px, calc(100vw - 16px));
      }
      .dsc-tt-menu-wrap .dsc-tt-menu { position: static; }
      .dsc-tt-menu {
        position: fixed;
        z-index: 2147483000;
        display: grid;
        gap: 3px;
        width: max-content;
        min-width: 208px;
        max-width: min(300px, calc(100vw - 16px));
        padding: 6px;
        border: 1px solid var(--dsw-alias-border-l2, var(--dsc-line, transparent));
        border-radius: var(--dsw-radius-md, 10px);
        background: var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-base, #1f1f1f));
        color: var(--dsw-alias-label-primary, inherit);
        box-shadow: 0 10px 28px rgba(0, 0, 0, .28);
        font-family: inherit;
        font-size: 12px;
        line-height: 18px;
      }
      .dsc-tt-menu-item {
        display: flex;
        align-items: center;
        gap: 7px;
        width: 100%;
        min-height: 32px;
        padding: 6px 9px;
        border: 0;
        border-radius: 7px;
        background: transparent;
        color: inherit;
        font: inherit;
        text-align: left;
        cursor: pointer;
        white-space: nowrap;
      }
      .dsc-tt-menu-item:hover:not(:disabled), .dsc-tt-menu-item:focus-visible { background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2, transparent)); outline: none; }
      .dsc-tt-menu-item:disabled { opacity: .5; cursor: not-allowed; }
      .dsc-tt-menu-hint { margin: 2px 9px 4px; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary, inherit)); font-size: 11px; line-height: 1.45; white-space: normal; }
      .dsc-tt-menu-error { margin: 2px 9px 4px; color: var(--dsw-alias-state-error-primary, #f87171); font-size: 11px; white-space: normal; }
      @media (prefers-reduced-motion: no-preference) {
        .dsc-tt-menu { animation: dsc-tt-pop .12s ease-out both; }
      }
      @keyframes dsc-tt-pop { from { opacity: 0; transform: translateY(-3px); } to { opacity: 1; transform: none; } }
    `;

    const DETAIL_CSS = `
      .dsc-detail { display: grid; gap: 16px; width: 100%; max-width: 860px; color: var(--dsw-alias-label-primary, inherit); font-family: inherit; }
      .dsc-detail * { box-sizing: border-box; }
      .dsc-detail button { font: inherit; }
      .dsc-detail-card { display: grid; gap: 16px; padding: 20px; border: 1px solid var(--dsw-alias-border-l1, transparent); border-radius: 16px; background: var(--dsw-alias-bg-layer-1, transparent); }
      .dsc-detail-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 14px; }
      .dsc-detail-title { margin: 0; font-size: 24px; line-height: 1.2; font-weight: 650; letter-spacing: -.02em; overflow-wrap: anywhere; }
      .dsc-detail-eyebrow { margin: 0 0 8px; font-family: ui-monospace, "Cascadia Mono", Consolas, monospace; font-size: 10px; letter-spacing: .12em; color: var(--dsw-alias-label-secondary, inherit); }
      .dsc-detail-subtitle { margin: 8px 0 0; max-width: 66ch; font-size: 13px; line-height: 1.65; color: var(--dsw-alias-label-secondary, inherit); }
      .dsc-detail-badges { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
      .dsc-detail-badge { display: inline-flex; align-items: center; gap: 5px; padding: 3px 9px; border: 1px solid var(--dsw-alias-border-l2, transparent); border-radius: 999px; font-size: 11px; line-height: 18px; color: var(--dsw-alias-label-secondary, inherit); }
      .dsc-detail-badge[data-tone="active"] { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #34d399) 45%, transparent); color: var(--dsw-alias-state-success-primary, inherit); }
      .dsc-detail-badge[data-tone="resident"] { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary, #d99a2b) 46%, transparent); color: var(--dsw-alias-brand-primary, inherit); }
      .dsc-detail-description { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 14px; line-height: 1.75; }
      .dsc-detail-section-label { margin: 0 0 6px; font-size: 11px; font-weight: 600; letter-spacing: .04em; color: var(--dsw-alias-label-secondary, inherit); }
      .dsc-detail-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1px; overflow: hidden; border: 1px solid var(--dsw-alias-border-l1, transparent); border-radius: 12px; background: var(--dsw-alias-border-l1, transparent); }
      .dsc-detail-cell { display: grid; gap: 4px; min-width: 0; padding: 12px 14px; background: var(--dsw-alias-bg-layer-1, var(--dsw-alias-bg-base, transparent)); }
      .dsc-detail-cell small { font-size: 10px; letter-spacing: .04em; color: var(--dsw-alias-label-secondary, inherit); }
      .dsc-detail-cell strong { font-size: 12px; line-height: 1.55; font-weight: 550; overflow-wrap: anywhere; }
      .dsc-detail-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      .dsc-detail-link { color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary, #6ea8fe)); text-decoration: none; overflow-wrap: anywhere; font-size: 12px; line-height: 1.6; }
      .dsc-detail-link:hover { text-decoration: underline; }
      .dsc-detail-note { margin: 0; font-size: 11px; line-height: 1.6; color: var(--dsw-alias-label-secondary, inherit); }
      .dsc-detail-error { margin: 0; font-size: 12px; line-height: 1.55; color: var(--dsw-alias-state-error-primary, #f87171); }
      .dsc-workspace { width: 100%; height: 100%; min-height: 0; overflow: auto; padding: 20px 24px 48px; background: var(--dsw-alias-bg-base, transparent); color: var(--dsw-alias-label-primary, inherit); }
      .dsc-workspace-inner { display: grid; gap: 16px; width: 100%; max-width: 900px; margin: 0 auto; }
      .dsc-workspace-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
      .dsc-workspace-heading { display: flex; align-items: baseline; flex-wrap: wrap; gap: 8px 12px; min-width: 0; }
      .dsc-workspace-heading strong { font-size: 15px; font-weight: 650; }
      @media (max-width: 640px) {
        .dsc-detail-grid { grid-template-columns: 1fr; }
        .dsc-workspace { padding: 14px 12px 32px; }
        .dsc-detail-card { padding: 16px; }
      }
    `;

    function computeTailMenuPosition(anchor) {
      const rect = anchor?.getBoundingClientRect?.();
      const winWidth = typeof window !== "undefined" && Number.isFinite(window.innerWidth) ? window.innerWidth : 1024;
      const left = Math.max(8, Math.min((rect?.left ?? 16), Math.max(8, winWidth - 316)));
      const top = Math.max(8, (rect?.bottom ?? 24) + 6);
      return { left, top };
    }

    function TemporarySkillsTail(props) {
      const connection = props?.connection;
      const sessionId = typeof props?.sessionId === "string" ? props.sessionId : "";
      const turnNumber = typeof props?.turn?.turn === "number" ? props.turn.turn : undefined;
      const closed = props?.turn?.status === "closed";
      const seq = props?.seq;
      const lang = useLanguage(props?.locale);
      const dictionary = COPY[lang] || COPY.en;
      const [skills, setSkills] = React.useState([]);
      const [settings, setSettings] = React.useState(DEFAULT_LIFECYCLE);
      const [menu, setMenu] = React.useState(null);
      const [busyId, setBusyId] = React.useState("");
      const [error, setError] = React.useState("");
      const closeTimer = React.useRef();
      const menuRef = React.useRef(null);
      const menuStateRef = React.useRef(null);
      const suppressFocusOpenRef = React.useRef(false);
      const skillsRef = React.useRef([]);
      menuStateRef.current = menu;
      skillsRef.current = skills;
      const idSuffix = useInstanceSuffix();
      const menuId = "dsc-tt-menu-" + idSuffix;
      const menuHintId = "dsc-tt-menu-hint-" + idSuffix;
      const revision = React.useSyncExternalStore(subscribeTailEvents, getTailRevision, getTailRevision);
      useSharedStyle("dsc-skill-airlock-turn-tail", TURN_TAIL_CSS);

      const clearClose = React.useCallback(() => {
        if (closeTimer.current !== undefined) {
          clearTimeout(closeTimer.current);
          closeTimer.current = undefined;
        }
      }, []);
      const closeMenu = React.useCallback(() => {
        clearClose();
        setMenu(null);
        setError("");
      }, [clearClose]);
      const scheduleClose = React.useCallback(() => {
        clearClose();
        closeTimer.current = setTimeout(() => {
          closeTimer.current = undefined;
          const current = menuStateRef.current;
          if (!current || current.pinned) return;
          setMenu(null);
          setError("");
        }, 180);
      }, [clearClose]);
      const focusMenuItem = React.useCallback((direction) => {
        const container = menuRef.current;
        if (!container || typeof container.querySelectorAll !== "function") return false;
        const items = Array.from(container.querySelectorAll('[role="menuitem"]')).filter((node) => node && node.disabled !== true);
        if (items.length === 0) return false;
        const active = typeof document !== "undefined" ? document.activeElement : null;
        const index = items.indexOf(active);
        const next = index === -1
          ? (direction === "previous" ? items[items.length - 1] : items[0])
          : items[(index + (direction === "previous" ? -1 : 1) + items.length) % items.length];
        try { if (typeof next.focus === "function") next.focus(); } catch {}
        return true;
      }, []);
      React.useEffect(() => () => clearClose(), [clearClose]);

      React.useEffect(() => {
        if (!closed || !sessionId || turnNumber === undefined || typeof connection?.rpc?.call !== "function") {
          setSkills([]);
          return undefined;
        }
        let cancelled = false;
        Promise.resolve()
          .then(() => connection.rpc.call(TURN_SKILLS_CHANNEL, "turn-skills", { sessionId, turn: turnNumber }))
          .then((response) => {
            if (cancelled) return;
            const value = response?.ok === true ? (response.value ?? response) : undefined;
            const turns = Array.isArray(value?.turns) ? value.turns : [];
            const entry = turns.find((item) => Number(item?.turn) === turnNumber);
            const rows = Array.isArray(entry?.skills) ? entry.skills : [];
            setSkills(rows.filter((item) => item && typeof item.candidate_id === "string" && typeof item.name === "string"));
            setSettings(normalizeLifecycleSettings(value?.settings));
          })
          .catch(() => {
            if (cancelled) return;
            // A transient read failure keeps the last known rows and retries on
            // the expired-active cadence instead of emptying the turn bar.
            if (skillsRef.current.length === 0) setSkills([]);
            requestTailRefresh(60_000);
          });
        return () => { cancelled = true; };
      }, [closed, connection, sessionId, turnNumber, seq, revision]);

      React.useEffect(() => {
        if (!closed || skills.length === 0) return undefined;
        const delay = nextLifecycleRefreshDelay(skills, settings);
        if (delay === undefined) return undefined;
        requestTailRefresh(delay);
        return undefined;
      }, [closed, skills, settings.longStayEnabled, settings.tempTtlMinutes, settings.longStayTtlMinutes]);

      React.useEffect(() => {
        if (!menu) return undefined;
        const hasWindow = typeof window !== "undefined" && typeof window.addEventListener === "function" && typeof window.removeEventListener === "function";
        const hasDocument = typeof document !== "undefined" && typeof document.addEventListener === "function" && typeof document.removeEventListener === "function";
        const onKey = (event) => {
          if (event.key === "Escape") {
            const anchor = menuStateRef.current?.anchor;
            if (typeof event.preventDefault === "function") event.preventDefault();
            closeMenu();
            // Returning focus must not re-open the menu through the pill's
            // focus handler.
            suppressFocusOpenRef.current = true;
            try { if (anchor && typeof anchor.focus === "function") anchor.focus(); } catch {}
            if (typeof setTimeout === "function") setTimeout(() => { suppressFocusOpenRef.current = false; }, 0);
            return;
          }
          if (event.key === "ArrowDown") {
            if (focusMenuItem("next") && typeof event.preventDefault === "function") event.preventDefault();
            return;
          }
          if (event.key === "ArrowUp") {
            if (focusMenuItem("previous") && typeof event.preventDefault === "function") event.preventDefault();
          }
        };
        const onPointerDown = (event) => {
          if (!menuStateRef.current?.pinned) return;
          const target = event?.target;
          if (!target || typeof target.closest !== "function") return;
          if (target.closest("[data-skill-menu]") || target.closest("[data-skill-pill]")) return;
          closeMenu();
        };
        const onViewportChange = () => {
          const current = menuStateRef.current;
          if (!current) return;
          if (!current.pinned) { closeMenu(); return; }
          const position = computeTailMenuPosition(current.anchor);
          setMenu((previous) => (previous && (previous.left !== position.left || previous.top !== position.top)
            ? { ...previous, left: position.left, top: position.top }
            : previous));
        };
        if (hasWindow) {
          window.addEventListener("keydown", onKey);
          window.addEventListener("resize", onViewportChange);
          window.addEventListener("scroll", onViewportChange, true);
        }
        if (hasDocument) document.addEventListener("mousedown", onPointerDown, true);
        return () => {
          if (hasWindow) {
            window.removeEventListener("keydown", onKey);
            window.removeEventListener("resize", onViewportChange);
            window.removeEventListener("scroll", onViewportChange, true);
          }
          if (hasDocument) document.removeEventListener("mousedown", onPointerDown, true);
        };
      }, [menu, closeMenu, focusMenuItem]);

      React.useEffect(() => {
        if (!menu || !menu.keyboard) return;
        focusMenuItem("next");
      }, [menu?.candidateId, menu?.pinned, menu?.keyboard, focusMenuItem]);

      React.useEffect(() => {
        if (!menu) return;
        if (!skills.some((skill) => skill.candidate_id === menu.candidateId)) closeMenu();
      }, [menu, skills, closeMenu]);

      const anchorMenu = (event, candidateId, pinned = false, keyboard = false) => {
        const anchor = event?.currentTarget || null;
        const { left, top } = computeTailMenuPosition(anchor);
        clearClose();
        setError("");
        setMenu((current) => ({
          candidateId,
          left,
          top,
          anchor,
          keyboard: keyboard === true || (current?.candidateId === candidateId && current.keyboard === true),
          pinned: pinned === true || (current?.candidateId === candidateId && current.pinned === true),
        }));
      };

      const toggleMode = async (skill) => {
        const target = skill.mode === "resident" ? "single" : "resident";
        setBusyId(skill.candidate_id);
        setError("");
        try {
          await callSkillRpc(connection, "set-skill-mode", { sessionId, candidateId: skill.candidate_id, mode: target, turn: turnNumber });
          closeMenu();
          bumpTailRevision();
        } catch {
          setError(dictionary.tailError);
        } finally {
          setBusyId("");
        }
      };

      if (!closed || skills.length === 0) return null;

      const menuSkill = menu ? skills.find((skill) => skill.candidate_id === menu.candidateId) : undefined;
      let menuNode = null;
      if (menu && menuSkill) {
        const active = menuSkill.status !== "cleaned";
        const resident = menuSkill.mode === "resident";
        const busy = busyId === menuSkill.candidate_id;
        const canToggle = active && !busy && (resident || settings.longStayEnabled);
        const disabledHint = busy ? "" : (!active ? dictionary.tailToggleDisabledCleaned : (!resident && !settings.longStayEnabled ? dictionary.tailToggleDisabledOff : ""));
        const menuContent = h("div", {
          className: "dsc-tt-menu-wrap",
          "data-plugin": "skill-airlock",
          "data-skill-menu": "true",
          style: { left: menu.left + "px", top: menu.top + "px" },
          onMouseEnter: clearClose,
          onMouseLeave: () => { if (!menu.pinned) scheduleClose(); },
          onFocus: clearClose,
          onBlur: (event) => {
            const next = event?.relatedTarget;
            if (next && typeof event?.currentTarget?.contains === "function" && event.currentTarget.contains(next)) return;
            if (!menu.pinned) scheduleClose();
          },
        },
          h("div", {
            className: "dsc-tt-menu",
            role: "menu",
            id: menuId,
            ref: menuRef,
            "data-plugin": "skill-airlock",
            "aria-label": dictionary.tailMenuAria,
            "aria-describedby": disabledHint ? menuHintId : undefined,
          },
            h("button", {
              type: "button", role: "menuitem", className: "dsc-tt-menu-item",
              onClick: () => {
                closeMenu();
                openSkillDetails({ candidateId: menuSkill.candidate_id, sessionId, turn: turnNumber });
              },
            }, dictionary.tailView),
            h("button", {
              type: "button", role: "menuitem", className: "dsc-tt-menu-item",
              disabled: !canToggle,
              onClick: () => { void toggleMode(menuSkill); },
            }, busy ? dictionary.tailWorking : (resident ? dictionary.tailToggleSingle : dictionary.tailToggleResident)),
          ),
          disabledHint ? h("p", { className: "dsc-tt-menu-hint", id: menuHintId }, disabledHint) : null,
          error ? h("p", { className: "dsc-tt-menu-error", role: "alert" }, error) : null,
        );
        menuNode = ReactDOM && typeof document !== "undefined" && typeof ReactDOM.createPortal === "function"
          ? ReactDOM.createPortal(menuContent, document.body)
          : menuContent;
      }

      return h("div", { className: "dsc-tt-root", role: "group", "aria-label": dictionary.tailAria, "data-plugin": "skill-airlock" },
        h("span", { className: "dsc-tt-mark", "aria-hidden": "true" }, mark(14)),
        h("span", { className: "dsc-tt-label" }, dictionary.tailLabel),
        h("span", { className: "dsc-tt-items" },
          skills.map((skill) => {
            const active = skill.status !== "cleaned";
            const resident = skill.mode === "resident";
            const stateText = active ? dictionary.tailActive : dictionary.tailCleaned;
            const badgeText = resident ? dictionary.tailResident : dictionary.tailSingle;
            return h("span", {
              key: skill.candidate_id,
              className: "dsc-tt-wrap",
              "data-skill-pill": skill.candidate_id,
              onMouseEnter: (event) => anchorMenu(event, skill.candidate_id, false),
              onMouseLeave: () => { if (!menu?.pinned || menu.candidateId !== skill.candidate_id) scheduleClose(); },
            },
              h("button", {
                type: "button",
                className: "dsc-tt-item",
                "data-status": active ? "active" : "cleaned",
                "data-mode": skill.mode,
                "aria-haspopup": "menu",
                "aria-expanded": menu?.candidateId === skill.candidate_id ? "true" : "false",
                "aria-label": `${dictionary.tailLabel}: ${skill.name} (${stateText}; ${badgeText}) — ${dictionary.tailHint}`,
                title: `${skill.name} · ${skill.target || skill.candidate_id} · ${stateText} · ${badgeText}`,
                onFocus: (event) => {
                  if (suppressFocusOpenRef.current) {
                    suppressFocusOpenRef.current = false;
                    return;
                  }
                  anchorMenu(event, skill.candidate_id, false, true);
                },
                onBlur: () => { if (!menu?.pinned) scheduleClose(); },
                onClick: (event) => {
                  // A hover can already have opened the menu before the click lands;
                  // clicking the pill therefore anchors it rather than toggling it closed.
                  anchorMenu(event, skill.candidate_id, true, true);
                },
              },
                h("span", { className: "dsc-tt-name" }, skill.name),
                resident ? h("span", { className: "dsc-tt-badge" }, dictionary.tailResident) : null,
                h("span", { className: "dsc-tt-state" }, stateText),
              ),
            );
          }),
        ),
        error && !menu ? h("span", { className: "dsc-tt-error", role: "alert" }, error) : null,
        menuNode,
      );
    }

    function SkillDetailPage(props) {
      const detail = props.detail;
      const connection = props.connection;
      const lang = useLanguage(props.locale);
      const dictionary = COPY[lang] || COPY.en;
      const [info, setInfo] = React.useState(null);
      const [settings, setSettings] = React.useState(DEFAULT_LIFECYCLE);
      const [loading, setLoading] = React.useState(true);
      const [error, setError] = React.useState("");
      const [busy, setBusy] = React.useState(false);
      const [actionError, setActionError] = React.useState("");
      const infoRef = React.useRef(null);
      infoRef.current = info;
      const revision = React.useSyncExternalStore(subscribeTailEvents, getTailRevision, getTailRevision);
      useSharedStyle("dsc-skill-airlock-main", CSS);
      useSharedStyle("dsc-skill-airlock-detail", DETAIL_CSS);

      React.useEffect(() => {
        let cancelled = false;
        if (!detail?.candidateId) {
          setLoading(false);
          return undefined;
        }
        // A silent refresh keeps the current card on screen instead of flashing
        // the loading state again on every TTL wake-up.
        if (!infoRef.current) setLoading(true);
        setError("");
        Promise.resolve()
          .then(() => callSkillRpc(connection, "skill-info", { candidateId: detail.candidateId, sessionId: detail.sessionId }))
          .then((value) => {
            if (cancelled) return;
            if (!value?.skill) throw new Error("missing skill info");
            setInfo(value.skill);
            setSettings(normalizeLifecycleSettings(value.settings));
            setLoading(false);
          })
          .catch((err) => {
            if (cancelled) return;
            const gone = isRecordGoneError(err);
            // A record that no longer exists must not keep showing a stale
            // "in use" card; a transient failure keeps the card and retries.
            if (gone || !infoRef.current) setInfo(null);
            setError(gone ? dictionary.detailGone : dictionary.detailReadOnly);
            setLoading(false);
            if (!gone) requestTailRefresh(60_000);
          });
        return () => { cancelled = true; };
      }, [connection, detail?.candidateId, detail?.sessionId, revision]);

      const infoMatches = !!info && typeof info.candidate_id === "string" && info.candidate_id === detail?.candidateId;

      React.useEffect(() => {
        if (!infoMatches) return undefined;
        const delay = nextLifecycleRefreshDelay([info], settings);
        if (delay === undefined) return undefined;
        requestTailRefresh(delay);
        return undefined;
      }, [info, infoMatches, settings.longStayEnabled, settings.tempTtlMinutes, settings.longStayTtlMinutes]);

      const toggleMode = async () => {
        if (!info || busy) return;
        const target = info.mode === "resident" ? "single" : "resident";
        setBusy(true);
        setActionError("");
        try {
          await callSkillRpc(connection, "set-skill-mode", {
            sessionId: detail?.sessionId || info.session_id,
            candidateId: info.candidate_id,
            mode: target,
          });
          setInfo((previous) => previous ? { ...previous, mode: target } : previous);
          bumpTailRevision();
        } catch {
          setActionError(dictionary.tailError);
        } finally {
          setBusy(false);
        }
      };

      if (loading || (info && !infoMatches)) {
        return h("div", { className: "dsc-detail", "data-plugin": "skill-airlock-detail" },
          h("section", { className: "dsc-detail-card", role: "status", "aria-live": "polite", "aria-busy": "true" },
            h("p", { className: "dsc-detail-eyebrow" }, dictionary.detailEyebrow),
            h("p", { className: "dsc-detail-note" }, dictionary.detailLoading),
            h("div", null, h("button", { type: "button", className: "dsc-button", onClick: props.onBack }, "← " + dictionary.detailBack)),
          ),
        );
      }
      if (!info || !infoMatches) {
        return h("div", { className: "dsc-detail", "data-plugin": "skill-airlock-detail" },
          h("section", { className: "dsc-detail-card" },
            h("p", { className: "dsc-detail-eyebrow" }, dictionary.detailEyebrow),
            h("h2", { className: "dsc-detail-title" }, dictionary.detailTitle),
            h("p", { className: "dsc-detail-error", role: "alert" }, error || dictionary.detailMissing),
            h("div", { className: "dsc-detail-actions" },
              h("button", { type: "button", className: "dsc-button", onClick: props.onBack }, "← " + dictionary.detailBack),
            ),
          ),
        );
      }

      const active = info.status === "active";
      const resident = info.mode === "resident";
      const needsEnabled = !resident && !settings.longStayEnabled;
      const canToggle = active && !busy && !needsEnabled;
      const ttlMinutes = resident ? settings.longStayTtlMinutes : settings.tempTtlMinutes;
      const stateText = active ? dictionary.detailStatusActive : dictionary.detailStatusCleaned;
      const modeText = resident ? dictionary.detailModeResidentValue : dictionary.detailModeSingleValue;
      const toggleLabel = busy ? dictionary.detailToggleBusy : (resident ? dictionary.detailToggleToSingle : dictionary.detailToggleToResident);
      const hint = active ? (needsEnabled ? dictionary.detailToggleOffHint : "") : dictionary.detailToggleCleanedHint;
      const sourceUrl = safeExternalUrl(info.source_url);

      return h("div", { className: "dsc-detail", "data-plugin": "skill-airlock-detail", "data-candidate-id": info.candidate_id },
        h("section", { className: "dsc-detail-card" },
          h("div", { className: "dsc-detail-head" },
            h("div", { style: { minWidth: "0" } },
              h("p", { className: "dsc-detail-eyebrow" }, dictionary.detailEyebrow),
              h("h2", { className: "dsc-detail-title" }, info.name || dictionary.detailTitle),
              h("p", { className: "dsc-detail-subtitle" }, dictionary.detailSubtitle),
            ),
            h("div", { className: "dsc-detail-badges" },
              h("span", { className: "dsc-detail-badge", "data-tone": active ? "active" : "cleaned" }, stateText),
              h("span", { className: "dsc-detail-badge", "data-tone": resident ? "resident" : "single" }, modeText),
            ),
          ),
          h("div", null,
            h("p", { className: "dsc-detail-section-label" }, dictionary.detailDescription),
            h("p", { className: "dsc-detail-description" }, info.description || dictionary.detailNoDescription),
          ),
          info.source_url ? h("div", null,
            h("p", { className: "dsc-detail-section-label" }, dictionary.detailSource),
            sourceUrl ? h("a", { className: "dsc-detail-link", href: sourceUrl, target: "_blank", rel: "noopener noreferrer" }, dictionary.detailOpenSource + " ↗") : null,
            h("p", { className: "dsc-detail-note", style: { marginTop: "4px", overflowWrap: "anywhere" } }, info.source_url),
            h("p", { className: "dsc-detail-note", style: { marginTop: "4px" } }, dictionary.detailExternalNote),
          ) : null,
          h("div", { className: "dsc-detail-grid" },
            h("div", { className: "dsc-detail-cell" }, h("small", null, dictionary.detailMode), h("strong", null, modeText)),
            h("div", { className: "dsc-detail-cell" }, h("small", null, dictionary.detailStatus), h("strong", null, stateText)),
            h("div", { className: "dsc-detail-cell" }, h("small", null, dictionary.detailTarget), h("strong", null, info.target || info.candidate_id)),
            h("div", { className: "dsc-detail-cell" }, h("small", null, dictionary.detailExpiry), h("strong", null, dictionary.detailExpiryValue.replace("{minutes}", String(ttlMinutes)))),
            h("div", { className: "dsc-detail-cell" }, h("small", null, dictionary.detailActivated), h("strong", null, formatLocalTime(info.activated_at, lang))),
            h("div", { className: "dsc-detail-cell" }, h("small", null, dictionary.detailLastUsed), h("strong", null, formatLocalTime(info.last_used_at, lang))),
          ),
          h("div", { className: "dsc-detail-actions" },
            h("button", {
              type: "button", className: "dsc-button dsc-button-primary",
              disabled: !canToggle,
              onClick: () => { void toggleMode(); },
              title: hint || undefined,
            }, toggleLabel),
            h("button", { type: "button", className: "dsc-button", onClick: props.onBack }, "← " + dictionary.detailBack),
          ),
          hint ? h("p", { className: "dsc-detail-note" }, hint) : null,
          error ? h("p", { className: "dsc-detail-error", role: "alert" }, error) : null,
          actionError ? h("p", { className: "dsc-detail-error", role: "alert" }, actionError) : null,
        ),
      );
    }

    function SkillWorkspace(props) {
      const lang = useLanguage(props.locale);
      const dictionary = COPY[lang] || COPY.en;
      const detail = React.useSyncExternalStore(subscribeDetail, getDetail, getDetail);
      const idSuffix = useInstanceSuffix();
      useSharedStyle("dsc-skill-airlock-main", CSS);
      useSharedStyle("dsc-skill-airlock-detail", DETAIL_CSS);
      const closeWorkspace = () => {
        try { props.onBack?.(); } catch {}
      };
      return h("div", { className: "dsc-workspace", "data-plugin": "skill-airlock-workspace" },
        h("div", { className: "dsc-workspace-inner" },
          h("div", { className: "dsc-workspace-bar" },
            h("div", { className: "dsc-workspace-heading" },
              h(HelpTitle, {
                title: dictionary.workspaceTitle,
                help: dictionary.workspaceSubtitle,
                tipId: "dsc-help-workspace-" + idSuffix,
                titleTag: "strong",
                titleClass: "dsc-workspace-title",
              }),
            ),
            h("button", { type: "button", className: "dsc-button", onClick: closeWorkspace }, "← " + dictionary.workspaceBack),
          ),
          detail
            ? h(SkillDetailPage, {
                detail,
                connection: props.connection,
                locale: props.locale,
                onBack: () => setDetail(null),
              })
            : h(SettingsSection, {
                scope: props.scope,
                locale: props.locale,
                connection: props.connection,
                showHistory: true,
              }),
          h("div", { className: "dsc-help-layer", key: "help-layer" }),
        ),
      );
    }

    function SkillWorkspaceIcon(props) {
      const size = typeof props?.size === "number" && props.size > 0 ? props.size : 16;
      return h("span", { "data-dsh-plugin": "dsh-skill-airlock", style: { display: "inline-flex" } }, mark(size));
    }

    function isChineseLocale(value) {
      return String(value || "").toLowerCase().startsWith("zh");
    }

    function currentLanguage(locale) {
      try {
        const snapshot = typeof locale?.getSnapshot === "function" ? locale.getSnapshot() : locale;
        const active = snapshot?.active ?? snapshot?.language ?? snapshot?.locale ?? snapshot;
        if (active) return isChineseLocale(active) ? "zh" : "en";
      } catch {}
      if (typeof document !== "undefined") {
        return isChineseLocale(document.documentElement?.lang) ? "zh" : "en";
      }
      return "en";
    }

    function makeLanguageStore(locale) {
      const listeners = new Set();
      let off;
      return {
        subscribe(listener) {
          listeners.add(listener);
          if (!off && typeof locale?.subscribe === "function") {
            try {
              off = locale.subscribe(() => {
                for (const item of Array.from(listeners)) {
                  try { item(); } catch {}
                }
              });
            } catch {}
          }
          return () => {
            listeners.delete(listener);
            if (listeners.size === 0 && typeof off === "function") {
              try { off(); } catch {}
              off = undefined;
            }
          };
        },
        getSnapshot() {
          return currentLanguage(locale);
        },
      };
    }

    function useLanguage(locale) {
      const store = React.useMemo(() => makeLanguageStore(locale), [locale]);
      return React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
    }

    function makeDegradedScope() {
      return {
        getSnapshot() { return FALLBACK_SNAPSHOT; },
        subscribe() { return () => {}; },
        set() { return Promise.resolve(false); },
      };
    }

    function servedNamespaces(forms) {
      try {
        const face = typeof forms.describe === "function" ? forms.describe() : undefined;
        const snapshot = face && typeof face.getSnapshot === "function" ? face.getSnapshot() : undefined;
        const rows = snapshot && snapshot.view && Array.isArray(snapshot.view.namespaces) ? snapshot.view.namespaces : undefined;
        if (!rows) return undefined;
        return new Set(rows.map((row) => row && row.ns).filter((ns) => typeof ns === "string"));
      } catch {
        return undefined;
      }
    }

    /**
     * The installed DSH ConfigForms.get(entryId) returns a controller for every
     * key, even for namespaces no Host entry serves (its snapshot is then
     * `{ status: "unavailable", value: undefined }`). Picking the first key that
     * merely has getSnapshot() would therefore always bind the new id and make
     * a legacy entry's settings unreachable. This facade binds to whichever
     * candidate namespace the host actually serves, follows the mirror when it
     * loads later, and falls back to the new id so an unavailable state is
     * still reported to the page instead of silently showing stale values.
     */
    function resolveScope(ctx) {
      let forms;
      try { forms = typeof ctx.get === "function" ? ctx.get("configForms") : undefined; } catch {}
      if (!forms || typeof forms.get !== "function") return makeDegradedScope();
      const controllers = new Map();
      const controllerFor = (key) => {
        if (controllers.has(key)) return controllers.get(key);
        let controller = null;
        try { controller = forms.get(key) ?? null; } catch { controller = null; }
        controllers.set(key, controller);
        return controller;
      };
      const pickKey = () => {
        const served = servedNamespaces(forms);
        if (served !== undefined) {
          for (const key of SCOPE_KEYS) if (served.has(key)) return key;
          return SECTION_ID;
        }
        // Hosts without describe(): trust a controller only once it carries a
        // ready/viewed snapshot; otherwise stay on the new id (loading/unavailable).
        for (const key of SCOPE_KEYS) {
          const controller = controllerFor(key);
          if (!controller || typeof controller.getSnapshot !== "function") continue;
          let snapshot;
          try { snapshot = controller.getSnapshot(); } catch { continue; }
          if (snapshot && (snapshot.status === "ready" || snapshot.value !== undefined)) return key;
        }
        return SECTION_ID;
      };
      const listeners = new Set();
      let wired = false;
      let disposed = false;
      const wiredOffs = [];
      const notify = () => {
        for (const listener of Array.from(listeners)) {
          try { listener(); } catch {}
        }
      };
      const wire = () => {
        if (wired || disposed) return;
        wired = true;
        for (const key of SCOPE_KEYS) {
          const controller = controllerFor(key);
          if (controller && typeof controller.subscribe === "function") {
            try {
              const off = controller.subscribe(notify);
              if (typeof off === "function") wiredOffs.push(off);
            } catch {}
          }
        }
        try {
          const face = typeof forms.describe === "function" ? forms.describe() : undefined;
          if (face && typeof face.subscribe === "function") {
            const off = face.subscribe(notify);
            if (typeof off === "function") wiredOffs.push(off);
          }
        } catch {}
      };
      const active = () => {
        const controller = controllerFor(pickKey());
        return controller && typeof controller.getSnapshot === "function" ? controller : null;
      };
      return {
        getSnapshot() {
          if (disposed) return FALLBACK_SNAPSHOT;
          const controller = active();
          if (!controller) return FALLBACK_SNAPSHOT;
          try { return controller.getSnapshot() ?? FALLBACK_SNAPSHOT; } catch { return FALLBACK_SNAPSHOT; }
        },
        subscribe(listener) {
          if (disposed) return () => {};
          wire();
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        set(field, value) {
          if (disposed) return Promise.resolve(false);
          const controller = active();
          if (!controller || typeof controller.set !== "function") return Promise.resolve(false);
          try { return Promise.resolve(controller.set(field, value)); } catch (error) { return Promise.reject(error); }
        },
        dispose() {
          if (disposed) return;
          disposed = true;
          listeners.clear();
          for (const off of wiredOffs.splice(0)) {
            try { off(); } catch {}
          }
        },
      };
    }

    /**
     * `configForms` is provided by DSH's settings UI, which can finish loading
     * after this immediately-loaded plugin activates. Resolving it only once at
     * apply time leaves the page permanently on FALLBACK_SNAPSHOT (read-only /
     * unavailable). Keep a live facade: when the host supports Cordis
     * injection, bind only inside ctx.inject(["configForms"]) (whether the
     * service arrives before or after activation), switch in with a React
     * notification, and release every subscription on replacement/dispose.
     * Only legacy hosts without ctx.inject bind synchronously from ctx.get().
     */
    function createLiveScope(ctx) {
      const listeners = new Set();
      let innerScope = null;
      let innerOff = null;
      let disposed = false;
      const notify = () => {
        for (const listener of Array.from(listeners)) {
          try { listener(); } catch {}
        }
      };
      const bind = (forms) => {
        if (disposed || !forms || typeof forms.get !== "function") return null;
        const oldOff = innerOff;
        const oldScope = innerScope;
        const next = resolveScope({ get: (name) => (name === "configForms" ? forms : undefined) });
        innerScope = next;
        innerOff = null;
        if (typeof oldOff === "function") {
          try { oldOff(); } catch {}
        }
        if (oldScope && oldScope !== next && typeof oldScope.dispose === "function") {
          try { oldScope.dispose(); } catch {}
        }
        try { innerOff = next.subscribe(notify); } catch { innerOff = null; }
        notify();
        return next;
      };
      const unbind = (expected) => {
        if (expected !== undefined && expected !== innerScope) return;
        const oldOff = innerOff;
        const oldScope = innerScope;
        innerScope = null;
        innerOff = null;
        if (typeof oldOff === "function") {
          try { oldOff(); } catch {}
        }
        if (oldScope && typeof oldScope.dispose === "function") {
          try { oldScope.dispose(); } catch {}
        }
        notify();
      };
      try {
        if (typeof ctx?.inject === "function") {
          ctx.inject(["configForms"], (formsCtx) => {
            let forms;
            try {
              forms = formsCtx?.configForms ?? (typeof formsCtx?.get === "function" ? formsCtx.get("configForms") : undefined);
            } catch {}
            if (!forms || typeof forms.get !== "function") return;
            const install = () => {
              const next = bind(forms);
              return () => unbind(next);
            };
            if (typeof formsCtx?.effect === "function") formsCtx.effect(install, "dsh-skill-airlock: configForms scope");
            else install();
          });
        } else {
          // Legacy/lightweight hosts without Cordis injection: bind immediately
          // when the service already exists; apply's cleanup calls dispose().
          const initial = typeof ctx?.get === "function" ? ctx.get("configForms") : undefined;
          if (initial && typeof initial.get === "function") bind(initial);
        }
      } catch {}
      return {
        getSnapshot() {
          if (disposed) return FALLBACK_SNAPSHOT;
          if (!innerScope) return FALLBACK_SNAPSHOT;
          try { return innerScope.getSnapshot() ?? FALLBACK_SNAPSHOT; } catch { return FALLBACK_SNAPSHOT; }
        },
        subscribe(listener) {
          if (disposed) return () => {};
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        set(field, value) {
          if (disposed) return Promise.resolve(false);
          if (!innerScope) return Promise.resolve(false);
          return innerScope.set(field, value);
        },
        dispose() {
          if (disposed) return;
          const oldOff = innerOff;
          const oldScope = innerScope;
          innerScope = null;
          innerOff = null;
          if (typeof oldOff === "function") {
            try { oldOff(); } catch {}
          }
          if (oldScope && typeof oldScope.dispose === "function") {
            try { oldScope.dispose(); } catch {}
          }
          disposed = true;
          listeners.clear();
        },
      };
    }

    function useScope(scope) {
      const subscribe = React.useCallback((listener) => {
        if (typeof scope?.subscribe !== "function") return () => {};
        try {
          const off = scope.subscribe(listener);
          return typeof off === "function" ? off : () => {};
        } catch {
          return () => {};
        }
      }, [scope]);
      const getSnapshot = React.useCallback(() => {
        try {
          const snapshot = typeof scope?.getSnapshot === "function" ? scope.getSnapshot() : undefined;
          return snapshot && typeof snapshot === "object" ? snapshot : FALLBACK_SNAPSHOT;
        } catch {
          return FALLBACK_SNAPSHOT;
        }
      }, [scope]);
      return React.useSyncExternalStore(subscribe, getSnapshot, () => FALLBACK_SNAPSHOT);
    }

    function clampNumber(value, fallback, limits) {
      const num = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : fallback;
      return Math.min(limits.max, Math.max(limits.min, num));
    }

    function normalizeSettings(raw) {
      const value = raw && typeof raw === "object" ? raw : {};
      return {
        minDownloads: clampNumber(value.minDownloads, RECOMMENDED.minDownloads, LIMITS.minDownloads),
        minStars: clampNumber(value.minStars, RECOMMENDED.minStars, LIMITS.minStars),
        exploratoryMode: value.exploratoryMode === true,
        longStayEnabled: value.longStayEnabled === true,
        tempTtlMinutes: clampNumber(value.tempTtlMinutes, DEFAULT_LIFECYCLE.tempTtlMinutes, LIMITS.tempTtlMinutes),
        longStayTtlMinutes: clampNumber(value.longStayTtlMinutes, DEFAULT_LIFECYCLE.longStayTtlMinutes, LIMITS.longStayTtlMinutes),
      };
    }

    const SETTINGS_FIELDS = Object.freeze([
      "minDownloads", "minStars", "exploratoryMode", "longStayEnabled", "tempTtlMinutes", "longStayTtlMinutes",
    ]);

    function settingsEqual(a, b) {
      const left = normalizeSettings(a);
      const right = normalizeSettings(b);
      return SETTINGS_FIELDS.every((field) => left[field] === right[field]);
    }

    // An unconfirmed write must never read as "written": a missing field is a
    // mismatch, never a default, and booleans/numbers compare strictly.
    function snapshotFieldMatches(raw, field, value) {
      try {
        if (raw === null || typeof raw !== "object") return false;
        const current = typeof raw.get === "function" ? raw.get(field) : raw[field];
        if (current === undefined) return false;
        return current === value;
      } catch {
        return false;
      }
    }

    // Whole-snapshot check after a save: fields this save wrote must be present
    // and strictly equal, untouched fields must still normalize to the target.
    function settingsAppliedToSnapshot(raw, target, writtenFields) {
      if (!target || typeof target !== "object") return false;
      const written = new Set(Array.isArray(writtenFields) ? writtenFields : []);
      const normalized = normalizeSettings(raw);
      for (const field of SETTINGS_FIELDS) {
        if (written.has(field)) {
          if (!snapshotFieldMatches(raw, field, target[field])) return false;
        } else if (normalized[field] !== target[field]) {
          return false;
        }
      }
      return true;
    }

    function safeExternalUrl(value) {
      if (typeof value !== "string" || value.trim() === "") return "";
      try {
        const url = new URL(value.trim());
        return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
      } catch {
        return "";
      }
    }

    // The host answers "not-found" when a temporary skill record is gone; such
    // a failure must clear the detail card instead of leaving a stale state.
    function isRecordGoneError(error) {
      const message = typeof error?.message === "string" ? error.message : String(error ?? "");
      return /no longer available|not-found|not found/i.test(message);
    }

    function shortenPath(value, levels = 2) {
      const text = typeof value === "string" ? value.trim() : "";
      if (!text) return "";
      const separator = text.includes("\\") ? "\\" : "/";
      const parts = text.split(/[\\/]+/).filter((part) => part.length > 0);
      const keep = typeof levels === "number" && levels > 0 ? Math.floor(levels) : 2;
      if (parts.length <= keep) return text;
      return "…" + separator + parts.slice(-keep).join(separator);
    }

    function pruneHistoryView(view, workspaces) {
      const result = { workspaceKey: "", sessionKey: "" };
      const list = Array.isArray(workspaces) ? workspaces : [];
      const workspaceKey = typeof view?.workspaceKey === "string" ? view.workspaceKey : "";
      const workspace = workspaceKey ? list.find((entry) => entry && entry.key === workspaceKey) : null;
      if (!workspace) return result;
      result.workspaceKey = workspaceKey;
      const sessionKey = typeof view?.sessionKey === "string" ? view.sessionKey : "";
      const sessions = Array.isArray(workspace.sessions) ? workspace.sessions : [];
      if (sessionKey && sessions.some((entry) => entry && entry.key === sessionKey)) result.sessionKey = sessionKey;
      return result;
    }

    function toDraft(settings) {
      return {
        minDownloads: String(settings.minDownloads),
        minStars: String(settings.minStars),
        exploratoryMode: settings.exploratoryMode === true,
        longStayEnabled: settings.longStayEnabled === true,
        tempTtlMinutes: String(settings.tempTtlMinutes),
        longStayTtlMinutes: String(settings.longStayTtlMinutes),
      };
    }

    function parseDraft(draft) {
      const downloadsText = String(draft.minDownloads ?? "").trim();
      const starsText = String(draft.minStars ?? "").trim();
      const tempText = String(draft.tempTtlMinutes ?? "").trim();
      const longText = String(draft.longStayTtlMinutes ?? "").trim();
      const downloads = Number(downloadsText);
      const stars = Number(starsText);
      const tempTtl = Number(tempText);
      const longTtl = Number(longText);
      const downloadsValid = downloadsText !== "" && Number.isInteger(downloads)
        && downloads >= LIMITS.minDownloads.min && downloads <= LIMITS.minDownloads.max;
      const starsValid = starsText !== "" && Number.isInteger(stars)
        && stars >= LIMITS.minStars.min && stars <= LIMITS.minStars.max;
      const tempValid = tempText !== "" && Number.isInteger(tempTtl)
        && tempTtl >= LIMITS.tempTtlMinutes.min && tempTtl <= LIMITS.tempTtlMinutes.max;
      const longValid = longText !== "" && Number.isInteger(longTtl)
        && longTtl >= LIMITS.longStayTtlMinutes.min && longTtl <= LIMITS.longStayTtlMinutes.max;
      return {
        downloads, stars, tempTtl, longTtl,
        downloadsValid, starsValid, tempValid, longValid,
      };
    }

    function sleep(ms) {
      return new Promise((resolve) => setTimeout(resolve, ms));
    }

    // Every in-flight scope.set() promise is tracked so the next save can wait
    // for a late write from the previous one instead of racing it.
    const pendingSetters = new Set();
    const PENDING_SETTER_TTL_MS = 30_000;
    const PENDING_SETTER_MAX = 64;
    // Some host builds never settle a config setter, so entries are bounded by
    // age and count instead of only being dropped when they settle.
    function prunePendingSetters(now = Date.now()) {
      for (const entry of Array.from(pendingSetters)) {
        if (now - entry.at > PENDING_SETTER_TTL_MS || pendingSetters.size > PENDING_SETTER_MAX) pendingSetters.delete(entry);
      }
    }
    function trackPendingSetter(promise) {
      const entry = { promise, at: Date.now(), timedOut: false };
      pendingSetters.add(entry);
      const drop = () => { pendingSetters.delete(entry); };
      promise.then(drop, drop);
      prunePendingSetters();
      return entry;
    }

    async function commitWithRetry(scope, field, value, attempts = 4) {
      let attempt = 0;
      const hostMatches = () => {
        try {
          return snapshotFieldMatches(scope?.getSnapshot?.()?.value, field, value);
        } catch {
          return false;
        }
      };
      const once = async () => {
        let timer;
        let entry;
        try {
          entry = trackPendingSetter(Promise.resolve().then(() => scope.set(field, value)).catch(() => false));
          const result = await Promise.race([
            entry.promise,
            new Promise((resolve) => { timer = setTimeout(() => resolve("timeout"), 900); }),
          ]);
          if (result === true) return true;
        } catch {} finally {
          if (timer !== undefined) clearTimeout(timer);
          // A setter that already had its 900 ms budget must not make a later
          // save wait for it again.
          if (entry) entry.timedOut = true;
        }
        // Some host builds apply a boolean config change but leave the setter's
        // promise pending; trust the host snapshot before retrying or reporting failure.
        if (hostMatches()) return true;
        attempt += 1;
        if (attempt >= attempts) return false;
        await sleep(320);
        return once();
      };
      return once();
    }

    function mark(size) {
      const s = typeof size === "number" && size > 0 ? size : 20;
      return h("svg", {
        width: s, height: s, viewBox: "0 0 36 36", fill: "none", "aria-hidden": "true",
        style: { display: "block", flex: "none" },
      },
        h("circle", { cx: 18, cy: 18, r: 12.25, stroke: "currentColor", strokeWidth: 2.2 }),
        h("path", { d: "M23.8 11.7L20.35 19.7L12.2 24.3L15.65 16.3Z", fill: "#E2A23B" }),
        h("path", { d: "M23.8 11.7L20.35 19.7L12.2 24.3L18 18L23.8 11.7Z", fill: "currentColor" }),
        h("circle", { cx: 18, cy: 18, r: 1.8, fill: "var(--dsw-alias-bg-layer-1, #f5f1e8)" }),
      );
    }

    function SettingsIcon(props) {
      const size = typeof props?.size === "number" && props.size > 0 ? props.size : 16;
      return h("span", { "aria-hidden": "true", style: { display: "inline-flex", alignItems: "center", justifyContent: "center", width: size + "px", height: size + "px" } }, mark(size));
    }

    const historyView = { workspaceKey: "", sessionKey: "", query: "" };

    function folderGlyph(size = 18) {
      const s = typeof size === "number" && size > 0 ? size : 18;
      const path = "M3.2 7.3A2.3 2.3 0 0 1 5.5 5h3.7c.6 0 1.2.24 1.63.67L12 6.8h6.5A2.3 2.3 0 0 1 20.8 9.1v7.6a2.3 2.3 0 0 1-2.3 2.3H5.5a2.3 2.3 0 0 1-2.3-2.3z";
      return h("svg", { width: s, height: s, viewBox: "0 0 24 24", fill: "none", "aria-hidden": "true", style: { display: "block", flex: "none" } },
        h("path", { d: path, fill: "currentColor", opacity: .16 }),
        h("path", { d: path, stroke: "currentColor", strokeWidth: 1.55, strokeLinejoin: "round" }),
      );
    }

    function chevronGlyph(size = 14) {
      const s = typeof size === "number" && size > 0 ? size : 14;
      return h("svg", { width: s, height: s, viewBox: "0 0 24 24", fill: "none", "aria-hidden": "true", style: { display: "block", flex: "none" } },
        h("path", { d: "M9 6l6 6-6 6", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" }),
      );
    }

    function LongStayConfirmDialog(props) {
      const dictionary = props.dictionary;
      const dialogRef = React.useRef(null);
      const restoreRef = React.useRef(null);
      const idSuffix = useInstanceSuffix();
      const titleId = "dsc-long-stay-dialog-title-" + idSuffix;
      const leadId = "dsc-long-stay-dialog-lead-" + idSuffix;
      React.useEffect(() => {
        if (typeof document === "undefined") return undefined;
        restoreRef.current = document.activeElement || null;
        return () => {
          const target = restoreRef.current;
          restoreRef.current = null;
          try {
            if (target && typeof target.focus === "function" && target.isConnected !== false) target.focus();
          } catch {}
        };
      }, []);
      React.useEffect(() => {
        const onKey = (event) => {
          if (event.key === "Escape") {
            if (typeof event.preventDefault === "function") event.preventDefault();
            props.onCancel();
            return;
          }
          if (event.key !== "Tab") return;
          const container = dialogRef.current;
          if (!container || typeof container.querySelectorAll !== "function") return;
          const focusable = Array.from(container.querySelectorAll("button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])"));
          if (focusable.length === 0) return;
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          const active = typeof document !== "undefined" ? document.activeElement : null;
          const inside = !!active && typeof container.contains === "function" && container.contains(active);
          const next = event.shiftKey
            ? (!inside || active === first ? last : null)
            : (!inside || active === last ? first : null);
          if (!next) return;
          if (typeof event.preventDefault === "function") event.preventDefault();
          try { next.focus(); } catch {}
        };
        if (typeof window !== "undefined" && typeof window.addEventListener === "function") window.addEventListener("keydown", onKey);
        return () => {
          if (typeof window !== "undefined" && typeof window.removeEventListener === "function") window.removeEventListener("keydown", onKey);
        };
      }, [props.onCancel]);
      const content = h("div", {
        className: "dsc-modal-backdrop",
        role: "presentation",
        onMouseDown: (event) => { if (event.target === event.currentTarget) props.onCancel(); },
      },
        h("div", {
          className: "dsc-modal",
          role: "dialog",
          ref: dialogRef,
          "aria-modal": "true",
          "aria-labelledby": titleId,
          "aria-describedby": leadId,
        },
          h("div", { className: "dsc-modal-head" },
            h("span", { className: "dsc-modal-mark", "aria-hidden": "true" }, "!"),
            h("div", { className: "dsc-modal-head-copy" },
              h("h3", { className: "dsc-modal-title", id: titleId }, dictionary.longStayConfirmTitle),
              h("p", { className: "dsc-modal-lead", id: leadId }, dictionary.longStayConfirmLead),
            ),
          ),
          h("p", { className: "dsc-modal-risk-title" }, dictionary.longStayRiskTitle),
          h("ul", { className: "dsc-modal-risks" },
            h("li", null, dictionary.longStayRiskDuration),
            h("li", null, dictionary.longStayRiskIntegrity),
            h("li", null, dictionary.longStayRiskBoundary),
          ),
          h("p", { className: "dsc-modal-note" }, dictionary.longStayConfirmNote),
          h("div", { className: "dsc-modal-actions" },
            h("button", { type: "button", className: "dsc-button", autoFocus: true, onClick: props.onCancel }, dictionary.longStayCancel),
            h("button", { type: "button", className: "dsc-button dsc-modal-confirm", onClick: props.onConfirm }, dictionary.longStayConfirm),
          ),
        ),
      );
      return ReactDOM && typeof document !== "undefined" && typeof ReactDOM.createPortal === "function"
        ? ReactDOM.createPortal(content, document.body)
        : content;
    }

    function SkillHistoryPanel(props) {
      const lang = useLanguage(props.locale);
      const dictionary = COPY[lang] || COPY.en;
      const [items, setItems] = React.useState([]);
      const [loading, setLoading] = React.useState(true);
      const [error, setError] = React.useState(false);
      const [fetching, setFetching] = React.useState(false);
      const [query, setQueryState] = React.useState(historyView.query || "");
      const [workspaceKey, setWorkspaceKeyState] = React.useState(historyView.workspaceKey || "");
      const [sessionKey, setSessionKeyState] = React.useState(historyView.sessionKey || "");
      const [settings, setSettings] = React.useState(DEFAULT_LIFECYCLE);
      const loadedOnceRef = React.useRef(false);
      const itemsRef = React.useRef([]);
      itemsRef.current = items;
      const idSuffix = useInstanceSuffix();
      const revision = React.useSyncExternalStore(subscribeTailEvents, getTailRevision, getTailRevision);
      const setQuery = (value) => {
        historyView.query = value;
        setQueryState(value);
      };
      const openWorkspace = (key) => {
        historyView.workspaceKey = key;
        historyView.sessionKey = "";
        setWorkspaceKeyState(key);
        setSessionKeyState("");
      };
      const openSession = (key) => {
        historyView.sessionKey = key;
        setSessionKeyState(key);
      };
      const goToWorkspaces = () => {
        historyView.workspaceKey = "";
        historyView.sessionKey = "";
        setWorkspaceKeyState("");
        setSessionKeyState("");
      };
      React.useEffect(() => {
        let cancelled = false;
        // Only the first read shows the loading state; a TTL refresh silently
        // replaces the list once new data arrives.
        if (!loadedOnceRef.current) setLoading(true);
        setFetching(true);
        setError(false);
        Promise.resolve()
          .then(() => callSkillRpc(props.connection, "history", {}))
          .then((value) => {
            if (cancelled) return;
            setItems(Array.isArray(value?.items) ? value.items.filter((item) => item && typeof item.candidate_id === "string") : []);
            setSettings(normalizeLifecycleSettings(value?.settings));
            loadedOnceRef.current = true;
            setLoading(false);
            setFetching(false);
          })
          .catch(() => {
            if (cancelled) return;
            // A failed silent refresh keeps the list on screen; only an empty
            // panel shows the error, and the refresh chain is re-armed.
            setError(itemsRef.current.length === 0);
            setLoading(false);
            setFetching(false);
            requestTailRefresh(60_000);
          });
        return () => { cancelled = true; };
      }, [props.connection, revision]);

      React.useEffect(() => {
        if (items.length === 0) return undefined;
        const delay = nextLifecycleRefreshDelay(items, settings);
        if (delay === undefined) return undefined;
        requestTailRefresh(delay);
        return undefined;
      }, [items, settings.longStayEnabled, settings.tempTtlMinutes, settings.longStayTtlMinutes]);

      const workspaceKeyOf = (item) => (typeof item.workspace_id === "string" && item.workspace_id) || "unassigned";
      const workspaceTitle = (item) => {
        const key = workspaceKeyOf(item);
        if (key === "unassigned" || key.startsWith("cwd:")) return dictionary.historyUnassignedWorkspace;
        return item.workspace_title || dictionary.historyUnassignedWorkspace;
      };
      const shortSessionId = (sessionId) => {
        const value = typeof sessionId === "string" ? sessionId : "";
        if (!value) return "";
        return value.length > 18 ? `${value.slice(0, 8)}…${value.slice(-6)}` : value;
      };
      const sessionLabel = (item) => {
        const short = shortSessionId(item.session_id);
        if (short) return item.session_title ? `${item.session_title} · #${short}` : dictionary.historySessionFallback.replace("{id}", short);
        return dictionary.historyUnknownSession;
      };

      const workspaces = [];
      for (const item of items) {
        const key = workspaceKeyOf(item);
        let workspace = workspaces.find((entry) => entry.key === key);
        if (!workspace) {
          workspace = { key, title: workspaceTitle(item), path: item.workspace_path || "", sessions: [] };
          workspaces.push(workspace);
        }
        const sessionKeyValue = item.session_id || "unknown";
        let session = workspace.sessions.find((entry) => entry.key === sessionKeyValue);
        if (!session) {
          session = { key: sessionKeyValue, label: sessionLabel(item), items: [] };
          workspace.sessions.push(session);
        }
        session.items.push(item);
      }
      for (const workspace of workspaces) {
        workspace.recordCount = 0;
        workspace.activeCount = 0;
        for (const session of workspace.sessions) {
          session.recordCount = session.items.length;
          session.activeCount = session.items.filter((item) => item.status === "active").length;
          session.latestAt = session.items[0]?.activated_at || "";
          workspace.recordCount += session.recordCount;
          workspace.activeCount += session.activeCount;
        }
      }

      const normalizedQuery = query.trim().toLowerCase();
      const searching = normalizedQuery.length > 0;
      const matches = searching
        ? items.filter((item) => [
            item.name,
            item.target,
            item.description,
            item.source_url,
            item.session_title,
            item.session_id,
            workspaceTitle(item),
          ].filter(Boolean).join(" ").toLowerCase().includes(normalizedQuery))
        : [];
      const activeWorkspace = !searching ? workspaces.find((entry) => entry.key === workspaceKey) || null : null;
      const activeSession = activeWorkspace ? activeWorkspace.sessions.find((entry) => entry.key === sessionKey) || null : null;

      React.useEffect(() => {
        if (loading || searching) return;
        const pruned = pruneHistoryView({ workspaceKey, sessionKey }, workspaces);
        if (pruned.workspaceKey !== workspaceKey) {
          historyView.workspaceKey = pruned.workspaceKey;
          setWorkspaceKeyState(pruned.workspaceKey);
        }
        if (pruned.sessionKey !== sessionKey) {
          historyView.sessionKey = pruned.sessionKey;
          setSessionKeyState(pruned.sessionKey);
        }
      }, [loading, searching, items, workspaceKey, sessionKey]);

      const countText = loading
        ? dictionary.historyLoading
        : dictionary[searching ? "historyCountSearch" : "historyCountAll"].replace("{count}", String(searching ? matches.length : items.length));
      const [announcedCount, setAnnouncedCount] = React.useState(countText);
      React.useEffect(() => {
        const timer = setTimeout(() => setAnnouncedCount(countText), 300);
        return () => clearTimeout(timer);
      }, [countText]);

      const renderRow = (item, index, showContext) => {
        const active = item.status === "active";
        const resident = item.mode === "resident";
        return h("button", {
          key: `${item.session_id || "session"}-${item.turn || 0}-${item.candidate_id}-${index}`,
          type: "button",
          className: "dsc-history-row",
          title: dictionary.historyOpenHint,
          onClick: () => openSkillDetails({ candidateId: item.candidate_id, sessionId: item.session_id, turn: item.turn }),
        },
          h("span", { className: "dsc-history-main" },
            h("span", { className: "dsc-history-name" },
              h("span", null, item.name || item.candidate_id),
              h("span", { className: "dsc-history-badge", "data-tone": active ? "active" : "cleaned" }, active ? dictionary.historyActive : dictionary.historyCleaned),
              resident ? h("span", { className: "dsc-history-badge", "data-tone": "resident" }, dictionary.historyResident) : h("span", { className: "dsc-history-badge" }, dictionary.historySingle),
            ),
            showContext ? h("span", { className: "dsc-history-context" }, `${workspaceTitle(item)} / ${sessionLabel(item)}`) : null,
            h("span", { className: "dsc-history-target" }, item.target || item.candidate_id),
            item.description ? h("span", { className: "dsc-history-desc" }, item.description) : null,
          ),
          h("span", { className: "dsc-history-side" },
            h("span", null, formatLocalTime(item.activated_at, lang)),
            h("span", null, dictionary.historyOpenHint + " ↗"),
          ),
        );
      };

      const renderFolder = (key, title, sub, meta, activeCount, onClick, subTitle) => h("button", {
        key,
        type: "button",
        className: "dsc-folder-row",
        onClick,
      },
        h("span", { className: "dsc-folder-icon", "aria-hidden": "true" }, folderGlyph(18)),
        h("span", { className: "dsc-folder-main" },
          h("span", { className: "dsc-folder-title" }, title),
          sub ? h("span", { className: "dsc-folder-sub", title: subTitle || sub }, sub) : null,
        ),
        h("span", { className: "dsc-folder-meta" },
          h("strong", null, meta),
          activeCount > 0 ? h("span", { className: "dsc-folder-active" }, dictionary.historySessionActiveMeta.replace("{active}", String(activeCount))) : null,
        ),
        h("span", { className: "dsc-folder-chevron", "aria-hidden": "true" }, chevronGlyph(14)),
      );

      const crumbs = [];
      if (searching) {
        crumbs.push(h("span", { key: "search", className: "dsc-history-crumb", "aria-current": "page" }, dictionary.historySearchContext));
      } else {
        crumbs.push(h("button", {
          key: "root", type: "button", className: "dsc-history-crumb",
          "aria-current": activeWorkspace ? undefined : "page",
          onClick: activeWorkspace ? goToWorkspaces : undefined,
        }, dictionary.historyBreadcrumbRoot));
        if (activeWorkspace) {
          crumbs.push(h("span", { key: "sep1", className: "dsc-history-crumb-sep", "aria-hidden": "true" }, "/"));
          crumbs.push(h("button", {
            key: "workspace", type: "button", className: "dsc-history-crumb", title: activeWorkspace.path || activeWorkspace.title,
            "aria-current": activeSession ? undefined : "page",
            onClick: activeSession ? () => openWorkspace(activeWorkspace.key) : undefined,
          }, activeWorkspace.title));
        }
        if (activeSession) {
          crumbs.push(h("span", { key: "sep2", className: "dsc-history-crumb-sep", "aria-hidden": "true" }, "/"));
          crumbs.push(h("button", {
            key: "session", type: "button", className: "dsc-history-crumb", title: activeSession.key,
            "aria-current": "page",
          }, activeSession.label));
        }
      }

      let content = null;
      if (loading) {
        content = h("p", { className: "dsc-history-empty", role: "status" }, dictionary.historyLoading);
      } else if (error) {
        content = h("p", { className: "dsc-detail-error", role: "alert" }, dictionary.historyLoadError);
      } else if (items.length === 0) {
        content = h("p", { className: "dsc-history-empty" }, dictionary.historyEmpty);
      } else if (searching) {
        content = matches.length === 0
          ? h("p", { className: "dsc-history-empty" }, dictionary.historyNoMatch)
          : h("div", { className: "dsc-history-list" }, matches.map((item, index) => renderRow(item, index, true)));
      } else if (!activeWorkspace) {
        content = h("div", { className: "dsc-folder-list" },
          workspaces.map((workspace) => renderFolder(
            workspace.key,
            workspace.title,
            shortenPath(workspace.path),
            dictionary.historyWorkspaceFolderMeta.replace("{sessions}", String(workspace.sessions.length)).replace("{records}", String(workspace.recordCount)),
            workspace.activeCount,
            () => openWorkspace(workspace.key),
            workspace.path,
          )),
        );
      } else if (!activeSession) {
        content = h("div", { className: "dsc-folder-list" },
          activeWorkspace.sessions.map((session) => renderFolder(
            session.key,
            session.label,
            formatLocalTime(session.latestAt, lang),
            dictionary.historySessionFolderMeta.replace("{records}", String(session.recordCount)),
            session.activeCount,
            () => openSession(session.key),
          )),
        );
      } else {
        content = h("div", { className: "dsc-history-list" }, activeSession.items.map((item, index) => renderRow(item, index, false)));
      }

      return h("section", { className: "dsc-panel dsc-history", key: "history", "data-plugin": "skill-airlock-history" },
        h("div", { className: "dsc-panel-head" },
          h("div", { className: "dsc-panel-heading" },
            h(HelpTitle, { title: dictionary.historyTitle, help: dictionary.historyHelp, tipId: "dsc-help-history-" + idSuffix }),
          ),
        ),
        h("div", { className: "dsc-history-body" },
          h("div", { className: "dsc-history-tools" },
            h("input", {
              className: "dsc-history-search",
              type: "search",
              value: query,
              placeholder: dictionary.historySearchPlaceholder,
              "aria-label": dictionary.historySearchAria,
              onChange: (event) => setQuery(event.target.value),
            }),
            h("span", { className: "dsc-history-count" }, countText),
            h("span", { className: "dsc-sr-only", "aria-live": "polite" }, announcedCount),
            h("button", {
              type: "button",
              className: "dsc-button",
              style: { minHeight: "38px", padding: "0 12px" },
              disabled: fetching,
              onClick: bumpTailRevision,
            }, fetching ? dictionary.historyRefreshing : dictionary.historyRefresh),
          ),
          h("nav", { className: "dsc-history-breadcrumb", "aria-label": dictionary.historyBreadcrumbAria }, crumbs),
          content,
        ),
      );
    }

    function SettingsSection(props) {
      const scope = props.scope;
      const snapshot = useScope(scope);
      const lang = useLanguage(props.locale);
      const dictionary = COPY[lang] || COPY.en;
      const t = React.useCallback((key, vars) => {
        let text = dictionary[key] ?? COPY.en[key] ?? key;
        if (vars) {
          for (const [name, value] of Object.entries(vars)) text = text.replaceAll(`{${name}}`, String(value));
        }
        return text;
      }, [dictionary]);
      const rawValue = snapshot?.value;
      const hostValue = React.useMemo(() => normalizeSettings(rawValue), [rawValue]);
      const writable = snapshot?.writable === true;
      const scopeStatus = snapshot?.status;
      const loading = rawValue === undefined && scopeStatus !== "unavailable" && scopeStatus !== "error";

      const [draft, setDraft] = React.useState(() => toDraft(hostValue));
      const [dirty, setDirty] = React.useState(false);
      const [saving, setSaving] = React.useState(false);
      const [feedback, setFeedback] = React.useState(null);
      const [longStayConfirmOpen, setLongStayConfirmOpen] = React.useState(false);
      const [savedBaseline, setSavedBaseline] = React.useState(null);
      const saveGenRef = React.useRef(0);
      const idSuffix = useInstanceSuffix();
      const domId = (name) => name + "-" + idSuffix;
      useSharedStyle("dsc-skill-airlock-main", CSS);

      React.useEffect(() => {
        if (dirty || saving || loading) return;
        // After a save the local target is the baseline: a lagging host snapshot
        // must not overwrite the draft until the host catches up with it.
        if (savedBaseline && !settingsEqual(hostValue, savedBaseline)) return;
        setDraft(toDraft(hostValue));
        if (savedBaseline) setSavedBaseline(null);
      }, [hostValue.minDownloads, hostValue.minStars, hostValue.exploratoryMode, hostValue.longStayEnabled, hostValue.tempTtlMinutes, hostValue.longStayTtlMinutes, loading, dirty, saving, savedBaseline]);

      React.useEffect(() => {
        if (!savedBaseline) return undefined;
        // A host that normalizes or rejects a written value would otherwise keep
        // the draft frozen forever; release the baseline after a short grace so
        // later external changes can sync again.
        const id = setTimeout(() => setSavedBaseline(null), 10_000);
        return () => clearTimeout(id);
      }, [savedBaseline]);

      const parsed = parseDraft(draft);
      const valid = parsed.downloadsValid && parsed.starsValid && parsed.tempValid && parsed.longValid;
      const formatNumber = (value) => {
        try { return new Intl.NumberFormat(lang === "zh" ? "zh-CN" : "en-US").format(value); }
        catch { return String(value); }
      };

      const updateDraft = (patch) => {
        setDraft((previous) => ({ ...previous, ...patch }));
        setDirty(true);
        setSavedBaseline(null);
        setFeedback(null);
      };

      const closeLongStayConfirm = React.useCallback(() => {
        setLongStayConfirmOpen(false);
      }, []);
      const confirmLongStay = React.useCallback(() => {
        setLongStayConfirmOpen(false);
        setDraft((previous) => ({ ...previous, longStayEnabled: true }));
        setDirty(true);
        setSavedBaseline(null);
        setFeedback(null);
      }, []);

      const resetRecommended = () => {
        setDraft((previous) => ({
          ...previous,
          minDownloads: String(RECOMMENDED.minDownloads),
          minStars: String(RECOMMENDED.minStars),
        }));
        setDirty(true);
        setSavedBaseline(null);
        setFeedback(null);
      };

      const discard = () => {
        if (saving) return;
        setDraft(toDraft(hostValue));
        setDirty(false);
        setSavedBaseline(null);
        setFeedback(null);
      };

      const fieldLabel = (field) => ({
        minDownloads: t("downloadsLabel"),
        minStars: t("starsLabel"),
        exploratoryMode: t("exploratoryLabel"),
        longStayEnabled: t("longStayLabel"),
        tempTtlMinutes: t("ttlShortLabel"),
        longStayTtlMinutes: t("ttlLongLabel"),
      }[field] || field);

      const save = async () => {
        if (!writable || saving) return;
        if (!valid) {
          setFeedback({ tone: "error", text: t("invalidFix") });
          return;
        }
        const target = {
          minDownloads: parsed.downloads,
          minStars: parsed.stars,
          exploratoryMode: draft.exploratoryMode === true,
          longStayEnabled: draft.longStayEnabled === true,
          tempTtlMinutes: parsed.tempTtl,
          longStayTtlMinutes: parsed.longTtl,
        };
        saveGenRef.current += 1;
        const generation = saveGenRef.current;
        const written = [];
        const writtenText = () => written.map(fieldLabel).join(lang === "zh" ? "、" : ", ");
        const fail = () => setFeedback({
          tone: "error",
          text: written.length > 0 ? t("savePartial", { fields: writtenText() }) : t("saveFailed"),
        });
        setSaving(true);
        setFeedback({ tone: "info", text: t("saving") });
        try {
          // Let writes left over from a previous save land before writing new values.
          prunePendingSetters();
          // Wait only for writes that are still within their own budget; a
          // setter that already timed out has had its chance and would
          // otherwise add two seconds to every later save.
          const inFlight = Array.from(pendingSetters).filter((entry) => !entry.timedOut).map((entry) => entry.promise);
          if (inFlight.length > 0) await Promise.race([Promise.allSettled(inFlight), sleep(2000)]);
          if (saveGenRef.current !== generation) return;
          for (const field of SETTINGS_FIELDS) {
            if (target[field] === hostValue[field]) continue;
            const ok = await commitWithRetry(scope, field, target[field]);
            if (saveGenRef.current !== generation) return;
            if (!ok) { fail(); return; }
            written.push(field);
          }
          const applied = () => settingsAppliedToSnapshot(scope?.getSnapshot?.()?.value, target, written);
          if (!applied()) {
            await sleep(320);
            if (saveGenRef.current !== generation) return;
            if (!applied()) { fail(); return; }
          }
          setDirty(false);
          setSavedBaseline(target);
          setFeedback({ tone: "success", text: t("saved") });
        } catch {
          if (saveGenRef.current === generation) fail();
        } finally {
          if (saveGenRef.current === generation) setSaving(false);
        }
      };

      const disabled = !writable || saving;
      const numericDownloads = parsed.downloadsValid ? parsed.downloads : hostValue.minDownloads;
      const numericStars = parsed.starsValid ? parsed.stars : hostValue.minStars;
      let previewTone = "";
      let previewText;
      let previewNote;
      if (!valid) {
        previewText = t("previewInvalid");
        previewTone = "warn";
        previewNote = t("invalidFix");
      } else {
        previewText = numericStars === 0
          ? t("previewNoStars", { downloads: formatNumber(numericDownloads) })
          : t("preview", { downloads: formatNumber(numericDownloads), stars: formatNumber(numericStars) });
        previewNote = t("atRecommended");
        if (numericDownloads < RECOMMENDED.minDownloads || numericStars < RECOMMENDED.minStars) {
          previewTone = "warn";
          previewNote = t("relaxed");
        } else if (numericDownloads > RECOMMENDED.minDownloads || numericStars > RECOMMENDED.minStars) {
          previewNote = t("strict");
        }
      }

      const hero = h("header", { className: "dsc-hero", key: "hero" },
        h("div", { className: "dsc-hero-main" },
          h("p", { className: "dsc-eyebrow" }, h("span", { className: "dsc-mark" }, mark(16)), h("span", null, t("eyebrow"))),
          h(HelpTitle, {
            wrapper: "div",
            titleTag: "h2",
            titleClass: "dsc-title",
            titleId: domId("dsc-settings-title"),
            tipId: domId("dsc-help-hero"),
            title: t("title"),
            help: t("subtitle"),
          }),
        ),
        h("div", { className: "dsc-version", key: "version" },
          h("small", null, t("versionLabel")),
          h("strong", null, "v" + PLUGIN_VERSION),
        ),
      );

      const feedbackText = feedback ? feedback.text : dirty ? t("dirty") : t("inSync");
      const feedbackTone = feedback ? feedback.tone : dirty ? "warn" : "idle";
      const fields = parsed.downloadsValid ? "" : t("invalid", { min: LIMITS.minDownloads.min, max: LIMITS.minDownloads.max });
      const starsError = parsed.starsValid ? "" : t("invalid", { min: LIMITS.minStars.min, max: LIMITS.minStars.max });
      const tempError = parsed.tempValid ? "" : t("invalid", { min: LIMITS.tempTtlMinutes.min, max: LIMITS.tempTtlMinutes.max });
      const longError = parsed.longValid ? "" : t("invalid", { min: LIMITS.longStayTtlMinutes.min, max: LIMITS.longStayTtlMinutes.max });

      if (loading) {
        return h("div", { className: "dsc-root", "data-plugin": SECTION_ID },
          hero,
          h("section", { className: "dsc-panel dsc-loading", role: "status", "aria-live": "polite", "aria-busy": "true" },
            h("span", { className: "dsc-skeleton", "aria-hidden": "true" }),
            h("span", null, t("loading")),
          ),
          h("div", { className: "dsc-help-layer", key: "help-layer" }),
        );
      }

      return h("div", { className: "dsc-root", "data-plugin": SECTION_ID, "aria-labelledby": domId("dsc-settings-title") },
        hero,
        !writable ? h("div", { className: "dsc-banner", role: "status" }, t("readOnly")) : null,
        h("section", { className: "dsc-panel", key: "scope" },
          h("div", { className: "dsc-panel-head" },
            h("div", { className: "dsc-panel-heading" },
              h(HelpTitle, { title: t("scopeTitle"), help: t("scopeHelp"), tipId: domId("dsc-help-scope") }),
            ),
          ),
          h("div", { className: "dsc-switch-row" },
            h("div", { className: "dsc-switch-copy" },
              h("label", { className: "dsc-switch-title", htmlFor: domId("dsc-exploratory") },
                h("span", null, t("exploratoryLabel")),
                h("span", { className: "dsc-switch-state", "data-on": draft.exploratoryMode ? "true" : "false" },
                  draft.exploratoryMode ? t("exploratoryOn") : t("exploratoryOff"),
                ),
              ),
              h("p", { className: "dsc-hint", id: domId("dsc-exploratory-hint"), style: { margin: 0 } }, t("exploratoryHint")),
            ),
            h("label", { className: "dsc-switch" },
              h("input", {
                type: "checkbox",
                id: domId("dsc-exploratory"),
                checked: draft.exploratoryMode,
                disabled: disabled,
                "aria-describedby": domId("dsc-exploratory-hint"),
                onChange: (event) => updateDraft({ exploratoryMode: event.target.checked }),
              }),
              h("span", { className: "dsc-switch-track", "aria-hidden": "true" }),
            ),
          ),
        ),
        h("section", { className: "dsc-panel", key: "ledger" },
          h("div", { className: "dsc-panel-head" },
            h("div", { className: "dsc-panel-heading" },
              h(HelpTitle, { title: t("panelTitle"), help: t("ledgerHelp"), tipId: domId("dsc-help-ledger") }),
            ),
            h("span", { className: "dsc-state", "data-live": writable ? "true" : "false", title: writable ? t("enabled") : t("readOnlyShort") },
              h("span", { className: "dsc-dot", "aria-hidden": "true" }),
              h("span", null, writable ? t("enabled") : t("readOnlyShort")),
            ),
          ),
          h("div", { className: "dsc-grid" },
            h("div", { className: "dsc-field" },
              h("label", { className: "dsc-field-label", htmlFor: domId("dsc-min-downloads") },
                h("span", null, t("downloadsLabel")),
                h("span", { className: "dsc-recommended" }, t("recommended") + " " + RECOMMENDED.minDownloads.toLocaleString("en-US")),
              ),
              h("div", { className: "dsc-input-row" },
                h("input", {
                  className: "dsc-input",
                  id: domId("dsc-min-downloads"),
                  type: "number",
                  inputMode: "numeric",
                  min: LIMITS.minDownloads.min,
                  max: LIMITS.minDownloads.max,
                  step: 1,
                  value: draft.minDownloads,
                  disabled: disabled,
                  "aria-invalid": parsed.downloadsValid ? undefined : "true",
                  "aria-describedby": domId("dsc-min-downloads-hint") + (parsed.downloadsValid ? "" : " " + domId("dsc-min-downloads-error")),
                  onChange: (event) => updateDraft({ minDownloads: event.target.value }),
                }),
                h("span", { className: "dsc-unit", "aria-hidden": "true" }, t("downloadsUnit")),
              ),
              h("p", { className: "dsc-hint", id: domId("dsc-min-downloads-hint") }, t("downloadsHint")),
              parsed.downloadsValid ? null : h("p", { className: "dsc-error", id: domId("dsc-min-downloads-error") }, fields),
            ),
            h("div", { className: "dsc-field" },
              h("label", { className: "dsc-field-label", htmlFor: domId("dsc-min-stars") },
                h("span", null, t("starsLabel")),
                h("span", { className: "dsc-recommended" }, t("recommended") + " " + RECOMMENDED.minStars),
              ),
              h("div", { className: "dsc-input-row" },
                h("input", {
                  className: "dsc-input",
                  id: domId("dsc-min-stars"),
                  type: "number",
                  inputMode: "numeric",
                  min: LIMITS.minStars.min,
                  max: LIMITS.minStars.max,
                  step: 1,
                  value: draft.minStars,
                  disabled: disabled,
                  "aria-invalid": parsed.starsValid ? undefined : "true",
                  "aria-describedby": domId("dsc-min-stars-hint") + (parsed.starsValid ? "" : " " + domId("dsc-min-stars-error")),
                  onChange: (event) => updateDraft({ minStars: event.target.value }),
                }),
                h("span", { className: "dsc-unit", "aria-hidden": "true" }, t("starsUnit")),
              ),
              h("p", { className: "dsc-hint", id: domId("dsc-min-stars-hint") }, t("starsHint")),
              parsed.starsValid ? null : h("p", { className: "dsc-error", id: domId("dsc-min-stars-error") }, starsError),
            ),
          ),
          h("div", { className: "dsc-preview", role: "group", "aria-label": t("previewLabel") },
            h("div", null, h("small", null, t("previewLabel") + " · "), h("strong", null, previewText)),
            h("span", { className: "dsc-preview-note", "data-tone": previewTone || undefined }, previewNote),
          ),
          h("div", { className: "dsc-footer" },
            h("p", { className: "dsc-feedback", role: "status", "aria-live": "polite", "data-tone": feedbackTone }, feedbackText),
            h("div", { className: "dsc-actions" },
              h("button", { type: "button", className: "dsc-button", onClick: resetRecommended, disabled: disabled }, t("reset")),
              h("button", { type: "button", className: "dsc-button", onClick: discard, disabled: disabled || !dirty }, t("discard")),
              h("button", {
                type: "button",
                className: "dsc-button dsc-button-primary",
                onClick: save,
                disabled: disabled || saving || !dirty || !valid,
              }, saving ? t("saving") : t("save")),
            ),
            h("p", { className: "dsc-footer-note" }, t("footerNote")),
          ),
        ),
        h("section", { className: "dsc-panel", key: "lifecycle" },
          h("div", { className: "dsc-panel-head" },
            h("div", { className: "dsc-panel-heading" },
              h(HelpTitle, { title: t("longLifeTitle"), help: t("longLifeHelp"), tipId: domId("dsc-help-lifecycle") }),
            ),
          ),
          h("div", { className: "dsc-switch-row" },
            h("div", { className: "dsc-switch-copy" },
              h("label", { className: "dsc-switch-title", htmlFor: domId("dsc-long-stay") },
                h("span", null, t("longStayLabel")),
                h("span", { className: "dsc-switch-state", "data-on": draft.longStayEnabled ? "true" : "false" },
                  draft.longStayEnabled ? t("longStayOn") : t("longStayOff"),
                ),
              ),
              h("p", { className: "dsc-hint", id: domId("dsc-long-stay-hint"), style: { margin: 0 } }, t("longStayHint")),
            ),
            h("label", { className: "dsc-switch" },
              h("input", {
                type: "checkbox",
                id: domId("dsc-long-stay"),
                checked: draft.longStayEnabled,
                disabled: disabled,
                "aria-describedby": domId("dsc-long-stay-hint"),
                onChange: (event) => {
                  if (event.target.checked) setLongStayConfirmOpen(true);
                  else updateDraft({ longStayEnabled: false });
                },
              }),
              h("span", { className: "dsc-switch-track", "aria-hidden": "true" }),
            ),
          ),
          h("div", { className: "dsc-ttl-grid" },
            h("div", { className: "dsc-field" },
              h("label", { className: "dsc-field-label", htmlFor: domId("dsc-temp-ttl") }, h("span", null, t("ttlShortLabel"))),
              h("div", { className: "dsc-input-row" },
                h("input", {
                  className: "dsc-input",
                  id: domId("dsc-temp-ttl"),
                  type: "number",
                  inputMode: "numeric",
                  min: LIMITS.tempTtlMinutes.min,
                  max: LIMITS.tempTtlMinutes.max,
                  step: 1,
                  value: draft.tempTtlMinutes,
                  disabled: disabled,
                  "aria-invalid": parsed.tempValid ? undefined : "true",
                  "aria-describedby": domId("dsc-temp-ttl-hint") + (parsed.tempValid ? "" : " " + domId("dsc-temp-ttl-error")),
                  onChange: (event) => updateDraft({ tempTtlMinutes: event.target.value }),
                }),
                h("span", { className: "dsc-unit", "aria-hidden": "true" }, t("ttlUnit")),
              ),
              h("p", { className: "dsc-hint", id: domId("dsc-temp-ttl-hint") }, t("ttlShortHint")),
              parsed.tempValid ? null : h("p", { className: "dsc-error", id: domId("dsc-temp-ttl-error") }, tempError),
            ),
            h("div", { className: "dsc-field" },
              h("label", { className: "dsc-field-label", htmlFor: domId("dsc-long-ttl") }, h("span", null, t("ttlLongLabel"))),
              h("div", { className: "dsc-input-row" },
                h("input", {
                  className: "dsc-input",
                  id: domId("dsc-long-ttl"),
                  type: "number",
                  inputMode: "numeric",
                  min: LIMITS.longStayTtlMinutes.min,
                  max: LIMITS.longStayTtlMinutes.max,
                  step: 1,
                  value: draft.longStayTtlMinutes,
                  disabled: disabled,
                  "aria-invalid": parsed.longValid ? undefined : "true",
                  "aria-describedby": domId("dsc-long-ttl-hint") + (parsed.longValid ? "" : " " + domId("dsc-long-ttl-error")),
                  onChange: (event) => updateDraft({ longStayTtlMinutes: event.target.value }),
                }),
                h("span", { className: "dsc-unit", "aria-hidden": "true" }, t("ttlUnit")),
              ),
              h("p", { className: "dsc-hint", id: domId("dsc-long-ttl-hint") }, t("ttlLongHint")),
              parsed.longValid ? null : h("p", { className: "dsc-error", id: domId("dsc-long-ttl-error") }, longError),
            ),
          ),
        ),
        props.showHistory ? h(SkillHistoryPanel, { connection: props.connection, locale: props.locale }) : null,
        longStayConfirmOpen ? h(LongStayConfirmDialog, {
          dictionary,
          onCancel: closeLongStayConfirm,
          onConfirm: confirmLongStay,
        }) : null,
        h("div", { className: "dsc-help-layer", key: "help-layer" }),
      );
    }

    return {
      inject: ["slots", "connection"],
      __test: {
        snapshotFieldMatches,
        settingsEqual,
        settingsAppliedToSnapshot,
        normalizeSettings,
        normalizeLifecycleSettings,
        toDraft,
        parseDraft,
        nextLifecycleRefreshDelay,
        safeExternalUrl,
        isRecordGoneError,
        shortenPath,
        pruneHistoryView,
        ensureSharedStyle,
        requestTailRefresh,
        clearTailRefresh,
        computeTailMenuPosition,
        bumpTailRevision,
        subscribeTailEvents,
        getTailRevision,
        resolveScope,
        createLiveScope,
        trackPendingSetter,
        prunePendingSetters,
        historyView,
        moduleState: () => ({
          tailListeners: tailEvents.listeners.size,
          detailListeners: detailStore.listeners.size,
          detail: detailStore.detail,
          pendingSetters: pendingSetters.size,
          refreshScheduled: tailScheduler.timer !== undefined,
          historyView: { ...historyView },
        }),
      },
      apply(ctx) {
        const locale = typeof ctx.get === "function" ? ctx.get("locale") : undefined;
        const connection = ctx.connection ?? (typeof ctx.get === "function" ? ctx.get("connection") : undefined);
        const scope = createLiveScope(ctx);
        const disposers = [];
        const track = (result) => {
          if (typeof result === "function") disposers.push(result);
          return result;
        };
        track(() => scope.dispose());
        detailLauncher.open = (panelId) => {
          try {
            const layout = typeof ctx.get === "function" ? ctx.get("layout") : undefined;
            if (layout && typeof layout.selectPanel === "function") layout.selectPanel(panelId);
          } catch {}
        };
        const title = () => {
          const lang = currentLanguage(locale);
          return (COPY[lang] || COPY.en).sectionTitle;
        };
        track(ctx.slots.inject("settings.section", () => ctx.slots.register({
          name: "settings.section",
          id: SECTION_ID,
          order: 250,
          label: title,
          inject: () => ({ scope, locale, connection }),
        }, SettingsSection), "dsh-skill-airlock: settings section"));
        track(ctx.slots.inject("settings.section.icon", () => ctx.slots.register({
          name: "settings.section.icon",
          id: SECTION_ID,
          order: 250,
          inject: () => ({}),
        }, SettingsIcon), "dsh-skill-airlock: settings section icon"));
        track(ctx.slots.inject("conversation.chat.turnTail", () => ctx.slots.register({
          name: "conversation.chat.turnTail",
          id: "skill-airlock/temporary-skills",
          order: 110,
          label: () => (COPY[currentLanguage(locale)] || COPY.en).tailLabel,
          inject: (owner) => {
            const sessionId = typeof owner === "string" ? owner : owner?.sessionId;
            return {
              ...(typeof sessionId === "string" && sessionId ? { sessionId } : {}),
              connection,
              locale,
            };
          },
        }, TemporarySkillsTail), "dsh-skill-airlock: temporary skills turn tail"));
        track(ctx.slots.inject("main", () => ctx.slots.register({
          name: "main",
          key: WORKSPACE_PANEL_ID,
          inject: () => ({
            scope,
            locale,
            connection,
            onBack: () => {
              try {
                const layout = typeof ctx.get === "function" ? ctx.get("layout") : undefined;
                if (layout && typeof layout.selectPanel === "function") layout.selectPanel("conversation");
              } catch {}
            },
          }),
        }, SkillWorkspace), "dsh-skill-airlock: skill airlock workspace"));
        track(ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
          name: "sidebar.panellist",
          id: WORKSPACE_PANEL_ID,
          order: 26,
          label: title,
          inject: () => ({}),
        }, SkillWorkspaceIcon), "dsh-skill-airlock: sidebar entry"));
        return () => {
          for (const dispose of disposers.splice(0)) {
            try { dispose(); } catch {}
          }
          detailLauncher.open = null;
          pendingSetters.clear();
          historyView.workspaceKey = "";
          historyView.sessionKey = "";
          historyView.query = "";
          clearTailRefresh();
          // Listeners and the open detail belong to mounted React components,
          // which unsubscribe on unmount. Clearing them here would strand a
          // still-mounted panel when the host disposes the plugin before React
          // unmounts its tree.
        };
      },
    };
  },
});
