import { deflateSync, inflateSync, strFromU8, strToU8 } from "fflate"
import { SaveFileFormat } from "../internal"

/**
 * Exported CircuiTikZ code can carry the complete design in a block of TeX comments at its end. Importing such a file
 * restores the design exactly, as long as the code above the block was not edited afterwards.
 *
 * % ctd-data-begin 1 <checksum of the code>
 * % <base64 of the deflated JSON save data, wrapped>
 * % ctd-data-end
 */

const beginMarker = "% ctd-data-begin"
const endMarker = "% ctd-data-end"
const formatVersion = "1"
const lineLength = 76

/**
 * FNV-1a over the code with all whitespace removed: reformatting the code does not invalidate the embedded data
 */
function checksum(code: string): string {
	let hash = 0x811c9dc5
	for (const char of code.replace(/\s+/g, "")) {
		hash ^= char.codePointAt(0)
		hash = Math.imul(hash, 0x01000193)
	}
	return (hash >>> 0).toString(16).padStart(8, "0")
}

function toBase64(bytes: Uint8Array): string {
	let binary = ""
	for (const byte of bytes) {
		binary += String.fromCharCode(byte)
	}
	return btoa(binary)
}

function fromBase64(base64: string): Uint8Array {
	const binary = atob(base64)
	const bytes = new Uint8Array(binary.length)
	for (let index = 0; index < binary.length; index++) {
		bytes[index] = binary.charCodeAt(index)
	}
	return bytes
}

/**
 * Append the design data to exported code
 */
export function embedDesignData(code: string, data: SaveFileFormat): string {
	const base64 = toBase64(deflateSync(strToU8(JSON.stringify(data)), { level: 9 }))
	const lines: string[] = []
	for (let index = 0; index < base64.length; index += lineLength) {
		lines.push("% " + base64.slice(index, index + lineLength))
	}
	return [
		code,
		"",
		"% Design data for CircuiTikZ Designer. Keep this block to be able to import and edit the circuit again.",
		`${beginMarker} ${formatVersion} ${checksum(code)}`,
		...lines,
		endMarker,
	].join("\n")
}

export type EmbeddedDesignData = {
	/** the code without the data block */
	code: string
	/** undefined if there is no (readable) data block */
	data?: SaveFileFormat
	/** true if the code was changed after the export, i.e. the embedded data is outdated */
	codeWasEdited: boolean
}

/**
 * Split exported code into the code itself and the embedded design data
 */
export function extractDesignData(text: string): EmbeddedDesignData {
	const lines = text.split(/\r?\n/)
	const beginIndex = lines.findIndex((line) => line.trim().startsWith(beginMarker))
	if (beginIndex < 0) {
		return { code: text, codeWasEdited: false }
	}
	let endIndex = lines.findIndex((line, index) => index > beginIndex && line.trim().startsWith(endMarker))
	if (endIndex < 0) {
		endIndex = lines.length
	}

	// the explanatory comment directly above the block belongs to it
	let codeEnd = beginIndex
	if (codeEnd > 0 && lines[codeEnd - 1].startsWith("% Design data for CircuiTikZ Designer")) {
		codeEnd--
	}
	const code = lines.slice(0, codeEnd).concat(lines.slice(endIndex + 1)).join("\n").trimEnd()

	const [version, storedChecksum] = lines[beginIndex].trim().slice(beginMarker.length).trim().split(/\s+/)
	if (version !== formatVersion) {
		return { code, codeWasEdited: false }
	}

	try {
		const base64 = lines
			.slice(beginIndex + 1, endIndex)
			.map((line) => line.replace(/^\s*%\s*/, "").trim())
			.join("")
		const data = JSON.parse(strFromU8(inflateSync(fromBase64(base64)))) as SaveFileFormat
		return { code, data, codeWasEdited: storedChecksum !== checksum(code) }
	} catch {
		return { code, codeWasEdited: false }
	}
}
