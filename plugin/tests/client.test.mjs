import assert from "node:assert/strict";
import test from "node:test";

// Minimal host stubs: client.js only needs the module loader, a React surface
// and a react-dom portal shim to be evaluated in Node.
let mod = null;

const reactStub = {
  createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) }),
  Fragment: Symbol("Fragment"),
  useState: (initial) => [typeof initial === "function" ? initial() : initial, () => {}],
  useEffect: () => {},
  useRef: (initial) => ({ current: initial === undefined ? null : initial }),
  useMemo: (fn) => fn(),
  useCallback: (fn) => fn,
  useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
  useId: () => ":r1:",
};

const requireStub = (id) => {
  if (id === "react") return reactStub;
  if (id === "react-dom") return { createPortal: (node) => node };
  throw new Error(`unexpected module ${id}`);
};

const loaderWindow = {
  __ModuleLoader__: { load: (definition) => { mod = definition.factory(requireStub); } },
  setTimeout,
  clearTimeout,
  addEventListener: () => {},
  removeEventListener: () => {},
  innerWidth: 1280,
  innerHeight: 800,
};

globalThis.window = loaderWindow;
await import(`../client.js?client-test=${Date.now()}`);

const T = mod?.__test;
assert.ok(T, "client module must expose __test helpers");

function makeFakeDocument() {
  const head = {
    children: [],
    querySelector(selector) {
      const match = /style\[data-dsc-style="([^"]+)"\]/.exec(String(selector));
      if (!match) return null;
      return this.children.find((child) => child.getAttribute("data-dsc-style") === match[1]) || null;
    },
    appendChild(node) {
      this.children.push(node);
      return node;
    },
  };
  return {
    head,
    createElement(tagName) {
      const attributes = {};
      return {
        tagName,
        textContent: "",
        setAttribute(name, value) { attributes[name] = value; },
        getAttribute(name) { return attributes[name]; },
      };
    },
  };
}

function withFakeWindow(fn) {
  const timers = [];
  const fake = {
    setTimeout: (callback, ms) => {
      const handle = {
        ms,
        callback: () => {
          const index = timers.indexOf(handle);
          if (index >= 0) timers.splice(index, 1);
          callback();
        },
      };
      timers.push(handle);
      return handle;
    },
    clearTimeout: (handle) => {
      const index = timers.indexOf(handle);
      if (index >= 0) timers.splice(index, 1);
    },
    innerWidth: 1280,
    innerHeight: 800,
  };
  const previous = globalThis.window;
  globalThis.window = fake;
  try {
    return fn(timers);
  } finally {
    globalThis.window = previous;
  }
}

test("__test exposes the pure helpers used by the client", () => {
  for (const name of [
    "snapshotFieldMatches",
    "settingsEqual",
    "settingsAppliedToSnapshot",
    "nextLifecycleRefreshDelay",
    "safeExternalUrl",
    "shortenPath",
    "pruneHistoryView",
    "ensureSharedStyle",
    "requestTailRefresh",
    "clearTailRefresh",
  ]) {
    assert.equal(typeof T[name], "function", `missing __test.${name}`);
  }
});

