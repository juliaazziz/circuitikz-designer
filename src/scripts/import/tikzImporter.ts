import {
	arrowTips,
	basicDirections,
	ComponentSaveObject,
	ComponentSymbol,
	currentSaveVersion,
	fontSizes,
	GlobalTikzSettings,
	ImportResult,
	MainController,
	poleChoices,
	SaveFileFormat,
	strokeStyleChoices,
	TextAlign,
} from "../internal"
import {
	matchingDelimiter,
	parseOptions,
	parseTikz,
	TikzCoordinate,
	TikzNode,
	TikzOption,
	TikzStatement,
	unbrace,
} from "./tikzParser"

/**
 * Converts CircuiTikZ code back into a design. Understands everything the designer exports (in all of its versions)
 * and common variations of it. Everything which can not be converted is reported instead of being dropped silently.
 */

type Point = { x: number; y: number }
type SaveObject = ComponentSaveObject & Record<string, any>

const pxPerCm = 4800 / 127
const pxPerUnit: Record<string, number> = {
	px: 1,
	pt: 4 / 3,
	cm: pxPerCm,
	mm: pxPerCm / 10,
	in: 96,
	// font relative units of the default 10pt font
	em: (10 * 4) / 3,
	ex: (4.3 * 4) / 3,
}

// label distances are exported relative to this default gap
const defaultLabelGapCm = 0.12
// the default length of a bipole in cm: bipoles/length scales relative to it
const defaultBipoleLengthCm = 1.4

/** what a path symbol is called in hand written code */
const pathSymbolAliases: Record<string, string> = {
	"R": "american resistor",
	"resistor": "american resistor",
	"vR": "variable american resistor",
	"pR": "american potentiometer",
	"C": "capacitor",
	"eC": "ecapacitor",
	"cC": "curved capacitor",
	"vC": "variable capacitor",
	"L": "american inductor",
	"inductor": "american inductor",
	"vL": "variable american inductor",
	"D": "empty diode",
	"diode": "empty diode",
	"D*": "full diode",
	"sD": "empty Schottky diode",
	"zD": "empty Zener diode",
	"led": "empty led",
	"leD": "empty led",
	"pD": "empty photodiode",
	"V": "european voltage source",
	"vsource": "european voltage source",
	"I": "european current source",
	"isource": "european current source",
	"sV": "sinusoidal voltage source",
	"vsourcesin": "sinusoidal voltage source",
	"sI": "sinusoidal current source",
	"isourcesin": "sinusoidal current source",
	"cV": "european controlled voltage source",
	"cI": "european controlled current source",
	"vsourceAM": "american voltage source",
	"isourceAM": "american current source",
	"nos": "normal open switch",
	"ncs": "normal closed switch",
	"spst": "switch",
	"ospst": "opening switch",
	"cspst": "closing switch",
}

const namedColors: Record<string, [number, number, number]> = {
	red: [255, 0, 0],
	green: [0, 255, 0],
	blue: [0, 0, 255],
	cyan: [0, 255, 255],
	magenta: [255, 0, 255],
	yellow: [255, 255, 0],
	black: [0, 0, 0],
	white: [255, 255, 255],
	gray: [128, 128, 128],
	darkgray: [64, 64, 64],
	lightgray: [191, 191, 191],
	brown: [191, 128, 64],
	lime: [191, 255, 0],
	olive: [128, 128, 0],
	orange: [255, 128, 0],
	pink: [255, 191, 191],
	purple: [191, 0, 64],
	teal: [0, 128, 128],
	violet: [128, 0, 128],
}

const namedLineWidths: Record<string, string> = {
	"ultra thin": "0.1pt",
	"very thin": "0.2pt",
	"thin": "0.4pt",
	"semithick": "0.6pt",
	"thick": "0.8pt",
	"very thick": "1.2pt",
	"ultra thick": "1.6pt",
}

const environmentSettings: Record<string, Partial<GlobalTikzSettings>> = {
	"american voltages": { voltages: "american" },
	"european voltages": { voltages: "european" },
	"straight voltages": { voltages: "straight" },
	"raised voltages": { voltages: "raised" },
	"voltage dir=old": { voltageConvention: "old" },
	"voltage dir=RP": { voltageConvention: "RP" },
	"voltage dir=EF": { voltageConvention: "EF" },
	"voltage dir=nold": { voltageConvention: "noold" },
	"voltage dir=noold": { voltageConvention: "noold" },
	"label/align=smart": { labelOrientation: "smart" },
	"label/align=rotate": { labelOrientation: "rotate" },
	"label/align=straight": { labelOrientation: "straight" },
}

function round(value: number, digits = 3): number {
	const factor = 10 ** digits
	// avoid -0
	return Math.round(value * factor) / factor + 0
}

/** from tikz coordinates in cm to canvas coordinates in px */
function toCanvas(point: Point): Point {
	return { x: round(point.x * pxPerCm), y: round(-point.y * pxPerCm) }
}

function parseLength(text: string | undefined, defaultUnit = "pt"): { value: number; unit: string } | undefined {
	const match = text?.trim().match(/^(-?(?:\d+\.?\d*|\.\d+))\s*([a-z]{2})?$/)
	if (!match || (match[2] && !(match[2] in pxPerUnit))) {
		return undefined
	}
	return { value: Number.parseFloat(match[1]), unit: match[2] ?? defaultUnit }
}

