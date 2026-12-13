-- Keep imported values intact. NULL defers to the legacy value, while 0 is
-- an explicit unrated value. Ratings selected on the current scale are 1–5.
ALTER TABLE posts ADD COLUMN bitterness_rating INTEGER CHECK (bitterness_rating IS NULL OR (typeof(bitterness_rating) = 'integer' AND bitterness_rating BETWEEN 0 AND 5));
ALTER TABLE posts ADD COLUMN richness_rating INTEGER CHECK (richness_rating IS NULL OR (typeof(richness_rating) = 'integer' AND richness_rating BETWEEN 0 AND 5));
ALTER TABLE posts ADD COLUMN sweetness_rating INTEGER CHECK (sweetness_rating IS NULL OR (typeof(sweetness_rating) = 'integer' AND sweetness_rating BETWEEN 0 AND 5));
