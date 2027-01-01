import { PLAN_META, minimumPlan, planAllows, type ProjectModule } from '@msr/shared/modules';
import type { ShopState } from '@msr/shared/types';

export type ModuleAccess = 'plan' | 'pack' | 'locked';

export const packLeft = (shop: ShopState, module: ProjectModule) =>
  shop.packs.find((pack) => pack.module === module)?.projectsLeft ?? 0;

export const planHasRoom = (shop: ShopState) =>
  shop.plan.projectsUsed < PLAN_META[shop.plan.tier].projectsPerYear;

const eventFits = (shop: ShopState, module: ProjectModule) =>
  module !== 'event' || shop.plan.activeEvents < (PLAN_META[shop.plan.tier].activeEvents ?? Infinity);

export const moduleAccess = (shop: ShopState, module: ProjectModule): ModuleAccess =>
  planAllows(shop.plan.tier, module) && planHasRoom(shop) && eventFits(shop, module)
    ? 'plan'
    : packLeft(shop, module) > 0
      ? 'pack'
      : 'locked';

export const lockedLabel = (shop: ShopState, module: ProjectModule) => {
  if (!planAllows(shop.plan.tier, module)) return `Needs ${PLAN_META[minimumPlan(module)].label}`;
  return planHasRoom(shop) ? 'One active at a time' : 'Yearly limit reached';
};
