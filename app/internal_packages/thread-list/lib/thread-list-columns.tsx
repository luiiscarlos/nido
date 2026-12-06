import React from 'react';
import {
  ListTabular,
  RetinaImg,
  MailLabelSet,
  MailImportantIcon,
  InjectedComponent,
  InjectedComponentSet,
} from 'mailspring-component-kit';

import {
  localized,
  AccountStore,
  FocusedPerspectiveStore,
  Utils,
  DateUtils,
  Thread,
} from 'mailspring-exports';

import {
  ThreadArchiveQuickAction,
  ThreadMarkReadQuickAction,
  ThreadTrashQuickAction,
} from './thread-list-quick-actions';
import ThreadListParticipants from './thread-list-participants';
import PinMark from './pin-mark';
import SizeMark from './size-mark';
import ThreadListIcon, { ThreadListStar } from './thread-list-icon';
import { highlight } from './search-highlight';
import { ThreadWithMessagesMetadata } from './types';
import ThreadListStore from './thread-list-store';

// Get and format either last sent or last received timestamp depending on thread-list being viewed
const ThreadListTimestamp = function ({ thread }: { thread: Thread }) {
  const rawTimestamp = FocusedPerspectiveStore.current().isSent()
    ? thread.lastMessageSentTimestamp
    : thread.lastMessageReceivedTimestamp;
  const timestamp = rawTimestamp ? DateUtils.shortTimeString(rawTimestamp) : localized('No Date');
  const source = threadSource(thread);
  return (
    <span className="timestamp">
      {source && <span className="thread-source">{source}</span>}
      {timestamp}
    </span>
  );
};

// Where a thread lives, only in views that mix accounts: "Inbox - Work".
function threadSource(thread: Thread) {
  const perspective = FocusedPerspectiveStore.current();
  if (perspective.accountIds.length < 2) return null;
  const account = AccountStore.accountForId(thread.accountId);
  if (!account) return null;
  const mailbox = perspective.categories().find((c) => c.accountId === thread.accountId);
  return mailbox ? `${mailbox.displayName} - ${account.label}` : account.label;
}

ThreadListTimestamp.containerRequired = false;

const subject = function (subj: string) {
  if ((subj || '').trim().length === 0) {
    return <span className="no-subject">{localized('(No Subject)')}</span>;
  } else if (subj.split(/([\uD800-\uDBFF][\uDC00-\uDFFF])/g).length > 1) {
    const subjComponents = [];
    const subjParts = subj.split(/([\uD800-\uDBFF][\uDC00-\uDFFF])/g);
    for (let idx = 0; idx < subjParts.length; idx++) {
      const part = subjParts[idx];
      if (part.match(/([\uD800-\uDBFF][\uDC00-\uDFFF])/g)) {
        subjComponents.push(
          <span className="emoji" key={idx}>
            {part}
          </span>
        );
      } else {
        subjComponents.push(<span key={idx}>{part}</span>);
      }
    }
    return subjComponents;
  } else {
    return highlight(subj);
  }
};

const getSnippet = function (thread: ThreadWithMessagesMetadata) {
  const messages = thread.__messages || [];
  if (messages.length === 0) {
    return thread.snippet;
  }
  for (let ii = messages.length - 1; ii >= 0; ii--) {
    if (messages[ii].snippet) return messages[ii].snippet;
  }
  return null;
};

const c1 = new ListTabular.Column({
  name: '★',
  resolver: (thread: ThreadWithMessagesMetadata) => {
    return [
      <ThreadListIcon key="thread-list-icon" thread={thread} />,
      <ThreadListStar key="thread-list-star" thread={thread} />,
      <MailImportantIcon
        key="mail-important-icon"
        thread={thread}
        showIfAvailableForAnyAccount={true}
      />,
      <InjectedComponentSet
        key="injected-component-set"
        inline={true}
        containersRequired={false}
        matching={{ role: 'ThreadListIcon' }}
        className="thread-injected-icons"
        exposedProps={{ thread: thread }}
      />,
    ];
  },
});

const c2 = new ListTabular.Column({
  name: 'Participants',
  width: 200,
  resolver: (thread: ThreadWithMessagesMetadata) => {
    const hasDraft = (thread.__messages || []).find((m) => m.draft);
    if (hasDraft) {
      return (
        <div style={{ display: 'flex' }}>
          <ThreadListParticipants thread={thread} />
          <RetinaImg
            name="icon-draft-pencil.png"
            className="draft-icon"
            mode={RetinaImg.Mode.ContentPreserve}
          />
        </div>
      );
    } else {
      return <ThreadListParticipants thread={thread} />;
    }
  },
});

