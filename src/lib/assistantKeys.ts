import 'server-only';
import { createCipheriv, hkdfSync, randomBytes } from 'node:crypto';

/**
 * Encrypts a person's own key for the staff assistant. Only staff-mcp opens it
 * (staff-mcp/src/seal.js: keep the two the same). Bound to the person and system.
 */
export function sealKey(text: string, email: string, system: string): string {
  const secret = process.env.ASSISTANT_GRANT_SECRET || '';
  if (secret.length < 32) throw new Error('ASSISTANT_GRANT_SECRET is not set');
  const key = Buffer.from(hkdfSync('sha256', secret, '', 'assistant-connections-v1', 32));
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(`${system}:${email}`));
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return `v1.${Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url')}`;
}
