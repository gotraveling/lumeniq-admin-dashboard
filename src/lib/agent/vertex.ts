/**
 * The console's AI model on Vertex. Loaded when used, so the build does not
 * need credentials.
 */
export async function vertexModel(name: 'gemini-2.5-flash' | 'gemini-2.5-pro') {
  const { createVertex } = await import('@ai-sdk/google-vertex');
  return createVertex({
    project: process.env.GOOGLE_VERTEX_PROJECT || 'travelx-451306',
    location: process.env.GOOGLE_VERTEX_LOCATION || 'us-central1',
  })(name);
}
