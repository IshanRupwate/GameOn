# GameOn development instructions

## Current GameOn brief

- GameOn helps players find sports venues, reserve courts and pitches, and manage their bookings. Use GameOn as the brand reference.
- Use Barlow Condensed Bold for headings and Rubik for body copy. Use sharp edges for booking controls.
- Match each sport to its equipment and playing surface. Badminton uses court green and shuttlecock yellow. Cricket uses pitch green and leather-ball red. For football use turf green and white, for tennis clay and ball yellow, for basketball burnt orange and ball orange, and for pickleball court teal and lime. Keep sport labels alongside equipment icons.
- The distinctive element is a mini-map of the selected court. Keep it visible during checkout and confirmation, update the pin on selection, and label fictional locations as demos.
- On My Bookings, use the oversized day as the main detail of each reservation. Show bookings for all sports, with the sport’s equipment and colors on each entry.
- Headline and key claims are TBD. “Up for game ?” is a candidate for discussion. Keep functional labels in place until the final copy is approved.

## Website brief for future work

Build a website for [product, what it does, who it's for].

**WARNING** Do not give me the safe, average design. Every visual and copy choice must be a deliberate decision you can justify for THIS product.

### Constraints

- Reference brand: [one brand]. Borrow its restraint and hierarchy, not its logo or exact layout.
- Fonts: [heading font] + [body font]. No others.
- Colors: [color 1] and [color 2], plus off-white/near-black neutrals.
- One deliberate unusual choice per page: [e.g. asymmetric grid / oversized number / serif headline]. Build the page around it.

### Banned

- Centered hero with headline, one-line subhead and two buttons
- Three feature cards with icons in a row
- Gradients, purple/blue "tech" palettes, Inter
- Rounding everything (pick one radius rule, default sharp)
- Identical spacing between all sections
- "unlock", "seamless", "elevate", "supercharge", "empower", "revolutionize", or similar filler
- Invented stats, testimonials or client logos

### Hierarchy

- Each screen has one obvious focal point.
- Group related things tightly and separate unrelated things widely.
- Make the most important element dramatically bigger, not slightly.

### Copy (use exactly as written)

- Headline: [your headline, with a concrete outcome or number]
- Key claims: [2-3 specific facts: numbers, names, results]

If anything else needs copy, keep it plain and specific.

### Process

1. If any bracket above is empty, ask me. Don't guess.
2. Before coding, describe the layout in 5 lines and name the one risky choice.
3. After coding, check the result against the BANNED list and fix violations. Don't swap a banned default for another cliché (e.g. cream background + serif + terracotta, or black + neon accent).

## Engineering guidelines

- Read [the architecture](docs/architecture.md) and inspect existing routes, components, migrations, and tests before changing a workflow. Keep API contracts and setup instructions current.
- Write strict TypeScript. Validate external data with Zod, narrow unknown errors, and reuse existing types. Use descriptive names, small functions, and comments that explain business rules or failure cases.
- Keep React state local to the controls that own it. Use TanStack Query for remote data. Include every selection that affects a response in its query key. Cancel stale requests and refresh related data after writes.
- Use semantic controls with labels, visible focus, keyboard navigation, and accessible feedback. Test loading, empty, failure, and success states at phone and desktop widths. Preserve the player's choices where recovery permits.
- Validate inputs at the API boundary. Resolve identity on the server, scope private records to the player, and calculate charges from stored rates in integer minor units. Keep secrets and session tokens out of logs and client bundles.
- Interpret calendar dates and operating hours in the venue's time zone. Store absolute instants and use half-open intervals. Share scheduling rules between availability and booking validation.
- Use parameterized SQL and additive, versioned migrations. Preserve existing data and make seed scripts repeatable. Keep the PostgreSQL exclusion constraint as the final check for overlapping reservations.
- Use one checked-out database client per transaction. Save the booking, history, and idempotent response atomically. Roll back on errors and release the connection in all paths. Distinguish conflicts from transient failures with stable error codes.
- Run `npm run typecheck` and `npm run build` from the repository root. Test scheduling changes against real PostgreSQL using independent requests for contention. Include adjacent intervals, partial overlaps, duplicate submissions, invalid times, and time-zone boundaries.
- Keep changes focused. Use the existing npm workspaces and lockfile, add dependencies only when needed, and report what you verified and any remaining gaps.
