import * as SVG from "@svgdotjs/svg.js"
import {
	AbstractConstructor,
	BooleanProperty,
	CircuitComponent,
	ColorProperty,
	ComponentSaveObject,
	ComponentStyle,
	PropertyCategories,
	SectionHeaderProperty,
	SliderProperty,
} from "../internal"

export type ShadowInfo = {
	color?: string
	opacity?: number
	/** offset to the right, e.g. "2pt" */
	offsetX?: string
	/** offset downwards, e.g. "2pt" */
	offsetY?: string
}

const defaultShadow: Required<ShadowInfo> = {
	color: "#000000",
	opacity: 0.5,
	offsetX: "2pt",
	offsetY: "2pt",
}

export interface Shadowable {
	shadowEnabledProperty: BooleanProperty
}

/**
 * Adds a drop shadow to a component with a closed outline. Corresponds to the "drop shadow" of the tikz shadows library.
 */
export function Shadowable<TBase extends AbstractConstructor<CircuitComponent>>(Base: TBase) {
	abstract class Shadowable extends Base {
		protected shadowEnabled = false
		protected shadowInfo: Required<ShadowInfo>

		protected shadowEnabledProperty: BooleanProperty
		protected shadowColorProperty: ColorProperty
		protected shadowOpacityProperty: SliderProperty
		protected shadowOffsetXProperty: SliderProperty
		protected shadowOffsetYProperty: SliderProperty

		private shadowElement: SVG.Element

		constructor(...args: any[]) {
			super(...args)
			this.shadowInfo = { ...defaultShadow }

			const redraw = () => {
				this.updateTheme()
				this.update()
			}

			this.properties.add(
				PropertyCategories.shadow,
				new SectionHeaderProperty("Shadow", undefined, "shadow:header")
			)
			this.shadowEnabledProperty = new BooleanProperty("Drop shadow", false, false, undefined, "shadow:enabled")
			this.shadowEnabledProperty.addChangeListener((ev) => {
				this.shadowEnabled = ev.value
				this.updateShadowPropertyVisibility()
				redraw()
			})
			this.shadowColorProperty = new ColorProperty(
				"Color",
				new SVG.Color(this.shadowInfo.color),
				false,
				undefined,
				"shadow:color"
			)
			this.shadowColorProperty.addChangeListener((ev) => {
				this.shadowInfo.color = ev.value.toRgb()
				redraw()
			})
			this.shadowOpacityProperty = new SliderProperty(
				"Opacity",
				0,
				100,
				1,
				new SVG.Number(this.shadowInfo.opacity * 100, "%"),
				undefined,
				undefined,
				"shadow:opacity"
			)
			this.shadowOpacityProperty.addChangeListener((ev) => {
				this.shadowInfo.opacity = ev.value.value / 100
				redraw()
			})
			this.shadowOffsetXProperty = new SliderProperty(
				"Offset right",
				-10,
				10,
				0.5,
				new SVG.Number(this.shadowInfo.offsetX),
				undefined,
				undefined,
				"shadow:offsetX"
			)
			this.shadowOffsetXProperty.addChangeListener((ev) => {
				this.shadowInfo.offsetX = ev.value.toString()
				redraw()
			})
			this.shadowOffsetYProperty = new SliderProperty(
				"Offset down",
				-10,
				10,
				0.5,
				new SVG.Number(this.shadowInfo.offsetY),
				undefined,
				undefined,
				"shadow:offsetY"
			)
			this.shadowOffsetYProperty.addChangeListener((ev) => {
				this.shadowInfo.offsetY = ev.value.toString()
				redraw()
			})

			this.properties.add(PropertyCategories.shadow, this.shadowEnabledProperty)
			this.properties.add(PropertyCategories.shadow, this.shadowColorProperty)
			this.properties.add(PropertyCategories.shadow, this.shadowOpacityProperty)
			this.properties.add(PropertyCategories.shadow, this.shadowOffsetXProperty)
			this.properties.add(PropertyCategories.shadow, this.shadowOffsetYProperty)
			this.updateShadowPropertyVisibility()
		}

		private updateShadowPropertyVisibility() {
			for (const property of [
				this.shadowColorProperty,
				this.shadowOpacityProperty,
				this.shadowOffsetXProperty,
				this.shadowOffsetYProperty,
			]) {
				property.getHTMLElement().classList.toggle("d-none", !this.shadowEnabled)
			}
		}

		/**
		 * Redraw the shadow as a copy of the component outline. Call this at the end of update() and updateTheme()
		 */
		protected updateShadow() {
			this.shadowElement?.remove()
			this.shadowElement = null
			if (!this.shadowEnabled || !this.componentVisualization || !this.componentVisualization.visible()) {
				return
			}
			const offset = new SVG.Point(
				new SVG.Number(this.shadowInfo.offsetX).convertToUnit("px").value,
				new SVG.Number(this.shadowInfo.offsetY).convertToUnit("px").value
			)
			const shadow = this.componentVisualization.clone(true, false)
			shadow.attr({
				"fill": this.shadowInfo.color,
				"fill-opacity": this.shadowInfo.opacity,
				"stroke": "none",
				"stroke-dasharray": null,
			})
			shadow.transform(new SVG.Matrix(this.componentVisualization).lmultiply({ translate: [offset.x, offset.y] }))
			shadow.addClass("componentShadow")
			shadow.node.style.pointerEvents = "none"
			this.componentVisualization.before(shadow)
			this.shadowElement = shadow
		}

		public getStyle(): ComponentStyle {
			const style = super.getStyle()
			style.shadow = this.shadowEnabled ? { ...this.shadowInfo } : false
			return style
		}

		protected applyStyle(style: ComponentStyle): void {
			super.applyStyle(style)
			if (style.shadow === undefined) {
				return
			}
			this.shadowEnabled = style.shadow !== false
			this.shadowEnabledProperty.value = this.shadowEnabled
			if (style.shadow) {
				this.shadowInfo = { ...defaultShadow, ...style.shadow }
				this.shadowColorProperty.value = new SVG.Color(this.shadowInfo.color)
				this.shadowOpacityProperty.value = new SVG.Number(this.shadowInfo.opacity * 100, "%")
				this.shadowOffsetXProperty.value = new SVG.Number(this.shadowInfo.offsetX)
				this.shadowOffsetYProperty.value = new SVG.Number(this.shadowInfo.offsetY)
			}
			this.updateShadowPropertyVisibility()
		}

		public toJson(): ComponentSaveObject {
			const data = super.toJson() as ComponentSaveObject & { shadow?: ShadowInfo }
			if (this.shadowEnabled) {
				data.shadow = { ...this.shadowInfo }
			}
			return data
		}

		protected applyJson(saveObject: ComponentSaveObject & { shadow?: ShadowInfo }): void {
			super.applyJson(saveObject)
			this.applyStyle({ shadow: saveObject.shadow ?? false })
		}

		protected buildTikzCommand(command: { options: string[] }): void {
			super.buildTikzCommand(command)
			if (this.shadowEnabled) {
				const offsetX = new SVG.Number(this.shadowInfo.offsetX).convertToUnit("pt").value
				const offsetY = new SVG.Number(this.shadowInfo.offsetY).convertToUnit("pt").value
				command.options.push(
					"drop shadow={" +
						[
							"shadow xshift=" + offsetX + "pt",
							"shadow yshift=" + -offsetY + "pt",
							"opacity=" + this.shadowInfo.opacity,
							"fill=" + new SVG.Color(this.shadowInfo.color).toTikzString(),
						].join(", ") +
						"}"
				)
			}
		}

		public requiredTikzLibraries(): string[] {
			const libraries = super.requiredTikzLibraries()
			return this.shadowEnabled ? [...libraries, "shadows"] : libraries
		}

		public toSVG(defs: Map<string, SVG.Element>): SVG.Element {
			const copiedSVG = super.toSVG(defs)
			copiedSVG.find(".componentShadow").forEach((shadow) => shadow.removeClass("componentShadow"))
			return copiedSVG
		}
	}
	return Shadowable
}
