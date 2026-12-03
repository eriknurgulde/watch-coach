-- loadSamples() filters on s (cron runs it every 15 min); without this index each run read the whole table.
CREATE INDEX IF NOT EXISTS idx_samples_s ON samples(s);
