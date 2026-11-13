// Parcel "url:" imports copy the file into the bundle unchanged and resolve to its URL
declare module "url:*" {
	const url: string
	export default url
}
