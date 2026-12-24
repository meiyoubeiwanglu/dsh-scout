import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import {
  Config,
  DEFAULT_SETTINGS,
  PLUGIN_VERSION,
  SETTINGS_LIMITS,
  TURN_SKILLS_CHANNEL,
  ToolValidationError,
  apply,
  buildPythonArgs,
  currentTurnForExec,
  formatToolResult,
  makeRoutingGuidance,
  makeToolParameters,
  normalizeConfig,
  parseSkillDescription,
  readTurnSkills,
  recordTurnSkillOutcome,
  stripFrontmatter,
  validateToolArgs,
} from "../index.js";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

function makeFakeCtx() {
  const registeredTools = new Map();
  const registeredSkills = new Map();
  const sections = new Map();
  const rpcHandlers = new Map();
  const effects = [];
  const ctx = {
    registeredTools,
    registeredSkills,
    sections,
    rpcHandlers,
    effects,
    connection: {
      rpc: {
        handle(channel, handler) {
          assert.match(channel, /^\/[A-Za-z0-9._~-]+$/);
          assert.notEqual(channel, "/api");
          rpcHandlers.set(channel, handler);
        },
      },
    },
    tools: {
      register(definition) {
        assert.equal(registeredTools.has(definition.name), false, "duplicate tool registration");
        registeredTools.set(definition.name, definition);
        return () => registeredTools.delete(definition.name);
      },
    },
    skills: {
      register(skill) {
        assert.equal(registeredSkills.has(skill.name), false, "duplicate skill registration");
        registeredSkills.set(skill.name, skill);
        return () => registeredSkills.delete(skill.name);
      },
    },
    systemPrompt: {
      section(section) {
        assert.equal(sections.has(section.name), false, "duplicate prompt section");
        sections.set(section.name, section);
        return () => sections.delete(section.name);
      },
    },
    inject(_services, callback) {
      callback(ctx);
    },
    effect(factory, label) {
      const dispose = factory();
      effects.push({ label, dispose });
      return dispose;
    },
  };
  return ctx;
}

