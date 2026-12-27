import { zodResolver } from "@hookform/resolvers/zod";
import { useIsMutating, useQuery } from "@tanstack/react-query";
import { ArrowRight, MapPin, Search } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Reservation, price } from "./reservation";
import { listVenues } from "./venues-api";
import { Equipment, spaces, sports, sportSchema, type Sport } from "./sports";
import { MyBookings } from "./my-bookings";

const searchFields = z.object({ search: z.string().trim().max(100) });

export function App() {
  const [sport, setSport] = useState<Sport>("badminton");
  const [showBookings, setShowBookings] = useState(false);
  const pending = useIsMutating({ mutationKey: ["reserve"] }) > 0;
  const find = () => setShowBookings(false);

  return (
    <div data-sport={sport}>
      <header className="masthead">
        <div>
          <strong><Equipment sport={sport} />GameOn</strong>
          <nav aria-label="Main">
            <button disabled={pending} aria-current={!showBookings ? "page" : undefined} onClick={find}>Find venues</button>
            <button disabled={pending} aria-current={showBookings ? "page" : undefined}
              onClick={() => setShowBookings(true)}>My Bookings</button>
          </nav>
          <span><MapPin size={17} aria-hidden /> Pune · Demo venues</span>
        </div>
      </header>
      <main>
        {showBookings ? <MyBookings pending={pending} find={find} /> : (
          <>
            <h1>Find a {sport} {sports[sport].space}</h1>
            <div className="sports" role="group" aria-label="Select sport">
              {sportSchema.options.map((item) => (
                <button key={item} disabled={pending} aria-pressed={sport === item}
                  onClick={() => setSport(item)}>
                  <Equipment sport={item} />{sports[item].label}
                </button>
              ))}
            </div>
            <Catalog key={sport} sport={sport} pending={pending} />
          </>
        )}
      </main>
    </div>
  );
}

function Catalog({ sport, pending }: { sport: Sport; pending: boolean }) {
  const { label, space } = sports[sport];
  const [search, setSearch] = useState("");
  const [venueId, setVenueId] = useState("");
  const form = useForm({ resolver: zodResolver(searchFields), defaultValues: { search: "" } });
  const catalog = useQuery({
    queryKey: ["venues", sport, search],
    queryFn: ({ signal }) => listVenues(sport, search, signal),
  });
  const selected = catalog.data?.find((venue) => venue.id === venueId) ?? catalog.data?.[0];

  return (
    <div className="booking-layout">
      <aside aria-label={label + " venues"}>
        <form onSubmit={form.handleSubmit((values) => setSearch(values.search))} role="search">
          <label htmlFor="venue-search">Venue or location</label>
          <div className="flex">
            <input id="venue-search" type="search" maxLength={100} placeholder="Try Baner"
              disabled={pending} {...form.register("search")} />
            <Button type="submit" disabled={pending} aria-label="Search"><Search size={19} aria-hidden /></Button>
          </div>
          {search && (
            <button className="mt-2 underline" type="button" disabled={pending}
              onClick={() => { form.reset(); setSearch(""); }}>
              Clear search
            </button>
          )}
        </form>
        {catalog.isPending && <p role="status">Loading venues…</p>}
        {catalog.isError && (
          <div role="alert">
            We couldn’t load venues. <Button onClick={() => void catalog.refetch()}>Try again</Button>
          </div>
        )}
        {catalog.isSuccess && !selected && <p role="status">No venues found.</p>}
        <div className="venues">
          {catalog.data?.map((venue) => (
            <button key={venue.id} disabled={pending} aria-pressed={venue.id === selected?.id}
              onClick={() => setVenueId(venue.id)}>
              <strong>{venue.name}</strong><ArrowRight size={19} aria-hidden />
              <span>{venue.address}, {venue.city}</span>
              <span>{venue.courtCount} {venue.courtCount === 1 ? space : spaces(sport)} · From {price(venue.fromPriceMinor)}/hr</span>
            </button>
          ))}
        </div>
      </aside>
      {selected && <Reservation sport={sport} key={selected.id} venue={selected} pending={pending} />}
    </div>
  );
}
