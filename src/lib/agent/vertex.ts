/**
 * The console's AI model on Vertex. Loaded when used, so the build does not
 * need credentials.
 *
 * Google retired the gemini-2.5 models on 20 Oct 2026. The current ones are
 * served from the "global" location, so GOOGLE_VERTEX_LOCATION is not used here.
 * gemini-3.8-flash is listed until at least Sept 2027, 3.5-flash-lite July 2027.
 */
export async function vertexModel(name: 'gemini-3.5-flash-lite' | 'gemini-3.8-flash') {
  const { createVertex } = await import('@ai-sdk/google-vertex');
  return createVertex({
    project: process.env.GOOGLE_VERTEX_PROJECT || 'travelx-451306',
    location: 'global',
  })(name);
}
