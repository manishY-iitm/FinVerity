export function requireLists<T>(payload: unknown, resource: string, keys: string[]): T {
  if (typeof payload !== 'object' || payload === null || keys.some((key) => !Array.isArray(Reflect.get(payload, key)))) {
    throw new Error(`The API returned an unexpected ${resource} response. Reload after checking the API version.`);
  }
  return payload as T;
}
