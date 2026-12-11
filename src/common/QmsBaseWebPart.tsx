import * as React from 'react';
import { createRoot, Root } from 'react-dom/client';
import { BaseClientSideWebPart } from '@microsoft/sp-webpart-base';
import { IReadonlyTheme, ThemeChangedEventArgs, ThemeProvider } from '@microsoft/sp-component-base';
import { DisplayMode } from '@microsoft/sp-core-library';
import { IPropertyPaneField, PropertyPaneTextField } from '@microsoft/sp-property-pane';
import { QmsService } from './QmsService';
import styles from './ui/Qms.module.scss';
import { applyTokens, clearTokens, deriveTokens, ensureFontStylesheet, IQmsThemeFile } from './theme';
import * as strings from 'QmsStrings';

export interface IQmsBaseWebPartProps {
  /** Optional: absolute URL der QMS-Site, falls der Webpart auf einer anderen Site liegt. */
  siteUrl?: string;
  title?: string;
}

/** Gemeinsame Basis aller QMS-Webparts: React-Root, Theme-Tokens, Datenservice, Query-String. */
export abstract class QmsBaseWebPart<P extends IQmsBaseWebPartProps> extends BaseClientSideWebPart<P> {
  protected service!: QmsService;
  private _root: Root | undefined;
  private _themeProvider: ThemeProvider | undefined;
  private _siteTheme: IReadonlyTheme | undefined;
  private _themeFile: IQmsThemeFile | undefined;
  private _unsubscribeTheme: (() => void) | undefined;

  protected abstract renderContent(): React.ReactElement;

  protected async onInit(): Promise<void> {
    await super.onInit();
    this.service = new QmsService(this.context, this.properties.siteUrl);
    this._themeProvider = this.context.serviceScope.consume(ThemeProvider.serviceKey);
    this._siteTheme = this._themeProvider.tryGetTheme();
    this._applyTheme();
    this._themeProvider.themeChangedEvent.add(this, (args: ThemeChangedEventArgs) => {
      this._siteTheme = args.theme;
      this._applyTheme();
      this.render();
    });
    this._unsubscribeTheme = QmsService.onThemeChanged(() => { this._loadThemeFile(true).catch(() => undefined); });
    // Eigenes Farbschema der Site laden; bis dahin gilt das Site-Theme.
    await this._loadThemeFile(false);
  }

  private async _loadThemeFile(force: boolean): Promise<void> {
    try {
      this._themeFile = await this.service.getThemeFile(force);
    } catch {
      this._themeFile = undefined;
    }
    this._applyTheme();
    if (this._root) {
      this.render();
    }
  }

  public render(): void {
    if (!this._root) {
      this._root = createRoot(this.domElement);
    }
    this._root.render(<div className={styles.root}>{this.renderContent()}</div>);
  }

  protected get isEditMode(): boolean {
    return this.displayMode === DisplayMode.Edit;
  }

  /** Wert eines Query-String-Parameters (Gross-/Kleinschreibung egal). */
  protected getQueryParam(name: string): string | undefined {
    const params: URLSearchParams = new URLSearchParams(window.location.search);
    let value: string | undefined;
    params.forEach((v, k) => {
      if (k.toLowerCase() === name.toLowerCase() && !value) {
        value = v;
      }
    });
    return value;
  }

  protected siteUrlField(): IPropertyPaneField<unknown> {
    return PropertyPaneTextField('siteUrl', {
      label: strings.PropSiteUrl,
      description: strings.PropSiteUrlDescription,
      placeholder: this.service.currentWebUrl
    });
  }

  protected onPropertyPaneFieldChanged(propertyPath: string, oldValue: unknown, newValue: unknown): void {
    if (propertyPath === 'siteUrl' && oldValue !== newValue) {
      this.service = new QmsService(this.context, this.properties.siteUrl);
      this._loadThemeFile(false).catch(() => undefined);
    }
    super.onPropertyPaneFieldChanged(propertyPath, oldValue, newValue);
  }

  protected onDispose(): void {
    if (this._unsubscribeTheme) {
      this._unsubscribeTheme();
    }
    this._root?.unmount();
    this._root = undefined;
  }

  private _applyTheme(): void {
    clearTokens(this.domElement);
    if (this._themeFile) {
      // Eigenes Farbschema hat Vorrang vor dem Site-Theme.
      applyTokens(this.domElement, deriveTokens(this._themeFile));
      ensureFontStylesheet(this._themeFile.fontCssUrl);
      return;
    }
    const theme: IReadonlyTheme | undefined = this._siteTheme;
    if (!theme) {
      return;
    }
    const p = theme.palette || {};
    const s = theme.semanticColors || {};
    const set = (name: string, value?: string): void => {
      if (value) {
        this.domElement.style.setProperty(`--qms-theme-${name}`, value);
      }
    };
    set('primary', p.themePrimary);
    set('primary-strong', p.themeDarker || p.themeDark);
    set('primary-soft', p.themeLighter);
    set('primary-faint', p.themeLighterAlt);
    set('text', s.bodyText);
    set('muted', s.bodySubtext);
    if (theme.isInverted) {
      set('ink', s.bodyText);
      set('surface', s.bodyBackground);
      set('surface-alt', p.neutralLighter);
      set('border', p.neutralQuaternaryAlt || p.neutralLight);
    } else {
      set('surface', '#ffffff');
      set('surface-alt', '#f6f8fb');
      set('border', '#e3e8ef');
    }
  }
}
