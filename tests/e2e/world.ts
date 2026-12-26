/** Where the end-to-end tests find each server. The ports differ from the usual ones on purpose. */
export const EMULATOR_PORT = 4210;
export const LIVE_PORT = 3210;
export const DEMO_PORT = 3211;
export const UNCONFIGURED_PORT = 3212;

const at = (port: number) => `http://127.0.0.1:${port}`;
export const EMULATOR_URL = at(EMULATOR_PORT);
/** The app with keys and a passcode; its providers are the emulator. */
export const LIVE_URL = at(LIVE_PORT);
/** The app without any key. */
export const DEMO_URL = at(DEMO_PORT);
/** The app with keys, but without a passcode. */
export const UNCONFIGURED_URL = at(UNCONFIGURED_PORT);

export const PASSCODE = 'kode-akses-uji';
/** Cookies of a signed-in browser. */
export const SESSION_FILE = 'test-results/session.json';
