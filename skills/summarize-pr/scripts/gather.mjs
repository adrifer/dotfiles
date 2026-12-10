#!/usr/bin/env node
// Collects the facts a summarize-pr page needs about one pull request, from GitHub or Azure DevOps.
//
// Usage: node gather.mjs [<PR number, PR URL or branch>] [--out <dir>]
//
// Run it from a clone of the PR's repository. Without a PR argument it uses the PR of the current branch.
// Without --out it writes to <os temp>/summarize-pr/<repo>-<pr>/ and prints the folder.
//
// Needs: git, plus `gh` (GitHub) or `az` with a signed-in account (Azure DevOps). For Azure DevOps a PAT in
// AZURE_DEVOPS_EXT_PAT works in place of `az`. Plain Node, no packages: runs on Linux, WSL, NixOS, macOS and Windows.

import { spawnSync } from "node:child_process"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { removedTests } from "./removed-tests.mjs"

const ADO_RESOURCE = "499b84ac-1321-427f-aa17-267ca6975798"
const ADO_API = "api-version=7.1"
const isWindows = process.platform === "win32"

// ---------- small helpers ----------

function fail(message) {
	console.error(`gather: ${message}`)
	process.exit(1)
}

if (Number(process.versions.node.split(".")[0]) < 18) fail(`needs Node 18 or newer (this is ${process.version}).`)

function run(cmd, args, { allowFail = false, input } = {}) {
	// No shell, so arguments reach the program as they are on every OS. The one exception is az on Windows: it is
	// az.cmd, and Node only starts .cmd files through cmd.exe. Its arguments here are fixed words with no quoting.
	const viaCmd = isWindows && cmd === "az"
	const res = viaCmd
		? spawnSync([cmd, ...args].join(" "), { encoding: "utf8", maxBuffer: 512 * 1024 * 1024, shell: true, input })
		: spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 512 * 1024 * 1024, input })
	if (res.error) {
		if (allowFail) return null
		fail(`could not run ${cmd}: ${res.error.message}`)
	}
	if (res.status !== 0) {
		if (allowFail) return null
		fail(`${cmd} ${args.join(" ")} failed:\n${(res.stderr || res.stdout).trim()}`)
	}
	return res.stdout
}

// core.quotePath=false keeps non-ASCII paths readable instead of octal-escaped.
const git = (args, opts) => run("git", ["-c", "core.quotePath=false", ...args], opts)
const trimmed = s => (s ?? "").trim()
const lines = s => (s ?? "").split(/\r?\n/).filter(Boolean)

function parseArgs(argv) {
	const out = { pr: undefined, out: undefined }
	for (let i = 0; i < argv.length; i++) {
		if (argv[i] === "--out") out.out = argv[++i]
		else if (argv[i] === "-h" || argv[i] === "--help") {
			console.log("Usage: node gather.mjs [<PR number, PR URL or branch>] [--out <dir>]")
			process.exit(0)
		} else out.pr = argv[i]
	}
	return out
}

// ---------- remotes ----------

