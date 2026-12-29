export class FetchError extends Error {
  constructor(public status: number) {
    super(`Request failed with ${status}`);
  }
}

export const taskKey = (taskId: string) => `/api/tasks/${encodeURIComponent(taskId)}`;

export async function fetcher<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new FetchError(response.status);
  return response.json();
}
