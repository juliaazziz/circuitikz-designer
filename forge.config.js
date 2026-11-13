const { execFileSync } = require("node:child_process")
const path = require("node:path")

// only the bundled web app and the electron shell are shipped, all dependencies are already bundled by parcel
const shippedPaths = ["/dist", "/electron", "/package.json", "/LICENSE"]

const documentType = {
	name: "CircuiTikZ Designer Document",
	extension: "ctd",
	uti: "io.github.circuitikz-designer.document",
}

module.exports = {
	packagerConfig: {
		name: "CircuiTikZ Designer",
		executableName: "circuitikz-designer",
		appBundleId: "io.github.circuitikz-designer.desktop",
		appCategoryType: "public.app-category.graphics-design",
		appCopyright: "GPL-3.0-only. Based on CircuiTikZ-Designer by Manuel Kirzinger and contributors.",
		icon: "./build/icon",
		asar: true,
		ignore: (file) => {
			if (file === "") return false
			return !shippedPaths.some((shipped) => file === shipped || file.startsWith(shipped + "/"))
		},
		extendInfo: {
			CFBundleDocumentTypes: [
				{
					CFBundleTypeName: documentType.name,
					CFBundleTypeRole: "Editor",
					LSHandlerRank: "Owner",
					LSItemContentTypes: [documentType.uti],
				},
				{
					CFBundleTypeName: "JSON document",
					CFBundleTypeRole: "Editor",
					LSHandlerRank: "Alternate",
					LSItemContentTypes: ["public.json"],
				},
				{
					CFBundleTypeName: "CircuiTikZ code",
					CFBundleTypeRole: "Viewer",
					LSHandlerRank: "Alternate",
					CFBundleTypeExtensions: ["tikz", "tex", "pgf"],
				},
			],
			UTExportedTypeDeclarations: [
				{
					UTTypeIdentifier: documentType.uti,
					UTTypeDescription: documentType.name,
					UTTypeConformsTo: ["public.json"],
					UTTypeTagSpecification: { "public.filename-extension": [documentType.extension] },
				},
			],
			NSRequiresAquaSystemAppearance: false,
		},
	},
	makers: [
		{
			name: "@electron-forge/maker-dmg",
			platforms: ["darwin"],
			config: { format: "ULFO", icon: "./build/icon.icns" },
		},
		{
			name: "@electron-forge/maker-zip",
			platforms: ["darwin", "linux", "win32"],
		},
	],
	hooks: {
		// The app is not signed with a Developer ID. Apple Silicon refuses to run unsigned code, so the finished
		// bundle gets an ad-hoc signature. Gatekeeper still asks for confirmation on first launch.
		postPackage: async (_forgeConfig, options) => {
			if (options.platform !== "darwin" || process.platform !== "darwin") {
				return
			}
			for (const outputPath of options.outputPaths) {
				const appPath = path.join(outputPath, "CircuiTikZ Designer.app")
				execFileSync("codesign", ["--force", "--deep", "--sign", "-", appPath], { stdio: "inherit" })
			}
		},
	},
}
