import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import {
  Config,
  DEFAULT_SETTINGS,
  PLUGIN_VERSION,
  SETTINGS_LIMITS,
  ToolValidationError,
  apply,
  buildPythonArgs,
  formatToolResult,
  makeRoutingGuidance,
  makeToolParameters,
  normalizeConfig,
  parseSkillDescription,
  stripFrontmatter,
  validateToolArgs,
} from "../index.js";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

function makeFakeCtx() {
  const registeredTools = new Map();
  const registeredSkills = new Map();
  const sections = new Map();
  const effects = [];
  const ctx = {
    registeredTools,
    registeredSkills,
    sections,
    effects,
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
  assert.match(skill.description, /^Use when starting a non-trivial task/);
  assert.ok(statSync(join(skill.resourceBase.path, "scripts", "skill_scout.py")).isFile());
  const tool = ctx.registeredTools.get("skill_scout");
  assert.equal(tool.parameters.required[0], "command");
  assert.deepEqual(tool.parameters.properties.command.enum.includes("inspect"), true);
  assert.equal(tool.parameters.properties.min_downloads.minimum, 1000);
  assert.equal(tool.parameters.properties.min_endorsements.minimum, 20);
  assert.match(ctx.sections.get("skill-scout-routing").text, /installed skills already cover/);
});

test("frontmatter parsing produces clean runtime skill content", () => {
  const raw = readFileSync(join(ROOT, "skill", "SKILL.md"), "utf8");
  assert.match(stripFrontmatter(raw).trimStart(), /^# Skill Scout/);
  assert.match(parseSkillDescription(raw), /^Use when starting a non-trivial task/);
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
    assert.equal(definition.id, "@local/dsh-skill-scout");
    const fakeReact = { createElement: () => null };
    const plugin = definition.factory((id) => {
      assert.equal(id, "react");
      return fakeReact;
    });
    assert.deepEqual(plugin.inject, ["slots"]);
    const registrations = [];
    let disposeCount = 0;
    const fakeLocale = {
      getSnapshot: () => ({ active: "zh-CN" }),
      subscribe: () => () => {},
    };
    const fakeScope = { getSnapshot: () => ({ value: {}, writable: true }), subscribe: () => () => {}, set: async () => true };
    const fakeForms = { get: (key) => (key === "skill-scout" ? fakeScope : undefined) };
    const ctx = {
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
    assert.deepEqual(registrations.map((item) => item.options.name).sort(), ["settings.section", "settings.section.icon"]);
    const section = registrations.find((item) => item.options.name === "settings.section");
    assert.equal(section.options.id, "skill-scout");
    assert.equal(section.options.order, 250);
    assert.equal(section.options.label(), "技能侦察");
    assert.equal(section.options.inject().scope, fakeScope);
    assert.equal(typeof section.component, "function");
    assert.equal(typeof registrations.find((item) => item.options.name === "settings.section.icon").component, "function");
  } finally {
    delete globalThis.window;
  }
});

test("manifest, locales, icon, and bundled files are complete and self-contained", () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  assert.equal(pkg.name, "@local/dsh-skill-scout");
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
  assert.match(patch, /name: "@local\/dsh-skill-scout"/);
  const clientSource = readFileSync(join(ROOT, "client.js"), "utf8");
  assert.match(clientSource, new RegExp(`const PLUGIN_VERSION = "${PLUGIN_VERSION.replaceAll(".", "\\.")}"`));
  assert.match(clientSource, /settings\.section/);
  assert.match(clientSource, /settings\.section\.icon/);
  assert.match(clientSource, /prefers-reduced-motion/);
  assert.match(clientSource, /\.dsc-button-primary\s*\{[^}]*color: var\(--dsw-alias-label-primary/);
  assert.match(clientSource, /box-shadow: inset 0 -3px 0 0 var\(--dsw-alias-brand-primary/);
  assert.equal(clientSource.includes("color: var(--dsw-alias-bg-base"), false);
  assert.equal(/\.dsc-button-primary\s*\{[^}]*background: var\(--dsw-alias-brand-primary/.test(clientSource), false);
  assert.equal(clientSource.includes("showVersion"), false);
  assert.equal(clientSource.includes("role: \"switch\""), false);
  const indexSource = readFileSync(join(ROOT, "index.js"), "utf8");
  assert.equal(indexSource.includes("showVersion"), false);
});
