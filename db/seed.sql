INSERT INTO venues (slug, name, address, city, timezone, amenities)
VALUES
    ('rally-yard', 'Rally Yard', 'Baner', 'Pune', 'Asia/Kolkata', ARRAY['Parking', 'Changing rooms']),
    ('shuttle-house', 'Shuttle House', 'Kothrud', 'Pune', 'Asia/Kolkata', ARRAY['Racket rentals', 'Water station']),
    ('baseline-hall', 'Baseline Hall', 'Viman Nagar', 'Pune', 'Asia/Kolkata', ARRAY['Parking', 'Racket rentals']),
    ('crease-club', 'Crease Club', 'Wakad', 'Pune', 'Asia/Kolkata', ARRAY['Bowling machine', 'Bat rentals', 'Floodlights']),
    ('five-a-side-yard', 'Five-a-Side Yard', 'Kharadi', 'Pune', 'Asia/Kolkata', ARRAY['Football rentals', 'Changing rooms', 'Floodlights']),
    ('deuce-park', 'Deuce Park', 'Aundh', 'Pune', 'Asia/Kolkata', ARRAY['Racket rentals', 'Practice wall', 'Water station']),
    ('hoop-house', 'Hoop House', 'Hadapsar', 'Pune', 'Asia/Kolkata', ARRAY['Basketball rentals', 'Lockers', 'Showers']),
    ('kitchen-line', 'Kitchen Line', 'Koregaon Park', 'Pune', 'Asia/Kolkata', ARRAY['Paddle rentals', 'Loaner balls', 'Parking'])
ON CONFLICT (slug) DO NOTHING;

-- Fictional court pins within the named Pune neighbourhoods.
WITH demo(venue_slug, court_name, sport, price, lat, lng) AS (VALUES
    ('rally-yard', 'Court 1', 'badminton', 45000, 18.55966, 73.77994),
    ('rally-yard', 'Court 2', 'badminton', 50000, 18.55977, 73.77994),
    ('shuttle-house', 'Court 1', 'badminton', 35000, 18.50740, 73.80765),
    ('shuttle-house', 'Court 2', 'badminton', 40000, 18.50740, 73.80777),
    ('baseline-hall', 'Court 1', 'badminton', 60000, 18.56653, 73.91224),
    ('rally-yard', 'Box cricket 1', 'cricket', 90000, 18.56012, 73.77985),
    ('rally-yard', 'Box cricket 2', 'cricket', 100000, 18.56012, 73.78017),
    ('baseline-hall', 'Practice nets', 'cricket', 55000, 18.56652, 73.91256),
    ('crease-club', 'Practice lane', 'cricket', 40000, 18.59848, 73.76211),
    ('crease-club', 'Box cricket turf', 'cricket', 110000, 18.59880, 73.76220),
    ('baseline-hall', '5-a-side turf', 'football', 120000, 18.56677, 73.91180),
    ('rally-yard', '7-a-side turf', 'football', 160000, 18.55933, 73.77951),
    ('five-a-side-yard', 'East turf', 'football', 100000, 18.55165, 73.94710),
    ('five-a-side-yard', 'Covered turf', 'football', 135000, 18.55165, 73.94668),
    ('five-a-side-yard', 'West turf', 'football', 100000, 18.55165, 73.94626),
    ('baseline-hall', 'Clay court', 'tennis', 80000, 18.56626, 73.91214),
    ('shuttle-house', 'Hard court', 'tennis', 65000, 18.50772, 73.80778),
    ('deuce-park', 'Clay court 1', 'tennis', 75000, 18.55890, 73.80782),
    ('deuce-park', 'Clay court 2', 'tennis', 75000, 18.55890, 73.80802),
    ('deuce-park', 'Synthetic court', 'tennis', 55000, 18.55890, 73.80822),
    ('rally-yard', 'Full court', 'basketball', 110000, 18.55955, 73.78031),
    ('baseline-hall', 'Half court', 'basketball', 50000, 18.56622, 73.91248),
    ('hoop-house', 'Indoor court', 'basketball', 95000, 18.50267, 73.93215),
    ('hoop-house', 'Outdoor court', 'basketball', 70000, 18.50267, 73.93238),
    ('hoop-house', '3x3 court', 'basketball', 45000, 18.50267, 73.93261),
    ('shuttle-house', 'Pickleball 1', 'pickleball', 40000, 18.50761, 73.80743),
    ('shuttle-house', 'Pickleball 2', 'pickleball', 45000, 18.50748, 73.80743),
    ('rally-yard', 'Pickleball 1', 'pickleball', 55000, 18.55978, 73.78032),
    ('kitchen-line', 'Open court', 'pickleball', 35000, 18.53661, 73.89451),
    ('kitchen-line', 'Covered court', 'pickleball', 50000, 18.53661, 73.89464)
), locations AS (
    SELECT venues.id AS venue_id, demo.* FROM demo JOIN venues ON venues.slug = demo.venue_slug
), inserted AS (
    INSERT INTO courts (venue_id, name, sport, hourly_price_minor, latitude, longitude)
    SELECT venue_id, court_name, sport, price, lat, lng FROM locations
    ON CONFLICT (venue_id, name) DO UPDATE
    SET latitude = excluded.latitude, longitude = excluded.longitude
    WHERE courts.latitude IS NULL AND courts.sport = excluded.sport
    RETURNING id
), demo_courts AS (
    SELECT id FROM inserted
    UNION
    SELECT c.id FROM courts c JOIN locations l
        ON c.venue_id = l.venue_id AND c.name = l.court_name AND c.sport = l.sport
)
INSERT INTO operating_hours (court_id, weekday, opening_time, closing_time)
SELECT demo_courts.id, days.weekday, time '06:00', time '22:00'
FROM demo_courts CROSS JOIN generate_series(0, 6) AS days(weekday)
ON CONFLICT (court_id, weekday, opening_time) DO NOTHING;
