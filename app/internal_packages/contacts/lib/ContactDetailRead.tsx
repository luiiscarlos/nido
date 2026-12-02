import React from 'react';
import { clipboard } from 'electron';
import {
  AlignLeft,
  Cake,
  Check,
  Copy,
  Eye,
  Link,
  Mail,
  MapPin,
  Phone,
  Quote,
  Users,
} from 'lucide-react';
import { Account, Contact, AccountStore, ContactGroup, localized } from 'mailspring-exports';
import { ContactProfilePhoto } from 'mailspring-component-kit';
import { Store } from './Store';
import { ContactBase, ContactInteractorMetadata } from './ContactInfoMapping';
import { ContactConversations } from './ContactConversations';

// Nido: the contact as the reader shows a thread: name and company as the subject (seam under
// it), then one row per value with its icon and type, like the event details, and the threads
// with this person. Hovering a value offers to copy it.

const birthdayText = ({ date }: ContactBase['birthdays'][0]) => {
  if (!date) return '';
  return date.year
    ? new Date(date.year, date.month - 1, date.day).toLocaleDateString()
    : new Date(new Date().getFullYear(), date.month - 1, date.day).toLocaleDateString(undefined, {
        month: 'long',
        day: 'numeric',
      });
};

const Field = ({
  icon: Icon,
  value,
  type,
  href,
  copy,
  multiline,
}: {
  icon: typeof Mail;
  value: string;
  type?: string;
  href?: string;
  copy?: boolean;
  multiline?: boolean;
}) => {
  const [copied, setCopied] = React.useState(false);
  React.useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <div className="contact-field">
      <Icon size={16} strokeWidth={1.6} aria-hidden="true" />
      <div className={`contact-field-value ${multiline ? 'multiline' : ''}`}>
        {href ? <a href={href}>{value}</a> : value}
        {type && <small>{type}</small>}
      </div>
      {copy ? (
        <button
          type="button"
          className={`btn btn-toolbar contact-field-copy ${copied ? 'copied' : ''}`}
          aria-label={`${localized('Copy')} ${value}`}
          title={copied ? localized('Copied') : localized('Copy')}
          onClick={() => {
            clipboard.writeText(value);
            setCopied(true);
          }}
        >
          {copied ? (
            <Check size={14} strokeWidth={1.6} aria-hidden="true" />
          ) : (
            <Copy size={14} strokeWidth={1.6} aria-hidden="true" />
          )}
        </button>
      ) : (
        <span />
      )}
    </div>
  );
};

export const ContactDetailRead = ({
  data,
  groups,
  contact,
  metadata,
}: {
  data: ContactBase;
  groups: ContactGroup[];
  contact: Contact;
  metadata: ContactInteractorMetadata;
}) => {
  const account: Account = AccountStore.accountForId(contact.accountId);
  const subtitle = [data.title, data.company].filter(Boolean).join(' · ');
  const emails = (data.emailAddresses || []).map((e) => e.value).filter(Boolean);
  const name = data.name.displayName || contact.email;

  return (
    <div className="contact-sheet">
      <header className="contact-hero">
        {/* Only a real photo: an avatar of initials repeats the name beside it. */}
        {data.photoURL && (
          <div className="contact-hero-photo">
            <ContactProfilePhoto contact={contact} loading={false} avatar={data.photoURL} />
          </div>
        )}
        <div className="contact-hero-text">
          <h3 dir="auto">{name}</h3>
          {subtitle && <p>{subtitle}</p>}
          {metadata.readonly && (
            <span className="contact-readonly">
              <Eye size={12} strokeWidth={1.6} aria-hidden="true" />
              {localized('Found in Mail · read only')}
            </span>
          )}
          {contact.contactGroups.length > 0 && (
            <div className="contact-groups">
              {contact.contactGroups.map((gid) => {
                const group = groups.find((g) => g.id === gid);
                const label = group ? group.name : gid;
                return (
                  <button
                    type="button"
                    key={gid}
                    className="contact-group"
                    onClick={() =>
                      Store.setPerspective({
                        label,
                        accountId: contact.accountId,
                        groupId: gid,
                        type: 'group',
                      })
                    }
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </header>

      <div className="contact-fields">
        {(data.nicknames || []).map((item, idx) => (
          <Field key={`n${idx}`} icon={Quote} value={item.value} />
        ))}
        {(data.emailAddresses || []).map((item, idx) => (
          <Field
            key={`e${idx}`}
            icon={Mail}
            value={item.value}
            type={item.type}
            href={`mailto:${item.value}`}
            copy
          />
        ))}
        {(data.phoneNumbers || []).map((item, idx) => (
          <Field
            key={`p${idx}`}
            icon={Phone}
            value={item.value}
            type={item.type}
            href={`tel:${item.value}`}
            copy
          />
        ))}
        {(data.addresses || []).map((item, idx) => (
          <Field
            key={`a${idx}`}
            icon={MapPin}
            value={item.formattedValue}
            type={item.type}
            href={`https://maps.google.com/?q=${encodeURIComponent(item.formattedValue)}`}
            copy
            multiline
          />
        ))}
        {(data.urls || []).map((item, idx) => (
          <Field
            key={`u${idx}`}
            icon={Link}
            value={item.value}
            type={item.type}
            href={item.value}
            copy
          />
        ))}
        {(data.birthdays || []).map((item, idx) => (
          <Field
            key={`b${idx}`}
            icon={Cake}
            value={birthdayText(item)}
            type={localized('Birthday')}
          />
        ))}
        {(data.relations || []).map((item, idx) => (
          <Field key={`r${idx}`} icon={Users} value={item.person} type={item.type} />
        ))}
        {data.notes && <Field icon={AlignLeft} value={data.notes} multiline />}
      </div>

      {emails.length > 0 && (
        <ContactConversations emails={emails} firstName={data.name.givenName || name} />
      )}

      <div className="contact-origin">
        {`${metadata.origin} · ${account ? account.label : localized('Unknown Account')}`}
      </div>
    </div>
  );
};
