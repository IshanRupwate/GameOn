import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatInTimeZone } from "date-fns-tz";
import { Suspense, useState } from "react";
import { Button } from "@/components/ui/button";
import { BookingError, cancelBooking, listBookings, refreshBookings, type Booking } from "./booking-api";
import { CourtMap, price, TimePicker } from "./reservation";
import { Equipment, sports } from "./sports";

const tabs = ["upcoming", "completed", "cancelled"] as const;
type Tab = (typeof tabs)[number];
type Editor = { action: "cancel" | "move"; original: Booking; key: string };

function group(booking: Booking): Tab {
  return booking.phase === "in_progress" ? "upcoming" : booking.phase;
}

function ChangeTime({ original, onMoved }: { original: Booking; onMoved: () => void }) {
  const { court, venue, startAt, endAt } = original;
  const [date, setDate] = useState(() => formatInTimeZone(startAt, venue.timezone, "yyyy-MM-dd"));
  const [minutes, setMinutes] = useState(() => (Date.parse(endAt) - Date.parse(startAt)) / 60000);

  return (
    <section className="schedule" aria-label="Reschedule">
      <div className="venue-overview">
        <div>
          <h3>Choose a new time</h3>
          <p>Your original time stays reserved until you confirm a different time or duration.</p>
          <p>{court.name} · {price(court.hourlyPriceMinor)}/hr</p>
        </div>
        <Suspense fallback={<p role="status">Loading map…</p>}>
          <CourtMap venue={venue} court={court} />
        </Suspense>
      </div>
      <TimePicker original={original} onMoved={onMoved} court={court} venue={venue}
        date={date} setDate={setDate} minutes={minutes} setMinutes={setMinutes} />
    </section>
  );
}

function Summary({ item }: { item: Booking }) {
  const { court, venue, startAt, endAt } = item;
  const format = (pattern: string) => formatInTimeZone(startAt, venue.timezone, pattern);
  return (
    <>
      <time className="ticket-date" dateTime={startAt}>
        <strong>{format("dd")}</strong>
        <span>{format("EEE")}<br />{format("MMM yyyy")}</span>
      </time>
      <div className="ticket-info">
        <span><Equipment sport={court.sport} />{sports[court.sport].label} · {court.name}</span>
        <h2>{venue.name}</h2>
        <p>{venue.address}, {venue.city}</p>
      </div>
      <div className="ticket-time">
        <strong>{format("h:mm a")} – {formatInTimeZone(endAt, venue.timezone, "h:mm a")}</strong>
        <p>{venue.timezone.replaceAll("_", " ")} · {price(item.amountMinor)}</p>
        {item.phase === "in_progress" && <strong>In progress</strong>}
      </div>
    </>
  );
}

export function MyBookings({ pending, find }: { pending: boolean; find: () => void }) {
  const [tab, setTab] = useState<Tab>("upcoming");
  const [editor, setEditor] = useState<Editor>();
  const [notice, setNotice] = useState("");
  const cache = useQueryClient();
  const list = useQuery({
    queryKey: ["bookings", "me"],
    queryFn: ({ signal }) => listBookings(signal),
    staleTime: 0,
    gcTime: 0,
    refetchInterval: 30_000,
  });
  const items = list.data ?? [];
  const shown = items.filter((item) => group(item) === tab);
  if (tab !== "upcoming") shown.reverse();

  const cancel = useMutation({
    mutationKey: ["reserve", "cancel"],
    mutationFn: cancelBooking,
    onSuccess: () => {
      setEditor(undefined);
      setTab("cancelled");
      setNotice("Booking cancelled. The time is available to other players.");
      refreshBookings(cache);
    },
    onError: () => refreshBookings(cache),
  });

  function close() {
    setEditor(undefined);
    setNotice("");
    cancel.reset();
  }

  return (
    <>
      <h1>My Bookings</h1>
      <div className="booking-tabs" role="group" aria-label="Booking status">
        {tabs.map((name) => (
          <button key={name} aria-pressed={name === tab} disabled={pending}
            onClick={() => { close(); setTab(name); }}>
            {name} <span>{items.filter((item) => group(item) === name).length}</span>
          </button>
        ))}
      </div>
      {notice && <p className="notice" role="status">{notice}</p>}
      {list.isPending ? <p role="status">Loading bookings…</p> : list.isError ? (
        <div role="alert">We couldn’t load your bookings. <Button onClick={() => void list.refetch()}>Try again</Button></div>
      ) : !shown.length ? (
        <section className="empty-bookings">
          <h2>No {tab} bookings</h2>
          <p>Bookings for all sports appear here for this browser’s demo session.</p>
          <Button onClick={find}>Find a venue</Button>
        </section>
      ) : shown.map((item) => {
        const editing = editor?.original.id === item.id ? editor : undefined;
        const changed = editing && (editing.original.startAt !== item.startAt || editing.original.endAt !== item.endAt);
        return (
          <article key={item.id} data-sport={item.court.sport} className="ticket">
            <div className="ticket-body">
              <Summary item={item} />
              {item.phase === "upcoming" && (
                <div className="ticket-actions">
                  {editing ? (
                    <Button variant="outline" disabled={pending} onClick={close}>Keep booking</Button>
                  ) : (
                    <>
                      <Button disabled={pending} onClick={() => {
                        close();
                        setEditor({ action: "move", original: item, key: crypto.randomUUID() });
                      }}>Reschedule</Button>
                      <button className="min-h-11 underline" disabled={pending} onClick={() => {
                        close();
                        setEditor({ action: "cancel", original: item, key: crypto.randomUUID() });
                      }}>Cancel booking</button>
                    </>
                  )}
                </div>
              )}
            </div>
            {changed ? <p role="alert" className="notice">The booking changed. Review the latest time before trying again.</p>
              : item.phase === "upcoming" && editing && (editing.action === "move" ? (
                <ChangeTime original={editing.original} onMoved={() => {
                  setEditor(undefined);
                  setNotice("Booking rescheduled. Your new time is confirmed.");
                }} />
              ) : (
                <section className="cancel-confirm">
                  <div>
                    <h3>Cancel this booking?</h3>
                    <p>Other players will be able to reserve this time.</p>
                  </div>
                  <Button disabled={pending} onClick={() => cancel.mutate(editing)}>
                    {cancel.isPending ? "Cancelling…" : "Confirm cancellation"}
                  </Button>
                  {cancel.isError && <p role="alert">{cancel.error instanceof BookingError
                    ? cancel.error.message : "We couldn’t verify the cancellation. Try again."}</p>}
                </section>
              ))}
          </article>
        );
      })}
    </>
  );
}
