import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, test } from "node:test";

// ===========================================================================
// Mini render harness for plugin/client.js
//
// client.js is a `window.__ModuleLoader__.load({ factory(require) })` bundle
// written against React.createElement. This file provides:
//   * a mini React (hooks + reconciler) — no react / react-dom / jsdom,
//   * a fake DOM (nodes, document, window) covering the APIs client.js uses,
//   * a module loader stub that captures the factory result in `mod`.
// Nothing outside this file is touched; the globals installed here are
// restored in `after()`.
// ===========================================================================

const TURN_SKILLS_CHANNEL = "/dsh-skill-airlock-turn-skills";
const TEXT_TYPE = Symbol("text");
const FRAGMENT = Symbol("Fragment");

// ---------------------------------------------------------------------------
// Fake DOM
// ---------------------------------------------------------------------------

function matchAttribute(node, token) {
  const inner = token.slice(1, -1).trim();
  const eq = inner.indexOf("=");
  if (eq === -1) {
    const value = node.getAttribute(inner);
    return value !== undefined && value !== null;
  }
  const name = inner.slice(0, eq).trim();
  let expected = inner.slice(eq + 1).trim();
  if ((expected.startsWith('"') && expected.endsWith('"')) || (expected.startsWith("'") && expected.endsWith("'"))) {
    expected = expected.slice(1, -1);
  }
  const actual = node.getAttribute(name);
  return actual !== undefined && actual !== null && String(actual) === expected;
}

function matchCompound(node, compound) {
  const negations = [];
  const rest = compound.replace(/:not\(([^()]*)\)/g, (_all, inner) => {
    negations.push(inner.trim());
    return " ";
  });
  const tokens = rest.match(/[a-zA-Z][\w-]*|\.[\w-]+|\[[^\]]*\]/g) || [];
  if (tokens.length === 0 && negations.length === 0) return false;
  for (const token of tokens) {
    if (token.startsWith(".")) {
      if (!node.classList.contains(token.slice(1))) return false;
    } else if (token.startsWith("[")) {
      if (!matchAttribute(node, token)) return false;
    } else if (node.tagName !== token.toLowerCase()) {
      return false;
    }
  }
  for (const negation of negations) {
    if (negation === ":disabled") {
      if (node.disabled) return false;
    } else if (matchCompound(node, negation)) {
      return false;
    }
  }
  return true;
}

function matchesSelector(node, selector) {
  return String(selector)
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .some((compound) => matchCompound(node, compound));
}

function makeDomEvent(type, target, extra) {
  return Object.assign({
    type,
    target,
    currentTarget: target,
    key: undefined,
    shiftKey: false,
    defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() {},
  }, extra);
}

class FakeNode {
  constructor(tagName) {
    this.tagName = String(tagName || "div").toLowerCase();
    this.props = {};
    this.attributes = {};
    this.parent = null;
    this.attached = false;
    this.treeChildNodes = [];
    this.treeChildren = [];
    this.portalChildren = [];
    this.portalTargets = [];
    this.ownListeners = [];
    this.textContent = "";
    this.rect = { x: 40, y: 60, left: 40, top: 60, right: 240, bottom: 92, width: 200, height: 32 };
    this.classList = {
      contains: (name) => String(this.props.className || "").split(/\s+/).includes(name),
      add: (name) => {
        const set = new Set(String(this.props.className || "").split(/\s+/).filter(Boolean));
        set.add(name);
        this.props.className = Array.from(set).join(" ");
      },
      remove: (name) => {
        const set = new Set(String(this.props.className || "").split(/\s+/).filter(Boolean));
        set.delete(name);
        this.props.className = Array.from(set).join(" ");
      },
    };
  }

  get children() { return [...this.treeChildren, ...this.portalChildren]; }
  get childNodes() { return [...this.treeChildNodes, ...this.portalChildren]; }
  get disabled() { return this.props.disabled === true; }
  get isConnected() { return this.attached === true; }

  getAttribute(name) {
    if (name === "class") return this.props.className;
    if (name === "tabindex" && this.props.tabIndex !== undefined) return this.props.tabIndex;
    if (Object.prototype.hasOwnProperty.call(this.attributes, name)) return this.attributes[name];
    const value = this.props[name];
    if (value === undefined || value === null || value === false) return undefined;
    return value;
  }

  setAttribute(name, value) { this.attributes[name] = value; }

  matches(selector) { return matchesSelector(this, selector); }

  closest(selector) {
    let node = this;
    while (node) {
      if (matchesSelector(node, selector)) return node;
      node = node.parent;
    }
    return null;
  }

  contains(other) {
    let node = other;
    while (node) {
      if (node === this) return true;
      node = node.parent;
    }
    return false;
  }

