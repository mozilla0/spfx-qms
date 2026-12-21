import * as React from 'react';
import { Version } from '@microsoft/sp-core-library';
import { IPropertyPaneConfiguration, PropertyPaneTextField } from '@microsoft/sp-property-pane';
import { IQmsBaseWebPartProps, QmsBaseWebPart } from '../../common/QmsBaseWebPart';
import { defaultProcessPageUrl } from '../../common/links';
import { Reports } from './components/Reports';
import { t } from '../../common/i18n';
import * as strings from 'QmsStrings';

export interface IQmsReportsWebPartProps extends IQmsBaseWebPartProps {
  processPageUrl?: string;
}

export default class QmsReportsWebPart extends QmsBaseWebPart<IQmsReportsWebPartProps> {
  protected renderContent(): React.ReactElement {
    return (
      <Reports
        service={this.service}
        title={this.properties.title}
        processPageUrl={this.properties.processPageUrl || defaultProcessPageUrl(this.service.webAbsoluteUrl)}
        initialTab={this.getQueryParam('report')}
      />
    );
  }

  protected get dataVersion(): Version {
    return Version.parse('1.0');
  }

  protected getPropertyPaneConfiguration(): IPropertyPaneConfiguration {
    return {
      pages: [{
        header: { description: t('Berichte für Audit und Management-Review: Normabdeckung, Management-Review, Audit, RACI-Matrix.') },
        groups: [
          { groupName: strings.PropGroupDisplay, groupFields: [PropertyPaneTextField('title', { label: strings.PropTitle })] },
          {
            groupName: strings.PropGroupData,
            groupFields: [
              this.siteUrlField(), this.framelessField(),
              PropertyPaneTextField('processPageUrl', { label: strings.PropProcessPageUrl, placeholder: defaultProcessPageUrl(this.service.currentWebUrl) })
            ]
          }
        ]
      }]
    };
  }
}
