import { EditableProperty, StyleController, ComponentStylePreset } from "../internal"

/**
 * The "Style" section of the properties window: preset swatches and style actions. Always acts on the current
 * selection, so the same element works for single components and for multiple selected components.
 */
export class StylePresetProperty extends EditableProperty<never> {
	private swatchContainer: HTMLDivElement
	private buttons: HTMLButtonElement[] = []
	private pasteButton: HTMLButtonElement

	public constructor() {
		super(undefined as never, "", "style:presets")
	}

	public eq(first: never, second: never): boolean {
		return false
	}

	protected buildHTML(): HTMLElement {
		const container = document.createElement("div") as HTMLDivElement
		container.classList.add("stylePresets", "my-2")

		const header = document.createElement("div") as HTMLDivElement
		header.classList.add("fw-bold", "fs-5", "mb-1")
		header.innerText = "Style"
		container.appendChild(header)

		this.swatchContainer = document.createElement("div") as HTMLDivElement
		this.swatchContainer.classList.add("styleSwatches")
		container.appendChild(this.swatchContainer)
		this.buildSwatches()

		const actions = document.createElement("div") as HTMLDivElement
		actions.classList.add("row", "g-2", "mt-0")
		const addAction = (label: string, symbol: string, tooltip: string, callback: () => void) => {
			const col = document.createElement("div") as HTMLDivElement
			col.classList.add("col-6")
			const button = document.createElement("button") as HTMLButtonElement
			button.classList.add(
				"w-100",
				"btn",
				"btn-sm",
				"btn-outline-primary",
				"d-flex",
				"align-items-center",
				"justify-content-center",
				"gap-1"
			)
			button.setAttribute("data-bs-title", tooltip)
			button.setAttribute("data-bs-toggle", "tooltip")
			const icon = document.createElement("span") as HTMLSpanElement
			icon.classList.add("material-symbols-outlined")
			icon.innerText = symbol
			const text = document.createElement("span") as HTMLSpanElement
			text.innerText = label
			button.append(icon, text)
			button.addEventListener("click", callback)
			col.appendChild(button)
			actions.appendChild(col)
			this.buttons.push(button)
			return button
		}
		addAction("Copy style", "colorize", "Copy the style of this component (Ctrl/⌘ + Alt + C)", () => {
			StyleController.instance.copyStyle()
			this.pasteButton.disabled = false
		})
		this.pasteButton = addAction(
			"Paste style",
			"format_paint",
			"Apply the copied style to the selected components (Ctrl/⌘ + Alt + V)",
			() => StyleController.instance.pasteStyle()
		)
		addAction(
			"Set as default",
			"push_pin",
			"New components of this kind (shape, wire or symbol) are created with this style",
			() => StyleController.instance.setDefaultFromSelection()
		)
		addAction("Reset defaults", "restart_alt", "New components are created without a special style again", () =>
			StyleController.instance.resetDefaults()
		)
		container.appendChild(actions)
		return container
	}

	private buildSwatches() {
		const swatches: HTMLElement[] = StyleController.instance.presets.map((preset) => this.buildSwatch(preset))

		const addButton = document.createElement("button") as HTMLButtonElement
		addButton.classList.add("styleSwatch", "styleSwatchAdd", "material-symbols-outlined")
		addButton.innerText = "add"
		addButton.title = "Save the current style as a preset"
		addButton.addEventListener("click", () => StyleController.instance.addPresetFromSelection())
		swatches.push(addButton)

		this.swatchContainer.replaceChildren(...swatches)
	}

	private buildSwatch(preset: ComponentStylePreset): HTMLElement {
		const swatch = document.createElement("button") as HTMLButtonElement
		swatch.classList.add("styleSwatch")
		swatch.title = preset.name + (preset.custom ? " (right click to remove)" : "")

		const fill = preset.style.fill?.color
		const stroke = preset.style.stroke?.color
		swatch.style.backgroundColor = fill && fill != "default" ? fill : "transparent"
		swatch.style.borderColor = stroke && stroke != "default" ? stroke : "var(--bs-emphasis-color)"
		if (preset.style.cornerRadius && parseFloat(preset.style.cornerRadius) > 0) {
			swatch.style.borderRadius = "40%"
		}
		if (preset.style.stroke?.style && preset.style.stroke.style != "solid") {
			swatch.style.borderStyle = preset.style.stroke.style.includes("dot") ? "dotted" : "dashed"
		}
		if (preset.style.shadow) {
			swatch.style.boxShadow = "2px 2px 0 " + (preset.style.shadow.color ?? "#000") + "80"
		}

		swatch.addEventListener("click", () => StyleController.instance.applyToSelection(preset.style))
		if (preset.custom) {
			swatch.addEventListener("contextmenu", (ev) => {
				ev.preventDefault()
				StyleController.instance.removePreset(preset)
			})
		}
		return swatch
	}

	protected disable(disabled = true): void {
		this.buttons.forEach((button) => (button.disabled = disabled))
	}

	public updateHTML(): void {}

	public getMultiEditVersion(properties: StylePresetProperty[]): StylePresetProperty {
		const result = new StylePresetProperty()
		result.getHTMLElement()
		return result
	}

	/**
	 * the presets and the clipboard might have changed since the element was built
	 */
	public getHTMLElement(): HTMLElement {
		const element = super.getHTMLElement()
		this.buildSwatches()
		this.pasteButton.disabled = !StyleController.instance.canPasteStyle
		return element
	}
}