test("apply registers runtime skill, native tool, and routing guidance", () => {
  const ctx = makeFakeCtx();
  apply(ctx);
  assert.ok(ctx.registeredTools.has("skill_scout"));
  assert.ok(ctx.registeredSkills.has("skill-scout"));
  assert.ok(ctx.sections.has("skill-scout-routing"));
  const skill = ctx.registeredSkills.get("skill-scout");
  assert.equal(skill.source, "runtime");
  assert.equal(skill.provider, "dsh-skill-scout");
  assert.deepEqual(skill.invocation, { modelInvocable: true, userInvocable: false });
  assert.equal(skill.resourceBase.kind, "directory");
  assert.ok(!skill.content.trimStart().startsWith("---"));
  assert.match(skill.content, /^# Skill Scout/);
  assert.match(skill.description, /^Use before substantial or deliverable-oriented tasks/);
  assert.ok(statSync(join(skill.resourceBase.path, "scripts", "skill_scout.py")).isFile());
  const tool = ctx.registeredTools.get("skill_scout");
  assert.equal(tool.parameters.required[0], "command");
  assert.deepEqual(tool.parameters.properties.command.enum.includes("inspect"), true);
  assert.deepEqual(tool.parameters.properties.command.enum.includes("route"), true);
  assert.equal(tool.parameters.properties.min_downloads.minimum, 1000);
  assert.equal(tool.parameters.properties.min_endorsements.minimum, 20);
  assert.match(ctx.sections.get("skill-scout-routing").text, /installed skills already cover/);
  assert.match(ctx.sections.get("skill-scout-routing").text, /Skip skill discovery/);
  assert.match(ctx.sections.get("skill-scout-routing").text, /ptt/);
  assert.match(ctx.sections.get("skill-scout-routing").text, /recommendation\.score/);
  assert.equal(typeof ctx.rpcHandlers.get(TURN_SKILLS_CHANNEL), "function");
  assert.match(TURN_SKILLS_CHANNEL, /^\/[A-Za-z0-9._~-]+$/);
  assert.notEqual(TURN_SKILLS_CHANNEL, "/api");
});

test("frontmatter parsing produces clean runtime skill content", () => {
  const raw = readFileSync(join(ROOT, "skill", "SKILL.md"), "utf8");
  assert.match(stripFrontmatter(raw).trimStart(), /^# Skill Scout/);
  assert.match(parseSkillDescription(raw), /^Use before substantial or deliverable-oriented tasks/);
  assert.equal(parseSkillDescription("no frontmatter"), "");
});

test("Config schema and normalizeConfig enforce bounded settings", () => {
  assert.deepEqual(Config({}), DEFAULT_SETTINGS);
  assert.deepEqual(Config({ minDownloads: 500, minStars: 5 }), {
    minDownloads: 500,
    minStars: 5,
  });
  assert.throws(() => Config({ minDownloads: SETTINGS_LIMITS.minDownloads.min - 1 }));
  assert.throws(() => Config({ minStars: -1 }));
  assert.throws(() => Config({ minStars: SETTINGS_LIMITS.minStars.max + 1 }));
  assert.deepEqual(
    normalizeConfig({ minDownloads: 1, minStars: -5 }),
    { minDownloads: SETTINGS_LIMITS.minDownloads.min, minStars: SETTINGS_LIMITS.minStars.min },
  );
  assert.deepEqual(normalizeConfig({ minDownloads: 999_999_999, minStars: 999_999_999 }), {
    minDownloads: SETTINGS_LIMITS.minDownloads.max,
    minStars: SETTINGS_LIMITS.minStars.max,
  });
});

test("configured floors flow into tool schema, guidance, and validation", () => {
  const custom = { minDownloads: 250, minStars: 5 };
  const schema = makeToolParameters(custom);
  assert.equal(schema.properties.min_downloads.minimum, 250);
  assert.equal(schema.properties.min_endorsements.minimum, 5);
  assert.match(schema.properties.min_downloads.description, /configured floor is 250/);
  assert.match(makeRoutingGuidance(custom), /downloads\/installs >= 250, skill-level stars\/likes >= 5/);
  assert.throws(
    () => validateToolArgs({ command: "search", query: ["x"], min_downloads: 249 }, custom),
    /must be >= 250/,
  );
  assert.throws(
    () => validateToolArgs({ command: "search", query: ["x"], min_endorsements: 4 }, custom),
    /must be >= 5/,
  );
  assert.equal(validateToolArgs({ command: "search", query: ["x"], min_downloads: 300 }, custom).min_downloads, 300);
  assert.equal(validateToolArgs({ command: "search", query: ["x"] }, custom).min_downloads, undefined);
});

test("argument validation enforces workflow safety floors", () => {
  assert.throws(() => validateToolArgs(null), ToolValidationError);
  assert.throws(() => validateToolArgs({ command: "search" }), /at least one/);
  assert.throws(() => validateToolArgs({ command: "route" }), /requires task/);
  assert.throws(() => validateToolArgs({ command: "search", query: ["x"], min_downloads: 999 }), /safety floor/);
  assert.throws(() => validateToolArgs({ command: "search", query: ["x"], min_endorsements: 19 }), /safety floor/);
  assert.throws(() => validateToolArgs({ command: "list", extra: true }), /unknown argument/);
  assert.throws(() => validateToolArgs({ command: "inspect", target: "--all" }), /must not start/);
  assert.throws(() => validateToolArgs({ command: "cleanup" }), /requires candidate_id or all/);
  assert.throws(() => validateToolArgs({ command: "cleanup", candidate_id: "x", all: true }), /not both/);
  assert.throws(
    () => validateToolArgs({ command: "activate", candidate_id: "x", reviewed_files: ["SKILL.md"], notes: "too short" }),
    /at least 20 characters/,
  );
  assert.throws(
    () =>
      validateToolArgs({
        command: "activate",
        candidate_id: "x",
        reviewed_files: ["SKILL.md"],
        notes: "This sentence is definitely long enough to pass the review gate.",
        acknowledge_review: "yes",
      }),
    /must be a boolean/,
  );
});

test("python arguments are structured and command scoped", () => {
  const search = validateToolArgs({
    command: "search",
    query: ["pdf tables", "xlsx"],
    limit: 8,
    max_results: 40,
    min_downloads: 1500,
    min_endorsements: 30,
  });
  assert.deepEqual(buildPythonArgs(search), [
    "search",
    "pdf tables",
    "xlsx",
    "--limit",
    "8",
    "--max-results",
    "40",
    "--min-downloads",
    "1500",
    "--min-endorsements",
    "30",
    "--json",
  ]);
  const list = validateToolArgs({ command: "list" });
  assert.deepEqual(buildPythonArgs(list), ["list", "--json"]);
  const route = validateToolArgs({ command: "route", task: "帮我用ptt做一个汇报" });
  assert.deepEqual(buildPythonArgs(route), ["route", "--json", "--", "帮我用ptt做一个汇报"]);
  assert.equal(validateToolArgs({ command: "route", task: "- 写一个Word文档" }).task, "- 写一个Word文档");
  const scan = validateToolArgs({ command: "scan-installed", query: ["pdf", "tables"] });
  assert.deepEqual(buildPythonArgs(scan), ["scan-installed", "pdf tables", "--json"]);
  const cleanup = validateToolArgs({ command: "cleanup", all: true });
  assert.deepEqual(buildPythonArgs(cleanup), ["cleanup", "--all", "--json"]);
});

test("result formatting preserves JSON, reports exit codes, and truncates large payloads", () => {
  const ok = formatToolResult(0, JSON.stringify({ results: [] }), "");
  assert.equal(ok.ok, true);
  assert.equal(ok.exit_code, 0);
  assert.deepEqual(ok.result, { results: [] });
  const rejected = formatToolResult(3, JSON.stringify({ error: "gate_rejected", message: "BLOCK" }), "");
  assert.equal(rejected.ok, false);
  assert.equal(rejected.exit_code, 3);
  assert.equal(rejected.result.error, "gate_rejected");
  const plain = formatToolResult(0, "plain output", "");
  assert.equal(plain.result.raw_text, "plain output");
  const huge = formatToolResult(0, JSON.stringify({ data: "x".repeat(200_000) }), "");
  assert.equal(huge.truncated, true);
  assert.ok(huge.preview.length <= 180_000);
  const withVersion = formatToolResult(0, "{}", "", { version: PLUGIN_VERSION });
  assert.equal(withVersion.plugin_version, PLUGIN_VERSION);
  const noMeta = formatToolResult(0, "{}", "");
  assert.equal("plugin_version" in noMeta, false);
});

test("registered native tool executes list end to end with isolated state", async () => {
  const ctx = makeFakeCtx();
  apply(ctx);
  const tool = ctx.registeredTools.get("skill_scout");
  const state = mkdtempSync(join(tmpdir(), "skill-scout-plugin-test-"));
  const previous = process.env.SKILL_SCOUT_HOME;
  process.env.SKILL_SCOUT_HOME = state;
  try {
    const result = await tool.execute({ command: "list" }, { signal: new AbortController().signal });
    assert.equal(result.ok, true);
    assert.equal(result.exit_code, 0);
    assert.equal(result.plugin_version, PLUGIN_VERSION);
    assert.deepEqual(result.result, []);
    const invalid = await tool.execute({ command: "search" }, { signal: new AbortController().signal });
    assert.equal(invalid.ok, false);
    assert.equal(invalid.exit_code, 2);
    assert.match(invalid.error, /at least one/);
    const routed = await tool.execute({ command: "route", task: "帮我用ptt做一个汇报" }, { signal: new AbortController().signal });
    assert.equal(routed.ok, true);
    assert.equal(routed.plugin_version, PLUGIN_VERSION);
    assert.equal(routed.result.needs_skill, true);
    assert.equal(routed.result.primary_category, "presentation");
    assert.deepEqual(routed.result.suggested_queries, ["ppt", "presentation", "slides"]);
    assert.deepEqual(routed.result.aliases, [{ from: "ptt", to: "ppt" }]);
  } finally {
    if (previous === undefined) delete process.env.SKILL_SCOUT_HOME;
    else process.env.SKILL_SCOUT_HOME = previous;
    rmSync(state, { recursive: true, force: true });
  }
});

test("configured native tool uses configured schema and always reports version", async () => {
  const ctx = makeFakeCtx();
  apply(ctx, { minDownloads: 250, minStars: 5 });
  const tool = ctx.registeredTools.get("skill_scout");
  assert.equal(tool.parameters.properties.min_downloads.minimum, 250);
  assert.equal(tool.parameters.properties.min_endorsements.minimum, 5);
  const result = await tool.execute({ command: "list" }, { signal: new AbortController().signal });
  assert.equal(result.ok, true);
  assert.equal(result.plugin_version, PLUGIN_VERSION);
});

test("client module registers paired settings section and icon without side effects", async () => {
  let definition;
  globalThis.window = {
    __ModuleLoader__: {
      load(value) { definition = value; },
    },
  };
  try {
    await import(`../client.js?test=${Date.now()}`);
    assert.ok(definition);
    assert.equal(definition.id, "dsh-skill-scout");
    const fakeReact = { createElement: () => null };
    const plugin = definition.factory((id) => {
      assert.equal(id, "react");
      return fakeReact;
    });
    assert.deepEqual(plugin.inject, ["slots", "connection"]);
    const registrations = [];
    let disposeCount = 0;
    const fakeLocale = {
      getSnapshot: () => ({ active: "zh-CN" }),
      subscribe: () => () => {},
    };
    const fakeScope = { getSnapshot: () => ({ value: {}, writable: true }), subscribe: () => () => {}, set: async () => true };
    const fakeForms = { get: (key) => (key === "skill-scout" ? fakeScope : undefined) };
    const fakeConnection = { rpc: { call: async () => ({ ok: true, value: { turns: [] } }) } };
    const ctx = {
      connection: fakeConnection,
      get(key) {
        if (key === "locale") return fakeLocale;
        if (key === "configForms") return fakeForms;
        return undefined;
      },
      slots: {
        inject(_name, callback) { return callback(); },
        register(options, component) {
          registrations.push({ options, component });
          return () => { disposeCount += 1; };
        },
      },
    };
    plugin.apply(ctx);
    assert.deepEqual(
      registrations.map((item) => item.options.name).sort(),
      ["conversation.chat.turnTail", "settings.section", "settings.section.icon"],
    );
    const section = registrations.find((item) => item.options.name === "settings.section");
    assert.equal(section.options.id, "skill-scout");
    assert.equal(section.options.order, 250);
    assert.equal(section.options.label(), "技能侦察");
    assert.equal(section.options.inject().scope, fakeScope);
    assert.equal(typeof section.component, "function");
    assert.equal(typeof registrations.find((item) => item.options.name === "settings.section.icon").component, "function");
    const tail = registrations.find((item) => item.options.name === "conversation.chat.turnTail");
    assert.equal(tail.options.id, "skill-scout/temporary-skills");
    assert.equal(tail.options.order, 110);
    assert.equal(tail.options.label(), "临时技能");
    assert.equal(typeof tail.component, "function");
    const tailProps = tail.options.inject("session-demo");
    assert.equal(tailProps.sessionId, "session-demo");
    assert.equal(tailProps.connection, fakeConnection);
    assert.equal(tailProps.locale, fakeLocale);
  } finally {
    delete globalThis.window;
  }
});

test("temporary skill usage is grouped by session and turn, then marked cleaned", () => {
  const state = mkdtempSync(join(tmpdir(), "skill-scout-activity-"));
  const previous = process.env.SKILL_SCOUT_HOME;
  process.env.SKILL_SCOUT_HOME = state;
  try {
    const events = [
      { type: "tool/call", data: { turn: 7, name: "skill_scout" } },
      { type: "tool/call", data: { turn: 8, name: "skill_scout" } },
    ];
    const exec = { agent: { id: "session-demo", session: { snapshotEvents: () => events } } };
    assert.equal(currentTurnForExec(exec), 8);
    assert.equal(currentTurnForExec({}), undefined);

    const first = {
      status: "active_temp",
      candidate_id: "clawhub-owner-pdf-1-abcd1234",
      skill_name: "pdf",
      target: "clawhub:owner/pdf@1",
      activated_at: "2026-12-24T04:00:00Z",
    };
    const second = {
      status: "active_temp",
      candidate_id: "clawhub-owner-xlsx-1-efgh5678",
      skill_name: "xlsx",
      target: "clawhub:owner/xlsx@1",
      activated_at: "2026-12-24T04:01:00Z",
    };
    const ok = (value) => ({ exitCode: 0, stdout: JSON.stringify(value), stderr: "" });
    assert.equal(recordTurnSkillOutcome(exec, { command: "activate", candidate_id: first.candidate_id }, ok(first)), true);
    assert.equal(recordTurnSkillOutcome(exec, { command: "activate", candidate_id: second.candidate_id }, ok(second)), true);
    assert.equal(recordTurnSkillOutcome(exec, { command: "activate", candidate_id: first.candidate_id }, ok({ ...first, skill_name: "PDF" })), true);
    assert.equal(recordTurnSkillOutcome(exec, { command: "activate" }, { exitCode: 3, stdout: "", stderr: "GATE_REJECTED" }), false);
    assert.equal(recordTurnSkillOutcome(exec, { command: "activate" }, ok({ status: "active_temp" })), false);

    const rows = readTurnSkills("session-demo");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].turn, 8);
    assert.deepEqual(rows[0].skills.map((row) => row.name), ["PDF", "xlsx"]);
    assert.ok(rows[0].skills.every((row) => row.status === "active"));
    assert.deepEqual(readTurnSkills("session-other"), []);
    assert.deepEqual(readTurnSkills(""), []);

    const ctx = makeFakeCtx();
    apply(ctx);
    const handler = ctx.rpcHandlers.get(TURN_SKILLS_CHANNEL);
    assert.deepEqual(handler("turn-skills", { sessionId: "session-demo" }), { ok: true, value: { turns: rows } });
    assert.equal(handler("unknown", {}).ok, false);

    assert.equal(recordTurnSkillOutcome(exec, { command: "cleanup", candidate_id: first.candidate_id }, ok({ removed: true })), true);
    const afterOne = readTurnSkills("session-demo")[0].skills;
    assert.equal(afterOne.find((row) => row.candidate_id === first.candidate_id).status, "cleaned");
    assert.equal(afterOne.find((row) => row.candidate_id === second.candidate_id).status, "active");

    events[0].data.turn = 9;
    events.length = 1;
    const third = { ...first, candidate_id: "clawhub-owner-docx-1-ijkl9012", skill_name: "docx" };
    assert.equal(recordTurnSkillOutcome(exec, { command: "activate" }, ok(third)), true);
    assert.equal(recordTurnSkillOutcome(exec, { command: "cleanup", all: true }, ok({ removed: 1 })), true);
    const all = readTurnSkills("session-demo");
    assert.deepEqual(all.map((entry) => entry.turn), [8, 9]);
    assert.ok(all.flatMap((entry) => entry.skills).every((row) => row.status === "cleaned"));
  } finally {
    if (previous === undefined) delete process.env.SKILL_SCOUT_HOME;
    else process.env.SKILL_SCOUT_HOME = previous;
    rmSync(state, { recursive: true, force: true });
  }
});

