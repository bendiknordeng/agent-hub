import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const HOME = os.homedir();
const GH_BIN = fs.existsSync("/opt/homebrew/bin/gh") ? "/opt/homebrew/bin/gh" : "gh";
const DEPOT_BIN = fs.existsSync("/opt/homebrew/bin/depot") ? "/opt/homebrew/bin/depot" : "depot";
const GIT_BIN = fs.existsSync("/opt/homebrew/bin/git") ? "/opt/homebrew/bin/git" : "git";

// Linear project codes look like "P-PRO-212"; the lookbehind keeps them from being read as issue PRO-212.
const ISSUE_KEY_RE = /(?<!\b[Pp]-)\b([A-Za-z]{2,10})-(\d{1,6})\b/g;
const IGNORED_KEY_PREFIXES = new Set([
  "GPT",
  "UTF",
  "SHA",
  "MD",
  "HTTP",
  "HTTPS",
  "NODE",
  "MACOS",
  "IOS",
  "RFC",
  "ISO",
  "API",
  "CSS",
  "HTML",
  "JSON",
  "YAML",
  "SQL",
  "CLAUDE",
  "OPUS",
  "SONNET",
  "FABLE",
  "GEMINI",
  "CODEX",
  "AGY",
]);

const LINEAR_ISSUE_FIELDS = `
  id identifier title url
  state { id name type color position }
  project { id name color }
  attachments(first: 25) { nodes { url } }
`;

const DEPOT_REPO = "Edda-AI/edda-core";
const DEPOT_WORKFLOW = "web-prod-release.yml";
const DEPOT_ORG = "8g9s5l27lp";

function runCmdAsync(bin, args, { cwd, timeout = 8000 } = {}) {
  return new Promise((resolve) => {
    execFile(
      bin,
      args,
      {
        cwd: cwd || undefined,
        encoding: "utf8",
        timeout,
        maxBuffer: 4 * 1024 * 1024,
        env: { ...process.env, PATH: `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH || ""}` },
      },
      (err, stdout) => {
        if (err) {
          resolve(null);
          return;
        }
        resolve(stdout);
      },
    );
  });
}

export function extractIssueKey(candidates) {
  for (const candidate of candidates) {
    if (!candidate) continue;
    const str = String(candidate);
    ISSUE_KEY_RE.lastIndex = 0;
    let m;
    while ((m = ISSUE_KEY_RE.exec(str)) !== null) {
      const prefix = m[1].toUpperCase();
      if (IGNORED_KEY_PREFIXES.has(prefix)) continue;
      return `${prefix}-${m[2]}`;
    }
  }
  return null;
}

const gitInfoCache = new Map();
const GIT_INFO_TTL_MS = 3000;

