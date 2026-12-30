export type FactValue = number | string | boolean | null;

export interface Fact {
  id: string;
  value: FactValue;
}

export type ChangeKind = "new" | "gone" | "changed";

export interface Change {
  id: string;
  kind: ChangeKind;
  before: FactValue;
  after: FactValue;
}

function valueOf(facts: readonly Fact[] | undefined, id: string): FactValue {
  if (!facts) return null;
  const fact = facts.find((item) => item.id === id);
  return fact === undefined ? null : fact.value;
}

/**
 * Compare two lists of facts and describe what is different.
 *
 * A missing or null value is treated the same way: absent from the answer.
 * Changes follow the order of `after`; facts that are gone come last, in the
 * order of `before`.
 */
export function changesBetween(
  before: readonly Fact[] | undefined,
  after: readonly Fact[],
): Change[] {
  if (before === undefined) return [];

  const changes: Change[] = [];
  const gone: Change[] = [];

  const beforeById = new Map<string, FactValue>();
  for (const fact of before) beforeById.set(fact.id, fact.value);

  const seen = new Set<string>();
  for (const fact of after) {
    seen.add(fact.id);
    const prior = beforeById.has(fact.id) ? beforeById.get(fact.id)! : null;

    if (prior === null && fact.value === null) continue;
    if (prior === null) {
      changes.push({ id: fact.id, kind: "new", before: null, after: fact.value });
    } else if (fact.value === null) {
      gone.push({ id: fact.id, kind: "gone", before: prior, after: null });
    } else if (prior !== fact.value) {
      changes.push({
        id: fact.id,
        kind: "changed",
        before: prior,
        after: fact.value,
      });
    }
  }

  for (const fact of before) {
    if (seen.has(fact.id)) continue;
    if (fact.value === null) continue;
    gone.push({ id: fact.id, kind: "gone", before: fact.value, after: null });
  }

  return [...changes, ...gone];
}
