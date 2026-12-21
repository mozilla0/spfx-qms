import { SPFI } from '@pnp/sp';
import { SPHttpClient, SPHttpClientResponse } from '@microsoft/sp-http';
import { WebPartContext } from '@microsoft/sp-webpart-base';
import { getSP, normalizeSiteUrl } from './sp';
import { AadHttpClient, HttpClientResponse } from '@microsoft/sp-http';
import { IItems } from '@pnp/sp/items';
import '@pnp/sp/site-groups/web';
import { parseApprovalStage, parseApprovalStatus, parseApprovalTarget, parseProcessStatus } from './core/status';
import { QmsWorkflowErrorCode, workflowError } from './core/workflowRules';
import {
  IQmsAck,
  IQmsApproval,
  IQmsCategory,
  IQmsCurrentUser,
  IQmsDocument,
  IQmsLandscape,
  IQmsPerson,
  IQmsProcess,
  IQmsProcessGroup,
  IQmsRole,
  QmsModerationStatus
} from './models';
import {
  getListUrl,
  QMS_DEFAULT_CATEGORIES,
  QMS_DIAGRAM_DOCTYPE,
  QMS_TERMPROP_ORDER,
  QMS_TERMPROP_STYLE,
  QmsListKey
} from './qmsSchema';
import { IQmsThemeFile, parseThemeFile, QMS_THEME_FILE_NAME } from './theme';
import { IQmsSettings, parseSettings, QMS_SETTINGS_FILE_NAME } from './settings';
import { RawItem, toDate, toLookup, toPerson } from './mappers';

export { RawItem, toDate, toLookup, toPerson };

/** Site-Konfiguration (SiteAssets/qms-config.json) – gilt für alle Webparts, die auf die QMS-Site zeigen. */
export interface IQmsConfig {
  backend?: {
    /** Basis-URL der Azure Function, z. B. https://qms-backend.azurewebsites.net/api */
    url: string;
    /** Application ID URI oder Client-ID der API-App-Registrierung (Ressource für AadHttpClient). */
    resource: string;
  };
}

export const QMS_CONFIG_FILE_NAME: string = 'qms-config.json';

/** Seitengrösse beim Lesen; Listen über 5000 Einträge werden in Seiten geladen. */
const PAGE_SIZE: number = 2000;

/** Alle Seiten einer Abfrage laden (PnPjs-Iterator über odata.nextLink). */
export async function getAllItems(query: IItems): Promise<RawItem[]> {
  const out: RawItem[] = [];
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const iterator: { next: () => Promise<{ done?: boolean; value: RawItem[] }> } =
    (query.top(PAGE_SIZE) as any)[(Symbol as any).asyncIterator]();
  /* eslint-enable @typescript-eslint/no-explicit-any */
  for (;;) {
    const page = await iterator.next();
    if (page.done) {
      break;
    }
    for (let i = 0; i < page.value.length; i++) {
      out.push(page.value[i]);
    }
  }
  return out;
}


interface ICacheEntry {
  time: number;
  promise: Promise<unknown>;
}

const CACHE_TTL_MS: number = 60 * 1000;
const cache: Map<string, ICacheEntry> = new Map<string, ICacheEntry>();
const themeListeners: (() => void)[] = [];
const missingByList: Map<string, string[]> = new Map<string, string[]>();

export const QMS_SETUP_FILE_NAME: string = 'qms-setup.json';

export interface IQmsSetupInfo {
  /** Paketversion, mit der die Einrichtung zuletzt lief. */
  version: string;
  date: string;
  user?: string;
}

/** Name einer fehlenden Spalte aus einer SharePoint-Fehlermeldung («… 'QmsRiskType' …»). */
function missingFieldOf(e: unknown): string | undefined {
  const text: string = e instanceof Error ? e.message : String(e);
  if (!/\b400\b|does not exist|nicht vorhanden|n'existe pas|non esiste/i.test(text)) {
    return undefined;
  }
  const m: RegExpMatchArray | null = text.match(/'(Qms\w+)'/);
  return m ? m[1] : undefined;
}

interface ITermLabel { name: string; languageTag: string; isDefault: boolean; }
interface ITermProperty { key: string; value: string; }
interface ITerm { id: string; labels: ITermLabel[]; properties?: ITermProperty[]; }

/**
 * Datenzugriff für alle QMS-Webparts – ausschliesslich über die Listen-REST-API,
 * dadurch sofort aktuell und unabhängig vom Suchindex.
 * Mehrere Webparts auf derselben Seite teilen sich die Abfragen über einen kurzen Cache.
 */
