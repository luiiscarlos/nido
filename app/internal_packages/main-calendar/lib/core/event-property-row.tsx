import React from 'react';

interface EventPropertyRowProps {
  label: string;
  /** Shown in place of the label, which then names the row for screen readers and on hover. */
  icon?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
}

export const EventPropertyRow: React.FC<EventPropertyRowProps> = ({
  label,
  icon,
  children,
  className,
  onClick,
}) => {
  return (
    <div
      className={`event-property-row${icon !== undefined ? ' with-icon' : ''}${
        className ? ` ${className}` : ''
      }`}
      onClick={onClick}
      role={icon !== undefined ? 'group' : undefined}
      aria-label={icon !== undefined ? label : undefined}
    >
      {icon !== undefined ? (
        <div className="row-icon" title={label} aria-hidden="true">
          {icon}
        </div>
      ) : (
        <div className="row-label">{label}</div>
      )}
      <div className="row-value">{children}</div>
    </div>
  );
};
