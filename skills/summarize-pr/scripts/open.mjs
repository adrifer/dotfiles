#!/usr/bin/env node
// Opens a local file in the default browser on Linux, WSL, macOS or Windows.
// Usage: node open.mjs <file>

import { spawn, spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"

const file = process.argv[2]
if (!file || !existsSync(file)) {
	console.error("Usage: node open.mjs <existing file>")
	process.exit(2)
}
const path = resolve(file)

const isWsl = process.platform === "linux" &&
	(!!process.env.WSL_DISTRO_NAME || /microsoft/i.test(existsSync("/proc/version") ? readFileSync("/proc/version", "utf8") : ""))
const has = cmd => spawnSync(process.platform === "win32" ? "where" : "which", [cmd], { stdio: "ignore" }).status === 0

let cmd
let args
// explorer.exe opens a file with its default app and, unlike `cmd /c start`, never reads & or ^ in the path.
if (process.platform === "win32") [cmd, args] = ["explorer.exe", [path]]
else if (process.platform === "darwin") [cmd, args] = ["open", [path]]
else if (isWsl && has("wslview")) [cmd, args] = ["wslview", [path]]
else if (isWsl) [cmd, args] = [findFirst(["explorer.exe", "/mnt/c/Windows/explorer.exe"]), [windowsPath(path)]]
else [cmd, args] = ["xdg-open", [path]]

// Some WSL distros (NixOS-WSL) keep wslpath and the Windows tools off PATH.
function findFirst(candidates) {
	return candidates.find(c => (c.startsWith("/") ? existsSync(c) : has(c))) ?? candidates[0]
}

function windowsPath(linuxPath) {
	const wslpath = findFirst(["wslpath", "/bin/wslpath", "/usr/bin/wslpath"])
	const out = spawnSync(wslpath, ["-w", linuxPath], { encoding: "utf8" })
	if (out.status === 0 && out.stdout?.trim()) return out.stdout.trim()
	return `\\\\wsl.localhost\\${process.env.WSL_DISTRO_NAME ?? "NixOS"}${linuxPath.replaceAll("/", "\\")}`
}

const child = spawn(cmd, args, { detached: true, stdio: "ignore" })
child.on("error", e => {
	console.error(`Could not open the browser (${e.message}). Open this file yourself: ${path}`)
	process.exit(1)
})
child.unref()
console.log(`Opened ${path}`)
