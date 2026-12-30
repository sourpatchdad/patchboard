// Keeps one part's error to that part: a widget that can't draw what it was
// sent shows a card that says so, and the rest of the page works.

import { Component, type ReactNode } from 'react';
import { t as tr } from '../lib/i18n.ts';
import { isStaleBuild } from '../lib/stale.ts';

/** How often a screen nobody touches tries again. */
const AGAIN_MS = 60_000;

/** What broke, without any address in it. */
const reasonOf = (err: unknown): string => (err instanceof Error ? err.message : String(err)).replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '…').slice(0, 300);

interface Props {
  /** Drawn afresh when this changes: a widget's settings, say. */
  on: string;
  /** What takes the part's place, given what broke and a way to try again. */
  instead: (body: ReactNode) => ReactNode;
  /** The sentence above Try again. */
  text: string;
  /** Try again every minute: a wall, an e-ink page or a household device, where nobody taps. */
  auto: boolean;
  children: ReactNode;
}

export class Guard extends Component<Props, { broke: { err: unknown } | null; on: string }> {
  state: { broke: { err: unknown } | null; on: string } = { broke: null, on: this.props.on };
  timer = 0;

  static getDerivedStateFromError(err: unknown) {
    return { broke: { err } };
  }

  static getDerivedStateFromProps(props: Props, state: { on: string }) {
    return props.on === state.on ? null : { on: props.on, broke: null };
  }

  componentDidMount() {
    this.wait();
  }

  componentDidUpdate() {
    this.wait();
  }

  componentWillUnmount() {
    this.stop();
  }

  /** A minute from when it broke: the live updates in between don't start the minute over. */
  wait() {
    const on = !!this.state.broke && this.props.auto;
    if (on && !this.timer) this.timer = window.setTimeout(this.again, AGAIN_MS);
    if (!on) this.stop();
  }

  stop() {
    window.clearTimeout(this.timer);
    this.timer = 0;
  }

  again = () => {
    this.stop();
    this.setState({ broke: null });
  };

  render() {
    const { broke } = this.state;
    if (!broke) return this.props.children;
    // Code from before an update: the page reloads onto the new build (RouteError).
    if (isStaleBuild(broke.err)) throw broke.err;
    return this.props.instead(
      <div className="broke">
        <p className="settings-note">
          {this.props.text}{' '}
          <button type="button" className="text-button" onClick={this.again}>
            {tr('Try again')}
          </button>
        </p>
        {!this.props.auto && (
          <details className="route-error-more">
            <summary>{tr('What broke')}</summary>
            <pre className="route-error-text">{reasonOf(broke.err)}</pre>
          </details>
        )}
      </div>,
    );
  }
}
