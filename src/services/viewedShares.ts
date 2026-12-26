type Grant = { item_id: string; once_only: boolean; views?: number; view_limit?: number };

// A previous open remains in activity after approval. Only the current
// one-time grant's opened_at determines whether that grant is spent.
export function exhaustedIds(grants: Grant[], usedOnce: Set<string>) {
  return new Set(
    grants
      .filter((g) =>
        g.once_only ? usedOnce.has(g.item_id) : !!g.view_limit && (g.views ?? 0) >= g.view_limit,
      )
      .map((g) => g.item_id),
  );
}

// Keep offsets in the original result set so a sparse Viewed page can span
// multiple server pages without skipping the first match on the next page.
export async function sharePage<T extends { item: { id: string } }>(
  start: number,
  limit: number,
  viewed: boolean,
  offsets: Map<number, number>,
  read: (offset: number) => Promise<T[]>,
  spent: (rows: T[]) => Promise<Set<string>>,
) {
  if (!start) offsets.clear();
  let offset = offsets.get(start) ?? 0;
  let skip = offsets.has(start) ? 0 : start;
  const result: T[] = [];
  for (;;) {
    const rows = await read(offset);
    const used = await spent(rows);
    for (const row of rows) {
      if (used.has(row.item.id) === viewed) {
        if (skip) skip--;
        else {
          result.push(row);
          if (result.length > limit) {
            offsets.set(start + limit, offset);
            return result;
          }
        }
      }
      offset++;
    }
    if (rows.length < 100) return result;
  }
}
