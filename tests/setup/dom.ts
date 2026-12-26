import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

/** Browser features that jsdom lacks. The real ones are covered by the end-to-end tests in Chromium. */
if (typeof window !== 'undefined') {
  Object.assign(window.HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    },
  });
  Object.assign(window.Element.prototype, { scrollTo() {}, scrollIntoView() {} });
  Object.assign(window, {
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  });
  afterEach(cleanup);
}
