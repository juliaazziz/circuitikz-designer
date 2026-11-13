/**
 * A parser for the subset of TikZ/CircuiTikZ syntax which the designer exports (in all its versions), plus the most
 * common variations found in hand edited code. It only deals with syntax: what the parsed paths and nodes mean is
 * decided in tikzImporter.ts
 */

export type TikzOption = {
	/** the part before "=", or the complete option if there is no "=" */
	key: string
	/** the part after "=" with one level of surrounding braces removed. undefined for flags */
	value?: string
	/** the option as written */
	raw: string
}

export type TikzCoordinate =
	| {
			kind: "point"
			/** in cm, y pointing upwards */
			x: number
			y: number
			/** "++": relative to the previous point and becomes the new previous point, "+": relative only */
			relative?: "+" | "++"
			options: TikzOption[]
	  }
	| { kind: "anchor"; node: string; anchor?: string; options: TikzOption[] }
	| { kind: "cycle" }

export type TikzNode = {
	options: TikzOption[]
	name?: string
	at?: TikzCoordinate
	content: string
}

export type TikzPathItem =
	| { kind: "coordinate"; coordinate: TikzCoordinate }
	| { kind: "line"; connector: "--" | "-|" | "|-" }
	| { kind: "to"; options: TikzOption[] }
	| { kind: "node"; node: TikzNode }

export type TikzStatement =
	| { kind: "path"; command: "draw" | "path" | "node" | "fill" | "filldraw"; options: TikzOption[]; items: TikzPathItem[]; source: string }
	| { kind: "ctikzset"; options: TikzOption[]; source: string }
	| { kind: "unknown"; source: string; reason: string }

export type TikzDocument = {
	environmentOptions: TikzOption[]
	statements: TikzStatement[]
}

export class TikzSyntaxError extends Error {}

/**
 * Remove TeX comments: everything from an unescaped % to the end of the line
 */
export function stripComments(text: string): string {
	return text
		.split(/\r?\n/)
		.map((line) => {
			for (let index = 0; index < line.length; index++) {
				if (line[index] == "\\") {
					index++ // skip the escaped character
				} else if (line[index] == "%") {
					return line.slice(0, index)
				}
			}
			return line
		})
		.join("\n")
}

/**
 * Split at all separators which are not nested inside braces, brackets or parentheses
 */
export function splitTopLevel(text: string, separator: string): string[] {
	const parts: string[] = []
	let depth = 0
	let braceDepth = 0
	let start = 0
	for (let index = 0; index < text.length; index++) {
		const char = text[index]
		if (char == "\\") {
			index++
		} else if (char == "{") {
			braceDepth++
		} else if (char == "}") {
			braceDepth--
		} else if (braceDepth > 0) {
			// brackets and parentheses inside braces are just text
			continue
		} else if (char == "[" || char == "(") {
			depth++
		} else if (char == "]" || char == ")") {
			depth--
		} else if (char == separator && depth == 0) {
			parts.push(text.slice(start, index))
			start = index + 1
		}
	}
	parts.push(text.slice(start))
	return parts
}

/**
 * remove one level of braces if the complete text is wrapped in them
 */
export function unbrace(text: string): string {
	text = text.trim()
	if (text.startsWith("{") && matchingDelimiter(text, 0) == text.length - 1) {
		return text.slice(1, -1).trim()
	}
	return text
}

const closing: Record<string, string> = { "{": "}", "[": "]", "(": ")" }

/**
 * Find the delimiter closing the one at the given index. Only braces nest inside brackets and parentheses, which
 * is how TeX reads optional arguments.
 */
export function matchingDelimiter(text: string, openIndex: number): number {
	const open = text[openIndex]
	const close = closing[open]
	let depth = 0
	let braceDepth = 0
	for (let index = openIndex; index < text.length; index++) {
		const char = text[index]
		if (char == "\\") {
			index++
			continue
		}
		if (char == "{") {
			braceDepth++
		} else if (char == "}") {
			braceDepth--
		}
		if (open != "{" && braceDepth > 0) {
			continue
		}
		if (char == open) {
			depth++
		} else if (char == close) {
			depth--
			if (depth == 0) {
				return index
			}
		}
	}
	return -1
}

export function parseOptions(text: string): TikzOption[] {
	const options: TikzOption[] = []
	for (const part of splitTopLevel(text, ",")) {
		const raw = part.trim().replace(/\s+/g, " ")
		if (raw == "") {
			continue
		}
		const equals = splitTopLevel(raw, "=")
		if (equals.length > 1) {
			options.push({ key: equals[0].trim(), value: unbrace(raw.slice(equals[0].length + 1)), raw })
		} else {
			options.push({ key: raw, raw })
		}
	}
	return options
}

