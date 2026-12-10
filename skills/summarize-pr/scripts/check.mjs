#!/usr/bin/env node
// Checks a summarize-pr page against the form rules in SKILL.md. No packages needed.
//
// Usage: node check.mjs <overview.html>
//
// When threads.json and removed-tests.txt from gather.mjs sit next to the page, it also checks that the page shows
// every open human thread and every removed test.

import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const pagePath = process.argv[2]
if (!pagePath) {
	console.error("Usage: node check.mjs <overview.html>")
	process.exit(2)
}

// The page and this check share one copy of the line-counting code: the block between the markers in template.html.
const templatePath = join(dirname(fileURLToPath(import.meta.url)), "..", "template.html")
const template = readFileSync(templatePath, "utf8")
const shared = template.slice(template.indexOf("/* shared:start"), template.indexOf("/* shared:end */"))
const { EXPANDER, PAGE_COMMENT, splitHiddenBlocks, codeLines, diffLines, fileAnchor } =
	new Function(`${shared}; return { EXPANDER, PAGE_COMMENT, splitHiddenBlocks, codeLines, diffLines, fileAnchor }`)()

const html = readFileSync(pagePath, "utf8")
const dir = dirname(pagePath)
const errors = []
const warnings = []
const error = msg => errors.push(msg)
const warn = msg => warnings.push(msg)

