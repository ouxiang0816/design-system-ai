// Pluggable transactions around ds-store writes (内网版：MySQL 作为可变数据的准据).
//
// Every write in Store goes through withSystem / withStore. When a host registers a runner for a store root,
// the outermost write is wrapped by it: the runner can take a database lock, snapshot the editable files,
// run the write, and persist what changed (or put the files back when persisting fails).
// Nested writes (withStore inside withSystem) run inside the same transaction.
// Without a registered runner, writes behave exactly as before (file locks only).
import { AsyncLocalStorage } from "node:async_hooks"
import path from "node:path"

export type StoreTxnContext = {
  /** store root (…/ds-store) */
  root: string
  /** who is writing: the Store's `by` (工号 on the back-office server) */
  by: string
  role: string
  /** design system id for withSystem, undefined for store-wide writes */
  system?: string
}
export type StoreTxnRunner = <T>(ctx: StoreTxnContext, fn: () => Promise<T>) => Promise<T>

const runners = new Map<string, StoreTxnRunner>()
const active = new AsyncLocalStorage<string>()

/** Register (or with `undefined`, remove) the transaction runner for a store root. */
export function setStoreTransaction(root: string, runner: StoreTxnRunner | undefined) {
  const key = path.resolve(root)
  if (runner) runners.set(key, runner)
  else runners.delete(key)
}

/** Run a store write inside the registered transaction for its root (once per outermost write). */
export function inStoreTransaction<T>(ctx: StoreTxnContext, fn: () => Promise<T> | T): Promise<T> {
  const key = path.resolve(ctx.root)
  const runner = runners.get(key)
  if (!runner || active.getStore() === key) return Promise.resolve().then(fn)
  return active.run(key, () => runner(ctx, async () => await fn()))
}
