/**
 * Prüfung des Entra-Tokens, das SPFx (AadHttpClient) im Namen der angemeldeten Person mitschickt.
 * Signatur (JWKS des Tenants), Aussteller, Audience, Ablauf und Scope «user_impersonation» werden geprüft.
 * App-Token (ohne Benutzer) werden abgelehnt – jede Aktion muss einer Person zugeordnet sein.
 */
import { createRemoteJWKSet, JWTPayload, jwtVerify } from 'jose';
import { IBackendConfig } from './config';
import { workflowError } from '../../src/common/core/workflowRules';

export interface ICaller {
  /** UPN bzw. Anmeldename (für SharePoint: i:0#.f|membership|<upn>). */
  upn: string;
  objectId: string;
  name?: string;
}

const REQUIRED_SCOPE: string = 'user_impersonation';

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;
let jwksTenant: string | undefined;

function keySet(tenantId: string): ReturnType<typeof createRemoteJWKSet> {
  if (!jwks || jwksTenant !== tenantId) {
    jwks = createRemoteJWKSet(new URL(`https://login.microsoftonline.com/${tenantId}/discovery/v2.0/keys`));
    jwksTenant = tenantId;
  }
  return jwks;
}

/** Liest Benutzer und Scope aus einem bereits verifizierten Token (separat für Tests). */
export function callerFromClaims(payload: JWTPayload, tenantId: string): ICaller {
  const claims: Record<string, unknown> = payload as Record<string, unknown>;
  if (String(claims.tid || '').toLowerCase() !== tenantId.toLowerCase()) {
    throw workflowError('unauthorized', { detail: 'tenant' });
  }
  const scopes: string[] = String(claims.scp || '').split(' ').filter(Boolean);
  if (scopes.indexOf(REQUIRED_SCOPE) < 0) {
    // Kein delegiertes Token (z. B. App-Token mit «roles») – keine Person zuordenbar
    throw workflowError('unauthorized', { detail: 'scope' });
  }
  const upn: string = String(claims.upn || claims.preferred_username || claims.unique_name || '').trim();
  const objectId: string = String(claims.oid || '').trim();
  if (!upn || !objectId) {
    throw workflowError('unauthorized', { detail: 'user' });
  }
  return { upn, objectId, name: typeof claims.name === 'string' ? claims.name : undefined };
}

export type KeyResolver = Parameters<typeof jwtVerify>[1];

export async function authenticate(authorization: string | null, config: IBackendConfig, keys?: KeyResolver): Promise<ICaller> {
  const match: RegExpMatchArray | null = (authorization || '').match(/^Bearer\s+(.+)$/i);
  if (!match) {
    throw workflowError('unauthorized', { detail: 'missing token' });
  }
  let payload: JWTPayload;
  try {
    const result = await jwtVerify(match[1], (keys || keySet(config.tenantId)) as Parameters<typeof jwtVerify>[1], {
      // v1-Token (Standard für SPFx) und v2-Token
      issuer: [`https://sts.windows.net/${config.tenantId}/`, `https://login.microsoftonline.com/${config.tenantId}/v2.0`],
      audience: config.audiences,
      clockTolerance: 120
    });
    payload = result.payload;
  } catch (e) {
    throw workflowError('unauthorized', { detail: (e as Error).message });
  }
  return callerFromClaims(payload, config.tenantId);
}
