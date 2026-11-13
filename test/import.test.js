/**
 * Import of code which was not written by the current exporter: hand written variations and old versions
 */
const { test, before, after } = require("node:test")
const assert = require("node:assert/strict")
const { launchApp, closeApp } = require("./app")

let app, page

before(async () => {
	;({ app, page } = await launchApp())
})

after(async () => {
	if (app) await closeApp(app)
})

const importCode = (code) => page.evaluate((code) => window.ctd.importDocument(code), code)
const cm = 4800 / 127

test("hand written code", async () => {
	const { data, warnings } = await importCode(String.raw`
		\begin{circuitikz}[american voltages]
			% a comment with a ; and a \draw
			\draw (0,0) to[V=$V_0$, invert] (0,2) -- (2,2)
				to[R=$R_1$, *-*, i>^=$i_1$] ++(0,-2) -- (0,0);
			\draw[thick, red, dashed, ->] (2,2) -- ++(2,0) |- (5,0);
			\node[ground] at (0,0) {};
			\node[op amp, fill=yellow!50, scale=1.5] (opamp) at (4, 1) {};
			\draw (opamp.out) -- (6,1);
			\foreach \x in {1,2} { \node at (\x,0) {}; }
		\end{circuitikz}`)

	assert.equal(data.tikzSettings.voltages, "american")
	const types = data.components.map((component) => component.id ?? component.type)
	assert.deepEqual(types, ["european voltage source", "wire", "american resistor", "wire", "wire", "ground", "op amp"])

	const [source, , resistor, , styledWire, , opamp] = data.components
	assert.equal(source.label.value, "V_0")
	assert.deepEqual(source.scale, { x: -1, y: 1 })

	// relative coordinates
	assert.deepEqual(resistor.points, [
		{ x: +(2 * cm).toFixed(3), y: +(-2 * cm).toFixed(3) },
		{ x: +(2 * cm).toFixed(3), y: 0 },
	])
	assert.deepEqual(resistor.poles, { start: "circ", end: "circ" })
	assert.deepEqual(resistor.current, { label: "i_1", backwards: false, start: true })

	assert.deepEqual(styledWire.stroke, { color: "#ff0000", width: "0.8pt", style: "dashed" })
	assert.equal(styledWire.endArrow, "to")
	assert.deepEqual(styledWire.directions, ["--", "|-"])
	assert.equal(styledWire.points.length, 3)

	assert.equal(opamp.name, "opamp")
	assert.deepEqual(opamp.scale, { x: 1.5, y: 1.5 })
	assert.deepEqual(opamp.fill, { color: "#ffff80" })

	// what is not supported is reported
	assert.equal(warnings.length, 2)
	assert.match(warnings[0], /anchor of another node/)
	assert.match(warnings[1], /foreach/)
})

test("code exported by version 0.5 of the web app", async () => {
	const { data, warnings } = await importCode(String.raw`
\begin{tikzpicture}
	% Paths, nodes and wires:
	\draw node[nmos, rotate=90] (N1) at (2.5, -1.25) {} node[anchor=south] at ([yshift=0.1cm]N1.text){$Q_1$};
	\draw (0, 0) to[american resistor, name=R1, l_={$R_1$}, label distance=0.05cm, mirror] (2.5, 0);
	\node[shape=rectangle, draw, line width=1pt, inner sep=0, minimum width=2cm, minimum height=1cm](Rect1) at (5, 0){} node[anchor=north] at (Rect1.south){$\mathrm{box}$};
	\draw[line width=1pt, -latex] (0, 0) -| (1.25, -2.5) -- (2.5, -2.5);
\end{tikzpicture}`)
	assert.deepEqual(warnings, [])
	const [nmos, resistor, rect, wire] = data.components
	assert.equal(nmos.id, "nmos")
	assert.equal(nmos.rotation, 90)
	assert.equal(nmos.name, undefined, "generated names are not kept")
	assert.equal(nmos.label.value, "Q_1")
	assert.equal(nmos.label.anchor, "south")

	assert.equal(resistor.name, "R1")
	assert.deepEqual(resistor.label, { value: "R_1", otherSide: true, distance: "0.17cm" })
	assert.deepEqual(resistor.scale, { x: 1, y: -1 })

	assert.equal(rect.type, "rect")
	assert.equal(rect.label.value, "\\mathrm{box}")
	assert.equal(rect.label.position, "south")
	assert.equal(rect.stroke, undefined, "1pt is the default line width of shapes")

	assert.deepEqual(wire.directions, ["-|", "--"])
	assert.equal(wire.endArrow, "latex")
})

test("files which are neither a design nor code are rejected", async () => {
	const message = await page.evaluate(() => {
		try {
			window.ctd.importDocument("Dear reader,\nthis is a letter.")
			return null
		} catch (error) {
			return error.message
		}
	})
	assert.match(message, /neither a saved design nor CircuiTikZ code|no supported CircuiTikZ code/)
})
