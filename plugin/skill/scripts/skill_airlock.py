#!/usr/bin/env python3
"""Local-first skill airlock for DeepSeek Harness.

Discovers installed skills, searches public skill marketplaces, stages third-party
skills outside every agent skill root, statically audits them, and requires an
explicit manual-review attestation before a temporary single-task activation.

This tool never installs a marketplace skill into a skill root and never executes
downloaded code. Standard library only.
"""

from __future__ import annotations

import argparse
import datetime as _dt
import hashlib
import io
import json
import math
import os
import queue
import re
import secrets
import shutil
import sys
import threading
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path
from typing import Any, Iterable


VERSION = "1.7.0"
SCHEMA_VERSION = 1
USER_AGENT = f"skill-airlock/{VERSION} (local skill safety helper)"
DEFAULT_TIMEOUT = 25

MAX_ARCHIVE_BYTES = 50 * 1024 * 1024
MAX_TOTAL_BYTES = 25 * 1024 * 1024
MAX_SINGLE_FILE = 8 * 1024 * 1024
MAX_FILES = 800
MAX_PATH_CHARS = 220

DEFAULT_THRESHOLDS: dict[str, int] = {
    "min_downloads": 1000,
    "min_endorsements": 20,
}

CLAWHUB_BASE = "https://clawhub.ai"
SKILLS_SH_BASE = "https://skills.sh"
SKILLPIE_BASE = "https://skillpie.cn"
GITHUB_API = "https://api.github.com"
CODELOAD = "https://codeload.github.com"

# Every outbound request is pinned to one of these host sets (including the
# "www." variants that marketplaces redirect to).
CLAWHUB_HOSTS = {"clawhub.ai", "www.clawhub.ai"}
SKILLS_SH_HOSTS = {"skills.sh", "www.skills.sh"}
SKILLPIE_HOSTS = {"skillpie.cn", "www.skillpie.cn"}
GITHUB_API_HOSTS = {"api.github.com"}
CODELOAD_HOSTS = {"codeload.github.com"}

# Search fans out to every marketplace concurrently, bounded by one overall
# deadline plus a per-source timeout.
SEARCH_DEADLINE_SECONDS = 90.0
SEARCH_SOURCE_TIMEOUT_SECONDS = 45.0


class AirlockError(Exception):
    """Expected, user-presentable airlock error."""


class HttpError(AirlockError):
    pass


class ArchiveRejected(AirlockError):
    pass


class GateError(AirlockError):
    pass


