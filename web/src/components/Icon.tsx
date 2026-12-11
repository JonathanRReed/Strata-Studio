const paths = {
  pin: "M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  tune: "M3 7h4m4 0h10M3 17h10m4 0h4M7 4v6m10 4v6",
  export: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
  regenerate: "M3 11a9 9 0 1 1 2 7M3 4v7h7",
  variations: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM17.5 14v7M14 17.5h7",
  close: "M6 6l12 12M6 18 18 6",
  expand: "M14 4h6v6M20 4l-7 7M4 14v6h6M4 20l7-7",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM15 15l6 6",
  terrain: "M2 19 10 5l5 9 3-5 5 10ZM7 11l3 1 2-2",
  layers: "m2 7 10-5 10 5-10 5ZM2 12l10 5 10-5M2 17l10 5 10-5",
  frame: "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6M8 8h8v8H8z",
  play: "M6 3v18l15-9Z",
  palette: "M16 12a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM22 12a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z",
  data: "M3 6a9 3 0 1 0 18 0 9 3 0 1 0-18 0M3 6v12a9 3 0 0 0 18 0V6M3 12a9 3 0 0 0 18 0",
  style: "M2 6q5-5 10 0t10 0M2 12q5-5 10 0t10 0M2 18q5-5 10 0t10 0",
  check: "m4 12 5 5L20 6",
};

export type IconName = keyof typeof paths;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      <path d={paths[name]} />
    </svg>
  );
}
