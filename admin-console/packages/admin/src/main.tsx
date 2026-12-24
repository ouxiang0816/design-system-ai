import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { startSessionGuard } from '@ds-web/shared/auth'

// 登录守卫（统一登录门户方案）：渲染前读 localStorage.userInfo，没有或已过期就整页跳 /signIn/index.html，
// 同时显示「正在跳转登录页…」占位；页面开着时到了 userInfo.expireTime 也会跳去重新登录，登录后回到原页面。身份只从 localStorage 读，请求时拼 account / name（见 api/client.ts）。
// 这一期不引入登录校验：守卫默认关，构建时 VITE_AUTH=true 打开（逻辑保留）。
const AUTH_ENABLED = import.meta.env.VITE_AUTH === 'true'
const root = createRoot(document.getElementById('root')!)
if (AUTH_ENABLED && !startSessionGuard()) {
  root.render(<div style={{ padding: 48, color: '#64748b', fontSize: 14 }}>正在跳转登录页…</div>)
} else {
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