export class QmsService {
  public readonly webAbsoluteUrl: string;
  public readonly webServerRelativeUrl: string;
  /** URL der Site, auf der die Seite liegt (beim Start gesichert). */
  public readonly currentWebUrl: string;
  private readonly _uiCulture: string;
  private readonly _sp: SPFI;
  private readonly _context: WebPartContext;

  public constructor(context: WebPartContext, siteUrl?: string) {
    this._context = context;
    this.currentWebUrl = context.pageContext.web.absoluteUrl.replace(/\/+$/, '');
    this._uiCulture = (context.pageContext.cultureInfo && context.pageContext.cultureInfo.currentUICultureName) || 'de-CH';
    this.webAbsoluteUrl = normalizeSiteUrl(siteUrl) || this.currentWebUrl;
    this.webServerRelativeUrl = new URL(this.webAbsoluteUrl).pathname.replace(/\/$/, '') || '/';
    this._sp = getSP(context, this.webAbsoluteUrl);
  }

  public get sp(): SPFI {
    return this._sp;
  }

  public listUrl(key: QmsListKey): string {
    return getListUrl(this.webServerRelativeUrl, key);
  }

  public static clearCache(): void {
    cache.clear();
  }

  /** Kompletter Datenstand für Landkarte und Prozessseite (gecacht). */
  public getLandscape(force?: boolean): Promise<IQmsLandscape> {
    return this._cached('landscape', force, async () => {
      const [categories, groups, processes] = await Promise.all([
        this.getCategories(),
        this._getGroups(),
        this._getProcesses()
      ]);
      return { categories, groups, processes };
    });
  }

  public getRoles(): Promise<IQmsRole[]> {
    return this._cached('roles', false, async () => {
      const items: RawItem[] = await getAllItems(this._sp.web.getList(this.listUrl('roles')).items
        .select('Id', 'Title', 'QmsRoleDescription', 'QmsRoleOwners/Id', 'QmsRoleOwners/Title', 'QmsRoleOwners/EMail')
        .expand('QmsRoleOwners'));
      return items.map(i => ({
        id: i.Id,
        title: i.Title,
        description: i.QmsRoleDescription || undefined,
        owners: ((i.QmsRoleOwners || []) as RawItem[]).map(toPerson).filter(isDefined)
      }));
    });
  }

  /** Löst einen Prozess über Element-ID oder Prozess-ID (Schlüssel) auf. */
  public async resolveProcess(pid: string | undefined): Promise<IQmsProcess | undefined> {
    if (!pid) {
      return undefined;
    }
    const landscape: IQmsLandscape = await this.getLandscape();
    const value: string = decodeURIComponent(pid).trim();
    if (/^\d+$/.test(value)) {
      const byId: IQmsProcess | undefined = landscape.processes.filter(p => p.id === parseInt(value, 10))[0];
      if (byId) {
        return byId;
      }
    }
    const lower: string = value.toLowerCase();
    return landscape.processes.filter(p => (p.key || '').toLowerCase() === lower)[0]
      || landscape.processes.filter(p => p.title.toLowerCase() === lower)[0];
  }

  public async getDocuments(processId: number): Promise<IQmsDocument[]> {
    // Nur indizierte Spalte im Filter (Listenschwellenwert); Ordner werden clientseitig ausgefiltert.
    return this._cached(`docs:${processId}`, false, () => this._queryDocuments(`QmsDocProcessId eq ${processId}`));
  }

  /** Alle Dokumente der Bibliothek (für Aufgaben, Wiedervorlage, Cockpit). */
  public getAllDocuments(force?: boolean): Promise<IQmsDocument[]> {
    return this._cached('docs:all', force, () => this._queryDocuments());
  }