const decode = s => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
// Attributes of a tag, with the "data-" prefix dropped: data-path → path.
const attrs = tag => Object.fromEntries([...tag.matchAll(/([\w-]+)(?:="([^"]*)"|='([^']*)')?/g)].slice(1)
	.map(m => [m[1].replace(/^data-/, ""), decode(m[2] ?? m[3] ?? "")]))
// The inside of a tag, allowing ">" in quoted attribute values.
const TAG = String.raw`((?:[^>"']|"[^"]*"|'[^']*')*)`
const tagRe = (name, cls) => new RegExp(String.raw`<${name}(?=[^>]*class="${cls}")${TAG}>`, "g")
const text = s => decode(s.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim()
const columns = line => line.replace(/\t/g, "  ").length

// ---------- slots and facts ----------
const withoutScripts = html.replace(/<script[\s\S]*?<\/script>/g, "")
const slots = [...html.matchAll(/\{\{[^}]*\}\}/g)].map(m => m[0])
if (slots.length) error(`Unfilled template slots: ${[...new Set(slots)].slice(0, 8).join(", ")}${slots.length > 8 ? " …" : ""}`)
if (/<pre[^>]*>\s*<code/.test(withoutScripts)) error("Code written as <pre><code>. Use <figure class=\"diff\"> or <figure class=\"example\">.")

let facts = {}
const factsMatch = html.match(/<script type="application\/json" id="pr-facts">([\s\S]*?)<\/script>/)
if (!factsMatch) error("The page has no <script id=\"pr-facts\">. Paste pr.json into it.")
else {
	try {
		facts = JSON.parse(factsMatch[1])
		for (const key of ["provider", "url", "repoUrl", "number", "headSha", "mergeBase", "additions", "deletions"]) {
			if (facts[key] == null) error(`pr-facts has no "${key}". Paste pr.json from gather.mjs unchanged.`)
		}
	} catch (e) {
		error(`pr-facts is not valid JSON: ${e.message}`)
	}
}

// ---------- sections ----------
const ids = new Set()
for (const m of html.matchAll(/<section([^>]*)>([\s\S]*?)(?=<section|<\/main>)/g)) {
	const a = attrs(`<section${m[1]}>`)
	if (!a.id) error("A <section> has no id.")
	else if (ids.has(a.id)) error(`Two sections have the id "${a.id}".`)
	else ids.add(a.id)
	if (!/<h2[\s>]/.test(m[2])) error(`Section "${a.id ?? "?"}" has no <h2>.`)
}
if (!/<header[^>]*>[\s\S]*?<h1[\s>]/.test(html)) error("The header has no <h1>.")

// ---------- code ----------
let shownLines = 0
const shownPaths = new Set()

function checkCodeLines(lines, where) {
	for (const line of lines) {
		if (columns(line) > 100) error(`${where}: a line is ${columns(line)} columns (max 100): ${line.trim().slice(0, 60)}…`)
	}
}

for (const m of html.matchAll(new RegExp(tagRe("figure", "diff").source + String.raw`([\s\S]*?)<\/figure>`, "g"))) {
	const a = attrs(`<figure${m[1]}>`)
	const body = m[2]
	const where = `Diff ${a.path ?? "(no data-path)"}`
	if (!a.path) error(`A diff has no data-path.`)
	else shownPaths.add(a.path)
	if (!a.lang) error(`${where}: no data-lang.`)
	if (a.line && !/^\d+$/.test(a.line)) error(`${where}: data-line "${a.line}" is not a number.`)

	const oldText = body.match(/<script type="text\/plain" class="old">([\s\S]*?)<\/script>/)?.[1] ?? null
	const newText = body.match(/<script type="text\/plain" class="new">([\s\S]*?)<\/script>/)?.[1] ?? null
	if (oldText === null && newText === null) { error(`${where}: no old and no new <script>.`); continue }
	const [oldLines, newLines] = codeLines(oldText, newText)

	for (const [side, lines] of [["old", oldLines], ["new", newLines]]) {
		if (!lines) continue
		checkCodeLines(lines, `${where} (${side})`)
		for (const line of lines) {
			if (/^\s*import\s[\w{*"'.]|^\s*export\s+(\*|\{[^}]*\})\s+from\s|^\s*using\s+[\w.]+;\s*$/.test(line)) {
				error(`${where} (${side}): shows an import line: ${line.trim()}`)
			}
		}
	}

	const o = oldLines ? splitHiddenBlocks(oldLines) : null
	const n = newLines ? splitHiddenBlocks(newLines) : null
	if (o?.blocks.unclosed || n?.blocks.unclosed) error(`${where}: a //{ hidden block has no //}.`)
	if ((o && !n && o.blocks.length) || (n && !o && n.blocks.length)) error(`${where}: a one-sided diff cannot have hidden blocks.`)
	if (o && n) {
		if (o.blocks.length !== n.blocks.length) error(`${where}: ${o.blocks.length} hidden blocks on old, ${n.blocks.length} on new.`)
		o.blocks.forEach((block, i) => {
			const other = n.blocks[i]
			if (other && block.map(l => l.trim()).join("\n") !== other.map(l => l.trim()).join("\n")) {
				error(`${where}: hidden block ${i + 1} differs between old and new. Hidden code must be unchanged.`)
			}
		})
	}

	const rows = diffLines(o?.collapsed ?? [], n?.collapsed ?? [])
	const changed = rows.filter(r => r.kind !== "same" && r.text.trim() && !PAGE_COMMENT.test(r.text))
	shownLines += changed.length
	if (!changed.length) warn(`${where}: shows no changed line.`)

	for (const t of body.matchAll(tagRe("div", "thread"))) {
		const ta = attrs(`<div${t[1]}>`)
		const side = ta.side === "old" ? "old" : "new"
		const lines = side === "old" ? o?.collapsed : n?.collapsed
		const match = (ta.match ?? "").trim()
		if (!match) { error(`${where}: a thread has no data-match.`); continue }
		const hits = (lines ?? []).filter(l => l.includes(match))
		if (!hits.length) error(`${where}: thread data-match "${match}" is on no shown ${side} line (hidden blocks do not count).`)
		else if (hits.some(l => EXPANDER.test(l))) error(`${where}: thread data-match "${match}" points at a hidden block.`)
	}
	for (const c of body.matchAll(new RegExp(tagRe("div", "comment").source + String.raw`([\s\S]*?)<\/div>`, "g"))) {
		if (!attrs(`<div${c[1]}>`).author) error(`${where}: a comment has no data-author.`)
		if (!/<script type="text\/plain">[\s\S]*?\S[\s\S]*?<\/script>/.test(c[2])) error(`${where}: a comment has no markdown <script>.`)
	}
}

for (const m of html.matchAll(new RegExp(tagRe("figure", "example").source + String.raw`([\s\S]*?)<\/figure>`, "g"))) {
	const a = attrs(`<figure${m[1]}>`)
	if (!a.lang) error("A code example has no data-lang.")
	if (a.path || a.line) error("A code example has data-path or data-line. Examples are not repo code.")
	const code = m[2].match(/<script type="text\/plain">([\s\S]*?)<\/script>/)?.[1]
	if (!code?.trim()) error("A code example has no code.")
	else checkCodeLines(codeLines(code)[0], "Example")
}

// ---------- flow ----------
for (const m of html.matchAll(/class="node[^"]*"[^>]*data-link="([^"]*)"/g)) {
	if (!/^[^#\s]+(#L\d+(-L?\d+)?)?$/.test(m[1])) error(`Flow node data-link "${m[1]}" is not "<path>#L<line>".`)
}

// ---------- tests ----------
const shownTests = []
const renamedFrom = new Set()
for (const m of html.matchAll(/<div data-path="([^"]+)">([\s\S]*?)(?=<div data-path=|<\/section>)/g)) {
	const path = decode(m[1])
	const seenLines = new Map()
	for (const t of m[2].matchAll(/<(li|td)([^>]*data-change="[^"]*"[^>]*)>([\s\S]*?)<\/\1>/g)) {
		const a = attrs(`<${t[1]}${t[2]}>`)
		const name = text(t[3])
		if (!["added", "modified", "removed"].includes(a.change)) error(`Test "${name}": data-change must be added, modified or removed.`)
		if (!/^\d+$/.test(a.line ?? "")) error(`Test "${name}": data-line is missing or not a number.`)
		for (const r of (a["renamed-from"] ?? "").split(/\s+/).filter(Boolean)) {
			if (a.change !== "modified") error(`Test "${name}": a renamed test is "modified".`)
			renamedFrom.add(r)
		}
		shownTests.push({ path, name, change: a.change, line: a.line })
		shownLines++
		const before = t.index ? m[2].slice(0, t.index) : ""
		const inCases = /<li class="cases"[^>]*>\s*<ul>(?:(?!<\/ul>)[\s\S])*$/.test(before)
		if (a.line && seenLines.has(a.line) && !inCases && !seenLines.get(a.line)) {
			warn(`${path}: two tests on line ${a.line} outside a cases group.`)
		}
		seenLines.set(a.line, inCases)
	}
}

// ---------- since last time and where to focus ----------
const sectionOrder = [...html.matchAll(/<section[^>]*\sid="([^"]*)"/g)].map(m => m[1])
const since = facts.since
const t = since?.threads ?? {}
const sinceNews = since && (since.codeChanged || t.new || t.reopened || t.replies)
if (sinceNews && !ids.has("since")) {
	error("pr-facts has changes since the last summary, but the page has no <section id=\"since\">. Add it first.")
}
if (!since && ids.has("since")) error("This is the first summary of the PR, so remove <section id=\"since\">.")
if (since && !sinceNews && ids.has("since")) warn("Nothing changed since the last summary except resolved threads; the since section can go.")
if (ids.has("since") && sectionOrder[0] !== "since") error("<section id=\"since\"> must be the first section.")

const changedTotal = (facts.additions ?? 0) + (facts.deletions ?? 0)
if (changedTotal >= 150 && !ids.has("focus")) error(`The PR changes ${changedTotal} lines: add <section id="focus"> (Where to focus).`)
if (ids.has("focus")) {
	const expected = ids.has("since") ? 1 : 0
	if (sectionOrder[expected] !== "focus") error(`<section id="focus"> must come right after the header${ids.has("since") ? " and the since section" : ""}.`)
	const focus = html.match(/<ol class="focus">([\s\S]*?)<\/ol>/)?.[1] ?? ""
	const items = [...focus.matchAll(/<li([^>]*)>([\s\S]*?)<\/li>/g)]
	if (!items.length) error("The focus section has no <ol class=\"focus\"> items.")
	const careful = items.filter(i => !/class="[^"]*skim/.test(i[1]))
	if (!careful.length) warn("Where to focus has no careful item; every item is skim.")
	if (careful.length > 4) warn(`Where to focus has ${careful.length} careful items. Keep the two or three that matter most.`)
	const anchors = new Set([...ids, "overview", "files", ...[...shownPaths].map(fileAnchor)])
	for (const m of focus.matchAll(/href="#([^"]*)"/g)) {
		if (!anchors.has(decode(m[1]))) error(`Where to focus links to "#${m[1]}", which is no section id and no file-anchor of a shown diff.`)
	}
}
for (const m of html.matchAll(/class="thread"[^>]*data-since="([^"]*)"/g)) {
	for (const tag of m[1].split(/\s+/).filter(Boolean)) {
		if (!["new", "replies", "reopened", "resolved"].includes(tag)) error(`Thread data-since "${tag}" is not new, replies or reopened.`)
	}
}

// ---------- gathered facts next to the page ----------
const threadsPath = join(dir, "threads.json")
if (existsSync(threadsPath)) {
	const threads = JSON.parse(readFileSync(threadsPath, "utf8"))
	const shownThreads = [...html.matchAll(/class="thread"/g)].length
	const openHuman = threads.filter(t => !t.resolved && !t.outdated && t.startedByHuman && t.path)
	for (const t of openHuman) {
		if (!shownPaths.has(t.path)) error(`Open human thread on ${t.path}:${t.line} is not on the page (no diff of that file).`)
	}
	if (shownThreads < openHuman.length) warn(`threads.json has ${openHuman.length} open human threads; the page shows ${shownThreads}.`)
}

const removedPath = join(dir, "removed-tests.txt")
if (existsSync(removedPath)) {
	for (const line of readFileSync(removedPath, "utf8").split(/\r?\n/).filter(Boolean)) {
		const [path, at, name] = line.split("\t")
		const shown = shownTests.some(t => t.change === "removed" && t.path === path && t.line === at) || renamedFrom.has(`${path}:${at}`)
		if (!shown) error(`Removed test not on the page: ${path}:${at} "${name}". Show it as removed, or as renamed-from on its replacement.`)
	}
}

// ---------- budget ----------
const total = (facts.additions ?? 0) + (facts.deletions ?? 0)
const budget = Math.max(25, Math.ceil(total * 0.2))
const budgetLine = `Shown lines: ${shownLines} (budget ${budget}: 20% of ${total} changed lines, at least 25)`
if (total && shownLines > budget) error(`${budgetLine}. Cut repeated patterns and implementation details.`)

// ---------- report ----------
for (const w of warnings) console.log(`warning: ${w}`)
for (const e of errors) console.log(`error: ${e}`)
console.log(budgetLine)
console.log(errors.length ? `✗ ${errors.length} error${errors.length === 1 ? "" : "s"}` : "✓ No errors")
process.exit(errors.length ? 1 : 0)