test("turn-tail component renders RPC envelope rows for a closed turn", async () => {
  let definition;
  globalThis.window = { __ModuleLoader__: { load(value) { definition = value; } } };
  try {
    const cells = [];
    let cursor = 0;
    let effects = [];
    const fakeReact = {
      createElement(type, props, ...children) {
        return { type, props: props || {}, children: children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false) };
      },
      useState(initial) {
        const index = cursor++;
        if (!(index in cells)) cells[index] = typeof initial === "function" ? initial() : initial;
        return [cells[index], (next) => { cells[index] = typeof next === "function" ? next(cells[index]) : next; }];
      },
      useEffect(fn) { effects.push(fn); },
      useMemo(fn) { return fn(); },
      useSyncExternalStore(_subscribe, getSnapshot) { return getSnapshot(); },
    };
    const treeText = (node) => {
      if (node === null || node === undefined || node === false) return "";
      if (typeof node === "string" || typeof node === "number") return String(node);
      if (Array.isArray(node)) return node.map(treeText).join(" ");
      return treeText(node.children || []);
    };
    const row = {
      candidate_id: "clawhub-owner-demo-1-abcd1234",
      name: "markdown-converter",
      target: "clawhub:owner/demo@1.0.0",
      activated_at: "2026-12-24T10:54:02Z",
      status: "active",
    };
    const rpcCalls = [];
    const fakeConnection = {
      rpc: {
        async call(channel, endpoint, payload) {
          assert.match(channel, /^\/[A-Za-z0-9._~-]+$/);
          rpcCalls.push({ channel, endpoint, payload });
          return { ok: true, value: { turns: [{ turn: 26, skills: [row] }] } };
        },
      },
    };
    const fakeLocale = { getSnapshot: () => ({ active: "zh-CN" }), subscribe: () => () => {} };
    const registrations = [];
    const ctx = {
      connection: fakeConnection,
      get(key) { return key === "locale" ? fakeLocale : undefined; },
      slots: {
        inject(_name, callback) { return callback(); },
        register(options, component) { registrations.push({ options, component }); return () => {}; },
      },
    };
    await import(`../client.js?tail-test=${Date.now()}`);
    definition.factory((id) => { assert.equal(id, "react"); return fakeReact; }).apply(ctx);
    const tail = registrations.find((item) => item.options.name === "conversation.chat.turnTail");
    const props = { ...tail.options.inject("session-demo"), turn: { turn: 26, status: "closed" }, seq: 1 };
    cursor = 0; effects = [];
    tail.component(props);
    for (const fn of effects) fn();
    await new Promise((resolve) => setTimeout(resolve, 0));
    cursor = 0;
    const tree = tail.component(props);
    assert.equal(rpcCalls.length, 1);
    assert.equal(rpcCalls[0].channel, TURN_SKILLS_CHANNEL);
    assert.deepEqual(rpcCalls[0].payload, { sessionId: "session-demo" });
    assert.equal(tree.props["data-plugin"], "skill-scout");
    const text = treeText(tree);
    assert.match(text, /临时技能/);
    assert.match(text, /markdown-converter/);
    assert.match(text, /使用中/);
  } finally {
    delete globalThis.window;
  }
});

