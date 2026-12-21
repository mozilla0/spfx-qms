import * as React from 'react';
import { createPortal } from 'react-dom';
import { QmsService } from '../QmsService';
import { IQmsDocument, QmsModerationStatus } from '../models';
import { IQmsSettings } from '../settings';
import { t } from '../i18n';
import { downloadUrl, fileOpenUrl, previewKind, PreviewKind, previewUrl } from '../links';
import { cx, qmsStyles as qms, QmsButton, QmsChip, QmsFileBadge, QmsSkeleton, useAsync } from './components';
import styles from './DocumentLightbox.module.scss';
import * as strings from 'QmsStrings';

export interface IDocumentLightboxProps {
  service: QmsService;
  doc: IQmsDocument;
  /** Element im Webpart, von dem Farbschema und Hell/Dunkel übernommen werden. */
  anchor: React.RefObject<HTMLElement>;
  onClose: () => void;
  /** Optionale Aktion in der Fusszeile, z. B. «Gelesen bestätigen». */
  footer?: React.ReactNode;
}

const MAX_CSV_ROWS: number = 500;

/** Einfacher CSV-Parser (Trennzeichen ; oder , – Anführungszeichen werden berücksichtigt). */
function parseCsv(text: string): string[][] {
  const firstLine: string = text.split(/\r?\n/)[0] || '';
  const sep: string = (firstLine.match(/;/g) || []).length >= (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell: string = '';
  let quoted: boolean = false;
  for (let i = 0; i < text.length && rows.length <= MAX_CSV_ROWS; i++) {
    const ch: string = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') { quoted = false; } else { cell += ch; }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === sep) {
      row.push(cell); cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') { i++; }
      row.push(cell); rows.push(row); row = []; cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim() !== ''));
}

/** Übernimmt die Farbschema-Variablen und den Dunkelmodus des Webparts für das Overlay. */
export function useThemeFrom(anchorRef: React.RefObject<HTMLElement>): { style: React.CSSProperties; dark: boolean } {
  return React.useMemo(() => {
    const anchor: HTMLElement | null = anchorRef.current;
    const style: Record<string, string> = {};
    let dark: boolean = false;
    let node: HTMLElement | null = anchor;
    while (node) {
      if (!dark && node.classList && node.classList.contains(qms.dark)) {
        dark = true;
      }
      for (let i = 0; i < node.style.length; i++) {
        const name: string = node.style[i];
        if (name.indexOf('--qms-theme-') === 0 && !(name in style)) {
          style[name] = node.style.getPropertyValue(name);
        }
      }
      node = node.parentElement;
    }
    return { style: style as React.CSSProperties, dark };
  }, [anchorRef]);
}

