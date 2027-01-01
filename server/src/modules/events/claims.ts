import { can } from '@msr/shared/permissions';
import type { ClaimInput } from '@msr/shared/schemas/event';
import { query, queryOne } from '../../db/pool';
import { conflict, forbidden, notFound } from '../../lib/httpError';
import type { ProjectContext } from '../projects/access';

interface RefusalRow {
  holder: string | null;
  guest: string | null;
  is_mine: boolean;
  is_declined: boolean;
}

const ITEM = `
  FROM shopping_items i JOIN shopping_lists l ON l.id = i.list_id AND l.id = $2 AND l.project_id = $3`;
const GUEST = 'g.project_id = $3 AND CASE WHEN $5::uuid IS NULL THEN g.user_id = $4 ELSE g.id = $5 END';
const CLAIM = `
  INSERT INTO item_claims (item_id, guest_id, brings, recipe_url)
  SELECT i.id, g.id, $7, $8 ${ITEM} JOIN event_guests g ON ${GUEST}
  WHERE i.id = $1 AND g.rsvp <> 'declined' AND ($6 OR g.user_id = $4)
  FOR SHARE OF g
  ON CONFLICT (item_id) DO UPDATE SET guest_id = EXCLUDED.guest_id, brings = EXCLUDED.brings, recipe_url = EXCLUDED.recipe_url
  WHERE item_claims.guest_id = EXCLUDED.guest_id OR ($6 AND $5::uuid IS NOT NULL)
  RETURNING item_id`;
const WHY_REFUSED = `
  SELECT coalesce(hu.name, h.name) AS holder, coalesce(gu.name, g.name) AS guest,
         coalesce(g.user_id = $4, false) AS is_mine, coalesce(g.rsvp = 'declined', false) AS is_declined
  ${ITEM}
  LEFT JOIN item_claims c ON c.item_id = i.id
  LEFT JOIN event_guests h ON h.id = c.guest_id
  LEFT JOIN users hu ON hu.id = h.user_id
  LEFT JOIN event_guests g ON ${GUEST}
  LEFT JOIN users gu ON gu.id = g.user_id
  WHERE i.id = $1`;
const RELEASE = `
  DELETE FROM item_claims c USING shopping_items i, shopping_lists l, event_guests g
  WHERE c.item_id = $1 AND i.id = c.item_id AND l.id = i.list_id AND l.id = $2 AND l.project_id = $3
    AND g.id = c.guest_id AND ($5 OR g.user_id = $4)`;
const STILL_CLAIMED = `
  SELECT c.item_id IS NOT NULL AS claimed ${ITEM} LEFT JOIN item_claims c ON c.item_id = i.id WHERE i.id = $1`;

const ITEM_NOT_FOUND = 'Item not found';

const canManage = (project: ProjectContext) => can(project.permissions, 'guests.manage');

const notYours = (project: ProjectContext, message: string) =>
  forbidden(`Your role (${project.roleName}) can't ${message}`, { missing: ['guests.manage'] });

export const claimItem = async (
  project: ProjectContext,
  listId: string,
  itemId: string,
  userId: string,
  input: ClaimInput,
) => {
  const target = [itemId, listId, project.id, userId, input.guestId ?? null];
  if (await queryOne(CLAIM, [...target, canManage(project), input.brings, input.recipeUrl])) return;
  const reason = await queryOne<RefusalRow>(WHY_REFUSED, target);
  if (!reason) throw notFound(ITEM_NOT_FOUND);
  if (!reason.guest) throw notFound('Guest not found');
  if (!reason.is_mine && !canManage(project)) throw notYours(project, 'choose what others bring');
  if (reason.is_declined)
    throw conflict(
      reason.is_mine
        ? "You answered that you can't come. Change your answer to bring something."
        : `${reason.guest} isn't coming`,
    );
  throw conflict(`${reason.holder ?? 'Someone'} already brings this`);
};

export const releaseItem = async (
  project: ProjectContext,
  listId: string,
  itemId: string,
  userId: string,
) => {
  await query(RELEASE, [itemId, listId, project.id, userId, canManage(project)]);
  const item = await queryOne<{ claimed: boolean }>(STILL_CLAIMED, [itemId, listId, project.id]);
  if (!item) throw notFound(ITEM_NOT_FOUND);
  if (item.claimed) throw notYours(project, 'free what others bring');
};
