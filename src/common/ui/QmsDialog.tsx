import * as React from 'react';
import { createPortal } from 'react-dom';
import { cx, qmsStyles as qms } from './components';
import { useThemeFrom } from './DocumentLightbox';
import styles from './DocumentLightbox.module.scss';
import * as strings from 'QmsStrings';

export interface IQmsDialogProps {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  /** Element im Webpart, von dem Farbschema und Hell/Dunkel übernommen werden. */
  anchor: React.RefObject<HTMLElement>;
  onClose: () => void;
  footer?: React.ReactNode;
  children?: React.ReactNode;
}

/** Modaler Dialog im QMS-Design (über der ganzen Seite, Esc schliesst). */
export const QmsDialog: React.FC<IQmsDialogProps> = ({ title, subtitle, icon, anchor, onClose, footer, children }) => {
  const theme = useThemeFrom(anchor);
  const dialogRef = React.useRef<HTMLDivElement>(null);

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
    // erstes Eingabefeld fokussieren
    window.setTimeout(() => {
      const first: HTMLElement | null = dialogRef.current
        ? dialogRef.current.querySelector<HTMLElement>('input:not([type=hidden]), textarea, select, button[data-autofocus]')
        : null;
      if (first) { first.focus(); }
    }, 50);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement) {
        previousFocus.focus();
      }
    };
  }, [onClose]);

  return createPortal(
    <div className={cx(qms.root, theme.dark && qms.dark, styles.backdrop)} style={theme.style}>
      <div ref={dialogRef} className={cx(styles.dialog, styles.dialogCompact)} role="dialog" aria-modal="true" aria-label={title}>
        <div className={styles.header}>
          {icon}
          <div className={styles.titles}>
            <div className={styles.title}>{title}</div>
            {subtitle && <div className={styles.meta}>{subtitle}</div>}
          </div>
          <button type="button" className={cx(qms.button, qms.iconButton)} title={strings.PreviewClose} aria-label={strings.PreviewClose} onClick={onClose}>
            <span aria-hidden="true" className={styles.closeX}>×</span>
          </button>
        </div>
        <div className={cx(styles.body, styles.bodyForm)}>{children}</div>
        {footer && <div className={cx(styles.footer, styles.footerSplit)}>{footer}</div>}
      </div>
    </div>,
    document.body
  );
};
