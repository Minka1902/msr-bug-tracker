CREATE FUNCTION notify_shopping_items() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('shopping_changes', project_id::text)
  FROM (SELECT DISTINCT l.project_id FROM changed c JOIN shopping_lists l ON l.id = c.list_id) projects;
  RETURN NULL;
END $$;

CREATE FUNCTION notify_shopping_list() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('shopping_changes', coalesce(NEW.project_id, OLD.project_id)::text);
  RETURN NULL;
END $$;

CREATE TRIGGER shopping_items_added AFTER INSERT ON shopping_items
  REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION notify_shopping_items();
CREATE TRIGGER shopping_items_changed AFTER UPDATE ON shopping_items
  REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION notify_shopping_items();
CREATE TRIGGER shopping_items_removed AFTER DELETE ON shopping_items
  REFERENCING OLD TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION notify_shopping_items();
CREATE TRIGGER shopping_lists_changed AFTER INSERT OR UPDATE OR DELETE ON shopping_lists
  FOR EACH ROW EXECUTE FUNCTION notify_shopping_list();
