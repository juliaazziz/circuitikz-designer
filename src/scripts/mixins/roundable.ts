import * as SVG from "@svgdotjs/svg.js"
import {
	AbstractConstructor,
	CircuitComponent,
	ComponentSaveObject,
	ComponentStyle,
	PropertyCategories,
	SliderProperty,
} from "../internal"

export interface Roundable {
	cornerRadius: SVG.Number
	cornerRadiusProperty: SliderProperty
}

/**
 * Adds rounded corners to a component. Has to be applied on top of Strokable, since the setting is shown as part of the stroke.
 */
export function Roundable<TBase extends AbstractConstructor<CircuitComponent>>(Base: TBase) {
	abstract class Roundable extends Base {
		protected cornerRadius: SVG.Number
		protected cornerRadiusProperty: SliderProperty

		constructor(...args: any[]) {
			super(...args)
			this.cornerRadius = new SVG.Number(0, "pt")
			this.cornerRadiusProperty = new SliderProperty(
				"Corner radius",
				0,
				30,
				0.5,
				this.cornerRadius,
				undefined,
				"Round all corners with this radius",
				"stroke:cornerRadius"
			)
			this.cornerRadiusProperty.addChangeListener((ev) => {
				this.cornerRadius = ev.value
				this.updateTheme()
				this.update()
			})
			this.properties.add(PropertyCategories.stroke, this.cornerRadiusProperty)
		}

		/**
		 * the corner radius in px
		 */
		protected get cornerRadiusPx(): number {
			return Math.max(0, this.effectiveCornerRadius().convertToUnit("px").value)
		}

		/**
		 * The corner radius which is actually drawn. Override this to limit the radius.
		 */
		protected effectiveCornerRadius(): SVG.Number {
			return this.cornerRadius
		}

		public getStyle(): ComponentStyle {
			const style = super.getStyle()
			style.cornerRadius = this.cornerRadius.toString()
			return style
		}

		protected applyStyle(style: ComponentStyle): void {
			super.applyStyle(style)
			if (style.cornerRadius !== undefined) {
				this.cornerRadius = new SVG.Number(style.cornerRadius)
				this.cornerRadiusProperty.value = this.cornerRadius
			}
		}

		public toJson(): ComponentSaveObject {
			const data = super.toJson() as ComponentSaveObject & { cornerRadius?: string }
			if (this.cornerRadius.value > 0) {
				data.cornerRadius = this.cornerRadius.toString()
			}
			return data
		}

		protected applyJson(saveObject: ComponentSaveObject & { cornerRadius?: string }): void {
			super.applyJson(saveObject)
			this.applyStyle({ cornerRadius: saveObject.cornerRadius ?? "0pt" })
		}

		protected buildTikzCommand(command: { options: string[] }): void {
			super.buildTikzCommand(command)
			const radius = this.effectiveCornerRadius().convertToUnit("pt").value
			if (radius > 0) {
				command.options.push("rounded corners=" + +radius.toFixed(2) + "pt")
			}
		}
	}
	return Roundable
}

/**
 * Build the svg path data of a polyline/polygon with rounded corners, drawn the same way tikz draws
 * "rounded corners": the corner is cut off at the distance of the radius and replaced by a bezier curve.
 * The radius is reduced where the adjacent segments are too short.
 */
export function roundedPathData(points: SVG.Point[], radius: number, closed: boolean): string {
	// consecutive identical points have no direction and can not be rounded
	const pts = points.filter((point, index) => index == 0 || !point.eq(points[index - 1]))
	if (closed && pts.length > 1 && pts[0].eq(pts.at(-1))) {
		pts.pop()
	}
	if (pts.length == 0) {
		return ""
	}
	const format = (point: SVG.Point) => +point.x.toFixed(3) + " " + +point.y.toFixed(3)

	if (radius <= 0 || pts.length < 3) {
		return "M" + pts.map(format).join(" L") + (closed ? " Z" : "")
	}

	// the factor for approximating a quarter circle with a cubic bezier curve, as used by pgf
	const controlFactor = 0.4477

	const count = pts.length
	const segments: string[] = []
	const corner = (index: number) => {
		const previous = pts[(index - 1 + count) % count]
		const current = pts[index]
		const next = pts[(index + 1) % count]
		const toPrevious = previous.sub(current)
		const toNext = next.sub(current)
		const lengthPrevious = toPrevious.abs()
		const lengthNext = toNext.abs()
		const r = Math.min(radius, lengthPrevious / 2, lengthNext / 2)
		const directionPrevious = toPrevious.div(lengthPrevious)
		const directionNext = toNext.div(lengthNext)
		return {
			start: current.add(directionPrevious.mul(r)),
			control1: current.add(directionPrevious.mul(r * controlFactor)),
			control2: current.add(directionNext.mul(r * controlFactor)),
			end: current.add(directionNext.mul(r)),
		}
	}

	if (closed) {
		const first = corner(0)
		segments.push("M" + format(first.end))
		for (let index = 1; index <= count; index++) {
			const c = corner(index % count)
			segments.push("L" + format(c.start))
			segments.push("C" + [c.control1, c.control2, c.end].map(format).join(" "))
		}
		segments.push("Z")
	} else {
		segments.push("M" + format(pts[0]))
		for (let index = 1; index < count - 1; index++) {
			const c = corner(index)
			segments.push("L" + format(c.start))
			segments.push("C" + [c.control1, c.control2, c.end].map(format).join(" "))
		}
		segments.push("L" + format(pts.at(-1)))
	}
	return segments.join(" ")
}