  private async _queryDocuments(filter?: string): Promise<IQmsDocument[]> {
    const list = this._sp.web.getList(this.listUrl('documents'));
    const base: string[] = ['Id', 'UniqueId', 'Title', 'FileLeafRef', 'FileRef', 'Modified', 'QmsDocType',
      'QmsDocProcess/Id', 'QmsDocProcess/Title', 'QmsDocRole/Id', 'QmsDocRole/Title',
      'Editor/Title', 'OData__ModerationStatus', 'OData__UIVersionString', 'FSObjType'];
    const extended: string[] = base.concat(['QmsNextReview', 'QmsReviewInterval', 'QmsRequiresAck',
      'QmsDocOwner/Id', 'QmsDocOwner/Title', 'QmsDocOwner/EMail', 'CheckoutUser/Id', 'CheckoutUser/Title', 'CheckoutUser/EMail']);
    const withFilter = (q: IItems): IItems => (filter ? q.filter(filter) : q);
    const expandAll: string[] = ['QmsDocProcess', 'QmsDocRole', 'Editor', 'QmsDocOwner', 'CheckoutUser'];
    let items: RawItem[];
    try {
      items = await getAllItems(withFilter(list.items.select(...extended.concat(['QmsDocNumber', 'QmsDocNorm'])).expand(...expandAll)));
    } catch {
      try {
        items = await getAllItems(withFilter(list.items.select(...extended).expand(...expandAll)));
      } catch {
        // Ältere Installation ohne neue Spalten: Grundfelder laden
        items = await getAllItems(withFilter(list.items.select(...base).expand('QmsDocProcess', 'QmsDocRole', 'Editor')));
      }
    }
    return items.filter(i => i.FSObjType !== 1 && i.FSObjType !== '1').map(toDocument)
      .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  }

  /** BPMN-Diagramme (SVG) eines Prozesses. */
  public async getDiagrams(processId: number): Promise<IQmsDocument[]> {
    const docs: IQmsDocument[] = await this.getDocuments(processId);
    const svgs: IQmsDocument[] = docs.filter(d => d.extension === 'svg');
    const typed: IQmsDocument[] = svgs.filter(d => d.docType === QMS_DIAGRAM_DOCTYPE);
    return typed.length > 0 ? typed : svgs;
  }

  public getFileText(serverRelativeUrl: string): Promise<string> {
    return this._cached(`file:${serverRelativeUrl}`, false, () =>
      this._sp.web.getFileByServerRelativePath(serverRelativeUrl).getText());
  }

  /** Prozesskategorien – aus dem Term Set (Managed Metadata) oder aus der Auswahlspalte. */
  public getCategories(): Promise<IQmsCategory[]> {
    return this._cached('categories', false, async () => {
      /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
      const field: any = await this._sp.web.getList(this.listUrl('groups')).fields.getByInternalNameOrTitle('QmsCategory')();
      if (String(field.TypeAsString).indexOf('Taxonomy') === 0 && field.TermSetId) {
        try {
          const terms: ITerm[] = await this._getTerms(String(field.TermSetId));
          if (terms.length > 0) {
            return this._termsToCategories(terms);
          }
        } catch {
          // Fallback unten: Labels aus den Listendaten lesen.
        }
        return this._categoriesFromListData();
      }
      const choices: string[] = (field.Choices as string[]) || [];
      return choices.map((label, index) => ({
        key: label,
        label,
        order: index,
        style: guessStyle(label, index, choices.length)
      }));
    });
  }

  /** Eigenes Farbschema der Site (SiteAssets/qms-theme.json) oder undefined = Site-Theme. */
  public getThemeFile(force?: boolean): Promise<IQmsThemeFile | undefined> {
    return this._cached('theme', force, async () => {
      try {
        const json: unknown = await this._sp.web.getFileByServerRelativePath(this.themeFileUrl).getJSON();
        const parsed = parseThemeFile(json);
        return parsed.theme;
      } catch {
        return undefined; // keine Datei → Site-Theme
      }
    });
  }

  public get themeFileUrl(): string {
    return `${this.webServerRelativeUrl.replace(/\/$/, '')}/SiteAssets/${QMS_THEME_FILE_NAME}`;
  }

  public async saveThemeFile(theme: IQmsThemeFile): Promise<void> {
    const assets = await this._sp.web.lists.ensureSiteAssetsLibrary();
    await assets.rootFolder.files.addUsingPath(QMS_THEME_FILE_NAME, JSON.stringify(theme, undefined, 2), { Overwrite: true });
    cache.delete(`${this.webAbsoluteUrl}|theme`);
    themeListeners.forEach(l => l());
  }

  public async deleteThemeFile(): Promise<void> {
    try {
      await this._sp.web.getFileByServerRelativePath(this.themeFileUrl).recycle();
    } catch {
      // bereits entfernt
    }
    cache.delete(`${this.webAbsoluteUrl}|theme`);
    themeListeners.forEach(l => l());
  }

  /** Websiteweite Einstellungen (Freigabestufen, Dokumentnummern, Wasserzeichen). */
  public getSettings(force?: boolean): Promise<IQmsSettings> {
    return this._cached('settings', force, async () => {
      try {
        const url: string = `${this.webServerRelativeUrl.replace(/\/$/, '')}/SiteAssets/${QMS_SETTINGS_FILE_NAME}`;
        return parseSettings(await this._sp.web.getFileByServerRelativePath(url).getJSON());
      } catch {
        return parseSettings(undefined);
      }
    });
  }

