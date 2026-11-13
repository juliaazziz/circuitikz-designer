/**
 * Launches the real Electron app for the tests and gives access to its first window.
 * Inside the window all modules of the editor are available as window.ctd
 */
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { _electron } = require("playwright-core")

const root = path.join(__dirname, "..")

async function launchApp(args = []) {
	// a fresh profile: no settings of earlier runs and no conflict with another running instance
	const profile = fs.mkdtempSync(path.join(os.tmpdir(), "ctd-profile-"))
	const app = await _electron.launch({
		executablePath: require("electron"),
		// the sandbox is not available when running as root, e.g. in containers
		args: [root, "--user-data-dir=" + profile, ...(process.getuid?.() === 0 ? ["--no-sandbox"] : []), ...args],
		cwd: root,
	})
	app.process().once("exit", () => fs.rmSync(profile, { recursive: true, force: true }))
	const page = await app.firstWindow()
	const errors = []
	page.on("pageerror", (error) => errors.push(error.message))
	await page.waitForFunction(() => window.mainController?.isInitDone, null, { timeout: 60000 })
	return { app, page, errors }
}

/**
 * Quit without the prompt for unsaved changes
 */
async function closeApp(app) {
	await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
}

module.exports = { launchApp, closeApp, root }
