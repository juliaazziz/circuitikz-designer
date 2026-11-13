export class StyleController {
	private static _instance: StyleController
	public static get instance(): StyleController {
		if (!StyleController._instance) {
			StyleController._instance = new StyleController()
		}
		return StyleController._instance
	}
	public copyStyle() {}
	public pasteStyle() {}
}
