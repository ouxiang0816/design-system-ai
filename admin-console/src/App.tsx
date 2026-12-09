import { Layout } from './components/Layout'
import { useHashRoute } from './hooks/useHashRoute'
import { ToastProvider } from './components/ToastProvider'
import { ImportPage } from './pages/ImportPage'
import { SystemDetailPage } from './pages/SystemDetailPage'
import { SystemsPage } from './pages/SystemsPage'

export default function App() {
  const route = useHashRoute()
  return (
    <ToastProvider>
      <Layout route={route}>
        {route.page === 'systems' && <SystemsPage />}
        {route.page === 'system' && <SystemDetailPage key={route.id} id={route.id} />}
        {route.page === 'import' && <ImportPage />}
      </Layout>
    </ToastProvider>
  )
}
