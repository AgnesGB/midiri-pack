// Cofre simples: guarda os tokens do TikTok criptografados (AES-256-GCM) num arquivo
// que pode ficar no repositório público. A chave (TIKTOK_VAULT_KEY) só existe como
// segredo do GitHub e no PC do admin na hora de autorizar.

import crypto from 'node:crypto';

export const newKey = () => crypto.randomBytes(32).toString('hex');

export function seal(obj, keyHex) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(keyHex, 'hex'), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()]);
  return JSON.stringify({ iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') }, null, 2) + '\n';
}

export function open(text, keyHex) {
  const { iv, tag, data } = JSON.parse(text);
  const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(keyHex, 'hex'), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8'));
}