test("resolveScope binds the served namespace and follows the host mirror instead of the first get() result", async () => {
  // Host-faithful ConfigForms: get() always returns a controller; unserved
  // namespaces answer {status:'unavailable', value:undefined}.
  const makeHost = (initialServed) => {
    const served = new Set(initialServed);
    const controllers = new Map();
    const writes = [];
    const listeners = new Set();
    const notify = () => { for (const listener of Array.from(listeners)) listener(); };
    const controllerFor = (key) => {
      if (controllers.has(key)) return controllers.get(key);
      const subs = new Set();
      const state = key === "skill-scout"
        ? { value: { minDomains: undefined, minStars: 44, exploratoryMode: true, longStayEnabled: true }, writable: true, status: "ready" }
        : { value: { minStars: 20 }, writable: true, status: "ready" };
      const c = {
        subs,
        getSnapshot: () => (served.has(key) ? state : { value: undefined, writable: false, status: "unavailable" }),
        subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
        async set(field, value) { writes.push([key, field, value]); return true; },
      };
      controllers.set(key, c);
      return c;
    };
    const forms = {
      get: controllerFor,
      describe: () => ({
        getSnapshot: () => ({ status: "ready", view: { namespaces: Array.from(served, (ns) => ({ ns })) } }),
        subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
      }),
    };
    const change = (next) => { served.clear(); for (const ns of next) served.add(ns); notify(); };
    return { forms, writes, change, controllerFor };
  };

  // 1) Only the pre-1.8 namespace is served: its saved values win and writes go there.
  const legacyHost = makeHost(["skill-scout"]);
  const legacyScope = T.resolveScope({ get: (k) => (k === "configForms" ? legacyHost.forms : undefined) });
  assert.equal(legacyScope.getSnapshot().status, "ready");
  assert.equal(legacyScope.getSnapshot().value.minStars, 44);
  await legacyScope.set("minStars", 50);
  assert.deepEqual(legacyHost.writes, [["skill-scout", "minStars", 50]]);

  // 2) New namespace served: it wins over the legacy one.
  const bothHost = makeHost(["skill-scout", "skill-airlock"]);
  const bothScope = T.resolveScope({ get: (k) => (k === "configForms" ? bothHost.forms : undefined) });
  assert.equal(bothScope.getSnapshot().value.minStars, 20);
  await bothScope.set("minDomains", 1).catch(() => {});
  assert.equal(bothHost.writes[0][0], "skill-airlock");

  // 3) Nothing served yet, then the mirror delivers the new namespace: subscribers are notified.
  const lateHost = makeHost([]);
  const lateScope = T.resolveScope({ get: (k) => (k === "configForms" ? lateHost.forms : undefined) });
  let notified = 0;
  const off = lateScope.subscribe(() => { notified += 1; });
  assert.equal(lateScope.getSnapshot().status, "unavailable");
  lateHost.change(["skill-airlock"]);
  assert.equal(notified, 1);
  assert.equal(lateScope.getSnapshot().status, "ready");
  off();
  lateHost.change(["skill-scout"]);
  assert.equal(notified, 1);
  assert.equal(lateScope.getSnapshot().value.minStars, 44);

  // 4) Hosts without describe(): a controller that is still loading is not mistaken for a ready legacy one.
  const bare = {
    get: () => ({ getSnapshot: () => ({ status: "loading", value: undefined, writable: false }), subscribe: () => () => {}, set: async () => true }),
  };
  const bareScope = T.resolveScope({ get: (k) => (k === "configForms" ? bare : undefined) });
  assert.equal(bareScope.getSnapshot().status, "loading");
  const none = T.resolveScope({});
  assert.equal(none.getSnapshot().status, "unavailable");
  assert.equal(await none.set("minStars", 30), false);
});

