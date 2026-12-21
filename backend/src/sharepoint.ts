/**
 * Schlanker SharePoint-REST-Client mit App-Berechtigungen (Sites.Selected auf der QMS-Site).
 * Bewusst ohne PnPjs: wenige, gut prüfbare Aufrufe.
 */
import { TokenCredential } from '@azure/identity';
import { getListUrl, QmsListKey } from '../../src/common/qmsSchema';
import { workflowError } from '../../src/common/core/workflowRules';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Json = Record<string, any>;
/* eslint-enable @typescript-eslint/no-explicit-any */

export interface ISpUser {
  id: number;
  title: string;
  email?: string;
  loginName: string;
}

/** SP.PermissionKind (Auszug). */
export const PermissionKind = {
  ViewListItems: 1,
  EditListItems: 3,
  ApproveItems: 5,
  ManageLists: 12,
  ManageWeb: 31
} as const;

/** Prüft ein Recht in SP.BasePermissions ({ High, Low } als Zahl oder Text). */
export function hasPermission(permissions: { High: string | number; Low: string | number }, kind: number): boolean {
  const bit: number = kind - 1;
  if (bit < 32) {
    return ((Number(permissions.Low) >>> bit) & 1) === 1;
  }
  return ((Number(permissions.High) >>> (bit - 32)) & 1) === 1;
}

/** Wert für OData-Stringliterale ('…' mit verdoppelten Hochkommas, URL-kodiert). */
export function odataString(value: string): string {
  return encodeURIComponent(`'${value.replace(/'/g, "''")}'`);
}

export class SpError extends Error {
  public constructor(public readonly status: number, message: string) {
    super(message);
    this.name = 'SpError';
  }
}

export class SharePointClient {
  public readonly siteUrl: string;
  public readonly webServerRelativeUrl: string;
  private readonly _origin: string;
  private readonly _credential: TokenCredential;
  private readonly _listIds: Map<QmsListKey, string> = new Map<QmsListKey, string>();
  private _regional: { format: number; separator: string } | undefined;

  public constructor(siteUrl: string, credential: TokenCredential) {
    const url: URL = new URL(siteUrl);
    this.siteUrl = siteUrl.replace(/\/+$/, '');
    this._origin = url.origin;
    this.webServerRelativeUrl = url.pathname.replace(/\/+$/, '') || '/';
    this._credential = credential;
  }

  public absoluteUrl(serverRelativeUrl: string): string {
    return `${this._origin}${serverRelativeUrl}`;
  }

  // --- HTTP -----------------------------------------------------------------

