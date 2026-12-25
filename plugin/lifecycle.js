import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";

export const TURN_SKILLS_FILE = "turn-skills.json";
export const MAX_TURNS_PER_SESSION = 120;
export const MAX_ACTIVITY_SESSIONS = 80;
export const MAX_DESCRIPTION_CHARS = 500;
export const MAX_URL_CHARS = 500;
export const SAFE_CANDIDATE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
export const SAFE_SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;

export const LIFECYCLE_DEFAULTS = Object.freeze({
  longStayEnabled: false,
  tempTtlMinutes: 5,
  longStayTtlMinutes: 1440,
});

const CLEANUP_REASONS = new Set(["manual", "session-deleted", "ttl-expired", "reconciled", "external-cleanup"]);

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function cleanText(value, max) {
  return typeof value === "string" ? value.replace(/[\u0000-\u001F\u007F]/g, " ").trim().slice(0, max) : "";
}

function iso(nowMs) {
  const value = typeof nowMs === "number" && Number.isFinite(nowMs) ? nowMs : Date.now();
  return new Date(value).toISOString();
}

export function parseTimestamp(value) {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function httpUrl(value) {
  const raw = cleanText(value, MAX_URL_CHARS);
  if (!raw) return "";
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}

export function deriveSourceUrl(target, report = undefined) {
  const direct = httpUrl(report?.skill?.url) || httpUrl(report?.skill?.skills_sh_url) || httpUrl(report?.repository_signals?.repo_url);
  if (direct) return direct;
  const raw = typeof target === "string" ? target : "";
  let match = /^clawhub:([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:@|$)/.exec(raw);
  if (match) return `https://clawhub.ai/${match[1]}/skills/${match[2]}`;
  match = /^skills\.sh:([^\s]+)$/.exec(raw);
  if (match) return `https://skills.sh/${match[1]}`;
  match = /^skillpie:([^\s]+)$/.exec(raw);
  if (match) return `https://skillpie.cn/${match[1]}`;
  match = /^github:([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/.exec(raw);
  if (match) return `https://github.com/${match[1]}/${match[2]}`;
  return httpUrl(report?.skill?.repository && `https://github.com/${report.skill.repository}`);
}

export function normalizeTurnActivity(raw) {
  const sessions = Object.create(null);
  const source = isPlainObject(raw?.sessions) ? raw.sessions : null;
  if (!source) return { version: 2, sessions };
  for (const [sessionId, entry] of Object.entries(source)) {
    if (!SAFE_SESSION_ID.test(sessionId) || !isPlainObject(entry) || !isPlainObject(entry.turns)) continue;
    const turns = Object.create(null);
    for (const [turnKey, rows] of Object.entries(entry.turns)) {
      const turn = Number(turnKey);
      if (!Number.isInteger(turn) || turn < 1 || !Array.isArray(rows)) continue;
      const skills = [];
      const seen = new Set();
      for (const row of rows) {
        if (!isPlainObject(row) || typeof row.candidate_id !== "string" || !SAFE_CANDIDATE_ID.test(row.candidate_id) || seen.has(row.candidate_id)) continue;
        seen.add(row.candidate_id);
        const cleanedName = cleanText(row.name, 120).replace(/ +/g, " ");
        const mode = row.mode === "resident" || row.long_stay === true ? "resident" : "single";
        const activatedAt = cleanText(row.activated_at, 64);
        const lastUsed = cleanText(row.last_used_at, 64) || activatedAt;
        let residentFromTurn;
        if (mode === "resident") {
          const candidateTurn = Number(row.resident_from_turn);
          residentFromTurn = Number.isInteger(candidateTurn) && candidateTurn >= 1 ? candidateTurn : turn;
        }
        const normalized = {
          candidate_id: row.candidate_id,
          name: cleanedName || row.candidate_id,
          target: cleanText(row.target, 400),
          description: cleanText(row.description, MAX_DESCRIPTION_CHARS),
          source_url: httpUrl(row.source_url),
          activated_at: activatedAt,
          last_used_at: lastUsed,
          status: row.status === "active" ? "active" : "cleaned",
          mode,
        };
        if (residentFromTurn !== undefined) normalized.resident_from_turn = residentFromTurn;
        if (normalized.status === "cleaned") {
          if (CLEANUP_REASONS.has(row.cleanup_reason)) normalized.cleanup_reason = row.cleanup_reason;
          const cleanedAt = cleanText(row.cleaned_at, 64);
          if (cleanedAt) normalized.cleaned_at = cleanedAt;
        }
        skills.push(normalized);
      }
      if (skills.length > 0) turns[String(turn)] = skills;
    }
    if (Object.keys(turns).length > 0) sessions[sessionId] = { turns };
  }
  return { version: 2, sessions };
}

export function activityFile(root) {
  return join(root, TURN_SKILLS_FILE);
}

export function quarantineRootFor(root) {
  return join(root, "quarantine");
}

const MAX_ACTIVITY_FILE_BYTES = 32 * 1024 * 1024;

function emptyTurnActivity() {
  return { version: 2, sessions: Object.create(null) };
}

// A ledger that cannot be read or parsed is preserved on disk under a
// timestamped name so the original evidence survives; callers still receive an
// empty ledger and keep their existing behaviour.
function quarantineCorruptActivity(file) {
  try {
    if (existsSync(file)) renameSync(file, `${file}.corrupt-${Date.now()}`);
  } catch {
    // A rename can fail while the file is locked; a copy still preserves the
    // original evidence even when the path itself cannot be moved away.
    try {
      if (existsSync(file)) copyFileSync(file, `${file}.corrupt-${Date.now()}`);
    } catch {}
  }
  return emptyTurnActivity();
}

/**
 * Same as loadTurnActivity, but also reports whether the ledger on disk was
 * unreadable and had to be quarantined. Callers that must not act on a ledger
 * they could not read (busy-session pruning, cleanup planning) check `corrupt`.
 */
export function loadTurnActivityState(root) {
  const file = activityFile(root);
  let stat;
  try {
    stat = statSync(file);
  } catch {
    // Missing file, or a transient/permission error: nothing to preserve.
    return { data: emptyTurnActivity(), corrupt: false };
  }
  if (!stat.isFile() || stat.size > MAX_ACTIVITY_FILE_BYTES) return { data: quarantineCorruptActivity(file), corrupt: true };
  let raw;
  try {
    raw = readFileSync(file, "utf8");
  } catch {
    // A read failure is not proof of corruption; never rename the ledger here.
    return { data: emptyTurnActivity(), corrupt: false };
  }
  try {
    return { data: normalizeTurnActivity(JSON.parse(raw)), corrupt: false };
  } catch {
    return { data: quarantineCorruptActivity(file), corrupt: true };
  }
}

export function loadTurnActivity(root) {
  return loadTurnActivityState(root).data;
}

function hasActive(rows) {
  return rows.some((row) => row.status === "active");
}

export function pruneTurnActivity(data) {
  for (const entry of Object.values(data.sessions)) {
    const keys = Object.keys(entry.turns).map(Number).filter(Number.isInteger).sort((a, b) => b - a);
    const keep = new Set(keys.filter((turn) => hasActive(entry.turns[String(turn)])));
    let cleanedBudget = Math.max(0, MAX_TURNS_PER_SESSION - keep.size);
    for (const turn of keys) {
      if (keep.has(turn)) continue;
      if (cleanedBudget <= 0) break;
      keep.add(turn);
      cleanedBudget -= 1;
    }
    for (const turn of keys) if (!keep.has(turn)) delete entry.turns[String(turn)];
  }
  const sessionKeys = Object.keys(data.sessions);
  const activeSessions = new Set(sessionKeys.filter((sessionId) => {
    const entry = data.sessions[sessionId];
    return Object.values(entry.turns).some((rows) => hasActive(rows));
  }));
  let excess = sessionKeys.length - MAX_ACTIVITY_SESSIONS;
  for (const sessionId of sessionKeys) {
    if (excess <= 0) break;
    if (activeSessions.has(sessionId)) continue;
    delete data.sessions[sessionId];
    excess -= 1;
  }
  return data;
}

export function saveTurnActivity(root, data) {
  const file = activityFile(root);
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(pruneTurnActivity(normalizeTurnActivity(data)))}\n`, { encoding: "utf8", mode: 0o600 });
  renameSync(temp, file);
}

function activationMatches(quarantineRoot, row) {
  try {
    const activation = JSON.parse(readFileSync(join(quarantineRoot, row.candidate_id, "activation.json"), "utf8"));
    return isPlainObject(activation)
      && activation.status === "active_temp"
      && typeof activation.activated_at === "string"
      && activation.activated_at === row.activated_at;
  } catch {
    return false;
  }
}

export function reconcileTurnActivity(data, quarantineRoot) {
  reconcileTurnActivityChanged(data, quarantineRoot);
  return data;
}

/**
 * Same reconciliation as reconcileTurnActivity, but reports whether any row
 * was actually rewritten so callers can skip a redundant full save.
 */
export function reconcileTurnActivityChanged(data, quarantineRoot) {
  if (!existsSync(quarantineRoot)) return false;
  let changed = false;
  for (const entry of Object.values(data.sessions)) {
    for (const rows of Object.values(entry.turns)) {
      for (const row of rows) {
        if (row.status !== "active") continue;
        if (!activationMatches(quarantineRoot, row)) {
          row.status = "cleaned";
          row.cleaned_at = row.cleaned_at || new Date().toISOString();
          row.cleanup_reason = "reconciled";
          changed = true;
        }
      }
    }
  }
  return changed;
}

export function readTurnSkillsFrom(data, sessionId, requestedTurn = undefined) {
  if (typeof sessionId !== "string" || !SAFE_SESSION_ID.test(sessionId)) return [];
  const entry = Object.hasOwn(data.sessions, sessionId) ? data.sessions[sessionId] : undefined;
  if (!isPlainObject(entry) || !isPlainObject(entry.turns)) return [];
  const turns = new Map();
  const residents = new Map();
  const orderedTurns = Object.entries(entry.turns)
    .map(([key, rows]) => ({ turn: Number(key), rows }))
    .filter((item) => Number.isInteger(item.turn))
    .sort((a, b) => a.turn - b.turn);
  for (const { turn, rows } of orderedTurns) {
    turns.set(turn, rows.map((row) => ({ ...row })));
    for (const row of rows) {
      if (row.mode === "resident") {
        const previous = residents.get(row.candidate_id);
        if (!previous || turn >= previous.turn) residents.set(row.candidate_id, { turn, row });
      }
    }
  }
  const wanted = Number.isInteger(requestedTurn) && requestedTurn >= 1 ? requestedTurn : undefined;
  if (wanted !== undefined) {
    const list = turns.get(wanted) ?? [];
    const present = new Set(list.map((row) => row.candidate_id));
    for (const { turn: fromTurn, row } of Array.from(residents.values()).sort((a, b) => a.turn - b.turn)) {
      if (row.status !== "active") continue;
      const residentFrom = row.resident_from_turn ?? fromTurn;
      if (residentFrom > wanted || present.has(row.candidate_id)) continue;
      list.push({ ...row });
      present.add(row.candidate_id);
    }
    if (list.length > 0) turns.set(wanted, list);
  }
  return Array.from(turns.entries()).sort((a, b) => a[0] - b[0]).map(([turn, skills]) => ({ turn, skills }));
}

export function recordActivationInActivity(data, sessionId, turn, input, output, extras = {}) {
  if (!isPlainObject(output) || output.status !== "active_temp" || typeof output.candidate_id !== "string" || !SAFE_CANDIDATE_ID.test(output.candidate_id)) return null;
  const nowMs = typeof extras.nowMs === "number" && Number.isFinite(extras.nowMs) ? extras.nowMs : Date.now();
  const entry = Object.hasOwn(data.sessions, sessionId) ? data.sessions[sessionId] : (data.sessions[sessionId] = { turns: Object.create(null) });
  const list = entry.turns[String(turn)] ?? (entry.turns[String(turn)] = []);
  const longStay = input?.long_stay === true || output.long_stay === true;
  const row = {
    candidate_id: output.candidate_id,
    name: cleanText(output.skill_name, 120).replace(/ +/g, " ") || output.candidate_id,
    target: cleanText(output.target, 400),
    description: cleanText(output.description || extras?.description, MAX_DESCRIPTION_CHARS),
    source_url: httpUrl(output.source_url || extras?.source_url),
    activated_at: cleanText(output.activated_at, 64) || iso(nowMs),
    last_used_at: iso(nowMs),
    status: "active",
    mode: longStay ? "resident" : "single",
  };
  if (longStay) row.resident_from_turn = turn;
  const existing = list.findIndex((item) => item.candidate_id === row.candidate_id);
  if (existing >= 0) list[existing] = row;
  else list.push(row);
  return row;
}

export function touchSessionRows(data, sessionId, nowMs = Date.now()) {
  let changed = false;
  if (!Object.hasOwn(data.sessions, sessionId)) return false;
  const stamp = iso(nowMs);
  for (const rows of Object.values(data.sessions[sessionId].turns)) {
    for (const row of rows) {
      if (row.status === "active" && row.last_used_at !== stamp) {
        row.last_used_at = stamp;
        changed = true;
      }
    }
  }
  return changed;
}

function markRowsCleaned(rows, reason, nowMs) {
  let changed = false;
  const stamp = iso(nowMs);
  for (const row of rows) {
    if (row.status !== "active") continue;
    row.status = "cleaned";
    row.cleanup_reason = reason;
    row.cleaned_at = stamp;
    changed = true;
  }
  return changed;
}

export function markCandidateCleaned(data, candidateId, reason = "manual", nowMs = Date.now()) {
  const rows = [];
  for (const entry of Object.values(data.sessions)) {
    for (const list of Object.values(entry.turns)) {
      for (const row of list) if (row.candidate_id === candidateId) rows.push(row);
    }
  }
  return markRowsCleaned(rows, reason, nowMs);
}

export function markAllCleaned(data, reason = "manual", nowMs = Date.now()) {
  const rows = [];
  for (const entry of Object.values(data.sessions)) {
    for (const list of Object.values(entry.turns)) rows.push(...list);
  }
  return markRowsCleaned(rows, reason, nowMs);
}

/**
 * Session-scoped cleanup marking: only the rows owned by sessionId are marked,
 * so a manual cleanup can never retire another session's active reference.
 */
export function markSessionCandidateCleaned(data, sessionId, candidateId, reason = "manual", nowMs = Date.now()) {
  if (typeof sessionId !== "string" || !Object.hasOwn(data.sessions, sessionId)) return false;
  const rows = [];
  for (const list of Object.values(data.sessions[sessionId].turns)) {
    for (const row of list) if (row.candidate_id === candidateId) rows.push(row);
  }
  return markRowsCleaned(rows, reason, nowMs);
}

export function markSessionAllCleaned(data, sessionId, reason = "manual", nowMs = Date.now()) {
  if (typeof sessionId !== "string" || !Object.hasOwn(data.sessions, sessionId)) return false;
  const rows = [];
  for (const list of Object.values(data.sessions[sessionId].turns)) rows.push(...list);
  return markRowsCleaned(rows, reason, nowMs);
}

function allRowsForCandidate(data, candidateId) {
  const rows = [];
  for (const entry of Object.values(data.sessions)) {
    for (const list of Object.values(entry.turns)) {
      for (const row of list) if (row.candidate_id === candidateId) rows.push(row);
    }
  }
  return rows;
}

function hasActiveReference(data, candidateId) {
  return allRowsForCandidate(data, candidateId).some((row) => row.status === "active");
}

export function removeCandidateQuarantine(data, candidateId, quarantineRoot) {
  if (typeof candidateId !== "string" || !SAFE_CANDIDATE_ID.test(candidateId)) return { deleted: false, reason: "invalid-id" };
  const root = resolve(quarantineRoot);
  const dir = resolve(root, candidateId);
  if (!dir.startsWith(root + sep)) return { deleted: false, reason: "unsafe-path" };
  if (!existsSync(dir)) return { deleted: false, gone: true };
  try {
    const stat = lstatSync(dir);
    if (stat.isSymbolicLink() || !stat.isDirectory()) return { deleted: false, reason: "unsafe-entry" };
  } catch {
    return { deleted: false, reason: "stat-failed" };
  }
  if (hasActiveReference(data, candidateId)) return { deleted: false, reason: "referenced" };
  let activation;
  try {
    activation = JSON.parse(readFileSync(join(dir, "activation.json"), "utf8"));
  } catch {
    return { deleted: false, reason: "activation-unreadable" };
  }
  if (!isPlainObject(activation) || activation.status !== "active_temp" || typeof activation.activated_at !== "string") {
    return { deleted: false, reason: "activation-unrecognized" };
  }
  if (!allRowsForCandidate(data, candidateId).some((row) => row.activated_at === activation.activated_at)) {
    return { deleted: false, reason: "activation-unowned" };
  }
  try {
    rmSync(dir, { recursive: true, force: true });
    return { deleted: true };
  } catch {
    return { deleted: false, reason: "remove-failed" };
  }
}

/**
 * Mark target rows cleaned and remove quarantine copies only when no active row
 * in any session still references the candidate. Unsafe or failed deletions keep
 * the target rows active so a later sweep can retry without losing ownership.
 */
export function applyCleanup(data, targets, reason, nowMs, quarantineRoot) {
  const candidates = new Set();
  for (const row of targets) {
    if (row && row.status === "active") candidates.add(row.candidate_id);
  }
  if (candidates.size === 0) return { changed: false, removed: [], kept: [] };
  const snapshots = new Map();
  for (const candidateId of candidates) {
    snapshots.set(candidateId, allRowsForCandidate(data, candidateId)
      .filter((row) => targets.includes(row) && row.status === "active")
      .map((row) => ({ row, status: row.status, cleanup_reason: row.cleanup_reason, cleaned_at: row.cleaned_at })));
  }
  markRowsCleaned(targets.filter((row) => candidates.has(row?.candidate_id)), reason, nowMs);
  const removed = [];
  const kept = [];
  let changed = false;
  for (const candidateId of candidates) {
    const outcome = removeCandidateQuarantine(data, candidateId, quarantineRoot);
    if (outcome.reason === "referenced" || outcome.deleted || outcome.gone) {
      changed = true;
      if (outcome.deleted || outcome.gone) removed.push(candidateId);
      continue;
    }
    kept.push({ candidateId, reason: outcome.reason || "protected" });
    for (const snapshot of snapshots.get(candidateId) || []) {
      snapshot.row.status = snapshot.status;
      if (snapshot.cleanup_reason === undefined) delete snapshot.row.cleanup_reason;
      else snapshot.row.cleanup_reason = snapshot.cleanup_reason;
      if (snapshot.cleaned_at === undefined) delete snapshot.row.cleaned_at;
      else snapshot.row.cleaned_at = snapshot.cleaned_at;
    }
  }
  return { changed, removed, kept };
}

export function collectSessionActiveRows(data, sessionId) {
  if (!Object.hasOwn(data.sessions, sessionId)) return [];
  const rows = [];
  for (const list of Object.values(data.sessions[sessionId].turns)) {
    for (const row of list) if (row.status === "active") rows.push(row);
  }
  return rows;
}

export function cleanupSessionInActivity(data, sessionId, nowMs, quarantineRoot) {
  const active = collectSessionActiveRows(data, sessionId);
  if (active.length === 0) return { changed: false, removed: [], kept: [] };
  return applyCleanup(data, active, "session-deleted", nowMs, quarantineRoot);
}

export function ttlMinutesForRow(row, settings) {
  const ttl = settings && Number.isFinite(settings.tempTtlMinutes) ? settings.tempTtlMinutes : LIFECYCLE_DEFAULTS.tempTtlMinutes;
  const longTtl = settings && Number.isFinite(settings.longStayTtlMinutes) ? settings.longStayTtlMinutes : LIFECYCLE_DEFAULTS.longStayTtlMinutes;
  const resident = row.mode === "resident" && settings?.longStayEnabled === true;
  return resident ? longTtl : ttl;
}

export function expireActivityRows(data, { nowMs = Date.now(), settings = LIFECYCLE_DEFAULTS, busySessions = [], quarantineRoot }) {
  const busy = new Set(Array.isArray(busySessions) ? busySessions : []);
  const targets = [];
  for (const [sessionId, entry] of Object.entries(data.sessions)) {
    if (busy.has(sessionId)) continue;
    for (const rows of Object.values(entry.turns)) {
      for (const row of rows) {
        if (row.status !== "active") continue;
        const last = parseTimestamp(row.last_used_at) ?? parseTimestamp(row.activated_at);
        if (last === undefined) continue; // Missing clocks never expire a row: fail safe against collateral cleanup.
        const ttlMs = ttlMinutesForRow(row, settings) * 60_000;
        if (!Number.isFinite(ttlMs) || ttlMs <= 0) continue;
        if (nowMs - last >= ttlMs) targets.push(row);
      }
    }
  }
  if (targets.length === 0) return { changed: false, removed: [], kept: [], expired: 0 };
  const result = applyCleanup(data, targets, "ttl-expired", nowMs, quarantineRoot);
  const expired = Array.isArray(result.removed)
    ? result.removed.length
    : Math.max(0, targets.length - (Array.isArray(result.kept) ? result.kept.length : 0));
  return { ...result, expired };
}

export function setModeInActivity(data, { sessionId, candidateId, mode, settings, nowMs = Date.now() }) {
  if (!SAFE_SESSION_ID.test(String(sessionId || ""))) return { ok: false, error: "invalid-session" };
  if (!SAFE_CANDIDATE_ID.test(String(candidateId || ""))) return { ok: false, error: "invalid-candidate" };
  if (mode !== "single" && mode !== "resident") return { ok: false, error: "invalid-mode" };
  if (mode === "resident" && settings?.longStayEnabled !== true) return { ok: false, error: "long-stay-disabled" };
  if (!Object.hasOwn(data.sessions, sessionId)) return { ok: false, error: "not-active" };
  const updated = [];
  for (const [turnKey, rows] of Object.entries(data.sessions[sessionId].turns)) {
    for (const row of rows) {
      if (row.candidate_id !== candidateId || row.status !== "active") continue;
      row.mode = mode;
      row.last_used_at = iso(nowMs);
      if (mode === "resident") {
        const activationTurn = Number(turnKey);
        row.resident_from_turn = Number.isInteger(row.resident_from_turn) && row.resident_from_turn >= 1
          ? row.resident_from_turn
          : (Number.isInteger(activationTurn) ? activationTurn : 1);
      } else {
        delete row.resident_from_turn;
      }
      updated.push({ ...row });
    }
  }
  if (updated.length === 0) return { ok: false, error: "not-active" };
  return { ok: true, rows: updated };
}

export function findRowsForCandidate(data, candidateId, sessionId = undefined) {
  const found = [];
  for (const [sid, entry] of Object.entries(data.sessions)) {
    if (sessionId && sid !== sessionId) continue;
    for (const [turnKey, rows] of Object.entries(entry.turns)) {
      for (const row of rows) {
        if (row.candidate_id === candidateId) found.push({ sessionId: sid, turn: Number(turnKey), row: { ...row } });
      }
    }
  }
  return found;
}

export function listSkillHistory(data, limit = 200) {
  const items = [];
  for (const [sessionId, entry] of Object.entries(data.sessions)) {
    for (const [turnKey, rows] of Object.entries(entry.turns)) {
      for (const row of rows) {
        items.push({ ...row, session_id: sessionId, turn: Number(turnKey) });
      }
    }
  }
  items.sort((a, b) => (parseTimestamp(b.activated_at) ?? 0) - (parseTimestamp(a.activated_at) ?? 0));
  return items.slice(0, limit);
}

export function readReportMetadata(root, candidateId) {
  if (!SAFE_CANDIDATE_ID.test(String(candidateId || ""))) return {};
  const file = join(quarantineRootFor(root), candidateId, "report.json");
  try {
    const report = JSON.parse(readFileSync(file, "utf8"));
    if (!isPlainObject(report) || report.candidate_id !== candidateId) return {};
    const skill = isPlainObject(report.skill) ? report.skill : {};
    const description = cleanText(skill.description || skill.registry_description || skill.registry_summary, MAX_DESCRIPTION_CHARS);
    return {
      description,
      source_url: deriveSourceUrl(report.target, report),
      name: cleanText(skill.name, 120),
      target: cleanText(report.target, 400),
      source: cleanText(report.source, 40),
      version: cleanText(skill.version, 80),
      owner: cleanText(skill.owner || skill.registry_source, 120),
      license: cleanText(skill.license, 80),
      fetched_at: cleanText(report.fetched_at, 64),
      audit_verdict: cleanText(report.audit?.verdict, 20),
    };
  } catch {
    return {};
  }
}

export function updateActivationMetadata(root, candidateId, patch) {
  if (!SAFE_CANDIDATE_ID.test(String(candidateId || ""))) return false;
  const file = join(quarantineRootFor(root), candidateId, "activation.json");
  try {
    const activation = JSON.parse(readFileSync(file, "utf8"));
    if (!isPlainObject(activation) || activation.status !== "active_temp") return false;
    Object.assign(activation, patch);
    const temp = `${file}.${process.pid}.tmp`;
    writeFileSync(temp, `${JSON.stringify(activation, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    renameSync(temp, file);
    return true;
  } catch {
    return false;
  }
}
