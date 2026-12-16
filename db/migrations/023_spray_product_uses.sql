-- What each spray product is used for, in the growers' own words ("mildew", "rust", "aphids").
-- The list is theirs to grow: any new word typed on a product is added to it.
-- spray_products.kind stays as the broad type (insects and mites / diseases / ...) that the
-- group rotation warning needs; these uses are the everyday words shown to people.
CREATE TABLE spray_uses (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_by  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX spray_uses_name ON spray_uses (lower(name));

CREATE TABLE spray_product_uses (
  product_id  INTEGER NOT NULL REFERENCES spray_products(id) ON DELETE CASCADE,
  use_id      INTEGER NOT NULL REFERENCES spray_uses(id),
  position    INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (product_id, use_id)
);

-- Starting point: the pests and diseases each product was sprayed for in the old log,
-- with the usual spellings tidied ("milldew" -> mildew, "apids" -> aphids). Wetting agents
-- and oils in a tank mix don't get the mix's target.
CREATE TEMP TABLE seed_uses ON COMMIT DROP AS
SELECT product_id, w, count(*) AS n
FROM (
  SELECT m.product_id, p.kind,
    CASE
      WHEN x ~ '^(mill?dew|mildow|mildew)$' THEN 'mildew'
      WHEN x ~ '^powdery( mill?dew| mildow)?$' THEN 'powdery mildew'
      WHEN x ~ '^downy' THEN 'downy mildew'
      WHEN x ~ '^botryti' THEN 'botrytis'
      WHEN x ~ '^(fungus )?g?nats$' THEN 'fungus gnats'
      WHEN x = 'root aphids' THEN 'root aphids'
      WHEN x ~ '^a?p?h?ids$' OR x IN ('aphid', 'apids') THEN 'aphids'
      WHEN x ~ '^spider mites?$' THEN 'spider mite'
      WHEN x ~ '^broad ?mites?$' THEN 'broad mite'
      WHEN x ~ '^mealy ?bugs?$' THEN 'mealybug'
      WHEN x ~ '^shore ?fl(y|ies)$' THEN 'shore flies'
      WHEN x ~ '^white ?fl(y|ies)$' THEN 'whitefly'
      WHEN x ~ '^phyto' THEN 'phytophthora'
      WHEN x ~ '^flea beetles?$' THEN 'flea beetles'
      WHEN x ~ '^caterpillars?$' THEN 'caterpillars'
      WHEN x ~ '^weevils?$' THEN 'weevils'
      WHEN x = 'fungicide treatment' THEN 'fungal diseases'
      WHEN x = 'pgr' THEN 'growth control'
      ELSE x
    END AS w
  FROM spray_applications a
  JOIN spray_mix m ON m.application_id = a.id
  JOIN spray_products p ON p.id = m.product_id AND p.kind <> 'other'
  CROSS JOIN LATERAL regexp_split_to_table(regexp_replace(coalesce(a.target, ''), '[;:)(?`.]+|\s+and\s+|\s*&\s*', ',', 'gi'), '\s*,\s*') AS t(raw)
  CROSS JOIN LATERAL (SELECT lower(trim(raw)) AS x) xx
) t
WHERE length(w) > 2 AND w NOT IN ('etc', 'other', 'recharge', 'mites')
  -- In a mixed tank, a fungicide only takes the disease words and an insecticide the pest words.
  AND CASE
        WHEN kind = 'diseases' THEN w IN ('mildew', 'powdery mildew', 'downy mildew', 'botrytis', 'rust', 'septoria leaf spot', 'fungal diseases', 'phytophthora', 'pythium')
        WHEN kind = 'insects and mites' THEN w NOT IN ('mildew', 'powdery mildew', 'downy mildew', 'botrytis', 'rust', 'septoria leaf spot', 'fungal diseases', 'phytophthora', 'pythium', 'weed control', 'growth control')
        ELSE TRUE
      END
GROUP BY 1, 2;

INSERT INTO spray_uses (name, created_by) SELECT DISTINCT w, 'import' FROM seed_uses ON CONFLICT DO NOTHING;
INSERT INTO spray_product_uses (product_id, use_id, position)
SELECT s.product_id, u.id, row_number() OVER (PARTITION BY s.product_id ORDER BY s.n DESC, s.w)
FROM seed_uses s JOIN spray_uses u ON lower(u.name) = s.w
ON CONFLICT DO NOTHING;
