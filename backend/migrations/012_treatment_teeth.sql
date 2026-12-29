-- Teeth of a treatment are chosen on the same chart as laboratory work, so they need the same room.
ALTER TABLE treatments ALTER COLUMN tooth_number TYPE VARCHAR(160);