  public async saveSettings(settings: IQmsSettings): Promise<void> {
    const assets = await this._sp.web.lists.ensureSiteAssetsLibrary();
    await assets.rootFolder.files.addUsingPath(QMS_SETTINGS_FILE_NAME, JSON.stringify(settings, undefined, 2), { Overwrite: true });
    cache.delete(`${this.webAbsoluteUrl}|settings`);
  }

  /** Benachrichtigung, wenn das Farbschema auf dieser Seite gespeichert/zurückgesetzt wurde. */
  public static onThemeChanged(listener: () => void): () => void {
    themeListeners.push(listener);
    return () => {
      const i: number = themeListeners.indexOf(listener);
      if (i >= 0) { themeListeners.splice(i, 1); }
    };
  }

  // --- Benutzer, Workflow, Register ------------------------------------------

  public getCurrentUser(): Promise<IQmsCurrentUser> {
    return this._cached('me', false, async () => {
      const u: RawItem = await this._sp.web.currentUser.select('Id', 'Title', 'Email', 'LoginName')();
      return { id: u.Id, title: u.Title, email: u.Email || undefined, loginName: u.LoginName };
    });
  }

  public getApprovals(force?: boolean): Promise<IQmsApproval[]> {
    return this._cached('approvals', force, async () => {
      const query = (extra: string[]): Promise<RawItem[]> => getAllItems(this._sp.web.getList(this.listUrl('approvals')).items
        .select(...extra, 'Id', 'Title', 'Created', 'QmsApprovalTarget', 'QmsApprovalItemId', 'QmsApprovalItemUrl', 'QmsApprovalVersion',
          'QmsApprovalStatus', 'QmsApprovalRequestComment', 'QmsApprovalComment', 'QmsApprovalDecidedOn',
          'QmsApprovalRequester/Id', 'QmsApprovalRequester/Title', 'QmsApprovalRequester/EMail',
          'QmsApprovalApprovers/Id', 'QmsApprovalApprovers/Title', 'QmsApprovalApprovers/EMail',
          'QmsApprovalDecidedBy/Id', 'QmsApprovalDecidedBy/Title', 'QmsApprovalDecidedBy/EMail')
        .expand('QmsApprovalRequester', 'QmsApprovalApprovers', 'QmsApprovalDecidedBy')
        .orderBy('Id', false));
      let items: RawItem[];
      try {
        items = await query(['QmsApprovalStage']);
      } catch {
        items = await query([]); // ältere Installation ohne Stufen
      }
      return items.map(i => ({
        id: i.Id,
        title: i.Title,
        target: parseApprovalTarget(i.QmsApprovalTarget),
        itemId: i.QmsApprovalItemId,
        itemUrl: i.QmsApprovalItemUrl || undefined,
        version: i.QmsApprovalVersion || undefined,
        status: parseApprovalStatus(i.QmsApprovalStatus),
        requester: toPerson(i.QmsApprovalRequester),
        approvers: ((i.QmsApprovalApprovers || []) as RawItem[]).map(toPerson).filter(isDefined),
        requestComment: i.QmsApprovalRequestComment || undefined,
        decidedBy: toPerson(i.QmsApprovalDecidedBy),
        decidedOn: toDate(i.QmsApprovalDecidedOn),
        comment: i.QmsApprovalComment || undefined,
        created: toDate(i.Created),
        stage: parseApprovalStage(i.QmsApprovalStage)
      } as IQmsApproval));
    });
  }

  public getAcks(force?: boolean): Promise<IQmsAck[]> {
    return this._cached('acks', force, async () => {
      const items: RawItem[] = await getAllItems(this._sp.web.getList(this.listUrl('acks')).items
        .select('Id', 'QmsAckDocId', 'QmsAckVersion', 'QmsAckDate', 'QmsAckUser/Id', 'QmsAckUser/Title', 'QmsAckUser/EMail')
        .expand('QmsAckUser'));
      return items.map(i => ({
        id: i.Id, docId: i.QmsAckDocId, version: i.QmsAckVersion || '', user: toPerson(i.QmsAckUser), date: toDate(i.QmsAckDate)
      }));
    });
  }

