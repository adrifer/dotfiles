// Lists the tests that a PR removes, from its unified diff.
// A test is removed when its name is on a removed line of a test file and on no added line of any test file.
// A test that only moves (also to another file) has its name on both, so it is not listed.
//
// Usage as a script: node removed-tests.mjs <full.diff>   → "<path>\t<line at the merge base>\t<name>" per test

import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

const TEST_FILE = new RegExp([
	/[._-](test|spec)s?\.[cm]?[jt]sx?$/, // foo.test.ts, foo.spec.js
	/(^|\/)__tests__\//,
	/_test\.go$/,
	/(^|\/)test_[^/]*\.py$|_test\.py$/,
	/Tests?\.cs$|(^|\/)[^/]*\.Tests?\/[^/]*\.cs$/, // FooTests.cs, Foo.Tests/Bar.cs
	/Tests?\.(java|kt)$|(^|\/)src\/test\//,
	/(^|\/)tests?\/[^/]*\.rs$|_test\.rs$/,
	/_spec\.rb$|_test\.rb$/,
	/Tests?\.swift$/,
].map(r => r.source).join("|"))

// Names written on the same line as the test.
const INLINE = [
	/(?:^|[^\w.])(?:it|test)(?:\.\w+)*\(\s*(["'`])(?<name>.*?)\1/, // Jest, Vitest, Mocha
	/^\s*func (?<name>Test\w*)\(/, // Go
	/^\s*(?:async\s+)?def (?<name>test_\w*)\(/, // Python
	/^\s*(?:it|test)\s+(["'])(?<name>.*?)\1/, // RSpec, minitest
]

// An attribute on one line and the method name on a following line: C#, Java, Kotlin, Rust, Swift.
const ATTRIBUTE = /^\s*(\[(Fact|Theory|Test|TestMethod|TestCase[^\]]*|DataTestMethod)\b[^\]]*\]|@(Test|ParameterizedTest)\b|#\[(tokio::)?test\b)/
const METHOD = /^\s*(?:(?:public|private|protected|internal|static|async|override|virtual|final|suspend|pub|open)\s+)*(?:fun\s+|fn\s+|func\s+|[\w<>[\],.?]+\s+)?(?<name>\w+)\s*\(/
const XCTEST = /^\s*func (?<name>test\w*)\(/

function inlineName(text) {
	for (const pattern of INLINE) {
		const name = text.match(pattern)?.groups?.name
		if (name) return name
	}
	return text.match(XCTEST)?.groups?.name
}

export function removedTests(diffText) {
	const removed = []
	const added = new Set()
	let path
	let inHunk = false
	let oldLine = 0
	// Per side, the line number of an attribute that waits for its method name.
	let pendingOld = null
	let pendingNew = false

	for (const line of diffText.split(/\r?\n/)) {
		if (line.startsWith("diff --git ")) {
			path = undefined
			inHunk = false
			continue
		}
		const hunk = line.match(/^@@ -(\d+)/)
		if (hunk) {
			inHunk = true
			oldLine = Number(hunk[1])
			pendingOld = null
			pendingNew = false
			continue
		}
		if (!inHunk) {
			// "--- a/<path>" is the file at the merge base, "+++ b/<path>" at the head. A moved test file keeps a path.
			const filePath = line.match(/^(?:---|\+\+\+) [ab]\/(.*)/)?.[1]
			if (filePath && TEST_FILE.test(filePath)) path ??= filePath
			continue
		}
		if (!path) continue

		const kind = line[0]
		const text = line.slice(1)
		const onOld = kind === "-" || kind === " "
		const onNew = kind === "+" || kind === " "

		let name = inlineName(text)
		const at = oldLine
		if (!name && ATTRIBUTE.test(text)) {
			// The attribute may be unchanged while the method under it is renamed, so both kinds of line count.
			if (onOld) pendingOld = oldLine
			if (onNew) pendingNew = true
		} else if (!name) {
			const method = text.match(METHOD)?.groups?.name
			if (method && !/^(if|for|while|switch|catch|return|new|using|foreach)$/.test(method)) {
				if (onOld && pendingOld !== null && kind === "-") name = method
				if (onNew && pendingNew && kind === "+") added.add(method)
				pendingOld = null
				pendingNew = false
			}
		}

		if (kind === "-" && name) removed.push({ path, line: at, name })
		if (kind === "+" && name) added.add(name)
		if (onOld) oldLine++
	}

	const seen = new Set()
	return removed.filter(test => {
		const key = `${test.path}\t${test.name}`
		if (added.has(test.name) || seen.has(key)) return false
		seen.add(key)
		return true
	})
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const diffPath = process.argv[2]
	if (!diffPath) {
		console.error("Usage: node removed-tests.mjs <full.diff>")
		process.exit(2)
	}
	for (const t of removedTests(readFileSync(diffPath, "utf8"))) console.log(`${t.path}\t${t.line}\t${t.name}`)
}
