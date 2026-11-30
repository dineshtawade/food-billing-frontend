const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

async function request(path, options = {}) {
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    credentials: "include",
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  const data = response.status === 204 ? {} : await response.json();
  if (!response.ok) {
    const error = new Error(data.message || "Request failed. Please try again.");
    error.status = response.status;
    throw error;
  }
  return data;
}

const json = (method, body) => ({ method, body: JSON.stringify(body) });

export const api = {
  me: () => request("/auth/me"),
  login: (username, password) => request("/auth/login", json("POST", { username, password })),
  logout: () => request("/auth/logout", json("POST", {})),
  getSettings: () => request("/settings"),
  saveSettings: (settings) => request("/settings", json("PATCH", settings)),
  getMenu: () => request("/menu"),
  saveMenuItem: (item) =>
    item._id
      ? request(`/menu/${item._id}`, json("PATCH", item))
      : request("/menu", json("POST", item)),
  deleteMenuItem: (id) => request(`/menu/${id}`, { method: "DELETE" }),
  getOrders: () => request("/orders?limit=100"),
  getSalesSummary: (start, end) => {
    const params = new URLSearchParams({ start: start.toISOString(), end: end.toISOString() });
    return request(`/orders/summary?${params}`);
  },
  createOrder: (order) => request("/orders", json("POST", order)),
};
