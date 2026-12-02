import React from 'react';
import { localized, Actions, Message, Utils } from 'mailspring-exports';
import { NidoMenu, RetinaImg } from 'mailspring-component-kit';
import TemplateStore from './template-store';

class TemplatePicker extends React.Component<{
  headerMessageId: string;
  draft: Message;
}> {
  static displayName = 'TemplatePicker';

  // Nido: the templates in the app menu (NidoMenu) with its search field; saving the draft as a
  // template and managing them close the list, and stay there while searching.
  _onClickButton = () => {
    const { headerMessageId } = this.props;
    const templates = TemplateStore.items().map((template) => ({
      label: template.name,
      click: () => Actions.insertTemplateId({ templateId: template.id, headerMessageId }),
    }));
    const actions = [
      {
        label: localized('Save Draft as Template...'),
        click: () => Actions.createTemplate({ headerMessageId }),
      },
      { label: localized('Manage Templates...'), click: () => Actions.showTemplates() },
    ];
    const separator = { type: 'separator' as const };
    // The search keeps the rows that match; this adds back the actions it filtered out.
    const extra = (query: string) => {
      const re = Utils.wordSearchRegExp(query);
      const missing = actions.filter((a) => !re.test(a.label));
      const above = [...templates, ...actions].some((i) => re.test(i.label));
      return missing.length && above ? [separator, ...missing] : missing;
    };
    NidoMenu.buildFromTemplate([...templates, separator, ...actions]).popup({
      search: { placeholder: localized('Search'), extra },
      maxHeight: 360,
    });
  };

  render() {
    if (this.props.draft.plaintext) {
      return <span />;
    }
    return (
      <button
        tabIndex={-1}
        className="btn btn-toolbar btn-templates narrow pull-right"
        onClick={this._onClickButton}
        title={localized('Quick Reply')}
        aria-label={localized('Quick Reply')}
      >
        <RetinaImg
          url="mailspring://composer-templates/assets/icon-composer-templates@2x.png"
          mode={RetinaImg.Mode.ContentIsMask}
          aria-hidden="true"
        />
        &nbsp;
        <RetinaImg
          name="icon-composer-dropdown.png"
          mode={RetinaImg.Mode.ContentIsMask}
          aria-hidden="true"
        />
      </button>
    );
  }
}

export default TemplatePicker;
