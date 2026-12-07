import _ from 'underscore';
import React from 'react';
import ReactDOM from 'react-dom';
import classNames from 'classnames';
import { RetinaImg } from './retina-img';
import {
  Actions,
  localized,
  MailboxPerspective,
  FolderSyncProgressStore,
  FocusedPerspectiveStore,
} from 'mailspring-exports';

type EmptyPerspectiveStateProps = {
  perspective?: MailboxPerspective;
  messageContent?: React.ReactNode;
};

class EmptyPerspectiveState extends React.Component<EmptyPerspectiveStateProps> {
  static displayName = 'EmptyPerspectiveState';

  render() {
    const { messageContent, perspective } = this.props;
    let name = perspective.categoriesSharedRole();
    if (perspective.isArchive()) {
      name = 'archive';
    }
    if (!name) {
      ({ name } = perspective);
    }
    if (name) {
      name = name.toLowerCase();
    }

    return (
      <div className="perspective-empty-state">
        {name && (
          <RetinaImg name={`ic-emptystate-${name}.png`} mode={RetinaImg.Mode.ContentIsMask} />
        )}
        <div className="message">{messageContent}</div>
      </div>
    );
  }
}

const NEST_WEAVE_MS = 1800;
const FEATHER_FALL_MS = 3600;
const LOADING_CYCLE_MS = 3800;

