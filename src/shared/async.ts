/** Runs `fn` for each item one after the other, waiting for each to finish before starting the next. */
export async function inSequence<T>(items: readonly T[], fn: (item: T) => Promise<unknown>): Promise<void> {
  await items.reduce<Promise<void>>((previous, item) => previous.then(() => fn(item)).then(() => undefined), Promise.resolve());
}

/** Returns the first item (in order) for which `predicate` holds, evaluating the predicate lazily and sequentially. */
export function firstMatch<T>(items: readonly T[], predicate: (item: T) => boolean | Promise<boolean>): Promise<T | undefined> {
  return items.reduce<Promise<T | undefined>>(async (found, item) => (await found) ?? ((await predicate(item)) ? item : undefined), Promise.resolve(undefined));
}
