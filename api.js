/**
 * My3D AI — Backend API Client (Phase 1 Foundation)
 * Connects to your FastAPI backend (Phase 4 & 5).
 * Never stores private AI provider keys in frontend JavaScript.
 */

const SETTINGS_KEY = 'my3d_ai_backend_url';

export function getBackendUrl() {
  try {
    return (localStorage.getItem(SETTINGS_KEY) || '').trim().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function setBackendUrl(url) {
  const clean = (url || '').trim().replace(/\/+$/, '');
  try {
    localStorage.setItem(SETTINGS_KEY, clean);
  } catch {
    // Storage unavailable
  }
  return clean;
}

export async function checkBackendHealth() {
  const base = getBackendUrl();
  if (!base) {
    return {
      online: false,
      reason: 'No FastAPI backend URL configured yet. Configure it in Settings once Phase 4 is running.',
    };
  }
  try {
    const res = await fetch(`${base}/api/health`, { method: 'GET' });
    if (!res.ok) {
      return { online: false, reason: `Backend returned HTTP ${res.status}.` };
    }
    const data = await res.json();
    return { online: true, data };
  } catch (err) {
    return {
      online: false,
      reason: `Unable to reach ${base}/api/health. Ensure your FastAPI server is running and CORS is enabled.`,
    };
  }
}

export async function submitTextTo3D(prompt) {
  const base = getBackendUrl();
  if (!base) {
    throw new Error(
      'AI Backend is not configured. My3D AI does not fake 3D generation—configure your FastAPI backend URL in Settings.'
    );
  }
  const res = await fetch(`${base}/api/text-to-3d`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `Text-to-3D failed (HTTP ${res.status}).`);
  }
  return data;
}

export async function submitImageTo3D(file) {
  const base = getBackendUrl();
  if (!base) {
    throw new Error(
      'AI Backend is not configured. My3D AI does not fake 3D generation—configure your FastAPI backend URL in Settings.'
    );
  }
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`${base}/api/image-to-3d`, {
    method: 'POST',
    body: form,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `Image-to-3D failed (HTTP ${res.status}).`);
  }
  return data;
}

export async function submitTextureGeneration(modelFile, prompt) {
  const base = getBackendUrl();
  if (!base) {
    throw new Error(
      'AI Texture Backend is not configured. Configure your FastAPI backend URL in Settings.'
    );
  }
  const form = new FormData();
  form.append('file', modelFile);
  form.append('prompt', prompt);
  const res = await fetch(`${base}/api/texture-generation`, {
    method: 'POST',
    body: form,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `Texture generation failed (HTTP ${res.status}).`);
  }
  return data;
}
