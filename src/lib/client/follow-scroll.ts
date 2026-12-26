/** Close enough to the end to count as being there. */
const NEAR_PX = 24;
/** Space left above the message the view stops at. */
const MARGIN_PX = 12;

type Mode =
  /** Keeps the start of the newest message in view, so it can be read from the beginning while it grows. */
  | 'start'
  /** Diaz went to the very end; stay there. */
  | 'end'
  /** Diaz is reading something else; do not move. */
  | 'free';

export interface FollowState {
  following: boolean;
  farFromEnd: boolean;
}

interface View {
  scrollTop: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
}

interface Place {
  view: View;
  /** Where the newest message starts, measured from the top of the whole conversation. */
  newestTop: () => number | null;
}

/** Moves the conversation along with new text, and lets go the moment Diaz scrolls or opens something. */
export class FollowScroll {
  private mode: Mode = 'start';
  private last = 0;
  private state: FollowState = { following: true, farFromEnd: false };
  private readonly listeners = new Set<() => void>();
  private place: Place | null = null;

  /** Takes over a scrolling element; null lets it go again. */
  attach(place: Place | null): void {
    this.place = place;
    this.align();
  }

  readonly getState = (): FollowState => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** To be called whenever the conversation or the screen changes its size. */
  readonly align = (): void => {
    if (!this.place) return;
    const { view, newestTop } = this.place;
    const end = view.scrollHeight - view.clientHeight;
    if (this.mode === 'end') view.scrollTop = end;
    if (this.mode === 'start') view.scrollTop = Math.min(end, (newestTop() ?? 0) - MARGIN_PX);
    this.look(view);
  };

  toEnd(): void {
    this.mode = 'end';
    this.align();
  }

  toStart(): void {
    this.mode = 'start';
    this.align();
  }

  onScroll(): void {
    if (!this.place) return;
    const { view } = this.place;
    const nearEnd = view.scrollHeight - view.clientHeight - view.scrollTop < NEAR_PX;
    if (this.mode === 'free' && view.scrollTop > this.last && nearEnd) this.mode = 'end';
    this.look(view);
  }

  onTouchMove(): void {
    this.letGo();
  }

  onWheel(deltaY: number): void {
    // At the end, turning the wheel further down changes nothing.
    if (deltaY < 0 || this.mode === 'start') this.letGo();
  }

  /** Opening something means reading it. */
  onOpened(): void {
    this.letGo();
  }

  onKey(key: string): void {
    if (['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' '].includes(key)) this.letGo();
  }

  private letGo(): void {
    this.mode = 'free';
    if (this.place) this.look(this.place.view);
  }

  private look(view: View): void {
    this.last = view.scrollTop;
    const following = this.mode !== 'free';
    const farFromEnd = view.scrollHeight - view.clientHeight - view.scrollTop > view.clientHeight * 0.6;
    if (following === this.state.following && farFromEnd === this.state.farFromEnd) return;
    this.state = { following, farFromEnd };
    for (const listener of [...this.listeners]) listener();
  }
}