  querySelectorAll(selector) {
    const found = [];
    const visit = (node) => {
      for (const child of node.children) {
        if (matchesSelector(child, selector)) found.push(child);
        visit(child);
      }
    };
    visit(this);
    return found;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  getBoundingClientRect() { return { ...this.rect }; }

  focus() {
    fakeDocument.activeElement = this;
    const handler = this.props.onFocus;
    if (typeof handler === "function") handler(makeDomEvent("focus", this));
  }

  blur() {
    if (fakeDocument.activeElement === this) fakeDocument.activeElement = fakeDocument.body;
    const handler = this.props.onBlur;
    if (typeof handler === "function") handler(makeDomEvent("blur", this, { relatedTarget: null }));
  }

  addEventListener(type, handler) { this.ownListeners.push({ type, handler }); }

  removeEventListener(type, handler) {
    const index = this.ownListeners.findIndex((entry) => entry.type === type && entry.handler === handler);
    if (index >= 0) this.ownListeners.splice(index, 1);
  }

  appendChild(node) {
    this.treeChildren.push(node);
    this.treeChildNodes.push(node);
    if (node && typeof node === "object") {
      node.parent = this;
      node.attached = true;
    }
    return node;
  }
}

function createListenerTable() {
  const entries = [];
  return {
    entries,
    add(type, handler, options) {
      if (entries.some((entry) => entry.type === type && entry.handler === handler)) return;
      entries.push({ type, handler, options });
    },
    remove(type, handler) {
      const index = entries.findIndex((entry) => entry.type === type && entry.handler === handler);
      if (index >= 0) entries.splice(index, 1);
    },
    dispatch(type, init = {}) {
      const event = makeDomEvent(type, init.target ?? null, init);
      for (const entry of entries.filter((item) => item.type === type).slice()) {
        entry.handler(event);
      }
      return event;
    },
  };
}

const windowListeners = createListenerTable();
const documentListeners = createListenerTable();

const fakeDocument = {
  head: new FakeNode("head"),
  body: new FakeNode("body"),
  documentElement: { lang: "zh-CN" },
  activeElement: null,
  createElement(tagName) { return new FakeNode(tagName); },
  addEventListener: (type, handler, options) => documentListeners.add(type, handler, options),
  removeEventListener: (type, handler) => documentListeners.remove(type, handler),
  querySelector(selector) {
    return fakeDocument.body.querySelector(selector) || fakeDocument.head.querySelector(selector);
  },
  querySelectorAll(selector) {
    return [...fakeDocument.body.querySelectorAll(selector), ...fakeDocument.head.querySelectorAll(selector)];
  },
};
fakeDocument.body.attached = true;
fakeDocument.head.attached = true;
fakeDocument.activeElement = fakeDocument.body;

const fakeWindow = {
  __ModuleLoader__: {
    load(definition) { mod = definition.factory(requireStub); },
  },
  setTimeout: (fn, ms, ...args) => setTimeout(fn, ms, ...args),
  clearTimeout: (handle) => clearTimeout(handle),
  addEventListener: (type, handler, options) => windowListeners.add(type, handler, options),
  removeEventListener: (type, handler) => windowListeners.remove(type, handler),
  innerWidth: 1280,
  innerHeight: 800,
};

function dispatchWindow(type, init) {
  return windowListeners.dispatch(type, { target: fakeWindow, currentTarget: fakeWindow, ...init });
}

function dispatchDocument(type, init) {
  return documentListeners.dispatch(type, { target: fakeDocument.body, currentTarget: fakeDocument, ...init });
}

// ---------------------------------------------------------------------------
// Mini React
// ---------------------------------------------------------------------------

const portals = [];
const capturedComponents = new Map();

function createElement(type, props, ...children) {
  // client.js keeps its components private; recording the element types is the
  // only way to render them directly with the props a host would pass.
  if (typeof type === "function" && type.name) capturedComponents.set(type.name, type);
  const flat = [];
  const walk = (child) => {
    if (Array.isArray(child)) { child.forEach(walk); return; }
    if (child === null || child === undefined || typeof child === "boolean") return;
    flat.push(child);
  };
  children.forEach(walk);
  return { type, props: props || {}, children: flat };
}

const reactStub = {
  createElement,
  Fragment: FRAGMENT,
  useState,
  useEffect,
  useRef,
  useMemo,
  useCallback,
  useSyncExternalStore,
  useId,
};

const reactDomStub = {
  createPortal(node, target) {
    portals.push({ node, target });
    if (node && typeof node === "object") {
      try {
        Object.defineProperty(node, "__portalTarget", { value: target, enumerable: false, configurable: true });
      } catch {}
    }
    return node;
  },
};

function requireStub(id) {
  if (id === "react") return reactStub;
  if (id === "react-dom") return reactDomStub;
  throw new Error(`unexpected module ${id}`);
}

// --- hooks (they read `currentInstance`, set by the reconciler) -------------

let currentInstance = null;
let useIdCounter = 0;

function getHook() {
  const inst = currentInstance;
  const index = inst.hookIndex;
  inst.hookIndex += 1;
  if (index >= inst.hooks.length) inst.hooks.push({});
  return inst.hooks[index];
}

function depsEqual(previous, next) {
  if (previous === undefined || next === undefined) return false;
  if (previous.length !== next.length) return false;
  for (let i = 0; i < previous.length; i += 1) {
    if (!Object.is(previous[i], next[i])) return false;
  }
  return true;
}

function useState(initial) {
  const inst = currentInstance;
  const hook = getHook();
  if (!hook.init) {
    hook.init = true;
    hook.value = typeof initial === "function" ? initial() : initial;
    hook.set = (update) => {
      const previous = hook.value;
      const next = typeof update === "function" ? update(previous) : update;
      if (Object.is(next, previous)) return;
      hook.value = next;
      inst.root.dirty = true;
    };
  }
  return [hook.value, hook.set];
}

function useRef(initial) {
  const hook = getHook();
  if (!hook.init) {
    hook.init = true;
    hook.ref = { current: initial };
  }
  return hook.ref;
}

function useMemo(factory, deps) {
  const hook = getHook();
  if (!hook.init || !depsEqual(hook.deps, deps)) {
    hook.init = true;
    hook.deps = deps;
    hook.value = factory();
  }
  return hook.value;
}

function useCallback(fn, deps) {
  return useMemo(() => fn, deps);
}

function useEffect(effect, deps) {
  const inst = currentInstance;
  const hook = getHook();
  const changed = !hook.init || !depsEqual(hook.deps, deps);
  hook.init = true;
  hook.deps = deps;
  if (changed) {
    hook.effect = effect;
    inst.pendingEffects.push(hook);
  }
}

function useId() {
  const hook = getHook();
  if (!hook.init) {
    hook.init = true;
    useIdCounter += 1;
    hook.id = `:r${useIdCounter}:`;
  }
  return hook.id;
}

function useSyncExternalStore(subscribe, getSnapshot) {
  const inst = currentInstance;
  const hook = getHook();
  if (!hook.init) {
    hook.init = true;
    hook.value = undefined;
    hook.primed = false;
  }
  const next = getSnapshot();
  hook.value = next;
  hook.primed = true;
  useEffect(() => {
    const check = () => {
      const value = getSnapshot();
      if (!Object.is(value, hook.value)) {
        hook.value = value;
        inst.root.dirty = true;
      }
    };
    let unsubscribe = () => {};
    if (typeof subscribe === "function") {
      try {
        const off = subscribe(check);
        if (typeof off === "function") unsubscribe = off;
      } catch (error) {
        inst.root.errors.push(error);
      }
    }
    check();
    return () => {
      try { unsubscribe(); } catch (error) { inst.root.errors.push(error); }
    };
  }, [subscribe]);
  return next;
}

// --- reconciler -------------------------------------------------------------

const roots = new Set();

function keyOf(vnode) {
  const key = vnode?.props?.key;
  return key === undefined || key === null ? null : key;
}

function toVNodeList(output) {
  if (output === null || output === undefined || typeof output === "boolean") return [];
  if (Array.isArray(output)) {
    const list = [];
    for (const item of output) list.push(...toVNodeList(item));
    return list;
  }
  return [normalizeVNode(output)];
}

function normalizeVNode(vnode) {
  if (typeof vnode === "string" || typeof vnode === "number") {
    return { type: TEXT_TYPE, props: {}, children: [], text: String(vnode) };
  }
  return vnode;
}

function sameType(inst, vnode) {
  return inst.type === vnode.type && inst.key === keyOf(vnode);
}

function makeInstance(kind, vnode, parentInst, parentNode, root) {
  return {
    kind,
    type: vnode.type,
    key: keyOf(vnode),
    props: vnode.props,
    vnode,
    hooks: [],
    hookIndex: 0,
    pendingEffects: [],
    children: [],
    node: null,
    parent: parentInst,
    parentNode,
    root,
    unmounted: false,
  };
}

function mountChild(vnode, parentInst, parentNode, root) {
  if (vnode.type === TEXT_TYPE) {
    const inst = makeInstance("text", vnode, parentInst, parentNode, root);
    inst.text = vnode.text;
    return inst;
  }
  if (typeof vnode.type === "function") {
    const inst = makeInstance("component", vnode, parentInst, parentNode, root);
    renderComponent(inst);
    return inst;
  }
  if (vnode.type === FRAGMENT) {
    const inst = makeInstance("fragment", vnode, parentInst, parentNode, root);
    inst.children = reconcileChildren([], vnode.children || [], inst, parentNode, root);
    return inst;
  }
  const inst = makeInstance("host", vnode, parentInst, parentNode, root);
  inst.node = new FakeNode(vnode.type);
  inst.node.props = vnode.props;
  inst.node.attached = true;
  inst.children = reconcileChildren([], vnode.children || [], inst, inst.node, root);
  attachRef(inst);
  attachPortal(inst, vnode);
  return inst;
}

function updateInstance(inst, vnode) {
  if (inst.kind === "text") {
    inst.text = vnode.text;
    inst.vnode = vnode;
    return inst;
  }
  if (inst.kind === "component") {
    inst.props = vnode.props;
    inst.vnode = vnode;
    renderComponent(inst);
    return inst;
  }
  if (inst.kind === "fragment") {
    inst.vnode = vnode;
    inst.children = reconcileChildren(inst.children, vnode.children || [], inst, inst.parentNode, inst.root);
    return inst;
  }
  const previousRef = inst.props.ref;
  inst.props = vnode.props;
  inst.vnode = vnode;
  inst.node.props = vnode.props;
  inst.children = reconcileChildren(inst.children, vnode.children || [], inst, inst.node, inst.root);
  if (previousRef !== vnode.props.ref) detachRef(inst, previousRef);
  attachRef(inst);
  attachPortal(inst, vnode);
  return inst;
}

function renderComponent(inst) {
  const previous = currentInstance;
  currentInstance = inst;
  inst.hookIndex = 0;
  inst.pendingEffects = [];
  let output;
  try {
    output = inst.type(inst.props);
  } catch (error) {
    inst.root.errors.push(error);
    output = null;
  } finally {
    currentInstance = previous;
  }
  const vnodes = toVNodeList(output);
  inst.children = reconcileChildren(inst.children, vnodes, inst, inst.parentNode, inst.root);
  // Post-order: a component's own effects run after its children's.
  for (const hook of inst.pendingEffects) inst.root.effectQueue.push({ inst, hook });
}

function reconcileChildren(olds, vnodes, parentInst, parentNode, root) {
  const used = new Set();
  const next = [];
  for (let i = 0; i < vnodes.length; i += 1) {
    const vnode = normalizeVNode(vnodes[i]);
    const key = keyOf(vnode);
    let match = -1;
    if (key !== null) {
      match = olds.findIndex((old, index) => !used.has(index) && old.key === key && old.type === vnode.type);
    } else if (olds[i] && !used.has(i) && olds[i].key === null && olds[i].type === vnode.type) {
      match = i;
    }
    let inst;
    if (match >= 0) {
      used.add(match);
      inst = updateInstance(olds[match], vnode);
    } else {
      inst = mountChild(vnode, parentInst, parentNode, root);
    }
    next.push(inst);
  }
  for (let i = 0; i < olds.length; i += 1) {
    if (!used.has(i)) unmount(olds[i]);
  }
  return next;
}

function attachRef(inst) {
  const ref = inst.props.ref;
  if (!ref) return;
  if (typeof ref === "function") {
    try { ref(inst.node); } catch (error) { inst.root.errors.push(error); }
  } else if (typeof ref === "object" && "current" in ref) {
    ref.current = inst.node;
  }
}

function detachRef(inst, ref) {
  if (!ref) return;
  if (typeof ref === "function") {
    try { ref(null); } catch (error) { inst.root.errors.push(error); }
  } else if (typeof ref === "object" && "current" in ref) {
    ref.current = null;
  }
}

function attachPortal(inst, vnode) {
  const target = vnode.__portalTarget;
  const node = inst.node;
  for (const previous of node.portalTargets) {
    if (previous === target) continue;
    const index = previous.portalChildren.indexOf(node);
    if (index >= 0) previous.portalChildren.splice(index, 1);
  }
  node.portalTargets = [];
  if (target && Array.isArray(target.portalChildren)) {
    if (!target.portalChildren.includes(node)) target.portalChildren.push(node);
    node.portalTargets.push(target);
  }
}

function unmount(inst) {
  if (!inst || inst.unmounted) return;
  inst.unmounted = true;
  for (const hook of inst.hooks) {
    if (typeof hook.cleanup === "function") {
      try { hook.cleanup(); } catch (error) { inst.root.errors.push(error); }
      hook.cleanup = undefined;
    }
  }
  for (const child of inst.children) unmount(child);
  if (inst.kind === "host") {
    detachRef(inst, inst.props.ref);
    for (const target of inst.node.portalTargets) {
      const index = target.portalChildren.indexOf(inst.node);
      if (index >= 0) target.portalChildren.splice(index, 1);
    }
    inst.node.portalTargets = [];
    inst.node.attached = false;
    inst.node.parent = null;
  }
}

function appendDescendants(node, instances) {
  for (const inst of instances) {
    if (inst.kind === "host") {
      node.treeChildNodes.push(inst.node);
      node.treeChildren.push(inst.node);
      inst.node.parent = node;
      inst.node.attached = true;
    } else if (inst.kind === "text") {
      node.treeChildNodes.push({ nodeType: 3, text: inst.text });
    } else {
      appendDescendants(node, inst.children);
    }
  }
}

function syncHost(inst) {
  inst.node.treeChildNodes = [];
  inst.node.treeChildren = [];
  appendDescendants(inst.node, inst.children);
}

function syncTree(inst) {
  if (!inst) return;
  if (inst.kind === "host") syncHost(inst);
  for (const child of inst.children) syncTree(child);
}

function syncContainer(container, inst) {
  container.treeChildNodes = [];
  container.treeChildren = [];
  if (inst) appendDescendants(container, [inst]);
}

function runEffects(root) {
  const queue = root.effectQueue;
  root.effectQueue = [];
  for (const entry of queue) {
    const { inst, hook } = entry;
    if (inst.unmounted) continue;
    if (typeof hook.cleanup === "function") {
      try { hook.cleanup(); } catch (error) { root.errors.push(error); }
      hook.cleanup = undefined;
    }
    try {
      const result = hook.effect();
      hook.cleanup = typeof result === "function" ? result : undefined;
    } catch (error) {
      root.errors.push(error);
    }
  }
}

function rerender(root) {
  root.dirty = false;
  root.effectQueue = [];
  if (root.instance && sameType(root.instance, root.vnode)) {
    updateInstance(root.instance, root.vnode);
  } else {
    if (root.instance) unmount(root.instance);
    root.instance = mountChild(root.vnode, null, root.container, root);
  }
  syncTree(root.instance);
  syncContainer(root.container, root.instance);
  runEffects(root);
}

function render(element, container) {
  const root = { container, vnode: element, instance: null, dirty: false, effectQueue: [], errors: [], mounted: true };
  container.attached = true;
  root.instance = mountChild(element, null, container, root);
  syncTree(root.instance);
  syncContainer(container, root.instance);
  runEffects(root);
  roots.add(root);
  return root;
}

function unmountRoot(root) {
  if (!root || !root.mounted) return;
  root.mounted = false;
  if (root.instance) unmount(root.instance);
  root.instance = null;
  syncContainer(root.container, null);
  roots.delete(root);
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function flush() {
  for (const root of Array.from(roots)) {
    let clean = 0;
    for (let guard = 0; guard < 200 && clean < 2; guard += 1) {
      if (root.dirty) {
        rerender(root);
        clean = 0;
        continue;
      }
      await new Promise((resolve) => setImmediate(resolve));
      clean = root.dirty ? 0 : clean + 1;
    }
    if (root.dirty) throw new Error("mini renderer did not settle");
  }
}

async function act(fn) {
  const result = typeof fn === "function" ? fn() : undefined;
  if (result && typeof result.then === "function") await result;
  await flush();
}

async function waitFor(predicate, timeoutMs = 2000, stepMs = 20) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    await flush();
    if (predicate()) return;
    if (Date.now() > deadline) throw new Error("waitFor timed out");
    await delay(stepMs);
  }
}

