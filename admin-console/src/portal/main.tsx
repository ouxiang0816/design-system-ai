import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "../index.css"
import { initUserChannel, setDevToken } from "../utils/user"
import PortalApp from "./PortalApp"
import PixsoImport from "./PixsoImport"

// 身份：读宿主写的 userInfo / uiplusToken；在 Octo 里被嵌入时向宿主握手要身份
initUserChannel()

// 联调用：地址带 ?token=<测试令牌> 时（本机运行脚本这样配），记下令牌并从地址栏去掉，其余参数（如 view）保留
const q = new URLSearchParams(location.search)
const devToken = q.get("token")
if (devToken) {
  setDevToken(devToken)
  q.delete("token")
  history.replaceState(null, "", location.pathname + (q.toString() ? `?${q}` : "") + location.hash)
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {/* ?view=pixso-import：Octo 结果页外部动作「导入 Pixso」弹出的页面 */}
    {new URLSearchParams(location.search).get("view") === "pixso-import" ? <PixsoImport /> : <PortalApp />}
  </StrictMode>,
)
