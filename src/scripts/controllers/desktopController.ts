import { Modal, Offcanvas } from "bootstrap"
import {
	CanvasController,
	CopyPaste,
	ExportController,
	GroupComponent,
	MainController,
	SaveController,
	SelectionController,
	StyleController,
	Undo,
} from "../internal"

export type DesktopDocument = {
	/** null for documents which are not linked to a file, e.g. imported CircuiTikZ code */
	path: string | null
	name: string
	content: string
}

/**
 * The API exposed by electron/preload.js. Undefined when running in a browser.
 */
export type DesktopAPI = {
	platform: string
	ready(): Promise<DesktopDocument | null>
	save(content: string, saveAs: boolean, suggestedName: string): Promise<{ path: string; name: string } | null>
	exportFile(content: string, defaultName: string, extensions: string[]): Promise<string | null>
	setState(state: { dirty: boolean; empty: boolean; detached?: boolean }): void
	editCommand(command: string): void
	requestOpen(): void
	onMenu(callback: (action: string, argument?: any) => void): void
	onOpenDocument(callback: (document: DesktopDocument) => void): void
}

export const desktop: DesktopAPI | undefined = (window as any).desktop

/**
 * Connects the editor to the desktop shell: documents are files, the native menu drives the editor.
 */
export class DesktopController {
	private static _instance: DesktopController
	public static get instance(): DesktopController {
		if (!DesktopController._instance) {
			DesktopController._instance = new DesktopController()
		}
		return DesktopController._instance
	}

	public static get isDesktop(): boolean {
		return desktop !== undefined
	}

	/** the serialized document as it is stored on disk (or as it was when the window opened) */
	private savedContent: string
	private lastReportedState = ""

	private menuActions: Record<string, () => void> = {
		"save": () => this.save(false),
		"save-as": () => this.save(true),
		"export-tikz": () => ExportController.instance.exportCircuiTikZ(),
		"export-svg": () => ExportController.instance.exportSVG(),
		"undo": () => Undo.undo(),
		"redo": () => Undo.redo(),
		"cut": () => CopyPaste.cut(),
		"copy": () => CopyPaste.copy(),
		"paste": () => CopyPaste.paste(),
		"delete": () => {
			SelectionController.instance.removeSelection()
			Undo.addState()
		},
		"selectAll": () => SelectionController.instance.selectAll(),
		"copy-style": () => StyleController.instance.copyStyle(),
		"paste-style": () => StyleController.instance.pasteStyle(),
		"rotate-cw": () => this.changeSelection(() => SelectionController.instance.rotateSelection(-90)),
		"rotate-ccw": () => this.changeSelection(() => SelectionController.instance.rotateSelection(90)),
		"flip-vertical": () => this.changeSelection(() => SelectionController.instance.flipSelection(true)),
		"flip-horizontal": () => this.changeSelection(() => SelectionController.instance.flipSelection(false)),
		"to-front": () =>
			this.changeSelection(() =>
				CanvasController.instance.componentsToForeground(
					SelectionController.instance.currentlySelectedComponents
				)
			),
		"to-back": () =>
			this.changeSelection(() =>
				CanvasController.instance.componentsToBackground(
					SelectionController.instance.currentlySelectedComponents
				)
			),
		"group": () => {
			if (SelectionController.instance.currentlySelectedComponents.length > 1) {
				GroupComponent.group(SelectionController.instance.currentlySelectedComponents)
			}
		},
		"ungroup": () => {
			for (const component of [...SelectionController.instance.currentlySelectedComponents]) {
				if (component instanceof GroupComponent) {
					component.ungroup()
				}
			}
		},
		"fit-view": () => CanvasController.instance.fitView(),
		"reset-view": () => CanvasController.instance.resetView(),
		"toggle-grid": () => document.getElementById("gridVisible").click(),
		"toggle-dark": () => document.getElementById("darkModeSwitch").click(),
		"library": () => Offcanvas.getOrCreateInstance(document.getElementById("leftOffcanvas")).toggle(),
		"help": () => Modal.getOrCreateInstance(document.getElementById("helpModal")).show(),
	}

	private constructor() {}

	/**
	 * Call once the editor is fully initialised.
	 */
	public init() {
		if (!desktop) {
			return
		}
		document.documentElement.classList.add("desktop", "platform-" + desktop.platform)

		this.savedContent = this.serialize()

		desktop.onMenu((action) => this.handleMenuAction(action))
		desktop.onOpenDocument((doc) => this.openDocument(doc))
		desktop.ready().then((doc) => {
			if (doc) {
				this.openDocument(doc)
			}
		})
	}

	private changeSelection(change: () => void) {
		if (SelectionController.instance.hasSelection()) {
			change()
			Undo.addState()
		}
	}

	private handleMenuAction(action: string) {
		// clipboard and undo shortcuts belong to the text field if one is being edited
		const textCommands = ["undo", "redo", "cut", "copy", "paste", "delete", "selectAll"]
		if (textCommands.includes(action) && isEditingText()) {
			desktop.editCommand(action)
			return
		}
		this.menuActions[action]?.()
	}

	private serialize(): string {
		return JSON.stringify(SaveController.instance.currentSaveData(), null, "\t")
	}

	private openDocument(doc: DesktopDocument) {
		const success = SaveController.instance.loadFromText(doc.content, doc.name, true)
		if (!success) {
			desktop.setState({ dirty: false, empty: MainController.instance.circuitComponents.length == 0, detached: true })
			return
		}
		Undo.reset()
		CanvasController.instance.fitView()
		// imported code has no file yet: it counts as unsaved
		this.savedContent = doc.path ? this.serialize() : ""
		this.lastReportedState = ""
		this.documentChanged()
	}

	public async save(saveAs: boolean) {
		if (!desktop) {
			return
		}
		const content = this.serialize()
		const result = await desktop.save(content, saveAs, MainController.instance.designName.value)
		if (result) {
			this.savedContent = content
			this.documentChanged()
		}
	}

	/**
	 * Call whenever the document might have been edited to keep the window's "edited" state up to date
	 */
	public documentChanged() {
		if (!desktop || this.savedContent === undefined) {
			return
		}
		const state = {
			dirty: this.serialize() !== this.savedContent,
			empty: MainController.instance.circuitComponents.length == 0,
		}
		const stateString = JSON.stringify(state)
		if (stateString !== this.lastReportedState) {
			this.lastReportedState = stateString
			desktop.setState(state)
		}
	}
}

function isEditingText(): boolean {
	const element = document.activeElement as HTMLElement | null
	if (!element) {
		return false
	}
	if (element instanceof HTMLTextAreaElement || element.isContentEditable) {
		return true
	}
	if (element instanceof HTMLInputElement) {
		return !["checkbox", "radio", "range", "color", "button", "file"].includes(element.type)
	}
	return false
}
