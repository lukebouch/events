-- Which part of the picture the 3:1 banner shows, as a CSS object-position percentage. 50 is the middle.
ALTER TABLE events ADD COLUMN image_position INTEGER NOT NULL DEFAULT 50;
