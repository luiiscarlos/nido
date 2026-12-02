import React from 'react';
import { ChevronRight } from 'lucide-react';

type DisclosureTriangleProps = {
  collapsed?: boolean;
  visible?: boolean;
  onCollapseToggled?: (...args: any[]) => any;
  label?: string;
};

export class DisclosureTriangle extends React.Component<DisclosureTriangleProps> {
  static displayName = 'DisclosureTriangle';

  static defaultProps = { onCollapseToggled() {} };

  render() {
    const { visible, collapsed, onCollapseToggled, label } = this.props;
    let classnames = 'disclosure-triangle';
    if (visible) {
      classnames += ' visible';
    }
    if (collapsed) {
      classnames += ' collapsed';
    }
    return (
      <div className={classnames} aria-hidden="true" onClick={onCollapseToggled}>
        <ChevronRight size={14} strokeWidth={1.6} />
      </div>
    );
  }
}
