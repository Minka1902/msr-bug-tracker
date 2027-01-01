ALTER TYPE project_kind ADD VALUE 'event';
ALTER TYPE project_module ADD VALUE 'event';

UPDATE project_roles SET permissions = permissions | 1048576 WHERE system_key IN ('owner', 'admin');

CREATE TABLE project_events (
  project_id uuid PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  calendar_event_id uuid NOT NULL UNIQUE REFERENCES calendar_events(id),
  type text NOT NULL CHECK (type IN ('meal', 'gathering', 'glamping', 'camping', 'hike')),
  meeting_point text NOT NULL DEFAULT '' CHECK (length(meeting_point) <= 300),
  link text,
  distance_km real CHECK (distance_km >= 0),
  climb_m integer CHECK (climb_m >= 0),
  difficulty text CHECK (difficulty IN ('easy', 'moderate', 'hard'))
);

CREATE TABLE event_guests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id uuid,
  name text CHECK (length(name) BETWEEN 1 AND 120),
  rsvp text NOT NULL DEFAULT 'pending' CHECK (rsvp IN ('pending', 'going', 'maybe', 'declined')),
  extra integer NOT NULL DEFAULT 0 CHECK (extra BETWEEN 0 AND 20),
  diet text NOT NULL DEFAULT '' CHECK (length(diet) <= 300),
  needs_ride boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, user_id),
  FOREIGN KEY (project_id, user_id) REFERENCES project_members(project_id, user_id) ON DELETE CASCADE,
  CHECK ((user_id IS NULL) <> (name IS NULL)),
  CHECK (user_id IS NOT NULL OR (rsvp IN ('going', 'declined') AND extra = 0))
);

CREATE TABLE item_claims (
  item_id uuid PRIMARY KEY REFERENCES shopping_items(id) ON DELETE CASCADE,
  guest_id uuid NOT NULL REFERENCES event_guests(id) ON DELETE CASCADE,
  brings text NOT NULL DEFAULT '' CHECK (length(brings) <= 120),
  recipe_url text
);

CREATE INDEX item_claims_guest_idx ON item_claims (guest_id);

ALTER TABLE tasks ADD COLUMN event_offset integer;

CREATE FUNCTION add_event_guest() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO event_guests (project_id, user_id, rsvp)
  SELECT p.id, u.id, CASE WHEN p.owner_id = u.id THEN 'going' ELSE 'pending' END
  FROM projects p JOIN users u ON u.id = NEW.user_id
  WHERE p.id = NEW.project_id AND p.module = 'event' AND u.agent_owner_id IS NULL;
  RETURN NULL;
END $$;

CREATE FUNCTION notify_item_claims() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('shopping_changes', project_id::text)
  FROM (SELECT DISTINCT g.project_id FROM changed c JOIN event_guests g ON g.id = c.guest_id) projects;
  RETURN NULL;
END $$;

CREATE TRIGGER project_members_guest AFTER INSERT ON project_members
  FOR EACH ROW EXECUTE FUNCTION add_event_guest();
CREATE TRIGGER item_claims_added AFTER INSERT ON item_claims
  REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION notify_item_claims();
CREATE TRIGGER item_claims_changed AFTER UPDATE ON item_claims
  REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION notify_item_claims();
CREATE TRIGGER item_claims_removed AFTER DELETE ON item_claims
  REFERENCING OLD TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION notify_item_claims();
