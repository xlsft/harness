import { asc, eq, sql } from "drizzle-orm";
import { schema, type Db } from "../../db/index.ts";

const CARD_POSITION_GAP = 1024;
const CARD_POSITION_MIN_GAP = 1e-6;

type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * @param tx Transaction writing the cards.
 * @param stageId Destination stage.
 * @returns The first free position after the current cards.
 */
async function resolveEnd(tx: Transaction, stageId: string): Promise<number> {
  const card = schema.boardCard;
  const [row] = await tx
    .select({ max: sql<number | null>`max(${card.position})` })
    .from(card)
    .where(eq(card.stageId, stageId));
  return Number(row?.max ?? 0) + CARD_POSITION_GAP;
}

/**
 * @param tx Transaction importing a batch.
 * @param stageId Destination stage.
 * @returns A position allocator for newly inserted cards. Skipped issues consume no positions.
 */
async function createAppender(tx: Transaction, stageId: string): Promise<() => number> {
  let next = await resolveEnd(tx, stageId);
  return () => {
    const position = next;
    next += CARD_POSITION_GAP;
    return position;
  };
}

/**
 * @param tx Transaction moving the card and renumbering neighbours if necessary.
 * @param stageId Destination stage.
 * @param cardId Moving card to exclude from its own neighbours.
 * @param beforeId Target neighbour. A missing target appends the card.
 * @returns The position for the moving card.
 */
async function resolveMove(tx: Transaction, stageId: string, cardId: string, beforeId?: string): Promise<number> {
  if (!beforeId) return resolveEnd(tx, stageId);
  const card = schema.boardCard;
  const rows = await tx.select({ id: card.id, position: card.position }).from(card).where(eq(card.stageId, stageId)).orderBy(asc(card.position));
  const others = rows.filter((row) => row.id !== cardId);
  const at = others.findIndex((row) => row.id === beforeId);
  if (at < 0) return resolveEnd(tx, stageId);

  const next = others[at]!.position;
  const prev = at > 0 ? others[at - 1]!.position : next - 2 * CARD_POSITION_GAP;
  if (next - prev > CARD_POSITION_MIN_GAP) return (prev + next) / 2;
  for (const [index, row] of others.entries()) {
    await tx.update(card).set({ position: (index + 1) * CARD_POSITION_GAP }).where(eq(card.id, row.id));
  }
  return (at + 0.5) * CARD_POSITION_GAP;
}

/** Stage-local card ordering shared by board edits and tracker imports. */
export const cardOrder = { resolveEnd, createAppender, resolveMove };
