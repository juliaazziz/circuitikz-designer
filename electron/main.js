/**
 * Electron main process: one window per document, native menu, file handling.
 * The renderer is the bundled web app from ./dist, served via the app:// protocol. Nothing is loaded from the network.
 */

const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, net, session, shell } = require("electron")
const path = require("node:path")
const fs = require("node:fs/promises")
const { pathToFileURL } = require("node:url")

const DIST_DIR = path.join(__dirname, "..", "dist")
const APP_ORIGIN = "app://designer"
const DOCUMENT_EXTENSION = "ctd"
const DOCUMENT_FILTERS = [
	{ name: "CircuiTikZ Designer document", extensions: [DOCUMENT_EXTENSION, "json"] },
	{ name: "CircuiTikZ code", extensions: ["tikz", "tex", "pgf"] },
]
const isMac = process.platform === "darwin"
// only bundled code and assets, no network. Inline styles are needed by MathJax.
const CONTENT_SECURITY_POLICY = [
	"default-src 'self'",
	"script-src 'self'",
	"style-src 'self' 'unsafe-inline'",
	"img-src 'self' data: blob:",
	"font-src 'self' data:",
	"connect-src 'self'",
	"object-src 'none'",
	"base-uri 'none'",
	"form-action 'none'",
].join("; ")

/**
 * @typedef {object} WindowState
 * @property {string|null} filePath the file this window saves to
 * @property {string|null} untitledName name of a document without a file, e.g. imported code
 * @property {boolean} dirty unsaved changes
 * @property {boolean} empty no components on the canvas
 * @property {boolean} ready the renderer finished initialising
 * @property {{path: string|null, name: string, content: string}|null} pendingDocument to be loaded once ready
 * @property {boolean} forceClose skip the unsaved changes prompt
 * @property {"window"|"quit"|null} closeAfterSave what to do once the renderer has saved
 */

/** @type {Map<number, WindowState>} */
const windowStates = new Map()
/** files requested before the app was ready */
const startupFiles = []
let quitting = false

// an offline app: keep chromium from contacting update and telemetry services in the background
app.commandLine.appendSwitch("disable-component-update")
app.commandLine.appendSwitch("disable-background-networking")
app.commandLine.appendSwitch("disable-domain-reliability")

protocol.registerSchemesAsPrivileged([
	{
		scheme: "app",
		privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
	},
])

function registerAppProtocol() {
	protocol.handle("app", async (request) => {
		const url = new URL(request.url)
		let relativePath = decodeURIComponent(url.pathname)
		if (relativePath === "/" || relativePath === "") {
			relativePath = "/index.html"
		}
		const filePath = path.normalize(path.join(DIST_DIR, relativePath))
		if (!filePath.startsWith(DIST_DIR + path.sep)) {
			return new Response("Forbidden", { status: 403 })
		}
		try {
			const response = await net.fetch(pathToFileURL(filePath).toString())
			const headers = new Headers(response.headers)
			headers.set("Content-Security-Policy", CONTENT_SECURITY_POLICY)
			return new Response(response.body, { status: response.status, headers })
		} catch {
			return new Response("Not found", { status: 404 })
		}
	})
}

/**
 * The app works offline: nothing may be loaded from the network, neither by the pages nor by chromium itself
 * (which would otherwise download spell checker dictionaries).
 */
function blockNetwork() {
	const ses = session.defaultSession
	ses.setSpellCheckerEnabled(false)
	if (!isMac) {
		ses.setSpellCheckerLanguages([])
	}
	ses.webRequest.onBeforeRequest((details, callback) => {
		const allowed = /^(app|devtools|data|blob|file|chrome-extension):/.test(details.url)
		callback({ cancel: !allowed })
	})
}

function stateOf(win) {
	return win ? windowStates.get(win.id) : undefined
}

/**
 * the name shown in the title bar: the file name, or the name of the imported file for documents without a file
 */
function documentName(state) {
	return state.filePath ? path.basename(state.filePath) : (state.untitledName ?? "Untitled")
}

function updateWindowTitle(win) {
	const state = stateOf(win)
	if (!state) return
	win.setTitle(documentName(state))
	if (isMac) {
		win.setRepresentedFilename(state.filePath ?? "")
		win.setDocumentEdited(state.dirty)
	} else if (state.dirty) {
		win.setTitle("• " + documentName(state))
	}
}

