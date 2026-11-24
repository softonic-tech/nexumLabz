-- Le nom espagnol identifie la version relue et un nom néerlandais déjà saisi garde la priorité.
UPDATE category c
SET name = jsonb_set(c.name, '{nl}', to_jsonb(tr.nl))
FROM (VALUES
  ('85ed980c-9d17-4118-a4de-16a6dffe7a14', 'Esenciales', 'Basisassortiment'),
  ('0450bed6-4e76-430a-b605-25f298eb32bb', 'Metabólico', 'Stofwisseling'),
  ('29a94e6d-b6f6-4385-bfac-3b0b534b0b5c', 'Ciencia de la piel', 'Huidonderzoek'),
  ('53fd0882-cd08-42ac-b746-6bd4d60200dd', 'Nootrópicos', 'Nootropica'),
  ('a20a6daf-a585-49f8-ab29-09ceeb8ef0f9', 'Longevidad', 'Levensduur'),
  ('c307bd81-14af-4539-bd36-cf363964d458', 'Miociencia', 'Spieronderzoek'),
  ('b9007831-4349-4cc0-9e78-8f7358143f43', 'Investigación de tejidos', 'Weefselonderzoek'),
  ('e2ba186c-fdbf-4233-9ebd-94b662a78754', 'Packs', 'Bundels')
) AS tr(id, es, nl)
WHERE c.id = tr.id::uuid AND c."deletedAt" IS NULL
  AND c.name->>'es' = tr.es AND coalesce(c.name->>'nl', '') = '';
