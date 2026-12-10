import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { isLoggedIn, redirectToLogin } from './utils/auth'

// 登录守卫（统一登录门户方案）：管理台要求登录。渲染前读 localStorage.userInfo，没有或已过期就整页跳 /signIn/index.html，
// 同时显示「正在跳转登录页…」占位。身份只从 localStorage 读，请求时拼 account / name（见 api/client.ts）。
const root = createRoot(document.getElementById('root')!)
if (!isLoggedIn()) {
  root.render(<div style={{ padding: 48, color: '#64748b', fontSize: 14 }}>正在跳转登录页…</div>)
  redirectToLogin()
} else {
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
