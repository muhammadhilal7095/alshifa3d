import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { ToastProvider } from '@/components/ui';
import './globals.css';
const sans = localFont({ src: './fonts/figtree.woff2', weight: '300 900', variable: '--font-figtree' });
const display = localFont({ src: './fonts/anton.woff2', weight: '400', variable: '--font-anton', preload: false });
export const metadata: Metadata = { title: { default: 'AL SHIFA Dental Management', template: '%s | AL SHIFA' }, robots: { index: false } };
export default function Root({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={`${sans.variable} ${display.variable}`}><body><ToastProvider>{children}</ToastProvider></body></html>;
}
