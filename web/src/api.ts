// An error from the server, with its message ready to show to the fan.
export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

// One place for every request: adds the login token and turns errors into ApiError.
export async function api<T>(path: string, options: { body?: unknown; token?: string | null; timeoutMs?: number } = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: options.body === undefined ? 'GET' : 'POST',
      headers: {
        ...(options.body !== undefined && { 'content-type': 'application/json' }),
        ...(options.token && { authorization: `Bearer ${options.token}` }),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.timeoutMs ? AbortSignal.timeout(options.timeoutMs) : undefined,
    });
  } catch {
    throw new ApiError('No connection. Check your internet and try again.', 0);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(data.error ?? 'Something went wrong. Try again.', response.status);
  return data as T;
}
