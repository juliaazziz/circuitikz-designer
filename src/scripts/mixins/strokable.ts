import * as SVG from "@svgdotjs/svg.js"
import {
	AbstractConstructor,
	ChoiceEntry,
	ChoiceProperty,
	CircuitComponent,
	ColorProperty,
	ComponentSaveObject,
	ComponentStyle,
	dashArrayToPattern,
	PropertyCategories,
	SectionHeaderProperty,
	SliderProperty,
} from "../internal"

export type StrokeInfo = {
	width?: SVG.Number
	color?: string | "default"
	opacity?: number
	style?: string
}
export type StrokeStyle = ChoiceEntry & {
	dasharray: number[]
}

export const strokeStyleChoices: StrokeStyle[] = [
	{ key: "solid", name: "solid", dasharray: [1, 0] },
	{ key: "dotted", name: "dotted", dasharray: [1, 4] },
	{ key: "denselydotted", name: "densely dotted", dasharray: [1, 2] },
	{ key: "looselydotted", name: "loosely dotted", dasharray: [1, 8] },
	{ key: "dashed", name: "dashed", dasharray: [4, 4] },
	{ key: "denselydashed", name: "densely dashed", dasharray: [4, 2] },
	{ key: "looselydashed", name: "loosely dashed", dasharray: [4, 8] },
	{ key: "dashdot", name: "dash dot", dasharray: [4, 2, 1, 2] },
	{ key: "denselydashdot", name: "densely dash dot", dasharray: [4, 1, 1, 1] },
	{ key: "looselydashdot", name: "loosely dash dot", dasharray: [4, 4, 1, 4] },
	{ key: "dashdotdot", name: "dash dot dot", dasharray: [4, 2, 1, 2, 1, 2] },
	{ key: "denselydashdotdot", name: "densely dash dot dot", dasharray: [4, 1, 1, 1, 1, 1] },
	{ key: "looselydashdotdot", name: "loosely dash dot dot", dasharray: [4, 4, 1, 4, 1, 4] },
]
export const defaultStrokeStyleChoice = strokeStyleChoices[0]

export interface Strokable {
	strokeInfo: StrokeInfo
	strokeColorProperty: ColorProperty
	strokeOpacityProperty: SliderProperty
	strokeWidthProperty: SliderProperty
	strokeStyleProperty: ChoiceProperty<StrokeStyle>
}

/**
 * Adds a stroke (color, opacity, width and dash style) to a component
 */
