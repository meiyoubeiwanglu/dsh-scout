window.__ModuleLoader__.load({
  id: "dsh-skill-scout",
  factory(require) {
    const React = require("react");
    const h = React.createElement;

    const PLUGIN_VERSION = "1.5.2";
    const SECTION_ID = "skill-scout";
    const TURN_SKILLS_CHANNEL = "/dsh-skill-scout-turn-skills";
    const RECOMMENDED = Object.freeze({ minDownloads: 1000, minStars: 20 });
    const LIMITS = Object.freeze({
      minDownloads: { min: 100, max: 10_000_000 },
      minStars: { min: 0, max: 1_000_000 },
    });
    const FALLBACK_SNAPSHOT = Object.freeze({
      value: RECOMMENDED,
      writable: false,
      status: "unavailable",
    });

    const COPY = {
      zh: {
        sectionTitle: "技能侦察",
        eyebrow: "SKILL SCOUT / 推荐准入控制",
        title: "推荐准入条件",
        subtitle: "决定市场候选何时有资格进入隔离审计。这里只调整推荐门槛；隔离、静态审计、逐文件复核仍会照常执行。",
        versionLabel: "插件版本",
        loading: "正在读取当前配置…",
        enabled: "已启用",
        readOnlyShort: "只读",
        readOnly: "当前配置是只读或配置服务不可用，暂时无法保存；工具栏显示的仍是本机当前值。",
        panelTitle: "门槛账本",
        panelMeta: "本地 profile 配置",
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
        saved: "已保存，工具与提示词已使用新门槛",
        saveFailed: "保存未确认写入，配置没有生效；草稿已保留，可重试。",
        invalid: "请输入 {min}–{max} 的整数",
        invalidFix: "请先修正标红的字段再保存。",
        footerNote: "保存后插件会重新载入配置；已隔离候选和已安装技能不会被改动。",
        tailLabel: "临时技能",
        tailActive: "使用中",
        tailCleaned: "已清理",
        tailAria: "本回合临时调用的市场技能",
      },
      en: {
        sectionTitle: "Skill Scout",
        eyebrow: "SKILL SCOUT / ROUTING CONTROL",
        title: "Recommendation floors",
        subtitle: "Decide when a marketplace candidate is eligible for quarantined review. These thresholds do not skip isolation, static audit, or file-by-file code review.",
        versionLabel: "Plugin version",
        loading: "Reading current configuration…",
        enabled: "Enabled",
        readOnlyShort: "Read-only",
        readOnly: "Configuration is read-only or the form service is unavailable. Values below still reflect the active host configuration.",
        panelTitle: "Threshold ledger",
        panelMeta: "Local profile configuration",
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
        saved: "Saved. The tool and guidance now use the new floors.",
        saveFailed: "Save was not confirmed; configuration did not change. Your draft is kept for retry.",
        invalid: "Enter a whole number from {min} to {max}",
        invalidFix: "Fix the highlighted fields before saving.",
        footerNote: "Saving reloads the plugin configuration; quarantined candidates and installed skills are untouched.",
        tailLabel: "Temporary skills",
        tailActive: "in use",
        tailCleaned: "cleaned",
        tailAria: "Marketplace skills temporarily used in this turn",
      },
    };

    const CSS = `
      .dsc-root {
        --dsc-line: var(--dsw-alias-border-l1, transparent);
        --dsc-strong-line: var(--dsw-alias-border-l2, transparent);
        --dsc-text: var(--dsw-alias-label-primary, inherit);
        --dsc-muted: var(--dsw-alias-label-secondary, inherit);
        --dsc-faint: var(--dsw-alias-label-secondary, inherit);
        color: var(--dsc-text);
        display: grid;
        gap: 16px;
        width: 100%;
        max-width: 860px;
        padding: 0 0 24px;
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
        padding: 24px 24px 22px 28px;
        border: 1px solid var(--dsc-line);
        border-radius: 18px;
        overflow: hidden;
        background:
          linear-gradient(135deg, var(--dsw-alias-bg-layer-1, transparent), var(--dsw-alias-bg-layer-2, transparent));
      }
      .dsc-hero::before {
        content: "";
        position: absolute;
        inset: 0 auto 0 0;
        width: 4px;
        background: var(--dsw-alias-brand-primary, currentColor);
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
        opacity: .35;
        pointer-events: none;
      }
      .dsc-hero-main { position: relative; z-index: 1; display: grid; gap: 9px; min-width: 0; }
      .dsc-eyebrow {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        margin: 0;
        font-family: ui-monospace, "Cascadia Mono", "SFMono-Regular", Consolas, monospace;
        font-size: 10px;
        line-height: 1.4;
        letter-spacing: .14em;
        color: var(--dsc-muted);
      }
      .dsc-mark { flex: none; display: inline-flex; color: var(--dsw-alias-brand-primary, currentColor); }
      .dsc-title {
        margin: 0;
        font-size: clamp(22px, 3vw, 28px);
        line-height: 1.15;
        font-weight: 650;
        letter-spacing: -.025em;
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
        gap: 3px;
        align-content: center;
        min-width: 118px;
        padding: 11px 15px;
        border: 1px solid var(--dsc-strong-line);
        border-radius: 12px;
        background: var(--dsw-alias-bg-base, transparent);
      }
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
        overflow: hidden;
        border: 1px solid var(--dsc-line);
        border-radius: 16px;
        background: var(--dsw-alias-bg-layer-1, transparent);
      }
      .dsc-panel-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 14px;
        padding: 13px 20px;
        border-bottom: 1px solid var(--dsc-line);
      }
      .dsc-panel-heading { display: flex; align-items: baseline; flex-wrap: wrap; gap: 8px 12px; min-width: 0; }
      .dsc-panel-title { font-size: 13px; font-weight: 650; color: var(--dsc-text); }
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
      .dsc-field { padding: 20px; min-width: 0; border-bottom: 1px solid var(--dsc-line); }
      .dsc-field + .dsc-field { border-left: 1px solid var(--dsc-line); }
      .dsc-field-label {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 12px;
        margin: 0 0 10px;
        font-size: 13px;
        line-height: 1.4;
        font-weight: 600;
        color: var(--dsc-text);
      }
      .dsc-recommended {
        flex: none;
        font-family: ui-monospace, "Cascadia Mono", "SFMono-Regular", Consolas, monospace;
        font-size: 10px;
        font-weight: 500;
        letter-spacing: .02em;
        color: var(--dsc-faint);
      }
      .dsc-input-row { display: flex; align-items: center; gap: 10px; }
      .dsc-input {
        width: 100%;
        min-width: 0;
        height: 44px;
        padding: 0 13px;
        border: 1px solid var(--dsc-strong-line);
        border-radius: 11px;
        background: var(--dsw-alias-bg-base, transparent);
        color: var(--dsc-text);
        font-size: 18px;
        line-height: 1.2;
        font-weight: 650;
        font-variant-numeric: tabular-nums;
        outline: none;
        transition: border-color .16s ease, box-shadow .16s ease;
      }
      .dsc-input:hover:not(:disabled) { border-color: var(--dsw-alias-label-secondary, var(--dsc-strong-line)); }
      .dsc-input:focus-visible { border-color: var(--dsw-alias-brand-primary, currentColor); box-shadow: 0 0 0 1px var(--dsw-alias-brand-primary, currentColor); }
      .dsc-input[aria-invalid="true"] { border-color: var(--dsw-alias-state-error-primary, currentColor); }
      .dsc-input:disabled { opacity: .58; cursor: not-allowed; }
      .dsc-unit { flex: none; font-size: 12px; color: var(--dsc-muted); }
      .dsc-hint { margin: 9px 0 0; font-size: 12px; line-height: 1.65; color: var(--dsc-muted); }
      .dsc-error { margin: 6px 0 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-state-error-primary, currentColor); }
      .dsc-preview {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px 16px;
        margin: 0 20px 16px;
        padding: 12px 14px;
        border-radius: 11px;
        background: var(--dsw-alias-bg-layer-2, transparent);
        font-family: ui-monospace, "Cascadia Mono", "SFMono-Regular", Consolas, monospace;
        font-size: 12px;
        line-height: 1.6;
        font-variant-numeric: tabular-nums;
      }
      .dsc-preview small { font-family: inherit; font-size: 10px; letter-spacing: .04em; color: var(--dsc-muted); text-transform: uppercase; }
      .dsc-preview strong { color: var(--dsc-text); font-weight: 600; }
      .dsc-preview-note { font-family: inherit; font-size: 11px; color: var(--dsc-muted); }
      .dsc-preview-note[data-tone="warn"] { color: var(--dsw-alias-state-warn-primary, currentColor); }
      .dsc-footer { display: grid; gap: 12px; padding: 18px 20px 20px; }
      .dsc-feedback {
        min-height: 20px;
        margin: 0;
        font-size: 12px;
        line-height: 1.55;
        color: var(--dsc-muted);
      }
      .dsc-feedback[data-tone="success"] { color: var(--dsw-alias-state-success-primary, currentColor); }
      .dsc-feedback[data-tone="error"] { color: var(--dsw-alias-state-error-primary, currentColor); }
      .dsc-feedback[data-tone="warn"] { color: var(--dsw-alias-state-warn-primary, currentColor); }
      .dsc-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 9px; }
      .dsc-button {
        min-height: 44px;
        padding: 0 17px;
        border: 1px solid var(--dsc-strong-line);
        border-radius: 11px;
        background: transparent;
        color: var(--dsc-text);
        font-size: 13px;
        line-height: 1.2;
        font-weight: 600;
        cursor: pointer;
        transition: transform .16s ease, background .16s ease, opacity .16s ease;
      }
      .dsc-button:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2, transparent); transform: translateY(-1px); }
      .dsc-button:active:not(:disabled) { transform: translateY(0); }
      .dsc-button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, currentColor); outline-offset: 2px; }
      .dsc-button:disabled { opacity: .48; cursor: not-allowed; }
      .dsc-button-primary {
        border-color: var(--dsw-alias-brand-primary, currentColor);
        background: var(--dsw-alias-bg-layer-2, transparent);
        color: var(--dsw-alias-label-primary, inherit);
        box-shadow: inset 0 -3px 0 0 var(--dsw-alias-brand-primary, currentColor);
        font-weight: 700;
      }
      .dsc-button-primary:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2, transparent); }
      .dsc-footer-note { margin: 0; font-size: 11px; line-height: 1.6; color: var(--dsc-faint); }
      .dsc-loading { display: flex; align-items: center; gap: 12px; padding: 24px 20px; font-size: 13px; color: var(--dsc-muted); }
      .dsc-skeleton { width: 16px; height: 16px; flex: none; border-radius: 50%; border: 2px solid var(--dsc-strong-line); border-top-color: var(--dsw-alias-brand-primary, currentColor); }
      @media (prefers-reduced-motion: no-preference) {
        .dsc-root > * { animation: dsc-rise .34s cubic-bezier(.16, 1, .3, 1) both; }
        .dsc-root > *:nth-child(2) { animation-delay: 55ms; }
        .dsc-root > *:nth-child(3) { animation-delay: 105ms; }
        .dsc-skeleton { animation: dsc-spin .9s linear infinite; }
      }
      @keyframes dsc-rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
      @keyframes dsc-spin { to { transform: rotate(360deg); } }
      @media (max-width: 640px) {
        .dsc-hero { grid-template-columns: 1fr; padding: 20px 18px 18px 22px; gap: 16px; }
        .dsc-version { justify-self: start; min-width: 106px; }
        .dsc-grid { grid-template-columns: 1fr; }
        .dsc-field + .dsc-field { border-left: 0; }
        .dsc-field { padding: 17px 16px; }
        .dsc-panel-head { padding: 12px 16px; align-items: flex-start; }
        .dsc-preview { margin: 0 16px 14px; }
        .dsc-footer { padding: 16px; }
        .dsc-actions { justify-content: stretch; }
        .dsc-button { flex: 1 1 auto; }
        .dsc-button-primary { flex-basis: 100%; }
      }
    `;

    const TURN_TAIL_CSS = `
      .dsc-tt-root {
        min-width: 0;
        max-width: 100%;
        height: 24px;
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
      .dsc-tt-items { display: inline-flex; align-items: center; gap: 4px; min-width: 0; overflow: hidden; }
      .dsc-tt-item {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        min-width: 0;
        max-width: 260px;
        padding: 0 6px;
        border-radius: var(--dsw-radius-sm, 4px);
        color: var(--dsw-alias-label-secondary, inherit);
        font-size: 12px;
        line-height: 20px;
        white-space: nowrap;
      }
      .dsc-tt-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .dsc-tt-state { flex: none; font-size: 11px; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary, inherit)); }
      .dsc-tt-item[data-status="active"] .dsc-tt-state { color: var(--dsw-alias-state-success-primary, var(--dsw-alias-label-secondary, inherit)); }
    `;

    function TemporarySkillsTail(props) {
      const connection = props?.connection;
      const sessionId = typeof props?.sessionId === "string" ? props.sessionId : "";
      const turnNumber = typeof props?.turn?.turn === "number" ? props.turn.turn : undefined;
      const closed = props?.turn?.status === "closed";
      const seq = props?.seq;
      const lang = useLanguage(props?.locale);
      const dictionary = COPY[lang] || COPY.en;
      const [skills, setSkills] = React.useState([]);

      React.useEffect(() => {
        if (!closed || !sessionId || turnNumber === undefined || typeof connection?.rpc?.call !== "function") {
          setSkills([]);
          return undefined;
        }
        let cancelled = false;
        Promise.resolve()
          .then(() => connection.rpc.call(TURN_SKILLS_CHANNEL, "turn-skills", { sessionId }))
          .then((response) => {
            if (cancelled) return;
            const value = response?.ok === true ? (response.value ?? response) : undefined;
            const turns = Array.isArray(value?.turns) ? value.turns : [];
            const entry = turns.find((item) => Number(item?.turn) === turnNumber);
            const rows = Array.isArray(entry?.skills) ? entry.skills : [];
            setSkills(rows.filter((item) => item && typeof item.candidate_id === "string" && typeof item.name === "string"));
          })
          .catch(() => {
            if (!cancelled) setSkills([]);
          });
        return () => { cancelled = true; };
      }, [closed, connection, sessionId, turnNumber, seq]);

      if (!closed || skills.length === 0) return null;
      return h("div", { className: "dsc-tt-root", role: "group", "aria-label": dictionary.tailAria, "data-plugin": "skill-scout" },
        h("style", null, TURN_TAIL_CSS),
        h("span", { className: "dsc-tt-mark", "aria-hidden": "true" }, mark(14)),
        h("span", { className: "dsc-tt-label" }, dictionary.tailLabel),
        h("span", { className: "dsc-tt-items" },
          skills.map((skill) => {
            const active = skill.status !== "cleaned";
            const stateText = active ? dictionary.tailActive : dictionary.tailCleaned;
            return h("span", {
              key: skill.candidate_id,
              className: "dsc-tt-item",
              "data-status": active ? "active" : "cleaned",
              title: `${skill.name} · ${skill.target || skill.candidate_id} · ${stateText}`,
              "aria-label": `${dictionary.tailLabel}: ${skill.name} (${stateText})`,
            },
              h("span", { className: "dsc-tt-name" }, skill.name),
              h("span", { className: "dsc-tt-state" }, stateText),
            );
          }),
        ),
      );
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

    function resolveScope(ctx) {
      let forms;
      try { forms = typeof ctx.get === "function" ? ctx.get("configForms") : undefined; } catch {}
      if (forms && typeof forms.get === "function") {
        for (const key of [SECTION_ID, `include:${SECTION_ID}`, "dsh-skill-scout", `${SECTION_ID}#${SECTION_ID}`]) {
          try {
            const scope = forms.get(key);
            if (scope && typeof scope.getSnapshot === "function") return scope;
          } catch {}
        }
      }
      return makeDegradedScope();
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
      };
    }

    function toDraft(settings) {
      return {
        minDownloads: String(settings.minDownloads),
        minStars: String(settings.minStars),
      };
    }

    function parseDraft(draft) {
      const downloadsText = String(draft.minDownloads ?? "").trim();
      const starsText = String(draft.minStars ?? "").trim();
      const downloads = Number(downloadsText);
      const stars = Number(starsText);
      const downloadsValid = downloadsText !== "" && Number.isInteger(downloads)
        && downloads >= LIMITS.minDownloads.min && downloads <= LIMITS.minDownloads.max;
      const starsValid = starsText !== "" && Number.isInteger(stars)
        && stars >= LIMITS.minStars.min && stars <= LIMITS.minStars.max;
      return { downloads, stars, downloadsValid, starsValid };
    }

    function sleep(ms) {
      return new Promise((resolve) => setTimeout(resolve, ms));
    }

    async function commitWithRetry(scope, field, value, attempts = 4) {
      let attempt = 0;
      const once = async () => {
        try {
          const ok = await scope.set(field, value);
          if (ok === true) return true;
        } catch {}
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

      React.useEffect(() => {
        if (!dirty && !saving && !loading) setDraft(toDraft(hostValue));
      }, [hostValue.minDownloads, hostValue.minStars, loading, dirty, saving]);

      const parsed = parseDraft(draft);
      const valid = parsed.downloadsValid && parsed.starsValid;
      const formatNumber = (value) => {
        try { return new Intl.NumberFormat(lang === "zh" ? "zh-CN" : "en-US").format(value); }
        catch { return String(value); }
      };

      const updateDraft = (patch) => {
        setDraft((previous) => ({ ...previous, ...patch }));
        setDirty(true);
        setFeedback(null);
      };

      const resetRecommended = () => {
        setDraft(toDraft(RECOMMENDED));
        setDirty(true);
        setFeedback(null);
      };

      const discard = () => {
        if (saving) return;
        setDraft(toDraft(hostValue));
        setDirty(false);
        setFeedback(null);
      };

      const save = async () => {
        if (!writable || saving) return;
        if (!valid) {
          setFeedback({ tone: "error", text: t("invalidFix") });
          return;
        }
        const target = { minDownloads: parsed.downloads, minStars: parsed.stars };
        setSaving(true);
        setFeedback({ tone: "info", text: t("saving") });
        try {
          for (const field of ["minDownloads", "minStars"]) {
            if (target[field] === hostValue[field]) continue;
            const ok = await commitWithRetry(scope, field, target[field]);
            if (!ok) throw new Error("config-set-not-confirmed");
          }
          setDirty(false);
          setFeedback({ tone: "success", text: t("saved") });
        } catch {
          setFeedback({ tone: "error", text: t("saveFailed") });
        } finally {
          setSaving(false);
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
          h("h2", { className: "dsc-title", id: "dsc-settings-title" }, t("title")),
          h("p", { className: "dsc-subtitle" }, t("subtitle")),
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

      if (loading) {
        return h("div", { className: "dsc-root", "data-plugin": SECTION_ID },
          h("style", null, CSS),
          hero,
          h("section", { className: "dsc-panel dsc-loading", role: "status", "aria-live": "polite", "aria-busy": "true" },
            h("span", { className: "dsc-skeleton", "aria-hidden": "true" }),
            h("span", null, t("loading")),
          ),
        );
      }

      return h("div", { className: "dsc-root", "data-plugin": SECTION_ID, "aria-labelledby": "dsc-settings-title" },
        h("style", null, CSS),
        hero,
        !writable ? h("div", { className: "dsc-banner", role: "status" }, t("readOnly")) : null,
        h("section", { className: "dsc-panel", key: "ledger" },
          h("div", { className: "dsc-panel-head" },
            h("div", { className: "dsc-panel-heading" },
              h("span", { className: "dsc-panel-title" }, t("panelTitle")),
              h("span", { className: "dsc-panel-meta" }, t("panelMeta")),
            ),
            h("span", { className: "dsc-state", "data-live": writable ? "true" : "false", title: writable ? t("enabled") : t("readOnlyShort") },
              h("span", { className: "dsc-dot", "aria-hidden": "true" }),
              h("span", null, writable ? t("enabled") : t("readOnlyShort")),
            ),
          ),
          h("div", { className: "dsc-grid" },
            h("div", { className: "dsc-field" },
              h("label", { className: "dsc-field-label", htmlFor: "dsc-min-downloads" },
                h("span", null, t("downloadsLabel")),
                h("span", { className: "dsc-recommended" }, t("recommended") + " " + RECOMMENDED.minDownloads.toLocaleString("en-US")),
              ),
              h("div", { className: "dsc-input-row" },
                h("input", {
                  className: "dsc-input",
                  id: "dsc-min-downloads",
                  type: "number",
                  inputMode: "numeric",
                  min: LIMITS.minDownloads.min,
                  max: LIMITS.minDownloads.max,
                  step: 1,
                  value: draft.minDownloads,
                  disabled: disabled,
                  "aria-invalid": parsed.downloadsValid ? undefined : "true",
                  "aria-describedby": "dsc-min-downloads-hint" + (parsed.downloadsValid ? "" : " dsc-min-downloads-error"),
                  onChange: (event) => updateDraft({ minDownloads: event.target.value }),
                }),
                h("span", { className: "dsc-unit", "aria-hidden": "true" }, t("downloadsUnit")),
              ),
              h("p", { className: "dsc-hint", id: "dsc-min-downloads-hint" }, t("downloadsHint")),
              parsed.downloadsValid ? null : h("p", { className: "dsc-error", id: "dsc-min-downloads-error" }, fields),
            ),
            h("div", { className: "dsc-field" },
              h("label", { className: "dsc-field-label", htmlFor: "dsc-min-stars" },
                h("span", null, t("starsLabel")),
                h("span", { className: "dsc-recommended" }, t("recommended") + " " + RECOMMENDED.minStars),
              ),
              h("div", { className: "dsc-input-row" },
                h("input", {
                  className: "dsc-input",
                  id: "dsc-min-stars",
                  type: "number",
                  inputMode: "numeric",
                  min: LIMITS.minStars.min,
                  max: LIMITS.minStars.max,
                  step: 1,
                  value: draft.minStars,
                  disabled: disabled,
                  "aria-invalid": parsed.starsValid ? undefined : "true",
                  "aria-describedby": "dsc-min-stars-hint" + (parsed.starsValid ? "" : " dsc-min-stars-error"),
                  onChange: (event) => updateDraft({ minStars: event.target.value }),
                }),
                h("span", { className: "dsc-unit", "aria-hidden": "true" }, t("starsUnit")),
              ),
              h("p", { className: "dsc-hint", id: "dsc-min-stars-hint" }, t("starsHint")),
              parsed.starsValid ? null : h("p", { className: "dsc-error", id: "dsc-min-stars-error" }, starsError),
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
      );
    }

    return {
      inject: ["slots", "connection"],
      apply(ctx) {
        const locale = typeof ctx.get === "function" ? ctx.get("locale") : undefined;
        const connection = ctx.connection ?? (typeof ctx.get === "function" ? ctx.get("connection") : undefined);
        const scope = resolveScope(ctx);
        const title = () => {
          const lang = currentLanguage(locale);
          return (COPY[lang] || COPY.en).sectionTitle;
        };
        ctx.slots.inject("settings.section", () => ctx.slots.register({
          name: "settings.section",
          id: SECTION_ID,
          order: 250,
          label: title,
          inject: () => ({ scope, locale }),
        }, SettingsSection), "dsh-skill-scout: settings section");
        ctx.slots.inject("settings.section.icon", () => ctx.slots.register({
          name: "settings.section.icon",
          id: SECTION_ID,
          order: 250,
          inject: () => ({}),
        }, SettingsIcon), "dsh-skill-scout: settings section icon");
        ctx.slots.inject("conversation.chat.turnTail", () => ctx.slots.register({
          name: "conversation.chat.turnTail",
          id: "skill-scout/temporary-skills",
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
        }, TemporarySkillsTail), "dsh-skill-scout: temporary skills turn tail");
      },
    };
  },
});
