import { timingSafeEqual } from './db';
import type { Env } from './types';

export const ADMIN_COOKIE = 'extended_admin';
const SESSION_TTL_SECONDS = 12 * 60 * 60;

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function hasConfiguredAdmin(env: Env): boolean {
  return Boolean(env.ADMIN_PASSWORD?.trim() && env.SESSION_SECRET?.trim());
}

export function verifyAdminPassword(env: Env, input: string): boolean {
  const expected = env.ADMIN_PASSWORD?.trim() ?? '';
  const secret = env.SESSION_SECRET?.trim() ?? '';
  if (!expected || !secret || !input) return false;
  return timingSafeEqual(input, expected);
}

function isSecure(requestUrl: string): boolean {
  return new URL(requestUrl).protocol === 'https:';
}

export async function issueAdminCookie(env: Env, requestUrl: string): Promise<string> {
  const secret = env.SESSION_SECRET?.trim();
  if (!secret) throw new Error('Session secret is not configured');
  const expires = Date.now() + SESSION_TTL_SECONDS * 1000;
  const signature = await hmacSha256Hex(secret, `extended-admin:${expires}`);
  const token = `${expires}.${signature}`;
  const secure = isSecure(requestUrl) ? '; Secure' : '';
  return `${ADMIN_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_TTL_SECONDS}${secure}`;
}

export function clearAdminCookie(requestUrl: string): string {
  const secure = isSecure(requestUrl) ? '; Secure' : '';
  return `${ADMIN_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`;
}

function readCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return null;
}

export async function isAdminRequest(env: Env, cookieHeader: string | undefined): Promise<boolean> {
  const secret = env.SESSION_SECRET?.trim();
  if (!secret) return false;
  const token = readCookie(cookieHeader, ADMIN_COOKIE);
  if (!token) return false;
  const dot = token.indexOf('.');
  if (dot <= 0) return false;
  const expires = Number(token.slice(0, dot));
  const signature = token.slice(dot + 1);
  if (!Number.isFinite(expires) || expires <= Date.now()) return false;
  const expected = await hmacSha256Hex(secret, `extended-admin:${expires}`);
  return timingSafeEqual(signature, expected);
}
