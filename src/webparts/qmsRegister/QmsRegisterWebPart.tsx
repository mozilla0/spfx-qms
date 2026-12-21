import * as React from 'react';
import { Version } from '@microsoft/sp-core-library';
import { IPropertyPaneConfiguration, IPropertyPaneDropdownOption, PropertyPaneDropdown, PropertyPaneTextField } from '@microsoft/sp-property-pane';
import { IQmsBaseWebPartProps, QmsBaseWebPart } from '../../common/QmsBaseWebPart';
import { QMS_REGISTERS } from '../../common/registers';
import { ACK_REGISTER, RegisterView } from './components/RegisterView';
import * as strings from 'QmsStrings';

export interface IQmsRegisterWebPartProps extends IQmsBaseWebPartProps {
  register: string;
}

export default class QmsRegisterWebPart extends QmsBaseWebPart<IQmsRegisterWebPartProps> {
  protected renderContent(): React.ReactElement {
    return (
      <RegisterView
        service={this.service}
        title={this.properties.title}
        register={this.properties.register || 'all'}
        initialRegister={this.getQueryParam('register')}
        initialFilter={this.getQueryParam('filter')}
        isEditMode={this.isEditMode}
      />
    );
  }

  protected get dataVersion(): Version {
    return Version.parse('1.0');
  }

  protected getPropertyPaneConfiguration(): IPropertyPaneConfiguration {
    const options: IPropertyPaneDropdownOption[] = [{ key: 'all', text: strings.RegisterAllTabs }]
      .concat(QMS_REGISTERS.map(r => ({ key: r.key, text: r.title })))
      .concat([{ key: ACK_REGISTER, text: strings.AckReportTitle }]);
    return {
      pages: [{
        header: { description: strings.RegisterPaneDescription },
        groups: [
          {
            groupName: strings.PropGroupDisplay,
            groupFields: [
              PropertyPaneTextField('title', { label: strings.PropTitle }),
              PropertyPaneDropdown('register', { label: strings.PropRegister, options, selectedKey: this.properties.register || 'all' })
            ]
          },
          { groupName: strings.PropGroupData, groupFields: [this.siteUrlField(), this.framelessField()] }
        ]
      }]
    };
  }
}