test("createLiveScope waits for configForms provided after plugin activation and then binds and notifies", async () => {
  const writes = [];
  const ready = { value: { minStars: 26, exploratoryMode: true }, writable: true, status: "ready" };
  let activeSubscriptions = 0;
  let controllerSubscriptions = 0;
  let faceSubscriptions = 0;
  const trackSubscription = (kind) => {
    activeSubscriptions += 1;
    if (kind === "face") faceSubscriptions += 1;
    else controllerSubscriptions += 1;
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      activeSubscriptions -= 1;
      if (kind === "face") faceSubscriptions -= 1;
      else controllerSubscriptions -= 1;
    };
  };
  const controller = (state) => ({
    getSnapshot: () => state,
    subscribe: () => trackSubscription("controller"),
    set: async (field, value) => { writes.push([field, value]); return true; },
  });
  const fakeForms = {
    get: (key) => controller(key === "skill-airlock" ? ready : { value: undefined, writable: false, status: "unavailable" }),
    describe: () => ({
      getSnapshot: () => ({ status: "ready", view: { namespaces: [{ ns: "skill-airlock" }] } }),
      subscribe: () => trackSubscription("face"),
    }),
  };
  // Even when configForms is already present, the live scope must bind through
  // its single inject() subscription, never a second time at construction.
  let forms = fakeForms;
  let deliver = null;
  let requested = null;
  let disposeForms = null;
  const ctx = {
    get: (key) => (key === "configForms" ? forms : undefined),
    inject(services, callback) {
      requested = [...services];
      deliver = () => {
        let cleanup = null;
        callback({
          configForms: forms,
          get: (key) => (key === "configForms" ? forms : undefined),
          effect(factory) { cleanup = factory(); return cleanup; },
        });
        disposeForms = () => { if (typeof cleanup === "function") cleanup(); };
        return cleanup;
      };
    },
  };
  const live = T.createLiveScope(ctx);
  assert.deepEqual(requested, ["configForms"]);
  let notified = 0;
  const off = live.subscribe(() => { notified += 1; });
  assert.equal(live.getSnapshot().status, "unavailable");

  // DSH's settings UI finishes loading after our immediately-loaded plugin.
  deliver();
  assert.equal(live.getSnapshot().status, "ready");
  assert.equal(live.getSnapshot().value.minStars, 26);
  assert.ok(notified >= 1, "binding a late configForms service must notify React subscribers");
  assert.equal(faceSubscriptions, 1, "the describe mirror must be subscribed exactly once");
  assert.equal(controllerSubscriptions, 8, "each candidate namespace must be subscribed exactly once");
  await live.set("minStars", 31);
  assert.deepEqual(writes, [["minStars", 31]]);
  off();
  assert.equal(live.getSnapshot().status, "ready", "unsubscribing a UI listener must not unbind the service");
  assert.ok(activeSubscriptions > 0);

  // The provider unloading disposes every underlying controller/mirror subscription.
  disposeForms();
  assert.equal(live.getSnapshot().status, "unavailable");
  assert.equal(activeSubscriptions, 0, "provider cleanup must release all underlying subscriptions");

  // Re-providing the service rebinds cleanly, and plugin cleanup releases it too.
  deliver();
  assert.equal(live.getSnapshot().status, "ready");
  assert.equal(activeSubscriptions, 9);
  live.dispose();
  assert.equal(live.getSnapshot().status, "unavailable");
  assert.equal(activeSubscriptions, 0);
  assert.equal(await live.set("minStars", 50), false);
  disposeForms();
  assert.equal(activeSubscriptions, 0);
  off();
});

test("createLiveScope binds immediately on a legacy host without inject and still releases subscriptions on dispose", () => {
  let subscriptions = 0;
  const state = { value: { minStars: 22 }, writable: true, status: "ready" };
  const fakeForms = {
    get: (key) => ({
      getSnapshot: () => (key === "skill-airlock" ? state : { value: undefined, writable: false, status: "unavailable" }),
      subscribe: () => { subscriptions += 1; return () => { subscriptions -= 1; }; },
      set: async () => true,
    }),
    describe: () => ({
      getSnapshot: () => ({ status: "ready", view: { namespaces: [{ ns: "skill-airlock" }] } }),
      subscribe: () => { subscriptions += 1; return () => { subscriptions -= 1; }; },
    }),
  };
  const live = T.createLiveScope({ get: (key) => (key === "configForms" ? fakeForms : undefined) });
  assert.equal(live.getSnapshot().status, "ready");
  live.subscribe(() => {});
  assert.equal(live.getSnapshot().value.minStars, 22);
  assert.equal(subscriptions, 9);
  live.dispose();
  assert.equal(subscriptions, 0);
  assert.equal(live.getSnapshot().status, "unavailable");
});

