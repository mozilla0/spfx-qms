import * as React from 'react';
import { Version } from '@microsoft/sp-core-library';
import { IPropertyPaneConfiguration, PropertyPaneSlider, PropertyPaneTextField } from '@microsoft/sp-property-pane';
import { IQmsBaseWebPartProps, QmsBaseWebPart } from '../../common/QmsBaseWebPart';
import { defaultProcessPageUrl, defaultRegisterPageUrl } from '../../common/links';
import { Cockpit } from './components/Cockpit';
import * as strings from 'QmsStrings';

export interface IQmsCockpitWebPartProps extends IQmsBaseWebPartProps {
  registerPageUrl?: string;
  processPageUrl?: string;
  horizonDays: number;
}

export default class QmsCockpitWebPart extends QmsBaseWebPart<IQmsCockpitWebPartProps> {
  protected renderContent(): React.ReactElement {
    return (
      <Cockpit
        service={this.service}
        title={this.properties.title}
        processPageUrl={this.properties.processPageUrl || defaultProcessPageUrl(this.service.webAbsoluteUrl)}
        registerPageUrl={this.properties.registerPageUrl || defaultRegisterPageUrl(this.service.webAbsoluteUrl)}
        horizonDays={this.properties.horizonDays || 30}
      />
    );
  }

  protected get dataVersion(): Version {
    return Version.parse('1.0');
  }

  protected getPropertyPaneConfiguration(): IPropertyPaneConfiguration {
    return {
      pages: [{
        header: { description: strings.CockpitPaneDescription },
        groups: [
          {
            groupName: strings.PropGroupDisplay,
            groupFields: [
              PropertyPaneTextField('title', { label: strings.PropTitle }),
              PropertyPaneSlider('horizonDays', { label: strings.PropHorizon, min: 7, max: 90, step: 1, value: this.properties.horizonDays || 30 })
            ]
          },
          {
            groupName: strings.PropGroupData,
            groupFields: [
              this.siteUrlField(), this.framelessField(),
              PropertyPaneTextField('registerPageUrl', { label: strings.PropRegisterPageUrl, placeholder: defaultRegisterPageUrl(this.service.currentWebUrl) }),
              PropertyPaneTextField('processPageUrl', { label: strings.PropProcessPageUrl, placeholder: defaultProcessPageUrl(this.service.currentWebUrl) })
            ]
          }
        ]
      }]
    };
  }
}
