import React from 'react';
import { Plus, X } from 'lucide-react';
import { Contact, localized } from 'mailspring-exports';
import { ContactProfilePhoto } from 'mailspring-component-kit';
import { ContactBase } from './ContactInfoMapping';
import { YYMMDDInput } from './YYMMDDInput';
import { TypeaheadFreeInput } from './TypeaheadFreeInput';

const BaseTypes = ['Home', 'Work', 'Other'];
const PhoneTypes = [
  'Home',
  'Work',
  'Other',
  'Mobile',
  'Main',
  'Home Fax',
  'Work Fax',
  'Google Voice',
  'Pager',
];
const WebTypes = ['Profile', 'Blog', 'Home Page', 'Work'];
const RelationTypes = [
  'Spouse',
  'Child',
  'Mother',
  'Father',
  'Parent',
  'Brother',
  'Sister',
  'Friend',
  'Relative',
  'Manager',
  'Assistant',
  'Reference',
  'Partner',
  'Domestic Partner',
];

const EMPTY_ADDRESS: ContactBase['addresses'][0] = {
  type: '',
  formattedValue: '',
  city: '',
  country: '',
  postalCode: '',
  region: '',
  streetAddress: '',
  extendedAddress: '',
};

export type ContactEditError = { field: 'name' | 'email'; message: string; value?: string };

// Rows the form leaves blank are not saved (see ContactDetail). A list that ends up empty takes
// the contact's original value when it had none, so saving doesn't count it as a change.
export function withoutEmptyRows(data: ContactBase, original: ContactBase): ContactBase {
  const filled = (s?: string) => !!(s && s.trim());
  const keep = <K extends keyof ContactBase>(key: K, ok: (item: any) => boolean) => {
    const rows = ((data[key] || []) as any[]).filter(ok);
    return (rows.length || original[key] ? rows : original[key]) as ContactBase[K];
  };
  return {
    ...data,
    emailAddresses: keep('emailAddresses', (e) => filled(e.value)),
    phoneNumbers: keep('phoneNumbers', (p) => filled(p.value)),
    urls: keep('urls', (u) => filled(u.value)),
    nicknames: keep('nicknames', (n) => filled(n.value)),
    relations: data.relations && keep('relations', (r) => filled(r.person)),
    addresses: keep('addresses', (a) =>
      [a.streetAddress, a.extendedAddress, a.city, a.region, a.postalCode, a.country].some(filled)
    ),
    birthdays: keep('birthdays', (b) => !!(b.date && (b.date.month || b.date.day))),
  };
}

const Field = ({
  label,
  wide,
  ...input
}: { label: string; wide?: boolean } & React.InputHTMLAttributes<HTMLInputElement>) => (
  <label className={`contact-edit-field ${wide ? 'wide' : ''}`}>
    <span>{label}</span>
    <input type="text" {...input} />
  </label>
);

