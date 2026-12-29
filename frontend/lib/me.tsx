'use client';
import { createContext, useContext } from 'react';
export interface User { id: string; name: string; username: string; role: string; roles: string[]; permissions: string[]; must_change_password: boolean }
export const MeContext = createContext<User | null>(null);
export function useMe() {
  const me = useContext(MeContext)!;
  return { me, can: (p: string) => me.permissions.includes(p) };
}
