import type { ReactNode } from 'react';

const Svg = ({ children, filled = false }: { children: ReactNode; filled?: boolean }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill={filled ? 'currentColor' : 'none'} stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

export const BellIcon = () => (
  <Svg><path d="M6 9a6 6 0 1 1 12 0c0 6 2 7 2 7H4s2-1 2-7" /><path d="M10 20a2 2 0 0 0 4 0" /></Svg>
);
export const CalendarIcon = () => (
  <Svg><rect x="3.5" y="5" width="17" height="15" rx="2.5" /><path d="M8 3v4M16 3v4M3.5 10h17" /></Svg>
);
export const PeopleIcon = () => (
  <Svg>
    <circle cx="9" cy="8.5" r="3.2" /><path d="M3 19c.6-3.3 3-5 6-5s5.4 1.7 6 5" />
    <circle cx="17" cy="9.5" r="2.5" /><path d="M17.5 14.2c2 .4 3.2 1.9 3.6 4.3" />
  </Svg>
);
export const PersonIcon = () => (
  <Svg><circle cx="12" cy="8.5" r="3.5" /><path d="M5 20c.7-3.7 3.5-5.5 7-5.5s6.3 1.8 7 5.5" /></Svg>
);
export const StarIcon = ({ filled = false }: { filled?: boolean }) => (
  <Svg filled={filled}><path d="m12 3.8 2.5 5.2 5.7.8-4.1 4 1 5.6-5.1-2.7-5.1 2.7 1-5.6-4.1-4 5.7-.8z" /></Svg>
);
export const ChevronLeft = () => <Svg><path d="m14.5 5-7 7 7 7" /></Svg>;
export const ChevronRight = () => <Svg><path d="m9.5 5 7 7-7 7" /></Svg>;
export const CheckIcon = () => <Svg><path d="m5 12.5 4.5 4.5L19 7.5" /></Svg>;