// Returns { provider, ... } for a git remote URL or a PR URL, or null.
function parseRepoUrl(url) {
	url = url.trim()
	let m = url.match(/github\.com[:/]([^/]+)\/([^/#?]+?)(?:\.git)?(?:\/pull\/(\d+))?(?:[/?#].*)?$/)
	if (m) return { provider: "github", owner: m[1], repo: m[2], pr: m[3] && Number(m[3]) }

	// https://[user@]dev.azure.com/{org}/{project}/_git/{repo}[/pullrequest/{id}]
	m = url.match(/dev\.azure\.com\/([^/]+)\/([^/]+)\/_git\/([^/?#]+)(?:\/pullrequest\/(\d+))?/i)
	if (m) return ado(m[1], m[2], m[3], m[4])
	// git@ssh.dev.azure.com:v3/{org}/{project}/{repo}
	m = url.match(/ssh\.dev\.azure\.com:v3\/([^/]+)\/([^/]+)\/([^/?#]+)/i)
	if (m) return ado(m[1], m[2], m[3])
	// {org}@vs-ssh.visualstudio.com:v3/{org}/{project}/{repo}
	m = url.match(/vs-ssh\.visualstudio\.com:v3\/([^/]+)\/([^/]+)\/([^/?#]+)/i)
	if (m) return ado(m[1], m[2], m[3])
	// https://{org}.visualstudio.com/[DefaultCollection/]{project}/_git/{repo}[/pullrequest/{id}]
	m = url.match(/\/\/(?:[^@/]+@)?([^./]+)\.visualstudio\.com\/(?:DefaultCollection\/)?([^/]+)\/_git\/([^/?#]+)(?:\/pullrequest\/(\d+))?/i)
	if (m) return ado(m[1], m[2], m[3], m[4])
	return null

	function ado(org, project, repo, pr) {
		const dec = s => decodeURIComponent(s)
		return { provider: "azure", org: dec(org), project: dec(project), repo: dec(repo).replace(/\.git$/, ""), pr: pr && Number(pr) }
	}
}

function sameRepo(a, b) {
	if (!a || !b || a.provider !== b.provider) return false
	const eq = (x, y) => x.toLowerCase() === y.toLowerCase()
	if (a.provider === "github") return eq(a.owner, b.owner) && eq(a.repo, b.repo)
	return eq(a.org, b.org) && eq(a.project, b.project) && eq(a.repo, b.repo)
}

function remotes() {
	const text = git(["remote", "-v"], { allowFail: true })
	if (text === null) fail("not inside a git repository. Run this from a clone of the PR's repository.")
	const seen = new Map()
	for (const line of lines(text)) {
		const [name, url] = line.split(/\s+/)
		if (!name || seen.has(name)) continue
		const repo = parseRepoUrl(url)
		if (repo) seen.set(name, { name, url, ...repo })
	}
	return [...seen.values()].sort((a, b) => (b.name === "origin") - (a.name === "origin"))
}

// ---------- git facts shared by both providers ----------

function hasCommit(sha) {
	return git(["cat-file", "-e", `${sha}^{commit}`], { allowFail: true }) !== null
}

function ensureCommits(remote, shas, refs) {
	if (shas.every(hasCommit)) return
	// Fetch into FETCH_HEAD only: no local branches or refs are created.
	for (const ref of refs) git(["fetch", "--quiet", "--no-tags", remote, ref], { allowFail: true })
	const missing = shas.filter(sha => !hasCommit(sha))
	if (missing.length) fail(`could not fetch ${missing.join(", ")} from ${remote}. Is this the PR's repository?`)
}

function gitFacts(base, head) {
	const mergeBase = trimmed(git(["merge-base", base, head]))
	const diff = git(["diff", "--no-color", "--no-ext-diff", "-M", mergeBase, head])
	const numstat = git(["diff", "--numstat", "-M", mergeBase, head])
	const nameStatus = git(["diff", "--name-status", "-M", mergeBase, head])

	const status = new Map()
	for (const line of lines(nameStatus)) {
		const [code, ...paths] = line.split("\t")
		status.set(paths.at(-1), { code: code[0], from: paths.length > 1 ? paths[0] : undefined })
	}
	let additions = 0
	let deletions = 0
	const files = []
	for (const line of lines(numstat)) {
		const [add, del, ...rest] = line.split("\t")
		let path = rest.join("\t")
		// Renames show as "dir/{old => new}/file" or "old => new".
		path = path.replace(/\{[^{}]* => ([^{}]*)\}/, "$1").replace(/^.* => /, "").replace(/\/\//g, "/")
		const a = add === "-" ? 0 : Number(add)
		const d = del === "-" ? 0 : Number(del)
		additions += a
		deletions += d
		const s = status.get(path) ?? { code: "M" }
		files.push({ status: s.code, additions: a, deletions: d, path, from: s.from, binary: add === "-" })
	}
	return { mergeBase, diff, files, additions, deletions }
}

// Splits a unified diff into { path → text } by its "diff --git" headers (the path is the new side).
function diffByFile(diff) {
	const out = new Map()
	const parts = diff.split(/^(?=diff --git )/m).filter(p => p.startsWith("diff --git "))
	for (const part of parts) {
		const header = part.slice(0, part.indexOf("\n"))
		const m = header.match(/^diff --git (?:"?a\/(.*?)"?) (?:"?b\/(.*?)"?)$/)
		if (m) out.set(m[2], part)
	}
	return out
}

// ---------- since the last summary ----------
//
// Each run saves a small snapshot (head commit, merge base, files, threads) in the clone's own .git folder, so the
// next run of the same PR can say what changed since. Nothing outside .git is written, and no refs are created.

function snapshotPath(facts) {
	// --path-format needs git 2.31; older git prints a path relative to the current folder.
	const gitDir = trimmed(git(["rev-parse", "--path-format=absolute", "--git-common-dir"], { allowFail: true }) ?? "")
		|| resolve(trimmed(git(["rev-parse", "--git-common-dir"], { allowFail: true }) ?? ""))
	if (!gitDir) return null
	return join(gitDir, "summarize-pr", `${facts.provider}-${String(facts.number).replace(/[^\w.-]+/g, "-")}.json`)
}

function threadKey(t) {
	return String(t.id ?? `${t.path}:${t.line}:${t.comments[0]?.createdAt ?? ""}`)
}

function takeSnapshot(facts, files, threads) {
	return {
		at: new Date().toISOString(),
		headSha: facts.headSha,
		mergeBase: facts.mergeBase,
		files: files.map(f => f.path),
		threads: threads.map(t => ({ key: threadKey(t), resolved: !!t.resolved, comments: t.comments.length })),
	}
}

const sameSnapshot = (a, b) => a && b && a.headSha === b.headSha && JSON.stringify(a.threads) === JSON.stringify(b.threads)

// Returns the snapshot to compare with, and saves the new one. Running again with nothing new keeps comparing with the
// same earlier snapshot, so a re-run shows the same "since" view instead of an empty one.
function rotateSnapshot(path, now) {
	let stored = null
	try { stored = JSON.parse(readFileSync(path, "utf8")) } catch { /* first run for this PR */ }
	const previous = !stored?.current ? null : sameSnapshot(stored.current, now) ? stored.previous ?? null : stored.current
	try {
		mkdirSync(join(path, ".."), { recursive: true })
		writeFileSync(path, JSON.stringify({ current: now, previous }, null, 2) + "\n")
	} catch (e) {
		console.error(`gather: could not save the snapshot for next time (${e.message}).`)
	}
	return previous
}

function sinceFacts(prev, now, remoteName, threads, prFiles) {
	const since = {
		previousHead: prev.headSha,
		previousAt: prev.at,
		baseMoved: prev.mergeBase !== now.mergeBase,
		codeChanged: prev.headSha !== now.headSha,
	}
	const result = { since, diff: "", files: [] }

	if (since.codeChanged) {
		if (!hasCommit(prev.headSha)) git(["fetch", "--quiet", "--no-tags", remoteName, prev.headSha], { allowFail: true })
		if (!hasCommit(prev.headSha)) {
			since.codeUnavailable = true
		} else {
			since.rewritten = git(["merge-base", "--is-ancestor", prev.headSha, now.headSha], { allowFail: true }) === null
			since.commits = since.rewritten ? null : Number(trimmed(git(["rev-list", "--count", `${prev.headSha}..${now.headSha}`])))
			// Only files the PR touches, now or at the last summary: a merged or rebased base brings in the rest.
			const keep = new Set([...prFiles, ...prev.files])
			const numstat = git(["diff", "--numstat", "-M", prev.headSha, now.headSha])
			const byFile = diffByFile(git(["diff", "--no-color", "--no-ext-diff", "-M", prev.headSha, now.headSha]))
			for (const line of lines(numstat)) {
				const [add, del, ...rest] = line.split("\t")
				const path = rest.join("\t").replace(/\{[^{}]* => ([^{}]*)\}/, "$1").replace(/^.* => /, "").replace(/\/\//g, "/")
				if (!keep.has(path)) continue
				result.files.push({ path, additions: add === "-" ? 0 : Number(add), deletions: del === "-" ? 0 : Number(del) })
				if (byFile.has(path)) result.diff += byFile.get(path)
			}
			since.files = result.files.length
			since.paths = result.files.map(f => f.path)
			since.additions = result.files.reduce((n, f) => n + f.additions, 0)
			since.deletions = result.files.reduce((n, f) => n + f.deletions, 0)
		}
	}

	const before = new Map(prev.threads.map(t => [t.key, t]))
	const changes = { new: [], resolved: [], reopened: [], replies: [] }
	for (const t of threads) {
		const key = threadKey(t)
		const old = before.get(key)
		if (!old) changes.new.push(key)
		else {
			if (!old.resolved && t.resolved) changes.resolved.push(key)
			if (old.resolved && !t.resolved) changes.reopened.push(key)
			if (t.comments.length > old.comments) changes.replies.push(key)
		}
	}
	since.threads = Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v.length]))
	result.threadKeys = changes
	return result
}

// ---------- GitHub ----------

function gatherGitHub(repo, prArg, remote) {
	const slug = `${repo.owner}/${repo.repo}`
	const fields = [
		"number", "title", "body", "url", "state", "isDraft", "author", "createdAt", "baseRefName", "headRefName",
		"headRefOid", "baseRefOid", "labels", "latestReviews", "reviewRequests", "closingIssuesReferences",
	].join(",")
	const args = ["pr", "view", ...(prArg ? [String(prArg)] : []), "--json", fields]
	if (prArg) args.push("--repo", slug)
	const pr = JSON.parse(run("gh", args))

	ensureCommits(remote.name, [pr.headRefOid, pr.baseRefOid], [`refs/pull/${pr.number}/head`, `refs/heads/${pr.baseRefName}`])

	const query = `query($owner: String!, $name: String!, $number: Int!) {
		repository(owner: $owner, name: $name) { pullRequest(number: $number) {
			reviewThreads(first: 100) { nodes {
				id path line startLine originalLine diffSide isResolved isOutdated
				comments(first: 100) { nodes { author { __typename login avatarUrl(size: 64) } body url createdAt } }
			} }
		} }
	}`
	// The query goes in on stdin, so no shell or OS ever has to quote it.
	const body = JSON.stringify({ query, variables: { owner: repo.owner, name: repo.repo, number: pr.number } })
	const raw = JSON.parse(run("gh", ["api", "graphql", "--input", "-"], { input: body }))
	const threads = raw.data.repository.pullRequest.reviewThreads.nodes.map(t => {
		const first = t.comments.nodes[0]
		return {
			id: t.id,
			path: t.path,
			line: t.line ?? t.originalLine,
			side: t.diffSide === "LEFT" ? "old" : "new",
			resolved: t.isResolved,
			outdated: t.isOutdated,
			startedByHuman: first?.author?.__typename !== "Bot",
			url: first?.url,
			comments: t.comments.nodes.map(c => ({
				author: c.author ? (c.author.__typename === "Bot" ? `${c.author.login}[bot]` : c.author.login) : "ghost",
				avatar: c.author?.avatarUrl,
				body: c.body,
				url: c.url,
				createdAt: c.createdAt,
			})),
		}
	})

	const reviewers = new Map()
	for (const r of pr.reviewRequests ?? []) reviewers.set(r.login ?? r.name ?? r.slug, { name: r.login ?? r.name ?? r.slug, vote: "requested" })
	for (const r of pr.latestReviews ?? []) reviewers.set(r.author.login, { name: r.author.login, vote: r.state.toLowerCase() })

	return {
		facts: {
			provider: "github",
			repo: slug,
			repoUrl: `https://github.com/${slug}`,
			number: pr.number,
			url: pr.url,
			title: pr.title,
			state: pr.isDraft ? "draft" : pr.state.toLowerCase(),
			author: { name: pr.author?.name || pr.author?.login, login: pr.author?.login },
			createdAt: pr.createdAt,
			baseRef: pr.baseRefName,
			headRef: pr.headRefName,
			headSha: pr.headRefOid,
			baseTipSha: pr.baseRefOid,
			labels: (pr.labels ?? []).map(l => l.name),
			reviewers: [...reviewers.values()],
			linked: (pr.closingIssuesReferences ?? []).map(i => ({ kind: "issue", id: i.number, title: i.title, url: i.url })),
		},
		description: pr.body ?? "",
		threads,
	}
}

// ---------- Azure DevOps ----------

let adoAuth
function adoAuthHeader() {
	if (adoAuth) return adoAuth
	const pat = process.env.AZURE_DEVOPS_EXT_PAT
	if (pat) return (adoAuth = `Basic ${Buffer.from(`:${pat}`).toString("base64")}`)
	if (process.env.SYSTEM_ACCESSTOKEN) return (adoAuth = `Bearer ${process.env.SYSTEM_ACCESSTOKEN}`)
	const token = run("az", ["account", "get-access-token", "--resource", ADO_RESOURCE, "--query", "accessToken", "-o", "tsv"], { allowFail: true })
	if (!trimmed(token)) fail("no Azure DevOps credentials. Run `az login` (or set AZURE_DEVOPS_EXT_PAT) and try again.")
	return (adoAuth = `Bearer ${trimmed(token)}`)
}

async function adoGet(repo, path) {
	const base = `https://dev.azure.com/${encodeURIComponent(repo.org)}/${encodeURIComponent(repo.project)}`
	const url = `${base}/${path}${path.includes("?") ? "&" : "?"}${ADO_API}`
	const res = await fetch(url, { headers: { Authorization: adoAuthHeader(), Accept: "application/json" } })
	if (!res.ok) fail(`Azure DevOps ${res.status} ${res.statusText} for ${url}\n${(await res.text()).slice(0, 400)}`)
	const type = res.headers.get("content-type") ?? ""
	if (!type.includes("json")) fail(`Azure DevOps returned ${type} for ${url}. The credentials are probably not valid for ${repo.org}.`)
	return res.json()
}

const VOTES = { 10: "approved", 5: "approved with suggestions", 0: "no vote", [-5]: "waiting for author", [-10]: "rejected" }
const stripRef = ref => (ref ?? "").replace(/^refs\/heads\//, "")

function adoLooksHuman(identity) {
	if (!identity) return false
	const name = `${identity.displayName ?? ""} ${identity.uniqueName ?? ""}`
	if (/build service|azure devops|project collection|\bbot\b|\[bot\]|copilot|github advanced security/i.test(name)) return false
	return /@/.test(identity.uniqueName ?? "") || !identity.isContainer
}

async function gatherAzure(repo, prArg, remote) {
	const repoPath = `_apis/git/repositories/${encodeURIComponent(repo.repo)}`
	let id = typeof prArg === "number" ? prArg : undefined
	if (id === undefined) {
		const branch = prArg ?? trimmed(git(["rev-parse", "--abbrev-ref", "HEAD"]))
		const list = await adoGet(repo, `${repoPath}/pullrequests?searchCriteria.sourceRefName=${encodeURIComponent(`refs/heads/${branch}`)}&searchCriteria.status=active`)
		if (!list.value?.length) fail(`no active pull request for branch "${branch}" in ${repo.org}/${repo.project}/${repo.repo}.`)
		id = list.value[0].pullRequestId
	}

	const [pr, rawThreads, workItemRefs] = await Promise.all([
		adoGet(repo, `${repoPath}/pullrequests/${id}`),
		adoGet(repo, `${repoPath}/pullRequests/${id}/threads`),
		adoGet(repo, `${repoPath}/pullRequests/${id}/workitems`),
	])

	const headSha = pr.lastMergeSourceCommit?.commitId
	const baseTipSha = pr.lastMergeTargetCommit?.commitId
	ensureCommits(remote.name, [headSha, baseTipSha], [pr.sourceRefName, pr.targetRefName, `refs/pull/${id}/merge`])

	const webBase = `https://dev.azure.com/${encodeURIComponent(repo.org)}/${encodeURIComponent(repo.project)}`
	const repoUrl = `${webBase}/_git/${encodeURIComponent(repo.repo)}`
	const prUrl = `${repoUrl}/pullrequest/${id}`

	const threads = []
	for (const t of rawThreads.value ?? []) {
		if (t.isDeleted) continue
		const comments = (t.comments ?? []).filter(c => !c.isDeleted && c.commentType !== "system" && trimmed(c.content))
		if (!comments.length) continue
		const ctx = t.threadContext
		const onNew = ctx?.rightFileStart
		threads.push({
			id: t.id,
			path: ctx?.filePath?.replace(/^\//, ""),
			line: (onNew ?? ctx?.leftFileStart)?.line,
			side: ctx ? (onNew ? "new" : "old") : undefined,
			resolved: !["active", "pending", "unknown"].includes(t.status ?? "active"),
			status: t.status,
			outdated: false,
			startedByHuman: adoLooksHuman(comments[0].author),
			url: `${prUrl}?discussionId=${t.id}`,
			comments: comments.map(c => ({
				author: c.author?.displayName ?? "unknown",
				login: c.author?.uniqueName,
				body: c.content,
				url: `${prUrl}?discussionId=${t.id}`,
				createdAt: c.publishedDate,
			})),
		})
	}

	let linked = []
	const ids = (workItemRefs.value ?? []).map(w => w.id).slice(0, 200)
	if (ids.length) {
		const items = await adoGet(repo, `_apis/wit/workitems?ids=${ids.join(",")}&fields=System.Title,System.WorkItemType,System.State`)
		linked = (items.value ?? []).map(w => ({
			kind: w.fields["System.WorkItemType"],
			id: w.id,
			title: w.fields["System.Title"],
			state: w.fields["System.State"],
			url: `${webBase}/_workitems/edit/${w.id}`,
		}))
	}

	return {
		facts: {
			provider: "azure",
			repo: `${repo.org}/${repo.project}/${repo.repo}`,
			repoUrl,
			number: id,
			url: prUrl,
			title: pr.title,
			state: pr.isDraft ? "draft" : pr.status,
			author: { name: pr.createdBy?.displayName, login: pr.createdBy?.uniqueName },
			createdAt: pr.creationDate,
			baseRef: stripRef(pr.targetRefName),
			headRef: stripRef(pr.sourceRefName),
			headSha,
			baseTipSha,
			labels: (pr.labels ?? []).filter(l => l.active !== false).map(l => l.name),
			reviewers: (pr.reviewers ?? []).map(r => ({ name: r.displayName, vote: VOTES[r.vote] ?? String(r.vote), required: !!r.isRequired })),
			linked,
		},
		description: pr.description ?? "",
		threads,
	}
}

// ---------- main ----------

const args = parseArgs(process.argv.slice(2))
const all = remotes()
if (!all.length) fail("no GitHub or Azure DevOps remote in this repository.")

let target = null
let prArg
if (args.pr && /^https?:\/\//.test(args.pr)) {
	target = parseRepoUrl(args.pr)
	if (!target?.pr) fail(`not a pull request URL: ${args.pr}`)
	prArg = target.pr
} else if (args.pr && /^#?\d+$/.test(args.pr)) {
	prArg = Number(args.pr.replace("#", ""))
} else if (args.pr) {
	prArg = args.pr // a branch name
}

const remote = target ? all.find(r => sameRepo(r, target)) : all[0]
if (!remote) fail(`this checkout has no remote for ${args.pr}. Run it from a clone of that repository.`)

const gathered = remote.provider === "github"
	? gatherGitHub(remote, prArg, remote)
	: await gatherAzure(remote, prArg, remote)

const { facts, description, threads } = gathered
const g = gitFacts(facts.baseTipSha, facts.headSha)
Object.assign(facts, { mergeBase: g.mergeBase, additions: g.additions, deletions: g.deletions, changedFiles: g.files.length })
facts.files = g.files.map(f => ({ path: f.path, status: f.status, additions: f.additions, deletions: f.deletions,
	...(f.from ? { from: f.from } : {}), ...(f.binary ? { binary: true } : {}) }))

const snapPath = snapshotPath(facts)
const now = takeSnapshot(facts, g.files, threads)
const prev = snapPath ? rotateSnapshot(snapPath, now) : null
const sinceResult = prev ? sinceFacts(prev, now, remote.name, threads, g.files.map(f => f.path)) : null
if (sinceResult) {
	facts.since = sinceResult.since
	for (const t of threads) {
		const key = threadKey(t)
		const tags = Object.entries(sinceResult.threadKeys).filter(([, keys]) => keys.includes(key)).map(([k]) => k)
		if (tags.length) t.since = tags
	}
}

const repoName = (remote.repo ?? "repo").replace(/[^\w.-]+/g, "-")
const out = resolve(args.out ?? join(tmpdir(), "summarize-pr", `${repoName}-${facts.number}`))
mkdirSync(out, { recursive: true })

const cleanDescription = description.replace(/<!--[\s\S]*?-->/g, "").replace(/\r\n/g, "\n").trim()
const removed = removedTests(g.diff)

writeFileSync(join(out, "pr.json"), JSON.stringify(facts, null, 2) + "\n")
writeFileSync(join(out, "description.md"), cleanDescription + "\n")
writeFileSync(join(out, "files.tsv"), g.files.map(f => [f.status, f.additions, f.deletions, f.path, f.from ?? ""].join("\t")).join("\n") + "\n")
writeFileSync(join(out, "full.diff"), g.diff)
writeFileSync(join(out, "threads.json"), JSON.stringify(threads, null, 2) + "\n")
for (const name of ["since.diff", "since.tsv"]) rmSync(join(out, name), { force: true })
if (sinceResult) {
	writeFileSync(join(out, "since.diff"), sinceResult.diff)
	writeFileSync(join(out, "since.tsv"), sinceResult.files.map(f => [f.additions, f.deletions, f.path].join("\t")).join("\n") + (sinceResult.files.length ? "\n" : ""))
}
writeFileSync(join(out, "removed-tests.txt"), removed.map(t => `${t.path}\t${t.line}\t${t.name}`).join("\n") + (removed.length ? "\n" : ""))

const open = threads.filter(t => !t.resolved && !t.outdated)
const openHuman = open.filter(t => t.startedByHuman)
console.log(`Folder: ${out}`)
console.log(`PR: ${facts.provider === "github" ? "GitHub" : "Azure DevOps"} ${facts.repo} #${facts.number} (${facts.state}): ${facts.title}`)
console.log(`URL: ${facts.url}`)
console.log(`Branches: ${facts.headRef} -> ${facts.baseRef}`)
console.log(`Commits: head ${facts.headSha}, merge base ${facts.mergeBase}`)
console.log(`Size: +${facts.additions} -${facts.deletions} in ${facts.changedFiles} files`)
console.log(`Review threads: ${threads.length} (${open.length} open, ${openHuman.length} open and started by a human)`)
console.log(`Linked: ${facts.linked.length ? facts.linked.map(l => `${l.kind} ${l.id}`).join(", ") : "none"}`)
console.log(`Removed tests: ${removed.length}`)
if (!facts.since) console.log("Since last summary: first summary of this PR in this clone")
else {
	const s = facts.since
	const code = !s.codeChanged ? "no new code"
		: s.codeUnavailable ? `code changed, but the earlier head ${s.previousHead.slice(0, 10)} is gone (force-pushed and pruned)`
		: `${s.rewritten ? "history rewritten" : `${s.commits} new commit${s.commits === 1 ? "" : "s"}`}, +${s.additions} -${s.deletions} in ${s.files} PR files${s.baseMoved ? " (base moved)" : ""}`
	const t = s.threads
	console.log(`Since last summary (${s.previousAt}, ${s.previousHead.slice(0, 10)}): ${code}; threads: ${t.new} new, ${t.resolved} resolved, ${t.reopened} reopened, ${t.replies} with new replies`)
}
