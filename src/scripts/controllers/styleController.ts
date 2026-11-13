import {
	CircuitComponent,
	FillInfo,
	MainController,
	MessageData,
	PropertyController,
	RectangleComponent,
	SelectionController,
	ShadowInfo,
	Undo,
} from "../internal"

/**
 * The visual style of a component. Every part is optional: components ignore what they do not support and keep
 * what is not specified.
 */
export type ComponentStyle = {
	fill?: FillInfo
	stroke?: {
		color?: string | "default"
		opacity?: number
		/** e.g. "1pt" */
		width?: string
		style?: string
	}
	/** e.g. "4pt" */
	cornerRadius?: string
	shadow?: ShadowInfo | false
}

/**
 * New components get a default style depending on what they are
 */
export type StyleKind = "shape" | "wire" | "symbol"

export type ComponentStylePreset = {
	name: string
	style: ComponentStyle
	/** user presets can be removed again */
	custom?: boolean
}

function colorPreset(name: string, fill: string, stroke: string): ComponentStylePreset {
	return { name, style: { fill: { color: fill, opacity: 1 }, stroke: { color: stroke, opacity: 1 } } }
}

export const builtInStylePresets: ComponentStylePreset[] = [
	colorPreset("Default", "default", "default"),
	colorPreset("White", "#ffffff", "#000000"),
	colorPreset("Gray", "#f5f5f5", "#666666"),
	colorPreset("Blue", "#dae8fc", "#6c8ebf"),
	colorPreset("Green", "#d5e8d4", "#82b366"),
	colorPreset("Orange", "#ffe6cc", "#d79b00"),
	colorPreset("Yellow", "#fff2cc", "#d6b656"),
	colorPreset("Red", "#f8cecc", "#b85450"),
	colorPreset("Purple", "#e1d5e7", "#9673a6"),
]

const customPresetsKey = "circuitikz-designer-style-presets"
const defaultStylesKey = "circuitikz-designer-default-styles"

/**
 * Style presets, default styles for new components and copy/paste of styles
 */
export class StyleController {
	private static _instance: StyleController
	public static get instance(): StyleController {
		if (!StyleController._instance) {
			StyleController._instance = new StyleController()
		}
		return StyleController._instance
	}

	private clipboard: ComponentStyle | null = null
	private customPresets: ComponentStylePreset[]
	private defaultStyles: Partial<Record<StyleKind, ComponentStyle>>

	private constructor() {
		this.customPresets = readStorage<ComponentStylePreset[]>(customPresetsKey, [])
		this.defaultStyles = readStorage(defaultStylesKey, {})

		// presets and defaults are shared between all windows
		window.addEventListener("storage", (event) => {
			if (event.key == customPresetsKey) {
				this.customPresets = readStorage<ComponentStylePreset[]>(customPresetsKey, [])
				this.notify()
			} else if (event.key == defaultStylesKey) {
				this.defaultStyles = readStorage(defaultStylesKey, {})
			}
		})
		MainController.instance.broadcastChannel.addEventListener("message", (event) => {
			const message = event.data as MessageData
			if (message.type == "style-clipboard") {
				this.clipboard = message.payload
				this.notify()
			}
		})
	}

	/**
	 * the list of presets changed: rebuild the properties window
	 */
	private notify() {
		PropertyController.instance.update()
	}

	public get presets(): ComponentStylePreset[] {
		return [...builtInStylePresets, ...this.customPresets]
	}

	private get selection(): CircuitComponent[] {
		return SelectionController.instance.currentlySelectedComponents
	}

	/**
	 * the first selected component which can be styled
	 */
	private get styleSource(): CircuitComponent | undefined {
		return this.selection.find((component) => Object.keys(component.getStyle()).length > 0)
	}

	/**
	 * Restyle all selected components
	 */
	public applyToSelection(style: ComponentStyle) {
		if (this.selection.length == 0) {
			return
		}
		for (const component of this.selection) {
			component.setStyle(structuredClone(style))
		}
		Undo.addState()
	}

	public copyStyle() {
		const source = this.styleSource
		if (source) {
			this.clipboard = source.getStyle()
			MainController.instance.sendBroadcastMessage("style-clipboard", this.clipboard)
		}
	}

	public pasteStyle() {
		if (this.clipboard) {
			this.applyToSelection(this.clipboard)
		}
	}

	public get canPasteStyle(): boolean {
		return this.clipboard != null
	}

	/**
	 * Save the style of the selected component as a new preset
	 */
	public addPresetFromSelection(): boolean {
		const source = this.styleSource
		if (!source) {
			return false
		}
		let index = this.customPresets.length + 1
		while (this.customPresets.some((preset) => preset.name == "Custom " + index)) {
			index++
		}
		this.customPresets.push({ name: "Custom " + index, style: source.getStyle(), custom: true })
		writeStorage(customPresetsKey, this.customPresets)
		this.notify()
		return true
	}

	public removePreset(preset: ComponentStylePreset) {
		this.customPresets = this.customPresets.filter((other) => other.name != preset.name)
		writeStorage(customPresetsKey, this.customPresets)
		this.notify()
	}

	/**
	 * Use the style of the selected components for all components of the same kind which are created from now on
	 */
	public setDefaultFromSelection() {
		for (const component of this.selection) {
			const kind = component.styleKind
			if (kind) {
				this.defaultStyles[kind] = component.getStyle()
			}
		}
		writeStorage(defaultStylesKey, this.defaultStyles)
	}

	public resetDefaults() {
		this.defaultStyles = {}
		writeStorage(defaultStylesKey, this.defaultStyles)
	}

	/**
	 * Style a newly created component with the default style of its kind
	 */
	public applyDefaultStyle(component: CircuitComponent) {
		if (component instanceof RectangleComponent && component.isTextBox) {
			// text boxes have their own default look
			return
		}
		const kind = component.styleKind
		if (kind && this.defaultStyles[kind]) {
			component.setStyle(structuredClone(this.defaultStyles[kind]), false)
		}
	}
}

function readStorage<T>(key: string, fallback: T): T {
	try {
		const value = localStorage.getItem(key)
		return value ? (JSON.parse(value) as T) : fallback
	} catch {
		return fallback
	}
}

function writeStorage(key: string, value: unknown) {
	try {
		localStorage.setItem(key, JSON.stringify(value))
	} catch {
		// storage might be unavailable: presets are then only kept for this session
	}
}