// --- tree helpers -----------------------------------------------------------

function textOf(node) {
  if (!node) return "";
  if (node.nodeType === 3) return node.text;
  let out = "";
  for (const child of node.childNodes || []) out += textOf(child);
  return out;
}

function findAll(container, predicate) {
  const found = [];
  const visit = (node) => {
    if (!node || node.nodeType === 3) return;
    if (predicate(node)) found.push(node);
    for (const child of node.children || []) visit(child);
  };
  visit(container);
  return found;
}

function find(container, predicate) {
  return findAll(container, predicate)[0] || null;
}

function byClass(container, className) {
  return findAll(container, (node) => node.classList.contains(className));
}

function byRole(container, role) {
  return findAll(container, (node) => node.props.role === role);
}

// ---------------------------------------------------------------------------
// Load client.js and capture its components
// ---------------------------------------------------------------------------

let mod = null;

const previousWindow = globalThis.window;
const previousDocument = globalThis.document;
globalThis.window = fakeWindow;
globalThis.document = fakeDocument;

await import(`../client.js?client-render-test=${Date.now()}`);

const registered = {};
const moduleCtx = {
  get: (key) => (key === "locale" ? "zh" : undefined),
  connection: undefined,
  slots: {
    inject: (_name, factory) => factory(),
    register: (definition, component) => {
      registered[definition.name] = component;
      return () => { delete registered[definition.name]; };
    },
  },
};
const disposeModule = mod.apply(moduleCtx);

