import { fireEvent } from '@testing-library/react';
import { DateUtils } from 'mailspring-exports';
import { popupDateMenu, NidoMenu } from 'mailspring-component-kit';

const rows = () => Array.from(document.querySelectorAll('.nido-menu [role=menuitem]'));
const field = () => document.querySelector('.nido-menu .nido-menu-search') as HTMLInputElement;

describe('popupDateMenu', function popupDateMenuSpec() {
  beforeEach(() => {
    spyOn(DateUtils, 'format').andReturn('formatted');
  });

  afterEach(() => {
    new NidoMenu().closePopup();
  });

  it('shows the title, the date field and each option with its date', () => {
    popupDateMenu({
      title: 'My title',
      dateOptions: { 'Option 1': () => new Date(), 'Option 2': () => new Date() },
      onSelectDate: () => {},
    });
    expect(document.querySelector('.nido-menu .nido-menu-heading').textContent).toEqual('My title');
    expect(field()).not.toBe(null);
    expect(rows().map((r) => r.textContent)).toEqual(['Option 1formatted', 'Option 2formatted']);
  });

  it('selects an option with its date and label', () => {
    const onSelectDate = jasmine.createSpy('onSelectDate');
    const fakeDate = new Date();
    popupDateMenu({ title: 't', dateOptions: { 'My Option': () => fakeDate }, onSelectDate });
    fireEvent.click(rows()[0]);
    expect(onSelectDate).toHaveBeenCalledWith(fakeDate, 'My Option');
  });

  it('offers a typed date as a row and selects it with Enter', () => {
    const onSelectDate = jasmine.createSpy('onSelectDate');
    const fakeDate = new Date();
    spyOn(DateUtils, 'futureDateFromString').andReturn({ toDate: () => fakeDate });
    popupDateMenu({ title: 't', dateOptions: { Tomorrow: () => new Date() }, onSelectDate });
    fireEvent.change(field(), { target: { value: 'next monday' } });
    expect(rows().map((r) => r.textContent)).toEqual(['formatted']);
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(onSelectDate).toHaveBeenCalledWith(fakeDate, 'Custom');
  });

  it('adds no row for text that is not a date', () => {
    spyOn(DateUtils, 'futureDateFromString').andReturn(null);
    popupDateMenu({
      title: 't',
      dateOptions: { Tomorrow: () => new Date() },
      onSelectDate: () => {},
    });
    fireEvent.change(field(), { target: { value: 'not a date' } });
    expect(rows().length).toEqual(0);
  });

  it('appends the footer rows', () => {
    const onClear = jasmine.createSpy('onClear');
    popupDateMenu({
      title: 't',
      dateOptions: { Tomorrow: () => new Date() },
      onSelectDate: () => {},
      footer: [{ type: 'separator' }, { label: 'Clear', click: onClear }],
    });
    fireEvent.click(rows()[1]);
    expect(onClear).toHaveBeenCalled();
  });
});
