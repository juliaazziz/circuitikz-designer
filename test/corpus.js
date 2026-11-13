/**
 * Builds the designs used by the round trip tests. Runs inside the app window.
 * Together the designs contain every symbol in every variant and every property the exporter can write.
 * @returns {{name: string, data: object}[]}
 */
function buildCorpus() {
	const symbols = window.ctd.MainController.instance.symbols
	const design = (name, components, tikzSettings = {}) => ({
		name,
		data: { version: "0.1", tikzSettings, components },
	})
	const grid = (index, columns = 10, spacing = 150) => ({
		x: (index % columns) * spacing,
		y: Math.floor(index / columns) * spacing,
	})
	const optionNames = (variantOptions) => variantOptions.map((option) => option.displayName ?? option.name)
	const variantsOf = (symbol) => [...symbol._mapping.values()].map((variant) => optionNames(variant.options))

	const nodeSymbols = symbols.filter((symbol) => symbol.isNodeSymbol)
	const pathSymbols = symbols.filter((symbol) => !symbol.isNodeSymbol)
	const designs = []

	// every symbol in every variant
	let index = 0
	designs.push(
		design(
			"all node symbols and variants",
			nodeSymbols.flatMap((symbol) =>
				variantsOf(symbol).map((options) => ({
					type: "node",
					id: symbol.tikzName,
					position: grid(index++),
					...(options.length > 0 ? { options } : {}),
				}))
			)
		)
	)
	index = 0
	designs.push(
		design(
			"all path symbols and variants",
			pathSymbols.flatMap((symbol) =>
				variantsOf(symbol).map((options) => {
					const start = grid(index++)
					return {
						type: "path",
						id: symbol.tikzName,
						points: [start, { x: start.x + 100, y: start.y }],
						...(options.length > 0 ? { options } : {}),
					}
				})
			)
		)
	)

	// node properties, cycled over all node symbols
	const rotations = [0, 90, -90, 180, 45, -135]
	const scales = [undefined, { x: -1, y: 1 }, { x: 1, y: -1 }, { x: 1.5, y: 1.5 }, { x: -0.5, y: 0.5 }, { x: -2, y: -2 }]
	const directions = ["default", "center", "north", "south", "east", "west", "northeast", "northwest", "southeast", "southwest"]
	const nodeLabels = [
		undefined,
		{ value: "Q_1" },
		{ value: "\\frac{a}{b}", anchor: "north", position: "south", relativeToComponent: true },
		{ value: "x", anchor: "west", position: "east", relativeToComponent: true, distance: "0.3cm" },
		{ value: "y", color: "#ff0000", distance: "0.5cm" },
		{ value: "z", anchor: "southeast", position: "northwest", relativeToComponent: true, distance: "-0.1cm", color: "#00aa10" },
	]
	const symbolStyles = [
		{},
		{ fill: { color: "#ffe6cc" } },
		{ fill: { color: "#dae8fc", opacity: 0.5 }, stroke: { color: "#6c8ebf" } },
		{ stroke: { color: "#ff0000", width: "1pt" } },
		{ stroke: { opacity: 0.4, style: "dashed" } },
		{ stroke: { width: "0.8pt", style: "denselydashdotdot", color: "#123456" }, fill: { color: "#abcdef" } },
		{ stroke: { opacity: 0 } },
	]
	designs.push(
		design(
			"node properties",
			nodeSymbols.map((symbol, i) => {
				const label = nodeLabels[i % nodeLabels.length]
				const style = symbolStyles[i % symbolStyles.length]
				return {
					type: "node",
					id: symbol.tikzName,
					position: grid(i),
					...(rotations[i % rotations.length] ? { rotation: rotations[i % rotations.length] } : {}),
					...(scales[(i * 5) % scales.length] ? { scale: scales[(i * 5) % scales.length] } : {}),
					...(i % 4 == 1 ? { name: "node" + i } : {}),
					...(label ? { label: { ...label, value: label.value + "^{" + i + "}" } } : {}),
					...(symbol.fillable || !style.fill ? style : { stroke: style.stroke }),
				}
			})
		)
	)
	// all label anchors and positions on one symbol, in all rotations
	designs.push(
		design(
			"node label positions",
			directions.flatMap((anchor, a) =>
				directions.map((position, p) => ({
					type: "node",
					id: "nmos",
					position: grid(a * directions.length + p),
					rotation: rotations[(a + p) % rotations.length] || undefined,
					scale: scales[(a * 3 + p) % scales.length],
					label: { value: "L", anchor, position, relativeToComponent: (a + p) % 2 == 0 || undefined },
				}))
			)
		)
	)

	// path properties, cycled over all path symbols
	const endpoints = [
		{ x: 100, y: 0 },
		{ x: 0, y: 100 },
		{ x: -100, y: 0 },
		{ x: 0, y: -100 },
		{ x: 80, y: 60 },
		{ x: -70, y: 90 },
		{ x: 113.386, y: -37.795 },
	]
	const pathScales = [undefined, { x: 1, y: -1 }, { x: -1, y: 1 }, { x: -1, y: -1 }, { x: 1.5, y: 1.5 }, { x: -0.7, y: 0.7 }, { x: 2, y: -2 }]
	const poles = [
		undefined,
		{ start: "circ" },
		{ end: "ocirc" },
		{ start: "circ", end: "circ" },
		{ start: "ocirc", end: "diamondpole" },
		{ start: "diamondpole", end: "circ" },
		{ start: "squarepole" },
		{ start: "odiamondpole", end: "osquarepole" },
		{ end: "squarepole" },
	]
	const pathLabels = [
		undefined,
		{ value: "R_1" },
		{ value: "10\\,\\mathrm{k}\\Omega", otherSide: true },
		{ value: "C", distance: "0.3cm" },
		{ value: "L", otherSide: true, distance: "0cm", color: "#0000ff" },
		{ value: "\\alpha", color: "#00ff00" },
	]
	const voltages = [
		undefined,
		{ label: "v_1" },
		{ label: "u", pos: "_" },
		{ label: "u", pos: "^", dir: ">" },
		{ label: "u", dir: "<" },
		{ label: "u", pos: "_", dir: "<", style: "american" },
		{ label: "u", dist: 0.3, bump: 2.5, shift: 0.5, style: "raised" },
		{ label: "u", style: "straight", shift: -0.5 },
		{ label: "u", style: "european", dist: 0.8 },
	]
	const currents = [
		undefined,
		{ label: "i_1" },
		{ label: "i", below: true },
		{ label: "i", backwards: true },
		{ label: "i", start: true },
		{ label: "i", backwards: true, start: true },
		{ label: "i", backwards: false, start: false },
		{ label: "i", backwards: true, start: false, below: true },
		{ label: "i", backwards: false, start: true, below: true, dist: 0.2 },
		{ label: "i", dist: 0.8 },
	]
	const pathComponent = (symbol, i, origin) => {
		const end = endpoints[i % endpoints.length]
		const style = symbolStyles[(i * 3) % symbolStyles.length]
		return {
			type: "path",
			id: symbol.tikzName,
			points: [origin, { x: origin.x + end.x, y: origin.y + end.y }],
			...(pathScales[(i * 2) % pathScales.length] ? { scale: pathScales[(i * 2) % pathScales.length] } : {}),
			...(poles[i % poles.length] ? { poles: poles[i % poles.length] } : {}),
			...(pathLabels[i % pathLabels.length] ? { label: pathLabels[i % pathLabels.length] } : {}),
			...(voltages[(i * 7) % voltages.length] ? { voltage: voltages[(i * 7) % voltages.length] } : {}),
			...(currents[(i * 3) % currents.length] ? { current: currents[(i * 3) % currents.length] } : {}),
			...(i % 5 == 2 ? { name: "path" + i } : {}),
			...(symbol.fillable || !style.fill ? style : { stroke: style.stroke }),
		}
	}
	// loading time grows quadratically with the number of labelled components: keep these designs small
	const chunkSize = 50
	const pushChunks = (name, components, tikzSettings) => {
		for (let start = 0; start < components.length; start += chunkSize) {
			const part = Math.floor(start / chunkSize) + 1
			designs.push(design(name + " (part " + part + ")", components.slice(start, start + chunkSize), tikzSettings))
		}
	}
	pushChunks(
		"path properties",
		pathSymbols.map((symbol, i) => pathComponent(symbol, i, grid(i % chunkSize, 10, 250)))
	)

	// the meaning of voltage and current arrows depends on the global settings
	const sources = pathSymbols.filter((symbol) => symbol.source || /resistor|capacitor|battery/.test(symbol.tikzName))
	const settings = [
		{ voltages: "american" },
		{ voltages: "straight", voltageConvention: "old" },
		{ voltages: "raised", voltageConvention: "RP", labelOrientation: "rotate" },
		{ voltageConvention: "EF", labelOrientation: "straight" },
	]
	for (const setting of settings) {
		const components = []
		// every setting gets a different part of the combinations
		for (let variant = 0; variant < 3; variant++) {
			sources.forEach((symbol, i) => {
				const combination = i + (variant + settings.indexOf(setting) * 3) * 11
				components.push(pathComponent(symbol, combination, grid(components.length % chunkSize, 10, 250)))
			})
		}
		pushChunks("sources with " + JSON.stringify(setting), components, setting)
	}

	// shorts and opens
	const shortsAndOpens = []
	for (let i = 0; i < 40; i++) {
		const origin = grid(i, 8, 250)
		const end = endpoints[i % endpoints.length]
		const points = [origin, { x: origin.x + end.x, y: origin.y + end.y }]
		shortsAndOpens.push({
			type: "short",
			points,
			...(poles[i % poles.length] ? { poles: poles[i % poles.length] } : {}),
			...(pathLabels[(i * 5) % pathLabels.length] ? { label: pathLabels[(i * 5) % pathLabels.length] } : {}),
			...(currents[i % currents.length] ? { current: currents[i % currents.length] } : {}),
			...(i % 6 == 3 ? { scale: 1.5 } : {}),
		})
		shortsAndOpens.push({
			type: "open",
			points: points.map((point) => ({ x: point.x, y: point.y + 2000 })),
			...(poles[(i + 3) % poles.length] ? { poles: poles[(i + 3) % poles.length] } : {}),
			...(pathLabels[i % pathLabels.length] ? { label: pathLabels[i % pathLabels.length] } : {}),
			...(voltages[i % voltages.length] ? { voltage: voltages[i % voltages.length] } : {}),
			...(i % 6 == 4 ? { scale: 0.5 } : {}),
		})
	}
	designs.push(design("shorts and opens", shortsAndOpens))

	// shapes
	const shapeStyles = [
		{},
		{ fill: { color: "#dae8fc" }, stroke: { color: "#6c8ebf" } },
		{ fill: { color: "#d5e8d4", opacity: 0.5 }, stroke: { color: "#82b366", width: "2pt", style: "dashed" } },
		{ stroke: { opacity: 0 } },
		{ stroke: { opacity: 0 }, fill: { color: "#ff0000" } },
		{ stroke: { width: "0.4pt" } },
		{ stroke: { width: "3.5pt", opacity: 0.3, style: "looselydashdot" } },
		{ stroke: { width: "0pt" } },
		{ shadow: { color: "#000000", opacity: 0.5, offsetX: "2pt", offsetY: "2pt" } },
		{ shadow: { color: "#336699", opacity: 0.25, offsetX: "-3pt", offsetY: "4.5pt" }, fill: { color: "#ffffff" } },
		...window.ctd.strokeStyleChoices.map((style) => ({ stroke: { style: style.key, width: "1.5pt" } })),
	]
	const texts = [
		undefined,
		{ text: "Block" },
		{ text: "two\nlines", align: 1, justify: 0 },
		{ text: "right bottom", align: 2, justify: 1, fontSize: "small" },
		{ text: "justified text which is long enough to wrap around", align: 3, fontSize: "tiny", innerSep: "2pt" },
		{ text: "math $x^2 + \\frac{1}{2}$ inline", color: "#ff00ff", fontSize: "Large", innerSep: "8pt" },
		{ text: "special # % & _ { } ~ ^ characters and 5\\$", justify: 1 },
		{ text: "$a$\n\n$b$ end", align: 1, fontSize: "huge" },
	]
	const shapes = []
	shapeStyles.forEach((style, i) => {
		const position = grid(i, 6, 200)
		const label = nodeLabels[i % nodeLabels.length]
		shapes.push({
			type: "rect",
			position,
			size: { x: 120 + (i % 3) * 20, y: 60 + (i % 4) * 10 },
			...(i % 5 ? { rotation: rotations[i % rotations.length] || undefined } : {}),
			...style,
			...(i % 3 == 1 ? { cornerRadius: ["3pt", "8pt", "100pt"][i % 3] } : {}),
			...(texts[i % texts.length] ? { text: texts[i % texts.length] } : {}),
			...(i % 4 == 2 ? { name: "rect" + i } : {}),
			...(label && i % 2 ? { label } : {}),
		})
		shapes.push({
			type: "ellipse",
			position: { x: position.x, y: position.y + 2000 },
			size: i % 4 == 0 ? { x: 80, y: 80 } : { x: 120, y: 60 + (i % 4) * 10 },
			...(i % 5 ? { rotation: rotations[(i + 2) % rotations.length] || undefined } : {}),
			...style,
			...(i % 4 == 1 ? { name: "ellipse" + i } : {}),
			...(label ? { label } : {}),
		})
		shapes.push({
			type: "polygon",
			points: [
				{ x: position.x - 50, y: position.y + 4000 - 30 },
				{ x: position.x + 60, y: position.y + 4000 - 40 },
				{ x: position.x + 40, y: position.y + 4000 + 50 },
				...(i % 2 ? [{ x: position.x - 30, y: position.y + 4000 + 20 }] : []),
			],
			...style,
			...(i % 3 == 2 ? { cornerRadius: "5pt" } : {}),
			...(i % 2 ?
				{ label: { value: "P_{" + i + "}", anchor: directions[i % directions.length], position: directions[(i * 3) % directions.length], ...(i % 4 == 1 ? { distance: "0.4cm", color: "#aa5500" } : {}) } }
			:	{}),
		})
	})
	designs.push(design("shapes", shapes))

	// wires
	const tips = window.ctd.arrowTips.map((tip) => tip.key)
	const wires = []
	const wireStyles = [{}, { stroke: { width: "0.4pt" } }, { stroke: { color: "#9673a6", width: "2pt" } }, { stroke: { style: "dotted", opacity: 0.5, width: "0.4pt" } }, { stroke: { opacity: 0 } }]
	const allDirections = ["--", "-|", "|-"]
	for (let i = 0; i < 72; i++) {
		const origin = grid(i, 8, 300)
		const points = [origin, { x: origin.x + 100, y: origin.y + 50 }]
		const wireDirections = [allDirections[i % 3]]
		if (i % 2) {
			points.push({ x: origin.x + 150, y: origin.y - 40 })
			wireDirections.push(allDirections[(i * 2 + 1) % 3])
		}
		if (i % 4 == 3) {
			points.push({ x: origin.x + 150, y: origin.y + 120 }, { x: origin.x + 20, y: origin.y + 120 })
			wireDirections.push("-|", "|-")
		}
		wires.push({
			type: "wire",
			points,
			directions: wireDirections,
			...(tips[i % tips.length] != "none" ? { startArrow: tips[i % tips.length] } : {}),
			...(tips[(i * 3 + 1) % tips.length] != "none" ? { endArrow: tips[(i * 3 + 1) % tips.length] } : {}),
			...wireStyles[i % wireStyles.length],
			...(i % 3 == 0 ? { cornerRadius: ["4pt", "10pt"][i % 2] } : {}),
		})
	}
	designs.push(design("wires", wires))

	// a small realistic circuit with a group: groups are exported as their parts
	designs.push(
		design("grouped circuit", [
			{
				type: "group",
				components: [
					{ type: "path", id: "american resistor", points: [{ x: 0, y: 0 }, { x: 100, y: 0 }], label: { value: "R" } },
					{ type: "wire", points: [{ x: 100, y: 0 }, { x: 150, y: 50 }], directions: ["-|"], stroke: { width: "0.4pt" } },
					{ type: "node", id: "ground", position: { x: 150, y: 50 } },
				],
			},
			{ type: "rect", position: { x: 300, y: 0 }, size: { x: 100, y: 50 }, text: { text: "Load" } },
		])
	)

	return designs
}

module.exports = { buildCorpus }
