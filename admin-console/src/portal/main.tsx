import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "../index.css"
import { syncUserInfoFromHost } from "./host"
import PortalApp from "./PortalApp"
import PixsoImport from "./PixsoImport"

// 身份：直接读 localStorage.userInfo（utils/auth.ts），不挂登录守卫、不跳登录——匿名照常浏览，涉及身份的操作不可用。
// 在 Octo 里嵌入时，把宿主给的 userInfo 写进本页的 localStorage（见 host.ts）。
syncUserInfoFromHost()

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {/* ?view=pixso-import：Octo 结果页外部动作「导入 Pixso」弹出的页面 */}
    {new URLSearchParams(location.search).get("view") === "pixso-import" ? <PixsoImport /> : <PortalApp />}
  </StrictMode>,
)
