declare module "pixelmatch" { const f: (a: Uint8Array, b: Uint8Array, out: Uint8Array | undefined | null, w: number, h: number, o?: { threshold?: number }) => number; export default f }
