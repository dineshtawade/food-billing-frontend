const API_URL = import.meta.env.VITE_API_URL || "https://billing-backend-one-mu.vercel.app/api";
const TOKEN_STORAGE_KEY = "foodCenterAdminToken";

function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

function setStoredToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage access errors in restricted browsers.
  }
}

async function request(path, options = {}) {
  const token = getStoredToken();
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    credentials: "include",
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  const data = response.status === 204 ? {} : await response.json();
  if (!response.ok) {
    if (response.status === 401) setStoredToken("");
    const error = new Error(data.message || "Request failed. Please try again.");
    error.status = response.status;
    throw error;
  }
  return data;
}

const json = (method, body) => ({ method, body: JSON.stringify(body) });

export const api = {
  me: () => request("/auth/me"),
  login: async (username, password) => {
    const data = await request("/auth/login", json("POST", { username, password }));
    if (data.token) setStoredToken(data.token);
    return data;
  },
  logout: async () => {
    try {
      return await request("/auth/logout", json("POST", {}));
    } finally {
      setStoredToken("");
    }
  },
  changePassword: async (currentPassword, newPassword) => {
    const data = await request(
      "/auth/change-password",
      json("POST", { currentPassword, newPassword }),
    );
    if (data.token) setStoredToken(data.token);
    return data;
  },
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
