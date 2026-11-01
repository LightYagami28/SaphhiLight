function getCsrfToken() {
  return document.body.dataset.csrfToken || "";
}

async function apiFetch(url, options) {
  options = options || {};
  options.headers = { "Content-Type": "application/json", "X-CSRF-Token": getCsrfToken(), ...options.headers };
  options.credentials = "same-origin";
  const res = await fetch(url, options);
  if (!res.ok) {
    let message = "Request failed";
    try {
      const body = await res.json();
      message = body.error || message;
    } catch {
      // The error body is optional; keep the generic message.
    }
    throw new Error(message);
  }
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

window.apiFetch = apiFetch;
