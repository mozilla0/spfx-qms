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

const IMAGE_EXTENSIONS: string[] = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'];
const TEXT_EXTENSIONS: string[] = ['txt', 'csv', 'log'];

/** Wie ein Dokument in der Vorschau dargestellt wird. */
export type PreviewKind = 'image' | 'text' | 'csv' | 'viewer';

export function previewKind(extension: string): PreviewKind {
  if (IMAGE_EXTENSIONS.indexOf(extension) >= 0) {
    return 'image';
  }
  if (extension === 'csv') {
    return 'csv';
  }
  return TEXT_EXTENSIONS.indexOf(extension) >= 0 ? 'text' : 'viewer';
}

/** Vorschau im SharePoint-Viewer (Office, PDF, Markdown u. a.), eingebettet ohne SharePoint-Rahmen. */
export function previewUrl(webAbsoluteUrl: string, doc: { uniqueId?: string; serverRelativeUrl: string; extension: string }): string {
  const web: string = webAbsoluteUrl.replace(/\/$/, '');
  if (doc.uniqueId) {
    return `${web}/_layouts/15/embed.aspx?UniqueId=${encodeURIComponent(doc.uniqueId)}`;
  }
  return fileOpenUrl(doc.serverRelativeUrl, doc.extension);
}

export function downloadUrl(webAbsoluteUrl: string, serverRelativeUrl: string): string {
  return `${webAbsoluteUrl.replace(/\/$/, '')}/_layouts/15/download.aspx?SourceUrl=${encodeURIComponent(serverRelativeUrl)}`;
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
