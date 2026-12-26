import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { APP_NAME, APP_SHORT_NAME, APP_TAGLINE } from '@/config/app';
import { readTheme, THEME_COLORS, THEME_COOKIE } from '@/lib/theme';
import './globals.css';

const archivo = localFont({
  src: '../../node_modules/@fontsource-variable/archivo/files/archivo-latin-wght-normal.woff2',
  weight: '100 900',
  variable: '--font-archivo',
  display: 'swap',
});

export const metadata: Metadata = {
  title: APP_NAME,
  description: `${APP_TAGLINE} Ruang chat bersama Claude dan Gemini.`,
  applicationName: APP_SHORT_NAME,
  appleWebApp: { capable: true, title: APP_SHORT_NAME, statusBarStyle: 'black' },
  formatDetection: { telephone: false },
  // A private room has no business in a search engine.
  robots: { index: false, follow: false },
};

const themeOf = async () => readTheme((await cookies()).get(THEME_COOKIE)?.value);

export async function generateViewport(): Promise<Viewport> {
  const theme = await themeOf();
  return {
    viewportFit: 'cover',
    // Keeps the composer above the keyboard of a phone.
    interactiveWidget: 'resizes-content',
    themeColor:
      theme === 'system'
        ? [
            { media: '(prefers-color-scheme: light)', color: THEME_COLORS.light },
            { media: '(prefers-color-scheme: dark)', color: THEME_COLORS.dark },
          ]
        : THEME_COLORS[theme],
  };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="id" data-theme={await themeOf()} className={archivo.variable}>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