  public async request(method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<Json> {
    const token = await this._credential.getToken(`${this._origin}/.default`);
    if (!token) {
      throw new Error('Kein Token für SharePoint erhalten.');
    }
    const response: Response = await fetch(`${this.siteUrl}/_api/${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token.token}`,
        Accept: 'application/json;odata=nometadata',
        ...(body !== undefined ? { 'Content-Type': 'application/json;odata=nometadata' } : {}),
        ...(headers || {})
      },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const text: string = await response.text();
    if (!response.ok) {
      throw new SpError(response.status, `SharePoint ${method} ${path.split('?')[0]}: ${response.status} ${text.substring(0, 300)}`);
    }
    return text ? JSON.parse(text) : {};
  }

  public get(path: string, headers?: Record<string, string>): Promise<Json> {
    return this.request('GET', path, undefined, headers);
  }

  public post(path: string, body?: unknown): Promise<Json> {
    return this.request('POST', path, body);
  }

  // --- Listen ---------------------------------------------------------------

  public async listPath(key: QmsListKey): Promise<string> {
    let id: string | undefined = this._listIds.get(key);
    if (!id) {
      const list: Json = await this.get(`web/GetList(@l)?$select=Id&@l=${odataString(getListUrl(this.webServerRelativeUrl, key))}`);
      id = String(list.Id);
      this._listIds.set(key, id);
    }
    return `web/lists(guid'${id}')`;
  }

  /** Element lesen; null, wenn es nicht existiert. */
  public async getItem(key: QmsListKey, id: number, select: string[], expand?: string[], withEtag?: boolean): Promise<Json | null> {
    const query: string = `$select=${select.join(',')}${expand && expand.length ? `&$expand=${expand.join(',')}` : ''}`;
    try {
      return await this.get(`${await this.listPath(key)}/items(${id})?${query}`,
        withEtag ? { Accept: 'application/json;odata=minimalmetadata' } : undefined);
    } catch (e) {
      if (e instanceof SpError && e.status === 404) {
        return null;
      }
      throw e;
    }
  }

  /**
   * Element mit optionalen Spalten lesen (neuere Spalten fehlen in älteren Installationen): zuerst mit,
   * bei einem Fehler ohne sie. Null, wenn das Element nicht existiert.
   */
  public async getItemOptional(key: QmsListKey, id: number, select: string[], optional: string[], expand?: string[],
    withEtag?: boolean): Promise<Json | null> {
    try {
      return await this.getItem(key, id, select.concat(optional), expand, withEtag);
    } catch {
      try {
        return await this.getItem(key, id, select, expand, withEtag);
      } catch (e) {
        if (e instanceof SpError && e.status === 400) {
          return null; // z. B. «Item does not exist»
        }
        throw e;
      }
    }
  }

  /** Alle Treffer einer Abfrage (folgt odata.nextLink). */
  public async query(key: QmsListKey, params: string): Promise<Json[]> {
    const out: Json[] = [];
    let next: string | undefined = `${await this.listPath(key)}/items?${params}&$top=2000`;
    while (next) {
      const page: Json = await this.get(next);
      (page.value || []).forEach((v: Json) => out.push(v));
      const link: string | undefined = page['odata.nextLink'];
      next = link ? link.substring(link.indexOf('/_api/') + 6) : undefined;
    }
    return out;
  }

  public async addItem(key: QmsListKey, values: Json): Promise<Json> {
    return this.post(`${await this.listPath(key)}/items`, values);
  }

  /** Element ändern; mit ETag schlägt die Änderung fehl, wenn jemand anders zuvor gespeichert hat. */
  public async updateItem(key: QmsListKey, id: number, values: Json, etag?: string): Promise<void> {
    try {
      await this.request('POST', `${await this.listPath(key)}/items(${id})`, values, {
        'X-HTTP-Method': 'MERGE',
        'IF-MATCH': etag || '*'
      });
    } catch (e) {
      if (e instanceof SpError && e.status === 412) {
        throw workflowError('conflict');
      }
      throw e;
    }
  }

  /** Felder ohne neue Version setzen (z. B. Prüfdatum vor der Genehmigung). */
  public async validateUpdate(key: QmsListKey, id: number, values: { FieldName: string; FieldValue: string }[]): Promise<void> {
    const result: Json = await this.post(`${await this.listPath(key)}/items(${id})/ValidateUpdateListItem`,
      { formValues: values, bNewDocumentUpdate: true });
    const failed: Json | undefined = (result.value || []).filter((v: Json) => v.HasException)[0];
    if (failed) {
      throw new Error(`${failed.FieldName}: ${failed.ErrorMessage}`);
    }
  }

  // --- Benutzer und Rechte ----------------------------------------------------

  public async ensureUser(upn: string): Promise<ISpUser> {
    const user: Json = await this.post('web/ensureuser', { logonName: `i:0#.f|membership|${upn}` });
    return { id: user.Id, title: user.Title, email: user.Email || undefined, loginName: user.LoginName };
  }

  public async userById(id: number): Promise<ISpUser | undefined> {
    try {
      const user: Json = await this.get(`web/siteusers/getbyid(${id})?$select=Id,Title,Email,LoginName`);
      return { id: user.Id, title: user.Title, email: user.Email || undefined, loginName: user.LoginName };
    } catch {
      return undefined;
    }
  }

  public async itemPermissions(key: QmsListKey, id: number, loginName: string): Promise<{ High: string; Low: string }> {
    return this.get(`${await this.listPath(key)}/items(${id})/getUserEffectivePermissions(@u)?@u=${odataString(loginName)}`) as
      Promise<{ High: string; Low: string }>;
  }

  public async webPermissions(loginName: string): Promise<{ High: string; Low: string }> {
    return this.get(`web/getUserEffectivePermissions(@u)?@u=${odataString(loginName)}`) as Promise<{ High: string; Low: string }>;
  }

  // --- Dateien (Inhaltsgenehmigung) ---------------------------------------------

  public async fileAction(serverRelativeUrl: string, action: 'publish' | 'unpublish' | 'approve' | 'deny', comment: string): Promise<void> {
    await this.post(`web/GetFileByServerRelativePath(decodedurl=@f)/${action}(comment=@c)?@f=${odataString(serverRelativeUrl)}` +
      `&@c=${odataString(comment.substring(0, 1000))}`);
  }

  public async regionalSettings(): Promise<{ format: number; separator: string }> {
    if (!this._regional) {
      try {
        const r: Json = await this.get('web/RegionalSettings?$select=DateFormat,DateSeparator');
        this._regional = { format: Number(r.DateFormat), separator: r.DateSeparator || '.' };
      } catch {
        this._regional = { format: 1, separator: '.' };
      }
    }
    return this._regional;
  }
}
