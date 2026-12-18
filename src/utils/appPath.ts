const basePath = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '')

/** 将应用内绝对路径接到当前部署基路径，例如 /login -> /v2/login。 */
export function appPath(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`
  return `${basePath}${normalized}`
}
