/**
 * The only bridge between the sandboxed renderer and the main process.
 * Keep in sync with DesktopAPI in src/scripts/controllers/desktopController.ts
 */

const { contextBridge, ipcRenderer } = require("electron")

contextBridge.exposeInMainWorld("desktop", {
	platform: process.platform,
	ready: () => ipcRenderer.invoke("doc:ready"),
	save: (content, saveAs, suggestedName) => ipcRenderer.invoke("doc:save", { content, saveAs, suggestedName }),
	exportFile: (content, defaultName, extensions) =>
		ipcRenderer.invoke("doc:export", { content, defaultName, extensions }),
	setState: (state) => ipcRenderer.send("doc:state", state),
	requestOpen: () => ipcRenderer.send("doc:request-open"),
	editCommand: (command) => ipcRenderer.send("edit:command", command),
	onMenu: (callback) => ipcRenderer.on("menu", (_event, action, argument) => callback(action, argument)),
	onOpenDocument: (callback) => ipcRenderer.on("doc:open", (_event, document) => callback(document)),
})