// A list of values (emails, phones…): one row each with a remove button and "Add…" under them.
// `always` keeps one blank row in view when the list is empty.
function Rows<T>({
  items,
  template,
  always,
  addLabel,
  onChange,
  children,
}: {
  items: T[];
  template: T;
  always?: boolean;
  addLabel: string;
  onChange: (items: T[]) => void;
  children: (item: T, onChange: (changes: Partial<T>) => void, idx: number) => React.ReactNode;
}) {
  const shown = items.length ? items : always ? [template] : [];
  return (
    <>
      {shown.map((item, idx) => (
        <div className="contact-edit-row" key={idx}>
          {children(
            item,
            (changes) =>
              onChange([...shown.slice(0, idx), { ...item, ...changes }, ...shown.slice(idx + 1)]),
            idx
          )}
          <button
            type="button"
            className="contact-edit-remove"
            aria-label={localized('Remove')}
            title={localized('Remove')}
            disabled={!items.length}
            onClick={() => onChange(shown.filter((_, i) => i !== idx))}
          >
            <X size={14} strokeWidth={1.6} aria-hidden="true" />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="contact-link contact-edit-add"
        onClick={() => onChange([...shown, { ...template }])}
      >
        <Plus size={13} strokeWidth={1.6} aria-hidden="true" />
        {addLabel}
      </button>
    </>
  );
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <fieldset className="contact-edit-section">
    <legend>{title}</legend>
    {children}
  </fieldset>
);

const TypeInput = ({
  suggestions,
  value,
  onChange,
}: {
  suggestions: string[];
  value: string;
  onChange: (value: string) => void;
}) => (
  <div className="contact-edit-type">
    <TypeaheadFreeInput
      aria-label={localized('Label')}
      placeholder={localized('Label')}
      suggestions={suggestions}
      value={value || ''}
      onChange={(e) => onChange(e.currentTarget.value)}
    />
  </div>
);

type Optional = 'addresses' | 'urls' | 'birthdays' | 'nicknames' | 'relations';

interface Props {
  data: ContactBase;
  contact: Contact;
  error?: ContactEditError;
  onChange: (changes: Partial<ContactBase>) => void;
}

// Nido: the contact form as the approved design (artifact «Nido · Contactos»): name, title and
// company up top; then a titled group per kind of value, each row with its label and a remove
// button and "Add…" under them. Email, phone and notes always show; the rest only when the
// contact has them or once added from the row of "+" buttons at the end.
export class ContactDetailEdit extends React.Component<Props> {
  _root = React.createRef<HTMLFormElement>();

  componentDidMount() {
    this._root.current?.querySelector('input')?.focus();
  }

  componentDidUpdate(prev: Props) {
    // After a failed save, the field at fault takes the focus.
    if (this.props.error && this.props.error !== prev.error) {
      this._root.current?.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus();
    }
  }

  render() {
    const { onChange, contact, data, error } = this.props;
    const has = (key: Optional) => !!(data[key] && (data[key] as unknown[]).length);
    const optional: { key: Optional; label: string; template: object }[] = [
      { key: 'addresses', label: localized('Address'), template: { ...EMPTY_ADDRESS } },
      { key: 'urls', label: localized('Website'), template: { value: '', type: '' } },
      {
        key: 'birthdays',
        label: localized('Birthday'),
        template: { date: { year: null, month: null, day: null } },
      },
      { key: 'nicknames', label: localized('Nickname'), template: { value: '' } },
    ];
    // Only Google People contacts carry relations.
    if (data.relations !== undefined) {
      optional.push({
        key: 'relations',
        label: localized('Relation'),
        template: { person: '', type: '' },
      });
    }
    const nameError = error && error.field === 'name' ? error : undefined;
    const emailError = error && error.field === 'email' ? error : undefined;

    return (
      <form
        ref={this._root}
        className="contact-edit-form"
        noValidate
        onSubmit={(e) => e.preventDefault()}
      >
        <div className={`contact-edit-head ${data.photoURL ? 'with-photo' : ''}`}>
          {data.photoURL && (
            <ContactProfilePhoto contact={contact} loading={false} avatar={data.photoURL} />
          )}
          <div className="contact-edit-grid">
            <Field
              label={localized('First Name')}
              value={data.name.givenName || ''}
              aria-invalid={!!nameError}
              aria-describedby={nameError ? 'contact-edit-name-error' : undefined}
              onChange={(e) =>
                onChange({ name: { ...data.name, givenName: e.currentTarget.value } })
              }
            />
            <Field
              label={localized('Last Name')}
              value={data.name.familyName || ''}
              onChange={(e) =>
                onChange({ name: { ...data.name, familyName: e.currentTarget.value } })
              }
            />
            {nameError && (
              <p id="contact-edit-name-error" className="contact-edit-error" role="alert">
                {nameError.message}
              </p>
            )}
            <Field
              label={localized('Title')}
              value={data.title || ''}
              onChange={(e) => onChange({ title: e.currentTarget.value })}
            />
            <Field
              label={localized('Company')}
              value={data.company || ''}
              onChange={(e) => onChange({ company: e.currentTarget.value })}
            />
          </div>
        </div>

        <Section title={localized('Email')}>
          <Rows
            items={data.emailAddresses || []}
            template={{ value: '', type: '' }}
            always
            addLabel={localized('Add email')}
            onChange={(items) => onChange({ emailAddresses: items })}
          >
            {(item, change) => {
              const invalid = !!emailError && item.value.trim() === emailError.value;
              return (
                <>
                  <div className="contact-edit-value">
                    <input
                      type="email"
                      aria-label={localized('Email')}
                      placeholder="nombre@dominio.com"
                      value={item.value}
                      aria-invalid={invalid}
                      aria-describedby={invalid ? 'contact-edit-email-error' : undefined}
                      onChange={(e) => change({ value: e.currentTarget.value })}
                    />
                    {invalid && (
                      <p id="contact-edit-email-error" className="contact-edit-error" role="alert">
                        {emailError.message}
                      </p>
                    )}
                  </div>
                  <TypeInput
                    suggestions={BaseTypes}
                    value={item.type}
                    onChange={(type) => change({ type })}
                  />
                </>
              );
            }}
          </Rows>
        </Section>

        <Section title={localized('Phone')}>
          <Rows
            items={data.phoneNumbers || []}
            template={{ value: '', type: '' }}
            always
            addLabel={localized('Add phone')}
            onChange={(items) => onChange({ phoneNumbers: items })}
          >
            {(item, change) => (
              <>
                <div className="contact-edit-value">
                  <input
                    type="tel"
                    aria-label={localized('Phone')}
                    placeholder="+34 600 000 000"
                    value={item.value}
                    onChange={(e) => change({ value: e.currentTarget.value })}
                  />
                </div>
                <TypeInput
                  suggestions={PhoneTypes}
                  value={item.type}
                  onChange={(type) => change({ type })}
                />
              </>
            )}
          </Rows>
        </Section>

        {has('addresses') && (
          <Section title={localized('Address')}>
            <Rows
              items={data.addresses}
              template={{ ...EMPTY_ADDRESS }}
              addLabel={localized('Add address')}
              onChange={(items) => onChange({ addresses: items })}
            >
              {(item, change) => (
                <div className="contact-edit-address">
                  <Field
                    wide
                    label={localized('Street Address')}
                    value={item.streetAddress}
                    onChange={(e) => change({ streetAddress: e.currentTarget.value })}
                  />
                  <Field
                    wide
                    label={localized('Street Address line 2')}
                    value={item.extendedAddress}
                    onChange={(e) => change({ extendedAddress: e.currentTarget.value })}
                  />
                  <Field
                    label={localized('City')}
                    value={item.city}
                    onChange={(e) => change({ city: e.currentTarget.value })}
                  />
                  <Field
                    label={localized('Postal Code')}
                    value={item.postalCode}
                    onChange={(e) => change({ postalCode: e.currentTarget.value })}
                  />
                  <Field
                    label={localized('Region')}
                    value={item.region}
                    onChange={(e) => change({ region: e.currentTarget.value })}
                  />
                  <Field
                    label={localized('Country')}
                    value={item.country}
                    onChange={(e) => change({ country: e.currentTarget.value })}
                  />
                  <div className="contact-edit-field contact-edit-address-type">
                    <span>{localized('Label')}</span>
                    <TypeInput
                      suggestions={BaseTypes}
                      value={item.type}
                      onChange={(type) => change({ type })}
                    />
                  </div>
                </div>
              )}
            </Rows>
          </Section>
        )}

        {has('urls') && (
          <Section title={localized('Website')}>
            <Rows
              items={data.urls}
              template={{ value: '', type: '' }}
              addLabel={localized('Add website')}
              onChange={(items) => onChange({ urls: items })}
            >
              {(item, change) => (
                <>
                  <div className="contact-edit-value">
                    <input
                      type="url"
                      aria-label={localized('Website')}
                      placeholder="https://"
                      value={item.value}
                      onChange={(e) => change({ value: e.currentTarget.value })}
                    />
                  </div>
                  <TypeInput
                    suggestions={WebTypes}
                    value={item.type}
                    onChange={(type) => change({ type })}
                  />
                </>
              )}
            </Rows>
          </Section>
        )}

        {has('birthdays') && (
          <Section title={localized('Birthday')}>
            <Rows
              items={data.birthdays}
              template={{ date: { year: null, month: null, day: null } }}
              addLabel={localized('Add birthday')}
              onChange={(items) => onChange({ birthdays: items })}
            >
              {(item, change) => (
                <div className="contact-edit-value">
                  <YYMMDDInput value={item.date} onChange={(date) => change({ date })} />
                </div>
              )}
            </Rows>
          </Section>
        )}

        {has('nicknames') && (
          <Section title={localized('Nickname')}>
            <Rows
              items={data.nicknames}
              template={{ value: '' }}
              addLabel={localized('Add nickname')}
              onChange={(items) => onChange({ nicknames: items })}
            >
              {(item, change) => (
                <div className="contact-edit-value">
                  <input
                    type="text"
                    aria-label={localized('Nickname')}
                    value={item.value}
                    onChange={(e) => change({ value: e.currentTarget.value })}
                  />
                </div>
              )}
            </Rows>
          </Section>
        )}

        {data.relations !== undefined && has('relations') && (
          <Section title={localized('Relation')}>
            <Rows
              items={data.relations}
              template={{ person: '', type: '' }}
              addLabel={localized('Add relation')}
              onChange={(items) => onChange({ relations: items })}
            >
              {(item, change) => (
                <>
                  <div className="contact-edit-value">
                    <input
                      type="text"
                      aria-label={localized('Relation')}
                      value={item.person}
                      onChange={(e) => change({ person: e.currentTarget.value })}
                    />
                  </div>
                  <TypeInput
                    suggestions={RelationTypes}
                    value={item.type}
                    onChange={(type) => change({ type })}
                  />
                </>
              )}
            </Rows>
          </Section>
        )}

        <Section title={localized('Notes')}>
          <textarea
            className="contact-notes-textarea"
            aria-label={localized('Notes')}
            value={data.notes || ''}
            onChange={(e) => onChange({ notes: e.currentTarget.value })}
            rows={4}
          />
        </Section>

        {optional.some(({ key }) => !has(key)) && (
          <div className="contact-edit-more">
            {optional
              .filter(({ key }) => !has(key))
              .map(({ key, label, template }) => (
                <button
                  type="button"
                  key={key}
                  className="contact-edit-chip"
                  onClick={() => onChange({ [key]: [template] })}
                >
                  <Plus size={13} strokeWidth={1.6} aria-hidden="true" />
                  {label}
                </button>
              ))}
          </div>
        )}
      </form>
    );
  }
}
