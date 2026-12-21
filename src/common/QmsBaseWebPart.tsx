import * as React from 'react';
import { createRoot, Root } from 'react-dom/client';
import { BaseClientSideWebPart } from '@microsoft/sp-webpart-base';
import { IReadonlyTheme, ThemeChangedEventArgs, ThemeProvider } from '@microsoft/sp-component-base';
import { DisplayMode } from '@microsoft/sp-core-library';
import { IPropertyPaneField, PropertyPaneTextField, PropertyPaneToggle } from '@microsoft/sp-property-pane';
import { QmsService } from './QmsService';
import styles from './ui/Qms.module.scss';
import { applyTokens, clearTokens, deriveTokens, ensureFontStylesheet, IQmsThemeFile, isDarkColor } from './theme';
import { setQmsLanguage } from './i18n';
import { IQmsSetupInfo } from './QmsService';
import { SetupNotice, setupOutdated } from './ui/SetupNotice';
import * as strings from 'QmsStrings';

export interface IQmsBaseWebPartProps {
  /** Optional: absolute URL der QMS-Site, falls der Webpart auf einer anderen Site liegt. */
  siteUrl?: string;
  title?: string;
  /** Ohne Kartenrahmen: Webpart sitzt direkt auf dem Seitenabschnitt. */
  frameless?: boolean;
}

/** Gemeinsame Basis aller QMS-Webparts: React-Root, Theme-Tokens, Datenservice, Query-String. */
export abstract class QmsBaseWebPart<P extends IQmsBaseWebPartProps> extends BaseClientSideWebPart<P> {
  protected service!: QmsService;
  private _root: Root | undefined;
  private _themeProvider: ThemeProvider | undefined;
  private _siteTheme: IReadonlyTheme | undefined;
  private _themeFile: IQmsThemeFile | undefined;
  private _unsubscribeTheme: (() => void) | undefined;
  private _dark: boolean = false;
  private _setupInfo: IQmsSetupInfo | undefined;
  private _setupChecked: boolean = false;
  /** Hinweis «Einrichtung aktualisieren» im Bearbeitungsmodus (die Einrichtung zeigt ihn selbst). */
  protected get showSetupNotice(): boolean {
    return true;
  }

  protected abstract renderContent(): React.ReactElement;

  protected async onInit(): Promise<void> {
    await super.onInit();
    setQmsLanguage(this.context.pageContext.cultureInfo.currentUICultureName);
    QmsService.packageVersion = this.manifest.version;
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
    // Einrichtungsstand prüfen (nur für den Hinweis im Bearbeitungsmodus, blockiert nicht)
    this.service.getSetupInfo().then(info => {
      this._setupInfo = info;
      this._setupChecked = true;
      if (this._root && this.isEditMode) { this.render(); }
    }).catch(() => undefined);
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
    const classes: string[] = [styles.root];
    if (this._dark) {
      classes.push(styles.dark);
    }
    if (this.properties.frameless) {
      classes.push(styles.frameless);
    }
    const notice: boolean = this.isEditMode && this.showSetupNotice && this._setupChecked && setupOutdated(this._setupInfo);
    this._root.render(<div className={classes.join(' ')}>{notice && <SetupNotice info={this._setupInfo} />}{this.renderContent()}</div>);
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

  /** Schalter «Ohne Kartenrahmen» für den Eigenschaftenbereich. */
  protected framelessField(): IPropertyPaneField<unknown> {
    return PropertyPaneToggle('frameless', {
      label: strings.PropFrameless,
      onText: strings.PropFramelessOn,
      offText: strings.PropFramelessOff
    });
  }

  /** Hat die Site bzw. der Seitenabschnitt einen dunklen Hintergrund? */
  private _siteIsDark(): boolean {
    const theme: IReadonlyTheme | undefined = this._siteTheme;
    if (!theme) {
      return false;
    }
    return !!theme.isInverted || isDarkColor(theme.semanticColors?.bodyBackground);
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
    const siteDark: boolean = this._siteIsDark();
    if (this._themeFile) {
      // Eigenes Farbschema hat Vorrang vor dem Site-Theme.
      const mode: string = this._themeFile.mode || 'auto';
      this._dark = mode === 'dark' || (mode === 'auto' && siteDark);
      applyTokens(this.domElement, deriveTokens(this._themeFile, this._dark));
      ensureFontStylesheet(this._themeFile.fontCssUrl);
      return;
    }
    this._dark = siteDark;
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
    if (siteDark) {
      set('heading', s.bodyText);
      set('ink', s.bodyStandoutBackground || p.neutralLighter);
      set('surface', s.bodyBackground);
      set('surface-alt', p.neutralLighter);
      set('border', p.neutralQuaternaryAlt || p.neutralLight);
      set('selected', p.themePrimary);
      set('on-selected', s.bodyBackground);
    } else {
      set('surface', '#ffffff');
      set('surface-alt', '#f6f8fb');
      set('border', '#e3e8ef');
    }
  }
}
