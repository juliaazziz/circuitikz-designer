import { Modal } from "bootstrap"
import {
	SelectionController,
	Undo,
	ExportController,
	ComponentSaveObject,
	CircuitComponent,
	SelectionMode,
	MainController,
	GlobalTikzSettings,
	EnvironmentVariableController,
	DesktopController,
	desktop,
	importDocument,
} from "../internal"
import { version } from "../../../package.json"

// bump this if something is removed or adjusted in how the save file is formatted. (No change necessary if something is added)
export let currentSaveVersion = "0.1"

export type SaveFileFormat = {
	version: string
	tikzSettings: GlobalTikzSettings
	components: ComponentSaveObject[]
	designName?: string
}

export let emtpySaveState: SaveFileFormat = {
	version: currentSaveVersion,
	tikzSettings: {} as GlobalTikzSettings,
	components: [],
}

/**
 * Controller for saving and loading designs: the native JSON format and previously exported CircuiTikZ code
 */
export class SaveController {
	private static _instance: SaveController
	public static get instance(): SaveController {
		if (!SaveController._instance) {
			SaveController._instance = new SaveController()
		}
		return SaveController._instance
	}

	private loadModal: Modal
	private modalElement: HTMLDivElement

	private loadInput: HTMLInputElement
	private loadMessage: HTMLSpanElement
	private loadButton: HTMLButtonElement
	private loadRemoveExisting: HTMLInputElement

	private loadArea: HTMLDivElement
	private loadAreaBackground: HTMLDivElement

	private reportModal: Modal
	private reportSummary: HTMLParagraphElement
	private reportList: HTMLUListElement

	public currentlyLoadedSaveVersion: string = currentSaveVersion

	private constructor() {
		this.modalElement = document.getElementById("loadModal") as HTMLDivElement
		this.loadModal = new Modal(this.modalElement)
		this.loadInput = document.getElementById("file-input") as HTMLInputElement
		this.loadMessage = document.getElementById("load-message")
		this.loadButton = document.getElementById("loadJSONButton") as HTMLButtonElement
		this.loadRemoveExisting = document.getElementById("loadCheckRemove") as HTMLInputElement
		this.loadArea = document.getElementById("dragdroparea") as HTMLDivElement
		this.loadAreaBackground = document.getElementById("dragdropbackground") as HTMLDivElement

		this.reportModal = new Modal(document.getElementById("importReportModal"))
		this.reportSummary = document.getElementById("importReportSummary") as HTMLParagraphElement
		this.reportList = document.getElementById("importReportList") as HTMLUListElement

		const opacity0 = () => {
			this.loadAreaBackground.style.opacity = "0"
		}

		this.loadArea.addEventListener("dragenter", () => {
			this.loadAreaBackground.style.opacity = "0.3"
		})
		this.loadArea.addEventListener("dragleave", opacity0)
		this.loadArea.addEventListener("drop", opacity0)
	}

	/**
	 * the complete design in the save file format
	 */
	public currentSaveData(): SaveFileFormat {
		const data: SaveFileFormat = {
			version: currentSaveVersion,
			tikzSettings: EnvironmentVariableController.instance.toJson(),
			components: MainController.instance.circuitComponents.map((component) => component.toJson()),
		}
		if (MainController.instance.designName.value) {
			data.designName = MainController.instance.designName.value
		}
		return data
	}

	save() {
		if (DesktopController.isDesktop) {
			DesktopController.instance.save(false)
		} else {
			ExportController.instance.exportJSON(JSON.stringify(this.currentSaveData(), null, 4))
		}
	}

	load() {
		if (desktop) {
			desktop.requestOpen()
			return
		}

		this.loadModal.show()

		const changeText = () => {
			const file = this.loadInput.files[0]
			this.loadMessage.textContent = file ? file.name : "No file selected"
		}

		const loadFile = () => {
			const file = this.loadInput.files[0]
			if (!file) {
				return
			}
			file.text().then(
				(text) => {
					if (this.loadFromText(text, file.name, this.loadRemoveExisting.checked, true)) {
						this.loadModal.hide()
					}
				},
				() => {
					this.loadMessage.textContent = "error reading file"
				}
			)
		}

		this.loadInput.addEventListener("change", changeText)
		this.loadButton.addEventListener("click", loadFile)

		this.modalElement.addEventListener(
			"hidden.bs.modal",
			() => {
				this.loadInput.removeEventListener("change", changeText)
				this.loadButton.removeEventListener("click", loadFile)
			},
			{ passive: true, once: true }
		)
	}

	/**
	 * Load a design from the content of a file: either a JSON save file or exported CircuiTikZ code.
	 * @returns false if the text could not be understood at all
	 */
	loadFromText(text: string, fileName: string, removeExisting: boolean, selectComponents = false): boolean {
		let result: ReturnType<typeof importDocument>
		try {
			result = importDocument(text)
		} catch (error) {
			this.showReport("“" + fileName + "” could not be opened: " + (error as Error).message, [])
			return false
		}

		if (!("version" in result.data)) {
			alert(
				"You are using an old version of the json save file format. Please override all files exported from Circuitikz Designer version 0.6 and older by reexporting your circuit to json to update them to the newest json save file format version (currently: " +
					currentSaveVersion +
					" for Circuitikz Designer version " +
					version +
					"). Old versions might be deprecated at any time and therefore might not properly load."
			)
		}

		this.loadFromJSON(result.data, selectComponents, removeExisting)
		if (removeExisting) {
			MainController.instance.designName.updateValue(result.data.designName ?? "", true, true)
		}

		if (result.warnings.length > 0) {
			this.showReport(
				"“" +
					fileName +
					"” was imported from CircuiTikZ code. " +
					result.warnings.length +
					(result.warnings.length == 1 ? " part" : " parts") +
					" could not be converted exactly:",
				result.warnings
			)
		}
		return true
	}

	private showReport(summary: string, details: string[]) {
		this.reportSummary.textContent = summary
		this.reportList.replaceChildren(
			...details.map((detail) => {
				const item = document.createElement("li")
				item.textContent = detail
				return item
			})
		)
		this.reportModal.show()
	}

	loadFromJSON(saveFile: SaveFileFormat, selectComponents = false, removeExisting = false) {
		if (removeExisting) {
			while (MainController.instance.circuitComponents.length > 0) {
				MainController.instance.removeComponent(MainController.instance.circuitComponents[0])
			}
			SelectionController.instance.deactivateSelection()
			SelectionController.instance.activateSelection()
		}

		let components = []

		if (!("version" in saveFile)) {
			// old file format
			this.currentlyLoadedSaveVersion = ""
			//@ts-ignore
			for (const component of saveFile) {
				let c = SaveController.fromJson(component)
				if (c) {
					components.push(c)
				}
			}
		} else {
			this.currentlyLoadedSaveVersion = saveFile.version

			if (saveFile.tikzSettings) {
				// check if tikzSettings are present and load them
				EnvironmentVariableController.instance.fromJson(saveFile.tikzSettings)
			}

			for (const component of saveFile.components) {
				let c = SaveController.fromJson(component)
				if (c) {
					components.push(c)
				}
			}
		}

		if (selectComponents) {
			SelectionController.instance.deactivateSelection()
			SelectionController.instance.activateSelection()
			SelectionController.instance.selectComponents(components, SelectionMode.RESET)
		}
		Undo.addState()
		this.currentlyLoadedSaveVersion = currentSaveVersion
	}

	static fromJson(saveJson: ComponentSaveObject): CircuitComponent {
		return CircuitComponent.fromJson(saveJson)
	}
}