export function Strokable<TBase extends AbstractConstructor<CircuitComponent>>(Base: TBase) {
	abstract class Strokable extends Base {
		protected strokeInfo: StrokeInfo

		protected strokeColorProperty: ColorProperty
		protected strokeOpacityProperty: SliderProperty
		protected strokeWidthProperty: SliderProperty
		protected strokeStyleProperty: ChoiceProperty<StrokeStyle>

		/**
		 * The stroke width of a component which was not styled. Shapes and wires are drawn a bit thicker than the tikz
		 * default, symbols override this with the tikz default line width
		 */
		protected defaultStrokeWidth(): SVG.Number {
			return new SVG.Number("1pt")
		}

		/**
		 * The tikz key used for the stroke color: "draw" only colors the outline of a shape, symbols need "color"
		 */
		protected strokeColorKey(): "draw" | "color" {
			return "draw"
		}

		private defaultStrokeInfo(): StrokeInfo {
			return {
				color: "default",
				opacity: 1,
				width: this.defaultStrokeWidth(),
				style: defaultStrokeStyleChoice.key,
			}
		}

		constructor(...args: any[]) {
			super(...args)
			this.strokeInfo = this.defaultStrokeInfo()
			this.addStyleProperty()

			this.properties.add(
				PropertyCategories.stroke,
				new SectionHeaderProperty("Stroke", undefined, "stroke:header")
			)
			this.strokeOpacityProperty = new SliderProperty(
				"Opacity",
				0,
				100,
				1,
				new SVG.Number(this.strokeInfo.opacity * 100, "%"),
				undefined,
				undefined,
				"stroke:opacity"
			)
			this.strokeOpacityProperty.addChangeListener((ev) => {
				this.strokeInfo.opacity = ev.value.value / 100
				this.updateTheme()
				this.update()
			})

			this.strokeColorProperty = new ColorProperty("Color", null, undefined, undefined, "stroke:color")
			this.strokeColorProperty.addChangeListener((ev) => {
				if (ev.value == null) {
					this.strokeInfo.color = "default"
				} else {
					this.strokeInfo.color = ev.value.toRgb()
				}
				this.updateTheme()
				this.update()
			})
			this.strokeWidthProperty = new SliderProperty(
				"Width",
				0,
				10,
				0.1,
				this.strokeInfo.width,
				undefined,
				undefined,
				"stroke:width"
			)
			this.strokeWidthProperty.addChangeListener((ev) => {
				this.strokeInfo.width = ev.value
				this.updateTheme()
				this.update()
			})
			this.strokeStyleProperty = new ChoiceProperty<StrokeStyle>(
				"Style",
				strokeStyleChoices,
				defaultStrokeStyleChoice,
				undefined,
				"stroke:style"
			)
			this.strokeStyleProperty.addChangeListener((ev) => {
				this.strokeInfo.style = ev.value.key
				this.updateTheme()
				this.update()
			})
			this.properties.add(PropertyCategories.stroke, this.strokeColorProperty)
			this.properties.add(PropertyCategories.stroke, this.strokeOpacityProperty)
			this.properties.add(PropertyCategories.stroke, this.strokeWidthProperty)
			this.properties.add(PropertyCategories.stroke, this.strokeStyleProperty)
		}

		public getStyle(): ComponentStyle {
			const style = super.getStyle()
			style.stroke = {
				color: this.strokeInfo.color,
				opacity: this.strokeInfo.opacity,
				width: this.strokeInfo.width.toString(),
				style: this.strokeInfo.style,
			}
			return style
		}

		protected applyStyle(style: ComponentStyle): void {
			super.applyStyle(style)
			const stroke = style.stroke
			if (!stroke) {
				return
			}
			if (stroke.color !== undefined) {
				this.strokeInfo.color = stroke.color
				this.strokeColorProperty.value = stroke.color == "default" ? null : new SVG.Color(stroke.color)
			}
			if (stroke.opacity !== undefined) {
				this.strokeInfo.opacity = stroke.opacity
				this.strokeOpacityProperty.value = new SVG.Number(stroke.opacity * 100, "%")
			}
			if (stroke.width !== undefined) {
				// either a string like "1pt" or a serialized SVG.Number
				const width = stroke.width as string | { value: number; unit: string }
				this.strokeInfo.width =
					typeof width == "string" ? new SVG.Number(width) : new SVG.Number(width.value, width.unit)
				this.strokeWidthProperty.value = this.strokeInfo.width
			}
			if (stroke.style !== undefined) {
				const choice = strokeStyleChoices.find((item) => item.key == stroke.style) ?? defaultStrokeStyleChoice
				this.strokeInfo.style = choice.key
				this.strokeStyleProperty.value = choice
			}
		}

		public toJson(): ComponentSaveObject {
			const data = super.toJson() as ComponentSaveObject & { stroke?: StrokeInfo }

			let stroke: StrokeInfo = {}
			let shouldStroke = false
			if (this.strokeInfo.color != "default") {
				stroke.color = this.strokeInfo.color
				shouldStroke = true
			}
			if (this.strokeInfo.opacity != 1) {
				stroke.opacity = this.strokeInfo.opacity
				shouldStroke = true
			}

			if (!this.strokeInfo.width.eq(this.defaultStrokeWidth())) {
				stroke.width = this.strokeInfo.width
				shouldStroke = true
			}
			if (this.strokeInfo.style != defaultStrokeStyleChoice.key) {
				stroke.style = this.strokeInfo.style
				shouldStroke = true
			}
			if (shouldStroke) {
				data.stroke = stroke
			}

			return data
		}

		protected applyJson(saveObject: ComponentSaveObject & { stroke?: StrokeInfo }): void {
			super.applyJson(saveObject)
			const defaults = this.defaultStrokeInfo()
			this.applyStyle({
				stroke: { ...defaults, width: defaults.width.toString(), ...(saveObject.stroke as any) },
			})
		}

		/**
		 * the stroke dash pattern in the format of the svg attribute
		 */
		protected strokeDashArray(): string {
			return this.strokeStyleProperty.value.dasharray
				.map((factor) => this.strokeInfo.width.times(factor).toString())
				.join(" ")
		}

		/**
		 * the stroke as tikz options
		 */
		protected strokeTikzOptions(): string[] {
			const options: string[] = []
			const colorKey = this.strokeColorKey()
			let width = this.strokeInfo.width.convertToUnit("pt").value
			if (this.strokeInfo.opacity > 0 && width > 0) {
				if (this.strokeInfo.color !== "default") {
					let c = new SVG.Color(this.strokeInfo.color)
					options.push(colorKey + "=" + c.toTikzString())
				} else if (colorKey == "draw") {
					options.push("draw")
				}

				if (this.strokeInfo.opacity != 1) {
					options.push("draw opacity=" + this.strokeInfo.opacity.toString())
				}

				if (width != 0.4) {
					options.push("line width=" + width + "pt")
				}
				if (this.strokeInfo.style && this.strokeInfo.style != defaultStrokeStyleChoice.key) {
					options.push(
						dashArrayToPattern(
							this.strokeInfo.width,
							strokeStyleChoices.find((item) => item.key == this.strokeInfo.style).dasharray
						)
					)
				}
			} else if (colorKey == "color") {
				// an invisible symbol
				options.push("draw opacity=0")
			}
			return options
		}

		protected buildTikzCommand(command: { options: string[] }): void {
			super.buildTikzCommand(command)
			if (this.styleOptionsInCommand) {
				command.options.push(...this.strokeTikzOptions())
			}
		}
	}
	return Strokable
}