function readGitInfoUncached(inputPath) {
  if (!inputPath) return null;
  const resolved = path.resolve(String(inputPath).replace(/^~(?=\/|$)/, HOME));
  if (!fs.existsSync(resolved)) return null;

  let dir = resolved;
  try {
    if (!fs.statSync(dir).isDirectory()) dir = path.dirname(dir);
  } catch {
    return null;
  }

  while (true) {
    const dotGit = path.join(dir, ".git");
    if (fs.existsSync(dotGit)) {
      let stat;
      try {
        stat = fs.statSync(dotGit);
      } catch {
        return null;
      }
      let gitDir = dotGit;
      let isLinkedWorktree = false;
      if (!stat.isDirectory()) {
        try {
          const content = fs.readFileSync(dotGit, "utf8");
          const firstLine = content.split("\n")[0] || "";
          if (!firstLine.startsWith("gitdir:")) return null;
          const rel = firstLine.slice("gitdir:".length).trim();
          gitDir = path.resolve(dir, rel);
        } catch {
          return null;
        }
      }

      let commonGitDir = gitDir;
      const commonFile = path.join(gitDir, "commondir");
      if (fs.existsSync(commonFile)) {
        try {
          const rel = fs.readFileSync(commonFile, "utf8").trim();
          if (rel) commonGitDir = path.resolve(gitDir, rel);
        } catch {
          // Keep gitDir.
        }
      }
      if (!stat.isDirectory() && commonGitDir !== gitDir) {
        isLinkedWorktree = true;
      }

      let branch = null;
      try {
        const head = fs.readFileSync(path.join(gitDir, "HEAD"), "utf8").trim();
        if (head.startsWith("ref: refs/heads/")) {
          branch = head.slice("ref: refs/heads/".length);
        } else if (head.length >= 7) {
          branch = head.slice(0, 7);
        }
      } catch {
        branch = null;
      }

      const parts = gitDir.split(path.sep);
      const gitIdx = parts.lastIndexOf(".git");
      const repoName = gitIdx > 0 ? parts[gitIdx - 1] : path.basename(dir);

      return {
        repoName,
        branch,
        root: dir,
        commonGitDir,
        isLinkedWorktree,
        worktreeName: path.basename(dir),
      };
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function readGitInfo(dirPath) {
  if (!dirPath) return null;
  const now = Date.now();
  const cached = gitInfoCache.get(dirPath);
  if (cached && now - cached.at < GIT_INFO_TTL_MS) return cached.value;
  const value = readGitInfoUncached(dirPath);
  gitInfoCache.set(dirPath, { value, at: now });
  return value;
}

const diffCache = new Map();
const diffInFlight = new Set();
const DIFF_TTL_MS = 15_000;

function parseShortstatCount(output, word) {
  for (const part of String(output || "").split(",")) {
    if (!part.includes(word)) continue;
    const n = parseInt(part.trim().split(/\s+/)[0], 10);
    if (Number.isFinite(n)) return n;
  }
  return 0;
}

async function computeGitDiff(root) {
  const refs = ["origin/HEAD", "origin/main", "origin/master", "main", "master"];
  let base = null;
  for (const ref of refs) {
    const out = await runCmdAsync(GIT_BIN, ["-C", root, "--no-optional-locks", "merge-base", "HEAD", ref], {
      timeout: 4000,
    });
    if (out && out.trim()) {
      base = out.trim();
      break;
    }
  }
  if (!base) return null;
  const out = await runCmdAsync(GIT_BIN, ["-C", root, "--no-optional-locks", "diff", "--shortstat", base], {
    timeout: 4000,
  });
  if (out === null) return null;
  const added = parseShortstatCount(out, "insertion");
  const removed = parseShortstatCount(out, "deletion");
  if (added === 0 && removed === 0) return null;
  return { added, removed };
}

export function getGitDiff(root) {
  if (!root) return null;
  const now = Date.now();
  const cached = diffCache.get(root);
  if (!diffInFlight.has(root) && (!cached || now - cached.at >= DIFF_TTL_MS)) {
    diffInFlight.add(root);
    computeGitDiff(root)
      .then((value) => {
        diffCache.set(root, { value, at: Date.now() });
      })
      .finally(() => {
        diffInFlight.delete(root);
      });
  }
  return cached ? cached.value : null;
}

let linearKeyCache = { key: null, at: 0 };

function getLinearApiKey() {
  const now = Date.now();
  if (now - linearKeyCache.at < 30_000) return linearKeyCache.key;
  let key = null;
  const ghosttyPath = path.join(HOME, ".config/ghostty/linear-api-key");
  try {
    if (fs.existsSync(ghosttyPath)) {
      const k = fs.readFileSync(ghosttyPath, "utf8").trim();
      if (k) key = k;
    }
  } catch {
    // Ignore read error.
  }
  if (!key) {
    const eddaPath = path.join(HOME, ".config/edda/linear.json");
    try {
      if (fs.existsSync(eddaPath)) {
        const parsed = JSON.parse(fs.readFileSync(eddaPath, "utf8"));
        if (typeof parsed?.key === "string" && parsed.key.trim()) {
          key = parsed.key.trim();
        }
      }
    } catch {
      // Ignore read error.
    }
  }
  linearKeyCache = { key, at: now };
  return key;
}

function isGitHubPrUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "https:" || u.hostname !== "github.com") return false;
    const segs = u.pathname.split("/").filter(Boolean);
    return segs.length === 4 && segs[2] === "pull" && /^\d+$/.test(segs[3]);
  } catch {
    return false;
  }
}

const linearCache = new Map();
const linearInFlight = new Set();
const LINEAR_TTL_MS = 30_000;

