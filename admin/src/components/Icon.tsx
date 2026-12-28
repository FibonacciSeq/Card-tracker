const PATHS = {
  search: "M4.5 11a6.5 6.5 0 1 0 13 0 6.5 6.5 0 1 0-13 0M16 16l5 5",
  bell: "M6 10a6 6 0 0 1 12 0c0 5 2 6 2 7H4c0-1 2-2 2-7zM10 20.5h4",
  today: "M4 11l8-7 8 7v9H4zM10 20v-6h4v6",
  hold: "M7 4h10v16l-5-4-5 4z",
  order: "M12 4l2.3 5 5.7.6-4.2 3.8 1.2 5.6-5-2.9-5 2.9 1.2-5.6L4 9.6 9.7 9z",
  stock: "M6 6h7a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM8 3h10a2 2 0 0 1 2 2v13",
  settings: "M8 8a4 4 0 1 0 8 0 4 4 0 1 0-8 0M4 21c0-4 3.5-6 8-6s8 2 8 6",
  back: "M15 5l-7 7 7 7",
  forward: "M9 5l7 7-7 7",
  clock: "M3.5 12a8.5 8.5 0 1 0 17 0 8.5 8.5 0 1 0-17 0M12 7v5l3 2",
} as const;

export type IconName = keyof typeof PATHS;

/** Decoration only; the control around it carries the name. */
export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" aria-hidden="true" width={size} height={size} viewBox="0 0 24 24">
      <path d={PATHS[name]} />
    </svg>
  );
}