/**
 * Reads tokens of a single statement
 */
class Scanner {
	private position = 0

	constructor(private text: string) {}

	public get done(): boolean {
		this.skipWhitespace()
		return this.position >= this.text.length
	}

	private skipWhitespace() {
		while (this.position < this.text.length && /\s/.test(this.text[this.position])) {
			this.position++
		}
	}

	public peek(length = 1): string {
		this.skipWhitespace()
		return this.text.slice(this.position, this.position + length)
	}

	public get rest(): string {
		return this.text.slice(this.position)
	}

	/**
	 * consume the literal if it comes next
	 */
	public accept(literal: string): boolean {
		this.skipWhitespace()
		if (this.text.startsWith(literal, this.position)) {
			this.position += literal.length
			return true
		}
		return false
	}

	/**
	 * consume the word if it comes next and is not just the beginning of a longer word
	 */
	public acceptWord(word: string): boolean {
		this.skipWhitespace()
		if (this.text.startsWith(word, this.position) && !/[a-zA-Z]/.test(this.text[this.position + word.length] ?? "")) {
			this.position += word.length
			return true
		}
		return false
	}

	/**
	 * read a group like [...], (...) or {...} and return its content
	 */
	public group(open: "[" | "(" | "{"): string {
		this.skipWhitespace()
		if (this.text[this.position] != open) {
			throw new TikzSyntaxError(`expected "${open}" at "${this.rest.slice(0, 20)}"`)
		}
		const end = matchingDelimiter(this.text, this.position)
		if (end < 0) {
			throw new TikzSyntaxError(`missing "${closing[open]}"`)
		}
		const content = this.text.slice(this.position + 1, end)
		this.position = end + 1
		return content
	}
}

function parseCoordinate(content: string, relative?: "+" | "++"): TikzCoordinate {
	let text = content.trim()
	let options: TikzOption[] = []
	if (text.startsWith("[")) {
		const end = matchingDelimiter(text, 0)
		if (end < 0) {
			throw new TikzSyntaxError(`missing "]" in coordinate (${content})`)
		}
		options = parseOptions(text.slice(1, end))
		text = text.slice(end + 1).trim()
	}

	const parts = splitTopLevel(text, ",")
	if (parts.length == 2) {
		const [x, y] = parts.map((part) => parseCoordinateNumber(part))
		if (!Number.isNaN(x) && !Number.isNaN(y)) {
			return { kind: "point", x, y, relative, options }
		}
		throw new TikzSyntaxError(`unsupported coordinate (${content})`)
	}
	if (parts.length == 1 && /^[^\s:$][^:$]*$/.test(text)) {
		const dot = text.indexOf(".")
		if (dot < 0) {
			return { kind: "anchor", node: text, options }
		}
		return { kind: "anchor", node: text.slice(0, dot).trim(), anchor: text.slice(dot + 1).trim(), options }
	}
	throw new TikzSyntaxError(`unsupported coordinate (${content})`)
}

/**
 * a coordinate component in cm. Lengths in other units are converted.
 */
function parseCoordinateNumber(text: string): number {
	const match = text.trim().match(/^(-?(?:\d+\.?\d*|\.\d+))\s*(cm|mm|pt|in)?$/)
	if (!match) {
		return NaN
	}
	const value = Number.parseFloat(match[1])
	switch (match[2]) {
		case "mm":
			return value / 10
		case "pt":
			return (value / 72) * 2.54
		case "in":
			return value * 2.54
		default:
			return value
	}
}

/**
 * parse what follows the keyword "node" (or the command \node)
 */
function parseNode(scanner: Scanner): TikzNode {
	const node: TikzNode = { options: [], content: "" }
	while (true) {
		if (scanner.peek() == "[") {
			node.options.push(...parseOptions(scanner.group("[")))
		} else if (scanner.peek() == "(") {
			node.name = scanner.group("(").trim()
		} else if (scanner.acceptWord("at")) {
			node.at = parseCoordinate(scanner.group("("))
		} else if (scanner.peek() == "{") {
			node.content = scanner.group("{")
			return node
		} else {
			throw new TikzSyntaxError(`node without content at "${scanner.rest.slice(0, 20)}"`)
		}
	}
}

