import { ComponentRegistry } from 'mailspring-exports';
import Printer from './printer';
import PrintButton from './print-button';

let printer = null;
export function activate() {
  printer = new Printer();
  ComponentRegistry.register(PrintButton, { role: 'ThreadActionsToolbarButton' });
}

export function deactivate() {
  if (printer) printer.deactivate();
  ComponentRegistry.unregister(PrintButton);
}

export function serialize() {}
