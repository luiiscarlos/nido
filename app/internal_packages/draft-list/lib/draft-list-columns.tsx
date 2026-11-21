import React from 'react';
import { localized, Utils, Message } from 'mailspring-exports';
import { InjectedComponentSet, ListTabular } from 'mailspring-component-kit';

function snippet(html: string) {
  if (!(html && typeof html === 'string')) {
    return '';
  }
  try {
    return Utils.extractTextFromHtml(html, { maxLength: 400 }).substr(0, 200);
  } catch (err) {
    return '';
  }
}

function subject(subj: string) {
  if ((subj || '').trim().length === 0) {
    return <span className="no-subject">{localized('(No Subject)')}</span>;
  }
  return Utils.extractTextFromHtml(subj);
}

const ParticipantsColumn = new ListTabular.Column({
  name: 'Participants',
  width: 200,
  resolver: (draft: Message) => {
    const list = [...draft.to, ...draft.cc, ...draft.bcc];

    if (list.length > 0) {
      return (
        <div className="participants">
          <span>{list.map((p) => p.displayName()).join(', ')}</span>
        </div>
      );
    } else {
      return <div className="participants no-recipients">{localized('(No Recipients)')}</div>;
    }
  },
});

const ContentsColumn = new ListTabular.Column({
  name: 'Contents',
  flex: 4,
  resolver: (draft: Message) => {
    let attachments: JSX.Element[] | JSX.Element = [];
    if (draft.files && draft.files.length > 0) {
      attachments = <div className="thread-icon thread-icon-attachment" />;
    }
    return (
      <span className="details">
        <span className="subject">{subject(draft.subject)}</span>
        <span className="snippet">{snippet(draft.body)}</span>
        {attachments}
      </span>
    );
  },
});

const StatusColumn = new ListTabular.Column({
  name: 'State',
  resolver: (draft: Message) => {
    return (
      <InjectedComponentSet
        inline={true}
        containersRequired={false}
        matching={{ role: 'DraftList:DraftStatus' }}
        className="draft-list-injected-state"
        exposedProps={{ draft }}
      />
    );
  },
});

// Nido: the same two-line row as the mail list (thread-list-columns.tsx): recipients and time on
// the first line, "subject — snippet" on the second.
const NarrowColumn = new ListTabular.Column({
  name: 'Item',
  flex: 1,
  resolver: (draft: Message) => {
    const list = [...draft.to, ...draft.cc, ...draft.bcc];
    const hasFiles = draft.files && draft.files.length > 0;
    return (
      <div className="thread-info-column draft-info-column">
        <div className="participants-wrapper">
          <div className="participants">
            {list.length > 0 ? (
              <span>{list.map((p) => p.displayName()).join(', ')}</span>
            ) : (
              <span className="no-recipients">{localized('(No Recipients)')}</span>
            )}
          </div>
          <span style={{ flex: 1 }} />
          {hasFiles && <div className="thread-icon thread-icon-attachment" />}
          <InjectedComponentSet
            inline={true}
            containersRequired={false}
            matching={{ role: 'DraftList:DraftStatus' }}
            className="draft-list-injected-state"
            exposedProps={{ draft }}
          />
        </div>
        <div className="snippet-and-labels">
          <div className="subject" dir="auto">
            {subject(draft.subject)}
          </div>
          <div className="snippet" dir="auto">
            — {snippet(draft.body)}&nbsp;
          </div>
        </div>
      </div>
    );
  },
});

export const Narrow = [NarrowColumn];
export const Wide = [ParticipantsColumn, ContentsColumn, StatusColumn];