test("turn activity handles hostile ids, write failures, and external CLI cleanup safely", () => {
  const state = mkdtempSync(join(tmpdir(), "skill-scout-activity-hardening-"));
  const previous = process.env.SKILL_SCOUT_HOME;
  process.env.SKILL_SCOUT_HOME = state;
  try {
    for (const id of ["constructor", "__proto__", "toString", "session/../x", "", "x".repeat(201)]) {
      assert.deepEqual(readTurnSkills(id), []);
    }
    const exec = { agent: { id: "session-safe", session: { snapshotEvents: () => [{ data: { turn: 3 } }] } } };
    const activation = {
      status: "active_temp",
      candidate_id: "cand-safe-001",
      skill_name: "safe-helper",
      target: "clawhub:fixture/safe-helper",
      activated_at: "2026-12-24T04:00:00Z",
    };
    const ok = (value) => ({ exitCode: 0, stdout: JSON.stringify(value), stderr: "" });
    const quarantine = join(state, "quarantine", activation.candidate_id);
    mkdirSync(quarantine, { recursive: true });
    writeFileSync(join(quarantine, "activation.json"), JSON.stringify({ status: "active_temp", activated_at: activation.activated_at }));
    assert.equal(recordTurnSkillOutcome(exec, { command: "activate" }, ok(activation)), true);
    assert.equal(readTurnSkills("session-safe")[0].skills[0].status, "active");

    rmSync(quarantine, { recursive: true, force: true });
    assert.equal(readTurnSkills("session-safe")[0].skills[0].status, "cleaned");

    const notADir = join(state, "not-a-dir");
    writeFileSync(notADir, "x");
    process.env.SKILL_SCOUT_HOME = notADir;
    assert.equal(recordTurnSkillOutcome(exec, { command: "activate" }, ok({ ...activation, candidate_id: "cand-safe-002" })), false);
    assert.deepEqual(readTurnSkills("session-safe"), []);
  } finally {
    if (previous === undefined) delete process.env.SKILL_SCOUT_HOME;
    else process.env.SKILL_SCOUT_HOME = previous;
    rmSync(state, { recursive: true, force: true });
  }
});