const TemporarySkillsTail = registered["conversation.chat.turnTail"];
const SettingsSection = registered["settings.section"];
const SkillWorkspace = registered.main;
const T = mod.__test;

assert.equal(typeof TemporarySkillsTail, "function", "turn tail component must be registered");
assert.equal(typeof SettingsSection, "function", "settings section component must be registered");
assert.equal(typeof SkillWorkspace, "function", "workspace component must be registered");
assert.ok(T, "client module must expose __test helpers");

let SkillHistoryPanel = null;
let SkillDetailPage = null;

after(() => {
  for (const root of Array.from(roots)) unmountRoot(root);
  try { disposeModule(); } catch {}
  T.clearTailRefresh();
  globalThis.window = previousWindow;
  globalThis.document = previousDocument;
});

function resetEnvironment() {
  windowListeners.entries.length = 0;
  documentListeners.entries.length = 0;
  fakeDocument.body.treeChildNodes = [];
  fakeDocument.body.treeChildren = [];
  fakeDocument.body.portalChildren = [];
  fakeDocument.head.treeChildNodes = [];
  fakeDocument.head.treeChildren = [];
  fakeDocument.activeElement = fakeDocument.body;
  portals.length = 0;
  T.clearTailRefresh();
  T.prunePendingSetters(Date.now() + 60_000);
  T.historyView.workspaceKey = "";
  T.historyView.sessionKey = "";
  T.historyView.query = "";
}

const mounted = [];

function mount(element) {
  const container = new FakeNode("div");
  const root = render(element, container);
  mounted.push(root);
  return root;
}

