import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatInTimeZone } from "date-fns-tz";
import { Check, MapPin } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { Button } from "@/components/ui/button";
import { BookingError, getAvailability, reserveCourt, refreshBookings, type Booking, type Slot } from "./booking-api";
import { listCourts, type Court, type Venue } from "./venues-api";
import { spaces, sports, type Sport } from "./sports";

export const CourtMap = lazy(() => import("./court-map"));

const money = new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", minimumFractionDigits: 0,
});

export function price(paise: number) {
  return money.format(paise / 100);
}

type ReservationProps = { venue: Venue; sport: Sport; pending: boolean };

export function Reservation({ venue, sport, pending }: ReservationProps) {
  const { space } = sports[sport];
  const [courtId, setCourtId] = useState("");
  const [date, setDate] = useState(() => formatInTimeZone(new Date(), venue.timezone, "yyyy-MM-dd"));
  const [minutes, setMinutes] = useState(60);
  const courts = useQuery({
    queryKey: ["courts", sport, venue.id],
    queryFn: ({ signal }) => listCourts(sport, venue.id, signal),
  });
  const court = courts.data?.find((item) => item.id === courtId) ?? courts.data?.[0];

  return (
    <section aria-label={sport + " reservation"} className="schedule">
      <div className="venue-overview">
        <div>
          <h2>{venue.name}</h2>
          <p className="flex items-center gap-1"><MapPin size={15} aria-hidden />{venue.address}, {venue.city}</p>
          <p>{venue.amenities.join(" · ")}</p>
          {court && (
            <fieldset className="choices" disabled={pending}>
              <legend className="capitalize">{space}</legend>
              {courts.data?.map((item) => (
                <button key={item.id} aria-pressed={court.id === item.id} onClick={() => setCourtId(item.id)}>
                  {item.name} · {price(item.hourlyPriceMinor)}/hr
                </button>
              ))}
            </fieldset>
          )}
        </div>
        {court && (
          <Suspense fallback={<p role="status">Loading map…</p>}>
            <CourtMap key={court.id} court={court} venue={venue} />
          </Suspense>
        )}
      </div>
      {courts.isPending && <p role="status">Loading {spaces(sport)}…</p>}
      {courts.isError && (
        <div role="alert">
          We couldn’t load the {spaces(sport)}. <Button onClick={() => void courts.refetch()}>Try again</Button>
        </div>
      )}
      {courts.isSuccess && !court && <p role="status">No {spaces(sport)} are listed for this venue.</p>}
      {court && (
        <TimePicker key={court.id} court={court} venue={venue}
          date={date} setDate={setDate} minutes={minutes} setMinutes={setMinutes} />
      )}
    </section>
  );
}

type PickerProps = {
  court: Court;
  venue: Booking["venue"];
  original?: Booking;
  onMoved?: () => void;
  date: string;
  setDate: (date: string) => void;
  minutes: number;
  setMinutes: (minutes: number) => void;
};

