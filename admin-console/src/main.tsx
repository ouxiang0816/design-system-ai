import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { initUserChannel } from './utils/user'

// 身份：读门户写的 userInfo / uiplusToken（被嵌入时向宿主握手要身份），见 utils/user.ts
initUserChannel()

// 联调用：后台服务用 tokens.json 认证时，打开 /admin/?token=<令牌> 把令牌存进 Cookie（正式环境由内网单点登录写 Cookie）
const t = new URLSearchParams(location.search).get('token')
if (t) {
  document.cookie = `ds_token=${encodeURIComponent(t)}; path=/; SameSite=Strict`
  history.replaceState(null, '', location.pathname + location.hash)
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