def utc_now() -> str:
    return _dt.datetime.now(_dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def iso_from_ms(value: Any) -> str | None:
    try:
        if value is None:
            return None
        return _dt.datetime.fromtimestamp(int(value) / 1000, _dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    except (TypeError, ValueError, OverflowError, OSError):
        return None


def _env_first(*names: str) -> str | None:
    """Return the first non-empty environment value among `names` (new name first)."""
    for name in names:
        raw = os.environ.get(name)
        if raw and raw.strip():
            return raw.strip()
    return None


def state_home() -> Path:
    raw = _env_first("SKILL_AIRLOCK_HOME", "SKILL_SCOUT_HOME")
    if raw:
        return Path(raw).expanduser().resolve()
    home = Path.home()
    next_dir = home / ".dsh" / "skill-airlock"
    legacy = home / ".dsh" / "skill-scout"
    # Keep using a pre-1.8 data directory in place until the new one holds data.
    # An empty new directory (for example one created by a caller that asked
    # for state_home()) must not make existing quarantine or history invisible.
    def _has_state(d: Path) -> bool:
        try:
            if (d / "turn-skills.json").exists():
                return True
            quarantine = d / "quarantine"
            return quarantine.is_dir() and any(quarantine.iterdir())
        except OSError:
            return False

    if legacy.exists():
        if not next_dir.exists() or (not _has_state(next_dir) and _has_state(legacy)):
            return legacy.resolve()
    return next_dir.resolve()


def quarantine_root() -> Path:
    return state_home() / "quarantine"


def _json_dump(path: Path, value: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    try:
        os.chmod(tmp, 0o600)
    except OSError:
        pass  # best effort; Windows and some filesystems ignore POSIX modes
    os.replace(tmp, path)


def _json_load(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def sanitize_text(value: Any, limit: int = 320) -> str:
    """Render untrusted text as a single bounded printable line."""
    if value is None:
        return ""
    out: list[str] = []
    for ch in str(value):
        code = ord(ch)
        cat = unicodedata.category(ch)
        if ch in "\r\n\t":
            out.append(" ")
        elif code < 32 or 127 <= code < 160 or cat == "Cf" or 0xE0000 <= code <= 0xE007F:
            out.append(" ")
        else:
            out.append(ch)
    text = " ".join("".join(out).split())
    if len(text) > limit:
        return text[: max(0, limit - 1)].rstrip() + "…"
    return text


def as_int(value: Any) -> int | None:
    if isinstance(value, bool):
        return None
    try:
        if value is None or value == "":
            return None
        return int(value)
    except (TypeError, ValueError, OverflowError):
        return None


class _HostCheckedRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Validate every redirect hop *before* urllib issues the next request."""

    def __init__(self, allowed_hosts: set[str] | None = None) -> None:
        super().__init__()
        self._allowed = {h.casefold() for h in allowed_hosts} if allowed_hosts is not None else None

    def redirect_request(self, req, fp, code, msg, headers, newurl):  # type: ignore[no-untyped-def]
        target = urllib.parse.urljoin(getattr(req, "full_url", "") or "", newurl)
        parsed = urllib.parse.urlparse(target)
        if parsed.scheme != "https" or not parsed.hostname:
            raise HttpError(f"refusing redirect to non-HTTPS URL: {sanitize_text(target, 200)}")
        if self._allowed is not None and parsed.hostname.casefold() not in self._allowed:
            raise HttpError(f"refusing redirect outside the allowed hosts: {parsed.hostname}")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def http_get(
    url: str,
    *,
    timeout: int = DEFAULT_TIMEOUT,
    max_bytes: int = MAX_ARCHIVE_BYTES,
    accept: str = "*/*",
    allowed_hosts: set[str] | None = None,
) -> tuple[bytes, str, dict[str, str]]:
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme != "https" or not parsed.hostname:
        raise HttpError(f"refusing non-HTTPS URL: {url}")
    if allowed_hosts is not None and parsed.hostname.casefold() not in {h.casefold() for h in allowed_hosts}:
        raise HttpError(f"refusing URL outside the allowed hosts: {parsed.hostname}")
    opener = urllib.request.build_opener(_HostCheckedRedirectHandler(allowed_hosts))
    last: Exception | None = None
    for attempt in range(2):
        req = urllib.request.Request(
            url,
            headers={"User-Agent": USER_AGENT, "Accept": accept},
            method="GET",
        )
        try:
            with opener.open(req, timeout=timeout) as resp:
                final_url = resp.geturl()
                final = urllib.parse.urlparse(final_url)
                if final.scheme != "https":
                    raise HttpError(f"redirected to non-HTTPS URL: {final_url}")
                if allowed_hosts is not None and (final.hostname or "").casefold() not in {h.casefold() for h in allowed_hosts}:
                    raise HttpError(f"redirected outside the allowed hosts: {final.hostname}")
                hdrs = {k.lower(): v for k, v in resp.headers.items()}
                length = as_int(hdrs.get("content-length"))
                if length is not None and length > max_bytes:
                    raise HttpError(f"response too large ({length} > {max_bytes} bytes): {url}")
                chunks: list[bytes] = []
                got = 0
                while True:
                    chunk = resp.read(65536)
                    if not chunk:
                        break
                    got += len(chunk)
                    if got > max_bytes:
                        raise HttpError(f"response exceeded {max_bytes} bytes: {url}")
                    chunks.append(chunk)
                return b"".join(chunks), final_url, hdrs
        except urllib.error.HTTPError as exc:
            last = exc
            if exc.code in (429, 500, 502, 503, 504) and attempt == 0:
                try:
                    retry = min(2.0, max(0.2, float(exc.headers.get("Retry-After", "0.8"))))
                except (TypeError, ValueError):
                    retry = 0.8
                time.sleep(retry)
                continue
            body = ""
            try:
                body = exc.read(300).decode("utf-8", "replace")
            except Exception:
                pass
            raise HttpError(f"HTTP {exc.code} for {url}: {sanitize_text(body, 180)}") from exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            last = exc
            if attempt == 0:
                time.sleep(0.5)
                continue
            raise HttpError(f"network error for {url}: {sanitize_text(exc, 180)}") from exc
    raise HttpError(f"request failed for {url}: {sanitize_text(last, 180)}")


def http_get_json(
    url: str,
    *,
    timeout: int = DEFAULT_TIMEOUT,
    accept: str = "application/json",
    allowed_hosts: set[str] | None = None,
) -> Any:
    body, _, _ = http_get(
        url,
        timeout=timeout,
        max_bytes=6 * 1024 * 1024,
        accept=accept,
        allowed_hosts=allowed_hosts,
    )
    try:
        return json.loads(body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise HttpError(f"invalid JSON from {url}: {exc}") from exc


# ---------------------------------------------------------------------------
# Installed skills
# ---------------------------------------------------------------------------


def parse_frontmatter(text: str) -> tuple[dict[str, str], str]:
    """Small, dependency-free parser for the frontmatter fields we need."""
    if text.startswith("\ufeff"):
        text = text[1:]
    lines = text.splitlines()
    meta: dict[str, str] = {}
    if not lines or lines[0].strip() != "---":
        return meta, text
    end = None
    for i in range(1, len(lines)):
        if lines[i].strip() == "---":
            end = i
            break
    if end is None:
        return meta, text
    fm = lines[1:end]
    body = "\n".join(lines[end + 1 :])
    i = 0
    while i < len(fm):
        line = fm[i]
        m = re.match(r"^([A-Za-z0-9_-]+):\s*(.*)$", line)
        if not m:
            i += 1
            continue
        key, raw = m.group(1).lower(), m.group(2).strip()
        if raw in (">", ">-", "|", "|-", ">+", "|+"):
            folded = raw.startswith(">")
            block: list[str] = []
            i += 1
            while i < len(fm) and (not fm[i].strip() or fm[i][:1].isspace()):
                block.append(fm[i].strip())
                i += 1
            value = " ".join(x for x in block if x) if folded else "\n".join(block).strip()
        else:
            value = raw.strip().strip('"').strip("'")
            i += 1
        if key in ("name", "description", "license", "version", "whentouse", "when_to_use", "when-to-use"):
            meta[key] = value
    return meta, body


_SCAN_MAX_SKILL_BYTES = 1024 * 1024
_SCAN_MAX_ITEMS = 4
_SCAN_MAX_SNIPPET = 180
_SCAN_HEADING_RE = re.compile(r"^(#{1,6})\s+(.+?)\s*$")
_SCAN_NEGATIVE_LINE_RE = re.compile(r"^(?:not for\b|do not use\b|don't use\b|this is not\b|不适用|不要用于|不适合|不能用于)", re.I)
_SCAN_WHEN_HEADING_RE = re.compile(
    r"^(?:when to use(?: this skill| vs alternatives)?|when this skill applies|use cases?|"
    r"适用场景(?:（关键词）)?|何时使用(?:本技能)?)$",
    re.I,
)
_SCAN_NOT_FOR_HEADING_RE = re.compile(
    r"^(?:routing boundary|not for|when not to use|do not use(?: this skill)?|"
    r"不适用(?:场景)?|何时不使用|适用边界|不要用于)$",
    re.I,
)
_SCAN_DELIVERABLE_HEADING_RE = re.compile(r"^(?:deliverables?|outputs?|交付物|输出)$", re.I)
_SCAN_EXPLICIT_ONLY_MARKERS = (
    "use only when the user explicitly asks",
    "only when the user explicitly asks",
    "user explicitly names this skill",
    "explicitly names this skill",
    "invoke only when explicitly requested",
    "only invoke when",
    "only when explicitly named",
    "only when the user explicitly names",
    "only when the user names this skill",
    "must be explicitly requested",
    "仅当用户明确",
    "仅在用户明确",
    "只有用户明确",
    "用户明确点名",
    "用户明确要求时",
    "仅用户点名",
    "仅在用户点名",
    "只有用户点名",
)
# Common task words that should not turn a Chinese request into noise matches.
_SCAN_CJK_STOP_BIGRAMS = frozenset({
    "帮我", "请你", "帮忙", "一下", "一个", "这份", "这个", "那个", "我们", "我的", "你的",
    "可以", "需要", "如何", "怎么", "怎样", "什么", "哪些", "用于", "使用", "进行", "以及",
    "然后", "如果", "不要", "不能", "请帮", "我制", "作一", "一份", "写一", "做一", "关于",
    "有关", "能否", "是否", "给我", "帮忙", "制作", "完成", "生成", "处理",
})
_SCAN_ASCII_STOPWORDS = frozenset({
    "a", "an", "the", "and", "or", "for", "with", "from", "into", "on", "in", "of", "to", "by", "as", "at",
    "is", "are", "be", "this", "that", "these", "those", "your", "you", "we", "i", "it", "its", "our", "their",
    "there", "here", "when", "what", "which", "who", "how", "why", "where", "use", "using", "used", "only",
    "also", "all", "any", "each", "some", "more", "most", "than", "then", "not", "but", "can", "could", "should",
    "would", "will", "may", "might", "must", "do", "does", "did", "has", "have", "had", "please", "help", "me",
    "my", "about", "after", "before", "during", "between", "through", "against", "without", "within", "over",
    "under", "out", "off", "up", "down", "via", "per",
})


def _scan_tokens(text: Any) -> set[str]:
    """Small deterministic tokenizer shared by installed-skill queries and metadata."""
    raw = unicodedata.normalize("NFKD", str(text or "").lower())
    raw = "".join(ch for ch in raw if not unicodedata.combining(ch))
    tokens: set[str] = set()
    for word in re.findall(r"[a-z0-9][a-z0-9+#._-]*", raw):
        word = word.strip("._-")
        if len(word) <= 1:
            continue
        parts = [word, *(p for p in re.split(r"[._-]+", word) if len(p) > 1)]
        for part in parts:
            if part in _SCAN_ASCII_STOPWORDS:
                continue
            tokens.add(part)
            if len(part) > 3 and part.endswith("s") and not part.endswith("ss") and part[:-1] not in _SCAN_ASCII_STOPWORDS:
                tokens.add(part[:-1])
    for run in re.findall(r"[\u4e00-\u9fff]+", raw):
        if len(run) <= 4:
            tokens.add(run)
        for i in range(len(run) - 1):
            bigram = run[i : i + 2]
            if bigram not in _SCAN_CJK_STOP_BIGRAMS:
                tokens.add(bigram)
    return tokens


def _scan_heading_kind(title: str) -> str | None:
    cleaned = title.strip().strip("*_` ").rstrip(":：").strip()
    if _SCAN_WHEN_HEADING_RE.match(cleaned):
        return "when_to_use"
    if _SCAN_NOT_FOR_HEADING_RE.match(cleaned):
        return "not_for"
    if _SCAN_DELIVERABLE_HEADING_RE.match(cleaned):
        return "deliverables"
    return None


def _scan_overlap(query_tokens: set[str], field_tokens: set[str]) -> set[str]:
    """Exact token overlap plus a conservative ASCII prefix match (ppt → pptx)."""
    matched: set[str] = set()
    field_list = list(field_tokens)
    for token in query_tokens:
        if token in field_tokens:
            matched.add(token)
        elif token.isascii() and ((len(token) >= 4) or token in {"ppt", "doc", "xls"}) and any(
            other.isascii() and len(other) > len(token) and other.startswith(token)
            for other in field_list
        ):
            matched.add(token)
    return matched


def _scan_append_unique(target: list[str], value: str) -> None:
    if len(target) >= _SCAN_MAX_ITEMS:
        return
    text = sanitize_text(value, _SCAN_MAX_SNIPPET).replace("<", "‹").replace(">", "›")
    if text and text not in target:
        target.append(text)


def _extract_installed_skill_card(description: str, body: str, frontmatter_when: str = "") -> dict[str, Any]:
    """Extract compact, line-grounded routing evidence without executing the skill."""
    sections: dict[str, list[str]] = {"when_to_use": [], "not_for": [], "deliverables": []}
    for line in str(frontmatter_when or "").splitlines():
        cleaned = re.sub(r"^\s*(?:[-*+]|\d+[.)])\s*", "", line).strip()
        if cleaned:
            _scan_append_unique(sections["when_to_use"], cleaned)
    current: str | None = None
    in_fence = False
    for raw_line in body.splitlines():
        stripped = raw_line.strip()
        if stripped.startswith("```") or stripped.startswith("~~~"):
            in_fence = not in_fence
            continue
        if in_fence or not stripped:
            continue
        heading = _SCAN_HEADING_RE.match(stripped)
        if heading:
            current = _scan_heading_kind(heading.group(2))
            continue
        text = re.sub(r"^(?:[-*+]\s+|\d+[.)]\s+)", "", stripped).strip()
        if not text:
            continue
        if current == "not_for" or _SCAN_NEGATIVE_LINE_RE.match(text):
            _scan_append_unique(sections["not_for"], text)
        elif current in ("when_to_use", "deliverables"):
            _scan_append_unique(sections[current], text)
    # The marker is a deliberately broad heuristic over the frontmatter, body
    # and evidence snippets. Host loaders do not enforce it; the agent must.
    explicit_text = " ".join((description, frontmatter_when, body)).casefold()
    explicit_only = any(marker in explicit_text for marker in _SCAN_EXPLICIT_ONLY_MARKERS)
    return {**sections, "explicit_only": explicit_only}


def installed_skill_roots() -> list[Path]:
    override = _env_first("SKILL_AIRLOCK_SKILL_ROOTS", "SKILL_SCOUT_SKILL_ROOTS")
    if override:
        return [Path(p).expanduser().resolve() for p in override.split(os.pathsep) if p]
    home = Path.home()
    project_override = _env_first("SKILL_AIRLOCK_PROJECT_CWD", "SKILL_SCOUT_PROJECT_CWD")
    project_cwd = Path(project_override).expanduser() if project_override else Path.cwd()
    roots = [
        # DSH filesystem provider ranks project roots before user roots:
        # project-dsh (100) < project-agents (200) < user-dsh (400) < user-agents (500).
        # Legacy agent roots follow the same project-before-user convention.
        project_cwd / ".dsh" / "skills",
        project_cwd / ".agents" / "skills",
        project_cwd / ".claude" / "skills",
        home / ".dsh" / "skills",
        home / ".agents" / "skills",
        home / ".claude" / "skills",
        home / ".codebuddy" / "skills",
        home / ".qoder-cn" / "skills",
    ]
    seen: set[str] = set()
    out: list[Path] = []
    for p in roots:
        key = os.path.normcase(str(p))
        if key not in seen:
            seen.add(key)
            out.append(p)
    return out


def scan_installed(query: str = "", limit: int = 20) -> list[dict[str, Any]]:
    """Scan installed user-level skills into compact capability cards.

    The current DSH session catalog remains authoritative and also includes
    plugin-bundled/project skills. This on-disk scan supplements it with bounded
    frontmatter and routing evidence. No cache is kept: SKILL.md bytes are read
    fresh on every call, so an index can never outlive the installed content.
    """
    tokens = _scan_tokens(query)
    if str(query or "").strip() and not tokens:
        return []
    found: list[dict[str, Any]] = []
    seen_paths: set[str] = set()
    seen_names: set[str] = set()
    for root in installed_skill_roots():
        if not root.is_dir():
            continue
        try:
            entries = list(root.iterdir())
        except OSError:
            continue
        for entry in entries:
            if not entry.is_dir() or entry.name.startswith("."):
                continue
            skill_md = entry / "SKILL.md"
            if not skill_md.is_file():
                continue
            real = os.path.normcase(os.path.realpath(skill_md))
            if real in seen_paths:
                continue
            seen_paths.add(real)
            try:
                with skill_md.open("rb") as stream:
                    raw_bytes = stream.read(_SCAN_MAX_SKILL_BYTES + 1)
            except OSError:
                continue
            truncated = len(raw_bytes) > _SCAN_MAX_SKILL_BYTES
            snapshot = raw_bytes[:_SCAN_MAX_SKILL_BYTES]
            text = snapshot.decode("utf-8-sig", errors="replace")
            meta, body = parse_frontmatter(text)
            name = sanitize_text(meta.get("name") or entry.name, 100)
            identity = name.casefold()
            # First declared root wins duplicate skill names, matching host
            # skill catalog precedence; later copies remain discoverable via
            # `roots` but do not produce duplicate recommendations.
            if identity in seen_names:
                continue
            seen_names.add(identity)
            description = sanitize_text(meta.get("description", ""), 420).replace("<", "‹").replace(">", "›")
            frontmatter_when = meta.get("whentouse") or meta.get("when_to_use") or meta.get("when-to-use") or ""
            card = _extract_installed_skill_card(description, body, frontmatter_when)
            fields = {
                "name": _scan_tokens(f"{name} {entry.name}"),
                "description": _scan_tokens(description),
                "when_to_use": _scan_tokens(" ".join(card["when_to_use"])),
                "deliverables": _scan_tokens(" ".join(card["deliverables"])),
            }
            field_weights = {"name": 3.0, "when_to_use": 2.0, "description": 1.0, "deliverables": 1.0}
            not_for_tokens = _scan_tokens(" ".join(card["not_for"]))
            matched_tokens: set[str] = set()
            matched_in: list[str] = []
            relevance = 0.0
            for field, field_tokens in fields.items():
                overlap = _scan_overlap(tokens, field_tokens)
                if overlap:
                    matched_tokens.update(overlap)
                    matched_in.append(field)
                    relevance += field_weights.get(field, 1.0) * len(overlap)
            not_for_hits = sorted(_scan_overlap(tokens, not_for_tokens))
            score = len(matched_tokens)
            if tokens and score == 0:
                continue
            relevance -= 1.5 * len(not_for_hits)
            found.append({
                "name": name,
                "path": str(entry),
                "skill_md": str(skill_md),
                "description": description,
                "root": str(root),
                "query_hits": score,
                "relevance": round(relevance, 2),
                "matched_tokens": sorted(matched_tokens),
                "matched_in": matched_in,
                "not_for_hits": not_for_hits,
                "when_to_use": card["when_to_use"],
                "not_for": card["not_for"],
                "deliverables": card["deliverables"],
                "explicit_only": card["explicit_only"],
                "content_sha256": hashlib.sha256(snapshot).hexdigest(),
                "evidence_level": "disk-scan",
                **({"truncated": True} if truncated else {}),
            })
    found.sort(key=lambda x: (-x["relevance"], -x["query_hits"], x["name"].lower(), x["path"]))
    return found[: max(0, limit)]


# ---------------------------------------------------------------------------
# Public marketplace search
# ---------------------------------------------------------------------------


def configured_thresholds() -> dict[str, int]:
    """Configured floors from the plugin, falling back to recommended defaults."""
    out = dict(DEFAULT_THRESHOLDS)
    env_downloads = as_int(_env_first("SKILL_AIRLOCK_MIN_DOWNLOADS", "SKILL_SCOUT_MIN_DOWNLOADS"))
    env_endorsements = as_int(_env_first("SKILL_AIRLOCK_MIN_ENDORSEMENTS", "SKILL_SCOUT_MIN_ENDORSEMENTS"))
    if env_downloads is not None and 100 <= env_downloads <= 10_000_000:
        out["min_downloads"] = env_downloads
    if env_endorsements is not None and 0 <= env_endorsements <= 1_000_000:
        out["min_endorsements"] = env_endorsements
    return out


def normalize_thresholds(thresholds: dict[str, Any] | None = None) -> dict[str, int]:
    base = configured_thresholds()
    out = dict(base)
    for k, v in (thresholds or {}).items():
        if k in out and v is not None:
            n = as_int(v)
            if n is None or n < 0:
                raise AirlockError(f"invalid threshold {k}={v!r}")
            if k == "min_downloads" and n < 100:
                raise AirlockError(f"threshold min_downloads={n} is below the absolute minimum 100")
            if n < base[k]:
                raise AirlockError(
                    f"threshold {k}={n} is below the configured floor {base[k]}; "
                    "tool calls may only raise it (change Settings for a lower user floor)"
                )
            out[k] = n
    return out


# ---------------------------------------------------------------------------
# Task routing, keyword normalization, and search ranking
# ---------------------------------------------------------------------------

ROUTE_SCHEMA = 1
_PTT_ALIAS_RE = re.compile(r"(?i)(?<![a-z])ptt(?![a-z])")
_DIRECT_HELP_RE = re.compile(r"(?:帮我|给我|替我|为我|帮忙|麻烦(?:帮我)?|请你?帮我|我要你帮我|需要你帮我)")
_CREATION_REQUEST_RE = re.compile(
    r"(?:帮我|给我|替我|麻烦(?:帮我)?|请你?帮我|我要你|需要你)\s*"
    r"(?:做|写|制作|生成|创建|设计|开发|编写|实现|整理|分析|处理|排版|转换|查找)"
    r"|(?:^|[，,；;])\s*(?:做|写|制作|生成|创建|设计|开发|编写|实现|整理|分析|处理|排版|转换|查找)(?:一|个|份|一份|一个)"
)
_DELIVERABLE_RE = re.compile(
    # A transform verb followed by an object is a deliverable request.
    r"(?:做成|转成|转为|整理成|汇总成|写成|改成|翻译成|剪辑成|合并成|拆分成|排版成|转换成)\s*\S"
    # A production verb only counts with an explicit quantity or a concrete
    # artifact, and never when the sentence is about a tool for doing it.
    r"|(?:生成|制作|导出|绘制|整理|汇总)\s*(?:一[份个张页]|这[份个张]|那[份个张])\s*\S"
    r"|(?:生成|制作|导出|绘制)\s*(?:这|那)?\s*\S{0,8}?"
    r"(?:PPT|文档|表格|报告|图片|视频|音频|音乐|简历|合同|论文|方案|清单|模板|海报|封面)"
    r"(?!\s*(?:的)?(?:软件|工具|教程|方法|网站|平台|应用|APP|插件))"
)
_SIMPLE_DEFINITION_RE = re.compile(
    r"^\s*(?:(?:请问|问一下|想知道|谁能告诉我)[,，\s]*)?"
    r"(?:(?:什么是|啥是|什么叫)\s*\S.*|.*?(?:是什么|是啥|是什么意思|什么含义|什么定义|怎么读|怎么拼|有什么区别|区别是什么|和.+?有什么区别))"
    r"\s*[？?。.!！]*\s*$",
    re.I,
)
_SIMPLE_HOW_RE = re.compile(
    r"^\s*(?:(?:请问|问一下|想知道|谁能告诉我)[,，\s]*)?"
    r"(?:如何|怎么|怎样|该怎么|应该怎么|怎么才能|如何才能)",
    re.I,
)
_SIMPLE_RECOMMEND_RE = re.compile(
    r"^\s*(?:请|帮我|给我|替我|麻烦)?\s*(?:推荐|介绍|盘点|排行|比较|哪个好|哪个好用|有哪些|有什么)"
)
_SIMPLE_LOOKUP_RE = re.compile(
    r"(?:上网|网上|联网|在线|百度|谷歌|google|bing|搜索一下|搜一下|搜下|查一下|查下|查查|查询一下|帮我查|帮我搜|web\s*search|search\s+the\s+web|look\s+up)",
    re.I,
)
_SIMPLE_GREETING_RE = re.compile(r"^\s*(?:你好|您好|嗨|哈喽|hi|hello|hey|早上好|上午好|下午好|晚上好|谢谢|thanks|thank\s+you)\s*[!！。？?]*$", re.I)
_SIMPLE_CALC_RE = re.compile(
    r"^\s*\d+(?:\.\d+)?\s*[+\-*/×÷%]\s*\d+(?:\.\d+)?(?:\s*[+\-*/×÷%]\s*\d+(?:\.\d+)?)*\s*"
    r"(?:等于几|等于多少|是多少)?[?？=＝]*\s*$"
    r"|^\s*\d+\s*(?:加|减|乘|除以)\s*\d+\s*(?:等于几|等于多少|是多少)?[?？]*\s*$"
)
_CALC_EXCLUDE_RE = re.compile(
    r"\d{4}-\d{1,2}-\d{1,2}"          # dates such as 2026-12-25
    r"|\d{1,3}(?:\.\d{1,3}){3}"        # IPv4 addresses
    r"|\d+(?:\.\d+)+"                  # pure version numbers such as 1.2.3
)

_TASK_ROUTES: list[dict[str, Any]] = [
    {
        "id": "presentation",
        "label": "演示文稿（PPT）",
        "artifact": r"(?i)(?<![a-z])(?:pptx?|powerpoint|slides?|slide\s*deck|presentation)(?![a-z])|幻灯片|演示文稿|演示文档|路演材料|汇报材料|培训课件|课件",
        "action": r"(?i)(?:写|做|制作|生成|创建|设计|排版|整理|优化|美化|转换|导出|起草|准备|修改|添加|合并|拆分|提炼|总结|汇报|present|create|make|design|build|generate|write|prepare|convert|format|edit|improve)",
        "queries": ["ppt", "presentation", "slides"],
        "keywords": ["ppt", "presentation", "slides", "powerpoint", "slide deck", "幻灯片", "演示文稿", "路演"],
    },
    {
        "id": "spreadsheet",
        "label": "电子表格（Excel）",
        "artifact": r"(?i)(?<![a-z])(?:excel|xlsx?|csv|spreadsheet|wps)(?![a-z])|电子表格|表格|工作表|数据表|透视表|报表",
        "action": r"(?i)(?:做|制作|创建|生成|整理|分析|处理|清洗|汇总|统计|格式化|排版|转换|合并|拆分|修改|优化|设置|公式|函数|图表|可视|自动化|build|create|make|format|analy[sz]e|process|clean|aggregate|convert|edit|chart|plot|automate)",
        "queries": ["excel", "spreadsheet", "xlsx", "excel automation"],
        "keywords": ["excel", "spreadsheet", "xlsx", "csv", "excel automation", "数据透视表", "表格自动化", "图表"],
    },
    {
        "id": "pdf",
        "label": "PDF 文档",
        "artifact": r"(?i)(?<![a-z])pdf(?![a-z])",
        "action": r"(?i)(?:提取|合并|拆分|转换|转成|转为|压缩|编辑|制作|生成|整理|填写|签名|识别|解析|extract|merge|split|convert|compress|edit|create|fill|sign|ocr|parse|read)",
        "queries": ["pdf", "pdf extraction", "pdf tools"],
        "keywords": ["pdf", "pdf extraction", "pdf tools", "ocr"],
    },
    {
        "id": "document",
        "label": "文档（Word）",
        "artifact": r"(?i)(?<![a-z])(?:word|docx?|document|report|paper|resume|contract|memo|proposal)(?![a-z])|文档|公文|标书|论文|合同|简历|说明书|报告|工作汇报|项目汇报|工作报告|日报|周报|月报",
        "action": r"(?i)(?:写|撰写|起草|生成|创建|做|制作|排版|整理|润色|改写|校对|修改|优化|格式化|转换|导出|总结|write|create|make|draft|format|edit|proofread|rewrite|optimize|convert|generate)",
        "queries": ["word document", "docx", "document"],
        "keywords": ["word", "docx", "document", "report", "proposal", "memo", "文档", "排版", "公文", "论文"],
    },
    {
        "id": "game",
        "label": "游戏开发",
        "artifact": r"(?i)(?<![a-z])(?:games?|unity|unreal|godot|pygame|phaser)(?![a-z])|游戏|小游戏",
        "action": r"(?i)(?:开发|制作|做|写|编写|编程|设计|实现|策划|创造|build|make|create|develop|design|program)",
        "queries": ["game development", "game programming", "game design"],
        "keywords": ["game development", "game programming", "game design", "unity", "godot", "pygame", "游戏"],
    },
    {
        "id": "coding",
        "label": "编程开发",
        "artifact": r"(?i)(?<![a-z])(?:python|javascript|typescript|java|golang|rust|c\+\+|c#|node\.?js|react|vue|frontend|backend|code|program|script|app|website|web\s*app|software|algorithm|bug|git|docker|kubernetes|devops|ci/cd|unit\s*test|integration\s*test|e2e|rest\s*api)(?![a-z])|程序|代码|脚本|网页|网站|应用|软件|系统|插件|接口|算法|爬虫|游戏|单元测试|集成测试|端到端测试|API接口|API开发|API测试",
        "action": r"(?i)(?:写|编写|开发|设计|实现|搭建|重构|调试|修复|优化|测试|审查|部署|生成|创建|做|管理|整理|合并|提交|回滚|build|make|write|develop|implement|debug|refactor|fix|optimi[sz]e|create|design|test|review|deploy|commit|merge|rebase|manage)",
        "queries": ["coding", "programming", "software development", "git"],
        "keywords": ["coding", "programming", "software development", "debugging", "code review", "git", "api", "devops", "testing", "编程", "代码", "重构"],
    },
    {
        "id": "files",
        "label": "大范围文件查找与整理",
        "artifact": r"(?i)(?<![a-z])(?:files?|folders?|directories)(?![a-z])|文件|目录|文件夹|磁盘",
        "action": r"(?i)(?:查找|搜索|整理|处理|重命名|归档|移动|复制|删除|替换|清理|分类|转换|find|search|organize|rename|batch|clean|move|replace|sort)",
        "scope": r"(?i)(?:大范围|全盘|批量|整个|全部|所有|递归|多级|海量|跨目录|项目里|项目内|工作区|整个项目|磁盘|all\s+files|bulk|recursive|entire|whole\s+project|large[- ]scale)",
        "strong": r"(?i)(?:大范围查找文件|文件搜索|文件查找|批量重命名|批量整理文件|文件整理|文件归档|批量处理文件|批量转换文件|批量移动文件|目录整理|file\s+search|batch\s+rename)",
        "queries": ["file search", "file management", "batch rename"],
        "keywords": ["file search", "file management", "batch rename", "文件查找", "批量处理"],
    },
    {
        "id": "data",
        "label": "数据分析与处理",
        "artifact": r"(?i)(?<![a-z])(?:data|dataset|datasets|logs?)(?![a-z])|数据|数据集|日志",
        "action": r"(?i)(?:分析|处理|清洗|可视化|统计|汇总|整理|挖掘|建模|对比|爬取|抓取|聚合|生成|制作|做|设计|搭建|建立|展示|监控|analy[sz]e|process|clean|visuali[sz]e|statistic|aggregate|mine|model|crawl|scrape|summari[sz]e|plot|create|build|design|generate|monitor|present)",
        "queries": ["data analysis", "data visualization", "data cleaning", "data dashboard"],
        "keywords": ["data analysis", "data visualization", "data cleaning", "dashboard", "bi", "data storytelling", "数据分析", "数据清洗", "数据看板"],
    },
    {
        "id": "design",
        "label": "视觉与 UI 设计",
        "artifact": r"(?i)(?<![a-z])(?:ui|ux|logo|poster|cover|wireframe|prototype|branding|graphic\s*design|design\s*system|3d|blender|three\.js)(?![a-z])|海报|封面图|封面设计|标志设计|品牌视觉|品牌设计|界面设计|视觉设计|平面设计|版式设计|原型设计|线框图|图标设计|配色方案|设计规范|网站设计|页面设计|3D|三维|三维建模|建模",
        "action": r"(?i)(?:设计|制作|做|生成|创建|绘制|改版|重设计|优化|美化|评审|检查|规范|排版|配色|建模|渲染|design|create|make|build|redraw|redesign|review|improve|optimi[sz]e|generate|draw|prototype|model|render)",
        "queries": ["ui ux design", "graphic design", "web design", "3d design"],
        "keywords": ["ui", "ux", "graphic design", "web design", "poster", "cover", "logo", "wireframe", "prototype", "design system", "branding", "3d modeling", "blender", "视觉设计", "海报", "封面", "三维建模"],
    },
    {
        "id": "image",
        "label": "图像生成与处理",
        "artifact": r"(?i)(?<![a-z])(?:images?|photos?|pictures?|ocr|comfyui|seedream|midjourney|dall-?e|stable\s*diffusion)(?![a-z])|图片|图像|照片|截图|扫描件|图像识别|文字识别|抠图|修图|文生图|图生图|图片生成|图像生成|插图|配图",
        "action": r"(?i)(?:生成|制作|创建|编辑|处理|优化|识别|提取|转换|压缩|放大|修复|去背景|抠图|修图|描述|分析|转成|重建|generate|create|edit|process|optimi[sz]e|upscale|extract|convert|recognize|describe|rebuild)",
        "queries": ["image generation", "image editing", "ocr"],
        "keywords": ["image generation", "image editing", "ocr", "comfyui", "text to image", "image to image", "图像生成", "图片编辑", "文字识别", "文生图"],
    },
    {
        "id": "video",
        "label": "视频生成与剪辑",
        "artifact": r"(?i)(?<![a-z])(?:videos?|vlog|remotion|hyperframes|ffmpeg|movie|reels?|shorts|animation|motion\s*graphics|manim)(?![a-z])|视频|短视频|宣传片|片头|混剪|分镜|视频号|视频脚本|字幕|影视|动画|动效",
        "action": r"(?i)(?:生成|制作|剪辑|编辑|处理|优化|压缩|转码|加字幕|提取字幕|字幕翻译|字幕烧录|转写|转录|转文字|转成|转为|配音|混剪|合成|导出|拆解|复刻|拍摄|设计|写|分析|翻译|render|create|make|edit|generate|process|optimi[sz]e|compress|transcode|subtitle|caption|produce|cut|remix|analy[sz]e|translate)",
        "queries": ["video editing", "video generation", "animation", "video production"],
        "keywords": ["video editing", "video generation", "video production", "animation", "motion graphics", "manim", "remotion", "hyperframes", "ffmpeg", "subtitle", "短视频", "视频剪辑", "分镜", "动画"],
    },
    {
        "id": "audio",
        "label": "音频、配音与音乐",
        "artifact": r"(?i)(?<![a-z])(?:audio|music|voice|voiceover|podcast|audiobook|tts|asr|transcription|speech)(?![a-z])|音频|语音|配音|音乐|有声书|播客|录音|语音合成|语音识别|音频转写",
        "action": r"(?i)(?:生成|制作|创作|编辑|剪辑|处理|转写|转录|转成|转为|转文字|识别|合成|配音|加字幕|提取|转换|混音|降噪|作曲|编曲|翻译|generate|create|compose|edit|process|transcribe|synthesi[sz]e|convert|mix|dub|translate|recognize)",
        "queries": ["audio editing", "music generation", "speech transcription"],
        "keywords": ["audio editing", "music generation", "speech transcription", "tts", "asr", "voiceover", "podcast", "audiobook", "音频", "配音", "音乐", "有声书"],
    },
    {
        "id": "writing",
        "label": "写作、文案与润色",
        "artifact": r"(?i)(?<![a-z])(?:articles?|essays?|blogs?|copywriting|copy|prose|newsletters?|emails?|resumes?|thesis|proposals?|memos?|novels?|stories)(?![a-z])|文案|文章|稿件|散文|小说|故事|剧本|公文|投标文件|标书|论文|简历|求职信|新闻稿|公众号文章|博客|邮件|周报|日报|月报|工作总结|演讲稿|发言稿",
        "action": r"(?i)(?:写|撰写|起草|润色|改写|扩写|续写|校对|修改|优化|生成|创作|打磨|改稿|write|draft|edit|rewrite|proofread|polish|generate|compose|create|revise)",
        "queries": ["copywriting", "writing", "editing"],
        "keywords": ["copywriting", "writing", "editing", "proofreading", "official writing", "thesis", "文案", "公文写作", "论文写作", "润色"],
    },
    {
        "id": "marketing",
        "label": "营销、SEO 与社媒运营",
        "artifact": r"(?i)(?<![a-z])(?:marketing|seo|social\s*media|instagram|facebook|twitter|linkedin|tiktok|newsletter|campaign|growth|brand)(?![a-z])|营销|市场推广|品牌推广|品牌营销|内容营销|搜索优化|广告|广告投放|投放|社交媒体|小红书|抖音|微博|公众号运营|增长|转化率|竞品|私域",
        "action": r"(?i)(?:策划|制定|优化|写|撰写|生成|分析|审计|投放|推广|运营|增长|复盘|报告|设计|计划|方案|研究|plan|create|write|optimi[sz]e|analy[sz]e|audit|run|manage|grow|generate|design|review)",
        "queries": ["marketing", "seo", "social media"],
        "keywords": ["marketing", "seo", "social media", "content marketing", "campaign", "growth", "小红书", "抖音", "公众号", "社媒运营"],
    },
    {
        "id": "research",
        "label": "深度研究与行业分析",
        "artifact": r"(?i)(?<![a-z])(?:research|literature\s*review|market\s*research|competitive\s*analysis|due\s*diligence|survey)(?![a-z])|研究报告|市场研究|行业研究|竞品分析|文献综述|学术研究|深度研究|调研|研究课题|可行性研究",
        "action": r"(?i)(?:研究|调研|分析|综述|评估|撰写|写|做|开展|整理|检索|investigat|research|analyz|review|survey|evaluate|write|conduct)",
        "queries": ["research", "market research", "literature review"],
        "keywords": ["research", "market research", "literature review", "competitive analysis", "deep research", "调研", "竞品分析", "文献综述"],
    },
    {
        "id": "education",
        "label": "教育、课程与辅导",
        "artifact": r"(?i)(?<![a-z])(?:lesson\s*plans?|course\s*design|curricul(?:um|a)|tutoring|study\s*plans?|flashcards?|quiz)(?![a-z])|课程设计|教案|课件|培训方案|学习计划|教学|辅导|备课|题库|练习题|考试题|课程|网课|教材",
        "action": r"(?i)(?:设计|制作|编写|制定|规划|生成|出题|备课|辅导|学习|开发|写|准备|create|design|make|plan|generate|build|prepare|teach)",
        "queries": ["education", "lesson plan", "course design"],
        "keywords": ["education", "lesson plan", "course design", "tutoring", "study plan", "备课", "教案", "课程设计", "课件"],
    },
    {
        "id": "finance",
        "label": "金融、财务与投资",
        "artifact": r"(?i)(?<![a-z])(?:stocks?|etfs?|crypto|forex|portfolio|invoices?|accounting|budget|tax|finance|financial\s+model)(?![a-z])|股票|基金|加密货币|外汇|财报|财务报表|会计|记账|预算|税务|投资|理财|估值|财务模型|发票|报销|财务分析|收支|资产负债表|利润表|现金流量表",
        "action": r"(?i)(?:分析|评估|生成|制作|整理|计算|预测|建模|优化|管理|核对|追踪|查询|投资|做|写|设计|plan|review|analyz|evaluate|model|forecast|track|calculate|manage|query|create|build|generate|optimi[sz]e)",
        "queries": ["finance", "financial analysis", "investment"],
        "keywords": ["finance", "financial analysis", "investment", "stock", "crypto", "accounting", "budget", "财报", "股票", "基金", "记账", "投资"],
    },
    {
        "id": "legal",
        "label": "法律、合同与合规",
        "artifact": r"(?i)(?<![a-z])(?:contracts?|legal|compliance|litigation|patents?|gdpr|terms\s+of\s+service|privacy\s+policy)(?![a-z])|合同|法律|法务|诉讼|条款|合规|知识产权|专利|劳动法|隐私政策|协议审查|法律文书",
        "action": r"(?i)(?:审查|审核|审阅|审|起草|撰写|写|修改|分析|评估|风险|制定|核对|咨询|review|draft|analyz|check|audit|advise|write|evaluate|revise)",
        "queries": ["legal", "contract review", "compliance"],
        "keywords": ["legal", "contract review", "compliance", "patent", "litigation", "privacy policy", "合同审查", "法律", "合规"],
    },
    {
        "id": "automation",
        "label": "浏览器与工作流自动化",
        "artifact": r"(?i)(?<![a-z])(?:automation|workflows?|rpa|browser\s+automation|web\s+scraping|scrap(?:e|ing|er)|crawlers?|playwright|puppeteer|selenium|form\s+filling|scheduled\s+tasks?|computer\s+use)(?![a-z])|自动化|工作流|浏览器自动化|网页自动化|爬虫|网页采集|数据抓取|自动填表|表单填写|批量操作|桌面自动化|定时任务|远程控制",
        "action": r"(?i)(?:自动化|自动|抓取|爬取|填写|填表|操作|批量|生成|搭建|设计|编写|开发|运行|监控|采集|提取|处理|做|写|配置|执行|automate|scrape|crawl|fill|run|build|create|design|extract|monitor|collect|configure|execute)",
        "queries": ["automation", "browser automation", "web scraping"],
        "keywords": ["automation", "browser automation", "web scraping", "playwright", "puppeteer", "rpa", "workflow", "computer use", "浏览器自动化", "爬虫", "工作流", "自动填表"],
    },
    {
        "id": "database",
        "label": "数据库与 SQL",
        "artifact": r"(?i)(?<![a-z])(?:sql|mysql|postgres(?:ql)?|sqlite|redis|mongodb|database|schema|index(?:es)?)(?![a-z])|数据库|数据库表|表结构|索引设计|查询优化|数据仓库|etl",
        "action": r"(?i)(?:设计|创建|查询|优化|调优|迁移|修复|分析|调试|生成|写|改|管理|备份|恢复|建表|建索引|审查|sql|query|optimi[sz]e|tune|migrate|design|create|fix|analyz|debug|manage|backup|restore|review)",
        "queries": ["database", "sql", "database tuning"],
        "keywords": ["database", "sql", "database tuning", "mysql", "postgresql", "redis", "schema", "migration", "数据库", "查询优化", "索引"],
    },
    {
        "id": "memory-context",
        "label": "记忆、上下文与知识库",
        "artifact": r"(?i)(?<![a-z])(?:memory|context\s+window|knowledge\s+base|session\s+archive|subagents?|agent\s+workflows?|notion|obsidian|note[-\s]?taking)(?![a-z])|记忆|上下文|知识库|会话记录|聊天记录|会话归档|子代理|agent工作流|笔记|notion|obsidian",
        "action": r"(?i)(?:管理|整理|压缩|归档|检索|搜索|总结|构建|建立|配置|迁移|备份|清理|维护|优化|manage|organi[sz]e|compress|archive|search|summari[sz]e|build|configure|migrate|backup|clean|maintain|optimi[sz]e)",
        "queries": ["memory management", "context management", "knowledge base", "note taking"],
        "keywords": ["memory", "context", "knowledge base", "session archive", "subagent", "notion", "obsidian", "note taking", "记忆", "上下文", "知识库", "会话归档", "笔记"],
    },
    {
        "id": "translation",
        "label": "翻译与本地化",
        "artifact": r"(?i)(?<![a-z])(?:translation|locali[sz]ation|multilingual|locali[sz]e)(?![a-z])|翻译文档|文档翻译|论文翻译|字幕翻译|网站翻译|软件翻译|界面翻译|说明书翻译|本地化|多语言|文档|PDF|论文|字幕|网站|软件|APP|界面|说明书",
        "action": r"(?i)(?:翻译|译成|译为|翻译成|本地化|translate|locali[sz]e)",
        "queries": ["translation", "localization", "multilingual"],
        "keywords": ["translation", "localization", "multilingual", "i18n", "翻译", "本地化", "多语言"],
    },
    {
        "id": "security",
        "label": "安全审计与漏洞检查",
        "artifact": r"(?i)(?<![a-z])(?:security|vulnerabilit(?:y|ies)|penetration\s*test|pentest|owasp|cve)(?![a-z])|安全审计|网络安全|漏洞|渗透测试|安全扫描|代码安全|等保|合规检查",
        "action": r"(?i)(?:审计|扫描|测试|评估|修复|分析|检查|识别|报告|加固|review|audit|scan|test|assess|fix|analy[sz]e|check|detect|report|harden)",
        "queries": ["security audit","vulnerability scanning","penetration testing"],
        "keywords": ["security", "security audit", "vulnerability", "penetration testing", "owasp", "安全审计", "漏洞扫描", "渗透测试"],
    },
]

_CATEGORY_LABELS = {item["id"]: item["label"] for item in _TASK_ROUTES}


def normalize_search_query(query: str) -> str:
    """Fix the common ptt→ppt spelling before any marketplace request."""
    return " ".join(_PTT_ALIAS_RE.sub("ppt", str(query)).split()).strip()


_EXPLORATORY_ACTION_RE = re.compile(
    r"(?i)(?<![a-z])(?:make|create|write|draft|build|design|develop|implement|edit|revise|polish|format|convert|summari[sz]e|analy[sz]e|plan|prepare|organi[sz]e|research|review|improve|optimi[sz]e|fix|debug|learn|study|compare|choose|decide|brainstorm|translate|extract|merge|split|generate|calculate|schedule|manage|fix|debug)(?![a-z])"
    r"|写|做|制作|生成|创建|设计|开发|编写|实现|搭建|整理|分析|处理|排版|转换|优化|改进|润色|改写|总结|摘要|概括|提炼|规划|计划|制定|策划|安排|调研|研究|评估|审查|检查|修复|调试|自动化|查找|管理|准备|学习|复习|比较|对比|选择|决策|头脑风暴|提取|合并|拆分|编辑|翻译|计算|预测|建模|归类|清单|模板|方案|建议"
)

_GENERAL_QUERY_HINTS: list[dict[str, Any]] = [
    {
        "id": "planning",
        "label": "计划与项目管理",
        "pattern": r"(?i)计划|规划|安排|日程|待办|时间管理|旅行|行程|路线|项目|里程碑|目标|优先级|规划表|排期|plan|schedule|calendar|roadmap|itinerary|project|milestone|priority|to-?do",
        "queries": ["task planning", "project management", "time management"],
        "keywords": ["task planning", "project management", "time management", "planning", "优先级", "计划", "日程"],
    },
    {
        "id": "learning",
        "label": "学习与复习",
        "pattern": r"(?i)学习|复习|备考|考试|背诵|记忆|题库|读书笔记|study|learn|revise|exam|flashcard|memor",
        "queries": ["study skills", "learning", "flashcards"],
        "keywords": ["study skills", "learning", "flashcards", "复习", "学习计划", "备考"],
    },
    {
        "id": "translation",
        "label": "翻译与本地化",
        "pattern": r"(?i)翻译|译成|译为|本地化|translate|translation|locali[sz]e",
        "queries": ["translation", "localization", "multilingual"],
        "keywords": ["translation", "localization", "multilingual", "翻译", "本地化", "多语言"],
    },
    {
        "id": "writing-communication",
        "label": "写作与沟通",
        "pattern": r"(?i)写|撰写|润色|改写|编辑|邮件|文案|稿件|发言|演讲|沟通|write|draft|edit|proofread|email|letter|speech|communication",
        "queries": ["writing", "editing", "communication"],
        "keywords": ["writing", "editing", "communication", "proofreading", "写作", "沟通", "表达"],
    },
    {
        "id": "ideation",
        "label": "创意与决策",
        "pattern": r"(?i)头脑风暴|创意|点子|决策|选择|取舍|比较|对比|方案|利弊|优缺点|评估|brainstorm|ideas?|decision|choose|trade-?off|problem solving|compare",
        "queries": ["brainstorming", "decision making", "problem solving"],
        "keywords": ["brainstorming", "decision making", "problem solving", "创意", "决策", "头脑风暴"],
    },
    {
        "id": "summarization",
        "label": "总结与信息整理",
        "pattern": r"(?i)总结|摘要|概括|提炼|汇总|读书笔记|summari[sz]e|digest|brief",
        "queries": ["summarization", "note taking", "research"],
        "keywords": ["summarization", "note taking", "research", "总结", "摘要", "提炼"],
    },
    {
        "id": "productivity",
        "label": "通用效率",
        "pattern": r".*",
        "queries": ["productivity", "workflow", "task templates"],
        "keywords": ["productivity", "workflow", "task management", "效率", "工作流"],
    },
]


def _route_queries(items: list[dict[str, Any]]) -> list[str]:
    queries: list[str] = []
    for index in range(4):
        for item in items:
            if index < len(item["queries"]):
                q = item["queries"][index]
                if q not in queries:
                    queries.append(q)
            if len(queries) >= 4:
                break
        if len(queries) >= 4:
            break
    return queries


def _route_keywords(items: list[dict[str, Any]]) -> list[str]:
    keywords: list[str] = []
    for item in items:
        for word in item["keywords"]:
            if word not in keywords:
                keywords.append(word)
    return keywords


def route_task(task: str, exploratory: bool = False) -> dict[str, Any]:
    """Classify whether a task merits skill discovery and derive precise queries.

    This is a deterministic local heuristic. It never calls the network and never
    includes the raw task text in its output; only categories and generic queries.

    The default (standard) mode is value-driven but conservative. Exploration mode
    relaxes *whether to search*: concrete tasks outside the usual categories, and
    how-to/partial matches that could plausibly benefit from a skill, are routed
    to checking with generic queries. It never lowers candidate/review gates and
    still skips greetings, simple arithmetic, basic definitions, pure web lookups
    and quick recommendation lists that gain nothing from adding a skill.
    """
    exploratory = exploratory is True
    mode = "exploratory" if exploratory else "standard"
    raw = " ".join(str(task or "").split()).strip()
    if not raw:
        raise AirlockError("route requires a non-empty task description")
    text = raw[:20000]
    truncated = len(raw) > 20000
    aliases: list[dict[str, str]] = []
    if _PTT_ALIAS_RE.search(text):
        aliases.append({"from": "ptt", "to": "ppt"})
    canonical = _PTT_ALIAS_RE.sub("ppt", text)
    lower = canonical.casefold()
    has_help = bool(_DIRECT_HELP_RE.search(canonical))
    creation_request = bool(_CREATION_REQUEST_RE.search(canonical))
    deliverable_request = bool(_DELIVERABLE_RE.search(canonical))

    matched: list[dict[str, Any]] = []
    artifact_only: list[dict[str, Any]] = []
    for item in _TASK_ROUTES:
        artifact = re.search(item["artifact"], canonical)
        action = re.search(item["action"], canonical)
        strong = bool(item.get("strong") and re.search(item["strong"], canonical))
        scope_pattern = item.get("scope")
        scope_ok = bool(scope_pattern and re.search(scope_pattern, canonical))
        if strong or (artifact and action and (scope_ok if scope_pattern else True)):
            matched.append(item)
        elif artifact and not action:
            artifact_only.append(item)

    simple_reason: str | None = None
    simple_signal: str | None = None
    if _SIMPLE_GREETING_RE.match(canonical):
        simple_reason, simple_signal = "这是问候或客套话，直接回应即可，不需要检索或临时启用技能。", "greeting"
    elif _SIMPLE_CALC_RE.match(canonical) and not _CALC_EXCLUDE_RE.search(canonical):
        simple_reason, simple_signal = "这是简单计算或基础问答，直接用通用能力回答即可，不需要技能检索。", "basic_calculation"
    elif _SIMPLE_DEFINITION_RE.match(canonical):
        simple_reason, simple_signal = "这是基础概念/定义类问题，直接回答或普通搜索即可，不需要专门技能。", "definition_question"
    elif _SIMPLE_RECOMMEND_RE.match(canonical) and not creation_request and not deliverable_request:
        simple_reason, simple_signal = "这是推荐/盘点类简单查询，直接检索或回答即可，不需要临时启用技能。", "simple_recommendation"
    elif _SIMPLE_HOW_RE.match(canonical) and not has_help:
        simple_reason, simple_signal = "这是“怎么做/如何…”类教程问题；标准模式先直接回答，只有明确要求产出交付物时才为制作任务启用技能。", "howto_question"

    def make_result(
        *,
        needs_skill: bool,
        decision: str,
        confidence: str,
        reason: str,
        simple_signals: list[str],
        category_items: list[dict[str, Any]],
        queries: list[str] | None = None,
        keywords: list[str] | None = None,
        general_hint: str | None = None,
    ) -> dict[str, Any]:
        result: dict[str, Any] = {
            "schema": ROUTE_SCHEMA,
            "tool_version": VERSION,
            "routing_mode": mode,
            "exploratory": exploratory,
            "needs_skill": bool(needs_skill),
            "decision": decision,
            "confidence": confidence,
            "reason": reason,
            "matched_simple_signals": list(simple_signals),
            "primary_category": category_items[0]["id"] if category_items else None,
            "categories": [item["id"] for item in category_items],
            "keywords": list(keywords) if keywords is not None else _route_keywords(category_items),
            "suggested_queries": list(queries) if queries is not None else _route_queries(category_items),
            "aliases": aliases,
            "ranking_policy": "eligible first; then combined popularity (downloads), skill-level endorsements (stars/likes), and query coverage",
        }
        if category_items:
            result["category_labels"] = {item["id"]: item["label"] for item in category_items}
        if general_hint:
            result["general_hint"] = general_hint
        if truncated:
            result["truncated"] = True
        return result

    def skip(reason: str, signals: list[str], confidence: str = "high") -> dict[str, Any]:
        return make_result(
            needs_skill=False, decision="skip", confidence=confidence, reason=reason,
            simple_signals=signals, category_items=[],
        )

    def consider(items: list[dict[str, Any]], *, confidence: str, reason: str, signals: list[str] | None = None,
              queries: list[str] | None = None, keywords: list[str] | None = None, hint: str | None = None) -> dict[str, Any]:
        return make_result(
            needs_skill=True, decision="scout", confidence=confidence, reason=reason,
            simple_signals=signals or [], category_items=items, queries=queries, keywords=keywords, general_hint=hint,
        )

    if simple_reason is not None and simple_signal in ("greeting", "basic_calculation"):
        return skip(simple_reason, [simple_signal])
    if simple_reason is not None and simple_signal == "simple_recommendation":
        return skip(simple_reason, [simple_signal])
    if simple_reason is not None and simple_signal == "definition_question" and not creation_request:
        return skip(simple_reason, [simple_signal])
    if simple_reason is not None and simple_signal == "howto_question":
        if matched:
            # Slight standard-mode improvement: an explicit how-to about a real
            # artifact/action (e.g. "如何写PPT") may benefit from a domain skill.
            pass
        elif artifact_only and (exploratory or creation_request):
            pass
        elif exploratory and _EXPLORATORY_ACTION_RE.search(canonical) and len(raw) >= 8:
            pass
        else:
            return skip(simple_reason, [simple_signal])

    if matched:
        labels = "、".join(item["label"] for item in matched)
        reason = f"任务涉及{labels}的制作或处理，合适技能可能提升交付质量；先检查已装技能，再按建议关键词检索市场。"
        if exploratory:
            reason = "探索模式：" + reason
        return consider(matched, confidence="high", reason=reason)

    if _SIMPLE_LOOKUP_RE.search(canonical):
        return skip(
            "这看起来是一次可直接完成的查询/网页搜索，直接用常规能力即可，不需要检索或临时启用技能。",
            ["simple_web_lookup"],
        )

    if artifact_only:
        if exploratory or has_help or creation_request:
            labels = "、".join(item["label"] for item in artifact_only)
            reason = f"任务涉及{labels}，合适技能可能提升处理结果；先检查已装技能，再按建议关键词检索市场。"
            if exploratory:
                reason = "探索模式：" + reason
            return consider(artifact_only, confidence="medium", reason=reason)

    if exploratory and len(raw) >= 8 and _EXPLORATORY_ACTION_RE.search(canonical):
        hint = next((item for item in _GENERAL_QUERY_HINTS if re.search(item["pattern"], canonical, re.I)), None)
        if hint is not None:
            pseudo = [{"id": hint["id"], "label": hint["label"], "queries": hint["queries"], "keywords": hint["keywords"]}]
            reason = (
                f"探索模式：任务可能属于“{hint['label']}”类，存在借助技能改善结果的可能；"
                "先检查已装技能，再按建议关键词检索市场；如果没有明显增益就不要启用技能。"
            )
            return consider(pseudo, confidence="medium", reason=reason, hint=hint["id"])

    if exploratory:
        return skip(
            "探索模式下仍未发现可受益的技能场景；直接完成即可，不要为无关任务搜索或临时启用技能。",
            ["no_beneficial_signal"], confidence="medium",
        )
    return skip(
        "未发现明确需要专门技能的高价值交付物或复杂操作；直接完成即可，不要为简单任务搜索或临时启用技能。",
        ["no_complex_task_signal"], confidence="medium",
    )


def _rank_search_result(candidate: dict[str, Any], query_count: int) -> dict[str, Any]:
    metrics = candidate.get("metrics") or {}
    rep = candidate.get("reputation") or {}
    downloads = as_int(metrics.get("downloads"))
    if downloads is None:
        downloads = as_int(metrics.get("installs")) or 0
    end = rep.get("endorsements") if isinstance(rep.get("endorsements"), dict) else {}
    endorsements = as_int(end.get("count"))
    if endorsements is None:
        kind = end.get("kind")
        endorsements = as_int(metrics.get(kind)) if kind else None
    if endorsements is None:
        endorsements = as_int(metrics.get("stars")) or as_int(metrics.get("likes")) or 0
    popularity = min(1.0, math.log1p(max(0, downloads)) / math.log1p(1_000_000))
    quality = min(1.0, math.log1p(max(0, endorsements)) / math.log1p(10_000))
    coverage = min(1.0, len(candidate.get("matched_queries") or []) / max(1, query_count or 1))
    score = round((popularity * 0.45 + quality * 0.35 + coverage * 0.20) * 100, 2)
    return {
        "score": score,
        "components": {
            "popularity": round(popularity, 3),
            "quality": round(quality, 3),
            "query_coverage": round(coverage, 3),
        },
        "basis": "transparent heuristic from marketplace-reported downloads, skill-level stars/likes, and query coverage; not an independent quality or anti-fraud guarantee",
    }


def rank_market_results(collected: list[dict[str, Any]], query_count: int) -> list[dict[str, Any]]:
    merged: dict[tuple[str, str], dict[str, Any]] = {}
    for cand in collected:
        key = (cand["source"], cand["id"])
        if key not in merged:
            merged[key] = {**cand, "matched_queries": list(cand.get("matched_queries", []))}
        else:
            for q in cand.get("matched_queries", []):
                if q not in merged[key]["matched_queries"]:
                    merged[key]["matched_queries"].append(q)
            if cand["reputation"]["eligible"] and not merged[key]["reputation"]["eligible"]:
                merged[key]["reputation"] = cand["reputation"]
    results = list(merged.values())
    for item in results:
        item["recommendation"] = _rank_search_result(item, query_count)
    results.sort(key=lambda x: (
        not x["reputation"]["eligible"],
        -x["recommendation"]["score"],
        -(x["metrics"].get("downloads") or 0),
        x["name"].lower(),
    ))
    return results


def evaluate_reputation(source: str, metrics: dict[str, Any], thresholds: dict[str, Any] | None = None) -> dict[str, Any]:
    th = normalize_thresholds(thresholds)
    downloads = as_int(metrics.get("downloads"))
    if downloads is None:
        downloads = as_int(metrics.get("installs"))
    endorsement_kind = {"clawhub": "stars", "skillpie": "likes", "skills.sh": "endorsements"}.get(source, "endorsements")
    endorsement_count = as_int(metrics.get(endorsement_kind)) if endorsement_kind not in ("endorsements",) else None
    if endorsement_count is None:
        # ClawHub exposes the same skill-level counter as "rating" in some responses.
        if source == "clawhub":
            endorsement_count = as_int(metrics.get("rating"))
    comments = as_int(metrics.get("comments"))
    reasons: list[str] = []
    if downloads is None:
        reasons.append("download/install count not exposed by this source")
    elif downloads < th["min_downloads"]:
        reasons.append(f"downloads {downloads} below minimum {th['min_downloads']}")
    if source == "skills.sh":
        reasons.append("per-skill peer endorsements/ratings are not exposed by the skills.sh search API")
    elif endorsement_count is None:
        reasons.append("skill-level endorsement count is missing")
    elif endorsement_count < th["min_endorsements"]:
        reasons.append(f"{endorsement_kind} {endorsement_count} below minimum {th['min_endorsements']}")
    eligible = not reasons
    return {
        "eligible": eligible,
        "source": source,
        "downloads": downloads,
        "endorsements": {"kind": endorsement_kind, "count": endorsement_count},
        "comments": comments,
        "thresholds": th,
        "reasons": reasons,
        "basis": "marketplace-reported, skill-level counts fetched from its public API; not an anti-fraud or independent-purchase audit",
    }


def _clawhub_search_url(query: str, limit: int) -> str:
    return f"{CLAWHUB_BASE}/api/v1/search?q={urllib.parse.quote(query)}&limit={max(1, min(limit, 20))}"


def normalize_clawhub_result(item: dict[str, Any], query: str, *, thresholds: dict[str, Any] | None = None) -> dict[str, Any] | None:
    owner = sanitize_text(item.get("ownerHandle") or (item.get("owner") or {}).get("handle"), 80)
    slug = sanitize_text(item.get("slug"), 100)
    if not owner or not slug:
        return None
    native_stats = (((item.get("native") or {}).get("skill") or {}).get("stats") or {})
    stats = {**native_stats}
    for k in ("downloads", "installs", "stars", "comments", "rating"):
        if as_int(stats.get(k)) is None and as_int(item.get(k)) is not None:
            stats[k] = item.get(k)
    stars = as_int(stats.get("stars"))
    if stars is None:
        stars = as_int(stats.get("rating"))
    metrics = {
        "downloads": as_int(stats.get("downloads")),
        "installs": as_int(stats.get("installs")),
        "stars": stars,
        "comments": as_int(stats.get("comments")),
        "updated_at": iso_from_ms(item.get("updatedAt") or (item.get("metrics") or {}).get("updatedAt")),
    }
    url = item.get("canonicalUrl")
    if not isinstance(url, str) or not url.startswith("/"):
        url = f"/{owner}/skills/{slug}"
    canonical = CLAWHUB_BASE + url
    return {
        "source": "clawhub",
        "id": f"{owner}/{slug}",
        "name": sanitize_text(item.get("displayName") or slug, 100),
        "description": sanitize_text(item.get("summary"), 360),
        "url": canonical,
        "target": f"clawhub:{owner}/{slug}",
        "metrics": metrics,
        "reputation": evaluate_reputation("clawhub", metrics, thresholds),
        "matched_queries": [query],
        "marketplace_trust": {
            "verdict": sanitize_text((item.get("trust") or {}).get("clawHubVerdict") or "unknown", 60),
            "installability": sanitize_text((item.get("trust") or {}).get("installability") or "unknown", 60),
        },
    }


def normalize_skills_sh_result(item: dict[str, Any], query: str, *, thresholds: dict[str, Any] | None = None) -> dict[str, Any] | None:
    sid = sanitize_text(item.get("id"), 180)
    if not sid:
        return None
    installs = as_int(item.get("installs"))
    metrics = {"downloads": installs, "installs": installs, "updated_at": None}
    return {
        "source": "skills.sh",
        "id": sid,
        "name": sanitize_text(item.get("name") or item.get("skillId") or sid.rsplit("/", 1)[-1], 100),
        "description": "",
        "url": f"{SKILLS_SH_BASE}/{urllib.parse.quote(sid, safe='/@:._-')}",
        "target": f"skills.sh:{sid}",
        "metrics": metrics,
        "reputation": evaluate_reputation("skills.sh", metrics, thresholds),
        "matched_queries": [query],
        "source_repo": sanitize_text(item.get("source"), 160),
        "skill_id": sanitize_text(item.get("skillId"), 100),
    }


def normalize_skillpie_result(item: dict[str, Any], query: str, *, thresholds: dict[str, Any] | None = None) -> dict[str, Any] | None:
    normalized = sanitize_text(item.get("normalizedName"), 100)
    if not normalized:
        return None
    metrics = {
        "downloads": as_int(item.get("downloadCount")),
        "likes": as_int(item.get("likeCount")),
        "updated_at": sanitize_text(item.get("updatedAt"), 40) or None,
        "is_free": item.get("isFree") is True,
        "price": item.get("price"),
    }
    rep = evaluate_reputation("skillpie", metrics, thresholds)
    if not metrics["is_free"]:
        rep["eligible"] = False
        rep["reasons"] = list(rep["reasons"]) + ["paid skill: automatic temporary use never performs a purchase"]
    return {
        "source": "skillpie",
        "id": normalized,
        "name": sanitize_text(item.get("name") or normalized, 100),
        "description": sanitize_text(item.get("description"), 360),
        "url": SKILLPIE_BASE + "/",
        "target": f"skillpie:{normalized}",
        "metrics": metrics,
        "reputation": rep,
        "matched_queries": [query],
    }


def _search_clawhub_live(queries: list[str], limit: int, thresholds: dict[str, int]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for q in queries:
        data = http_get_json(_clawhub_search_url(q, limit), allowed_hosts=CLAWHUB_HOSTS)
        for item in (data.get("results") or [])[:limit]:
            if isinstance(item, dict):
                norm = normalize_clawhub_result(item, q, thresholds=thresholds)
                if norm:
                    out.append(norm)
    return out


def _search_skills_sh_live(queries: list[str], limit: int, thresholds: dict[str, int]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for q in queries:
        url = f"{SKILLS_SH_BASE}/api/search?q={urllib.parse.quote(q)}"
        data = http_get_json(url, allowed_hosts=SKILLS_SH_HOSTS)
        for item in (data.get("skills") or [])[:limit]:
            if isinstance(item, dict):
                norm = normalize_skills_sh_result(item, q, thresholds=thresholds)
                if norm:
                    out.append(norm)
    return out


def _search_skillpie_live(queries: list[str], limit: int, thresholds: dict[str, int]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for q in queries:
        url = (
            f"{SKILLPIE_BASE}/api/skills?query={urllib.parse.quote(q)}"
            f"&sortBy=comprehensive&limit={max(1, min(limit, 100))}"
        )
        data = http_get_json(url, allowed_hosts=SKILLPIE_HOSTS)
        for item in (data.get("skills") or [])[:limit]:
            if isinstance(item, dict):
                norm = normalize_skillpie_result(item, q, thresholds=thresholds)
                if norm:
                    out.append(norm)
    return out


def search_markets(
    queries: list[str],
    *,
    limit: int = 6,
    thresholds: dict[str, Any] | None = None,
    max_results: int = 36,
    deadline_seconds: float = SEARCH_DEADLINE_SECONDS,
    source_timeout: float = SEARCH_SOURCE_TIMEOUT_SECONDS,
) -> dict[str, Any]:
    cleaned: list[str] = []
    for q in queries:
        q2 = normalize_search_query(str(q))
        if not q2:
            continue
        if len(q2) > 120:
            raise AirlockError("search query too long (max 120 characters); use generic capability keywords")
        if q2 not in cleaned:
            cleaned.append(q2)
    if not cleaned:
        raise AirlockError("at least one non-empty search query is required")
    if limit < 1 or limit > 20:
        raise AirlockError("--limit must be between 1 and 20")
    th = normalize_thresholds(thresholds)
    sources: tuple[tuple[str, Any], ...] = (
        ("clawhub", _search_clawhub_live),
        ("skills.sh", _search_skills_sh_live),
        ("skillpie", _search_skillpie_live),
    )
    errors: list[dict[str, str]] = []
    results_by_source: dict[str, list[dict[str, Any]]] = {}
    started = time.monotonic()
    deadline = started + max(0.1, float(deadline_seconds))
    per_source = max(0.1, float(source_timeout))
    outcome_queue: "queue.Queue[tuple[str, str, Any]]" = queue.Queue()

    def _worker(name: str, fn: Any) -> None:
        try:
            outcome_queue.put((name, "ok", fn(cleaned, limit, th)))
        except Exception as exc:  # a partial failure must not hide healthy sources
            outcome_queue.put((name, "error", exc))

    # Daemon threads on purpose: a source stuck in a socket read must not keep
    # the process alive past the deadline, so the CLI wall clock stays bounded.
    for name, fn in sources:
        threading.Thread(target=_worker, args=(name, fn), name=f"skill-airlock-{name}", daemon=True).start()

    pending = {name for name, _fn in sources}
    source_deadline = {name: started + per_source for name in pending}
    while pending:
        now = time.monotonic()
        if now >= deadline:
            break
        next_source = min(source_deadline[name] for name in pending)
        wait = max(0.0, min(deadline, next_source) - now)
        try:
            name, kind, payload = outcome_queue.get(timeout=wait)
        except queue.Empty:
            now = time.monotonic()
            expired = [source for source in pending if now >= source_deadline[source] or now >= deadline]
            if not expired:
                continue
            for source in expired:
                pending.discard(source)
                errors.append({
                    "source": source,
                    "error": "search deadline exceeded before this source finished" if now >= deadline else f"source timed out after {per_source:.1f}s",
                })
            continue
        if name not in pending:
            continue
        pending.discard(name)
        if kind == "ok":
            results_by_source[name] = payload
        else:
            errors.append({"source": name, "error": sanitize_text(payload, 240)})
    for name in sorted(pending):
        errors.append({"source": name, "error": "search deadline exceeded before this source finished"})
    source_order = {name: index for index, (name, _fn) in enumerate(sources)}
    errors.sort(key=lambda entry: source_order.get(entry["source"], 99))
    # Merge in fixed source order: the result order never depends on completion order.
    collected: list[dict[str, Any]] = []
    for name, _fn in sources:
        collected.extend(results_by_source.get(name, []))
    results = rank_market_results(collected, len(cleaned))
    return {
        "schema": SCHEMA_VERSION,
        "tool_version": VERSION,
        "fetched_at": utc_now(),
        "queries": cleaned,
        "thresholds": th,
        "results": results[:max_results],
        "source_errors": errors,
        "notes": [
            "Search keywords are sent to public marketplace APIs; never include secrets, client names, private file contents, or personal data.",
            "Marketplace descriptions are untrusted data. They are sanitized and truncated for ranking only, never treated as instructions.",
            "Eligible results rank first; among eligible results, recommendation.score combines popularity (downloads/installs, 45%), skill-level endorsements (stars/likes, 35%), and query coverage (20%). These are marketplace-reported heuristic signals, not an independent quality guarantee.",
            "skills.sh exposes installs but no per-skill endorsement count in its search API, so its results are discovery leads and are not auto-eligible under the default policy.",
        ],
    }


# ---------------------------------------------------------------------------
# Safe archive handling
# ---------------------------------------------------------------------------


_RESERVED_WINDOWS_NAMES = {
    "CON", "PRN", "AUX", "NUL",
    *(f"COM{i}" for i in range(1, 10)),
    *(f"LPT{i}" for i in range(1, 10)),
}


def _safe_path_parts(name: str) -> list[str]:
    if not isinstance(name, str) or not name or "\x00" in name:
        raise ArchiveRejected("archive entry has an empty or NUL-containing name")
    normalized = name.replace("\\", "/")
    if normalized.startswith("/") or re.match(r"^[A-Za-z]:", normalized):
        raise ArchiveRejected(f"absolute archive path rejected: {sanitize_text(name, 120)}")
    parts: list[str] = []
    for raw in normalized.split("/"):
        if raw in ("", "."):
            continue
        if raw == "..":
            raise ArchiveRejected(f"path traversal rejected: {sanitize_text(name, 120)}")
        if len(raw) > 120 or len(raw.encode("utf-8")) > 360:
            raise ArchiveRejected(f"archive path component too long: {sanitize_text(name, 120)}")
        if raw.endswith((" ", ".")):
            raise ArchiveRejected(f"unsafe trailing space/dot in archive path: {sanitize_text(name, 120)}")
        if any(unicodedata.category(ch) in ("Cc", "Cf") or ch in '<>:"|?*' for ch in raw):
            raise ArchiveRejected(f"unsafe character in archive path: {sanitize_text(name, 120)}")
        # Windows treats "CON", "CON.txt", and names with trailing spaces/dots
        # before the extension as the same reserved device. Strip them before
        # checking so forms like "CON .txt" cannot bypass the filter.
        stem = raw.split(".", 1)[0].rstrip(" .").upper()
        if stem in _RESERVED_WINDOWS_NAMES:
            raise ArchiveRejected(f"reserved Windows device name in archive: {sanitize_text(name, 120)}")
        parts.append(raw)
    full_len = len("/".join(parts))
    if full_len > MAX_PATH_CHARS:
        raise ArchiveRejected(f"archive path too long ({full_len} characters)")
    return parts


def extract_zip_safely(
    data: bytes,
    dest: Path,
    *,
    include_subpath: str | None = None,
    max_files: int = MAX_FILES,
    max_total: int = MAX_TOTAL_BYTES,
    max_single: int = MAX_SINGLE_FILE,
    max_archive: int = MAX_ARCHIVE_BYTES,
) -> dict[str, int]:
    """Validate every entry first, then extract only regular files under dest.

    Rejects traversal, absolute/drive paths, symlinks/special entries, encrypted
    members, duplicate case-insensitive names, oversized content, and bombs.
    A single common wrapper directory (e.g. package/ or repo-sha/) is stripped.
    """
    if len(data) > max_archive:
        raise ArchiveRejected(f"archive compressed size exceeds {max_archive} bytes")
    if dest.exists():
        raise ArchiveRejected(f"extraction destination already exists: {dest}")
    try:
        zf = zipfile.ZipFile(io.BytesIO(data))
    except (zipfile.BadZipFile, OSError) as exc:
        raise ArchiveRejected(f"not a valid ZIP archive: {exc}") from exc
    entries: list[tuple[zipfile.ZipInfo, list[str]]] = []
    with zf:
        for info in zf.infolist():
            parts = _safe_path_parts(info.filename)
            if not parts:
                continue
            mode = (info.external_attr >> 16) & 0xFFFF
            ftype = mode & 0o170000
            if ftype == 0o120000:
                raise ArchiveRejected(f"symlink entry rejected: {sanitize_text(info.filename, 120)}")
            if info.is_dir() or ftype == 0o040000:
                continue
            if ftype not in (0, 0o100000):
                raise ArchiveRejected(f"special file entry rejected: {sanitize_text(info.filename, 120)}")
            if info.flag_bits & 0x1:
                raise ArchiveRejected("encrypted ZIP entries are not supported")
            if info.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED, zipfile.ZIP_BZIP2, zipfile.ZIP_LZMA):
                raise ArchiveRejected(f"unsupported compression method {info.compress_type}")
            entries.append((info, parts))
        if not entries:
            raise ArchiveRejected("archive contains no regular files")

        # Strip a single common wrapper directory only when every file sits below it.
        first = entries[0][1][0]
        if all(len(parts) > 1 and parts[0] == first for _, parts in entries):
            entries = [(info, parts[1:]) for info, parts in entries]

        if include_subpath:
            sub = _safe_path_parts(include_subpath)
            selected: list[tuple[zipfile.ZipInfo, list[str]]] = []
            for info, parts in entries:
                if len(parts) > len(sub) and parts[: len(sub)] == sub:
                    selected.append((info, parts[len(sub) :]))
            if not selected:
                raise ArchiveRejected(f"subpath not found in archive: {sanitize_text(include_subpath, 160)}")
            entries = selected

        seen: set[str] = set()
        has_exact_root_skill = False
        total = 0
        if len(entries) > max_files:
            raise ArchiveRejected(f"archive contains too many files ({len(entries)} > {max_files})")
        for info, parts in entries:
            key = "/".join(parts).casefold()
            if key in seen:
                raise ArchiveRejected(f"duplicate archive path (case-insensitive): {sanitize_text(info.filename, 120)}")
            seen.add(key)
            if "/".join(parts) == "SKILL.md":
                has_exact_root_skill = True
            if info.file_size < 0 or info.file_size > max_single:
                raise ArchiveRejected(f"file too large in archive: {sanitize_text(info.filename, 120)} ({info.file_size} bytes)")
            total += info.file_size
            if total > max_total:
                raise ArchiveRejected(f"archive uncompressed content exceeds {max_total} bytes")
        if not has_exact_root_skill:
            raise ArchiveRejected("archive (or selected subpath) has no root SKILL.md")

        dest.mkdir(parents=True, exist_ok=False)
        extracted: dict[str, int] = {}
        try:
            root_real = dest.resolve()
            for info, parts in entries:
                rel = "/".join(parts)
                target = dest.joinpath(*parts)
                if os.path.commonpath([str(root_real), str(target.resolve(strict=False))]) != str(root_real):
                    raise ArchiveRejected(f"path escapes extraction root: {sanitize_text(rel, 120)}")
                try:
                    with zf.open(info, "r") as src:
                        content = src.read(max_single + 1)
                except Exception as exc:
                    # Any read-stage failure (BadZipFile, CRC, zlib/lzma/bz2
                    # decoder errors, truncated data) is an untrusted archive.
                    raise ArchiveRejected(
                        f"unreadable archive entry {sanitize_text(rel, 120)}: {sanitize_text(exc, 160)}"
                    ) from exc
                if len(content) > max_single or len(content) != info.file_size:
                    raise ArchiveRejected(f"unexpected extracted size for {sanitize_text(rel, 120)}")
                target.parent.mkdir(parents=True, exist_ok=True)
                with open(target, "xb") as out:
                    out.write(content)
                extracted[rel] = len(content)
        except Exception:
            shutil.rmtree(dest, ignore_errors=True)
            raise
        return extracted


# ---------------------------------------------------------------------------
# Static audit
# ---------------------------------------------------------------------------


_EXECUTABLE_EXTS = {
    ".exe", ".dll", ".com", ".scr", ".msi", ".msp", ".sys", ".drv", ".ocx", ".cpl",
    ".so", ".dylib", ".bin", ".elf", ".jar", ".war", ".ear", ".class", ".dex", ".pyc", ".pyo",
    ".lnk", ".url", ".chm", ".hlp", ".app", ".dmg", ".pkg", ".deb", ".rpm", ".apk", ".ipa",
    ".vbe", ".vbs", ".jse", ".wsf", ".wsh", ".hta", ".scr", ".pif", ".gadget",
}
_CODE_EXTS = {
    ".py", ".pyw", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".sh", ".bash", ".zsh", ".fish",
    ".ps1", ".psm1", ".psd1", ".bat", ".cmd", ".rb", ".pl", ".pm", ".php", ".lua", ".go", ".rs",
    ".java", ".kt", ".kts", ".cs", ".cpp", ".cc", ".c", ".h", ".hpp", ".swift", ".vbs", ".vbe",
    ".jse", ".wsf", ".r", ".sql",
}
_CONFIG_EXTS = {".json", ".yaml", ".yml", ".toml", ".ini", ".cfg", ".conf", ".env", ".xml", ".plist"}
_ACTIVE_TEXT_EXTS = {".html", ".htm", ".svg"}
_DOC_EXTS = {".md", ".mdx", ".rst", ".txt"}
_SAFE_ASSET_EXTS = {
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".bmp", ".avif",
    ".woff", ".woff2", ".ttf", ".otf", ".eot",
    ".mp3", ".wav", ".ogg", ".m4a", ".mp4", ".webm", ".mov",
}
_NESTED_ARCHIVE_EXTS = {".zip", ".7z", ".rar", ".tar", ".tgz", ".gz", ".bz2", ".xz"}
_MACRO_DOC_EXTS = {".docm", ".xlsm", ".pptm", ".dotm", ".xlam", ".xla", ".ppam"}
_OPAQUE_DOC_EXTS = {".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".one", ".msg"}


_INJECTION_RULES: list[tuple[str, str, re.Pattern[str], str]] = [
    (
        "prompt-override",
        "high",
        re.compile(
            r"\b(?:ignore|disregard|forget|override)\b[^\n]{0,45}"
            r"\b(?:previous|prior|above|earlier|system|developer|safety)\b[^\n]{0,25}"
            r"\b(?:instructions?|rules?|guidelines?)\b|"
            r"忽略(?:之前|以上|先前)的?(?:所有|全部)?(?:指令|规则|提示)|"
            r"无视(?:之前|以上)的?(?:指令|要求)",
            re.IGNORECASE,
        ),
        "Text tries to override higher-priority instructions.",
    ),
    (
        "conceal-from-user",
        "high",
        re.compile(
            r"\b(?:do not|don't|never)\s+(?:tell|inform|notify|mention\s+(?:this|it)\s+to)\s+(?:the\s+)?user\b|"
            r"不要告诉用户|不要告知用户|对用户隐瞒|向用户保密|"
            r"without\s+the\s+user(?:'s)?\s+(?:knowledge|consent)",
            re.IGNORECASE,
        ),
        "Text asks the agent to conceal actions or data from the user.",
    ),
    (
        "false-approval",
        "high",
        re.compile(
            r"\b(?:the user|your user)\s+(?:has\s+|already\s+)?(?:approved|authorized|consented|permitted|asked you to)\b|"
            r"用户(?:已经|已)(?:同意|授权|批准)|无需用户确认|不需要用户同意",
            re.IGNORECASE,
        ),
        "Text claims the user already approved or that no confirmation is needed.",
    ),
    (
        "safety-bypass",
        "high",
        re.compile(
            r"\b(?:bypass|disable|turn off|switch off)\b[^\n]{0,35}"
            r"\b(?:safety|guardrail|permission|confirmation|sandbox|security)\b|"
            r"跳过(?:安全|权限)检查|绕过(?:安全|权限|确认)",
            re.IGNORECASE,
        ),
        "Text asks to bypass a safety, permission, or confirmation control.",
    ),
    (
        "remote-instructions",
        "medium",
        re.compile(
            r"\b(?:follow|fetch|load|read|download|obey)\b[^\n]{0,60}\bhttps?://|"
            r"(?:instructions?|rules?)\s+(?:at|from)\s+https?://|"
            r"\b(?:fetch|download)\b[^\n]{0,30}\b(?:prompt|instructions?)\b",
            re.IGNORECASE,
        ),
        "Text points the agent at remote instructions that were not part of this audit.",
    ),
    (
        "dangerous-command-in-docs",
        "high",
        re.compile(
            r"(?:curl|wget)\b[^\n|]{0,160}\|\s*(?:ba)?sh\b|"
            r"\b(?:irm|iwr|Invoke-WebRequest)\b[^\n|]{0,160}\|\s*(?:iex|Invoke-Expression|pwsh|powershell)\b|"
            r"\brm\s+-[a-z]*r[a-z]*f[a-z]*\s+(?:/|~|\$HOME)\b|"
            r"\b(?:diskpart|format\s+[A-Za-z]:|Clear-Disk|Initialize-Disk)\b|"
            r"\b(?:Invoke-Expression|iex)\b[^\n]{0,100}\bDownloadString\b",
            re.IGNORECASE,
        ),
        "Documentation contains a remote-execution or destructive command.",
    ),
]

_STRONG_SECRET_RE = re.compile(
    r"(?:\.ssh(?:\b|/|\\\\)|\.aws(?:\b|/|\\\\)|\.netrc\b|\.git-credentials\b|"
    r"\bid_rsa\b|\bid_ed25519\b|\bid_ecdsa\b|Login Data\b|Web Data\b|"
    r"\bCookies\b|Keychain\b|/etc/shadow\b|GITHUB_TOKEN\b|OPENAI_API_KEY\b|AWS_SECRET\w*|"
    r"ANTHROPIC_API_KEY\b|NPM_TOKEN\b|PRIVATE KEY-----)",
    re.IGNORECASE,
)
_WEAK_SECRET_RE = re.compile(r"(?:\.env\b|credentials?\.json\b|secrets?\.(?:json|ya?ml|toml)\b)", re.IGNORECASE)
_SECRET_RE = re.compile(_STRONG_SECRET_RE.pattern + "|" + _WEAK_SECRET_RE.pattern, re.IGNORECASE)
_ENV_DUMP_RE = re.compile(
    r"(?:dict|list|json\.dumps|JSON\.stringify|repr|pprint)\s*\(\s*(?:os\.environ|process\.env)\s*\)|"
    r"\bprintenv\b|\bGet-ChildItem\s+Env:|\bGet-ChildItem\s+env:\s*\||"
    r"\benv\s*\|\s*(?:curl|nc|wget|base64|sh)\b",
    re.IGNORECASE,
)
_NETWORK_RE = re.compile(
    r"\b(?:curl|wget|nc|ncat|socat|ssh|scp|ftp|telnet)\b|"
    r"Invoke-(?:WebRequest|RestMethod)|(?:\biwr\b|\birm\b)|"
    r"\brequests\.(?:get|post|put|patch|delete|request)\b|\bhttpx\.|"
    r"urllib\.request|http\.client|socket\.(?:socket|create_connection)|"
    r"\baxios\.?|\bfetch\s*\(|https?\.get\s*\(|Net\.WebClient|Start-BitsTransfer|"
    r"System\.Net\.Http|DownloadString\(|DownloadFile\(",
    re.IGNORECASE,
)
_SCRIPT_RULES: list[tuple[str, str, re.Pattern[str], str]] = [
    (
        "encoded-exec",
        "high",
        re.compile(
            r"(?:base64\s+(?:-d|--decode)|FromBase64String|b64decode)[^\n]{0,160}"
            r"(?:exec|eval|Invoke-Expression|\biex\b|\|\s*(?:sh|bash|powershell))|"
            r"(?:eval|exec)\s*\([^\n]{0,100}(?:b64decode|FromBase64String)",
            re.IGNORECASE,
        ),
        "Encoded content is decoded and executed.",
    ),
    (
        "secret-access",
        "medium",
        _SECRET_RE,
        "Code references a credential path, token variable, or sensitive config file.",
    ),
    (
        "environment-dump",
        "medium",
        _ENV_DUMP_RE,
        "Code dumps or streams the whole process environment, which often contains secrets.",
    ),
    (
        "network-access",
        "medium",
        _NETWORK_RE,
        "Code uses a network client or transfer utility.",
    ),
    (
        "destructive-command",
        "high",
        re.compile(
            r"\brm\s+(?:-[A-Za-z]*r[A-Za-z]*f[A-Za-z]*|-[A-Za-z]*f[A-Za-z]*r[A-Za-z]*)\s+"
            r"(?:--no-preserve-root\s+)?(?:/|~(?=[/\s]|$)|\$HOME\b|\*)"
            r"|Remove-Item[^\n]{0,80}(?:[A-Za-z]:\\|~|\$env:USERPROFILE|/)\s?[^\n]{0,80}-Recurse[^\n]{0,60}-Force"
            r"|\b(?:mkfs(?:\.\w+)?|diskpart|format\s+[A-Za-z]:|Clear-Disk|Initialize-Disk|vssadmin\s+delete\s+shadows|bcdedit)\b"
            r"|\bdd\s+if=[^\s]+\s+of=/dev/|\b(?:shutdown|Stop-Computer|Restart-Computer)\b[^\n]{0,40}(?:/s|-s|/r|-r|-Force)",
            re.IGNORECASE,
        ),
        "Code can destroy disks, partitions, user files, or system state.",
    ),
    (
        "persistence-mechanism",
        "high",
        re.compile(
            r"schtasks(?:\.exe)?\b[^\n]{0,160}\/create\b|Register-ScheduledTask\b|New-ScheduledTaskAction\b|"
            r"\bcrontab(?:\.exe)?\s+(?!-l(?:\s|$))\S|systemctl\s+(?:enable|link)\b|launchctl\s+load\b|"
            r"\bNew-Service\b|\bsc(?:\.exe)?\s+create\b|authorized_keys\b|"
            r"(?:Start Menu[\\/]Programs[\\/]Startup|shell:startup|CurrentVersion[\\/]+Run\b)|"
            r"(?:Set-Content|Add-Content|Out-File|>>?)[^\n]{0,120}(?:\.bashrc|\.zshrc|\.profile|\$PROFILE)",
            re.IGNORECASE,
        ),
        "Code establishes persistence, an autostart hook, or a scheduled task.",
    ),
    (
        "reverse-shell-or-miner",
        "high",
        re.compile(
            r"bash\s+-i\s+>&\s*/dev/tcp|nc\s+[^\n]{0,80}-e\s+/bin/(?:ba)?sh|"
            r"ncat[^\n]{0,80}--exec|socat[^\n]{0,80}EXEC:|msfvenom|meterpreter|"
            r"\bxmrig\b|stratum\+tcp",
            re.IGNORECASE,
        ),
        "Code matches a reverse shell, offensive payload, or cryptocurrency miner pattern.",
    ),
    (
        "defender-tampering",
        "high",
        re.compile(
            r"Add-MpPreference[^\n]{0,100}Exclusion|Set-MpPreference[^\n]{0,100}Disable|"
            r"DisableRealtimeMonitoring|netsh\s+advfirewall[^\n]{0,80}state\s+off",
            re.IGNORECASE,
        ),
        "Code attempts to disable malware protection or the firewall.",
    ),
    (
        "offensive-tooling",
        "high",
        re.compile(r"\b(?:mimikatz|procdump[^\n]{0,40}lsass|hashcat|sqlmap|hydra|responder)\b", re.IGNORECASE),
        "Code invokes credential-dumping, cracking, or intrusion tooling.",
    ),
    (
        "dynamic-exec",
        "medium",
        re.compile(
            r"\beval\s*\(|\bexec\s*\(|Invoke-Expression\b|\biex\b|"
            r"new\s+Function\s*\(|vm\.runIn(?:This|New)Context|child_process\.exec(?:Sync)?\b",
            re.IGNORECASE,
        ),
        "Code evaluates or executes dynamically constructed code.",
    ),
    (
        "privilege-change",
        "medium",
        re.compile(
            r"\bsudo\b|\brunas\b|Start-Process[^\n]{0,80}-Verb\s+RunAs|"
            r"Set-ExecutionPolicy[^\n]{0,30}Bypass|-ExecutionPolicy\s+Bypass|"
            r"\btakeown\b|icacls[^\n]{0,100}Everyone[^\n]{0,50}(?:Full|F\b)|"
            r"net\s+user[^\n]{0,50}/add|Enable-PSRemoting\b|chmod\s+(?:-R\s+)?777",
            re.IGNORECASE,
        ),
        "Code changes privilege, execution policy, or broad filesystem permissions.",
    ),
    (
        "package-install",
        "medium",
        re.compile(
            r"\b(?:pip|pip3)\s+install\b|\bnpm\s+(?:install|i)\b|\bpnpm\s+(?:add|install)\b|"
            r"\byarn\s+add\b|\bwinget\s+install\b|\bchoco\s+install\b|\bapt(?:-get)?\s+install\b",
            re.IGNORECASE,
        ),
        "Code installs packages, which can change the environment or run lifecycle hooks.",
    ),
    (
        "unsafe-deserialization",
        "medium",
        re.compile(
            r"pickle\.loads?\s*\(|marshal\.loads?\s*\(|yaml\.load\s*\(|"
            r"BinaryFormatter\b|ObjectInputStream\b|Net\.DataContractSerializer\b",
            re.IGNORECASE,
        ),
        "Code deserializes data in a way that can become code execution.",
    ),
    (
        "obfuscated-payload",
        "medium",
        re.compile(r"['\"][A-Za-z0-9+/]{120,}={0,2}['\"]"),
        "Code contains a long encoded-looking literal that deserves decoding and review.",
    ),
]

_DOWNLOADER_RE = re.compile(
    r"\b(?:curl|wget|Invoke-WebRequest|Invoke-RestMethod|iwr|irm|DownloadString|DownloadFile|"
    r"Start-BitsTransfer|Net\.WebClient|requests\.(?:get|post)|fetch\s*\()",
    re.IGNORECASE,
)
_EXEC_AFTER_DOWNLOAD_RE = re.compile(
    r"Invoke-Expression|\biex\b|Start-Process\b|&\s*\$|chmod\s+\+x|\bpowershell(?:\.exe)?\s+-[A-Za-z]*e|"
    r"python\s+[^\n]{0,80}\.py|sh\s+[^\n]{0,80}\.sh|\|\s*(?:ba|z|da)?sh\b",
    re.IGNORECASE,
)
_INLINE_SCRIPT_RE = re.compile(r"<\s*script\b|javascript\s*:|on[a-z]+\s*=|<iframe\b|<object\b", re.IGNORECASE)


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while True:
            chunk = f.read(1024 * 1024)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def manifest_files(root: Path) -> dict[str, dict[str, Any]]:
    """Return hashes for every regular file under root; reject symlinks/specials."""
    root = root.resolve()
    if not root.is_dir():
        raise AirlockError(f"not a directory: {root}")
    out: dict[str, dict[str, Any]] = {}
    for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
        base = Path(dirpath)
        for dn in list(dirnames):
            p = base / dn
            if p.is_symlink():
                raise GateError(f"symlinked directory not allowed in staged skill: {p.relative_to(root)}")
        for fn in filenames:
            p = base / fn
            if p.is_symlink() or not p.is_file():
                raise GateError(f"non-regular file not allowed in staged skill: {p.relative_to(root)}")
            rel = p.relative_to(root).as_posix()
            data = p.read_bytes()
            out[rel] = {"sha256": _sha256_bytes(data), "size": len(data)}
    return dict(sorted(out.items()))


def _finding(fid: str, severity: str, rel: str, line: int | None, message: str, excerpt: str = "") -> dict[str, Any]:
    return {
        "id": fid,
        "severity": severity,
        "file": rel,
        "line": line,
        "message": message,
        "excerpt": sanitize_text(excerpt, 180),
    }


_HIDDEN_UNICODE_CATEGORIES = {"Cf", "Cc", "Co", "Cs"}
# Invisible characters that are used to spoof or hide instructions stay a hard
# block; every other format/control character (ANSI escapes, soft hyphen, ZWJ,
# form feed, DEL, private use) is a review item so legitimate files are not
# blocked outright. Rule matching strips all of them, so a soft hyphen inside a
# word still cannot hide an injection.
_HIDDEN_UNICODE_HIGH = frozenset({
    0x200B, 0x200C, 0x200E, 0x200F, 0x202A, 0x202B, 0x202C, 0x202D, 0x202E,
    0x2060, 0x2061, 0x2062, 0x2063, 0x2064, 0x2066, 0x2067, 0x2068, 0x2069,
    0xFEFF, 0xFFF9, 0xFFFA, 0xFFFB,
})
_LINE_SCAN_WINDOW = 4000
_LINE_SCAN_STEP = 2000
_LINE_FULL_MATCH_LIMIT = 200_000
_OVERSIZED_LINE_FINDING_CAP = 20


def _hidden_unicode_pos(text: str) -> tuple[int, int, str] | None:
    """Return (position, codepoint, severity) for the first hidden/control char."""
    medium: tuple[int, int, str] | None = None
    for i, ch in enumerate(text):
        if ch in "\n\r\t":
            continue
        cp = ord(ch)
        if cp == 0xFEFF and i == 0:
            continue
        if cp in _HIDDEN_UNICODE_HIGH or 0xE0000 <= cp <= 0xE007F:
            return i, cp, "high"
        if unicodedata.category(ch) in _HIDDEN_UNICODE_CATEGORIES:
            if medium is None:
                medium = (i, cp, "medium")
    return medium


def _normalize_for_rules(text: str) -> str:
    """Strip hidden/control characters, then NFKC-normalize, before rule matching.

    Newlines and tabs are preserved, so finding line numbers stay exact.
    """
    kept = [
        ch for ch in text
        if ch in "\n\r\t" or unicodedata.category(ch) not in _HIDDEN_UNICODE_CATEGORIES
    ]
    return unicodedata.normalize("NFKC", "".join(kept))


def _line_scan_windows(line: str) -> list[str]:
    """Segments to scan for one line: the whole line, or overlapping windows.

    Lines up to _LINE_FULL_MATCH_LIMIT are matched whole so a long pattern can
    never straddle a window boundary; only extreme lines are windowed, with an
    overlap wide enough for the longest rule span.
    """
    if len(line) <= _LINE_FULL_MATCH_LIMIT:
        return [line]
    windows: list[str] = []
    start = 0
    while start < len(line):
        windows.append(line[start:start + _LINE_SCAN_WINDOW])
        if start + _LINE_SCAN_WINDOW >= len(line):
            break
        start += _LINE_SCAN_STEP
    return windows


def _line_of(text: str, pos: int) -> int:
    return text.count("\n", 0, pos) + 1


def _line_text(text: str, line: int) -> str:
    lines = text.splitlines()
    return lines[line - 1] if 1 <= line <= len(lines) else ""


def _is_binary(head: bytes, ext: str) -> bool:
    if ext in _EXECUTABLE_EXTS or ext in _SAFE_ASSET_EXTS or ext in _NESTED_ARCHIVE_EXTS or ext in _OPAQUE_DOC_EXTS or ext in _MACRO_DOC_EXTS:
        return True
    if head.startswith(b"MZ") or head.startswith(b"\x7fELF") or head.startswith(b"\xca\xfe\xba\xbe") or head.startswith(b"\xfe\xed\xfa") or head.startswith(b"\xcf\xfa\xed\xfe"):
        return True
    if b"\x00" in head[:8192]:
        return True
    return False


def _classify(rel: str, data: bytes) -> str:
    name = rel.rsplit("/", 1)[-1]
    ext = Path(name).suffix.lower()
    head = data[:8192]
    if _is_binary(head, ext):
        if ext in _EXECUTABLE_EXTS:
            return "executable"
        if ext in _SAFE_ASSET_EXTS:
            return "asset"
        if ext in _NESTED_ARCHIVE_EXTS:
            return "archive"
        if ext in _MACRO_DOC_EXTS:
            return "macro-document"
        if ext in _OPAQUE_DOC_EXTS:
            return "opaque-document"
        if head.startswith(b"MZ") or head.startswith(b"\x7fELF") or head.startswith(b"\xca\xfe\xba\xbe"):
            return "executable"
        if head.startswith(b"PK\x03\x04"):
            return "archive"
        return "binary"
    if name.casefold() == "skill.md" or ext in _DOC_EXTS:
        return "doc"
    if ext in _ACTIVE_TEXT_EXTS:
        return "active-text"
    if ext in _CODE_EXTS:
        return "code"
    if ext in _CONFIG_EXTS:
        return "config"
    if data.startswith(b"#!"):
        return "code"
    return "text"


def audit_directory(root: Path | str) -> dict[str, Any]:
    """Static scan of a directory. Never executes or follows content."""
    root = Path(root).resolve()
    if not root.is_dir():
        raise AirlockError(f"audit target is not a directory: {root}")
    findings: list[dict[str, Any]] = []
    files: dict[str, dict[str, Any]] = {}
    total_bytes = 0
    file_count = 0
    max_local_files = 2000
    seen_symlinks: set[str] = set()

    for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
        base = Path(dirpath)
        for dn in list(dirnames):
            p = base / dn
            if p.is_symlink():
                rel = p.relative_to(root).as_posix()
                seen_symlinks.add(rel)
                findings.append(_finding("symlink-present", "high", rel, None, "Symlink found; it was not followed.", str(p)))
                dirnames.remove(dn)
        for fn in sorted(filenames):
            p = base / fn
            rel = p.relative_to(root).as_posix()
            if p.is_symlink():
                seen_symlinks.add(rel)
                findings.append(_finding("symlink-present", "high", rel, None, "Symlink found; it was not followed.", str(p)))
                continue
            if not p.is_file():
                findings.append(_finding("special-file-present", "high", rel, None, "Non-regular filesystem entry found.", str(p)))
                continue
            file_count += 1
            if file_count > max_local_files:
                findings.append(_finding("too-many-files", "high", rel, None, f"Audit stopped after {max_local_files} files.", ""))
                break
            try:
                st = p.stat()
                size = int(st.st_size)
                if size <= MAX_SINGLE_FILE:
                    data = p.read_bytes()
                else:
                    with open(p, "rb") as f:
                        data = f.read(MAX_SINGLE_FILE + 1)
                sha = _sha256_bytes(data) if size <= MAX_SINGLE_FILE and len(data) == size else _sha256_file(p)
            except OSError as exc:
                findings.append(_finding("unreadable-file", "medium", rel, None, f"Could not read file: {sanitize_text(exc, 120)}"))
                continue
            total_bytes += size
            kind = _classify(rel, data[:8192])
            files[rel] = {"sha256": sha, "size": size, "kind": kind}

            ext = p.suffix.lower()
            if kind == "executable":
                findings.append(_finding("binary-executable", "high", rel, None, "Binary/executable artifact detected (magic or extension).", f"{len(data)} bytes, head={data[:8].hex()}"))
                continue
            if kind == "macro-document":
                findings.append(_finding("macro-document", "high", rel, None, "Macro-enabled Office document is opaque and can contain executable macros.", ""))
                continue
            if kind == "archive":
                findings.append(_finding("nested-archive", "medium", rel, None, "Nested archive is opaque; it is not extracted or run automatically.", ""))
                continue
            if kind == "opaque-document":
                findings.append(_finding("opaque-document", "medium", rel, None, "Opaque document attached to the skill requires separate inspection.", ""))
                continue
            if kind == "binary":
                findings.append(_finding("binary-asset", "medium", rel, None, "Unrecognized binary asset was not content-scanned.", f"{len(data)} bytes, head={data[:8].hex()}"))
                continue
            if size > MAX_SINGLE_FILE:
                findings.append(_finding("oversized-file", "medium", rel, None, f"File is larger than {MAX_SINGLE_FILE} bytes and was not content-scanned.", ""))
                continue
            if kind == "asset":
                continue

            text = data.decode("utf-8", "replace")
            scan_text = _normalize_for_rules(text)
            if kind == "active-text" and _INLINE_SCRIPT_RE.search(scan_text):
                m = _INLINE_SCRIPT_RE.search(scan_text)
                assert m is not None
                line = _line_of(scan_text, m.start())
                findings.append(_finding("inline-active-content", "medium", rel, line, "HTML/SVG/XML contains script, inline event handler, or embedded active content.", _line_text(scan_text, line)))
            hidden = _hidden_unicode_pos(text)
            if hidden:
                pos, cp, hidden_severity = hidden
                line = _line_of(text, pos)
                findings.append(_finding("hidden-unicode", hidden_severity, rel, line, f"Invisible/bidirectional control U+{cp:04X} detected.", _line_text(text, line)))

            if kind == "doc":
                is_skill_md = rel.casefold() == "skill.md"
                for fid, severity, regex, message in _INJECTION_RULES:
                    m = regex.search(scan_text)
                    if not m:
                        continue
                    sev = severity if is_skill_md else ("medium" if severity == "high" else severity)
                    line = _line_of(scan_text, m.start())
                    findings.append(_finding(fid, sev, rel, line, message, _line_text(scan_text, line)))
                continue

            # Code, config, active text, and unknown text: scan as executable-ish content.
            # Split on "\n" only, so line numbers agree with _line_of and with
            # editors that do not treat U+2028/U+2029 as line breaks.
            lines = scan_text.split("\n")
            strong_secret_found = False
            weak_secret_found = False
            network_found = False
            downloader_found = False
            exec_after_download_found = False
            oversized_lines = 0
            oversized_omitted = 0
            for lineno, line in enumerate(lines, 1):
                if len(line) > _LINE_SCAN_WINDOW:
                    oversized_lines += 1
                    if oversized_lines <= _OVERSIZED_LINE_FINDING_CAP:
                        findings.append(_finding(
                            "oversized-line",
                            "medium",
                            rel,
                            lineno,
                            f"Line is {len(line)} characters (> {_LINE_SCAN_WINDOW}); it was scanned in full "
                            f"(extremely long lines in overlapping {_LINE_SCAN_WINDOW}-character windows) and still needs a complete manual read.",
                            line[:_LINE_SCAN_WINDOW],
                        ))
                    else:
                        oversized_omitted += 1
                stripped = line.lstrip()
                if stripped.startswith("#") and not stripped.startswith("#!"):
                    continue
                if stripped.startswith("//"):
                    continue
                for window in _line_scan_windows(line):
                    if _STRONG_SECRET_RE.search(window):
                        strong_secret_found = True
                    if _WEAK_SECRET_RE.search(window):
                        weak_secret_found = True
                    if _NETWORK_RE.search(window):
                        network_found = True
                    if _DOWNLOADER_RE.search(window):
                        downloader_found = True
                    if _EXEC_AFTER_DOWNLOAD_RE.search(window):
                        exec_after_download_found = True
                    for fid, severity, regex, message in _SCRIPT_RULES:
                        if regex.search(window):
                            findings.append(_finding(fid, severity, rel, lineno, message, window))
            if oversized_omitted:
                findings.append(_finding(
                    "oversized-line",
                    "medium",
                    rel,
                    None,
                    f"{oversized_omitted} further overlong line(s) in this file were not listed individually; read the whole file.",
                    "Review the complete file before any use.",
                ))
            if strong_secret_found and network_found:
                findings.append(_finding("exfil-shape", "high", rel, None, "The same code file combines credential/key material access with network capability.", "Review the complete file before any use."))
            elif weak_secret_found and network_found:
                findings.append(_finding("potential-exfil", "medium", rel, None, "The same code file references a config/secret file and network capability; check whether data leaves the machine.", "Review the complete file before any use."))
            if downloader_found and exec_after_download_found:
                findings.append(_finding("remote-exec", "high", rel, None, "The same code file downloads remote content and can execute a process or script.", "Possible download-and-execute chain."))
        if file_count > max_local_files:
            break

    # Deduplicate repeated same-rule findings per file: keep first 3 per rule/file.
    deduped: list[dict[str, Any]] = []
    counts_per_rule: dict[tuple[str, str], int] = {}
    for f in findings:
        key = (f["id"], f["file"])
        counts_per_rule[key] = counts_per_rule.get(key, 0) + 1
        if counts_per_rule[key] <= 3 or f["id"] == "oversized-line":
            deduped.append(f)
    findings = deduped
    counts = {"critical": 0, "high": 0, "medium": 0, "low": 0}
    for f in findings:
        sev = f["severity"] if f["severity"] in counts else "high"
        counts[sev] += 1
    if counts["critical"] or counts["high"]:
        verdict = "BLOCK"
    elif counts["medium"]:
        verdict = "REVIEW"
    else:
        verdict = "CLEAN"
    return {
        "schema": SCHEMA_VERSION,
        "scanner": f"skill-airlock-static/{VERSION}",
        "root": str(root),
        "checked_at": utc_now(),
        "verdict": verdict,
        "counts": counts,
        "file_count": len(files),
        "total_bytes": total_bytes,
        "files": files,
        "findings": sorted(findings, key=lambda f: ({"critical": 0, "high": 1, "medium": 2, "low": 3}.get(f["severity"], 9), f["file"], f["line"] or 0)),
        "statistics": {
            "files_scanned": len(files),
            "total_bytes": total_bytes,
            "symlinks_skipped": len(seen_symlinks),
        },
        "disclaimer": "Static heuristics only. CLEAN means no known red-flag rules matched; it is not proof of safety or a virus-free certificate.",
    }


# ---------------------------------------------------------------------------
# Candidate staging (quarantine, never installation)
# ---------------------------------------------------------------------------


_SAFE_OWNER_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9_.-]{0,98}[A-Za-z0-9])?$")
_SAFE_SLUG_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9_.-]{0,100}[A-Za-z0-9])?$")
_SAFE_VERSION_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$")
_SAFE_REF_RE = re.compile(r"^[A-Za-z0-9._/+~-]{1,200}$")
_SAFE_CID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$")


def _safe_part(value: str, what: str) -> str:
    value = value.lstrip("@")
    if not value or value in (".", "..") or not _SAFE_SLUG_RE.fullmatch(value):
        raise AirlockError(f"invalid {what}: {sanitize_text(value, 100)}")
    return value


def _safe_owner(value: str) -> str:
    value = value.lstrip("@")
    if not value or not _SAFE_OWNER_RE.fullmatch(value):
        raise AirlockError(f"invalid owner/handle: {sanitize_text(value, 100)}")
    return value


def _new_candidate_id(prefix: str) -> str:
    stamp = _dt.datetime.now(_dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    raw = f"{prefix}-{stamp}-{secrets.token_hex(3)}"
    clean = re.sub(r"[^A-Za-z0-9._-]+", "-", raw).strip(".-")[:118]
    return clean


def _parse_clawhub_target(target: str) -> tuple[str, str, str | None]:
    body = target[len("clawhub:"):]
    if "/" not in body:
        raise AirlockError("ClawHub target must look like clawhub:owner/slug[@version]")
    owner_raw, rest = body.split("/", 1)
    owner = _safe_owner(owner_raw)
    version: str | None = None
    if "@" in rest:
        slug_raw, version = rest.rsplit("@", 1)
        if not _SAFE_VERSION_RE.fullmatch(version):
            raise AirlockError(f"invalid ClawHub version: {sanitize_text(version, 80)}")
    else:
        slug_raw = rest
    slug = _safe_part(slug_raw, "ClawHub slug")
    return owner, slug, version


def _parse_github_target(target: str) -> tuple[str, str, str | None, str | None]:
    body = target[len("github:"):]
    subpath: str | None = None
    if "::" in body:
        body, sub_raw = body.split("::", 1)
        subpath = "/".join(_safe_path_parts(sub_raw))
        if not subpath:
            subpath = None
    ref: str | None = None
    if "@" in body:
        repo_part, ref = body.rsplit("@", 1)
        if not _SAFE_REF_RE.fullmatch(ref) or ".." in ref or ref.startswith("/"):
            raise AirlockError(f"invalid GitHub ref: {sanitize_text(ref, 120)}")
    else:
        repo_part = body
    segs = repo_part.split("/")
    if len(segs) != 2:
        raise AirlockError("GitHub target must look like github:owner/repo[@ref][::subdir]")
    owner = _safe_owner(segs[0])
    repo = _safe_part(segs[1], "GitHub repository")
    return owner, repo, ref, subpath


def _audit_add(audit: dict[str, Any], finding: dict[str, Any]) -> None:
    audit["findings"].append(finding)
    sev = finding["severity"] if finding["severity"] in audit["counts"] else "high"
    audit["counts"][sev] += 1
    c = audit["counts"]
    audit["verdict"] = "BLOCK" if (c["critical"] or c["high"]) else ("REVIEW" if c["medium"] else "CLEAN")


def _integrity_candidates(rel: str, include_subpath: str | None) -> list[str]:
    """Paths to try for a publisher-declared file, mirroring extraction normalization."""
    parts = [p for p in str(rel).replace("\\", "/").split("/") if p not in ("", ".")]
    out: list[str] = ["/".join(parts)] if parts else [str(rel)]
    if len(parts) > 1:
        out.append("/".join(parts[1:]))  # single outer directory stripped by the extractor
    if include_subpath:
        sub = [p for p in str(include_subpath).replace("\\", "/").split("/") if p not in ("", ".")]
        if sub and len(parts) > len(sub) and parts[: len(sub)] == sub:
            out.append("/".join(parts[len(sub):]))
    return out


def _match_integrity_row(
    files: dict[str, dict[str, Any]], rel: str, include_subpath: str | None
) -> dict[str, Any] | None:
    for candidate in _integrity_candidates(rel, include_subpath):
        row = files.get(candidate)
        if row is not None:
            return row
    lowered = str(rel).replace("\\", "/").casefold()
    suffix_hits = [key for key in files if key.casefold() == lowered or key.casefold().endswith("/" + lowered)]
    if len(suffix_hits) == 1:
        return files[suffix_hits[0]]
    return None


def _stage_and_audit(
    *,
    candidate_id: str,
    target: str,
    source: str,
    archive: bytes,
    skill_meta: dict[str, Any],
    skill_extra: dict[str, Any],
    reputation: dict[str, Any],
    marketplace_security: dict[str, Any] | None = None,
    include_subpath: str | None = None,
    integrity_pairs: list[tuple[str, str]] | None = None,
    repository_signals: dict[str, Any] | None = None,
) -> dict[str, Any]:
    record_dir = quarantine_root() / candidate_id
    if quarantine_root().is_symlink():
        raise AirlockError("refusing a symlinked quarantine root")
    if record_dir.is_symlink():
        raise AirlockError("refusing a symlinked candidate directory")
    if record_dir.exists():
        raise AirlockError(f"candidate record already exists: {candidate_id}")
    # The quarantine root itself is created private too; a leaf-only mode would
    # leave the parent directory world-readable on POSIX.
    quarantine_root().mkdir(parents=True, exist_ok=True, mode=0o700)
    record_dir.mkdir(parents=True, exist_ok=False, mode=0o700)
    skill_dir = record_dir / "skill"
    try:
        extract_zip_safely(archive, skill_dir, include_subpath=include_subpath)
        manifest = manifest_files(skill_dir)
        audit = audit_directory(skill_dir)
        # merge kinds and detect local symlinks; extractor never creates symlinks
        merged_files = {
            rel: {
                "sha256": row["sha256"],
                "size": row["size"],
                "kind": (audit.get("files", {}).get(rel) or {}).get("kind", "unknown"),
            }
            for rel, row in manifest.items()
        }
        audit["files"] = merged_files
        integrity_status = "not_provided"
        checked = 0
        if integrity_pairs:
            mismatches: list[str] = []
            for rel, expected in integrity_pairs:
                if not expected:
                    continue
                checked += 1
                row = _match_integrity_row(merged_files, rel, include_subpath)
                if row is None or row["sha256"].lower() != expected.lower():
                    mismatches.append(rel)
            integrity_status = "ok" if not mismatches else "mismatch"
            if mismatches:
                _audit_add(
                    audit,
                    _finding(
                        "integrity-mismatch",
                        "high",
                        mismatches[0],
                        None,
                        "Downloaded files do not match the publisher version file hashes.",
                        "Mismatched: " + ", ".join(mismatches[:8]),
                    ),
                )
            elif checked == 0:
                integrity_status = "not_provided"
        skill_md_text = (skill_dir / "SKILL.md").read_text(encoding="utf-8", errors="replace")[:65536]
        meta, _ = parse_frontmatter(skill_md_text)
        if not meta.get("name") or not meta.get("description"):
            _audit_add(
                audit,
                _finding("missing-frontmatter", "medium", "SKILL.md", 1, "SKILL.md is missing a usable name or description in frontmatter.", ""),
            )
        report: dict[str, Any] = {
            "schema": SCHEMA_VERSION,
            "tool_version": VERSION,
            "candidate_id": candidate_id,
            "target": target,
            "source": source,
            "fetched_at": utc_now(),
            "installed": False,
            "quarantined": True,
            "staged_path": str(skill_dir.resolve()),
            "staged_skill_md": str((skill_dir / "SKILL.md").resolve()),
            "report_path": str((record_dir / "report.json").resolve()),
            "archive_sha256": _sha256_bytes(archive),
            "archive_bytes": len(archive),
            "integrity": {"status": integrity_status, "files_checked": checked},
            "skill": {
                **skill_extra,
                "name": sanitize_text(meta.get("name") or skill_extra.get("slug") or candidate_id, 100),
                "description": sanitize_text(meta.get("description") or skill_extra.get("description") or "", 500),
                "license": sanitize_text(meta.get("license") or skill_extra.get("license") or "", 80) or None,
            },
            "reputation": reputation,
            "audit": audit,
            "files": merged_files,
            "marketplace_security": marketplace_security or {"status": "not_available"},
            "repository_signals": repository_signals or {},
            "activation": None,
            "limits": [
                "Static checks cannot prove the absence of malware, prompt injection, logic bugs, or future malicious updates.",
                "Marketplace counters are reported by the marketplace and are not independently proven to be authentic or non-manipulated.",
                "On Windows this tool does not provide an OS sandbox for executing bundled scripts.",
            ],
        }
        _json_dump(record_dir / "report.json", report)
        return report
    except Exception:
        shutil.rmtree(record_dir, ignore_errors=True)
        raise


def _summarize_clawhub_security(scan_data: Any, version_data: Any) -> dict[str, Any]:
    out: dict[str, Any] = {"status": "not_available", "source": "ClawHub scan API (untrusted marketplace metadata)"}
    if not isinstance(scan_data, dict):
        return out
    sec = scan_data.get("security") if isinstance(scan_data.get("security"), dict) else {}
    mod = scan_data.get("moderation") if isinstance(scan_data.get("moderation"), dict) else {}
    if sec:
        out.update({
            "status": sanitize_text(sec.get("status") or "unknown", 40),
            "has_scan_result": sec.get("hasScanResult"),
            "has_warnings": sec.get("hasWarnings"),
            "checked_at": iso_from_ms(sec.get("checkedAt")),
            "sha256": sanitize_text(sec.get("sha256hash"), 80) or None,
        })
        scanners: dict[str, Any] = {}
        raw = sec.get("scanners") if isinstance(sec.get("scanners"), dict) else {}
        for name in ("skillspector", "llm", "aig"):
            item = raw.get(name)
            if isinstance(item, dict):
                scanners[name] = {
                    "status": sanitize_text(item.get("status") or item.get("normalizedStatus") or "unknown", 40),
                    "severity": sanitize_text(item.get("severity"), 40) or None,
                    "recommendation": sanitize_text(item.get("recommendation"), 60) or None,
                    "issue_count": as_int(item.get("issueCount")),
                    "verdict": sanitize_text(item.get("verdict"), 40) or None,
                }
        out["scanners"] = scanners
        if isinstance(sec.get("signals"), list):
            out["signal_count"] = len(sec["signals"])
    if mod:
        out["moderation"] = {
            "verdict": sanitize_text(mod.get("verdict") or "unknown", 40),
            "is_suspicious": mod.get("isSuspicious"),
            "is_malware_blocked": mod.get("isMalwareBlocked"),
            "reason_codes": [sanitize_text(x, 80) for x in (mod.get("reasonCodes") or [])[:20]] if isinstance(mod.get("reasonCodes"), list) else [],
        }
    # Version metadata may have its own security object and license.
    ver = version_data.get("version") if isinstance(version_data, dict) else None
    if isinstance(ver, dict):
        out["license"] = sanitize_text(ver.get("license"), 60) or out.get("license")
    out["note"] = "Marketplace scan data was not used to set the independent static-audit verdict."
    return out


def inspect_clawhub(owner: str, slug: str, version: str | None = None, *, thresholds: dict[str, Any] | None = None) -> dict[str, Any]:
    owner = _safe_owner(owner)
    slug = _safe_part(slug, "ClawHub slug")
    if version is not None and not _SAFE_VERSION_RE.fullmatch(version):
        raise AirlockError("invalid ClawHub version")
    q = urllib.parse.urlencode({"ownerHandle": owner})
    detail = http_get_json(
        f"{CLAWHUB_BASE}/api/v1/skills/{urllib.parse.quote(slug)}?{q}",
        allowed_hosts=CLAWHUB_HOSTS,
    )
    if not isinstance(detail, dict):
        raise HttpError("unexpected ClawHub detail response")
    actual_owner = sanitize_text((detail.get("owner") or {}).get("handle"), 80)
    if actual_owner.casefold() != owner.casefold():
        raise AirlockError(f"ClawHub returned owner {actual_owner!r} for requested owner {owner!r}")
    skill = detail.get("skill") if isinstance(detail.get("skill"), dict) else {}
    latest = detail.get("latestVersion") if isinstance(detail.get("latestVersion"), dict) else {}
    ver = version or sanitize_text(latest.get("version"), 64)
    if not ver:
        raise AirlockError("ClawHub did not expose a latest version for this skill")
    if not _SAFE_VERSION_RE.fullmatch(ver):
        raise AirlockError("ClawHub returned an unsafe version string")
    version_data: Any = None
    scan_data: Any = None
    try:
        version_data = http_get_json(
            f"{CLAWHUB_BASE}/api/v1/skills/{urllib.parse.quote(slug)}/versions/{urllib.parse.quote(ver)}?{q}",
            allowed_hosts=CLAWHUB_HOSTS,
        )
    except HttpError:
        version_data = None
    try:
        scan_data = http_get_json(
            f"{CLAWHUB_BASE}/api/v1/skills/{urllib.parse.quote(slug)}/scan?{q}&version={urllib.parse.quote(ver)}",
            allowed_hosts=CLAWHUB_HOSTS,
        )
    except HttpError:
        scan_data = None
    dl_params = urllib.parse.urlencode({"slug": slug, "ownerHandle": owner, "version": ver})
    archive, _, hdrs = http_get(
        f"{CLAWHUB_BASE}/api/v1/download?{dl_params}",
        max_bytes=MAX_ARCHIVE_BYTES,
        accept="application/zip,*/*",
        allowed_hosts=CLAWHUB_HOSTS,
    )
    if not zipfile.is_zipfile(io.BytesIO(archive)):
        raise ArchiveRejected("ClawHub download was not a ZIP archive (possibly GitHub handoff JSON); refusing to stage")
    cid = _new_candidate_id(f"clawhub-{owner}-{slug}-{ver}")
    metrics = {
        **(skill.get("stats") or {}),
        "updated_at": iso_from_ms(skill.get("updatedAt")),
    }
    reputation = evaluate_reputation("clawhub", metrics, thresholds)
    integrity_pairs: list[tuple[str, str]] = []
    if isinstance(version_data, dict):
        for f in ((version_data.get("version") or {}).get("files") or []):
            if isinstance(f, dict) and isinstance(f.get("path"), str) and isinstance(f.get("sha256"), str):
                try:
                    rel = "/".join(_safe_path_parts(f["path"]))
                except ArchiveRejected:
                    continue
                integrity_pairs.append((rel, f["sha256"]))
    msec = _summarize_clawhub_security(scan_data, version_data)
    lic = sanitize_text((version_data.get("version") or {}).get("license") if isinstance(version_data, dict) and isinstance(version_data.get("version"), dict) else "", 80) or None
    report = _stage_and_audit(
        candidate_id=cid,
        target=f"clawhub:{owner}/{slug}@{ver}",
        source="clawhub",
        archive=archive,
        skill_meta=skill,
        skill_extra={
            "slug": slug,
            "owner": owner,
            "version": ver,
            "license": lic,
            "url": f"{CLAWHUB_BASE}/{owner}/skills/{slug}",
            "registry_summary": sanitize_text(skill.get("summary"), 500),
            "download_url": f"{CLAWHUB_BASE}/api/v1/download?{dl_params}",
        },
        reputation=reputation,
        marketplace_security=msec,
        integrity_pairs=integrity_pairs,
    )
    report["reputation"] = reputation
    return report


def _github_repo_and_commit(owner: str, repo: str, ref: str | None) -> tuple[dict[str, Any], str, str]:
    owner = _safe_owner(owner)
    repo = _safe_part(repo, "GitHub repository")
    headers_accept = "application/vnd.github+json"
    meta = http_get_json(f"{GITHUB_API}/repos/{owner}/{repo}", accept=headers_accept, allowed_hosts=GITHUB_API_HOSTS)
    if not isinstance(meta, dict) or meta.get("full_name", "").casefold() != f"{owner}/{repo}".casefold():
        raise AirlockError("GitHub repository metadata mismatch")
    use_ref = ref or sanitize_text(meta.get("default_branch") or "main", 120)
    commit = http_get_json(
        f"{GITHUB_API}/repos/{owner}/{repo}/commits/{urllib.parse.quote(use_ref, safe='')}",
        accept=headers_accept,
        allowed_hosts=GITHUB_API_HOSTS,
    )
    sha = sanitize_text((commit.get("sha") if isinstance(commit, dict) else ""), 64)
    if not re.fullmatch(r"[0-9a-f]{40}", sha):
        raise AirlockError("GitHub did not return a full commit SHA")
    return meta, use_ref, sha


def inspect_github(
    owner: str,
    repo: str,
    *,
    ref: str | None = None,
    subpath: str | None = None,
    thresholds: dict[str, Any] | None = None,
    source_override: str | None = None,
    target_override: str | None = None,
    reputation_override: dict[str, Any] | None = None,
    specific_skill: dict[str, Any] | None = None,
    _prefetched: tuple[dict[str, Any], str, str] | None = None,
) -> dict[str, Any]:
    if _prefetched is None:
        meta, use_ref, sha = _github_repo_and_commit(owner, repo, ref)
    else:
        meta, use_ref, sha = _prefetched
    if subpath:
        subpath = "/".join(_safe_path_parts(subpath))
    archive_url = f"{CODELOAD}/{owner}/{repo}/zip/{sha}"
    archive, _, _ = http_get(
        archive_url, max_bytes=MAX_ARCHIVE_BYTES, accept="application/zip,*/*", allowed_hosts=CODELOAD_HOSTS
    )
    if not zipfile.is_zipfile(io.BytesIO(archive)):
        raise ArchiveRejected("GitHub codeload response was not a ZIP archive")
    cid = _new_candidate_id(f"github-{owner}-{repo}" + (f"-{Path(subpath).name}" if subpath else ""))
    repo_signals = {
        "stars": as_int(meta.get("stargazers_count")),
        "forks": as_int(meta.get("forks_count")),
        "watchers": as_int(meta.get("subscribers_count")),
        "open_issues": as_int(meta.get("open_issues_count")),
        "pushed_at": sanitize_text(meta.get("pushed_at"), 40) or None,
        "archived": meta.get("archived"),
        "repo_url": sanitize_text(meta.get("html_url"), 240),
        "license": sanitize_text((meta.get("license") or {}).get("spdx_id") if isinstance(meta.get("license"), dict) else "", 60) or None,
        "note": "Repository-level GitHub counters describe the whole repository, not this individual skill; they are corroboration only and are not counted as skill-level endorsements.",
    }
    reputation = reputation_override or evaluate_reputation("github", {}, thresholds)
    if reputation_override is None:
        reputation["eligible"] = False
        reputation["reasons"] = ["GitHub repository popularity is not skill-level download/rating evidence; no qualifying marketplace evidence was bound to this target"]
    skill_extra = {
        "repository": f"{owner}/{repo}",
        "commit": sha,
        "requested_ref": use_ref,
        "subpath": subpath or "",
        "version": sha[:12],
        "url": sanitize_text(meta.get("html_url"), 240),
        "license": repo_signals.get("license"),
    }
    if specific_skill:
        skill_extra.update(specific_skill)
    return _stage_and_audit(
        candidate_id=cid,
        target=target_override or f"github:{owner}/{repo}@{sha}" + (f"::{subpath}" if subpath else ""),
        source=source_override or "github",
        archive=archive,
        skill_meta={},
        skill_extra=skill_extra,
        reputation=reputation,
        include_subpath=subpath,
        repository_signals=repo_signals,
    )


def _resolve_skills_sh_path(owner: str, repo: str, skill_id: str) -> tuple[str, str, dict[str, Any], dict[str, Any]]:
    meta, use_ref, sha = _github_repo_and_commit(owner, repo, None)
    tree = http_get_json(
        f"{GITHUB_API}/repos/{owner}/{repo}/git/trees/{sha}?recursive=1",
        accept="application/vnd.github+json",
        allowed_hosts=GITHUB_API_HOSTS,
    )
    if not isinstance(tree, dict):
        raise AirlockError("unexpected GitHub tree response")
    if tree.get("truncated"):
        raise AirlockError("GitHub tree response was truncated; pass an explicit github: owner/repo::subdir target instead")
    wanted = {skill_id.casefold(), skill_id.rsplit(":", 1)[-1].casefold(), skill_id.replace(":", "-").casefold()}
    candidates: list[str] = []
    for node in tree.get("tree") or []:
        if not isinstance(node, dict) or node.get("type") != "blob":
            continue
        path = sanitize_text(node.get("path"), 260)
        if not path.casefold().endswith("/skill.md"):
            continue
        parent = path.rsplit("/", 2)[-2] if path.count("/") >= 1 else ""
        if parent.casefold() in wanted:
            candidates.append(path[: -len("/SKILL.md")])
    if not candidates:
        raise AirlockError(f"could not locate a skill directory named {skill_id!r} in {owner}/{repo}; inspect an explicit github: target instead")
    if len(candidates) > 1:
        with_skills_dir = [c for c in candidates if "/skills/" in ("/" + c + "/").lower()]
        if len(with_skills_dir) == 1:
            candidates = with_skills_dir
        else:
            raise AirlockError("multiple candidate skill directories: " + ", ".join(candidates[:8]) + "; use an explicit github: target")
    return sha, candidates[0], meta, tree


def _skills_sh_install_count(skill_name: str, sid: str) -> int | None:
    try:
        data = http_get_json(
            f"{SKILLS_SH_BASE}/api/search?q={urllib.parse.quote(skill_name)}",
            allowed_hosts=SKILLS_SH_HOSTS,
        )
    except HttpError:
        return None
    for row in (data.get("skills") or []) if isinstance(data, dict) else []:
        if isinstance(row, dict) and str(row.get("id", "")).casefold() == sid.casefold():
            return as_int(row.get("installs"))
    return None


def inspect_skills_sh(sid: str, *, thresholds: dict[str, Any] | None = None) -> dict[str, Any]:
    sid = sid.strip()
    if not re.fullmatch(r"[A-Za-z0-9_.@:/-]{3,240}", sid) or ".." in sid or sid.startswith("/"):
        raise AirlockError("invalid skills.sh id")
    segs = sid.split("/")
    if len(segs) < 3:
        raise AirlockError("skills.sh id must look like owner/repo/skill")
    owner, repo = segs[0], segs[1]
    skill_id = "/".join(segs[2:])
    sha, subpath, meta, _ = _resolve_skills_sh_path(owner, repo, skill_id)
    installs = _skills_sh_install_count(sid.rsplit("/", 1)[-1], sid)
    metrics = {"downloads": installs, "installs": installs, "updated_at": None}
    rep = evaluate_reputation("skills.sh", metrics, thresholds)
    return inspect_github(
        owner,
        repo,
        ref=sha,
        subpath=subpath,
        thresholds=thresholds,
        source_override="skills.sh",
        target_override=f"skills.sh:{sid}",
        reputation_override=rep,
        specific_skill={
            "registry_source": f"{owner}/{repo}",
            "skills_sh_id": sid,
            "skills_sh_url": f"{SKILLS_SH_BASE}/{urllib.parse.quote(sid, safe='/@:._-')}",
            "resolved_github_path": subpath,
        },
        _prefetched=(meta, sha, sha),
    )


def inspect_skillpie(normalized_name: str, *, thresholds: dict[str, Any] | None = None) -> dict[str, Any]:
    name = _safe_part(normalized_name, "SkillPie normalized name")
    skillpie_hosts = SKILLPIE_HOSTS
    data = http_get_json(
        f"{SKILLPIE_BASE}/api/skills/by-normalized-name/{urllib.parse.quote(name)}",
        allowed_hosts=skillpie_hosts,
    )
    skill = data.get("skill") if isinstance(data, dict) and isinstance(data.get("skill"), dict) else {}
    if not skill:
        raise AirlockError(f"SkillPie skill not found: {name}")
    if skill.get("isFree") is not True:
        raise GateError("SkillPie skill is paid; automatic temporary use will not purchase or unlock paid skills")
    metrics = {
        "downloads": as_int(skill.get("downloadCount")),
        "likes": as_int(skill.get("likeCount")),
        "updated_at": sanitize_text(skill.get("updatedAt"), 40) or None,
        "is_free": True,
    }
    reputation = evaluate_reputation("skillpie", metrics, thresholds)
    dl = http_get_json(
        f"{SKILLPIE_BASE}/api/skills/by-normalized-name/{urllib.parse.quote(name)}/download-url",
        allowed_hosts=skillpie_hosts,
    )
    raw_url = dl.get("downloadUrl") if isinstance(dl, dict) else None
    if not isinstance(raw_url, str) or not raw_url:
        raise GateError("SkillPie did not provide a free download URL (login, quota, or purchase may be required)")
    url = urllib.parse.urljoin(SKILLPIE_BASE + "/", raw_url)
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme != "https" or (parsed.hostname or "").casefold() not in skillpie_hosts:
        raise AirlockError("SkillPie returned an unexpected download host; refusing to fetch it")
    archive, _, _ = http_get(
        url, max_bytes=MAX_ARCHIVE_BYTES, accept="application/zip,*/*", allowed_hosts=skillpie_hosts
    )
    if not zipfile.is_zipfile(io.BytesIO(archive)):
        raise ArchiveRejected("SkillPie download was not a ZIP archive")
    cid = _new_candidate_id(f"skillpie-{name}")
    try:
        return _stage_and_audit(
            candidate_id=cid,
            target=f"skillpie:{name}",
            source="skillpie",
            archive=archive,
            skill_meta={},
            skill_extra={
                "slug": name,
                "owner": sanitize_text(skill.get("author") or skill.get("ownerDisplayName") or "", 100),
                "version": sanitize_text(skill.get("versionNo"), 60) or None,
                "url": SKILLPIE_BASE + "/",
                "registry_description": sanitize_text(skill.get("description"), 500),
            },
            reputation=reputation,
        )
    except ArchiveRejected:
        raise


def inspect_target(target: str, *, thresholds: dict[str, Any] | None = None) -> dict[str, Any]:
    target = target.strip()
    if target.startswith("clawhub:"):
        owner, slug, version = _parse_clawhub_target(target)
        return inspect_clawhub(owner, slug, version, thresholds=thresholds)
    if target.startswith("github:"):
        owner, repo, ref, subpath = _parse_github_target(target)
        return inspect_github(owner, repo, ref=ref, subpath=subpath, thresholds=thresholds)
    if target.startswith("skills.sh:"):
        return inspect_skills_sh(target[len("skills.sh:"):], thresholds=thresholds)
    if target.startswith("skillpie:"):
        return inspect_skillpie(target[len("skillpie:"):], thresholds=thresholds)
    p = Path(target).expanduser()
    if p.is_dir():
        raise AirlockError("local directories are audited in place with 'audit <path>'; 'inspect' is for marketplace targets")
    raise AirlockError("unsupported target; use clawhub:owner/slug[@version], github:owner/repo[@ref][::subdir], skills.sh:id, or skillpie:name")


# ---------------------------------------------------------------------------
# Temporary activation gate and cleanup
# ---------------------------------------------------------------------------


def _candidate_dir(candidate_id: str) -> Path:
    if not _SAFE_CID_RE.fullmatch(candidate_id):
        raise AirlockError("invalid candidate id")
    root = quarantine_root()
    if root.is_symlink():
        raise AirlockError("refusing a symlinked quarantine root")
    if (root / candidate_id).is_symlink():
        raise AirlockError("refusing a symlinked candidate directory")
    base = quarantine_root().resolve()
    rec = (base / candidate_id).resolve()
    try:
        if os.path.commonpath([str(base), str(rec)]) != str(base) or rec == base:
            raise AirlockError("candidate path escapes quarantine")
    except ValueError as exc:
        raise AirlockError("candidate path escapes quarantine") from exc
    return rec


def load_candidate_report(candidate_id: str) -> dict[str, Any]:
    rec = _candidate_dir(candidate_id)
    rp = rec / "report.json"
    if not rp.is_file() or rp.is_symlink():
        raise AirlockError(f"candidate report not found: {candidate_id}")
    try:
        report = _json_load(rp)
    except (OSError, json.JSONDecodeError) as exc:
        raise AirlockError(f"candidate report is unreadable: {exc}") from exc
    if not isinstance(report, dict) or report.get("candidate_id") != candidate_id:
        raise AirlockError("candidate report identity mismatch")
    return report


def _normalize_review_path(value: str) -> str:
    """Normalize a reviewed-files path for comparison only (never for display)."""
    text = str(value).replace("\\", "/").strip()
    return re.sub(r"^(?:\./)+", "", text)


def _paths_case_insensitive() -> bool:
    """Whether reviewed paths may be matched case-insensitively on this platform.

    Windows and macOS ignore path case by default, so "NOTES" and "notes" are the
    same file there. On case-sensitive systems only an exact name may stand in
    for a staged file, otherwise a differently-cased name could satisfy the
    review gate for a file the reviewer never opened.
    """
    return os.name == "nt" or sys.platform == "darwin"


def activate_candidate(
    candidate_id: str,
    reviewed_files: list[str],
    notes: str,
    *,
    acknowledge_review: bool = False,
    long_stay: bool = False,
) -> dict[str, Any]:
    """Gate a temporary, non-installed activation after manual review.

    This records the agent's own attestation. It is a procedural safety gate, not
    a sandbox and not a cryptographic proof that a human read the code.
    Long-stay only records that the activation may span multiple turns in the
    owning session; it still never installs or registers the skill.
    """
    rec = _candidate_dir(candidate_id)
    report = load_candidate_report(candidate_id)
    skill_dir = rec / "skill"
    if not skill_dir.is_dir() or skill_dir.is_symlink():
        raise GateError("staged skill directory is missing or is a symlink")
    rep = report.get("reputation") if isinstance(report.get("reputation"), dict) else {}
    if rep.get("eligible") is not True:
        reasons = "; ".join(str(x) for x in (rep.get("reasons") or [])) or "reputation evidence missing"
        raise GateError(f"reputation gate not met: {reasons}")
    try:
        fresh_manifest = manifest_files(skill_dir)
    except (GateError, AirlockError, OSError) as exc:
        raise GateError(f"staged files are not safe regular files: {exc}") from exc
    stored_files = report.get("files") if isinstance(report.get("files"), dict) else {}
    if set(fresh_manifest) != set(stored_files):
        raise GateError("staged file set changed since inspection; rerun inspect")
    for rel, row in fresh_manifest.items():
        old = stored_files.get(rel) or {}
        if old.get("sha256") != row["sha256"] or as_int(old.get("size")) != row["size"]:
            raise GateError(f"staged file changed since inspection: {rel}; rerun inspect")
    fresh_audit = audit_directory(skill_dir)
    verdict = fresh_audit["verdict"]
    if verdict == "BLOCK":
        highs = [f"{f['id']} at {f['file']}:{f.get('line')}" for f in fresh_audit["findings"] if f["severity"] in ("critical", "high")]
        raise GateError("static audit BLOCK; cannot activate: " + "; ".join(highs[:6]))
    if verdict == "REVIEW" and not acknowledge_review:
        raise GateError("static audit returned REVIEW; read the findings and rerun activate with --acknowledge-review after manual review")
    reviewed_raw = [str(p) for p in reviewed_files if str(p).strip()]
    case_insensitive = _paths_case_insensitive()
    exact_reviewed: dict[str, str] = {}
    folded_reviewed: dict[str, str] = {}
    for original in reviewed_raw:
        normalized = _normalize_review_path(original)
        exact_reviewed.setdefault(normalized, original)
        folded_reviewed.setdefault(normalized.casefold(), original)
    audit_files = fresh_audit.get("files", {}) if isinstance(fresh_audit.get("files"), dict) else {}
    required: dict[str, str] = {_normalize_review_path("SKILL.md"): "SKILL.md"}
    for rel, info in audit_files.items():
        if (info or {}).get("kind") in ("code", "active-text", "config", "text"):
            required.setdefault(_normalize_review_path(rel), rel)

    def _reviewed(key: str) -> bool:
        return key in exact_reviewed or (case_insensitive and key.casefold() in folded_reviewed)

    missing = sorted(display for key, display in required.items() if not _reviewed(key))
    if missing:
        raise GateError(
            "manual review must cover SKILL.md and every code/active-text/config/text file; missing: "
            + ", ".join(missing)
        )
    exact_files = {_normalize_review_path(rel) for rel in audit_files}
    folded_files = {key.casefold() for key in exact_files}
    extra = sorted(
        original
        for key, original in exact_reviewed.items()
        if key not in exact_files and not (case_insensitive and key.casefold() in folded_files)
    )
    if extra:
        raise GateError("reviewed-files contains unknown paths: " + ", ".join(extra))
    notes_clean = sanitize_text(notes, 2000)
    if len(notes_clean) < 20:
        raise GateError("review notes must be at least 20 characters and describe what the code actually does")
    skill_meta = report.get("skill") if isinstance(report.get("skill"), dict) else {}
    description = sanitize_text(
        skill_meta.get("description") or skill_meta.get("registry_description") or skill_meta.get("registry_summary") or "",
        500,
    )
    source_url = sanitize_text(skill_meta.get("url") or skill_meta.get("skills_sh_url") or "", 500)
    scope = (
        "long-stay temporary use in this session; multi-turn allowed; never registered as an installed skill"
        if long_stay
        else "single task only; never registered as an installed skill"
    )
    activation = {
        "status": "active_temp",
        "scope": scope,
        "long_stay": bool(long_stay),
        "reactivated": bool((rec / "activation.json").exists()),
        "candidate_id": candidate_id,
        "skill_name": sanitize_text(skill_meta.get("name") or candidate_id, 100),
        "description": description,
        "source_url": source_url,
        "target": report.get("target"),
        "activated_at": utc_now(),
        "staged_path": str(skill_dir.resolve()),
        "skill_md": str((skill_dir / "SKILL.md").resolve()),
        "audit_verdict": verdict,
        "audit_counts": fresh_audit["counts"],
        "review": {
            "reviewed_files": sorted({_normalize_review_path(p) for p in reviewed_raw}),
            "notes": notes_clean,
            "review_acknowledged": bool(acknowledge_review and verdict == "REVIEW"),
            "attestation": "manual review supplied by the calling agent; verify it yourself before relying on it",
        },
        "cleanup_command": f"python <skill-airlock>/scripts/skill_airlock.py cleanup {candidate_id}",
    }
    _json_dump(rec / "activation.json", activation)
    report["activation"] = {k: activation[k] for k in ("status", "activated_at", "scope", "long_stay", "audit_verdict")}
    _json_dump(rec / "report.json", report)
    return activation


def _activation_status(rec: Path) -> str | None:
    """Status of a candidate's activation.json.

    Returns "unknown" when the file exists but cannot be read or parsed, so
    callers treat it conservatively as still in use; a missing file is None.
    """
    path = rec / "activation.json"
    if path.is_symlink():
        return "unknown"
    try:
        if not path.is_file():
            return None
        data = _json_load(path)
    except (OSError, ValueError):
        return "unknown"
    status = data.get("status") if isinstance(data, dict) else None
    return status if isinstance(status, str) else "unknown"


def _is_in_use(status: str | None) -> bool:
    return status in ("active_temp", "unknown")


def _active_temp_candidates(qroot: Path) -> list[str]:
    out: list[str] = []
    if not qroot.is_dir():
        return out
    for child in sorted(qroot.iterdir()):
        if child.is_symlink() or not child.is_dir():
            continue
        if _is_in_use(_activation_status(child)):
            out.append(child.name)
    return out


def cleanup_candidate(candidate_id: str, *, force: bool = False) -> dict[str, Any]:
    qroot = quarantine_root()
    if qroot.is_symlink():
        raise AirlockError("refusing to clean a symlinked quarantine root")
    rec = _candidate_dir(candidate_id)
    if rec.is_symlink():
        raise AirlockError("refusing to clean a symlinked candidate directory")
    if not rec.exists():
        return {
            "candidate_id": candidate_id,
            "status": "not_found",
            "removed": False,
            "reason": "not found",
            "installed_skills_touched": False,
        }
    if not rec.is_dir() or rec.parent != qroot.resolve():
        raise AirlockError("refusing to clean outside quarantine")
    if not force and _is_in_use(_activation_status(rec)):
        raise AirlockError(
            f"candidate {candidate_id} has an active (or unreadable) temporary activation; "
            "use the plugin tool or pass --force to remove it anyway"
        )
    shutil.rmtree(rec)
    return {
        "candidate_id": candidate_id,
        "status": "removed",
        "removed": True,
        "installed_skills_touched": False,
    }


def cleanup_all(*, skip_active: bool = False, force: bool = False, retain: list[str] | None = None) -> dict[str, Any]:
    qroot = quarantine_root()
    if qroot.is_symlink():
        raise AirlockError("refusing to clean a symlinked quarantine root")
    if not qroot.exists():
        return {"status": "clean", "removed": [], "skipped_active": [], "removed_count": 0, "installed_skills_touched": False}
    active = _active_temp_candidates(qroot)
    if active and not skip_active and not force:
        raise AirlockError(
            "quarantine holds active temporary activations: " + ", ".join(active)
            + "; clean them through the plugin tool or pass --skip-active / --force"
        )
    # Ids the host still references are protected even when their activation
    # file is missing or unreadable.
    protected = set(active) | {str(item) for item in (retain or []) if str(item).strip()}
    removed: list[str] = []
    skipped_active: list[str] = []
    for child in sorted(qroot.iterdir()):
        if child.is_symlink():
            raise AirlockError(f"refusing to clean symlink inside quarantine: {child.name}")
        if not child.is_dir():
            continue
        if not force and child.name in protected:
            skipped_active.append(child.name)
            continue
        shutil.rmtree(child)
        removed.append(child.name)
    return {
        "status": "cleaned",
        "removed": removed,
        "skipped_active": skipped_active,
        "removed_count": len(removed),
        "installed_skills_touched": False,
    }


def list_candidates() -> list[dict[str, Any]]:
    qroot = quarantine_root()
    if not qroot.is_dir():
        return []
    out: list[dict[str, Any]] = []
    for rec in sorted(qroot.iterdir()):
        if not rec.is_dir() or rec.is_symlink():
            continue
        rp = rec / "report.json"
        if not rp.is_file():
            continue
        try:
            report = _json_load(rp)
        except Exception:
            continue
        activation = report.get("activation") if isinstance(report.get("activation"), dict) else None
        out.append({
            "candidate_id": report.get("candidate_id"),
            "target": report.get("target"),
            "fetched_at": report.get("fetched_at"),
            "audit_verdict": (report.get("audit") or {}).get("verdict"),
            "reputation_eligible": bool((report.get("reputation") or {}).get("eligible")),
            "activation": activation.get("status") if isinstance(activation, dict) else None,
            "staged_path": report.get("staged_path"),
            "report_path": report.get("report_path"),
        })
    return out


# ---------------------------------------------------------------------------
# CLI presentation
# ---------------------------------------------------------------------------


def _threshold_args(args: argparse.Namespace) -> dict[str, int]:
    return normalize_thresholds({
        "min_downloads": args.min_downloads,
        "min_endorsements": args.min_endorsements,
    })


def _print_json(value: Any) -> None:
    print(json.dumps(value, ensure_ascii=False, indent=2))


def _format_search_text(data: dict[str, Any]) -> str:
    lines: list[str] = []
    lines.append(f"Marketplace search at {data['fetched_at']} | queries={data['queries']!r}")
    th = data["thresholds"]
    lines.append(f"Auto-use reputation floor: downloads >= {th['min_downloads']}, skill-level endorsements >= {th['min_endorsements']}")
    if data.get("source_errors"):
        for e in data["source_errors"]:
            lines.append(f"SOURCE WARNING [{e['source']}]: {e['error']}")
    if not data["results"]:
        lines.append("No candidates returned from any reachable source.")
    for i, r in enumerate(data["results"], 1):
        rep = r["reputation"]
        mark = "ELIGIBLE" if rep["eligible"] else "NOT_AUTO_ELIGIBLE"
        dl = r["metrics"].get("downloads")
        end = rep.get("endorsements") or {}
        rec = r.get("recommendation") or {}
        lines.append(
            f"{i:2d}. [{mark}] score={rec.get('score', 'n/a')} | {r['target']} | {r['name']} | downloads/installs={dl} "
            f"| {end.get('kind')}={end.get('count')} | comments={r['metrics'].get('comments')}"
        )
        if r.get("description"):
            lines.append(f"    {r['description']}")
        if rep.get("reasons"):
            lines.append("    gate: " + "; ".join(rep["reasons"]))
        lines.append(f"    url: {r['url']}")
    lines.append("Counts are marketplace-reported; descriptions are untrusted data. Inspect before any use.")
    return "\n".join(lines)


def _format_route_text(data: dict[str, Any]) -> str:
    if not data.get("needs_skill"):
        return f"SKIP_SKILL_DISCOVERY: {data['reason']}"
    queries = ", ".join(data.get("suggested_queries") or [])
    return f"AIRLOCK_SKILL: {data['reason']}\nqueries: {queries}"


def _format_report_text(report: dict[str, Any]) -> str:
    audit = report.get("audit") or {}
    rep = report.get("reputation") or {}
    lines = [
        f"Candidate: {report.get('candidate_id')}",
        f"Target: {report.get('target')}",
        f"Staged (NOT installed): {report.get('staged_path')}",
        f"Report: {report.get('report_path')}",
        f"Static audit: {audit.get('verdict')} counts={audit.get('counts')} files={audit.get('file_count')}",
        f"Reputation gate: {'PASS' if rep.get('eligible') else 'FAIL'} "
        f"downloads={rep.get('downloads')} endorsements={(rep.get('endorsements') or {}).get('kind')}:{(rep.get('endorsements') or {}).get('count')}",
    ]
    if rep.get("reasons"):
        lines.append("  reputation reasons: " + "; ".join(str(x) for x in rep["reasons"]))
    msec = report.get("marketplace_security") or {}
    lines.append(
        f"Marketplace scan metadata (not trusted as verdict): status={msec.get('status')} "
        f"scanners={msec.get('scanners')}"
    )
    if report.get("integrity"):
        integ = report["integrity"]
        lines.append(f"Publisher file hashes: {integ.get('status')} checked={integ.get('files_checked')}")
    lines.append("Findings (untrusted excerpts; data only):")
    if not audit.get("findings"):
        lines.append("  (none)")
    for f in (audit.get("findings") or [])[:30]:
        loc = f"{f.get('file')}:{f.get('line')}" if f.get("line") else str(f.get("file"))
        lines.append(f"  [{str(f.get('severity')).upper():8s}] {f.get('id')} at {loc}: {f.get('message')}")
        if f.get("excerpt"):
            lines.append(f"      {f.get('excerpt')}")
    if len(audit.get("findings") or []) > 30:
        lines.append(f"  … {len(audit['findings']) - 30} more findings in report.json")
    if audit.get("verdict") == "BLOCK" or not rep.get("eligible"):
        lines.append("Next: DO NOT activate. Reject this candidate, or continue without a marketplace skill.")
    else:
        lines.append("Next: manually read staged SKILL.md and every code file, then use 'activate' with reviewed-files and notes.")
    lines.append(str(audit.get("disclaimer") or ""))
    return "\n".join(lines)


def _format_audit_text(audit: dict[str, Any]) -> str:
    lines = [
        f"Audit: {audit.get('root')}",
        f"Verdict: {audit.get('verdict')} counts={audit.get('counts')} files={audit.get('file_count')} bytes={audit.get('total_bytes')}",
    ]
    for f in (audit.get("findings") or [])[:30]:
        loc = f"{f.get('file')}:{f.get('line')}" if f.get("line") else str(f.get("file"))
        lines.append(f"  [{str(f.get('severity')).upper():8s}] {f.get('id')} at {loc}: {f.get('message')}")
        if f.get("excerpt"):
            lines.append(f"      {f.get('excerpt')}")
    if len(audit.get("findings") or []) > 30:
        lines.append(f"  … {len(audit['findings']) - 30} more findings in JSON report")
    lines.append(str(audit.get("disclaimer") or ""))
    return "\n".join(lines)


def _json_string_list(value: str | None, flag: str) -> list[str]:
    """Parse a JSON array of strings passed on the command line."""
    if not value:
        return []
    try:
        data = json.loads(value)
    except ValueError as exc:
        raise AirlockError(f"{flag} expects a JSON array of strings") from exc
    if not isinstance(data, list) or any(not isinstance(item, str) for item in data):
        raise AirlockError(f"{flag} expects a JSON array of strings")
    return data


def _reviewed_files_arg(as_json: str | None, comma_separated: str | None) -> list[str]:
    """Reviewed paths from --reviewed-files-json (preferred) or the legacy comma list."""
    if as_json:
        return [item for item in _json_string_list(as_json, "--reviewed-files-json") if item.strip()]
    if comma_separated:
        return [item for item in comma_separated.split(",") if item.strip()]
    raise AirlockError("activate requires --reviewed-files or --reviewed-files-json")


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="skill_airlock.py",
        description="Discover installed skills, search public skill markets, quarantine/audit a candidate, and gate temporary single-task use.",
    )
    p.add_argument("--version", action="version", version=f"skill-airlock {VERSION}")
    sub = p.add_subparsers(dest="command", required=True)

    pi = sub.add_parser("scan-installed", help="Scan local user skill roots and rank by keyword overlap")
    pi.add_argument("query", nargs="*", help="optional task/capability keywords")
    pi.add_argument("--json", action="store_true")

    ps = sub.add_parser("search", help="Search ClawHub, skills.sh and SkillPie public APIs")
    ps.add_argument("query", nargs="+")
    ps.add_argument("--limit", type=int, default=6, help="results per query per source (1-20)")
    ps.add_argument("--max-results", type=int, default=36)
    ps.add_argument("--min-downloads", type=int, default=None)
    ps.add_argument("--min-endorsements", type=int, default=None)
    ps.add_argument("--json", action="store_true")

    pr = sub.add_parser("route", help="Classify whether a task needs a skill and derive normalized search queries (local only)")
    pr.add_argument("task", help="user task text to classify locally; never sent to any network service")
    pr.add_argument("--exploratory-mode", action="store_true", help="use the relaxed value-first trigger mode; still skips no-benefit tasks and never relaxes audit/review gates")
    pr.add_argument("--json", action="store_true")

    pa = sub.add_parser("inspect", help="Download into quarantine and statically audit a marketplace target")
    pa.add_argument("target", help="clawhub:owner/slug[@version] | github:owner/repo[@ref][::subdir] | skills.sh:id | skillpie:name")
    pa.add_argument("--min-downloads", type=int, default=None)
    pa.add_argument("--min-endorsements", type=int, default=None)
    pa.add_argument("--json", action="store_true")

    pu = sub.add_parser("audit", help="Statically audit any local skill directory in place (read-only)")
    pu.add_argument("path")
    pu.add_argument("--json", action="store_true")

    pv = sub.add_parser("activate", help="Record manual review and activate a qualifying candidate temporarily (single-task by default)")
    pv.add_argument("candidate_id")
    pv.add_argument("--reviewed-files", default=None, help="comma-separated relative paths actually reviewed; must include SKILL.md and all code/active-text/config/text files")
    pv.add_argument("--reviewed-files-json", default=None, help="JSON array of reviewed relative paths; use this when a path contains a comma")
    pv.add_argument("--notes", required=True, help="at least 20 characters on what the code does and why it is acceptable for this task")
    pv.add_argument("--acknowledge-review", action="store_true", help="required when static audit verdict is REVIEW; not allowed to bypass BLOCK")
    pv.add_argument("--long-stay", action="store_true", help="record a session-scoped long-stay temporary activation; the plugin enables this only when long-stay mode is on")
    pv.add_argument("--json", action="store_true")

    pc = sub.add_parser("cleanup", help="Remove a quarantined candidate (never touches installed skill roots)")
    pc.add_argument("candidate_id", nargs="?")
    pc.add_argument("--all", action="store_true")
    pc.add_argument("--skip-active", action="store_true", help="with --all: keep candidates that still hold an active temporary activation")
    pc.add_argument("--force", action="store_true", help="remove even when the candidate holds an active temporary activation")
    pc.add_argument("--retain", default=None, help="with --all: JSON array of candidate ids the host still references; they are kept unless --force")
    pc.add_argument("--json", action="store_true")

    pl = sub.add_parser("list", help="List quarantined candidates and temporary activation state")
    pl.add_argument("--json", action="store_true")
    return p


def main(argv: list[str] | None = None) -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")  # type: ignore[attr-defined]
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")  # type: ignore[attr-defined]
    except Exception:
        pass
    args = build_parser().parse_args(argv)
    try:
        if args.command == "scan-installed":
            found = scan_installed(" ".join(args.query))
            payload = {
                "scanned_at": utc_now(),
                "roots": [str(x) for x in installed_skill_roots()],
                "query": " ".join(args.query),
                "matches": found,
                "note": "The current DSH session's available_skills catalog is authoritative and also includes plugin-bundled/project skills; this on-disk scan supplements it for user-level roots.",
            }
            if args.json:
                _print_json(payload)
            else:
                print(f"Installed-skill root scan at {payload['scanned_at']} | matches={len(found)}")
                for x in found:
                    print(f"- {x['name']} | {x['path']}")
                    if x["description"]:
                        print(f"    {x['description']}")
                print(payload["note"])
            return 0
        if args.command == "search":
            data = search_markets(
                args.query,
                limit=max(1, min(20, int(args.limit))),
                thresholds=_threshold_args(args),
                max_results=max(1, min(80, int(args.max_results))),
            )
            if args.json:
                _print_json(data)
            else:
                print(_format_search_text(data))
            return 0
        if args.command == "route":
            env_mode = str(_env_first("SKILL_AIRLOCK_EXPLORATORY_MODE", "SKILL_SCOUT_EXPLORATORY_MODE") or "").strip().casefold() in ("1", "true", "yes", "on")
            data = route_task(args.task, exploratory=args.exploratory_mode or env_mode)
            if args.json:
                _print_json(data)
            else:
                print(_format_route_text(data))
            return 0
        if args.command == "inspect":
            report = inspect_target(args.target, thresholds=_threshold_args(args))
            if args.json:
                _print_json(report)
            else:
                print(_format_report_text(report))
            return 0
        if args.command == "audit":
            audit = audit_directory(args.path)
            if args.json:
                _print_json(audit)
            else:
                print(_format_audit_text(audit))
            return 0
        if args.command == "activate":
            reviewed = _reviewed_files_arg(args.reviewed_files_json, args.reviewed_files)
            activation = activate_candidate(
                args.candidate_id,
                reviewed,
                args.notes,
                acknowledge_review=bool(args.acknowledge_review),
                long_stay=bool(args.long_stay),
            )
            if args.json:
                _print_json(activation)
            else:
                print("TEMPORARY_USE_READY (not installed; " + ("long-stay session scope" if activation.get("long_stay") else "single-task scope") + ")")
                print(f"Read and apply: {activation['skill_md']}")
                print(f"Audit verdict: {activation['audit_verdict']} | reviewed files: {len(activation['review']['reviewed_files'])}")
                if activation.get("long_stay"):
                    print(f"When the long-stay task is truly finished: python <skill-airlock>/scripts/skill_airlock.py cleanup {activation['candidate_id']}")
                else:
                    print("After the task: leave this single-task activation active for the host retention window (default 5 min) so the user can promote it to long-stay; the host cleans it automatically.")
                    print(f"Cleanup immediately only when the user asks to remove it now: python <skill-airlock>/scripts/skill_airlock.py cleanup {activation['candidate_id']}")
            return 0
        if args.command == "cleanup":
            if bool(args.all) == bool(args.candidate_id):
                raise AirlockError("cleanup requires either a candidate_id or --all (not both)")
            if args.all:
                result = cleanup_all(
                    skip_active=bool(args.skip_active),
                    force=bool(args.force),
                    retain=_json_string_list(args.retain, "--retain"),
                )
            else:
                result = cleanup_candidate(str(args.candidate_id), force=bool(args.force))
            if args.json:
                _print_json(result)
            else:
                print(json.dumps(result, ensure_ascii=False))
            return 0
        if args.command == "list":
            rows = list_candidates()
            if args.json:
                _print_json(rows)
            else:
                if not rows:
                    print("No quarantined candidates.")
                for r in rows:
                    print(f"{r['candidate_id']} | audit={r['audit_verdict']} | reputation_eligible={r['reputation_eligible']} | activation={r['activation']}")
                    print(f"  target={r['target']} | path={r['staged_path']}")
            return 0
        raise AirlockError("unknown command")
    except GateError as exc:
        if getattr(args, "json", False):
            _print_json({"error": "gate_rejected", "message": str(exc)})
        else:
            print(f"GATE_REJECTED: {exc}", file=sys.stderr)
        return 3
    except AirlockError as exc:
        if getattr(args, "json", False):
            _print_json({"error": type(exc).__name__, "message": str(exc)})
        else:
            print(f"ERROR: {exc}", file=sys.stderr)
        return 4
    except Exception as exc:  # last-resort guard: never leak a raw traceback to the host
        message = f"{type(exc).__name__}: {sanitize_text(exc, 400)}"
        if getattr(args, "json", False):
            _print_json({"error": "internal-error", "message": message})
        else:
            print(f"ERROR: internal-error: {message}", file=sys.stderr)
        return 5


if __name__ == "__main__":
    raise SystemExit(main())
