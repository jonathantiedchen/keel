export interface FlowItem { id: string; name: string; group: string; amount: number }

/** What the "Actual" chart shows: connected lines under their group and every other category on its own, biggest first.
 *  A category named like a group ("Subscriptions") joins it, so it does not show up twice. */
export function actualFlow(data: { items: { id: string; name: string; group: string; actual: number }[]; unmatchedByCategory: { name: string; amount: number }[] }): FlowItem[] {
  const lines = data.items.filter((i) => i.actual > 0).map((i) => ({ id: i.id, name: i.name, group: i.group, amount: i.actual }));
  const others = data.unmatchedByCategory.map((c) => {
    const group = lines.find((l) => l.group.toLowerCase() === c.name.toLowerCase())?.group;
    return { id: `unmatched-${c.name}`, name: group ? `Other ${c.name.toLowerCase()}` : c.name, group: group ?? c.name, amount: c.amount };
  });
  const all = [...lines, ...others].sort((a, b) => b.amount - a.amount);
  const size = (g: string) => all.reduce((s, i) => s + (i.group === g ? i.amount : 0), 0);
  return all.sort((a, b) => size(b.group) - size(a.group));
}
