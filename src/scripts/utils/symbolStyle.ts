import * as SVG from "@svgdotjs/svg.js"
import { defaultFill, defaultStroke } from "../internal"

/**
 * Symbols of the symbol database are instantiated via <use>, so their inner elements can not be styled per instance
 * directly. Instead the symbol definitions refer to css variables, which every instance sets on its <use> element:
 *
 * --ctd-stroke          the color of all lines (and of everything which is filled in the line color)
 * --ctd-stroke-scale    factor applied to all line widths
 * --ctd-fill            the color of the fillable areas of the symbol
 * --ctd-fill-opacity    the opacity of the fillable areas of the symbol
 */
export const symbolStroke = `var(--ctd-stroke, ${defaultStroke})`

const lineWidthAttribute = "data-ctd-line-width"
const fillDefaultAttribute = "data-ctd-fill-default"

export type SymbolStyle = {
	/** undefined: keep the default of the symbol */
	fillColor?: string
	fillOpacity: number
	/** undefined: the default line color */
	strokeColor?: string
	strokeOpacity: number
	/** line width relative to the default line width */
	strokeScale: number
	/** svg dash array, empty for solid lines */
	dashArray: string
}

export const defaultSymbolStyle: SymbolStyle = {
	fillOpacity: 1,
	strokeOpacity: 1,
	strokeScale: 1,
	dashArray: "",
}

function themedColor(color: string | null): string | null {
	if (color == "#000") {
		return symbolStroke
	} else if (color == "#fff") {
		return defaultFill
	}
	return color
}

/**
 * Prepare a symbol of the symbol database for theming (dark/light mode) and per instance styling.
 * Called once per symbol on initialization.
 * @param node the root group of the symbol
 */
export function preprocessSymbol(node: Element) {
	const elements = [node, ...node.querySelectorAll("*")]

	for (const element of elements) {
		// explicit blacks follow the line color and explicit whites the background color
		for (const attribute of ["fill", "stroke"]) {
			if (element.hasAttribute(attribute)) {
				element.setAttribute(attribute, themedColor(element.getAttribute(attribute)))
			}
		}

		// line widths scale with the line width of the instance
		if (element.hasAttribute("stroke-width")) {
			const width = Number.parseFloat(element.getAttribute("stroke-width"))
			if (!Number.isNaN(width)) {
				element.setAttribute(lineWidthAttribute, width.toString())
				;(element as SVGElement).style.strokeWidth = `calc(${width}px * var(--ctd-stroke-scale, 1))`
			}
		}
	}

	// the areas which can be filled
	for (const element of node.querySelectorAll(".fillable")) {
		const fill = element.getAttribute("fill")
		if (fill == "none" || fill == defaultFill) {
			element.setAttribute(fillDefaultAttribute, fill)
			element.setAttribute("fill", `var(--ctd-fill, ${fill})`)
			element.setAttribute("fill-opacity", "var(--ctd-fill-opacity, 1)")
		}
	}

	addMissingFill(node)
}

/**
 * add missing fill attributes where fill is undefined --> needs explicit setting, otherwise the color theme change
 * does strange things.
 */
function addMissingFill(node: Element) {
	if (node.getAttribute("fill") !== null) {
		return
	}
	for (const element of node.children) {
		if (element.nodeName === "g") {
			addMissingFill(element)
		} else if (!element.getAttribute("fill")) {
			element.setAttribute("fill", "currentColor")
		}
	}
}

/**
 * Style one instance of a symbol
 * @param use the <use> element referencing the symbol
 */
export function applySymbolStyle(use: SVG.Element, style: SymbolStyle) {
	const css = (use.node as SVGElement).style
	const setVariable = (name: string, value: string | undefined) => {
		if (value === undefined) {
			css.removeProperty(name)
		} else {
			css.setProperty(name, value)
		}
	}
	setVariable("--ctd-fill", style.fillColor)
	setVariable("--ctd-fill-opacity", style.fillColor !== undefined ? style.fillOpacity.toString() : undefined)
	setVariable("--ctd-stroke", style.strokeColor)
	setVariable("--ctd-stroke-scale", style.strokeScale != 1 ? style.strokeScale.toString() : undefined)
	css.color = style.strokeColor ?? defaultStroke
	use.attr({
		"stroke-opacity": style.strokeOpacity != 1 ? style.strokeOpacity : null,
		"stroke-dasharray": style.dashArray || null,
	})
}