// ---------------------------------------------------------------------------
// Test doubles
// ---------------------------------------------------------------------------

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function makeConnection(handlers) {
  const calls = [];
  const connection = {
    rpc: {
      call(channel, endpoint, payload) {
        calls.push({ channel, endpoint, payload });
        const handler = handlers[endpoint];
        if (typeof handler !== "function") return Promise.reject(new Error(`unexpected endpoint ${endpoint}`));
        return Promise.resolve().then(() => handler(payload));
      },
    },
  };
  return { connection, calls };
}

function makeScope(initial, behaviour = {}) {
  const state = { ...initial };
  let snapshot = { value: { ...state }, writable: true, status: "ready" };
  const listeners = new Set();
  const calls = [];
  return {
    calls,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(field, value) {
      calls.push([field, value]);
      if (behaviour.throwFor === field) throw new Error(`scope.set failed for ${field}`);
      if (behaviour.apply !== false) {
        state[field] = value;
        snapshot = { value: { ...state }, writable: true, status: "ready" };
        for (const listener of Array.from(listeners)) {
          try { listener(); } catch {}
        }
      }
      if (behaviour.neverSettle) return new Promise(() => {});
      return Promise.resolve(true);
    },
  };
}

const BASE_SETTINGS = {
  minDownloads: 1000,
  minStars: 20,
  exploratoryMode: false,
  longStayEnabled: false,
  tempTtlMinutes: 5,
  longStayTtlMinutes: 1440,
};

const LIFECYCLE_SETTINGS = { longStayEnabled: false, tempTtlMinutes: 5, longStayTtlMinutes: 1440 };

function turnSkillsResponse(overrides = {}) {
  return {
    ok: true,
    value: {
      turns: [{
        turn: 3,
        skills: [{ candidate_id: "c1", name: "demo", target: "t", status: "active", mode: "single" }],
      }],
      settings: { ...LIFECYCLE_SETTINGS, ...(overrides.settings || {}) },
    },
  };
}

function historyItems() {
  return [
    {
      candidate_id: "c1",
      name: "alpha",
      target: "clawhub:owner/alpha",
      description: "第一个技能",
      status: "active",
      mode: "single",
      workspace_id: "w1",
      workspace_title: "工作区一",
      workspace_path: "D:/ws/one",
      session_id: "s1",
      session_title: "会话一",
      turn: 1,
      activated_at: "2026-01-01T00:00:00.000Z",
      last_used_at: "2026-01-01T00:05:00.000Z",
    },
    {
      candidate_id: "c2",
      name: "beta",
      target: "clawhub:owner/beta",
      description: "第二个技能",
      status: "cleaned",
      mode: "single",
      workspace_id: "w2",
      workspace_title: "工作区二",
      workspace_path: "D:/ws/two",
      session_id: "s2",
      session_title: "会话二",
      turn: 2,
      activated_at: "2026-01-02T00:00:00.000Z",
      last_used_at: "2026-01-02T00:05:00.000Z",
    },
  ];
}

function findCheckbox(root, idPrefix) {
  return find(root.container, (node) => node.tagName === "input" && node.props.type === "checkbox"
    && typeof node.props.id === "string" && node.props.id.startsWith(idPrefix));
}

function findNumberInput(root, idPrefix) {
  return find(root.container, (node) => node.tagName === "input" && node.props.type === "number"
    && typeof node.props.id === "string" && node.props.id.startsWith(idPrefix));
}

function feedbackNode(root) {
  return byClass(root.container, "dsc-feedback")[0];
}

function saveButton(root) {
  return find(root.container, (node) => node.props.className === "dsc-button dsc-button-primary");
}

// Fire-and-forget: a click handler may return a promise (SettingsSection.save)
// that the test must not await, because some cases only settle after real timers.
function press(node, type = "onClick") {
  const handler = node.props[type];
  if (typeof handler !== "function") throw new Error(`missing ${type} handler`);
  handler(makeDomEvent(type.slice(2).toLowerCase(), node));
}

before(async () => {
  // SkillHistoryPanel and SkillDetailPage are not exported and are not slot
  // roots, so they are captured from the elements the real parents create.
  const { connection } = makeConnection({
    history: () => ({ ok: true, value: { items: historyItems(), settings: LIFECYCLE_SETTINGS } }),
    "skill-info": () => ({ ok: false, error: { message: "discovery" } }),
  });
  const root = mount(createElement(SkillWorkspace, {
    scope: makeScope(BASE_SETTINGS),
    locale: "zh",
    connection,
    onBack: () => {},
  }));
  await flush();
  const history = byClass(root.container, "dsc-history")[0];
  assert.ok(history, "workspace must render the history panel");
  await act(() => press(byClass(history, "dsc-folder-row")[0]));
  await act(() => press(byClass(history, "dsc-folder-row")[0]));
  await act(() => press(byClass(history, "dsc-history-row")[0]));
  SkillHistoryPanel = capturedComponents.get("SkillHistoryPanel") || null;
  SkillDetailPage = capturedComponents.get("SkillDetailPage") || null;
  assert.equal(typeof SkillHistoryPanel, "function", "SkillHistoryPanel must be reachable");
  assert.equal(typeof SkillDetailPage, "function", "SkillDetailPage must be reachable");
  unmountRoot(root);
  mounted.length = 0;
  resetEnvironment();
});

beforeEach(() => {
  resetEnvironment();
});

afterEach(async () => {
  const rootsToCheck = mounted.splice(0);
  for (const root of rootsToCheck) unmountRoot(root);
  await flush();
  for (const root of rootsToCheck) {
    assert.deepEqual(root.errors, [], "render/effect/cleanup errors must not be swallowed");
  }
  assert.deepEqual(windowListeners.entries, [], "window listeners must be released on unmount");
  assert.deepEqual(documentListeners.entries, [], "document listeners must be released on unmount");
  assert.equal(T.moduleState().tailListeners, 0, "tail store listeners must be released on unmount");
  resetEnvironment();
});

// ===========================================================================
// 1. TemporarySkillsTail
// ===========================================================================

test("回合栏：首次渲染请求 turn-skills 并渲染技能药丸", async () => {
  const { connection, calls } = makeConnection({
    "turn-skills": () => turnSkillsResponse(),
  });
  const root = mount(createElement(TemporarySkillsTail, {
    connection,
    sessionId: "sess-1",
    turn: { turn: 3, status: "closed" },
    seq: 7,
    locale: "zh",
  }));
  await flush();

  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], {
    channel: TURN_SKILLS_CHANNEL,
    endpoint: "turn-skills",
    payload: { sessionId: "sess-1", turn: 3 },
  });

  const pillWrap = find(root.container, (node) => node.props["data-skill-pill"] === "c1");
  assert.ok(pillWrap, "技能药丸容器应出现");
  const pill = byClass(root.container, "dsc-tt-item")[0];
  assert.ok(pill, "技能药丸按钮应出现");
  assert.match(textOf(pill), /demo/);
  assert.equal(pill.props["aria-expanded"], "false");
});

