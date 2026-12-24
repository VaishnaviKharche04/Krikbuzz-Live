import React from 'react';

export default function BallBadge({ badge = '0', size = 'md' }) {
  const b = String(badge);
  let classes = 'bg-pitch-800 text-slate-300 border-pitch-600';

  if (b === 'W') {
    classes = 'bg-red-500/20 text-red-400 border-red-500/50 font-bold';
  } else if (b === '6') {
    classes = 'bg-turf-500/20 text-turf-400 border-turf-500/60 font-bold';
  } else if (b === '4') {
    classes = 'bg-sky-500/20 text-sky-300 border-sky-500/50 font-bold';
  } else if (b.includes('Wd') || b.includes('Nb')) {
    classes = 'bg-amber-500/15 text-amber-300 border-amber-500/40 font-semibold';
  } else if (b.includes('B') || b.includes('Lb')) {
    classes = 'bg-violet-500/15 text-violet-300 border-violet-500/40 font-semibold';
  } else if (b === '0') {
    classes = 'bg-pitch-850 text-slate-500 border-pitch-700';
  } else {
    classes = 'bg-pitch-800 text-slate-100 border-pitch-600 font-semibold';
  }

  const sizeClass =
    size === 'sm'
      ? 'min-w-[26px] h-[26px] px-1 text-[11px]'
      : size === 'lg'
        ? 'min-w-[40px] h-[40px] px-2 text-sm'
        : 'min-w-[32px] h-[32px] px-1.5 text-xs';

  return (
    <span
      className={`inline-flex items-center justify-center rounded-full border font-mono tabular-nums transition-transform ${sizeClass} ${classes}`}
      aria-label={`Delivery outcome ${b}`}
    >
      {b}
    </span>
  );
}