  /** Personen, die Dokumente lesen müssen: Mitglieder- und Besitzergruppe der Site. */
  public getAudience(): Promise<IQmsPerson[]> {
    return this._cached('audience', false, async () => {
      const seen: Map<number, IQmsPerson> = new Map<number, IQmsPerson>();
      const add = (users: RawItem[]): void => users
        .filter(u => u.PrincipalType === 1 && u.Email && !/^(app@sharepoint|SHAREPOINT\\system)/i.test(u.LoginName || ''))
        .forEach(u => seen.set(u.Id, { id: u.Id, title: u.Title, email: u.Email }));
      for (const group of [this._sp.web.associatedMemberGroup, this._sp.web.associatedOwnerGroup]) {
        try {
          add(await group.users.select('Id', 'Title', 'Email', 'LoginName', 'PrincipalType')());
        } catch {
          // Gruppe nicht vorhanden oder keine Leserechte
        }
      }
      return Array.from(seen.values()).sort((a, b) => a.title.localeCompare(b.title, 'de'));
    });
  }

  /** Generische Abfrage eines Registers (Felder/Expands vom Aufrufer). */
  /**
   * Einträge einer Liste. Fehlt eine Spalte (Einrichtung älter als das Paket), wird sie weggelassen
   * und die Abfrage wiederholt; die fehlenden Spalten liefert missingFields().
   */
  public getRegisterItems(key: QmsListKey, select: string[], expand: string[], force?: boolean): Promise<RawItem[]> {
    return this._cached(`register:${key}:${select.join(',')}`, force, async () => {
      let sel: string[] = select.slice();
      let exp: string[] = expand.slice();
      const missing: string[] = [];
      for (let attempt = 0; attempt < 15; attempt++) {
        try {
          const items: RawItem[] = await getAllItems(this._sp.web.getList(this.listUrl(key)).items.select(...sel).expand(...exp));
          missingByList.set(`${this.webAbsoluteUrl}|${key}`, missing);
          return items;
        } catch (e) {
          const field: string | undefined = missingFieldOf(e);
          if (!field || missing.indexOf(field) >= 0) {
            throw e;
          }
          missing.push(field);
          sel = sel.filter(f => f !== field && f.indexOf(`${field}/`) !== 0);
          exp = exp.filter(f => f !== field);
        }
      }
      throw new Error(`Zu viele fehlende Spalten in ${key}.`);
    });
  }

  /** Spalten, die bei der letzten Abfrage einer Liste gefehlt haben. */
  public missingFields(key: QmsListKey): string[] {
    return missingByList.get(`${this.webAbsoluteUrl}|${key}`) || [];
  }

  /** Version des installierten Pakets (aus dem Webpart-Manifest). */
  public static packageVersion: string = '';

  /** Zuletzt gespeicherter Einrichtungsstand (SiteAssets/qms-setup.json). */
  public getSetupInfo(force?: boolean): Promise<IQmsSetupInfo | undefined> {
    return this._cached('setupinfo', force, async () => {
      try {
        const url: string = `${this.webServerRelativeUrl.replace(/\/$/, '')}/SiteAssets/${QMS_SETUP_FILE_NAME}`;
        const json: IQmsSetupInfo = await this._sp.web.getFileByServerRelativePath(url).getJSON();
        return json && json.version ? json : undefined;
      } catch {
        return undefined;
      }
    });
  }

  public async saveSetupInfo(info: IQmsSetupInfo): Promise<void> {
    const assets = await this._sp.web.lists.ensureSiteAssetsLibrary();
    await assets.rootFolder.files.addUsingPath(QMS_SETUP_FILE_NAME, JSON.stringify(info, undefined, 2), { Overwrite: true });
    cache.delete(`${this.webAbsoluteUrl}|setupinfo`);
  }

  // --- Konfiguration und Backend ----------------------------------------------

  public get configFileUrl(): string {
    return `${this.webServerRelativeUrl.replace(/\/$/, '')}/SiteAssets/${QMS_CONFIG_FILE_NAME}`;
  }

  /** Site-Konfiguration; ohne Datei: leeres Objekt (= einfacher Modus ohne Backend). */
  public getConfig(force?: boolean): Promise<IQmsConfig> {
    return this._cached('config', force, async () => {
      try {
        const json: unknown = await this._sp.web.getFileByServerRelativePath(this.configFileUrl).getJSON();
        return parseConfig(json);
      } catch {
        return {};
      }
    });
  }

  public async saveConfig(config: IQmsConfig): Promise<void> {
    const assets = await this._sp.web.lists.ensureSiteAssetsLibrary();
    await assets.rootFolder.files.addUsingPath(QMS_CONFIG_FILE_NAME, JSON.stringify(parseConfig(config), undefined, 2), { Overwrite: true });
    this.invalidate('config');
  }

