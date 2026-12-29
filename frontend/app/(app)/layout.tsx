import { Suspense } from 'react';
import { SavedProvider } from '@/components/saved';
import { Shell } from '@/components/shell';
import { Loading } from '@/components/ui';
export default function Layout({ children }: { children: React.ReactNode }) { return <Shell><SavedProvider><Suspense fallback={<Loading />}>{children}</Suspense></SavedProvider></Shell>; }
