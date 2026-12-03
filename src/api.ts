export async function api<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers },
  });
  const data = await response.json();
  if (!response.ok || data.error) {
    const error = new Error(data.error || `请求失败（${response.status}）`) as Error & { details?: unknown };
    error.details = data.details;
    throw error;
  }
  return data;
}