function createWindow(pendingDocument = null) {
	const focused = BrowserWindow.getFocusedWindow()
	const bounds = focused ? focused.getBounds() : null
	const win = new BrowserWindow({
		width: bounds?.width ?? 1400,
		height: bounds?.height ?? 900,
		x: bounds ? bounds.x + 24 : undefined,
		y: bounds ? bounds.y + 24 : undefined,
		minWidth: 640,
		minHeight: 480,
		show: false,
		backgroundColor: "#212529",
		webPreferences: {
			preload: path.join(__dirname, "preload.js"),
			contextIsolation: true,
			nodeIntegration: false,
			sandbox: true,
			spellcheck: false,
		},
	})
	windowStates.set(win.id, {
		filePath: pendingDocument?.path ?? null,
		untitledName: pendingDocument && !pendingDocument.path ? pendingDocument.name : null,
		dirty: false,
		empty: true,
		ready: false,
		pendingDocument,
		forceClose: false,
		closeAfterSave: null,
	})
	const id = win.id

	win.once("ready-to-show", () => win.show())
	// the window title is the document name, not the page title
	win.on("page-title-updated", (event) => event.preventDefault())
	win.on("close", (event) => onWindowClose(win, event))
	win.on("closed", () => windowStates.delete(id))

	// the app never navigates away from its bundle; external links open in the default browser
	win.webContents.setWindowOpenHandler(({ url }) => {
		if (/^https?:\/\//.test(url)) {
			shell.openExternal(url)
		}
		return { action: "deny" }
	})
	win.webContents.on("will-navigate", (event, url) => {
		if (!url.startsWith(APP_ORIGIN + "/")) {
			event.preventDefault()
			if (/^https?:\/\//.test(url)) {
				shell.openExternal(url)
			}
		}
	})

	win.loadURL(APP_ORIGIN + "/index.html")
	updateWindowTitle(win)
	return win
}

/**
 * Ask what to do with unsaved changes before a window closes.
 */
function onWindowClose(win, event) {
	const state = stateOf(win)
	if (!state || state.forceClose || !state.dirty) {
		return
	}
	event.preventDefault()
	const choice = dialog.showMessageBoxSync(win, {
		type: "warning",
		message: `Do you want to save the changes made to "${documentName(state)}"?`,
		detail: "Your changes will be lost if you don't save them.",
		buttons: ["Save", "Cancel", "Don't Save"],
		defaultId: 0,
		cancelId: 1,
	})
	if (choice === 0) {
		state.closeAfterSave = quitting ? "quit" : "window"
		win.webContents.send("menu", "save")
	} else if (choice === 2) {
		state.forceClose = true
		win.close()
		if (quitting) {
			app.quit()
		}
	} else {
		quitting = false
	}
}