// mulberry32: the same seed always weaves the same nest.
function seededRandom(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Twig = { pts: [number, number][]; back: boolean; width: number; alpha: number; delay: number };

function buildNest(seed: number, w: number, h: number) {
  const r = seededRandom(seed);
  const cx = w / 2;
  const cy = h * 0.52;
  const R = w * 0.36;
  const depth = h * 0.2;
  const twigs: Twig[] = [];

  for (let i = 0; i < 170; i++) {
    const u = Math.pow(r(), 0.8); // 0 = rim, 1 = bottom of the bowl
    const k = (1 - 0.42 * u * u) * (0.9 + r() * 0.2);
    const t0 = r() * Math.PI * 2;
    const span = 0.5 + r() * 1.3;
    const back = Math.sin(t0 + span / 2) < 0;
    if (back && u > 0.18) continue; // the front of the bowl hides the lower back twigs
    const wob = r() * 6;
    const wf = 2 + r() * 4;
    const pts: [number, number][] = [];
    for (let j = 0; j <= 22; j++) {
      const t = t0 + (span * j) / 22;
      const wb = Math.sin((j / 22) * wf + wob) * R * 0.025;
      pts.push([
        cx + Math.cos(t) * (R * k + wb),
        cy + u * depth + Math.sin(t) * (R * 0.34 * k + wb * 0.5),
      ]);
    }
    twigs.push({
      pts,
      back,
      width: 0.6 + r() * 1.1,
      alpha: back ? 0.25 + r() * 0.25 : 0.45 + r() * 0.5,
      delay: r() * 0.7,
    });
  }
  for (let i = 0; i < 9; i++) {
    const t = r() * Math.PI * 2;
    const len = R * (0.15 + r() * 0.25);
    const dir = t + (r() < 0.5 ? 1 : -1) * (0.3 + r() * 0.5);
    const x = cx + Math.cos(t) * R * 0.98;
    const y = cy + Math.sin(t) * R * 0.34 + depth * 0.1;
    twigs.push({
      pts: [
        [x, y],
        [x + Math.cos(dir) * len, y + Math.sin(dir) * len * 0.4],
      ],
      back: Math.sin(t) < 0,
      width: 0.7,
      alpha: 0.5,
      delay: 0.6 + r() * 0.3,
    });
  }
  twigs.sort((a, b) => Number(b.back) - Number(a.back));
  return { twigs, featherRest: [cx + R * 0.15, cy - R * 0.12] };
}

function drawFeather(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  s: number
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, -s);
  ctx.quadraticCurveTo(s * 0.12, 0, 0, s * 1.1);
  ctx.stroke();
  ctx.lineWidth = 0.6;
  for (let i = 0; i < 14; i++) {
    const t = -s + (i / 13) * s * 1.8;
    const barb = Math.sin(((i + 1) / 15) * Math.PI) * s * 0.32;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(0, t);
      ctx.quadraticCurveTo(side * barb * 0.6, t - 2, side * barb, t - s * 0.18);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * Weaves the day's nest into the canvas and drops a feather on it, or, with `loop`, keeps
 * re-weaving it without the feather while messages load. Returns a function that cancels
 * it and one that repaints it in the current text color.
 */
function playNest(canvas: HTMLCanvasElement, loop: boolean) {
  const now = new Date();
  const daySeed = Math.floor((now.getTime() - now.getTimezoneOffset() * 6e4) / 8.64e7);
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.lineCap = 'round';
  ctx.strokeStyle = getComputedStyle(canvas).color;

  const { twigs, featherRest } = buildNest(daySeed, w, h);
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const start = performance.now();
  const end = NEST_WEAVE_MS * 0.8 + FEATHER_FALL_MS;
  let raf = 0;
  let last = start;

  const frame = (t: number) => {
    last = t;
    const elapsed = reduceMotion ? end : loop ? (t - start) % LOADING_CYCLE_MS : t - start;
    const fade = loop && !reduceMotion ? Math.min(1, (LOADING_CYCLE_MS - elapsed) / 600) : 1;
    ctx.clearRect(0, 0, w, h);
    for (const twig of twigs) {
      const p = Math.min(1, Math.max(0, (elapsed / NEST_WEAVE_MS - twig.delay) / 0.3));
      const n = Math.ceil(p * (twig.pts.length - 1));
      if (!n) continue;
      ctx.globalAlpha = twig.alpha * fade;
      ctx.lineWidth = twig.width;
      ctx.beginPath();
      ctx.moveTo(twig.pts[0][0], twig.pts[0][1]);
      for (let j = 1; j <= n; j++) ctx.lineTo(twig.pts[j][0], twig.pts[j][1]);
      ctx.stroke();
    }
    const f = Math.min(1, Math.max(0, (elapsed - NEST_WEAVE_MS * 0.8) / FEATHER_FALL_MS));
    if (f > 0 && !loop) {
      const e = 1 - Math.pow(1 - f, 3);
      const sway = Math.sin(f * Math.PI * 3);
      const x = featherRest[0] + sway * w * 0.12 * (1 - e);
      const y = -20 + (featherRest[1] + 20) * e;
      const angle = -0.9 + Math.sin(f * Math.PI * 3 + 0.6) * 0.5 * (1 - e) + 0.35 * e;
      ctx.globalAlpha = Math.min(1, f * 4) * 0.9;
      drawFeather(ctx, x, y, angle, h * 0.07);
    }
    ctx.globalAlpha = 1;
    raf = (loop && !reduceMotion) || elapsed < end ? window.requestAnimationFrame(frame) : 0;
  };
  raf = window.requestAnimationFrame(frame);
  const recolor = () => {
    ctx.strokeStyle = getComputedStyle(canvas).color;
    if (!raf) frame(last);
  };
  return { cancel: () => window.cancelAnimationFrame(raf), recolor };
}

class EmptyInboxState extends React.Component<{ loading?: boolean }> {
  static displayName = 'EmptyInboxState';

  _canvas = React.createRef<HTMLCanvasElement>();
  _nest: ReturnType<typeof playNest>;
  _themes: { dispose: () => void };

  componentDidMount() {
    this._nest = playNest(this._canvas.current, !!this.props.loading);
    // Also fires when the automatic theme follows the system into light or dark.
    this._themes = AppEnv.themes.onDidChangeActiveThemes(this._nest.recolor);
  }

  componentWillUnmount() {
    this._nest.cancel();
    this._themes.dispose();
  }

  render() {
    const { loading } = this.props;
    return (
      <div className={classNames('perspective-empty-state inbox-zero', { loading })}>
        <canvas ref={this._canvas} width={420} height={300} />
        {loading ? (
          <>
            <div className="message">{localized('Loading Messages')}&hellip;</div>
            <button className="sync-progress" onClick={Actions.expandSyncState}>
              {localized('Show Progress')}
            </button>
          </>
        ) : (
          <div className="message">{localized('Inbox empty')}</div>
        )}
      </div>
    );
  }
}

// A blank page folds once into an open, empty envelope (see empty-list-state.less).
const EmptyUnreadState = () => (
  <div className="perspective-empty-state unread-zero">
    <div className="unread-envelope" aria-hidden="true">
      <div className="sheet">
        <div className="base all" />
        <div className="base upper" />
        <div className="base lower" />
        <div className="panel" />
        <div className="inside" />
        <div className="side left paper" />
        <div className="side right paper" />
        {['left', 'right'].map((side) => (
          <div key={side} className={`corner ${side}`}>
            <div className="face paper" />
            <div className={`strip ${side} paper`} />
          </div>
        ))}
        <div className="pocket">
          <div className="face" />
          <div className="strip left paper" />
          <div className="strip right paper" />
        </div>
      </div>
    </div>
    <div className="message">{localized('No unread mail')}</div>
  </div>
);

class EmptyListState extends React.Component<
  { visible: boolean },
  { active: boolean; syncing: boolean }
> {
  static displayName = 'EmptyListState';

  _mounted = false;
  _unlisteners = [];

  constructor(props: { visible: boolean }) {
    super(props);
    this.state = Object.assign(
      {
        active: false,
      },
      this._getStateFromStores()
    );
  }

  componentDidMount() {
    this._mounted = true;
    this._unlisteners.push(
      FolderSyncProgressStore.listen(() => this.setState(this._getStateFromStores()), this)
    );
    this._unlisteners.push(
      FocusedPerspectiveStore.listen(() => this.setState(this._getStateFromStores()), this)
    );
    if (this.props.visible && !this.state.active) {
      this.setState({ active: true });
    }
  }

  shouldComponentUpdate(
    nextProps: { visible: boolean },
    nextState: { active: boolean; syncing: boolean }
  ) {
    if (nextProps.visible !== this.props.visible) {
      return true;
    }
    return !_.isEqual(nextState, this.state);
  }

  componentWillUnmount() {
    this._mounted = false;
    for (const unlisten of Array.from(this._unlisteners)) {
      unlisten();
    }
  }

  componentDidUpdate(prevProps: { visible: boolean }) {
    if (this.props.visible && !this.state.active) {
      this.setState({ active: true });
    } else if (prevProps.visible && !this.props.visible) {
      this.setState({ active: false });
    }
  }

  render() {
    if (!this.props.visible) {
      return <span />;
    }
    const current = FocusedPerspectiveStore.current();
    const { syncing } = this.state;

    const classes = classNames({
      'empty-state': true,
      active: this.state.active,
    });

    // `key` remounts the nest so it switches between the loading loop and the one-off weave.
    return (
      <div className={classes}>
        {!syncing && (current as { unread?: boolean }).unread ? (
          <EmptyUnreadState />
        ) : syncing || current.isInbox() ? (
          <EmptyInboxState key={syncing ? 'loading' : 'empty'} loading={syncing} />
        ) : (
          <EmptyPerspectiveState perspective={current} messageContent={current.emptyMessage()} />
        )}
      </div>
    );
  }

  _getStateFromStores() {
    // Only a first sync warrants the loading notice: Gmail's All Mail goes busy on every
    // sync pass, so tying it to `busy` would hide the empty state most of the time.
    const { accountIds } = FocusedPerspectiveStore.current();
    return {
      syncing: accountIds.some((id) => !FolderSyncProgressStore.isCategoryListSynced(id)),
    };
  }
}

export default EmptyListState;