const c3 = new ListTabular.Column({
  name: 'Message',
  flex: 4,
  resolver: (thread: ThreadWithMessagesMetadata) => {
    let attachment: JSX.Element = null;
    const messages = thread.__messages || [];

    const hasAttachments =
      thread.attachmentCount > 0 && messages.find((m) => Utils.showIconForAttachments(m.files));
    if (hasAttachments) {
      attachment = <div className="thread-icon thread-icon-attachment" />;
    }

    return (
      <span className="details">
        <MailLabelSet thread={thread} />
        <span className="subject" dir="auto">
          {subject(thread.subject)}
        </span>
        <span className="snippet" dir="auto">
          {getSnippet(thread)}
        </span>
        {attachment}
      </span>
    );
  },
});

const c4 = new ListTabular.Column({
  name: 'Date',
  resolver: (thread: ThreadWithMessagesMetadata) => {
    return (
      <InjectedComponent
        className="thread-injected-timestamp"
        fallback={ThreadListTimestamp}
        exposedProps={{ thread: thread }}
        matching={{ role: 'ThreadListTimestamp' }}
      />
    );
  },
});

const c5 = new ListTabular.Column({
  name: 'HoverActions',
  resolver: (thread: ThreadWithMessagesMetadata) => {
    return (
      <div className="inner">
        <InjectedComponentSet
          key="injected-component-set"
          inline={true}
          containersRequired={false}
          children={[
            <ThreadMarkReadQuickAction key="thread-mark-read-quick-action" thread={thread} />,
            <ThreadTrashQuickAction key="thread-trash-quick-action" thread={thread} />,
            <ThreadArchiveQuickAction key="thread-archive-quick-action" thread={thread} />,
          ]}
          matching={{ role: 'ThreadListQuickAction' }}
          className="thread-injected-quick-actions"
          exposedProps={{ thread: thread }}
        />
      </div>
    );
  },
});

const cNarrow = new ListTabular.Column({
  name: 'Item',
  flex: 1,
  resolver: (thread: ThreadWithMessagesMetadata) => {
    let pencil: JSX.Element = null;
    let attachment: JSX.Element = null;
    const messages = thread.__messages || [];

    const hasAttachments =
      thread.attachmentCount > 0 && messages.find((m) => Utils.showIconForAttachments(m.files));
    if (hasAttachments) {
      attachment = <div className="thread-icon thread-icon-attachment" />;
    }

    const hasDraft = messages.find((m) => m.draft);
    if (hasDraft) {
      pencil = (
        <RetinaImg
          name="icon-draft-pencil.png"
          className="draft-icon"
          mode={RetinaImg.Mode.ContentPreserve}
        />
      );
    }

    // TODO We are limiting the amount on injected icons in narrow mode to 1
    // until we revisit the UI to accommodate more icons
    return (
      <div style={{ display: 'flex', alignItems: 'flex-start' }}>
        <div className="icons-column">
          <ThreadListIcon thread={thread} />
          <ThreadListStar thread={thread} />
          <InjectedComponentSet
            inline={true}
            matchLimit={1}
            direction="column"
            containersRequired={false}
            key="injected-component-set"
            exposedProps={{ thread: thread }}
            matching={{ role: 'ThreadListIcon' }}
            className="thread-injected-icons"
          />
          <MailImportantIcon thread={thread} showIfAvailableForAnyAccount={true} />
        </div>
        <div className="thread-info-column">
          <div className="participants-wrapper">
            <ThreadListParticipants thread={thread} />
            {pencil}
            <span style={{ flex: 1 }} />
            {attachment}
            <PinMark threadId={thread.id} />
            <SizeMark thread={thread} />
            <InjectedComponent
              key="thread-injected-timestamp"
              className="thread-injected-timestamp"
              fallback={ThreadListTimestamp}
              exposedProps={{ thread: thread }}
              matching={{ role: 'ThreadListTimestamp' }}
            />
          </div>
          {/* Nido: subject on its own line, then up to two lines of snippet. */}
          <div className="snippet-and-labels">
            <div className="subject" dir="auto">
              {subject(thread.subject)}
            </div>
            <div className="snippet" dir="auto">
              {highlight(getSnippet(thread))}
            </div>
          </div>
        </div>
      </div>
    );
  },
});

// Nido: the row checkbox of selection mode. Its column is closed until the list's Select tool
// or a picked thread opens it (thread-list.less); Shift extends from the last picked row.
const cSelect = new ListTabular.Column({
  name: 'Select',
  resolver: (thread: Thread) => {
    const selection = ThreadListStore.dataSource()?.selection;
    const checked = !!selection && selection.ids().includes(thread.id);
    return (
      <div
        className="checkmark"
        role="checkbox"
        aria-checked={checked}
        aria-label={localized('Select')}
        onClick={(event) => {
          event.stopPropagation();
          if (!selection) return;
          if (event.shiftKey) selection.expandTo(thread);
          else selection.toggle(thread);
        }}
      >
        <div className="inner" />
      </div>
    );
  },
});

// Nido always uses the narrow layout, so it keeps the hover actions of the wide one.
export const Narrow = [cSelect, cNarrow, c5];
export const Wide = [c1, c2, c3, c4, c5];
