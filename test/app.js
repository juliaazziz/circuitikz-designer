/**
 * Launches the real Electron app for the tests and gives access to its first window.
 * Inside the window all modules of the editor are available as window.ctd
 */
const path = require("node:path")
const { _electron } = require("playwright-core")

const root = path.join(__dirname, "..")

async function launchApp(args = []) {
	const app = await _electron.launch({
		executablePath: require("electron"),
		// the sandbox is not available when running as root, e.g. in containers
		args: [root, ...(process.getuid?.() === 0 ? ["--no-sandbox"] : []), ...args],
		cwd: root,
	})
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
