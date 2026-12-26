/** The event with which Chrome on Android offers to put an app on the home screen. */
interface InstallOffer extends Event {
  prompt: () => Promise<unknown>;
}

let offer: InstallOffer | null = null;
const listeners = new Set<() => void>();

function keep(next: InstallOffer | null): void {
  offer = next;
  for (const listener of listeners) listener();
}

// The offer comes once, soon after the page has loaded, so it is caught before any screen asks for it.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    keep(event as InstallOffer);
  });
  window.addEventListener('appinstalled', () => keep(null));
}

/** Both are extras. A browser may refuse them, for example in a private window, and the room works all the same. */
export async function keepOnDevice({ offline }: { offline: boolean }): Promise<void> {
  await Promise.allSettled([
    // Asks the browser not to clear the conversations when space runs low.
    navigator.storage?.persist?.(),
    offline ? navigator.serviceWorker?.register('/sw.js') : undefined,
  ]);
}

export const installOffer = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  available: () => offer !== null,
  accept: async () => {
    const current = offer;
    // It can be used only once.
    keep(null);
    await current?.prompt();
  },
};