test("回合栏：药丸聚焦打开菜单，Escape 关闭后焦点归还不会重新打开菜单", async () => {
  const { connection } = makeConnection({
    "turn-skills": () => turnSkillsResponse(),
  });
  const root = mount(createElement(TemporarySkillsTail, {
    connection,
    sessionId: "sess-1",
    turn: { turn: 3, status: "closed" },
    seq: 7,
    locale: "zh",
  }));
  await flush();

  const pill = byClass(root.container, "dsc-tt-item")[0];
  await act(() => pill.focus());

  const menu = byRole(root.container, "menu")[0];
  assert.ok(menu, "聚焦后应出现 role=menu");
  const items = menu.querySelectorAll('[role="menuitem"]');
  assert.equal(items.length, 2, "菜单应包含查看简介与切换模式两项");
  assert.equal(pill.props["aria-expanded"], "true");
  assert.equal(fakeDocument.activeElement, items[0], "键盘打开时应聚焦第一个可用菜单项");

  await act(() => dispatchWindow("keydown", { key: "Escape" }));

  assert.equal(byRole(root.container, "menu").length, 0, "Escape 后菜单必须关闭");
  assert.equal(fakeDocument.activeElement, pill, "焦点应归还给药丸");
  assert.equal(pill.props["aria-expanded"], "false");

  await delay(10);
  await flush();
  assert.equal(byRole(root.container, "menu").length, 0, "焦点归还不得让菜单重新打开");

  // The suppression flag is one-shot: a later focus must open the menu again.
  await act(() => pill.focus());
  assert.equal(byRole(root.container, "menu").length, 1, "抑制标记必须是单次的");
});

test("回合栏：set-skill-mode 失败在菜单内提示错误，Escape 关闭后错误消失", async () => {
  const { connection, calls } = makeConnection({
    "turn-skills": () => turnSkillsResponse({ settings: { longStayEnabled: true } }),
    "set-skill-mode": () => { throw new Error("rpc down"); },
  });
  const root = mount(createElement(TemporarySkillsTail, {
    connection,
    sessionId: "sess-1",
    turn: { turn: 3, status: "closed" },
    seq: 7,
    locale: "zh",
  }));
  await flush();

  const pill = byClass(root.container, "dsc-tt-item")[0];
  await act(() => pill.focus());
  const menu = byRole(root.container, "menu")[0];
  const toggle = menu.querySelectorAll('[role="menuitem"]')[1];
  assert.equal(toggle.disabled, false, "长驻留开启时切换项应可用");

  await act(() => press(toggle));

  const setCall = calls.find((entry) => entry.endpoint === "set-skill-mode");
  assert.deepEqual(setCall, {
    channel: TURN_SKILLS_CHANNEL,
    endpoint: "set-skill-mode",
    payload: { sessionId: "sess-1", candidateId: "c1", mode: "resident", turn: 3 },
  });

  const alerts = byRole(root.container, "alert");
  assert.equal(alerts.length, 1, "失败后菜单内应出现错误提示");
  assert.match(textOf(alerts[0]), /操作未生效/);
  assert.equal(byRole(root.container, "menu").length, 1, "失败后菜单应保持打开");

  await act(() => dispatchWindow("keydown", { key: "Escape" }));

  assert.equal(byRole(root.container, "menu").length, 0);
  assert.equal(byRole(root.container, "alert").length, 0, "关闭菜单后错误提示必须消失");
});

// ===========================================================================
// 2. SettingsSection
// ===========================================================================

test("设置页：打开探索模式出现未保存提示，保存写入 scope.set 并提示成功", async () => {
  const scope = makeScope(BASE_SETTINGS);
  const { connection } = makeConnection({});
  const root = mount(createElement(SettingsSection, { scope, locale: "zh", connection, showHistory: false }));
  await flush();

  assert.match(textOf(feedbackNode(root)), /已与宿主配置同步/);
  assert.equal(saveButton(root).props.disabled, true, "无更改时保存按钮应禁用");

  const toggle = findCheckbox(root, "dsc-exploratory-");
  assert.ok(toggle, "应找到探索模式开关");
  await act(() => toggle.props.onChange({ target: { checked: true } }));

  assert.match(textOf(feedbackNode(root)), /有未保存的更改/);
  assert.equal(saveButton(root).props.disabled, false, "有更改时保存按钮应可点");

  await act(() => press(saveButton(root)));

  assert.deepEqual(scope.calls, [["exploratoryMode", true]]);
  assert.match(textOf(feedbackNode(root)), /已保存/);
  assert.equal(saveButton(root).props.disabled, true, "保存成功后按钮恢复禁用");
});

test("设置页：scope.set 永不 settle 时按快照核对判定保存成功", async () => {
  const scope = makeScope(BASE_SETTINGS, { neverSettle: true });
  const { connection } = makeConnection({});
  const root = mount(createElement(SettingsSection, { scope, locale: "zh", connection, showHistory: false }));
  await flush();

  const toggle = findCheckbox(root, "dsc-exploratory-");
  await act(() => toggle.props.onChange({ target: { checked: true } }));
  await act(() => press(saveButton(root)));

  assert.match(textOf(feedbackNode(root)), /保存并重载中/);
  await waitFor(() => /已保存/.test(textOf(feedbackNode(root))), 2000);
  assert.match(textOf(feedbackNode(root)), /已保存/);
  assert.deepEqual(scope.calls, [["exploratoryMode", true]]);
  assert.equal(saveButton(root).props.disabled, true);
});