async function fetchLinearIssue(identifier) {
  const apiKey = getLinearApiKey();
  if (!apiKey) return null;
  try {
    const res = await fetch("https://api.linear.app/graphql", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: apiKey,
      },
      body: JSON.stringify({
        query: `query($id: String!) { issue(id: $id) { ${LINEAR_ISSUE_FIELDS} } }`,
        variables: { id: identifier },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const root = await res.json();
    if (root.errors || !root.data?.issue) return null;
    const raw = root.data.issue;
    const pullRequests = Array.isArray(raw.attachments?.nodes)
      ? raw.attachments.nodes.map((n) => n?.url).filter(isGitHubPrUrl)
      : [];
    return {
      id: raw.id,
      identifier: raw.identifier,
      title: raw.title,
      url: raw.url || `https://linear.app/issue/${raw.identifier}`,
      status: raw.state
        ? {
            id: raw.state.id,
            name: raw.state.name,
            type: raw.state.type,
            color: raw.state.color || null,
            position: Number(raw.state.position) || 0,
          }
        : null,
      project: raw.project
        ? {
            id: raw.project.id,
            name: raw.project.name,
            color: raw.project.color || null,
          }
        : null,
      pullRequests,
    };
  } catch {
    return null;
  }
}

export function getLinearIssue(identifier) {
  if (!identifier) return null;
  const now = Date.now();
  const cached = linearCache.get(identifier);
  if (!linearInFlight.has(identifier) && (!cached || now - cached.at >= LINEAR_TTL_MS)) {
    linearInFlight.add(identifier);
    fetchLinearIssue(identifier)
      .then((issue) => {
        linearCache.set(identifier, { value: issue || cached?.value || null, at: Date.now() });
      })
      .finally(() => {
        linearInFlight.delete(identifier);
      });
  }
  return cached ? cached.value : null;
}

const prCache = new Map();
const prInFlight = new Set();
const PR_TTL_MS = 45_000;
const PR_FIELDS = "number,url,state,isDraft,reviewDecision,reviewRequests,statusCheckRollup,headRefName,mergeCommit";

function formatPullRequest(raw, mergeQueueEntry) {
  if (!raw || !raw.number || !raw.url) return null;
  const checks = Array.isArray(raw.statusCheckRollup) ? raw.statusCheckRollup : [];
  const failedChecks = [];
  let checksPending = mergeQueueEntry?.state === "AWAITING_CHECKS";
  for (const ch of checks) {
    const verdict = ch.conclusion || ch.state || "";
    if (["FAILURE", "ERROR", "TIMED_OUT", "STARTUP_FAILURE", "ACTION_REQUIRED"].includes(verdict)) {
      failedChecks.push({ title: ch.name || ch.context || "", url: ch.detailsUrl || ch.targetUrl || null });
    }
    if (ch.status ? ch.status !== "COMPLETED" : ch.state === "PENDING" || ch.state === "EXPECTED") {
      checksPending = true;
    }
  }
  const failedLint = failedChecks.some((c) => /lint/i.test(c.title));
  const reviewers = Array.isArray(raw.reviewRequests)
    ? raw.reviewRequests.map((r) => r?.login || r?.name || r?.slug).filter(Boolean)
    : [];

  let statusLabel = "Open";
  if (raw.state === "MERGED") statusLabel = "Merged";
  else if (raw.state === "CLOSED") statusLabel = "Closed";
  else if (raw.isDraft) statusLabel = "Draft";
  else if (mergeQueueEntry) {
    statusLabel = mergeQueueEntry.position > 0 ? `Merge queue · ${mergeQueueEntry.position}` : "Merge queue";
  } else if (raw.reviewDecision === "APPROVED") {
    statusLabel = "Approved";
  } else if (raw.reviewDecision === "CHANGES_REQUESTED") {
    statusLabel = "Changes requested";
  } else if (raw.reviewDecision === "REVIEW_REQUIRED" || reviewers.length > 0) {
    statusLabel = "Waiting for review";
  }

  return {
    number: raw.number,
    reference: `#${raw.number}`,
    url: raw.url,
    state: raw.state,
    isDraft: Boolean(raw.isDraft),
    statusLabel,
    reviewers,
    failedLint,
    failedChecksCount: failedChecks.length,
    checksPending,
    mergeCommitOid: raw.mergeCommit?.oid || null,
  };
}

async function fetchMergeQueueEntry(prUrl) {
  const query = `query($url: URI!) { resource(url: $url) { ... on PullRequest { mergeQueueEntry { position state } } } }`;
  const out = await runCmdAsync(
    GH_BIN,
    ["api", "graphql", "--hostname", "github.com", "-f", `query=${query}`, "-f", `url=${prUrl}`],
    { timeout: 5000 },
  );
  if (!out) return null;
  try {
    return JSON.parse(out)?.data?.resource?.mergeQueueEntry || null;
  } catch {
    return null;
  }
}

async function fetchPullRequest({ links, root, branch }) {
  let found = null;
  if (root && branch && branch !== "main" && branch !== "master") {
    const out = await runCmdAsync(GH_BIN, ["pr", "view", "--json", PR_FIELDS], { cwd: root, timeout: 7000 });
    if (out) {
      try {
        const parsed = JSON.parse(out);
        if (parsed?.headRefName === branch) found = parsed;
      } catch {
        // Ignore parse error.
      }
    }
  }
  if (!found && Array.isArray(links) && links.length) {
    let fallback = null;
    for (const url of links) {
      const out = await runCmdAsync(GH_BIN, ["pr", "view", url, "--json", PR_FIELDS], { timeout: 7000 });
      if (!out) continue;
      try {
        const parsed = JSON.parse(out);
        if (parsed?.state === "OPEN") {
          found = parsed;
          break;
        }
        if (!fallback || (fallback.state === "CLOSED" && parsed?.state === "MERGED")) {
          fallback = parsed;
        }
      } catch {
        // Ignore parse error.
      }
    }
    if (!found) found = fallback;
  }
  if (!found) return null;
  let mq = null;
  if (found.state === "OPEN" && !found.isDraft && isGitHubPrUrl(found.url)) {
    mq = await fetchMergeQueueEntry(found.url);
  }
  return formatPullRequest(found, mq);
}

export function getPullRequestStatus({ links = [], root = null, branch = null }) {
  const cleanLinks = Array.isArray(links) ? links.filter(isGitHubPrUrl) : [];
  if (!cleanLinks.length && (!branch || branch === "main" || branch === "master")) return null;
  const key = JSON.stringify([cleanLinks, root || "", branch || ""]);
  const now = Date.now();
  const cached = prCache.get(key);
  if (!prInFlight.has(key) && (!cached || now - cached.at >= PR_TTL_MS)) {
    prInFlight.add(key);
    fetchPullRequest({ links: cleanLinks, root, branch })
      .then((status) => {
        prCache.set(key, { value: status || cached?.value || null, at: Date.now() });
      })
      .finally(() => {
        prInFlight.delete(key);
      });
  }
  return cached ? cached.value : null;
}

const depotState = {
  candidates: [],
  terminalRuns: new Map(),
  lastRefresh: 0,
  refreshing: false,
  comparisons: new Map(),
  comparing: new Set(),
};

function isCommitSha(s) {
  return typeof s === "string" && /^[0-9a-f]{40}$/i.test(s);
}

async function fetchDepotWorkflowEvidence(row) {
  const url = `https://depot.dev/orgs/${DEPOT_ORG}/workflows/${row.workflowId}`;
  if (row.status === "queued") {
    const sha = row.headSha || row.sha;
    if (!isCommitSha(sha)) return null;
    return { sha, deployment: { state: "queued", url } };
  }
  const logsOut = await runCmdAsync(
    DEPOT_BIN,
    ["ci", "logs", row.runId, "--job", "release", "--org", DEPOT_ORG, "--output", "json"],
    { timeout: 10_000 },
  );
  if (!logsOut) return null;
  let isCheckout = true;
  const checkoutCommits = new Set();
  let promotedAtMs = null;
  for (const line of logsOut.split("\n")) {
    if (!line.trim()) continue;
    let ev;
    try {
      ev = JSON.parse(line);
    } catch {
      continue;
    }
    if (ev.stepName) isCheckout = false;
    const body = typeof ev.body === "string" ? ev.body.trim() : "";
    if (!body) continue;
    if (isCheckout && isCommitSha(body)) checkoutCommits.add(body);
    if (
      ev.stepName === "Promote deployment to production domains" &&
      body.startsWith("Production domains now point at https://") &&
      ev.timestamp
    ) {
      const ms = Date.parse(ev.timestamp);
      if (Number.isFinite(ms)) promotedAtMs = ms;
    }
  }
  if (checkoutCommits.size !== 1) return null;
  const [sha] = [...checkoutCommits];
  if (promotedAtMs) {
    return { sha, deployment: { state: "deployed", atMs: promotedAtMs, url } };
  }
  if (row.status === "running") {
    return { sha, deployment: { state: "deploying", url } };
  }
  if (row.status === "failed") {
    return { sha, deployment: { state: "failed", url } };
  }
  return null;
}

async function refreshDepotCandidates() {
  const out = await runCmdAsync(
    DEPOT_BIN,
    [
      "ci",
      "workflow",
      "list",
      "--org",
      DEPOT_ORG,
      "--repo",
      DEPOT_REPO,
      "--name",
      "WEB ▸ Prod Release",
      "--output",
      "json",
      "-n",
      "20",
    ],
    { timeout: 10_000 },
  );
  if (!out) return null;
  let rows;
  try {
    rows = JSON.parse(out);
  } catch {
    return null;
  }
  if (!Array.isArray(rows)) return null;
  const filtered = rows.filter((r) => path.basename(String(r.workflowPath || "")) === DEPOT_WORKFLOW);
  const nextTerminal = new Map();
  const promotions = [];
  const active = [];
  const failures = [];
  for (const row of filtered) {
    const isActive = row.status === "queued" || row.status === "running";
    if (!isActive && row.status !== "failed" && !(row.jobCounts?.finished > 0)) continue;
    if (!isActive && promotions.length > 0) continue;
    const key = `${row.workflowId}:${row.status}`;
    const candidate = depotState.terminalRuns.get(key) || (await fetchDepotWorkflowEvidence(row));
    if (!candidate) continue;
    if (!isActive) nextTerminal.set(key, candidate);
    if (candidate.deployment.state === "deployed") promotions.push(candidate);
    else if (candidate.deployment.state === "deploying" || candidate.deployment.state === "queued") active.push(candidate);
    else if (candidate.deployment.state === "failed" && failures.length === 0 && active.length === 0) failures.push(candidate);
  }
  return { candidates: [...promotions, ...active, ...failures], terminalRuns: nextTerminal };
}

async function isCommitInTarget(sha, targetSha) {
  if (sha === targetSha) return true;
  const out = await runCmdAsync(
    GH_BIN,
    ["api", `repos/${DEPOT_REPO}/compare/${sha}...${targetSha}`, "--jq", ".status"],
    { timeout: 6000 },
  );
  const status = String(out || "").trim();
  return status === "ahead" || status === "identical";
}

export function getWebDeployment(pull) {
  if (!pull || pull.state !== "MERGED" || !pull.mergeCommitOid || !isCommitSha(pull.mergeCommitOid)) return null;
  if (!isGitHubPrUrl(pull.url)) return null;
  const segs = new URL(pull.url).pathname.split("/").filter(Boolean);
  if (`${segs[0]}/${segs[1]}`.toLowerCase() !== DEPOT_REPO.toLowerCase()) return null;

  const now = Date.now();
  if (!depotState.refreshing && now - depotState.lastRefresh >= 30_000) {
    depotState.refreshing = true;
    refreshDepotCandidates()
      .then((updated) => {
        depotState.lastRefresh = Date.now();
        if (!updated) return;
        depotState.terminalRuns = updated.terminalRuns;
        if (updated.candidates.length > 0) {
          depotState.candidates = updated.candidates;
        }
      })
      .finally(() => {
        depotState.refreshing = false;
      });
  }

  const sha = pull.mergeCommitOid;
  const match = depotState.comparisons.get(sha);
  const candidatesSig = JSON.stringify(depotState.candidates);
  const changed = match?.candidatesSig !== candidatesSig;
  const retry = match && !match.deployment && now - match.checkedAt >= 60_000;

  if (depotState.candidates.length > 0 && (changed || retry) && !depotState.comparing.has(sha)) {
    depotState.comparing.add(sha);
    const snapshot = [...depotState.candidates];
    (async () => {
      let matchedDep = null;
      for (const c of snapshot) {
        if (await isCommitInTarget(sha, c.sha)) {
          matchedDep = c.deployment;
          break;
        }
      }
      depotState.comparisons.set(sha, { candidatesSig, deployment: matchedDep, checkedAt: Date.now() });
    })().finally(() => {
      depotState.comparing.delete(sha);
    });
  }

  return match ? match.deployment : null;
}

const worktreeListCache = new Map();
const WORKTREE_LIST_TTL_MS = 10_000;

function listLinkedWorktrees(commonGitDir) {
  if (!commonGitDir) return [];
  const now = Date.now();
  const cached = worktreeListCache.get(commonGitDir);
  if (cached && now - cached.at < WORKTREE_LIST_TTL_MS) return cached.value;
  const dir = path.join(commonGitDir, "worktrees");
  const paths = [];
  try {
    if (fs.existsSync(dir)) {
      for (const name of fs.readdirSync(dir)) {
        const gitdirFile = path.join(dir, name, "gitdir");
        if (!fs.existsSync(gitdirFile)) continue;
        const dotGit = fs.readFileSync(gitdirFile, "utf8").trim();
        if (!dotGit) continue;
        const root = path.dirname(dotGit);
        if (fs.existsSync(root)) paths.push(root);
      }
    }
  } catch {
    // Ignore unreadable worktrees dir.
  }
  worktreeListCache.set(commonGitDir, { value: paths, at: now });
  return paths;
}

function findMatchingWorktree(issueKey, git) {
  if (!issueKey || !git || git.isLinkedWorktree) return null;
  const key = issueKey.toLowerCase();
  for (const wtPath of listLinkedWorktrees(git.commonGitDir)) {
    if (path.basename(wtPath).toLowerCase().includes(key)) return wtPath;
    const wtGit = readGitInfo(wtPath);
    if (wtGit?.branch && wtGit.branch.toLowerCase().includes(key)) return wtPath;
  }
  return null;
}

/** The checkout a thread works in: the worktree of its issue when there is one, else the folder it started in. */
function threadCheckout(thread) {
  const shellGit = readGitInfo(thread.rawCwd);
  const issueKey = extractIssueKey([
    thread.title,
    shellGit?.isLinkedWorktree ? shellGit.worktreeName : null,
    shellGit?.branch,
    thread.rawCwd,
  ]);
  const matchedWorktree = findMatchingWorktree(issueKey, shellGit);
  return { git: (matchedWorktree ? readGitInfo(matchedWorktree) : null) || shellGit, issueKey };
}

export function threadGit(thread) {
  return threadCheckout(thread).git;
}

export function enrichThread(thread) {
  if (!thread || thread.status !== "active") return thread;
  const { git, issueKey: initialKey } = threadCheckout(thread);
  const worktree = git?.isLinkedWorktree ? git.worktreeName : null;
  const branch = git?.branch || null;
  const repoName = git?.repoName || null;
  const issueKey = extractIssueKey([branch, thread.title, worktree, thread.rawCwd]) || initialKey;
  const issue = issueKey ? getLinearIssue(issueKey) : null;
  const diff = git?.root ? getGitDiff(git.root) : null;
  const pullRequest = getPullRequestStatus({
    links: issue?.pullRequests || [],
    root: git?.root || null,
    branch,
  });
  const deployment = pullRequest ? getWebDeployment(pullRequest) : null;

  thread.issueKey = issueKey || null;
  thread.issue = issue
    ? {
        identifier: issue.identifier,
        title: issue.title,
        url: issue.url,
        status: issue.status,
        project: issue.project,
      }
    : null;
  thread.repoName = repoName;
  thread.branch = branch;
  thread.worktree = worktree;
  thread.diff = diff;
  thread.pullRequest = pullRequest;
  thread.deployment = deployment;
  return thread;
}
