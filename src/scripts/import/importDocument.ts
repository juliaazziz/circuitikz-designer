import { SaveFileFormat } from "../internal"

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
	throw new Error("CircuiTikZ import is not available yet")
}
