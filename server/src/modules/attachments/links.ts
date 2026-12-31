import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../../config';

const LINK_SECONDS = 60 * 60;

const sign = (id: string, expires: string) =>
  createHmac('sha256', config.encryptionKey).update(`attachment:${id}:${expires}`).digest();

export const signedFileUrl = (id: string) => {
  const expires = String(Math.floor(Date.now() / 1000) + LINK_SECONDS);
  const query = new URLSearchParams({ exp: expires, sig: sign(id, expires).toString('base64url') });
  return new URL(`/api/files/${id}?${query}`, config.APP_URL).href;
};

export const isSigned = (id: string, expires: unknown, signature: unknown) => {
  if (typeof expires !== 'string' || typeof signature !== 'string' || !(Number(expires) * 1000 > Date.now()))
    return false;
  const given = Buffer.from(signature, 'base64url');
  const expected = sign(id, expires);
  return given.length === expected.length && timingSafeEqual(given, expected);
};
