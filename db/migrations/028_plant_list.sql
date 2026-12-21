-- The Plant List in the app (Plant List Reference in Liner Sales).
-- Preferred propagation belongs to the plant, not to each size: s = seed, c = cuttings,
-- b = both (seed or cuttings), sp = split. The #/ (plants per plug) stays per size, from seed
-- (per_seed) and from cuttings or splits (per_cutting).
ALTER TABLE plants ADD COLUMN prop TEXT CHECK (prop IN ('s', 'c', 'b', 'sp'));

-- "2c" in the sheet meant cuttings at 2 per plug.
UPDATE plant_sizes SET per_cutting = COALESCE(per_cutting, 2), prop = 'c' WHERE lower(trim(prop)) = '2c';

-- Take each plant's prop from its sizes: the one used on most sizes (tray sizes before FLEX on a tie).
UPDATE plants p SET prop = x.prop
FROM (SELECT DISTINCT ON (plant_id) plant_id, prop
      FROM (SELECT plant_id, lower(trim(prop)) AS prop, COUNT(*) AS n, COUNT(*) FILTER (WHERE size <> 'FLEX') AS sized
            FROM plant_sizes WHERE lower(trim(prop)) IN ('s', 'c', 'b', 'sp') GROUP BY 1, 2) t
      ORDER BY plant_id, n DESC, sized DESC, prop) x
WHERE x.plant_id = p.id;

-- Some sheet rows have the #/ typed in the other column (a seed plant with its number under
-- cuttings, a split plant with its number under seed). Move it to the plant's own column,
-- unless someone has already changed that plant's #/ in the app.
UPDATE plant_sizes z SET per_seed = z.per_cutting, per_cutting = NULL
FROM plants p
WHERE p.id = z.plant_id AND p.prop = 's' AND z.per_seed IS NULL AND z.per_cutting IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM change_log h WHERE h.entity = 'plant' AND h.entity_id = p.id AND h.field LIKE '#/ per plug%');
UPDATE plant_sizes z SET per_cutting = z.per_seed, per_seed = NULL
FROM plants p
WHERE p.id = z.plant_id AND p.prop IN ('c', 'sp') AND z.per_cutting IS NULL AND z.per_seed IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM change_log h WHERE h.entity = 'plant' AND h.entity_id = p.id AND h.field LIKE '#/ per plug%');

ALTER TABLE plant_sizes DROP COLUMN prop;

-- "Zinco" is a customer, not a kind of plant.
UPDATE plants SET category = NULL WHERE category NOT IN ('Perennial', 'Grass', 'Groundcover');