  /** Ist ein Backend (Azure Function) konfiguriert? Dann laufen Freigaben serverseitig. */
  public async hasBackend(): Promise<boolean> {
    const config: IQmsConfig = await this.getConfig();
    return !!config.backend;
  }

  /**
   * Aufruf des QMS-Backends mit dem Entra-Token der angemeldeten Person (AadHttpClient).
   * Fehler des Backends kommen als { error: code, params } und werden als Workflow-Fehler weitergegeben.
   */
  public async callBackend<T>(path: string, body: unknown): Promise<T> {
    const config: IQmsConfig = await this.getConfig();
    if (!config.backend) {
      throw workflowError('backendUnavailable', { detail: 'not configured' });
    }
    let response: HttpClientResponse;
    try {
      const client: AadHttpClient = await this._context.aadHttpClientFactory.getClient(config.backend.resource);
      response = await client.post(`${config.backend.url.replace(/\/+$/, '')}/${path}`, AadHttpClient.configurations.v1, {
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ siteUrl: this.webAbsoluteUrl, ...(body as object) })
      });
    } catch (e) {
      throw workflowError('backendUnavailable', { detail: (e as Error).message || String(e) });
    }
    let json: RawItem = {};
    try {
      json = await response.json();
    } catch {
      // leere Antwort
    }
    if (!response.ok) {
      if (json && typeof json.error === 'string') {
        throw workflowError(json.error as QmsWorkflowErrorCode, json.params || {}, json.message);
      }
      throw workflowError('backendUnavailable', { detail: `HTTP ${response.status}` });
    }
    return json as T;
  }

  public absoluteUrl(serverRelativeUrl: string): string {
    return `${new URL(this.webAbsoluteUrl).origin}${serverRelativeUrl}`;
  }

  public displayFormUrl(key: QmsListKey, id: number): string {
    return `${this.listUrl(key)}/DispForm.aspx?ID=${id}&Source=${encodeURIComponent(window.location.href)}`;
  }

  /** Cache einzelner Bereiche nach Änderungen leeren. */
  public invalidate(...keys: string[]): void {
    keys.forEach(k => {
      cache.forEach((_, fullKey) => {
        if (fullKey === `${this.webAbsoluteUrl}|${k}` || fullKey.indexOf(`${this.webAbsoluteUrl}|${k}:`) === 0) {
          cache.delete(fullKey);
        }
      });
    });
  }

  public userPhotoUrl(email?: string): string | undefined {
    return email ? `${this.webAbsoluteUrl}/_layouts/15/userphoto.aspx?size=S&accountname=${encodeURIComponent(email)}` : undefined;
  }

  public editFormUrl(key: QmsListKey, id: number): string {
    return `${this.listUrl(key)}/EditForm.aspx?ID=${id}&Source=${encodeURIComponent(window.location.href)}`;
  }

  public newFormUrl(key: QmsListKey): string {
    return `${this.listUrl(key)}/NewForm.aspx?Source=${encodeURIComponent(window.location.href)}`;
  }

  // ---------------------------------------------------------------------------

  private async _getGroups(): Promise<IQmsProcessGroup[]> {
    const items: RawItem[] = await getAllItems(this._sp.web.getList(this.listUrl('groups')).items
      .select('Id', 'Title', 'QmsCategory', 'QmsGroupOrder', 'QmsGroupDescription', 'QmsGroupRole/Id', 'QmsGroupRole/Title')
      .expand('QmsGroupRole'));
    return items.map(i => ({
      id: i.Id,
      title: i.Title,
      description: i.QmsGroupDescription || undefined,
      order: typeof i.QmsGroupOrder === 'number' ? i.QmsGroupOrder : 9999,
      categoryKey: categoryKeyOf(i.QmsCategory),
      role: toLookup(i.QmsGroupRole)
    })).sort(byOrderThenTitle);
  }

  private async _getProcesses(): Promise<IQmsProcess[]> {
    const list = this._sp.web.getList(this.listUrl('processes'));
    const base: string[] = ['Id', 'Title', 'Modified', 'QmsProcessKey', 'QmsDescription', 'QmsProcessOrder', 'QmsStatus', 'QmsVersion',
      'QmsValidFrom', 'QmsNextReview', 'QmsInput', 'QmsOutput', 'QmsKpi', 'QmsNormReference',
      'QmsProcessGroup/Id', 'QmsProcessGroup/Title', 'QmsParentProcess/Id', 'QmsParentProcess/Title',
      'QmsRole/Id', 'QmsRole/Title', 'QmsProcessOwner/Id', 'QmsProcessOwner/Title', 'QmsProcessOwner/EMail'];
    const expand: string[] = ['QmsProcessGroup', 'QmsParentProcess', 'QmsRole', 'QmsProcessOwner'];
    const v2: string[] = base.concat(['QmsReviewInterval', 'QmsApprovedOn', 'QmsApprovedBy/Id', 'QmsApprovedBy/Title', 'QmsApprovedBy/EMail']);
    const v3: string[] = v2.concat(['QmsResources', 'QmsSipocSuppliers', 'QmsSipocCustomers',
      'QmsConsultedRoles/Id', 'QmsConsultedRoles/Title', 'QmsInformedRoles/Id', 'QmsInformedRoles/Title']);
    let items: RawItem[];
    try {
      items = await getAllItems(list.items.select(...v3).expand(...expand.concat(['QmsApprovedBy', 'QmsConsultedRoles', 'QmsInformedRoles'])));
    } catch {
      try {
        items = await getAllItems(list.items.select(...v2).expand(...expand.concat(['QmsApprovedBy'])));
      } catch {
        items = await getAllItems(list.items.select(...base).expand(...expand));
      }
    }
    return items.map(i => ({
      id: i.Id,
      title: i.Title,
      key: i.QmsProcessKey || undefined,
      description: i.QmsDescription || undefined,
      group: toLookup(i.QmsProcessGroup),
      parent: toLookup(i.QmsParentProcess),
      role: toLookup(i.QmsRole),
      owner: toPerson(i.QmsProcessOwner),
      order: typeof i.QmsProcessOrder === 'number' ? i.QmsProcessOrder : 9999,
      status: parseProcessStatus(i.QmsStatus),
      version: i.QmsVersion || undefined,
      validFrom: toDate(i.QmsValidFrom),
      nextReview: toDate(i.QmsNextReview),
      input: i.QmsInput || undefined,
      output: i.QmsOutput || undefined,
      kpi: i.QmsKpi || undefined,
      normReference: i.QmsNormReference || undefined,
      modified: toDate(i.Modified),
      reviewInterval: typeof i.QmsReviewInterval === 'number' ? i.QmsReviewInterval : undefined,
      approvedBy: toPerson(i.QmsApprovedBy),
      approvedOn: toDate(i.QmsApprovedOn),
      resources: i.QmsResources || undefined,
      sipocSuppliers: i.QmsSipocSuppliers || undefined,
      sipocCustomers: i.QmsSipocCustomers || undefined,
      consultedRoles: ((i.QmsConsultedRoles || []) as RawItem[]).map(toLookup).filter(isDefined),
      informedRoles: ((i.QmsInformedRoles || []) as RawItem[]).map(toLookup).filter(isDefined)
    })).sort(byOrderThenTitle);
  }

  private async _getTerms(termSetId: string): Promise<ITerm[]> {
    const url: string = `${this.webAbsoluteUrl}/_api/v2.1/termStore/sets/${termSetId}/children`;
    const response: SPHttpClientResponse = await this._context.spHttpClient.get(url, SPHttpClient.configurations.v1);
    if (!response.ok) {
      throw new Error(`Term Set konnte nicht gelesen werden (${response.status}).`);
    }
    const json: { value: ITerm[] } = await response.json();
    return json.value || [];
  }

  private _termsToCategories(terms: ITerm[]): IQmsCategory[] {
    const lang: string = this._uiCulture.toLowerCase();
    const mapped: IQmsCategory[] = terms.map((term, index) => {
      const label: ITermLabel | undefined =
        term.labels.filter(l => l.languageTag.toLowerCase() === lang)[0] ||
        term.labels.filter(l => l.languageTag.toLowerCase().split('-')[0] === lang.split('-')[0])[0] ||
        term.labels.filter(l => l.isDefault)[0] || term.labels[0];
      const props: ITermProperty[] = term.properties || [];
      const orderProp: ITermProperty | undefined = props.filter(p => p.key === QMS_TERMPROP_ORDER)[0];
      const styleProp: ITermProperty | undefined = props.filter(p => p.key === QMS_TERMPROP_STYLE)[0];
      const name: string = label ? label.name : term.id;
      return {
        key: term.id.toLowerCase(),
        label: name,
        order: orderProp && !isNaN(Number(orderProp.value)) ? Number(orderProp.value) : index,
        style: styleProp ? (styleProp.value === 'core' ? 'core' : 'default') : guessStyle(name, index, terms.length)
      } as IQmsCategory;
    });
    return mapped.sort((a, b) => a.order - b.order);
  }

  /** Fallback ohne Term-Store-Zugriff: Labels über RenderListDataAsStream aus den Gruppen lesen. */
  private async _categoriesFromListData(): Promise<IQmsCategory[]> {
    /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
    const result: any = await this._sp.web.getList(this.listUrl('groups')).renderListDataAsStream({
      ViewXml: '<View><ViewFields><FieldRef Name="QmsCategory"/></ViewFields><RowLimit>5000</RowLimit></View>'
    });
    const seen: Map<string, string> = new Map<string, string>();
    ((result.Row || []) as RawItem[]).forEach(row => {
      const value: RawItem | undefined = row.QmsCategory;
      if (value && value.TermID && !seen.has(String(value.TermID).toLowerCase())) {
        seen.set(String(value.TermID).toLowerCase(), value.Label);
      }
    });
    const defaults: string[] = QMS_DEFAULT_CATEGORIES.map(c => c.label);
    const list: IQmsCategory[] = [];
    seen.forEach((label, key) => {
      const idx: number = defaults.indexOf(label);
      list.push({ key, label, order: idx >= 0 ? idx : 100 + list.length, style: guessStyle(label, idx, defaults.length) });
    });
    return list.sort((a, b) => a.order - b.order);
  }

  private _cached<T>(key: string, force: boolean | undefined, factory: () => Promise<T>): Promise<T> {
    const fullKey: string = `${this.webAbsoluteUrl}|${key}`;
    const entry: ICacheEntry | undefined = cache.get(fullKey);
    if (!force && entry && Date.now() - entry.time < CACHE_TTL_MS) {
      return entry.promise as Promise<T>;
    }
    const promise: Promise<T> = factory();
    cache.set(fullKey, { time: Date.now(), promise });
    promise.catch(() => cache.delete(fullKey));
    return promise;
  }
}

