import * as React from 'react';
import { Version } from '@microsoft/sp-core-library';
import { IPropertyPaneConfiguration, PropertyPaneSlider, PropertyPaneTextField } from '@microsoft/sp-property-pane';
import { IQmsBaseWebPartProps, QmsBaseWebPart } from '../../common/QmsBaseWebPart';
import { defaultProcessPageUrl } from '../../common/links';
import { MyTasks } from './components/MyTasks';
import * as strings from 'QmsStrings';

export interface IQmsTasksWebPartProps extends IQmsBaseWebPartProps {
  processPageUrl?: string;
  horizonDays: number;
}

export default class QmsTasksWebPart extends QmsBaseWebPart<IQmsTasksWebPartProps> {
  protected renderContent(): React.ReactElement {
    return (
      <MyTasks
        service={this.service}
        title={this.properties.title}
        processPageUrl={this.properties.processPageUrl || defaultProcessPageUrl(this.service.webAbsoluteUrl)}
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
        header: { description: strings.TasksPaneDescription },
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
              PropertyPaneTextField('processPageUrl', { label: strings.PropProcessPageUrl, placeholder: defaultProcessPageUrl(this.service.currentWebUrl) })
            ]
          }
        ]
      }]
    };
  }
}
