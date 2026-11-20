import React from 'react';
import {
  Briefcase as LBriefcase,
  Crown as LCrown,
  Link as LLink,
  Mail,
  MapPin,
  Phone as LPhone,
  StickyNote,
  UserPlus,
  Users,
} from 'lucide-react';

// Nido: contacts use the app's Lucide icons (stroke 1.6, current color) instead of
// Mailspring's filled drawings, which rendered black on the dark theme.
const icon = (Component: React.ComponentType<any>) => {
  const Icon = () => <Component size={15} strokeWidth={1.6} aria-hidden="true" />;
  return Icon;
};

export const Briefcase = icon(LBriefcase);
export const Crown = icon(LCrown);
export const Envelope = icon(Mail);
export const Link = icon(LLink);
export const Map = icon(MapPin);
export const NewPerson = icon(UserPlus);
export const Note = icon(StickyNote);
export const People = icon(Users);
export const Phone = icon(LPhone);
