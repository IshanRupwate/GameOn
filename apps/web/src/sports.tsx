import { z } from "zod";

export const sportSchema = z.enum(["badminton", "cricket", "football", "tennis", "basketball", "pickleball"]);
export type Sport = z.infer<typeof sportSchema>;

export const sports = {
  badminton: { label: "Badminton", space: "court" },
  cricket: { label: "Cricket", space: "pitch" },
  football: { label: "Football", space: "pitch" },
  tennis: { label: "Tennis", space: "court" },
  basketball: { label: "Basketball", space: "court" },
  pickleball: { label: "Pickleball", space: "court" },
} satisfies Record<Sport, { label: string; space: string }>;

export function spaces(sport: Sport) {
  return sports[sport].space === "pitch" ? "pitches" : "courts";
}

const ink = "var(--color-foreground)";
const accent = "var(--accent)";
const white = "var(--color-card)";

const equipment = {
  badminton: (
    <g transform="rotate(32 24 24)" fill={white}>
      <path d="M6 6Q24 0 42 6L31 32H17Z" />
      <path d="M15 5L20 31M24 4V31M33 5L28 31M12 20H36" fill="none" />
      <path fill={accent} d="M16 30H32V36A8 8 0 0 1 16 36Z" />
      <path d="M16 34H32" />
    </g>
  ),
  cricket: (
    <g transform="rotate(38 24 24)">
      <circle cx="24" cy="24" r="20" fill={accent} />
      <path d="M24 4V44" stroke={white} />
      <path d="M20 5V43M28 5V43" stroke={white} strokeWidth="1.5" strokeDasharray="2 3" />
      <path d="M9 20Q10 14 15 11" stroke={white} fill="none" />
    </g>
  ),
  football: (
    <g fill={ink}>
      <circle cx="24" cy="24" r="20" fill={white} />
      <path d="M24 15L33 22L29 32H19L15 22ZM17 6L24 9L31 6Q24 2 17 6M5 22L10 16L9 11ZM43 22L38 16L39 11ZM9 37L14 36L17 42ZM39 37L34 36L31 42Z" />
      <path d="M24 9V15M10 16L15 22M38 16L33 22M14 36L19 32M34 36L29 32" fill="none" />
    </g>
  ),
  tennis: (
    <g transform="rotate(-35 24 24)">
      <circle cx="24" cy="24" r="20" fill={accent} />
      <path d="M7 14Q24 30 41 14M7 34Q24 18 41 34" fill="none" strokeWidth="3" stroke={white} />
    </g>
  ),
  basketball: (
    <g transform="rotate(28 24 24)" fill="none">
      <circle cx="24" cy="24" r="20" fill={accent} />
      <path d="M24 4V44M4 24H44M11 9Q26 24 11 39M37 9Q22 24 37 39" />
    </g>
  ),
  pickleball: (
    <g transform="rotate(32 24 24)">
      <circle cx="24" cy="24" r="20" fill={accent} />
      {[[18, 12], [30, 12], [11, 24], [24, 24], [37, 24], [18, 36], [30, 36]].map(([x, y]) =>
        <circle key={`${x}-${y}`} cx={x} cy={y} r="3.6" fill={ink} stroke="none" />)}
    </g>
  ),
};

export function Equipment({ sport }: { sport: Sport }) {
  return (
    <svg data-sport={sport} width="36" height="36" viewBox="0 0 48 48" aria-hidden
      stroke={ink} strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round">
      {equipment[sport]}
    </svg>
  );
}
