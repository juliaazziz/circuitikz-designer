import { extractDesignData, importTikz, SaveFileFormat } from "../internal"

export type ImportResult = {
	data: SaveFileFormat
	/** human readable notes about everything which could not be converted exactly */
	warnings: string[]
}

/**
 * Convert the content of a file into a design: either a JSON save file or exported CircuiTikZ code.
 * Throws if the text is neither.
 */
export function importDocument(text: string): ImportResult {
	if (/^\s*[{[]/.test(text)) {
		return { data: JSON.parse(text), warnings: [] }
	}

	// exported code might carry the complete design, which is only valid as long as the code was not edited
	const embedded = extractDesignData(text)
	if (embedded.data && !embedded.codeWasEdited) {
		return { data: embedded.data, warnings: [] }
	}

	const result = importTikz(embedded.code)
	if (result.data.components.length == 0) {
		throw new Error(
			result.warnings.length > 0 ?
				"no supported CircuiTikZ code was found (" + result.warnings[0] + ")"
			:	"the file contains neither a saved design nor CircuiTikZ code"
		)
	}
	if (embedded.data) {
		result.warnings.unshift(
			"The code was edited after it was exported: the embedded design data was ignored and the code itself was converted."
		)
	}
	return result
}
