-- Aperture del modulo per giorno UTC e pagina di provenienza.
CREATE TABLE signup_openings (
  day TEXT NOT NULL CHECK (date(day) IS NOT NULL AND day = date(day)),
  source TEXT NOT NULL CHECK (source IN ('home', 'guide', 'demo')),
  count INTEGER NOT NULL CHECK (count > 0),
  PRIMARY KEY (day, source)
) STRICT, WITHOUT ROWID;
