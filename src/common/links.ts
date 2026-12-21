/** URL-Konventionen der QMS-Seiten. */
export function defaultProcessPageUrl(webAbsoluteUrl: string): string {
  return `${webAbsoluteUrl.replace(/\/$/, '')}/SitePages/Prozess.aspx`;
}

export function defaultMapPageUrl(webAbsoluteUrl: string): string {
  return `${webAbsoluteUrl.replace(/\/$/, '')}/SitePages/Prozesslandkarte.aspx`;
}

export function withParam(url: string, name: string, value: string | number): string {
  const separator: string = url.indexOf('?') >= 0 ? '&' : '?';
  return `${url}${separator}${name}=${encodeURIComponent(String(value))}`;
}

export function processUrl(pageUrl: string, processId: number): string {
  return withParam(pageUrl, 'pid', processId);
}

/** Dateitypen, die SharePoint Online im eigenen Viewer/Editor öffnet (Markdown, Text). */
const VIEWER_EXTENSIONS: string[] = ['md', 'markdown', 'txt'];

/** Bibliothek der Prozessdokumente (siehe qmsSchema, Liste «documents»). */
const DOCUMENT_LIBRARY: string = 'QmsProzessdokumente';

/**
 * Öffnen-Link für ein Dokument: Office-Dateien in Office für das Web, Markdown und Text im SharePoint-Viewer
 * (mit Bearbeiten), alles andere direkt (PDF, Bilder, SVG im Browser).
 */
export function fileOpenUrl(serverRelativeUrl: string, extension: string): string {
  const office: string[] = ['doc', 'docx', 'xls', 'xlsx', 'xlsm', 'ppt', 'pptx', 'vsdx'];
  if (office.indexOf(extension) >= 0) {
    return `${serverRelativeUrl}?web=1`;
  }
  if (VIEWER_EXTENSIONS.indexOf(extension) >= 0) {
    const marker: string = `/${DOCUMENT_LIBRARY}/`;
    const index: number = serverRelativeUrl.indexOf(marker);
    if (index >= 0) {
      const library: string = serverRelativeUrl.substring(0, index + marker.length - 1);
      const parent: string = serverRelativeUrl.substring(0, serverRelativeUrl.lastIndexOf('/'));
      return `${library}/Forms/AllItems.aspx?id=${encodeURIComponent(serverRelativeUrl)}&parent=${encodeURIComponent(parent)}`;
    }
  }
  return serverRelativeUrl;
}

/** Normalisiert Texte für Vergleiche (Diagramm-Beschriftung ↔ Prozessname). */
export function normalizeLabel(value: string): string {
  return value
    .toLowerCase()
    .replace(/-\s+/g, '')
    .replace(/­/g, '')
    .replace(/[\s ]+/g, ' ')
    .trim();
}

export function defaultCockpitPageUrl(webAbsoluteUrl: string): string {
  return `${webAbsoluteUrl.replace(/\/$/, '')}/SitePages/Cockpit.aspx`;
}

export function defaultRegisterPageUrl(webAbsoluteUrl: string): string {
  return `${webAbsoluteUrl.replace(/\/$/, '')}/SitePages/Register.aspx`;
}
