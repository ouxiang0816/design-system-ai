import { useCallback, useEffect, useMemo, useState } from 'react'

/** 读取一份数据：loading / error / data，reload() 重新读取 */
export function useAsync<T>(load: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data?: T; error?: Error; loading: boolean }>({ loading: true })
  const key = JSON.stringify(deps)
  // load is re-created on every render; reload only when the dependency values change
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useMemo(() => load, [key])
  const reload = useCallback(() => {
    setState((s) => ({ ...s, loading: true }))
    return run().then(
      (data) => setState({ data, loading: false }),
      (error: Error) => setState({ error, loading: false }),
    )
  }, [run])
  useEffect(() => {
    let live = true
    run().then(
      (data) => live && setState({ data, loading: false }),
      (error: Error) => live && setState({ error, loading: false }),
    )
    return () => {
      live = false
    }
  }, [run])
  return { ...state, reload }
}
