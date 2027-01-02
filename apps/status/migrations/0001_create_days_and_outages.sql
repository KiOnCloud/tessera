CREATE TABLE day (
  day TEXT NOT NULL,
  service TEXT NOT NULL,
  checks INTEGER NOT NULL,
  failed INTEGER NOT NULL,
  checked_at INTEGER NOT NULL,
  PRIMARY KEY (day, service)
) WITHOUT ROWID;

CREATE TABLE outage (
  service TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  PRIMARY KEY (service, started_at)
) WITHOUT ROWID;

CREATE UNIQUE INDEX outage_open_idx ON outage (service) WHERE ended_at IS NULL;
