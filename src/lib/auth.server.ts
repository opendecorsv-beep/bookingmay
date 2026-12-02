import crypto from 'crypto';
import { AuthUser, UserRole } from './data';

/**
 * Server-only account registry and signed session token helpers.
 * NEVER import this file from any `'use client'` component.
 */
export const KNOWN_ACCOUNTS: Record<string, { pass: string; name: string; role: UserRole }> = {
  maybmt: { pass: 'nhahangMAY', name: 'Quản Lý Mây', role: 'admin' },
  salemay: { pass: 'maySALE', name: 'Sale Mây', role: 'sale' },
  tiengs: { pass: 'mayGSTIEN', name: 'Giám Sát Tiến (Đồng Văn Tiến)', role: 'supervisor' },
  gshuy: { pass: 'May#Huy@2026!', name: 'Giám Sát Huy (Lê Nguyễn Anh Huy)', role: 'supervisor' },
  nhiletan: { pass: 'mayNHILETAN', name: 'Lễ Tân Nhi', role: 'receptionist' },
  nhuletan: { pass: 'mayNHULETAN', name: 'Lễ Tân Như', role: 'receptionist' },
};

const SESSION_SECRET =
  process.env.AUTH_SESSION_SECRET || 'maybmt-signed-auth-v2-9f4c8e2a7b1d6053e8a4c9f1b2d7';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days

function computeTokenSignature(userId: string, expiresAtMs: string, currentPass: string): string {
  return crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`v2:${userId}:${expiresAtMs}:${currentPass}`)
    .digest('hex');
}

export function createSignedSessionToken(userId: string): string | null {
  const cleanId = userId.trim().toLowerCase();
  const account = KNOWN_ACCOUNTS[cleanId];
  if (!account) return null;

  const expiresAtMs = String(Date.now() + SESSION_TTL_MS);
  const sig = computeTokenSignature(cleanId, expiresAtMs, account.pass);
  return `v2.${cleanId}.${expiresAtMs}.${sig}`;
}

export function verifySignedSessionToken(token?: string | null): AuthUser | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 4 || parts[0] !== 'v2') {
    return null;
  }

  const [, rawId, expiresAtMs, providedSig] = parts;
  const cleanId = rawId.toLowerCase();
  const account = KNOWN_ACCOUNTS[cleanId];
  if (!account) return null;

  const expNum = Number(expiresAtMs);
  if (!Number.isFinite(expNum) || expNum <= Date.now()) {
    return null;
  }

  const expectedSig = computeTokenSignature(cleanId, expiresAtMs, account.pass);
  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');

  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }

  return {
    id: cleanId,
    name: account.name,
    role: account.role,
  };
}