test("manifest, locales, icon, and bundled files are complete and self-contained", () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  assert.equal(pkg.name, "dsh-skill-scout");
  assert.equal(pkg.private, false);
  assert.equal(pkg.license, "MIT");
  assert.equal(pkg.type, "module");
  assert.equal(pkg.version, PLUGIN_VERSION);
  assert.equal(pkg.dsh.bundle.patch, "./cordis.patch.yml");
  assert.equal(pkg.exports["./client"], "./client.js");
  assert.equal(pkg.dsh.client.platform, "web");
  assert.ok(pkg.files.includes("client.js"));
  assert.ok(pkg.engines.dsh.includes("0.3.0-rc.4"));
  assert.ok(pkg.files.includes("skill"));
  assert.ok(pkg.files.includes("icon.svg"));
  for (const locale of ["en", "zh"]) {
    const data = JSON.parse(readFileSync(join(ROOT, "locale", `${locale}.json`), "utf8"));
    assert.ok(data.meta.title.length > 2);
    assert.ok(data.meta.description.length > 80);
    assert.equal("detail" in data.meta, false);
  }
  const icon = readFileSync(join(ROOT, "icon.svg"), "utf8");
  assert.match(icon, /^<svg[^>]+width="36"[^>]+height="36"[^>]+viewBox="0 0 36 36"/);
  assert.ok(statSync(join(ROOT, "icon.svg")).size < 256 * 1024);
  for (const forbidden of ["<script", "<style", "<text", "<foreignObject", "<image", " onload="]) {
    assert.equal(icon.includes(forbidden), false, `icon must not include ${forbidden}`);
  }
  for (const rel of ["skill/SKILL.md", "skill/scripts/skill_scout.py", "skill/references/security-policy.md", "README.md"]) {
    assert.ok(statSync(join(ROOT, rel)).isFile(), `missing ${rel}`);
  }
  const patch = readFileSync(join(ROOT, "cordis.patch.yml"), "utf8");
  assert.match(patch, /id: skill-scout/);
  assert.match(patch, /name: "dsh-skill-scout"/);
  const clientSource = readFileSync(join(ROOT, "client.js"), "utf8");
  assert.match(clientSource, new RegExp(`const PLUGIN_VERSION = "${PLUGIN_VERSION.replaceAll(".", "\\.")}"`));
  assert.match(clientSource, /settings\.section/);
  assert.match(clientSource, /settings\.section\.icon/);
  assert.match(clientSource, /conversation\.chat\.turnTail/);
  assert.match(clientSource, /skill-scout\/temporary-skills/);
  assert.match(clientSource, /TURN_SKILLS_CHANNEL/);
  assert.match(clientSource, /prefers-reduced-motion/);
  assert.match(clientSource, /\.dsc-button-primary\s*\{[^}]*color: var\(--dsw-alias-label-primary/);
  assert.match(clientSource, /box-shadow: inset 0 -3px 0 0 var\(--dsw-alias-brand-primary/);
  assert.equal(clientSource.includes("color: var(--dsw-alias-bg-base"), false);
  assert.equal(/\.dsc-button-primary\s*\{[^}]*background: var\(--dsw-alias-brand-primary/.test(clientSource), false);
  assert.equal(clientSource.includes("showVersion"), false);
  assert.equal(clientSource.includes("role: \"switch\""), false);
  const indexSource = readFileSync(join(ROOT, "index.js"), "utf8");
  assert.equal(indexSource.includes("showVersion"), false);
  assert.match(indexSource, /TURN_SKILLS_CHANNEL/);
  assert.match(indexSource, /recordTurnSkillOutcome/);
});
