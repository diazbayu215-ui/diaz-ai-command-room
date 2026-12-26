import { describe, expect, it } from 'vitest';
import { FollowScroll } from '@/lib/client/follow-scroll';

/** A viewport 500 px high whose content can grow. */
function chat(contentHeight: number, newestTop: number | null = null) {
  const view = {
    clientHeight: 500,
    scrollHeight: Math.max(500, contentHeight),
    top: 0,
    get scrollTop() {
      return this.top;
    },
    set scrollTop(value: number) {
      this.top = Math.max(0, Math.min(value, this.scrollHeight - this.clientHeight));
    },
  };
  const world = { newestTop };
  const follow = new FollowScroll();
  follow.attach({ view, newestTop: () => world.newestTop });
  const grow = (height: number, top = world.newestTop) => {
    view.scrollHeight = height;
    world.newestTop = top;
    follow.align();
  };
  const drag = (to: number) => {
    follow.onTouchMove();
    view.scrollTop = to;
    follow.onScroll();
  };
  return { view, follow, grow, drag };
}

describe('FollowScroll', () => {
  it('begins at the top while there is no message yet', () => {
    const { view, follow } = chat(900);
    follow.toStart();
    expect(view.scrollTop).toBe(0);
  });

  it('stays at the end while the newest message still fits', () => {
    const { view, grow } = chat(400, 100);
    grow(800, 700);
    expect(view.scrollTop).toBe(300);
  });

  it('stops at the start of the newest message, so it can be read while it grows', () => {
    const { view, follow, grow } = chat(400, 100);
    grow(2_000, 900);
    expect(view.scrollTop).toBe(888);
    grow(5_000);
    expect(view.scrollTop).toBe(888);
    expect(follow.getState()).toEqual({ following: true, farFromEnd: true });
  });

  it('lets go the moment Diaz scrolls', () => {
    const { view, follow, grow, drag } = chat(2_000, 1_900);
    follow.align();
    drag(600);
    expect(follow.getState().following).toBe(false);
    grow(3_000, 2_900);
    expect(view.scrollTop).toBe(600);
  });

  it('follows the very end once Diaz has scrolled there', () => {
    const { view, follow, grow, drag } = chat(2_000, 300);
    follow.align();
    drag(1_490);
    expect(follow.getState().following).toBe(true);
    grow(2_600);
    expect(view.scrollTop).toBe(2_100);
  });

  it('does not mistake shrinking content for scrolling to the end', () => {
    const { view, follow, grow } = chat(3_000, 2_800);
    follow.align();
    view.scrollHeight = 1_200;
    view.scrollTop = view.top;
    follow.onScroll();
    grow(4_000, 1_000);
    expect(view.scrollTop).toBe(988);
  });

  it('keeps the place when Diaz opens a text', () => {
    const { view, follow, grow } = chat(2_000, 900);
    follow.align();
    follow.onOpened();
    grow(4_000, 3_000);
    expect(view.scrollTop).toBe(888);
  });

  it('scrolling down with the wheel at the end does not stop it', () => {
    const { view, follow, grow, drag } = chat(2_000, 300);
    follow.align();
    drag(1_500);
    follow.onWheel(100);
    grow(2_600);
    expect(view.scrollTop).toBe(2_100);
    follow.onWheel(-100);
    expect(follow.getState().following).toBe(false);
  });

  it('goes where it is told: to a new command, or to the end', () => {
    const { view, follow, drag } = chat(4_000, 2_000);
    drag(100);
    follow.toStart();
    expect(view.scrollTop).toBe(1_988);
    follow.toEnd();
    expect(view.scrollTop).toBe(3_500);
    expect(follow.getState()).toEqual({ following: true, farFromEnd: false });
  });

  it('tells listeners only about real changes', () => {
    const { follow, grow } = chat(400, 100);
    let calls = 0;
    follow.subscribe(() => (calls += 1));
    grow(700);
    grow(800);
    expect(calls).toBe(0);
    follow.onTouchMove();
    follow.onTouchMove();
    expect(calls).toBe(1);
  });
});
