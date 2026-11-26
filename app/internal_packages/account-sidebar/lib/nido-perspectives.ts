import {
  AccountStore,
  DatabaseStore,
  MailboxPerspective,
  MutableQuerySubscription,
  SearchQueryParser,
  Thread,
  localized,
} from 'mailspring-exports';
import type ModelQuery from '../../../src/flux/models/query';

type Refine = (query: ModelQuery<Thread[]>) => ModelQuery<Thread[]>;

// Nido: the cross-account mailboxes Mailspring has no folder for (To or CC, Attachments,
// Today). Each is a thread query over every folder except Trash and Spam (`inAllMail`),
// like Starred. They are not restored after a restart (MailboxPerspective.fromJSON falls
// back to the Inbox).
class NidoQueryPerspective extends MailboxPerspective {
  refine: Refine;

  constructor(accountIds: string[], name: string, iconName: string, refine: Refine) {
    super(accountIds);
    this.name = name;
    this.iconName = iconName;
    this.refine = refine;
  }

  threads() {
    let query = DatabaseStore.findAll<Thread>(Thread)
      .where([Thread.attributes.inAllMail.equal(true)])
      .limit(0);
    // An "accountId IN (…)" clause over every account forces a full table scan.
    if (this.accountIds.length < AccountStore.accounts().length) {
      query = query.where(Thread.attributes.accountId.in(this.accountIds));
    }
    return new MutableQuerySubscription<Thread>(this.refine(query), {
      emitResultSet: true,
      updateOnSeparateThread: true,
    });
  }

  canReceiveThreadsFromAccountIds() {
    return false;
  }
}

// shortcut: matches the account's main address only (the search index's `to_` column covers
// To and Cc); aliases would need each account's alias list.
export const forToOrCc = (accountIds: string[]) =>
  new NidoQueryPerspective(accountIds, localized('To or CC'), 'nido-to-or-cc.png', (query) => {
    const emails = accountIds
      .map((id) => AccountStore.accountForId(id))
      .filter(Boolean)
      .map((a) => `to:"${a.emailAddress}"`);
    return query.structuredSearch(SearchQueryParser.parse(emails.join(' OR ')));
  });

export const forAttachments = (accountIds: string[]) =>
  new NidoQueryPerspective(accountIds, localized('Attachments'), 'nido-attachments.png', (query) =>
    query.structuredSearch(SearchQueryParser.parse('has:attachment'))
  );

export const forToday = (accountIds: string[]) => {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  return new NidoQueryPerspective(accountIds, localized('Today'), 'nido-today.png', (query) =>
    query.where(Thread.attributes.lastMessageReceivedTimestamp.greaterThan(startOfDay))
  );
};
