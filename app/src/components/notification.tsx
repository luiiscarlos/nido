import React from 'react';
import { Info, CircleCheck, TriangleAlert, OctagonAlert } from 'lucide-react';
import { localized } from 'mailspring-exports';
import { RetinaImg } from './retina-img';

type NotificationProps = {
  className?: string;
  displayName?: string;
  title?: string;
  subtitle?: string;
  subtitleAction?: (...args: any[]) => any;
  actions?: any[];
  icon?: string;
  priority?: string;
  isError?: boolean;
  // Tone of the card (info, ok, warn, bad); isError is shorthand for 'bad'.
  tone?: 'info' | 'ok' | 'warn' | 'bad';
  isDismissable?: boolean;
  isPermanentlyDismissable?: boolean;
};
type NotificationState = {
  loadingActions: any[];
  isDismissed: boolean;
};

const TONE_ICONS = { info: Info, ok: CircleCheck, warn: TriangleAlert, bad: OctagonAlert };

export default class Notification extends React.Component<NotificationProps, NotificationState> {
  static containerRequired = false;

  static defaultProps = {
    className: '',
  };

  mounted: boolean;

  constructor(props) {
    super(props);
    this.state = {
      loadingActions: [],
      isDismissed: this._isDismissed(),
    };
  }

  componentDidMount() {
    this.mounted = true;
  }

  componentWillUnmount() {
    this.mounted = false;
  }

  _isDismissed() {
    return this.props.isPermanentlyDismissable && this._numAsks() >= 5;
  }

  _shiftAsks(incr) {
    const current = this._numAsks();
    AppEnv.savedState.dismissedNotificationAsks[this.props.displayName] = current + incr;
  }

  _numAsks() {
    if (!AppEnv.savedState.dismissedNotificationAsks) {
      AppEnv.savedState.dismissedNotificationAsks = {};
    }
    if (!AppEnv.savedState.dismissedNotificationAsks[this.props.displayName]) {
      AppEnv.savedState.dismissedNotificationAsks[this.props.displayName] = 0;
    }
    return AppEnv.savedState.dismissedNotificationAsks[this.props.displayName];
  }

  async _onClick(event, actionId, actionFn) {
    const result = actionFn(event);
    if (result instanceof Promise) {
      this.setState({
        loadingActions: this.state.loadingActions.concat([actionId]),
      });

      try {
        await result;
      } catch (err) {
        // ignored
      }

      if (this.mounted) {
        this.setState({
          loadingActions: this.state.loadingActions.filter((f) => f !== actionId),
        });
      }
    }
  }

  _subtitle() {
    if (this.props.isPermanentlyDismissable && this._numAsks() >= 1) {
      return localized('Don’t show this again');
    }
    return this.props.subtitle;
  }

  _subtitleAction = () => {
    if (this.props.isPermanentlyDismissable && this._numAsks() >= 1) {
      return () => {
        this._shiftAsks(5);
        this.setState({ isDismissed: true });
      };
    }
    return this.props.subtitleAction;
  };

  render() {
    if (this.state.isDismissed) return <span />;

    const actions = this.props.actions || [];

    if (this.props.isDismissable) {
      actions.push({
        label: localized('Dismiss'),
        fn: () => {
          this._shiftAsks(1);
          this.setState({ isDismissed: true });
        },
      });
    }

    const actionElems = actions.map((action, idx) => {
      const id = `action-${idx}`;
      let className = 'action';
      if (this.state.loadingActions.includes(id)) {
        className += ' loading';
      }
      return (
        <div
          key={id}
          id={id}
          className={className}
          onClick={(e) => this._onClick(e, id, action.fn)}
          {...action.props}
        >
          {action.label}
        </div>
      );
    });

    const { className, isError, priority, icon, title } = this.props;
    const tone = this.props.tone || (isError ? 'bad' : 'info');
    const subtitle = this._subtitle();
    const subtitleAction = this._subtitleAction();

    const ToneIcon = TONE_ICONS[tone];
    const iconEl = icon ? (
      <RetinaImg className="icon" name={icon} mode={RetinaImg.Mode.ContentPreserve} />
    ) : (
      <ToneIcon className="tone-icon" size={16} strokeWidth={1.6} aria-hidden="true" />
    );
    return (
      <div
        className={`notification tone-${tone}${isError ? ' error' : ''} ${className}`}
        data-priority={priority}
      >
        <div className="title">
          {iconEl}
          <div className="title-text">
            {title}
            <br />
            <span
              className={`subtitle ${subtitleAction ? 'has-action' : ''}`}
              onClick={subtitleAction}
            >
              {subtitle}
            </span>
          </div>
        </div>
        {actionElems.length > 0 ? <div className="actions-wrapper">{actionElems}</div> : null}
      </div>
    );
  }
}
