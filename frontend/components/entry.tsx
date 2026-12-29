import { FileText, FlaskConical, UserRound } from 'lucide-react';
import { ReactNode } from 'react';
import { DENTURE } from '@/lib/sheet-art';
import { Tooth } from './brand';

/** The denture of the order sheet, shaded like a finished model. */
const Model = ({ className = '' }: { className?: string }) => (
  <svg aria-hidden viewBox="0 0 100 68" className={className}>
    <defs>
      <linearGradient id="gum" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#4fb9ba" /><stop offset="1" stopColor="#167480" /></linearGradient>
      <linearGradient id="enamel" x1="0" y1="0" x2="0.35" y2="1"><stop stopColor="#ffffff" /><stop offset="0.55" stopColor="#f3fafa" /><stop offset="1" stopColor="#bcd9dc" /></linearGradient>
    </defs>
    {DENTURE.map(([d, fill], i) => fill === '#ffffff' ? <path key={i} d={d} fill="url(#enamel)" stroke="#0a4a54" strokeWidth={0.45} /> : <path key={i} d={d} fill="url(#gum)" stroke="#8fd6d5" strokeOpacity={0.55} strokeWidth={0.35} />)}
  </svg>
);

const HOLDS = [
  { icon: FlaskConical, name: 'Lab orders', text: 'Teeth, shade and work for every case' },
  { icon: FileText, name: 'Invoices and payments', text: 'What is charged, paid and still owed' },
  { icon: UserRound, name: 'Doctor accounts', text: 'A clear ledger for each doctor' },
];

/** The pages a person sees before signing in: who we are on one side, the form on the other. */
export function Entry({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-dvh grid-rows-[auto_1fr] lg:grid-cols-[1.15fr_1fr] lg:grid-rows-1">
      <section className="flex flex-col justify-between gap-6 bg-[radial-gradient(75%_55%_at_62%_38%,#17858d_0%,transparent_100%),linear-gradient(160deg,#0a4e57,#052b32)] px-6 py-5 text-white lg:px-14 lg:py-10">
        <div className="flex items-center gap-3">
          <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-white text-brand"><Tooth className="size-8" /></span>
          <div><p className="text-xl font-bold leading-tight tracking-tight">AL SHIFA</p><p className="text-[13px] text-[#c3dfe0]">Dental clinic and lab</p></div>
        </div>
        <Model className="mx-auto hidden w-[min(88%,44vh,520px)] drop-shadow-[0_26px_30px_rgb(2_24_29/0.5)] lg:block" />
        <div className="hidden lg:block">
          <p className="text-[clamp(30px,2.9vw,46px)] font-bold leading-[1.12] tracking-[-0.025em]">Dental clinic and<br />3D digital dental lab</p>
          <ul className="mt-7 grid grid-cols-3 gap-6 border-t border-white/20 pt-6">
            {HOLDS.map(({ icon: Icon, name, text }) => <li key={name}><Icon size={20} className="text-[#8fd6d5]" aria-hidden /><p className="mt-2.5 text-[15px] font-semibold leading-snug">{name}</p><p className="mt-1 text-[13px] leading-snug text-[#c3dfe0]">{text}</p></li>)}
          </ul>
        </div>
      </section>
      <div className="flex flex-col items-center px-4 py-8 sm:px-6 lg:py-12">
        <div className="page my-auto w-full max-w-[440px] rounded-2xl border border-line bg-surface p-6 shadow-[0_1px_2px_rgb(7_60_68/0.06),0_24px_48px_-12px_rgb(7_60_68/0.16)] sm:p-9">{children}</div>
        <p className="mt-6 text-[13px] text-muted">AL SHIFA, Mardan, Khyber Pakhtunkhwa</p>
      </div>
    </main>
  );
}
