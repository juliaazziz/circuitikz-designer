/**
 * Exported CircuiTikZ code has to survive an import: exporting the imported design again must give the same code.
 */
const { test, before, after } = require("node:test")
const assert = require("node:assert/strict")
const { launchApp, closeApp } = require("./app")
const { buildCorpus } = require("./corpus")

let app, page, errors, corpus

before(async () => {
	;({ app, page, errors } = await launchApp())
	corpus = await page.evaluate(`(${buildCorpus.toString()})()`)
})

after(async () => {
	if (app) await closeApp(app)
})

/**
 * Lines of code are the same if they only differ in the last exported digit of a number. Sizes are exported rounded
 * to 0.001cm, so values which are derived from them (like the width of the text inside of a rectangle) can be off by
 * that much after an import.
 */
function sameCode(expected, actual) {
	if (expected === actual) {
		return true
	}
	if (expected === undefined || actual === undefined) {
		return false
	}
	const number = /-?\d+\.\d+/g
	if (expected.replace(number, "#") !== actual.replace(number, "#")) {
		return false
	}
	const expectedNumbers = expected.match(number) ?? []
	const actualNumbers = actual.match(number) ?? []
	return expectedNumbers.every((value, index) => Math.abs(value - actualNumbers[index]) < 0.0011)
}

/**
 * load a design and export it, import the export and export it again
 */
async function roundTrip(data) {
	return page.evaluate((data) => {
		const { SaveController, ExportController, importDocument } = window.ctd
		SaveController.instance.loadFromJSON(structuredClone(data), false, true)
		const exported = ExportController.instance.buildCircuiTikZ(false)
		const saved = JSON.stringify(SaveController.instance.currentSaveData())

		const imported = importDocument(exported)
		SaveController.instance.loadFromJSON(imported.data, false, true)
		const exportedAgain = ExportController.instance.buildCircuiTikZ(false)

		// and once more: the result of an import has to be stable
		SaveController.instance.loadFromJSON(importDocument(exportedAgain).data, false, true)
		const exportedThird = ExportController.instance.buildCircuiTikZ(false)

		// the embedded design data restores the design exactly
		const embedded = importDocument(ExportController.instance.buildCircuiTikZ(true))
		SaveController.instance.loadFromJSON(structuredClone(data), false, true)
		const withEmbedded = importDocument(ExportController.instance.buildCircuiTikZ(true))

		return {
			exported,
			exportedAgain,
			exportedThird,
			warnings: imported.warnings,
			componentCount: SaveController.instance.currentSaveData().components.length,
			saved,
			restored: JSON.stringify(withEmbedded.data),
			embeddedWarnings: embedded.warnings.concat(withEmbedded.warnings),
		}
	}, data)
}

test("the corpus covers every symbol", () => {
	assert.ok(corpus.length >= 10)
	assert.ok(corpus[0].data.components.length > 100)
	assert.ok(corpus[1].data.components.length > 200)
})

test("exported code is imported without loss", async (t) => {
	for (const design of corpus) {
		await t.test(design.name, async () => {
			const result = await roundTrip(design.data)
			assert.ok(result.componentCount > 0, "the design was loaded")
			assert.deepEqual(result.warnings, [], "import without warnings")

			const expected = result.exported.split("\n")
			const actual = result.exportedAgain.split("\n")
			const differences = []
			for (let index = 0; index < Math.max(expected.length, actual.length); index++) {
				if (!sameCode(expected[index], actual[index])) {
					differences.push(`line ${index + 1}\n  exported: ${expected[index]}\n  reimport: ${actual[index]}`)
				}
			}
			assert.equal(
				differences.length,
				0,
				`${differences.length} of ${expected.length} lines differ:\n` + differences.slice(0, 8).join("\n")
			)
			assert.equal(result.exportedThird, result.exportedAgain, "a second import changes nothing")

			assert.equal(result.restored, result.saved, "embedded design data restores the design exactly")
			assert.deepEqual(result.embeddedWarnings, [])
		})
	}
	assert.deepEqual(errors, [], "no errors in the app")
})

test("code edited after the export is converted instead of using outdated embedded data", async () => {
	const result = await page.evaluate(() => {
		const { SaveController, ExportController, importDocument } = window.ctd
		SaveController.instance.loadFromJSON(
			{
				version: "0.1",
				tikzSettings: {},
				components: [
					{ type: "path", id: "american resistor", points: [{ x: 0, y: 0 }, { x: 100, y: 0 }], label: { value: "R_1" } },
				],
			},
			false,
			true
		)
		const code = ExportController.instance.buildCircuiTikZ(true)
		const untouched = importDocument(code)
		const reformatted = importDocument(code.replace(/\t/g, "    ").replace("\\end{tikzpicture}", "\n\\end{tikzpicture}"))
		const edited = importDocument(code.replace("R_1", "R_2"))
		return {
			untouched: untouched.warnings,
			reformatted: reformatted.warnings,
			editedLabel: edited.data.components[0].label.value,
			editedWarnings: edited.warnings.length,
		}
	})
	assert.deepEqual(result.untouched, [])
	assert.deepEqual(result.reformatted, [], "whitespace changes keep the embedded data valid")
	assert.equal(result.editedLabel, "R_2")
	assert.equal(result.editedWarnings, 1)
})
