/**
 * Footprint of the seating plan while it loads (view toggle + plan box, see SeatChart): the
 * content below the shop block must not jump when the plan appears. Own module so that the
 * event shop can use it without loading the seat selection code.
 */
export const SEAT_PLAN_PLACEHOLDER_CLASS = 'h-[calc(65vh+2.75rem)] min-h-[calc(360px+2.75rem)]';
