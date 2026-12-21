/**
 * Konfiguration über App-Einstellungen (Umgebungsvariablen) der Function App.
 *
 * Anmeldung des Backends an SharePoint und Graph über `DefaultAzureCredential`:
 * - in Azure: Managed Identity der Function App (empfohlen) – bei benutzerzugewiesener Identität `AZURE_CLIENT_ID` setzen
 * - alternativ App-Registrierung mit Zertifikat: `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_CERTIFICATE_PATH`
 */

export type QmsLanguage = 'de' | 'en' | 'fr' | 'it';

export interface IBackendConfig {
  /** Entra-Tenant (GUID) für die Prüfung der Benutzer-Token. */
  tenantId: string;
  /** Erlaubte Audiences der Token: Application ID URI und/oder Client-ID der API-App-Registrierung. */
  audiences: string[];
  /** Erlaubte QMS-Sites (absolute URLs, ohne Schrägstrich am Ende). */
  siteUrls: string[];
  /** Absenderpostfach für Mails (leer = keine Mails). */
  senderMailbox?: string;
  language: QmsLanguage;
  reminderHorizonDays: number;
  /** Seiten für Links in Mails (Standard: SitePages/Prozess.aspx bzw. Cockpit.aspx der QMS-Site). */
  processPage: string;
  tasksPage: string;
  version: string;
}

function list(value: string | undefined): string[] {
  return (value || '').split(/[,;\s]+/).map(v => v.trim()).filter(Boolean);
}

function language(value: string | undefined): QmsLanguage {
  const l: string = (value || 'de').substring(0, 2).toLowerCase();
  return l === 'en' || l === 'fr' || l === 'it' ? l : 'de';
}

export function normalizeUrl(url: string): string {
  return url.trim().replace(/\/+$/, '').toLowerCase();
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): IBackendConfig {
  const tenantId: string = (env.QMS_TENANT_ID || env.AZURE_TENANT_ID || '').trim();
  const audiences: string[] = list(env.QMS_API_AUDIENCE);
  const siteUrls: string[] = list(env.QMS_SITE_URLS).map(normalizeUrl);
  const missing: string[] = [];
  if (!tenantId) { missing.push('QMS_TENANT_ID'); }
  if (audiences.length === 0) { missing.push('QMS_API_AUDIENCE'); }
  if (siteUrls.length === 0) { missing.push('QMS_SITE_URLS'); }
  if (missing.length > 0) {
    throw new Error(`Konfiguration unvollständig: ${missing.join(', ')}`);
  }
  const horizon: number = parseInt(env.QMS_REMINDER_HORIZON_DAYS || '30', 10);
  return {
    tenantId,
    audiences,
    siteUrls,
    senderMailbox: (env.QMS_SENDER_MAILBOX || '').trim() || undefined,
    language: language(env.QMS_LANGUAGE),
    reminderHorizonDays: isNaN(horizon) || horizon < 1 ? 30 : horizon,
    processPage: (env.QMS_PROCESS_PAGE || 'SitePages/Prozess.aspx').replace(/^\/+/, ''),
    tasksPage: (env.QMS_TASKS_PAGE || 'SitePages/Cockpit.aspx').replace(/^\/+/, ''),
    version: '3.0.0'
  };
}

/** Prüft, ob die Site freigeschaltet ist, und liefert die normalisierte URL. */
export function allowedSite(config: IBackendConfig, siteUrl: unknown): string | undefined {
  if (typeof siteUrl !== 'string' || !/^https:\/\//i.test(siteUrl)) {
    return undefined;
  }
  const normalized: string = normalizeUrl(siteUrl);
  return config.siteUrls.indexOf(normalized) >= 0 ? normalized : undefined;
}
