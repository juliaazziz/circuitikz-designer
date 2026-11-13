/**
 * The desktop shell: documents are files
 */
const { test, after } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { launchApp, closeApp } = require("./app")

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "ctd-test-"))
let app

after(async () => {
	if (app) await closeApp(app)
	fs.rmSync(directory, { recursive: true, force: true })
})

const design = {
	version: "0.1",
	tikzSettings: {},
	components: [
		{ type: "path", id: "american resistor", points: [{ x: 0, y: 0 }, { x: 100, y: 0 }], label: { value: "R_1" } },
		{ type: "node", id: "american and port", position: { x: 200, y: 0 }, fill: { color: "#ffe6cc" } },
	],
}

const windowTitle = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle())
const sendMenu = (action) =>
	app.evaluate(({ BrowserWindow }, action) => BrowserWindow.getAllWindows()[0].webContents.send("menu", action), action)
const componentCount = (page) => page.evaluate(() => window.ctd.MainController.instance.circuitComponents.length)

test("open, edit, save and export a document", async () => {
	const file = path.join(directory, "circuit.ctd")
	fs.writeFileSync(file, JSON.stringify(design))

	const errors = []
	let page
	;({ app, page } = await launchApp([file]))
	page.on("pageerror", (error) => errors.push(error.message))
	const requests = []
	page.on("request", (request) => requests.push(request.url()))

	// the file given on the command line is loaded
	await page.waitForFunction(() => window.ctd.MainController.instance.circuitComponents.length == 2)
	assert.equal(await windowTitle(), "circuit.ctd")
	assert.equal(await page.evaluate(() => document.documentElement.classList.contains("desktop")), true)

	// editing marks the window as edited, undo back to the saved state clears it again
	const edited = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle().startsWith("•"))
	await sendMenu("selectAll")
	await sendMenu("delete")
	await page.waitForFunction(() => window.ctd.MainController.instance.circuitComponents.length == 0)
	await page.waitForTimeout(100)
	if (process.platform != "darwin") assert.equal(await edited(), true)
	await sendMenu("undo")
	await page.waitForFunction(() => window.ctd.MainController.instance.circuitComponents.length == 2)
	await page.waitForTimeout(100)
	if (process.platform != "darwin") assert.equal(await edited(), false)

	// restyle through the menu and save to the same file
	await sendMenu("selectAll")
	await page.evaluate(() =>
		window.ctd.StyleController.instance.applyToSelection({ stroke: { color: "#ff0000" }, fill: { color: "#00ff00" } })
	)
	await sendMenu("save")
	await assert.doesNotReject(async () => {
		for (let attempt = 0; attempt < 50; attempt++) {
			const saved = JSON.parse(fs.readFileSync(file, "utf8"))
			if (saved.components[0].stroke?.color) return
			await page.waitForTimeout(100)
		}
		throw new Error("the file was not saved")
	})
	const saved = JSON.parse(fs.readFileSync(file, "utf8"))
	assert.equal(saved.components.length, 2)
	assert.ok(saved.components[1].fill.color)

	// "save as" and export ask for a file: answer the dialogs
	const copy = path.join(directory, "copy.ctd")
	const exported = path.join(directory, "circuit.tikz")
	await app.evaluate(({ dialog }, paths) => {
		dialog.showSaveDialog = async (_window, options) => ({
			canceled: false,
			filePath: options.defaultPath.endsWith(".tikz") ? paths.exported : paths.copy,
		})
	}, { copy, exported })
	await sendMenu("save-as")
	await page.waitForTimeout(500)
	assert.equal(await windowTitle(), "copy.ctd")
	assert.ok(fs.existsSync(copy))

	await sendMenu("export-tikz")
	await page.waitForSelector("#exportModal.show")
	await page.click("#exportModalSave")
	await page.waitForSelector("#exportModal.show", { state: "hidden" })
	const code = fs.readFileSync(exported, "utf8")
	assert.match(code, /to\[american resistor, color=\{rgb,255:red,255;green,0;blue,0\}, l=\{\$R_1\$\}\]/)
	assert.match(code, /american and port, fill=/)
	assert.match(code, /ctd-data-begin/)

	// importing the exported code opens it as a new unsaved document in a second window
	await app.evaluate(({ dialog }, exported) => {
		dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [exported] })
	}, exported)
	const newWindow = app.waitForEvent("window")
	await page.evaluate(() => window.desktop.requestOpen())
	const imported = await newWindow
	await imported.waitForFunction(() => window.ctd?.MainController.instance.circuitComponents.length == 2, null, { timeout: 60000 })
	assert.equal(await componentCount(imported), 2)
	const titles = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((window) => window.getTitle()))
	assert.ok(titles.some((title) => title.replace("• ", "") == "circuit"), "imported code is an untitled document: " + titles)

	// an offline app: nothing but the bundle is requested and nothing fails to load
	assert.deepEqual(requests.filter((url) => !url.startsWith("app://designer/") && !url.startsWith("data:") && !url.startsWith("blob:")), [])
	assert.deepEqual(errors, [])
})
