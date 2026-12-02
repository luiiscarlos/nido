import React from 'react';
import { ChevronDown } from 'lucide-react';
import { DatabaseStore, DateUtils, localized, SearchQueryParser, Thread } from 'mailspring-exports';
import { openThread, searchMailFrom } from './ContactActions';

const FIRST = 6;
const MORE = 10;

const queryFor = (emails: string[]) =>
  SearchQueryParser.parse(
    `(${emails.map((e) => `"${e.replace(/"/g, '')}"`).join(' OR ')}) NOT (in:trash OR in:spam)`
  );

interface Props {
  emails: string[];
  firstName: string;
}

interface State {
  threads: Thread[] | null;
  total: number;
  shown: number;
}

// Nido: the threads with this person, newest first, under their details. Rows as the mail list's
// (subject in bold while unread, snippet, date); a click opens the thread in Mail
// and "See all in Mail" searches their addresses there.
export class ContactConversations extends React.Component<Props, State> {
  state: State = { threads: null, total: 0, shown: FIRST };
  _mounted = false;

  componentDidMount() {
    this._mounted = true;
    this._load();
  }

  componentDidUpdate(prev: Props, prevState: State) {
    if (prev.emails.join() !== this.props.emails.join()) {
      this.setState({ threads: null, total: 0, shown: FIRST }, this._load);
    } else if (prevState.shown !== this.state.shown) {
      this._load();
    }
  }

  componentWillUnmount() {
    this._mounted = false;
  }

  _load = async () => {
    const { emails } = this.props;
    if (!emails.length) return;
    const [threads, total] = await Promise.all([
      DatabaseStore.findAll<Thread>(Thread)
        .structuredSearch(queryFor(emails))
        .order(Thread.attributes.lastMessageReceivedTimestamp.descending())
        .limit(this.state.shown)
        .background(),
      DatabaseStore.findAll<Thread>(Thread).structuredSearch(queryFor(emails)).count().background(),
    ]);
    // The parent rebuilds the array on every render; only a different contact drops the result.
    if (this._mounted && emails.join() === this.props.emails.join()) {
      this.setState({ threads, total: total as unknown as number });
    }
  };

  render() {
    const { emails, firstName } = this.props;
    const { threads, total, shown } = this.state;
    if (!threads) return null;

    return (
      <section className="contact-conversations">
        <h4>
          {localized('Conversations')}
          {total > 0 && <span className="contact-conversations-count">{total}</span>}
          {total > 0 && (
            <button type="button" className="contact-link" onClick={() => searchMailFrom(emails)}>
              {localized('See all in Mail')}
            </button>
          )}
        </h4>
        {total === 0 ? (
          <p className="contact-conversations-none">
            {localized('No emails with %@ yet.', firstName)}
          </p>
        ) : (
          threads.map((thread) => (
            <button
              type="button"
              key={thread.id}
              className={`contact-thread ${thread.unread ? 'unread' : ''}`}
              onClick={() => openThread(thread, emails)}
            >
              <span className="contact-thread-text">
                <span className="contact-thread-subject">
                  {thread.subject || localized('(No Subject)')}
                </span>
                {thread.snippet && (
                  <span className="contact-thread-snippet"> — {thread.snippet}</span>
                )}
              </span>
              <time>{DateUtils.shortTimeString(thread.lastMessageReceivedTimestamp)}</time>
            </button>
          ))
        )}
        {total > shown && (
          <button
            type="button"
            className="contact-link contact-conversations-more"
            onClick={() => this.setState({ shown: shown + MORE })}
          >
            <ChevronDown size={13} strokeWidth={1.6} aria-hidden="true" />
            {localized('Show %@ more', Math.min(MORE, total - shown))}
          </button>
        )}
      </section>
    );
  }
}
