const PATHS = {
  drop: 'M12 2.7l5.7 5.7a8 8 0 1 1-11.3 0z',
  dashboard: 'M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z',
  home: 'M3 11l9-8 9 8M5 10v10h14V10',
  map: 'M12 22s7-6.6 7-12a7 7 0 1 0-14 0c0 5.4 7 12 7 12zM9.5 10a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0',
  zones: 'M1 6v16l7-4 8 4 7-4V2l-7 4-8-4-7 4zM8 2v16M16 6v16',
  sensors: 'M10 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0M7 7a7 7 0 0 0 0 10M17 7a7 7 0 0 1 0 10',
  alerts: 'M12 3L2 20h20L12 3zM12 9v5M12 17v.01',
  complaints: 'M14.7 6.3a4 4 0 0 0-5 5L3 18l3 3 6.7-6.7a4 4 0 0 0 5-5l-2.4 2.4-2.6-2.6z',
  analytics: 'M22 12h-4l-3 9-6-18-3 9H2',
  simulator: 'M7 4v16l13-8z',
  users: 'M9 7a3 3 0 1 0 6 0a3 3 0 1 0-6 0M5 21a7 7 0 0 1 14 0',
  audit: 'M6 3h9l4 4v14H6zM9 12h7M9 16h7',
  preview: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7zM9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  check: 'M22 11v1a10 10 0 1 1-6-9M22 4L12 14l-3-3',
  search: 'M3 11a8 8 0 1 0 16 0a8 8 0 1 0-16 0M21 21l-4.3-4.3',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
  menu: 'M4 6h16M4 12h16M4 18h16',
  logout: 'M18.4 6.6a9 9 0 1 1-12.7 0M12 2v10',
};

export type IconName = keyof typeof PATHS;

export const Icon = ({ name, size = 18 }: { name: IconName; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
);
