import * as SVG from "@svgdotjs/svg.js"
import {
	AbstractConstructor,
	CircuitComponent,
	ColorProperty,
	ComponentSaveObject,
	ComponentStyle,
	PropertyCategories,
	SectionHeaderProperty,
	SliderProperty,
} from "../internal"

export type FillInfo = {
	color?: string | "default"
	opacity?: number
}

export interface Fillable {
	fillInfo: FillInfo

	fillColorProperty: ColorProperty
	fillOpacityProperty: SliderProperty
}

/**
 * Adds a fill color and fill opacity to a component
 */
export function Fillable<TBase extends AbstractConstructor<CircuitComponent>>(Base: TBase) {
	abstract class Fillable extends Base {
		protected fillInfo: FillInfo

		protected fillColorProperty: ColorProperty
		protected fillOpacityProperty: SliderProperty

		/**
		 * false if this particular component can not be filled, e.g. a symbol without any closed area
		 */
		protected fillEnabled = true

		constructor(...args: any[]) {
			super(...args)
			this.fillInfo = {
				color: "default",
				opacity: 1,
			}
			this.addStyleProperty()
			this.properties.add(PropertyCategories.fill, new SectionHeaderProperty("Fill", undefined, "fill:header"))

			this.fillOpacityProperty = new SliderProperty(
				"Opacity",
				0,
				100,
				1,
				new SVG.Number(this.fillInfo.opacity * 100, "%"),
				undefined,
				undefined,
				"fill:opacity"
			)
			this.fillOpacityProperty.addChangeListener((ev) => {
				this.fillInfo.opacity = ev.value.value / 100
				this.updateTheme()
				this.update()
			})

			this.fillColorProperty = new ColorProperty("Color", null, undefined, undefined, "fill:color")
			this.fillColorProperty.addChangeListener((ev) => {
				if (ev.value == null) {
					this.fillInfo.color = "default"
				} else {
					this.fillInfo.color = ev.value.toRgb()
				}
				this.updateTheme()
				this.update()
			})

			this.properties.add(PropertyCategories.fill, this.fillColorProperty)
			this.properties.add(PropertyCategories.fill, this.fillOpacityProperty)
		}

		/**
		 * remove the fill settings for components which can not be filled
		 */
		protected disableFill() {
			this.fillEnabled = false
			this.properties.delete(PropertyCategories.fill)
		}

		public getStyle(): ComponentStyle {
			const style = super.getStyle()
			if (this.fillEnabled) {
				style.fill = { color: this.fillInfo.color, opacity: this.fillInfo.opacity }
			}
			return style
		}

		protected applyStyle(style: ComponentStyle): void {
			super.applyStyle(style)
			if (!style.fill || !this.fillEnabled) {
				return
			}
			if (style.fill.color !== undefined) {
				this.fillInfo.color = style.fill.color
				this.fillColorProperty.value = style.fill.color == "default" ? null : new SVG.Color(style.fill.color)
			}
			if (style.fill.opacity !== undefined) {
				this.fillInfo.opacity = style.fill.opacity
				this.fillOpacityProperty.value = new SVG.Number(style.fill.opacity * 100, "%")
			}
		}

		public toJson(): ComponentSaveObject {
			const data = super.toJson() as ComponentSaveObject & { fill?: FillInfo }

			let fill: FillInfo = {}
			let shouldFill = false
			if (this.fillInfo.color != "default") {
				fill.color = this.fillInfo.color
				shouldFill = true
			}
			if (this.fillInfo.opacity != 1) {
				fill.opacity = this.fillInfo.opacity
				shouldFill = true
			}
			if (shouldFill && this.fillEnabled) {
				data.fill = fill
			}

			return data
		}

		protected applyJson(saveObject: ComponentSaveObject & { fill?: FillInfo }): void {
			super.applyJson(saveObject)
			this.applyStyle({ fill: { color: "default", opacity: 1, ...saveObject.fill } })
		}

		/**
		 * the fill as tikz options
		 */
		protected fillTikzOptions(): string[] {
			const options: string[] = []
			if (this.fillEnabled && this.fillInfo.opacity > 0 && this.fillInfo.color !== "default") {
				options.push("fill=" + new SVG.Color(this.fillInfo.color).toTikzString())
				if (this.fillInfo.opacity != 1) {
					options.push("fill opacity=" + this.fillInfo.opacity.toString())
				}
			}
			return options
		}

		protected buildTikzCommand(command: { options: string[] }): void {
			super.buildTikzCommand(command)
			if (this.styleOptionsInCommand) {
				command.options.push(...this.fillTikzOptions())
			}
		}
	}
	return Fillable
}