test("snapshotFieldMatches never treats an unconfirmed write as written", () => {
  assert.equal(T.snapshotFieldMatches(undefined, "f", false), false);
  assert.equal(T.snapshotFieldMatches(null, "f", false), false);
  assert.equal(T.snapshotFieldMatches(new Map(), "f", false), false);
  assert.equal(T.snapshotFieldMatches({ f: true }, "f", false), false);
  assert.equal(T.snapshotFieldMatches({ f: false }, "f", false), true);
  assert.equal(T.snapshotFieldMatches({ f: undefined }, "f", undefined), false);
  assert.equal(T.snapshotFieldMatches({ f: 1 }, "f", 1), true);
  assert.equal(T.snapshotFieldMatches({ f: "1" }, "f", 1), false);
  assert.equal(T.snapshotFieldMatches({ f: 0 }, "f", false), false);
  const mapLike = { get: (field) => (field === "f" ? false : undefined) };
  assert.equal(T.snapshotFieldMatches(mapLike, "f", false), true);
  assert.equal(T.snapshotFieldMatches(mapLike, "other", false), false);
  const broken = { get: () => { throw new Error("boom"); } };
  assert.equal(T.snapshotFieldMatches(broken, "f", false), false);
});

test("settingsEqual compares normalized settings field by field", () => {
  const base = { minDownloads: 1000, minStars: 20, exploratoryMode: false, longStayEnabled: false, tempTtlMinutes: 5, longStayTtlMinutes: 1440 };
  assert.equal(T.settingsEqual(base, { ...base }), true);
  assert.equal(T.settingsEqual(base, { ...base, minDownloads: 2000 }), false);
  assert.equal(T.settingsEqual(base, { ...base, exploratoryMode: true }), false);
  assert.equal(T.settingsEqual(base, { ...base, longStayTtlMinutes: 60 }), false);
  assert.equal(T.settingsEqual(undefined, {}), true);
  assert.equal(T.settingsEqual({ minDownloads: 2000 }, { minDownloads: "2000" }), false, "non-numeric input falls back to the default");
  assert.equal(T.settingsEqual(base, { ...base, tempTtlMinutes: 5000 }), false, "out-of-range values clamp and therefore differ");
});

test("settingsAppliedToSnapshot requires written fields to be present and strict", () => {
  const target = { minDownloads: 2000, minStars: 20, exploratoryMode: false, longStayEnabled: false, tempTtlMinutes: 5, longStayTtlMinutes: 1440 };
  const applied = { ...target };
  assert.equal(T.settingsAppliedToSnapshot(applied, target, ["minDownloads"]), true);
  assert.equal(T.settingsAppliedToSnapshot({ ...target, minDownloads: 1000 }, target, ["minDownloads"]), false);
  const missing = { ...target };
  delete missing.minDownloads;
  assert.equal(T.settingsAppliedToSnapshot(missing, target, ["minDownloads"]), false);
  assert.equal(T.settingsAppliedToSnapshot(applied, target, []), true);
  assert.equal(T.settingsAppliedToSnapshot({ ...target, minStars: 40 }, target, []), false);
  assert.equal(T.settingsAppliedToSnapshot(undefined, target, ["minDownloads"]), false);
});

test("nextLifecycleRefreshDelay waits for the next expiry and retries expired active rows", () => {
  const now = 1_700_000_000_000;
  const settings = { longStayEnabled: false, tempTtlMinutes: 5, longStayTtlMinutes: 1440 };
  const fresh = [{ status: "active", mode: "single", last_used_at: new Date(now - 60_000).toISOString() }];
  assert.equal(T.nextLifecycleRefreshDelay(fresh, settings, now), 241_500);

  const expired = [{ status: "active", mode: "single", last_used_at: new Date(now - 600_000).toISOString() }];
  assert.equal(T.nextLifecycleRefreshDelay(expired, settings, now), 60_000);

  const far = [{ status: "active", mode: "single", last_used_at: new Date(now).toISOString() }];
  assert.equal(T.nextLifecycleRefreshDelay(far, settings, now), 300_000);

  const resident = [{ status: "active", mode: "resident", last_used_at: new Date(now).toISOString() }];
  assert.equal(T.nextLifecycleRefreshDelay(resident, { ...settings, longStayEnabled: true }, now), 300_000);

  assert.equal(T.nextLifecycleRefreshDelay([], settings, now), undefined);
  assert.equal(T.nextLifecycleRefreshDelay([{ status: "cleaned", last_used_at: new Date(now).toISOString() }], settings, now), undefined);
  assert.equal(T.nextLifecycleRefreshDelay([{ status: "active", last_used_at: "not-a-date" }], settings, now), undefined);
  assert.equal(T.nextLifecycleRefreshDelay(undefined, settings, now), undefined);
});