function lengthIn(length: { value: number; unit: string }, unit: string): number {
	return (length.value * pxPerUnit[length.unit]) / pxPerUnit[unit]
}

function toHex(rgb: number[]): string {
	return "#" + rgb.map((channel) => Math.round(Math.min(255, Math.max(0, channel))).toString(16).padStart(2, "0")).join("")
}

/**
 * Convert a color as written in tikz to a hex color: the rgb format of the designer, named colors and mixes like red!50
 */
function parseColor(text: string | undefined): string | undefined {
	if (text === undefined) {
		return undefined
	}
	text = unbrace(text)
	const rgb = text.match(/^rgb\s*,\s*(\d+)\s*:\s*red\s*,\s*([\d.]+)\s*;\s*green\s*,\s*([\d.]+)\s*;\s*blue\s*,\s*([\d.]+)$/)
	if (rgb) {
		const scale = 255 / Number.parseFloat(rgb[1])
		return toHex([rgb[2], rgb[3], rgb[4]].map((channel) => Number.parseFloat(channel) * scale))
	}

	// xcolor mixes: color!percentage!otherColor!percentage!...  (the last color defaults to white)
	const parts = text.split("!").map((part) => part.trim())
	let color = namedColors[parts[0]]
	if (!color) {
		return undefined
	}
	for (let index = 1; index < parts.length; index += 2) {
		const share = Number.parseFloat(parts[index]) / 100
		const other = parts[index + 1] === undefined ? namedColors.white : namedColors[parts[index + 1]]
		if (Number.isNaN(share) || !other) {
			return undefined
		}
		color = color.map((channel, channelIndex) => channel * share + other[channelIndex] * (1 - share)) as [
			number,
			number,
			number,
		]
	}
	return toHex(color)
}

/**
 * Keeps track of which options of a statement were understood, so the rest can be reported
 */
class OptionSet {
	private remaining: TikzOption[]

	constructor(options: TikzOption[]) {
		this.remaining = [...options]
	}

	/** remove and return the option with this key */
	public take(...keys: string[]): TikzOption | undefined {
		const index = this.remaining.findIndex((option) => keys.includes(option.key))
		return index < 0 ? undefined : this.remaining.splice(index, 1)[0]
	}

	/** remove and return the first option which fulfills the condition */
	public takeWhere(condition: (option: TikzOption) => boolean): TikzOption | undefined {
		const index = this.remaining.findIndex(condition)
		return index < 0 ? undefined : this.remaining.splice(index, 1)[0]
	}

	public has(key: string): boolean {
		return this.remaining.some((option) => option.key == key)
	}

	public get rest(): TikzOption[] {
		return this.remaining
	}
}

type MathText = { value: string; color?: string }

/**
 * Decode the content of a label node: math, optionally wrapped in \textcolor
 */
