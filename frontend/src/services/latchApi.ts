const API_BASE_URL = 'http://127.0.0.1:8000';

export async function checkLatchHealth(): Promise<boolean> {
  const response = await fetch(`${API_BASE_URL}/health`);
  if (!response.ok) {
    throw new Error(`Health check returned HTTP ${response.status}`);
  }

  const payload: unknown = await response.json();
  if (
    typeof payload !== 'object' ||
    payload === null ||
    !('status' in payload) ||
    !('service' in payload)
  ) {
    throw new Error('Health check returned an unexpected response');
  }

  return payload.status === 'ok' && payload.service === 'latch-backend';
}
