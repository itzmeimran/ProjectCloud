export async function preparePhoto(uri: string) {
  const image = new Image();
  image.src = uri;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const side = Math.min(image.width, image.height);
  canvas.getContext("2d")!.drawImage(image, (image.width-side)/2, (image.height-side)/2, side, side, 0, 0, 256, 256);
  return canvas.toDataURL("image/png");
}
export function discardPhoto(_uri?: string) {}
