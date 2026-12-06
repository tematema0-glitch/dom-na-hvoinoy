BEGIN;

DO $$
BEGIN
  IF current_database() <> 'hvoinoy_signature' THEN
    RAISE EXCEPTION 'Signature fixture requires an isolated hvoinoy_signature database';
  END IF;
END $$;

INSERT INTO settings (key, value) VALUES (
  'pricing',
  '{"weekday":20000,"friday":25000,"saturday":30000,"dates":{"2026-12-27":33000,"2026-12-28":33000,"2026-12-29":33000,"2026-12-30":33000,"2026-12-31":20000}}'
)
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

INSERT INTO calendar_blocks (id, arrival, departure, note, kind) VALUES
  ('qa-28', '2026-12-28', '2026-12-29', 'Signature fixture', 'blocked'),
  ('qa-31', '2026-12-31', '2027-01-01', 'Signature fixture', 'blocked')
ON CONFLICT (id) DO NOTHING;

INSERT INTO members (id, name, phone, code) VALUES
  ('qa-referrer', 'QA Referrer', '70000000123', 'QATEST')
ON CONFLICT (id) DO NOTHING;

COMMIT;
