import api from '../api/client';

/** Download an authenticated file (CSV export, template) via the API client. */
export async function downloadFile(path, params = {}, fallbackName = 'download') {
  const res = await api.get(path, { params, responseType: 'blob' });
  const disposition = res.headers['content-disposition'] || '';
  const match = disposition.match(/filename="?([^";]+)"?/);
  const url = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = url;
  a.download = match ? match[1] : fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Fetch an authenticated file and return an object URL (for <img src> / new tab). */
export async function fetchObjectUrl(path) {
  const res = await api.get(path, { responseType: 'blob' });
  return URL.createObjectURL(res.data);
}
