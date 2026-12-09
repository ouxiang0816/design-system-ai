import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "../index.css"
import { initUserChannel } from "../utils/user"
import PortalApp from "./PortalApp"
import PixsoImport from "./PixsoImport"

// 身份：读宿主写的 userInfo / uiplusToken；在 Octo 里被嵌入时向宿主握手要身份
initUserChannel()

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {/* ?view=pixso-import：Octo 结果页外部动作「导入 Pixso」弹出的页面 */}
    {new URLSearchParams(location.search).get("view") === "pixso-import" ? <PixsoImport /> : <PortalApp />}
  </StrictMode>,
)