test("设置页：宿主 setter 永不 settle 时后续保存不再白等 2 秒", async () => {
  const scope = makeScope(BASE_SETTINGS, { neverSettle: true });
  const { connection } = makeConnection({});
  const root = mount(createElement(SettingsSection, { scope, locale: "zh", connection, showHistory: false }));
  await flush();

  await act(() => findCheckbox(root, "dsc-exploratory-").props.onChange({ target: { checked: true } }));
  await act(() => press(saveButton(root)));
  await waitFor(() => /已保存/.test(textOf(feedbackNode(root))), 2000);

  // A later, unrelated change must not inherit the first setter's wait: that
  // setter already had its own 900 ms budget and is marked as timed out.
  await act(() => findNumberInput(root, "dsc-min-stars-").props.onChange({ target: { value: "40" } }));
  const started = Date.now();
  await act(() => press(saveButton(root)));
  await waitFor(() => /已保存/.test(textOf(feedbackNode(root))), 2000);
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 1500, `second save must not wait for the timed-out setter (took ${elapsed} ms)`);
  assert.deepEqual(scope.calls.map(([field]) => field), ["exploratoryMode", "minStars"]);
});

test("设置页：某个字段写入抛错时提示部分生效并恢复保存按钮", async () => {
  const scope = makeScope(BASE_SETTINGS, { throwFor: "minStars" });
  const { connection } = makeConnection({});
  const root = mount(createElement(SettingsSection, { scope, locale: "zh", connection, showHistory: false }));
  await flush();

  await act(() => findNumberInput(root, "dsc-min-downloads-").props.onChange({ target: { value: "2000" } }));
  await act(() => findNumberInput(root, "dsc-min-stars-").props.onChange({ target: { value: "40" } }));
  await act(() => press(saveButton(root)));

  await waitFor(() => /部分设置已生效/.test(textOf(feedbackNode(root))), 2000);
  assert.match(textOf(feedbackNode(root)), /部分设置已生效/);
  assert.match(textOf(feedbackNode(root)), /推荐下载量/);
  assert.equal(saveButton(root).props.disabled, false, "部分失败后保存按钮必须恢复可用");
  assert.equal(scope.calls.filter(([field]) => field === "minDownloads").length, 1);
  assert.equal(scope.calls.filter(([field]) => field === "minStars").length, 4, "失败字段应按重试上限重试");
});

// ===========================================================================
// 3. SkillHistoryPanel
// ===========================================================================

test("历史面板：工作区 → 会话 → 记录三级文件夹与面包屑导航", async () => {
  const { connection, calls } = makeConnection({
    history: () => ({ ok: true, value: { items: historyItems(), settings: LIFECYCLE_SETTINGS } }),
  });
  const root = mount(createElement(SkillHistoryPanel, { connection, locale: "zh" }));
  await flush();

  assert.deepEqual(calls[0], { channel: TURN_SKILLS_CHANNEL, endpoint: "history", payload: {} });

  const history = byClass(root.container, "dsc-history")[0];
  assert.ok(history, "应渲染历史面板");
  let folders = byClass(history, "dsc-folder-row");
  assert.equal(folders.length, 2, "初始只渲染工作区文件夹");
  assert.equal(byClass(history, "dsc-history-row").length, 0);
  assert.deepEqual(folders.map((node) => textOf(node).includes("工作区一")), [true, false]);

  await act(() => press(folders[0]));
  folders = byClass(history, "dsc-folder-row");
  assert.equal(folders.length, 1, "进入工作区后应显示会话文件夹");
  assert.match(textOf(folders[0]), /会话一/);
  let crumbs = byClass(history, "dsc-history-crumb");
  assert.equal(crumbs.length, 2, "面包屑应包含根与工作区");
  assert.match(textOf(crumbs[0]), /全部工作区/);

  await act(() => press(folders[0]));
  const rows = byClass(history, "dsc-history-row");
  assert.equal(rows.length, 1, "进入会话后应显示技能记录行");
  assert.match(textOf(rows[0]), /alpha/);
  assert.equal(byClass(history, "dsc-history-crumb").length, 3);

  await act(() => press(byClass(history, "dsc-history-crumb")[0]));
  assert.equal(byClass(history, "dsc-folder-row").length, 2, "点击面包屑根应回到工作区列表");
  assert.equal(byClass(history, "dsc-history-row").length, 0);
  crumbs = byClass(history, "dsc-history-crumb");
  assert.equal(crumbs.length, 1);
});

test("历史面板：搜索按会话标题过滤并显示上下文，清空后回到原层级", async () => {
  const { connection } = makeConnection({
    history: () => ({ ok: true, value: { items: historyItems(), settings: LIFECYCLE_SETTINGS } }),
  });
  const root = mount(createElement(SkillHistoryPanel, { connection, locale: "zh" }));
  await flush();

  const history = byClass(root.container, "dsc-history")[0];
  await act(() => press(byClass(history, "dsc-folder-row")[0]));
  await act(() => press(byClass(history, "dsc-folder-row")[0]));
  assert.match(textOf(byClass(history, "dsc-history-row")[0]), /alpha/);

  const search = byClass(history, "dsc-history-search")[0];
  await act(() => search.props.onChange({ target: { value: "会话二" } }));

  const rows = byClass(history, "dsc-history-row");
  assert.equal(rows.length, 1, "只应显示匹配的记录");
  assert.match(textOf(rows[0]), /beta/);
  assert.equal(textOf(rows[0]).includes("alpha"), false);
  const context = byClass(rows[0], "dsc-history-context")[0];
  assert.ok(context, "搜索结果应带工作区 / 会话上下文");
  assert.match(textOf(context), /工作区二 \/ 会话二/);

  await act(() => search.props.onChange({ target: { value: "" } }));
  const restored = byClass(history, "dsc-history-row");
  assert.equal(restored.length, 1, "清空后回到原会话层级");
  assert.match(textOf(restored[0]), /alpha/);
  assert.equal(byClass(history, "dsc-history-crumb").length, 3);
});

test("历史面板：刷新失败保留列表且刷新按钮在请求中禁用", async () => {
  let pending = null;
  const { connection } = makeConnection({
    history: () => {
      if (pending) return pending.promise;
      return { ok: true, value: { items: historyItems(), settings: LIFECYCLE_SETTINGS } };
    },
  });
  const root = mount(createElement(SkillHistoryPanel, { connection, locale: "zh" }));
  await flush();

  const history = byClass(root.container, "dsc-history")[0];
  assert.equal(byClass(history, "dsc-folder-row").length, 2);
  const refresh = find(history, (node) => node.tagName === "button" && textOf(node).includes("刷新历史"));
  assert.ok(refresh, "应找到刷新按钮");
  assert.equal(refresh.props.disabled, false);

  pending = deferred();
  await act(() => press(refresh));

  const refreshing = find(history, (node) => node.tagName === "button" && textOf(node).includes("刷新中"));
  assert.ok(refreshing, "请求进行中按钮文案应切换");
  assert.equal(refreshing.props.disabled, true, "请求进行中刷新按钮必须禁用");

  pending.reject(new Error("history rpc failed"));
  await flush();

  assert.equal(byClass(history, "dsc-folder-row").length, 2, "失败后列表必须保留");
  assert.equal(byRole(history, "alert").length, 0, "已有数据时不得显示错误页");
  const after = find(history, (node) => node.tagName === "button" && textOf(node).includes("刷新历史"));
  assert.equal(after.props.disabled, false, "请求结束后按钮恢复可用");
});

