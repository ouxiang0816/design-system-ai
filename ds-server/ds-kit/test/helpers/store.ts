// Store/protocol tests isolate browser availability. Publishing's render gate is
// tested separately in publish-safety.test.ts, including a real-browser integration.
import { Store as BaseStore, startService as baseStart, type Role, type ServiceOptions, type StoreOptions } from "../../src/store/index.ts"
export const renderPassed = async () => []
export class Store extends BaseStore {
  constructor(root: string, role: Role, by?: string, opts: StoreOptions = {}) {
    super(root, role, by, { render: renderPassed, ...opts })
  }
}
export const startService = (opts: ServiceOptions) => baseStart({ ...opts, render: renderPassed })