async function readDocument(filePath) {
	const content = await fs.readFile(filePath, "utf8")
	// JSON documents stay linked to their file; CircuiTikZ code is imported into an untitled document
	const isJson = /^\s*[{[]/.test(content)
	return {
		path: isJson ? filePath : null,
		name: isJson ? path.basename(filePath) : path.basename(filePath, path.extname(filePath)),
		content,
	}
}

async function openFile(filePath) {
	filePath = path.resolve(filePath)
	for (const win of BrowserWindow.getAllWindows()) {
		if (stateOf(win)?.filePath === filePath) {
			win.focus()
			return
		}
	}

	let document
	try {
		document = await readDocument(filePath)
	} catch (error) {
		dialog.showErrorBox("Could not open file", `${filePath}\n\n${error.message}`)
		return
	}
	app.addRecentDocument(filePath)

	// reuse an untouched window instead of opening a second one
	const focused = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
	const focusedState = stateOf(focused)
	if (focusedState && focusedState.ready && focusedState.empty && !focusedState.dirty && !focusedState.filePath) {
		focusedState.filePath = document.path
		focusedState.untitledName = document.path ? null : document.name
		focused.webContents.send("doc:open", document)
		updateWindowTitle(focused)
		focused.focus()
	} else if (focusedState && !focusedState.ready && !focusedState.pendingDocument && !focusedState.filePath) {
		focusedState.pendingDocument = document
		focusedState.filePath = document.path
		focusedState.untitledName = document.path ? null : document.name
		updateWindowTitle(focused)
	} else {
		createWindow(document)
	}
}

async function showOpenDialog() {
	const win = BrowserWindow.getFocusedWindow()
	const result = await dialog.showOpenDialog(win, {
		properties: ["openFile", "multiSelections"],
		filters: [
			{ name: "All supported files", extensions: DOCUMENT_FILTERS.flatMap((filter) => filter.extensions) },
			...DOCUMENT_FILTERS,
		],
	})
	if (!result.canceled) {
		for (const filePath of result.filePaths) {
			await openFile(filePath)
		}
	}
}

function sendMenuAction(action, argument) {
	BrowserWindow.getFocusedWindow()?.webContents.send("menu", action, argument)
}

function menuAction(label, action, accelerator, argument) {
	return { label, accelerator, click: () => sendMenuAction(action, argument) }
}

function buildMenu() {
	/** @type {Electron.MenuItemConstructorOptions[]} */
	const template = [
		...(isMac ?
			[
				{
					label: app.name,
					submenu: [
						{ role: "about" },
						{ type: "separator" },
						{ role: "services" },
						{ type: "separator" },
						{ role: "hide" },
						{ role: "hideOthers" },
						{ role: "unhide" },
						{ type: "separator" },
						{ role: "quit" },
					],
				},
			]
		:	[]),
		{
			label: "File",
			submenu: [
				{ label: "New", accelerator: "CmdOrCtrl+N", click: () => createWindow() },
				{ label: "Open…", accelerator: "CmdOrCtrl+O", click: showOpenDialog },
				...(isMac ?
					[
						{
							label: "Open Recent",
							role: "recentDocuments",
							submenu: [{ label: "Clear Menu", role: "clearRecentDocuments" }],
						},
					]
				:	[]),
				{ label: "Import CircuiTikZ Code…", accelerator: "CmdOrCtrl+Shift+I", click: showOpenDialog },
				{ type: "separator" },
				menuAction("Save", "save", "CmdOrCtrl+S"),
				menuAction("Save As…", "save-as", "CmdOrCtrl+Shift+S"),
				{ type: "separator" },
				menuAction("Export CircuiTikZ Code…", "export-tikz", "CmdOrCtrl+E"),
				menuAction("Export SVG…", "export-svg", "CmdOrCtrl+Shift+E"),
				{ type: "separator" },
				isMac ? { role: "close" } : { role: "quit" },
			],
		},
		{
			label: "Edit",
			submenu: [
				menuAction("Undo", "undo", "CmdOrCtrl+Z"),
				menuAction("Redo", "redo", isMac ? "Cmd+Shift+Z" : "Ctrl+Y"),
				{ type: "separator" },
				menuAction("Cut", "cut", "CmdOrCtrl+X"),
				menuAction("Copy", "copy", "CmdOrCtrl+C"),
				menuAction("Paste", "paste", "CmdOrCtrl+V"),
				menuAction("Delete", "delete"),
				menuAction("Select All", "selectAll", "CmdOrCtrl+A"),
				{ type: "separator" },
				menuAction("Copy Style", "copy-style", "CmdOrCtrl+Alt+C"),
				menuAction("Paste Style", "paste-style", "CmdOrCtrl+Alt+V"),
			],
		},
		{
			label: "Arrange",
			submenu: [
				menuAction("Rotate Clockwise", "rotate-cw", "CmdOrCtrl+R"),
				menuAction("Rotate Counterclockwise", "rotate-ccw", "CmdOrCtrl+Shift+R"),
				menuAction("Flip Vertically", "flip-vertical", "Shift+X"),
				menuAction("Flip Horizontally", "flip-horizontal", "Shift+Y"),
				{ type: "separator" },
				menuAction("Bring to Front", "to-front"),
				menuAction("Send to Back", "to-back"),
				{ type: "separator" },
				menuAction("Group", "group", "CmdOrCtrl+G"),
				menuAction("Ungroup", "ungroup", "CmdOrCtrl+Shift+G"),
			],
		},
		{
			label: "View",
			submenu: [
				menuAction("Zoom to Fit", "fit-view", "CmdOrCtrl+1"),
				menuAction("Reset View", "reset-view", "CmdOrCtrl+0"),
				menuAction("Show Grid", "toggle-grid", "CmdOrCtrl+'"),
				{ type: "separator" },
				menuAction("Component Library", "library", "CmdOrCtrl+L"),
				menuAction("Toggle Dark Mode", "toggle-dark", "CmdOrCtrl+Shift+D"),
				{ type: "separator" },
				{ role: "togglefullscreen" },
				...(app.isPackaged ? [] : [{ role: "toggleDevTools" }]),
			],
		},
		{ role: "windowMenu" },
		{
			role: "help",
			submenu: [
				menuAction("Keyboard Shortcuts and Help", "help"),
				{
					label: "CircuiTikZ Manual",
					click: () => shell.openExternal("https://ctan.org/pkg/circuitikz"),
				},
			],
		},
	]
	Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function registerIpc() {
	// the renderer is initialised: hand over the document this window was opened for
	ipcMain.handle("doc:ready", (event) => {
		const state = stateOf(BrowserWindow.fromWebContents(event.sender))
		if (!state) return null
		state.ready = true
		const document = state.pendingDocument
		state.pendingDocument = null
		return document
	})

	ipcMain.handle("doc:save", async (event, { content, saveAs, suggestedName }) => {
		const win = BrowserWindow.fromWebContents(event.sender)
		const state = stateOf(win)
		if (!state) return null

		let filePath = state.filePath
		if (!filePath || saveAs) {
			const result = await dialog.showSaveDialog(win, {
				defaultPath: filePath ?? `${suggestedName || state.untitledName || "Untitled"}.${DOCUMENT_EXTENSION}`,
				filters: [DOCUMENT_FILTERS[0]],
			})
			if (result.canceled || !result.filePath) {
				state.closeAfterSave = null
				quitting = false
				return null
			}
			filePath = result.filePath
		}

		try {
			await fs.writeFile(filePath, content, "utf8")
		} catch (error) {
			dialog.showErrorBox("Could not save file", `${filePath}\n\n${error.message}`)
			state.closeAfterSave = null
			quitting = false
			return null
		}
		state.filePath = filePath
		state.dirty = false
		app.addRecentDocument(filePath)
		updateWindowTitle(win)

		const closeAfterSave = state.closeAfterSave
		state.closeAfterSave = null
		if (closeAfterSave) {
			state.forceClose = true
			setImmediate(() => {
				win.close()
				if (closeAfterSave === "quit") {
					app.quit()
				}
			})
		}
		return { path: filePath, name: path.basename(filePath) }
	})

	ipcMain.handle("doc:export", async (event, { content, defaultName, extensions }) => {
		const win = BrowserWindow.fromWebContents(event.sender)
		const state = stateOf(win)
		const directory = state?.filePath ? path.dirname(state.filePath) : app.getPath("documents")
		const result = await dialog.showSaveDialog(win, {
			defaultPath: path.join(directory, defaultName),
			filters: extensions.map((extension) => ({
				name: extension.toUpperCase() + " file",
				extensions: [extension],
			})),
		})
		if (result.canceled || !result.filePath) return null
		try {
			await fs.writeFile(result.filePath, content, "utf8")
		} catch (error) {
			dialog.showErrorBox("Could not export file", `${result.filePath}\n\n${error.message}`)
			return null
		}
		return result.filePath
	})

	ipcMain.on("doc:state", (event, { dirty, empty, detached }) => {
		const win = BrowserWindow.fromWebContents(event.sender)
		const state = stateOf(win)
		if (!state) return
		state.dirty = Boolean(dirty)
		state.empty = Boolean(empty)
		if (detached) {
			state.filePath = null
		}
		updateWindowTitle(win)
	})

	ipcMain.on("doc:request-open", () => showOpenDialog())

	// forward clipboard/undo commands to a focused text field
	ipcMain.on("edit:command", (event, command) => {
		const contents = event.sender
		const commands = {
			undo: () => contents.undo(),
			redo: () => contents.redo(),
			cut: () => contents.cut(),
			copy: () => contents.copy(),
			paste: () => contents.paste(),
			delete: () => contents.delete(),
			selectAll: () => contents.selectAll(),
		}
		commands[command]?.()
	})
}

// macOS: file opened via Finder, the Dock or "Open Recent"
app.on("open-file", (event, filePath) => {
	event.preventDefault()
	if (app.isReady()) {
		openFile(filePath)
	} else {
		startupFiles.push(filePath)
	}
})

function filesFromArguments(argv) {
	return argv
		.slice(app.isPackaged ? 1 : 2)
		.filter((argument) => !argument.startsWith("-") && /\.(ctd|json|tikz|tex|pgf)$/i.test(argument))
}

if (!app.requestSingleInstanceLock()) {
	app.quit()
} else {
	app.on("second-instance", (_event, argv, workingDirectory) => {
		const files = filesFromArguments(argv)
		if (files.length == 0) {
			createWindow()
		}
		for (const file of files) {
			openFile(path.resolve(workingDirectory, file))
		}
	})

	app.on("before-quit", () => {
		quitting = true
	})

	app.on("window-all-closed", () => {
		if (!isMac || quitting) {
			app.quit()
		}
	})

	app.on("activate", () => {
		if (BrowserWindow.getAllWindows().length === 0) {
			createWindow()
		}
	})

	app.whenReady().then(async () => {
		blockNetwork()
		registerAppProtocol()
		registerIpc()
		buildMenu()

		startupFiles.push(...filesFromArguments(process.argv))
		if (startupFiles.length === 0) {
			createWindow()
		} else {
			for (const filePath of startupFiles) {
				try {
					const document = await readDocument(path.resolve(filePath))
					app.addRecentDocument(path.resolve(filePath))
					createWindow(document)
				} catch (error) {
					dialog.showErrorBox("Could not open file", `${filePath}\n\n${error.message}`)
				}
			}
			if (BrowserWindow.getAllWindows().length === 0) {
				createWindow()
			}
		}
	})
}