export function TimePicker({ court, venue, original, onMoved, date, setDate, minutes, setMinutes }: PickerProps) {
  const timezone = venue.timezone;
  const today = formatInTimeZone(new Date(), timezone, "yyyy-MM-dd");
  const [choice, setChoice] = useState<{ slot: Slot; key: string }>();
  const cache = useQueryClient();
  const queryKey = ["availability", court.id, date, original?.id];
  const schedule = useQuery({
    queryKey,
    enabled: !!date && date >= today,
    queryFn: ({ signal }) => getAvailability(court.id, date, signal, original?.id),
    staleTime: 0,
  });
  const slots = schedule.data?.slots.filter((slot) =>
    slot.minutes === minutes && !(original?.startAt === slot.startAt && original.endAt === slot.endAt),
  ) ?? [];
  const booking = useMutation({
    mutationKey: ["reserve"],
    mutationFn: reserveCourt,
    onSuccess: () => {
      setChoice(undefined);
      refreshBookings(cache);
      onMoved?.();
    },
    onError: (error) => {
      if (original && error instanceof BookingError && ["BOOKING_CHANGED", "BOOKING_STARTED", "SESSION_REQUIRED"].includes(error.code)) {
        refreshBookings(cache);
      }
      if (error instanceof BookingError && ["SLOT_UNAVAILABLE", "INVALID_INTERVAL"].includes(error.code)) {
        setChoice(undefined);
        void cache.invalidateQueries({ queryKey });
      }
    },
  });

  function clearSelection() {
    setChoice(undefined);
    booking.reset();
  }

  function time(value: string) {
    return formatInTimeZone(value, timezone, "h:mm a");
  }

  function summary(interval: Pick<Slot, "startAt" | "endAt" | "amountMinor">) {
    return (
      <>
        <strong>{venue.name} · {court.name}</strong>
        <p>{formatInTimeZone(interval.startAt, timezone, "EEE, d MMM yyyy")} · {time(interval.startAt)} – {time(interval.endAt)}</p>
        <strong>{price(interval.amountMinor)}</strong>
      </>
    );
  }

  if (booking.isSuccess && !original) {
    return (
      <div className="receipt" role="status">
        <h3 className="flex items-center gap-2"><Check aria-hidden />Booking confirmed</h3>
        {summary(booking.data)}
        <p>Booking ID {booking.data.id}</p>
        <p>Demo reservation. No payment was taken.</p>
        <Button onClick={clearSelection}>Book another time</Button>
      </div>
    );
  }

  return (
    <>
      <div className="date-row">
        <label>Date
          <input type="date" min={today} max="9999-12-31" value={date} disabled={booking.isPending}
            onChange={(event) => { setDate(event.target.value); clearSelection(); }} />
        </label>
        <fieldset className="choices" disabled={booking.isPending}>
          <legend>Duration</legend>
          {schedule.data?.durations.map((duration) => (
            <button key={duration} aria-pressed={minutes === duration}
              onClick={() => { setMinutes(duration); clearSelection(); }}>
              {duration} min
            </button>
          ))}
        </fieldset>
      </div>
      {!date || date < today ? <p role="alert">Choose today or a future date.</p> :
        schedule.isPending ? <p role="status">Checking availability…</p> :
        schedule.isError ? (
          <div role="alert">
            We couldn’t load times. <Button onClick={() => void schedule.refetch()}>Try again</Button>
          </div>
        ) : (
          <fieldset className="times" disabled={booking.isPending}>
            <legend>Start time · {timezone.replaceAll("_", " ")}</legend>
            {slots.map((slot) => (
              <button key={slot.startAt} disabled={!slot.available}
                aria-label={slot.available ? time(slot.startAt) : time(slot.startAt) + " already booked"}
                aria-pressed={choice?.slot.startAt === slot.startAt}
                onClick={() => {
                  booking.reset();
                  if (choice?.slot.startAt !== slot.startAt) setChoice({ slot, key: crypto.randomUUID() });
                }}>
                {time(slot.startAt)}
              </button>
            ))}
            {!slots.some((slot) => slot.available) &&
              <p role="status">No times left for this duration. Try another day or duration.</p>}
          </fieldset>
        )}
      {booking.isError && (
        <p className="notice" role="alert">
          {booking.error instanceof BookingError ? booking.error.message :
            "We couldn’t verify your reservation. Retry to check the same booking."}
        </p>
      )}
      {choice && (
        <div className="checkout">
          <div aria-live="polite">
            {summary(choice.slot)}
            <p>{original ? "New time and total · No payment required" : "Demo reservation · No payment required"}</p>
          </div>
          <Button disabled={booking.isPending} className="confirm-time"
            onClick={() => booking.mutate({ courtId: court.id, original, ...choice })}>
            {booking.isPending ? "Saving…" : booking.isError ? "Retry" :
              original ? "Confirm reschedule" : "Reserve " + sports[court.sport].space}
          </Button>
        </div>
      )}
    </>
  );
}
