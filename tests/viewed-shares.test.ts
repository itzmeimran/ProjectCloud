import { test } from "node:test";
import assert from "node:assert/strict";
import { exhaustedIds, sharePage } from "../src/services/viewedShares";

test("only exhausted grants move to Viewed and approvals restore them", () => {
  const grants = [
    { item_id: "once", once_only: true },
    { item_id: "limited", once_only: false, views: 3, view_limit: 3 },
    { item_id: "unlimited", once_only: false, views: 10 },
  ];
  assert.deepEqual([...exhaustedIds(grants, new Set(["once"]))], ["once", "limited"]);
  grants[1].views = 2;
  assert.equal(exhaustedIds(grants, new Set()).size, 0);
});

test("sparse Viewed pages and active pages partition all results", async () => {
  const rows = Array.from({ length: 241 }, (_, i) => ({ item: { id: String(i) } }));
  const used = new Set(["2", "102", "205", "240"]);
  for (const viewed of [true, false]) {
    const offsets = new Map<number, number>();
    const list = [];
    const size = viewed ? 2 : 50;
    for (let start = 0; start < 300; start += size) {
      const page = await sharePage(
        start,
        size,
        viewed,
        offsets,
        async (i) => rows.slice(i, i + 100),
        async () => used,
      );
      list.push(...page.slice(0, size));
      if (page.length <= size) break;
    }
    assert.deepEqual(
      list,
      rows.filter((r) => used.has(r.item.id) === viewed),
    );
  }
});
