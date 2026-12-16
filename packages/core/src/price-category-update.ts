import { priceCategories, priceCategoryTicketTypes, ticketTypes, type Transaction } from '@tix/db';
import { and, eq } from 'drizzle-orm';

export interface PriceCategoryUpdateValues {
  name: string;
  description: string | null;
  color: string;
  maxTicketsPerOrder: number | null;
  sortOrder: number;
  basePrice: number;
  isActive: boolean;
  bestAvailableEnabled: boolean;
}

/**
 * Updates a price category inside the caller's transaction (event row already locked).
 *
 * Narrow auto-offering: categories created from a seating plan (new event, plan replace / plan
 * import / event import) carry a price of 0 and no matrix rows. When such a category gets its first
 * price (old price 0, new price above 0) it becomes sellable at once:
 *  - inactive: set active and offered in every tariff of the event (missing matrix rows only),
 *  - active without any matrix row: offered in every tariff of the event.
 * Existing rows are never touched. An active category that already has rows, and a deliberately
 * deactivated category that already had a price, are left alone.
 *
 * Returns `null` when the category does not exist, else whether it was auto-activated (`activated`)
 * and whether matrix rows were added for it (`offered`).
 */
export async function updatePriceCategoryTx(
  tx: Transaction,
  eventId: string,
  categoryId: string,
  values: PriceCategoryUpdateValues,
): Promise<{ activated: boolean; offered: boolean; values: PriceCategoryUpdateValues } | null> {
  const [before] = await tx
    .select({ basePrice: priceCategories.basePrice, isActive: priceCategories.isActive })
    .from(priceCategories)
    .where(and(eq(priceCategories.id, categoryId), eq(priceCategories.eventId, eventId)))
    .for('update');
  if (!before) return null;

  const firstPrice = before.basePrice === 0 && values.basePrice > 0;
  const activated = firstPrice && !before.isActive;
  const next = activated ? { ...values, isActive: true } : values;
  await tx
    .update(priceCategories)
    .set(next)
    .where(and(eq(priceCategories.id, categoryId), eq(priceCategories.eventId, eventId)));

  let offered = false;
  const hasNoRows = async () =>
    (
      await tx
        .select({ id: priceCategoryTicketTypes.ticketTypeId })
        .from(priceCategoryTicketTypes)
        .where(eq(priceCategoryTicketTypes.priceCategoryId, categoryId))
        .limit(1)
    ).length === 0;
  if (firstPrice && (activated || (await hasNoRows()))) {
    const types = await tx
      .select({ id: ticketTypes.id })
      .from(ticketTypes)
      .where(eq(ticketTypes.eventId, eventId));
    if (types.length > 0) {
      const added = await tx
        .insert(priceCategoryTicketTypes)
        .values(types.map((t) => ({ priceCategoryId: categoryId, ticketTypeId: t.id })))
        .onConflictDoNothing()
        .returning({ id: priceCategoryTicketTypes.ticketTypeId });
      offered = added.length > 0;
    }
  }
  return { activated, offered, values: next };
}