test("safeExternalUrl only accepts http and https", () => {
  assert.equal(T.safeExternalUrl("https://example.com/a?b=1"), "https://example.com/a?b=1");
  assert.equal(T.safeExternalUrl("http://example.com"), "http://example.com/");
  assert.equal(T.safeExternalUrl("  https://example.com/x  "), "https://example.com/x");
  assert.equal(T.safeExternalUrl("javascript:alert(1)"), "");
  assert.equal(T.safeExternalUrl("data:text/html,<script>"), "");
  assert.equal(T.safeExternalUrl("file:///C:/Windows"), "");
  assert.equal(T.safeExternalUrl("not a url"), "");
  assert.equal(T.safeExternalUrl(""), "");
  assert.equal(T.safeExternalUrl(null), "");
  assert.equal(T.safeExternalUrl(42), "");
});

test("shortenPath keeps only the last two path levels", () => {
  assert.equal(T.shortenPath("D:\\dsh-work\\05-技能插件\\SkillAirlock"), "…\\05-技能插件\\SkillAirlock");
  assert.equal(T.shortenPath("/home/user/projects/app"), "…/projects/app");
  assert.equal(T.shortenPath("C:\\app"), "C:\\app");
  assert.equal(T.shortenPath("/a/b/c/d", 1), "…/d");
  assert.equal(T.shortenPath(""), "");
  assert.equal(T.shortenPath(undefined), "");
  assert.equal(T.shortenPath("D:\\dsh-work\\"), "D:\\dsh-work\\");
});

test("pruneHistoryView drops keys that no longer exist", () => {
  const workspaces = [{ key: "w1", sessions: [{ key: "s1" }, { key: "s2" }] }];
  assert.deepEqual(T.pruneHistoryView({ workspaceKey: "w1", sessionKey: "s2" }, workspaces), { workspaceKey: "w1", sessionKey: "s2" });
  assert.deepEqual(T.pruneHistoryView({ workspaceKey: "w1", sessionKey: "gone" }, workspaces), { workspaceKey: "w1", sessionKey: "" });
  assert.deepEqual(T.pruneHistoryView({ workspaceKey: "gone", sessionKey: "s1" }, workspaces), { workspaceKey: "", sessionKey: "" });
  assert.deepEqual(T.pruneHistoryView({ workspaceKey: "", sessionKey: "" }, workspaces), { workspaceKey: "", sessionKey: "" });
  assert.deepEqual(T.pruneHistoryView({ workspaceKey: "w1", sessionKey: "s1" }, []), { workspaceKey: "", sessionKey: "" });
});