/**
 * Read the style of a symbol instance back from its <use> element
 */
function readSymbolStyle(use: Element): SymbolStyle {
	const css = (use as SVGElement).style
	const variable = (name: string) => css.getPropertyValue(name).trim() || undefined
	return {
		fillColor: variable("--ctd-fill"),
		fillOpacity: Number.parseFloat(variable("--ctd-fill-opacity") ?? "1"),
		strokeColor: variable("--ctd-stroke"),
		strokeOpacity: 1,
		strokeScale: Number.parseFloat(variable("--ctd-stroke-scale") ?? "1"),
		dashArray: "",
	}
}

/**
 * For the svg export: replace the css variables of a symbol instance by plain attributes, since css variables are
 * only understood by browsers. The <use> element is redirected to a copy of the symbol which has the style of this
 * instance baked in.
 * @param use a copy of the <use> element of the instance
 * @param defs the definitions of the exported svg by id
 * @returns false if the element does not reference a symbol of the symbol database
 */
export function bakeSymbolStyle(use: Element, defs: Map<string, SVG.Element>): boolean {
	const href = use.getAttribute("href") ?? use.getAttribute("xlink:href")
	const symbolID = href?.startsWith("#") ? href.slice(1) : href
	const symbol = symbolID ? document.getElementById(symbolID) : null
	if (!symbol || !symbol.closest("#symbolDB")) {
		return false
	}

	const style = readSymbolStyle(use)
	const strokeColor = style.strokeColor ?? "#000"
	const styleKey = [style.fillColor, style.fillOpacity, style.strokeColor, style.strokeScale]
		.map((value) => (value === undefined ? "" : String(value).replace(/[^a-z0-9.]/gi, "")))
		.join("_")
	const isStyled = styleKey != "_1__1"
	const bakedID = isStyled ? symbolID + "-style" + styleKey : symbolID

	if (!defs.has(bakedID)) {
		const baked = symbol.cloneNode(true) as SVGElement
		baked.id = bakedID
		for (const element of [...baked.querySelectorAll<SVGElement>("*")]) {
			if (element.classList.contains("clickBackground")) {
				element.remove()
				continue
			}
			if (element.hasAttribute(lineWidthAttribute)) {
				const width = Number.parseFloat(element.getAttribute(lineWidthAttribute)) * style.strokeScale
				element.setAttribute("stroke-width", (+width.toFixed(5)).toString())
				element.style.removeProperty("stroke-width")
				element.removeAttribute(lineWidthAttribute)
			}
			if (element.hasAttribute(fillDefaultAttribute)) {
				const defaultValue = element.getAttribute(fillDefaultAttribute)
				element.setAttribute("fill", style.fillColor ?? (defaultValue == defaultFill ? "#fff" : defaultValue))
				if (style.fillColor !== undefined && style.fillOpacity != 1) {
					element.setAttribute("fill-opacity", style.fillOpacity.toString())
				} else {
					element.removeAttribute("fill-opacity")
				}
				element.removeAttribute(fillDefaultAttribute)
			}
			for (const attribute of ["fill", "stroke"]) {
				const value = element.getAttribute(attribute)
				if (value == symbolStroke || value == "currentColor") {
					element.setAttribute(attribute, strokeColor)
				} else if (value == defaultFill) {
					element.setAttribute(attribute, "#fff")
				}
			}
			if (element.getAttribute("style") === "") {
				element.removeAttribute("style")
			}
		}
		defs.set(bakedID, new SVG.Element(baked))
	}

	use.removeAttribute("xlink:href")
	use.setAttribute("href", "#" + bakedID)
	const css = (use as SVGElement).style
	for (const name of ["--ctd-fill", "--ctd-fill-opacity", "--ctd-stroke", "--ctd-stroke-scale", "color"]) {
		css.removeProperty(name)
	}
	if (use.getAttribute("style") === "") {
		use.removeAttribute("style")
	}
	use.setAttribute("stroke", strokeColor)
	return true
}