// ===========================================================================
// 4. SkillDetailPage
// ===========================================================================

test("详情页：skill-info 成功后显示名称，记录不存在时清空卡片", async () => {
  let gone = false;
  const skill = {
    candidate_id: "c1",
    session_id: "s1",
    name: "演示技能",
    description: "用于渲染测试的临时技能",
    status: "active",
    mode: "single",
    target: "clawhub:owner/demo",
    source_url: "https://example.com/demo",
    activated_at: "2026-01-01T00:00:00.000Z",
    last_used_at: "2026-01-01T00:05:00.000Z",
  };
  const { connection, calls } = makeConnection({
    "skill-info": () => (gone
      ? { ok: false, error: { message: "temporary skill metadata is no longer available" } }
      : { ok: true, value: { skill, settings: LIFECYCLE_SETTINGS } }),
  });
  let backCalls = 0;
  const root = mount(createElement(SkillDetailPage, {
    detail: { candidateId: "c1", sessionId: "s1" },
    connection,
    locale: "zh",
    onBack: () => { backCalls += 1; },
  }));
  await flush();

  assert.deepEqual(calls[0], {
    channel: TURN_SKILLS_CHANNEL,
    endpoint: "skill-info",
    payload: { candidateId: "c1", sessionId: "s1" },
  });
  const card = find(root.container, (node) => node.props["data-candidate-id"] === "c1");
  assert.ok(card, "成功时应渲染详情卡片");
  assert.match(textOf(byClass(root.container, "dsc-detail-title")[0]), /演示技能/);

  gone = true;
  T.bumpTailRevision();
  await flush();

  assert.equal(find(root.container, (node) => node.props["data-candidate-id"] === "c1"), null, "记录不存在时必须清空卡片");
  assert.equal(textOf(root.container).includes("演示技能"), false, "不得继续显示旧卡片内容");
  const alert = byRole(root.container, "alert")[0];
  assert.ok(alert, "应显示错误提示");
  assert.match(textOf(alert), /记录已不存在/);
  assert.equal(backCalls, 0);
});

// ===========================================================================
// 5. HelpTitle
// ===========================================================================

test("标题提示：悬停在帮助层显示浮层，移出 200ms 后消失", async () => {
  const { connection } = makeConnection({});
  const root = mount(createElement(SettingsSection, {
    scope: makeScope(BASE_SETTINGS),
    locale: "zh",
    connection,
    showHistory: false,
  }));
  await flush();

  const helpLayer = byClass(root.container, "dsc-help-layer")[0];
  assert.ok(helpLayer, "设置页应提供帮助层");
  const trigger = byClass(root.container, "dsc-help-title")
    .find((node) => textOf(node).includes("推荐准入条件"));
  assert.ok(trigger, "应找到主标题触发器");

  await act(() => trigger.props.onMouseEnter(makeDomEvent("mouseenter", trigger)));

  const portalEntry = portals.find((entry) => entry.target === helpLayer);
  assert.ok(portalEntry, "浮层应通过 portal 挂到帮助层");
  const tooltip = helpLayer.children.find((node) => node.props.role === "tooltip");
  assert.ok(tooltip, "帮助层内应出现 role=tooltip 浮层");
  assert.match(textOf(tooltip), /决定市场候选何时有资格进入隔离审计/);

  await act(() => trigger.props.onMouseLeave(makeDomEvent("mouseleave", trigger)));
  await delay(200);
  await flush();

  assert.equal(helpLayer.children.length, 0, "移出后浮层必须消失");
  assert.equal(byRole(root.container, "tooltip").length, 0);
});

// ===========================================================================
// 6. LongStayConfirmDialog
// ===========================================================================

test("长驻留确认弹窗：Escape 取消保持关闭，确认后开关变为开启", async () => {
  const { connection } = makeConnection({});
  const root = mount(createElement(SettingsSection, {
    scope: makeScope(BASE_SETTINGS),
    locale: "zh",
    connection,
    showHistory: false,
  }));
  await flush();

  const toggle = findCheckbox(root, "dsc-long-stay-");
  assert.ok(toggle, "应找到长驻留开关");
  assert.equal(toggle.props.checked, false);

  await act(() => toggle.props.onChange({ target: { checked: true } }));
  assert.equal(byRole(root.container, "dialog").length, 1, "开启开关应弹出确认框");
  const portaled = fakeDocument.body.children.find((node) => node.querySelector('[role="dialog"]'));
  assert.ok(portaled, "弹窗应通过 portal 挂到 document.body");
  assert.equal(toggle.props.checked, false, "确认前草稿不得改变");

  await act(() => dispatchWindow("keydown", { key: "Escape" }));
  assert.equal(byRole(root.container, "dialog").length, 0, "Escape 应关闭弹窗");
  assert.equal(toggle.props.checked, false, "取消后开关仍为关闭");

  await act(() => toggle.props.onChange({ target: { checked: true } }));
  const dialog = byRole(root.container, "dialog")[0];
  assert.ok(dialog, "再次开启应重新弹出确认框");
  const confirm = byClass(dialog, "dsc-modal-confirm")[0];
  assert.ok(confirm, "应找到确认按钮");

  await act(() => press(confirm));

  assert.equal(byRole(root.container, "dialog").length, 0, "确认后弹窗关闭");
  const enabledToggle = findCheckbox(root, "dsc-long-stay-");
  assert.equal(enabledToggle.props.checked, true, "确认后草稿开关应为开启");
  const state = find(root.container, (node) => node.props.className === "dsc-switch-state"
    && textOf(node) === "已开启");
  assert.ok(state, "应显示已开启状态");
  assert.match(textOf(feedbackNode(root)), /有未保存的更改/);
});
