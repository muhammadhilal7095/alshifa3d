import { Shape, TOOTH } from '@/lib/sheet-art';
export const Art = ({ shapes, h, className = '' }: { shapes: Shape[]; h: number; className?: string }) => <svg aria-hidden viewBox={`-1 0 102 ${h}`} className={className}>{shapes.map(([d, fill, stroke, w], i) => <path key={i} d={d} fill={fill} stroke={stroke ?? 'none'} strokeWidth={w} />)}</svg>;
export const Tooth = ({ className = '' }: { className?: string }) => <svg aria-hidden viewBox="0 0 24 24" className={className} fill="currentColor"><path d={TOOTH} /></svg>;