function decodeMathText(content: string): MathText {
	let text = content.trim()
	let color: string | undefined
	const colored = text.match(/^\\textcolor\s*(?=\{)/)
	if (colored) {
		const colorEnd = matchingDelimiter(text, colored[0].length)
		const textStart = text.indexOf("{", colorEnd + 1)
		if (colorEnd > 0 && textStart > 0 && matchingDelimiter(text, textStart) == text.length - 1) {
			color = parseColor(text.slice(colored[0].length + 1, colorEnd))
			text = text.slice(textStart + 1, -1).trim()
		}
	}
	text = unbrace(text)
	if (text.length >= 2 && text.startsWith("$") && text.endsWith("$") && !text.slice(1, -1).includes("$")) {
		text = text.slice(1, -1)
	} else if (text != "") {
		// labels are always typeset in math mode: mark plain text and keep embedded math as it is
		text = splitMath(text)
			.map((section) => (section.math ? section.text : "\\text{" + section.text + "}"))
			.join("")
	}
	return { value: text, color }
}

/**
 * split text into math ($...$) and plain text sections
 */
function splitMath(text: string): { text: string; math: boolean }[] {
	const sections: { text: string; math: boolean }[] = []
	let current = ""
	let math = false
	for (let index = 0; index < text.length; index++) {
		const char = text[index]
		if (char == "\\" && index + 1 < text.length) {
			current += char + text[index + 1]
			index++
		} else if (char == "$") {
			if (current != "" || math) {
				sections.push({ text: current, math })
			}
			current = ""
			math = !math
		} else {
			current += char
		}
	}
	if (current != "") {
		sections.push({ text: current, math })
	}
	return sections
}

const textUnescapes: [RegExp, string][] = [
	[/\\textasciitilde(?:\{\})?/g, "~"],
	[/\\textasciicircum(?:\{\})?/g, "^"],
	[/\\textbackslash(?:\{\})?/g, "\\"],
	[/\\([#%&_{}])/g, "$1"],
]

/**
 * Decode the content of a text node: escaped text with math sections and \\ as line break
 */
function decodeText(content: string): { text: string; color?: string; fontSize?: string } {
	let text = content.trim()
	let color: string | undefined
	let fontSize: string | undefined

	const colored = text.match(/^\\textcolor\s*(?=\{)/)
	if (colored) {
		const colorEnd = matchingDelimiter(text, colored[0].length)
		const textStart = text.indexOf("{", colorEnd + 1)
		if (colorEnd > 0 && textStart > 0 && matchingDelimiter(text, textStart) == text.length - 1) {
			color = parseColor(text.slice(colored[0].length + 1, colorEnd))
			text = text.slice(textStart + 1, -1)
		}
	}

	const sized = text.match(/^\s*\\([a-zA-Z]+)\s+/)
	if (sized && fontSizes.some((size) => size.name == sized[1])) {
		fontSize = fontSizes.find((size) => size.name == sized[1]).key
		text = text.slice(sized[0].length)
	}

	const lines = splitLines(text).map((line) =>
		splitMath(line)
			.map((section) => {
				if (section.math) {
					return "$" + section.text + "$"
				}
				// a literal dollar sign stays escaped, since unescaped ones delimit math
				let plain = section.text.trim()
				for (const [pattern, replacement] of textUnescapes) {
					plain = plain.replace(pattern, replacement)
				}
				return plain
			})
			.filter((section) => section != "")
			.join(" ")
			// the placeholder of an empty line
			.replace(/^\\mbox\{\}$/, "")
	)
	return { text: lines.join("\n"), color, fontSize }
}

/**
 * split at the line breaks (\\) which are not part of math
 */
function splitLines(text: string): string[] {
	const lines: string[] = []
	let current = ""
	let math = false
	for (let index = 0; index < text.length; index++) {
		const char = text[index]
		if (char == "\\" && text[index + 1] == "\\" && !math) {
			lines.push(current)
			current = ""
			index++
		} else if (char == "\\" && index + 1 < text.length) {
			current += char + text[index + 1]
			index++
		} else {
			if (char == "$") {
				math = !math
			}
			current += char
		}
	}
	lines.push(current)
	return lines
}

class TikzImporter {
	private components: SaveObject[] = []
	private warnings: string[] = []
	private settings: Partial<GlobalTikzSettings> = {}
	/** the components created from named nodes, for labels which refer to them */
	private namedNodes = new Map<string, SaveObject>()

	private nodeSymbols = new Map<string, ComponentSymbol>()
	private pathSymbols = new Map<string, ComponentSymbol>()

	constructor() {
		for (const symbol of MainController.instance.symbols) {
			const map = symbol.isNodeSymbol ? this.nodeSymbols : this.pathSymbols
			if (!map.has(symbol.tikzName)) {
				map.set(symbol.tikzName, symbol)
			}
		}
	}

	public run(text: string): ImportResult {
		const document = parseTikz(text)

		this.readSettings(document.environmentOptions, "the picture")
		for (const statement of document.statements) {
			if (statement.kind == "unknown") {
				this.warn(statement.reason, statement.source)
			} else if (statement.kind == "ctikzset") {
				this.readSettings(statement.options, "\\ctikzset")
			} else {
				try {
					this.convertPath(statement)
				} catch (error) {
					this.warn((error as Error).message, statement.source)
				}
			}
		}

		const data: SaveFileFormat = {
			version: currentSaveVersion,
			tikzSettings: this.settings as GlobalTikzSettings,
			components: this.components,
		}
		return { data, warnings: this.warnings }
	}

	private warn(message: string, source?: string) {
		let text = message
		if (source) {
			const shortened = source.replace(/\s+/g, " ")
			text += ": " + (shortened.length > 140 ? shortened.slice(0, 140) + "…" : shortened)
		}
		this.warnings.push(text)
	}

	private warnIgnored(options: OptionSet, source: string) {
		const ignored = options.rest.map((option) => option.raw).filter((raw) => raw != "transform shape")
		if (ignored.length > 0) {
			this.warn("Ignored " + (ignored.length == 1 ? "option " : "options ") + ignored.join(", "), source)
		}
	}

	private readSettings(options: TikzOption[], where: string) {
		for (const option of options) {
			const setting = environmentSettings[option.raw]
			if (setting) {
				Object.assign(this.settings, setting)
			} else if (option.raw != "transform shape") {
				this.warn("Ignored option " + option.raw + " of " + where)
			}
		}
		// the defaults are not stored
		if (this.settings.voltages == "european") delete this.settings.voltages
		if (this.settings.voltageConvention == "noold") delete this.settings.voltageConvention
		if (this.settings.labelOrientation == "smart") delete this.settings.labelOrientation
	}

	private convertPath(statement: Extract<TikzStatement, { kind: "path" }>) {
		const source = statement.source

		// resolve all coordinates of the path
		const points: Point[] = []
		const connectors: ({ kind: "line"; connector: "--" | "-|" | "|-" } | { kind: "to"; options: TikzOption[] })[] = []
		const nodes: { node: TikzNode; position?: Point }[] = []
		let closed = false
		let current: Point | undefined

		for (const item of statement.items) {
			if (item.kind == "coordinate") {
				const coordinate = item.coordinate
				if (coordinate.kind == "cycle") {
					closed = true
					continue
				}
				if (coordinate.kind == "anchor") {
					throw new Error("Paths which start or end at the anchor of another node are not supported")
				}
				let point: Point = { x: coordinate.x, y: coordinate.y }
				if (coordinate.relative) {
					if (!current) {
						throw new Error("Relative coordinate without a previous point")
					}
					point = { x: current.x + point.x, y: current.y + point.y }
				}
				points.push(point)
				if (coordinate.relative != "+") {
					current = point
				}
			} else if (item.kind == "node") {
				const at = item.node.at
				nodes.push({ node: item.node, position: at?.kind == "point" ? { x: at.x, y: at.y } : current })
			} else {
				connectors.push(item)
			}
		}

		if (points.length > 0 && connectors.length != points.length - 1 + (closed ? 1 : 0)) {
			throw new Error("Unsupported path")
		}

		const pathOptions = new OptionSet(statement.options)
		const implicitDraw = statement.command == "draw" || statement.command == "filldraw"
		let polygon: SaveObject | undefined

		if (points.length >= 2) {
			const hasComponents = connectors.some((connector) => connector.kind == "to" && connector.options.length > 0)
			if (closed && !hasComponents) {
				polygon = this.convertPolygon(points, pathOptions, implicitDraw, statement.command)
				this.components.push(polygon)
			} else {
				// consecutive plain lines form a wire, every to[...] is a component of its own
				const style = this.readWireStyle(pathOptions, implicitDraw)
				let wirePoints: Point[] = [points[0]]
				let wireDirections: string[] = []
				const finishWire = () => {
					if (wirePoints.length > 1) {
						this.components.push({
							type: "wire",
							points: wirePoints.map(toCanvas),
							directions: wireDirections,
							...style,
						})
					}
				}
				for (let index = 0; index < points.length - 1; index++) {
					const connector = connectors[index]
					if (connector.kind == "to" && connector.options.length > 0) {
						finishWire()
						wirePoints = [points[index + 1]]
						wireDirections = []
						this.convertBipole(points[index], points[index + 1], connector.options, source)
					} else {
						wirePoints.push(points[index + 1])
						wireDirections.push(connector.kind == "line" ? connector.connector : "--")
					}
				}
				finishWire()
			}
			this.warnIgnored(pathOptions, source)
		} else if (points.length == 1 && nodes.length == 0) {
			throw new Error("A path needs at least two points")
		}

		// the nodes on the path: components and the labels belonging to them
		let previousComponent: SaveObject | undefined
		for (const { node, position } of nodes) {
			const component = this.convertNode(node, position, source)
			if (component) {
				this.components.push(component)
				previousComponent = component
				if (node.name) {
					this.namedNodes.set(node.name, component)
				}
			} else {
				this.attachAnnotation(node, position, previousComponent, polygon, points, source)
			}
		}
	}

	// ---------------------------------------------------------------------------------------------- styles

	private readFill(options: OptionSet): { fill?: { color?: string; opacity?: number } } {
		const fill: { color?: string; opacity?: number } = {}
		const color = options.take("fill")
		if (color) {
			const parsed = parseColor(color.value ?? "black")
			if (parsed) {
				fill.color = parsed
			} else {
				this.warn("Unknown color " + color.value)
			}
		}
		const opacity = options.take("fill opacity")
		if (opacity && fill.color) {
			fill.opacity = Number.parseFloat(opacity.value)
		}
		return Object.keys(fill).length > 0 ? { fill } : {}
	}

	/**
	 * @param colorKey "draw" for shapes and wires, "color" for symbols
	 * @param drawn false if the outline is only drawn when asked for, e.g. for \node and \path
	 * @param defaultWidth the width which is not stored in the save file
	 */
	private readStroke(
		options: OptionSet,
		colorKey: "draw" | "color",
		drawn: boolean,
		defaultWidth: string
	): { stroke?: Record<string, any> } {
		const stroke: Record<string, any> = {}

		const draw = options.take("draw")
		const color = colorKey == "draw" ? draw : (options.take("color") ?? draw)
		const namedColor = options.takeWhere((option) => option.value === undefined && option.raw in namedColors)
		const colorValue = color?.value ?? namedColor?.raw
		if (colorValue !== undefined && colorValue != "none") {
			const parsed = parseColor(colorValue)
			if (parsed) {
				stroke.color = parsed
			} else {
				this.warn("Unknown color " + colorValue)
			}
		}

		const visible = colorKey == "color" || drawn || (draw !== undefined && draw.value != "none")
		const opacity = options.take("draw opacity")
		if (opacity) {
			stroke.opacity = Number.parseFloat(opacity.value)
		}

		let width = "0.4pt"
		const lineWidth = options.take("line width")
		const namedWidth = options.takeWhere((option) => option.raw in namedLineWidths)
		if (lineWidth) {
			const parsed = parseLength(lineWidth.value)
			if (parsed) {
				width = round(lengthIn(parsed, "pt"), 4) + "pt"
			}
		} else if (namedWidth) {
			width = namedLineWidths[namedWidth.raw]
		}

		const dashPattern = options.take("dash pattern")
		const namedDash = options.takeWhere(
			(option) => option.raw != "solid" && strokeStyleChoices.some((style) => style.name == option.raw)
		)
		options.take("solid")
		if (dashPattern) {
			const lengths = [...dashPattern.value.matchAll(/(?:on|off)\s+([^\s]+)/g)]
				.map((match) => parseLength(match[1]))
				.map((length) => (length ? lengthIn(length, "pt") : NaN))
			const widthPt = Number.parseFloat(width)
			const style = strokeStyleChoices.find(
				(choice) =>
					choice.dasharray.length == lengths.length &&
					choice.dasharray.every((factor, index) => Math.abs(factor * widthPt - lengths[index]) < 0.01)
			)
			if (style) {
				stroke.style = style.key
			} else {
				stroke.style = "dashed"
				this.warn("The dash pattern {" + dashPattern.value + "} was replaced by a dashed line")
			}
		} else if (namedDash) {
			stroke.style = strokeStyleChoices.find((style) => style.name == namedDash.raw).key
		}

		if (!visible) {
			// an outline which is not drawn: keep the default width, so the size of shapes stays the same
			return { stroke: { opacity: 0 } }
		}
		if (width != defaultWidth) {
			stroke.width = width
		}
		return Object.keys(stroke).length > 0 ? { stroke } : {}
	}

	private readCornerRadius(options: OptionSet): { cornerRadius?: string } {
		const rounded = options.take("rounded corners")
		options.take("sharp corners")
		if (!rounded) {
			return {}
		}
		// 4pt is the tikz default
		const radius = parseLength(rounded.value ?? "4pt")
		return radius ? { cornerRadius: round(lengthIn(radius, "pt"), 2) + "pt" } : {}
	}

	private readShadow(options: OptionSet): { shadow?: Record<string, any> } {
		const shadow = options.take("drop shadow")
		if (!shadow) {
			return {}
		}
		// the tikz defaults of a drop shadow
		const info = { color: "#808080", opacity: 0.5, offsetX: "2.15pt", offsetY: "2.15pt" }
		const shadowOptions = new OptionSet(parseOptions(shadow.value ?? ""))
		const xshift = parseLength(shadowOptions.take("shadow xshift")?.value)
		const yshift = parseLength(shadowOptions.take("shadow yshift")?.value)
		const opacity = shadowOptions.take("opacity")
		const fill = parseColor(shadowOptions.take("fill")?.value)
		if (xshift) info.offsetX = round(lengthIn(xshift, "pt"), 2) + "pt"
		if (yshift) info.offsetY = round(-lengthIn(yshift, "pt"), 2) + "pt"
		if (opacity) info.opacity = Number.parseFloat(opacity.value)
		if (fill) info.color = fill
		return { shadow: info }
	}

	// ---------------------------------------------------------------------------------------------- paths

	private readWireStyle(options: OptionSet, implicitDraw: boolean): Record<string, any> {
		const style: Record<string, any> = {}

		// arrow tips are written as <start tip>-<end tip>
		const tipKey = (tikz: string): string | undefined => {
			if (tikz == "") return "none"
			if (tikz == ">" || tikz == "<") return "to"
			return arrowTips.find((tip) => tip.tikz == tikz)?.key
		}
		const arrows = options.takeWhere((option) => {
			if (option.value !== undefined) return false
			for (let index = option.raw.indexOf("-"); index >= 0; index = option.raw.indexOf("-", index + 1)) {
				if (tipKey(option.raw.slice(0, index)) && tipKey(option.raw.slice(index + 1))) return true
			}
			return false
		})
		if (arrows) {
			for (let index = arrows.raw.indexOf("-"); index >= 0; index = arrows.raw.indexOf("-", index + 1)) {
				const start = tipKey(arrows.raw.slice(0, index))
				const end = tipKey(arrows.raw.slice(index + 1))
				if (start && end) {
					if (start != "none") style.startArrow = start
					if (end != "none") style.endArrow = end
					break
				}
			}
		}

		Object.assign(style, this.readStroke(options, "draw", implicitDraw, "1pt"), this.readCornerRadius(options))
		return style
	}

	private convertPolygon(points: Point[], options: OptionSet, implicitDraw: boolean, command: string): SaveObject {
		const polygon: SaveObject = { type: "polygon", points: points.map(toCanvas) }
		if (command == "fill" || command == "filldraw") {
			if (!options.has("fill")) {
				polygon.fill = { color: "#000000" }
			}
		}
		Object.assign(
			polygon,
			this.readFill(options),
			this.readStroke(options, "draw", implicitDraw, "1pt"),
			this.readCornerRadius(options),
			this.readShadow(options)
		)
		return polygon
	}

	/**
	 * a to[...] between two points: a path symbol, a short or an open
	 */
	private convertBipole(start: Point, end: Point, toOptions: TikzOption[], source: string) {
		const options = new OptionSet(toOptions)
		const points = [toCanvas(start), toCanvas(end)]

		let component: SaveObject
		let symbol: ComponentSymbol | undefined
		let aliasValue: string | undefined
		if (options.take("short")) {
			component = { type: "short", points }
		} else if (options.take("open")) {
			component = { type: "open", points }
		} else {
			const symbolOption = options.takeWhere(
				(option) => this.pathSymbols.has(option.raw) || option.key in pathSymbolAliases
			)
			if (!symbolOption) {
				throw new Error("Unknown component to[" + (toOptions[0]?.raw ?? "") + "]")
			}
			symbol = this.pathSymbols.get(symbolOption.raw) ?? this.pathSymbols.get(pathSymbolAliases[symbolOption.key])
			if (!symbol) {
				throw new Error("Unknown component to[" + symbolOption.raw + "]")
			}
			// hand written code often gives the label as the value of the component: to[R=$R_1$]
			aliasValue = this.pathSymbols.has(symbolOption.raw) ? undefined : symbolOption.value
			component = { type: "path", id: symbol.tikzName, points }
		}

		// options of the symbol itself, e.g. variants
		if (symbol) {
			const symbolOptions: string[] = []
			while (true) {
				const option = options.takeWhere((option) => symbol.getOptionsFromOptionNames([option.raw]).length > 0)
				if (!option) break
				const found = symbol.getOptionsFromOptionNames([option.raw])[0]
				symbolOptions.push(found.displayName ?? found.name)
			}
			if (symbolOptions.length > 0) {
				component.options = symbolOptions
			}
		}

		// orientation and size
		const mirror = options.take("mirror") !== undefined
		const invert = options.take("invert") !== undefined
		let scale = 1
		const length = parseLength(
			options.take("/tikz/circuitikz/bipoles/length", "circuitikz/bipoles/length", "bipoles/length")?.value,
			"cm"
		)
		if (length) {
			scale = round(lengthIn(length, "cm") / defaultBipoleLengthCm, 2)
		}
		if (component.type == "path") {
			// american voltage sources are drawn inverted in the old voltage conventions: for them "invert" means
			// that the saved orientation is the regular one
			const conventionInverts =
				["american voltage source", "american controlled voltage source"].includes(symbol.tikzName) &&
				["old", "RP"].includes(this.settings.voltageConvention)
			const inverted = invert != conventionInverts
			if (mirror || inverted || scale != 1) {
				component.scale = { x: inverted ? -scale : scale, y: mirror ? -scale : scale }
			}
		} else if (scale != 1) {
			component.scale = scale
		}

		// poles
		const poles: { start?: string; end?: string } = {}
		const poleShortcut = options.takeWhere((option) => option.value === undefined && /^[*od]?-[*od]?$/.test(option.raw))
		if (poleShortcut) {
			const [startPole, endPole] = poleShortcut.raw.split("-")
			poles.start = poleChoices.find((choice) => choice.shortcut === startPole && startPole != "")?.key
			poles.end = poleChoices.find((choice) => choice.shortcut === endPole && endPole != "")?.key
		}
		const bipoleNodes = options.take("bipole nodes")
		if (bipoleNodes) {
			const names = [...bipoleNodes.value.matchAll(/\{([^{}]*)\}/g)].map((match) => match[1].trim())
			const poleKey = (name: string) =>
				poleChoices.find((choice) => choice.key == name && name != "none")?.key
			poles.start = poleKey(names[0])
			poles.end = poleKey(names[1])
		}
		if (poles.start || poles.end) {
			component.poles = poles
		}

		// label
		const label = options.take("l", "l^", "l_", "label")
		const labelText = label?.value ?? aliasValue
		if (labelText !== undefined && labelText.trim() != "") {
			const math = decodeMathText(labelText)
			component.label = { value: math.value }
			if (label?.key == "l_") component.label.otherSide = true
			if (math.color) component.label.color = math.color
			const distance = parseLength(options.take("label distance")?.value, "cm")
			if (distance) {
				component.label.distance = round(lengthIn(distance, "cm") + defaultLabelGapCm) + "cm"
			}
		}

		// voltage
		const voltage = options.takeWhere((option) => /^v[_^]?[<>]?$/.test(option.key) && option.value !== undefined)
		if (voltage && component.type != "short") {
			const [, position, direction] = voltage.key.match(/^v([_^]?)([<>]?)$/)
			component.voltage = { label: decodeMathText(voltage.value).value }
			if (position) component.voltage.pos = position
			if (direction) component.voltage.dir = direction
			const number = (key: string) => {
				const option = options.take(key)
				return option ? Number.parseFloat(option.value) : undefined
			}
			const distance = number("voltage/distance from node")
			const bump = number("voltage/bump b")
			const shift = number("voltage/shift")
			if (distance !== undefined) component.voltage.dist = distance
			if (bump !== undefined) component.voltage.bump = bump
			if (shift !== undefined) component.voltage.shift = shift
			const style = options.take("voltage")
			if (style) component.voltage.style = style.value
		} else if (voltage) {
			this.warn("A short can not have a voltage label", source)
		}

		// current: the order of direction and label position tells where the arrow is
		const current = options.takeWhere((option) => /^i[_^<>]{0,2}$/.test(option.key) && option.value !== undefined)
		if (current && component.type != "open") {
			const modifiers = current.key.slice(1)
			component.current = { label: decodeMathText(current.value).value }
			if (modifiers.includes("_")) component.current.below = true
			const direction = modifiers.match(/[<>]/)?.[0]
			if (direction) {
				component.current.backwards = direction == "<"
				component.current.start = modifiers.length == 1 ? direction == "<" : modifiers.startsWith(direction)
			}
			const distance = options.take("current/distance")
			if (distance) component.current.dist = Number.parseFloat(distance.value)
		} else if (current) {
			this.warn("An open can not have a current label", source)
		}

		const name = options.take("name")
		if (name && component.type == "path") {
			component.name = name.value
		}

		if (component.type == "path") {
			Object.assign(component, this.readFill(options), this.readStroke(options, "color", true, "0.4pt"))
		}

		this.warnIgnored(options, source)
		this.components.push(component)
	}

	// ---------------------------------------------------------------------------------------------- nodes

	/**
	 * @returns the component of the node or undefined if the node is not a component but a label or text
	 */
	private convertNode(node: TikzNode, position: Point | undefined, source: string): SaveObject | undefined {
		const options = new OptionSet(node.options)

		let component: SaveObject
		let symbol: ComponentSymbol | undefined
		const shape = options.take("shape")?.value ?? options.takeWhere((option) => ["rectangle", "ellipse", "circle"].includes(option.raw))?.raw
		if (shape == "rectangle") {
			component = { type: "rect" }
		} else if (shape == "ellipse" || shape == "circle") {
			component = { type: "ellipse" }
		} else if (shape !== undefined) {
			throw new Error("Unsupported shape " + shape)
		} else {
			const symbolOption = options.takeWhere((option) => this.nodeSymbols.has(option.raw))
			if (!symbolOption) {
				return undefined
			}
			symbol = this.nodeSymbols.get(symbolOption.raw)
			component = { type: "node", id: symbol.tikzName }
		}

		if (!position) {
			throw new Error("Node without a position")
		}
		component.position = toCanvas(position)

		// names like N1 are generated on export for nodes which need one for their label
		if (node.name && !/^(N|Rect|Ellipse)\d+$/.test(node.name)) {
			component.name = node.name
		}

		let rotation = Number.parseFloat(options.take("rotate")?.value ?? "0")
		const scale = { x: 1, y: 1 }
		const uniform = options.take("scale")
		if (uniform) scale.x = scale.y = Number.parseFloat(uniform.value)
		const xscale = options.take("xscale")
		if (xscale) scale.x *= Number.parseFloat(xscale.value)
		const yscale = options.take("yscale")
		if (yscale) scale.y *= Number.parseFloat(yscale.value)

		if (symbol) {
			// The exporter writes a rotation by 180° as a point reflection and the other way round. Undo this, so
			// exporting again results in the same code.
			if (rotation >= 180 && scale.x > 0 && scale.y > 0) {
				rotation -= 180
				scale.x *= -1
				scale.y *= -1
			} else if (rotation == 0 && scale.x < 0 && scale.y < 0) {
				rotation = 180
				scale.x *= -1
				scale.y *= -1
			}
			if (scale.x != 1 || scale.y != 1) {
				component.scale = scale
			}
		} else if (scale.x < 0 && scale.y < 0) {
			// shapes can not be scaled, a point reflection is a rotation
			rotation = rotation > 0 ? rotation - 180 : rotation + 180
		} else if (scale.x != 1 || scale.y != 1) {
			this.warn("Shapes can not be scaled or mirrored", source)
		}
		if (rotation != 0) {
			component.rotation = rotation
		}

		if (symbol) {
			const symbolOptions: string[] = []
			while (true) {
				const option = options.takeWhere((option) => symbol.getOptionsFromOptionNames([option.raw]).length > 0)
				if (!option) break
				const found = symbol.getOptionsFromOptionNames([option.raw])[0]
				symbolOptions.push(found.displayName ?? found.name)
			}
			if (symbolOptions.length > 0) {
				component.options = symbolOptions
			}
			Object.assign(component, this.readFill(options), this.readStroke(options, "color", true, "0.4pt"))
		} else {
			Object.assign(
				component,
				this.readFill(options),
				this.readStroke(options, "draw", false, "1pt"),
				this.readShadow(options)
			)
			if (component.type == "rect") {
				Object.assign(component, this.readCornerRadius(options))
			}

			// the exported size is the size of the outline without the line width
			const strokeWidthPx = lengthIn(parseLength(component.stroke?.width ?? "1pt"), "px")
			const minimumSize = parseLength(options.take("minimum size")?.value, "cm")
			const width = parseLength(options.take("minimum width")?.value, "cm") ?? minimumSize
			const height = parseLength(options.take("minimum height")?.value, "cm") ?? minimumSize ?? (shape == "circle" ? width : undefined)
			if (!width || !height) {
				this.warn("Shape without a size, using 1cm", source)
			}
			component.size = {
				x: round(lengthIn(width ?? { value: 1, unit: "cm" }, "px") + strokeWidthPx),
				y: round(lengthIn(height ?? { value: 1, unit: "cm" }, "px") + strokeWidthPx),
			}
			// older versions always wrote this
			options.takeWhere((option) => option.key == "inner sep" && Number.parseFloat(option.value) == 0)
		}

		if (node.content.trim() != "") {
			this.warn("Text inside of a component node is not supported: " + node.content.trim(), source)
		}
		this.warnIgnored(options, source)
		return component
	}

	/**
	 * A node which is not a component: the label of a node or polygon or the text of a rectangle
	 */
	private attachAnnotation(
		node: TikzNode,
		position: Point | undefined,
		previousComponent: SaveObject | undefined,
		polygon: SaveObject | undefined,
		polygonPoints: Point[],
		source: string
	) {
		if (node.content.trim() == "") {
			return
		}
		const options = new OptionSet(node.options)
		const anchorName = options.take("anchor")?.value
		const anchor = basicDirections.find((direction) => direction.name == anchorName && direction.key != "default")

		// the label of a named node: positioned at one of its anchors
		if (node.at?.kind == "anchor") {
			const target = this.namedNodes.get(node.at.node)
			if (!target) {
				throw new Error("Label for an unknown node " + node.at.node)
			}
			const label = this.readLabel(node, anchor, node.at)
			const position = basicDirections.find((direction) => direction.name == node.at["anchor"])
			if (position && position.key != "default") {
				label.position = position.key
				label.relativeToComponent = true
			} else if (node.at.anchor && node.at.anchor != "text") {
				this.warn("The label was moved from the anchor " + node.at.anchor + " to the default position", source)
			}
			target.label = label
			this.warnIgnored(options, source)
			return
		}

		// the text of a rectangle
		if (previousComponent?.type == "rect" && position) {
			const decoded = decodeText(node.content)
			const text: Record<string, any> = { text: decoded.text }

			const align = options.take("align")?.value
			const alignment = { left: TextAlign.LEFT, center: TextAlign.CENTER, right: TextAlign.RIGHT, justify: TextAlign.JUSTIFY }[align]
			if (alignment !== undefined && alignment != TextAlign.LEFT) {
				text.align = alignment
			}
			// the vertical position of the anchor is the vertical alignment
			if (anchor && anchor.direction.y != -1) {
				text.justify = anchor.direction.y
			}
			if (decoded.fontSize && decoded.fontSize != "normalsize") {
				text.fontSize = decoded.fontSize
			}
			if (decoded.color) {
				text.color = decoded.color
			}
			const innerSep = parseLength(options.take("inner sep")?.value)
			const textWidth = parseLength(options.take("text width")?.value, "cm")

			// The width of an outline which is not drawn is not exported, but it still is part of the size of the
			// rectangle. The width of the text tells what it was: text width = width - 2 * (inner sep + line width)
			if (previousComponent.stroke?.opacity === 0 && innerSep && textWidth) {
				const assumedWidthPx = lengthIn({ value: 1, unit: "pt" }, "px")
				const outlineWidthPx = previousComponent.size.x - assumedWidthPx
				const strokeWidthPt = Math.max(
					0,
					round(((lengthIn(textWidth, "px") + 2 * lengthIn(innerSep, "px") - outlineWidthPx) * 3) / 4, 1)
				)
				const difference = lengthIn({ value: strokeWidthPt, unit: "pt" }, "px") - assumedWidthPx
				previousComponent.size = {
					x: round(previousComponent.size.x + difference),
					y: round(previousComponent.size.y + difference),
				}
				if (strokeWidthPt == 0) {
					previousComponent.stroke = { width: "0pt" }
				} else if (strokeWidthPt != 1) {
					previousComponent.stroke.width = strokeWidthPt + "pt"
				}
			}

			// the exported inner sep includes the line width
			if (innerSep) {
				const strokeWidthPt = lengthIn(parseLength(previousComponent.stroke?.width ?? "1pt"), "pt")
				const separation = round(lengthIn(innerSep, "pt") - strokeWidthPt, 2)
				if (separation != 5) {
					text.innerSep = separation + "pt"
				}
			}
			options.take("rotate")
			previousComponent.text = text
			this.warnIgnored(options, source)
			return
		}

		// the label of a polygon: positioned relative to its bounding box
		if (polygon && position) {
			const label = this.readLabel(node, anchor, node.at)
			const xs = polygonPoints.map((point) => point.x)
			const ys = polygonPoints.map((point) => point.y)
			const center = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }
			const halfSize = { x: (Math.max(...xs) - Math.min(...xs)) / 2, y: (Math.max(...ys) - Math.min(...ys)) / 2 }
			const direction = {
				x: halfSize.x > 0 ? (position.x - center.x) / halfSize.x : 0,
				// canvas coordinates point downwards
				y: halfSize.y > 0 ? -(position.y - center.y) / halfSize.y : 0,
			}
			const labelPosition = basicDirections.find(
				(basic) =>
					basic.key != "default" &&
					Math.abs(basic.direction.x - direction.x) < 0.02 &&
					Math.abs(basic.direction.y - direction.y) < 0.02
			)
			if (labelPosition && labelPosition.key != "center") {
				label.position = labelPosition.key
			} else if (!labelPosition) {
				this.warn("The label was moved to the center of the polygon", source)
			}
			polygon.label = label
			this.warnIgnored(options, source)
			return
		}

		this.warn("Text which does not belong to a component is not supported", source)
	}

	/**
	 * the label of a node: math with an anchor and a gap, which is exported as a shift of the label position
	 */
	private readLabel(
		node: TikzNode,
		anchor: (typeof basicDirections)[number] | undefined,
		at: TikzCoordinate | undefined
	): Record<string, any> {
		const math = decodeMathText(node.content)
		const label: Record<string, any> = { value: math.value }
		if (anchor) {
			label.anchor = anchor.key
		}
		if (math.color) {
			label.color = math.color
		}

		if (anchor && at && at.kind != "cycle") {
			const shifts = new OptionSet(at.options)
			const xshift = parseLength(shifts.take("xshift")?.value, "cm")
			const yshift = parseLength(shifts.take("yshift")?.value, "cm")
			// the shift is the gap in the direction opposite to the anchor
			let gap: number | undefined
			if (xshift && anchor.direction.x != 0) {
				gap = -lengthIn(xshift, "cm") / anchor.direction.x
			} else if (yshift && anchor.direction.y != 0) {
				gap = lengthIn(yshift, "cm") / anchor.direction.y
			}
			if (gap !== undefined) {
				label.distance = round(gap + defaultLabelGapCm) + "cm"
			}
		}
		return label
	}
}

/**
 * Convert CircuiTikZ code into a design
 */
export function importTikz(text: string): ImportResult {
	return new TikzImporter().run(text)
}