// --- Mapper -------------------------------------------------------------------

function isDefined<T>(value: T | undefined): value is T {
  return value !== undefined;
}

function categoryKeyOf(value: unknown): string | undefined {
  if (!value) {
    return undefined;
  }
  if (typeof value === 'string') {
    return value;
  }
  const tax: RawItem = value as RawItem;
  return tax.TermGuid ? String(tax.TermGuid).toLowerCase() : undefined;
}

function guessStyle(label: string, index: number, count: number): 'core' | 'default' {
  if (/kern|core|wertsch/i.test(label)) {
    return 'core';
  }
  return count === 3 && index === 1 ? 'core' : 'default';
}

function byOrderThenTitle(a: { order: number; title: string }, b: { order: number; title: string }): number {
  return a.order - b.order || a.title.localeCompare(b.title, 'de');
}

function toDocument(i: RawItem): IQmsDocument {
  const name: string = i.FileLeafRef || '';
  const dot: number = name.lastIndexOf('.');
  const status: number | undefined = typeof i.OData__ModerationStatus === 'number' ? i.OData__ModerationStatus : undefined;
  return {
    id: i.Id,
    name,
    title: i.Title || undefined,
    serverRelativeUrl: i.FileRef,
    uniqueId: i.UniqueId ? String(i.UniqueId).replace(/[{}]/g, '') : undefined,
    extension: dot >= 0 ? name.substring(dot + 1).toLowerCase() : '',
    docType: i.QmsDocType || undefined,
    process: toLookup(i.QmsDocProcess),
    role: toLookup(i.QmsDocRole),
    modified: toDate(i.Modified),
    editor: i.Editor ? i.Editor.Title : undefined,
    moderationStatus: status as QmsModerationStatus | undefined,
    uiVersion: i.OData__UIVersionString || undefined,
    owner: toPerson(i.QmsDocOwner),
    nextReview: toDate(i.QmsNextReview),
    reviewInterval: typeof i.QmsReviewInterval === 'number' ? i.QmsReviewInterval : undefined,
    requiresAck: i.QmsRequiresAck === true,
    checkedOutBy: toPerson(i.CheckoutUser),
    docNumber: i.QmsDocNumber || undefined,
    normReference: i.QmsDocNorm || undefined
  };
}

function parseConfig(value: unknown): IQmsConfig {
  const raw: RawItem = value && typeof value === 'object' ? value as RawItem : {};
  const backend: RawItem | undefined = raw.backend && typeof raw.backend === 'object' ? raw.backend : undefined;
  const url: string = backend && typeof backend.url === 'string' ? backend.url.trim() : '';
  const resource: string = backend && typeof backend.resource === 'string' ? backend.resource.trim() : '';
  return url && resource && /^https:\/\//i.test(url) ? { backend: { url, resource } } : {};
}
