export async function readPhoto(uri: string) {
  const response = await fetch(uri);
  if (!response.ok) throw Error("Could not read this picture.");
  return response.arrayBuffer();
}
