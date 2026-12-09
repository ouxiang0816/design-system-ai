import { createContext, useContext } from 'react'

export type Toast = { id: number; text: string; tone: 'ok' | 'error' }
export const ToastCtx = createContext<(text: string, tone?: Toast['tone']) => void>(() => {})
export const useToast = () => useContext(ToastCtx)
