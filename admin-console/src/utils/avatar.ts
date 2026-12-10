/**
 * 按工号拿头像：https://w3.huawei.com/w3lab/rest/yellowpage/face/{account 去掉开头的字母}/120
 * 返回的就是图片本身，直接当 <img src> 用，不经 fetch；加载失败换默认头像（只换一次，见 avatarFallback）。
 */
// 只去掉开头的一个字母（和 Octo 里的写法一致）：人员管理里可能直接填纯数字工号，不能误删第一位数字
export const avatarUrl = (account: string) => `https://w3.huawei.com/w3lab/rest/yellowpage/face/${encodeURIComponent(account.replace(/^[a-zA-Z]/, ''))}/120`
/** <img onError={avatarFallback(默认图)}>：只替换一次，防止默认图也加载失败时来回触发 */
export const avatarFallback = (fallback: string) => (e: { currentTarget: HTMLImageElement }) => {
  const img = e.currentTarget
  if (img.dataset.fallback) return
  img.dataset.fallback = '1'
  img.src = fallback
}