const TextPreview: React.FC<{ service: QmsService; doc: IQmsDocument; kind: PreviewKind }> = ({ service, doc, kind }) => {
  const [text, setText] = React.useState<string | undefined>(undefined);
  const [failed, setFailed] = React.useState<boolean>(false);
  React.useEffect(() => {
    let alive: boolean = true;
    service.getFileText(doc.serverRelativeUrl)
      .then(t => { if (alive) { setText(t); } })
      .catch(() => { if (alive) { setFailed(true); } });
    return () => { alive = false; };
  }, [service, doc.serverRelativeUrl]);

  if (failed) {
    return <div className={styles.message}>{strings.PreviewFailed}</div>;
  }
  if (text === undefined) {
    return <div className={styles.padded}><QmsSkeleton lines={8} /></div>;
  }
  if (kind === 'csv') {
    const rows: string[][] = parseCsv(text);
    const [head, ...body] = rows;
    return (
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          {head && <thead><tr>{head.map((c, i) => <th key={i}>{c}</th>)}</tr></thead>}
          <tbody>{body.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
        </table>
        {rows.length > MAX_CSV_ROWS && <div className={styles.message}>{strings.PreviewTruncated.replace('{0}', String(MAX_CSV_ROWS))}</div>}
      </div>
    );
  }
  return <pre className={styles.text}>{text}</pre>;
};

/** Vorschau eines Dokuments in einer Lightbox über der Seite. */
export const DocumentLightbox: React.FC<IDocumentLightboxProps> = ({ service, doc, anchor, onClose, footer }) => {
  const theme = useThemeFrom(anchor);
  const closeRef = React.useRef<HTMLButtonElement>(null);
  const kind: PreviewKind = previewKind(doc.extension);
  const [frameLoaded, setFrameLoaded] = React.useState<boolean>(false);
  const title: string = (doc.title || doc.name.replace(/\.[^.]+$/, '')).replace(/[-_]+/g, ' ');
  const settings = useAsync<IQmsSettings>(() => service.getSettings(), [service]);
  const [copied, setCopied] = React.useState<boolean>(false);
  // Wasserzeichen für nicht freigegebene Fassungen (Dokumentenlenkung, ISO 9001 Kap. 7.5.3)
  const watermark: string | undefined = !settings.data || !settings.data.watermark || doc.moderationStatus === undefined ||
    doc.moderationStatus === QmsModerationStatus.Approved ? undefined
    : doc.moderationStatus === QmsModerationStatus.Pending ? t('In Prüfung')
      : doc.moderationStatus === QmsModerationStatus.Denied ? t('Abgelehnt') : t('Entwurf');
  const copyLink = (): void => {
    const url: string = service.absoluteUrl(doc.serverRelativeUrl);
    const done = (): void => { setCopied(true); setTimeout(() => setCopied(false), 1800); };
    if (navigator.clipboard) {
      navigator.clipboard.writeText(url).then(done).catch(() => window.prompt(t('Link'), url));
    } else {
      window.prompt(t('Link'), url);
    }
  };

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey, true);
    const previousOverflow: string = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const previousFocus: Element | null = document.activeElement;
    closeRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement) {
        previousFocus.focus();
      }
    };
  }, [onClose]);

  const absolute: string = service.absoluteUrl(doc.serverRelativeUrl);

  return createPortal(
    <div className={cx(qms.root, theme.dark && qms.dark, styles.backdrop)} style={theme.style}
      onMouseDown={e => { if (e.target === e.currentTarget) { onClose(); } }}>
      <div className={styles.dialog} role="dialog" aria-modal="true" aria-label={title}>
        <div className={styles.header}>
          <QmsFileBadge extension={doc.extension} />
          <div className={styles.titles}>
            <div className={styles.title}>{title}</div>
            <div className={styles.meta}>{doc.docNumber ? `${doc.docNumber} · ` : ''}{doc.name}</div>
          </div>
          {watermark && <QmsChip tone="warning" dot>{watermark}</QmsChip>}
          {doc.uiVersion && <QmsChip tone="neutral">v{doc.uiVersion}</QmsChip>}
          <QmsButton variant="subtle" icon={copied ? 'check' : 'link'} title={copied ? t('Link kopiert') : t('Link kopieren (zeigt immer die gültige Fassung)')} onClick={copyLink} />
          <QmsButton variant="subtle" icon="download" title={strings.PreviewDownload} href={downloadUrl(service.webAbsoluteUrl, doc.serverRelativeUrl)} />
          <QmsButton variant="subtle" icon="external" title={strings.PreviewOpen} href={fileOpenUrl(doc.serverRelativeUrl, doc.extension)} target="_blank" />
          <button ref={closeRef} type="button" className={cx(qms.button, qms.iconButton)} title={strings.PreviewClose} aria-label={strings.PreviewClose} onClick={onClose}>
            <span aria-hidden="true" className={styles.closeX}>×</span>
          </button>
        </div>
        <div className={styles.body}>
          {kind === 'image' && <div className={styles.imageWrap}><img src={absolute} alt={title} className={styles.image} /></div>}
          {(kind === 'text' || kind === 'csv') && <TextPreview service={service} doc={doc} kind={kind} />}
          {kind === 'viewer' && (
            <>
              {!frameLoaded && <div className={styles.padded}><QmsSkeleton lines={10} /></div>}
              <iframe className={cx(styles.frame, !frameLoaded && styles.frameLoading)} src={previewUrl(service.webAbsoluteUrl, doc)}
                title={title} onLoad={() => setFrameLoaded(true)} />
            </>
          )}
          {watermark && <div className={styles.watermark} aria-hidden="true"><span>{watermark}</span></div>}
        </div>
        {footer && <div className={styles.footer}>{footer}</div>}
      </div>
    </div>,
    document.body
  );
};

/** Hook: Lightbox-Zustand plus Anker-Element für das Farbschema. */
export function useDocumentPreview(): {
  previewDoc: IQmsDocument | undefined;
  openPreview: (doc: IQmsDocument, e?: React.MouseEvent) => void;
  closePreview: () => void;
  anchorRef: React.RefObject<HTMLDivElement>;
} {
  const [previewDoc, setPreviewDoc] = React.useState<IQmsDocument | undefined>(undefined);
  const anchorRef = React.useRef<HTMLDivElement>(null);
  const openPreview = React.useCallback((doc: IQmsDocument, e?: React.MouseEvent) => {
    // Strg/Cmd/Mittelklick: wie gewohnt in neuem Tab öffnen
    if (e && (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1)) {
      return;
    }
    e?.preventDefault();
    setPreviewDoc(doc);
  }, []);
  const closePreview = React.useCallback(() => setPreviewDoc(undefined), []);
  return { previewDoc, openPreview, closePreview, anchorRef };
}