test("ensureSharedStyle injects once per id and degrades without a document", () => {
  const previous = globalThis.document;
  const fakeDocument = makeFakeDocument();
  globalThis.document = fakeDocument;
  try {
    const first = T.ensureSharedStyle("dsc-test-style", ".dsc-test { color: red; }");
    const second = T.ensureSharedStyle("dsc-test-style", ".dsc-test { color: red; }");
    assert.equal(first, second);
    assert.equal(fakeDocument.head.children.length, 1);
    assert.equal(fakeDocument.head.children[0].getAttribute("data-dsc-style"), "dsc-test-style");
    assert.equal(fakeDocument.head.children[0].textContent, ".dsc-test { color: red; }");
    T.ensureSharedStyle("dsc-other-style", ".dsc-other {}");
    assert.equal(fakeDocument.head.children.length, 2);
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
  assert.equal(T.ensureSharedStyle("dsc-no-document", ".x {}"), null);
});

test("requestTailRefresh keeps a single timer and fires the earliest deadline", () => {
  withFakeWindow((timers) => {
    T.clearTailRefresh();
    const before = T.getTailRevision();
    const firstDue = T.requestTailRefresh(5000);
    assert.equal(timers.length, 1);
    assert.equal(timers[0].ms, 5000);

    const laterDue = T.requestTailRefresh(9000);
    assert.equal(timers.length, 1, "a later deadline must not replace the earlier timer");
    assert.equal(laterDue, firstDue);

    const earlierDue = T.requestTailRefresh(1000);
    assert.equal(timers.length, 1, "an earlier deadline replaces the pending timer");
    assert.notEqual(earlierDue, firstDue);
    assert.equal(timers[0].ms, 1000);

    timers[0].callback();
    assert.equal(T.getTailRevision(), before + 1);
    assert.equal(timers.length, 0, "the fired timer is not re-armed automatically");

    assert.equal(T.requestTailRefresh(undefined), undefined);
    assert.equal(T.requestTailRefresh(Number.NaN), undefined);
    assert.equal(timers.length, 0);

    T.requestTailRefresh(2000);
    assert.equal(timers.length, 1);
    T.clearTailRefresh();
    assert.equal(timers.length, 0);
  });
});

test("computeTailMenuPosition clamps the menu inside the viewport", () => {
  const anchor = { getBoundingClientRect: () => ({ left: 100, bottom: 40 }) };
  assert.deepEqual(T.computeTailMenuPosition(anchor), { left: 100, top: 46 });
  const far = { getBoundingClientRect: () => ({ left: 5000, bottom: -100 }) };
  assert.deepEqual(T.computeTailMenuPosition(far), { left: 964, top: 8 });
  assert.deepEqual(T.computeTailMenuPosition(null), { left: 16, top: 30 });
});

test("isRecordGoneError recognizes a record that no longer exists", () => {
  assert.equal(T.isRecordGoneError(new Error("temporary skill metadata is no longer available")), true);
  assert.equal(T.isRecordGoneError({ message: "not-found" }), true);
  assert.equal(T.isRecordGoneError(new Error("RPC failed")), false);
  assert.equal(T.isRecordGoneError(undefined), false);
});

test("pending config setters stay bounded even when a host never settles them", () => {
  for (let index = 0; index < 200; index += 1) T.trackPendingSetter(new Promise(() => {}));
  const bounded = T.moduleState().pendingSetters;
  assert.ok(bounded <= 64, `expected at most 64 pending setters, got ${bounded}`);
  T.prunePendingSetters(Date.now() + 60_000);
  assert.equal(T.moduleState().pendingSetters, 0);
});

test("apply returns a cleanup that disposes slots and resets state without stranding mounted components", () => {
  let disposeCount = 0;
  const registrations = [];
  const ctx = {
    connection: { rpc: { call: async () => ({ ok: true, value: {} }) } },
    get: (key) => (key === "locale" ? { getSnapshot: () => ({ active: "zh-CN" }), subscribe: () => () => {} } : undefined),
    slots: {
      inject(_name, callback) { return callback(); },
      register(options, component) {
        registrations.push({ options, component });
        return () => { disposeCount += 1; };
      },
    },
  };
  T.subscribeTailEvents(() => {});
  T.requestTailRefresh(60_000);
  T.trackPendingSetter(new Promise(() => {}));
  T.historyView.workspaceKey = "ws-1";
  T.historyView.sessionKey = "session-1";
  T.historyView.query = "demo";
  const before = T.moduleState();
  assert.equal(before.tailListeners >= 1, true);
  assert.equal(before.refreshScheduled, true);
  assert.equal(before.pendingSetters >= 1, true);
  const dispose = mod.apply(ctx);
  assert.equal(typeof dispose, "function");
  assert.equal(registrations.length, 5);
  dispose();
  assert.equal(disposeCount, 5);
  const after = T.moduleState();
  // Listeners and the open detail stay with mounted components, which
  // unsubscribe on unmount; clearing them here would strand a live panel.
  assert.equal(after.tailListeners, before.tailListeners);
  assert.equal(after.detailListeners, before.detailListeners);
  assert.equal(after.pendingSetters, 0);
  assert.equal(after.refreshScheduled, false);
  assert.deepEqual(after.historyView, { workspaceKey: "", sessionKey: "", query: "" });
});