function parsePath(command: "draw" | "path" | "node" | "fill" | "filldraw", body: string, source: string): TikzStatement {
	const scanner = new Scanner(body)
	const items: TikzPathItem[] = []
	const options: TikzOption[] = []

	if (command == "node") {
		items.push({ kind: "node", node: parseNode(scanner) })
	} else if (scanner.peek() == "[") {
		options.push(...parseOptions(scanner.group("[")))
	}

	while (!scanner.done) {
		if (scanner.acceptWord("node")) {
			items.push({ kind: "node", node: parseNode(scanner) })
		} else if (scanner.acceptWord("cycle")) {
			items.push({ kind: "coordinate", coordinate: { kind: "cycle" } })
		} else if (scanner.accept("--")) {
			items.push({ kind: "line", connector: "--" })
		} else if (scanner.accept("-|")) {
			items.push({ kind: "line", connector: "-|" })
		} else if (scanner.accept("|-")) {
			items.push({ kind: "line", connector: "|-" })
		} else if (scanner.acceptWord("to")) {
			items.push({ kind: "to", options: scanner.peek() == "[" ? parseOptions(scanner.group("[")) : [] })
		} else if (scanner.accept("++")) {
			items.push({ kind: "coordinate", coordinate: parseCoordinate(scanner.group("("), "++") })
		} else if (scanner.accept("+")) {
			items.push({ kind: "coordinate", coordinate: parseCoordinate(scanner.group("("), "+") })
		} else if (scanner.peek() == "(") {
			items.push({ kind: "coordinate", coordinate: parseCoordinate(scanner.group("(")) })
		} else {
			throw new TikzSyntaxError(`unsupported syntax at "${scanner.rest.slice(0, 20).trim()}"`)
		}
	}
	return { kind: "path", command, options, items, source }
}

/**
 * Split the body of a picture into its statements
 */
function parseStatements(body: string): TikzStatement[] {
	const statements: TikzStatement[] = []
	let rest = body
	while (true) {
		rest = rest.trimStart()
		if (rest == "") {
			break
		}

		// commands with a braced argument instead of a terminating semicolon
		const setCommand = rest.match(/^\\(ctikzset|tikzset|usetikzlibrary|ctikzloadstyle)\s*(?=\{)/)
		if (setCommand) {
			const open = rest.indexOf("{")
			const end = matchingDelimiter(rest, open)
			if (end < 0) {
				statements.push({ kind: "unknown", source: rest.trim(), reason: 'missing "}"' })
				break
			}
			const source = rest.slice(0, end + 1)
			if (setCommand[1] == "ctikzset") {
				statements.push({ kind: "ctikzset", options: parseOptions(rest.slice(open + 1, end)), source })
			} else if (setCommand[1] != "usetikzlibrary") {
				statements.push({ kind: "unknown", source, reason: "styles are not imported" })
			}
			rest = rest.slice(end + 1).replace(/^\s*;/, "")
			continue
		}

		const parts = splitTopLevel(rest, ";")
		const source = parts[0].trim()
		rest = rest.slice(parts[0].length + 1)
		if (source == "") {
			continue
		}

		const command = source.match(/^\\(draw|path|node|filldraw|fill)(?![a-zA-Z])/)
		if (!command) {
			statements.push({ kind: "unknown", source, reason: "unsupported command" })
			continue
		}
		try {
			statements.push(parsePath(command[1] as any, source.slice(command[0].length), source))
		} catch (error) {
			if (error instanceof TikzSyntaxError) {
				statements.push({ kind: "unknown", source, reason: error.message })
			} else {
				throw error
			}
		}
	}
	return statements
}

/**
 * Parse (Circui)TikZ code. Either a complete tikzpicture/circuitikz environment (anything around it is ignored) or
 * just the statements inside of one.
 */
export function parseTikz(text: string): TikzDocument {
	const code = stripComments(text)

	const begin = code.match(/\\begin\s*\{(tikzpicture|circuitikz)\}/)
	if (!begin) {
		return { environmentOptions: [], statements: parseStatements(code) }
	}

	let bodyStart = begin.index + begin[0].length
	let environmentOptions: TikzOption[] = []
	const afterBegin = code.slice(bodyStart)
	if (afterBegin.trimStart().startsWith("[")) {
		const open = bodyStart + afterBegin.indexOf("[")
		const end = matchingDelimiter(code, open)
		if (end < 0) {
			throw new TikzSyntaxError('missing "]" after \\begin{' + begin[1] + "}")
		}
		environmentOptions = parseOptions(code.slice(open + 1, end))
		bodyStart = end + 1
	}

	const endIndex = code.indexOf("\\end{" + begin[1] + "}", bodyStart)
	const body = code.slice(bodyStart, endIndex < 0 ? undefined : endIndex)
	return { environmentOptions, statements: parseStatements(body) }
}
