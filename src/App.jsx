import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "./api";
import {
  connectBluetoothPrinter,
  connectSerialPrinter,
  disconnectPrinter,
  getAutoPrintEnabled,
  getPrinterState,
  isPrinterConnected,
  printOrderToBluetooth,
  printTestReceipt,
  setAutoPrintEnabled,
  subscribePrinter,
  tryAutoReconnectPrinter,
} from "./bluetoothPrinter";
import logoUrl from "./public/logo.png";

const pages = [
  ["New bill", "＋", "Bill"],
  ["Menu", "☷", "Menu"],
  ["Bill history", "▤", "History"],
  ["Overview", "▦", "Stats"],
  ["Settings", "⚙", "Settings"],
];

const categorySuggestions = [
  "Main course",
  "Snacks",
  "Water bottle",
  "Cold drinks",
  "Juice",
  "Tea & coffee",
  "Desserts",
  "Other",
];

const defaultBusinessSettings = {
  businessName: "Khushi Food Center",
  businessAddress: "",
  gstin: "",
  gstEnabled: false,
  cgstRate: 0,
  sgstRate: 0,
  gstMode: "inclusive",
};

const money = (value) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(value || 0));

const dateTime = (value) =>
  new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));

function getFoodEmoji(category = "") {
  const value = category.toLowerCase();
  if (value.includes("water")) return "🧴";
  if (value.includes("juice")) return "🧃";
  if (value.includes("drink")) return "🥤";
  if (value.includes("tea") || value.includes("coffee")) return "☕";
  if (value.includes("dessert")) return "🍮";
  return "🍽️";
}

function App() {
  const [admin, setAdmin] = useState(null);
  const [booting, setBooting] = useState(true);
  const [loginError, setLoginError] = useState("");
  const [appError, setAppError] = useState("");
  const [activePage, setActivePage] = useState("New bill");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [printerModalOpen, setPrinterModalOpen] = useState(false);
  const [printer, setPrinter] = useState(() => getPrinterState());
  const [autoPrint, setAutoPrint] = useState(() => getAutoPrintEnabled());
  const [menu, setMenu] = useState([]);
  const [orders, setOrders] = useState([]);
  const [businessSettings, setBusinessSettings] = useState(defaultBusinessSettings);
  const restaurantName = businessSettings.businessName || defaultBusinessSettings.businessName;
  const [paperWidth, setPaperWidth] = useState(
    () => localStorage.getItem("foodCenterPaperWidth") || "58",
  );

  useEffect(() => {
    const unsubscribe = subscribePrinter(setPrinter);
    tryAutoReconnectPrinter();
    const onFocus = () => isPrinterConnected();
    window.addEventListener("focus", onFocus);
    return () => {
      unsubscribe();
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  const loadData = useCallback(async () => {
    const [menuData, orderData, settingsData] = await Promise.all([
      api.getMenu(),
      api.getOrders(),
      api.getSettings(),
    ]);
    setMenu(menuData.items);
    setOrders(orderData.orders);
    setBusinessSettings(settingsData.settings);
  }, []);

  useEffect(() => {
    api
      .me()
      .then(({ admin: currentAdmin }) => {
        setAdmin(currentAdmin);
        return loadData();
      })
      .catch((error) => {
        if (error.status !== 401) setAppError(error.message);
      })
      .finally(() => setBooting(false));
  }, [loadData]);

  const handleLogin = async (username, password) => {
    setLoginError("");
    try {
      const { admin: currentAdmin } = await api.login(username, password);
      setAdmin(currentAdmin);
      setActivePage("New bill");
      await loadData();
    } catch (error) {
      setLoginError(error.message);
      setAdmin(null);
    }
  };

  const handleLogout = async () => {
    try {
      await api.logout();
      setAdmin(null);
      setMenu([]);
      setOrders([]);
      setBusinessSettings(defaultBusinessSettings);
      setActivePage("New bill");
      setAppError("");
    } catch (error) {
      setAppError(error.message);
    }
  };

  const updatePaperWidth = (value) => {
    setPaperWidth(value);
    localStorage.setItem("foodCenterPaperWidth", value);
  };

  const updateAutoPrint = (enabled) => {
    setAutoPrint(enabled);
    setAutoPrintEnabled(enabled);
  };

  const saveBusinessSettings = async (settings) => {
    const { settings: savedSettings } = await api.saveSettings(settings);
    setBusinessSettings(savedSettings);
  };

  const handleDirectPrint = useCallback(
    async (order) => {
      if (!isPrinterConnected()) {
        await connectBluetoothPrinter();
      }
      await printOrderToBluetooth(order, { restaurantName, paperWidth });
    },
    [restaurantName, paperWidth],
  );

  if (booting) {
    return (
      <div className="boot-screen">
        <span className="brand-mark">FC</span>
        <p>Food Center is getting ready…</p>
      </div>
    );
  }
  if (!admin) {
    return <LoginScreen onLogin={handleLogin} error={loginError || appError} />;
  }

  return (
    <div className="app-shell">
      {sidebarOpen && (
        <button
          className="sidebar-backdrop"
          aria-label="Close navigation"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <aside className={`sidebar ${sidebarOpen ? "sidebar-open" : ""}`}>
        <div className="sidebar-brand">
          <img src={logoUrl} alt="Khushi Food Center logo" />
          <span>
            <strong>{restaurantName || "Khushi Food Center"}</strong>
            <small>POS & ADMIN</small>
          </span>
        </div>
        <p className="sidebar-caption">WORKSPACE</p>
        <nav className="sidebar-nav" aria-label="Main navigation">
          {pages.map(([page, icon]) => (
            <button
              key={page}
              className={`sidebar-link ${activePage === page ? "active" : ""}`}
              onClick={() => {
                setActivePage(page);
                setSidebarOpen(false);
              }}
            >
              <span className="sidebar-icon">{icon}</span>
              <span>{page}</span>
              {page === "New bill" && <span className="nav-shortcut">+</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <span className="online-dot" />
          <span>
            <strong>{admin.username}</strong>
            <small>Administrator</small>
          </span>
          <button className="sidebar-logout" onClick={handleLogout} aria-label="Sign out">
            ↗
          </button>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <button
            className="menu-toggle"
            aria-label="Open navigation menu"
            onClick={() => setSidebarOpen(true)}
          >
            ☰
          </button>
          <div className="brand-lockup">
            <img src={logoUrl} alt="" />
            <div>
              <strong>{restaurantName || "Khushi Food Center"}</strong>
              <span>Counter POS</span>
            </div>
          </div>
          <div className="topbar-right">
            <button
              type="button"
              className={`printer-pill ${printer.status}`}
              onClick={() => setPrinterModalOpen(true)}
              title="Bluetooth printer status (MPT-II)"
            >
              <span className="printer-dot" />
              <span>
                {printer.status === "connected"
                  ? printer.deviceName || "MPT-II"
                  : printer.status === "connecting"
                    ? "Connecting…"
                    : "Printer off"}
              </span>
            </button>
            <span className="admin-chip">
              <span className="online-dot" /> {admin.username}
            </span>
            <button className="button button-quiet topbar-logout" onClick={handleLogout}>
              Sign out
            </button>
          </div>
        </header>

        <main className="workspace">
          {appError && (
            <div className="alert alert-error">
              <span>{appError}</span>
              <button onClick={() => setAppError("")}>Dismiss</button>
            </div>
          )}
          <div className="page-heading">
            <div>
              <p className="eyebrow">YOUR COUNTER, IN CONTROL</p>
              <h1>{activePage}</h1>
              <p className="muted">
                {activePage === "Overview"
                  ? "A clear view of today's sales and your food counter."
                  : pageDescription(activePage)}
              </p>
            </div>
            {activePage === "Overview" && (
              <button className="button button-primary" onClick={() => setActivePage("New bill")}>
                <span className="plus">+</span> Create a bill
              </button>
            )}
          </div>

          {activePage === "New bill" && (
            <Billing
              menu={menu}
              onCreated={async (order) => {
                setOrders((current) => [order, ...current]);
                try {
                  await loadData();
                } catch (error) {
                  setAppError(
                    `Bill saved successfully, but the latest data could not be refreshed: ${error.message}`,
                  );
                }
              }}
              onNavigate={setActivePage}
              onOpenPrinter={() => setPrinterModalOpen(true)}
              onDirectPrint={handleDirectPrint}
              printer={printer}
              autoPrint={autoPrint}
              restaurantName={restaurantName}
              businessSettings={businessSettings}
              paperWidth={paperWidth}
            />
          )}
          {activePage === "Menu" && (
            <MenuManager
              menu={menu}
              onChanged={async () => {
                try {
                  await loadData();
                } catch (error) {
                  setAppError(error.message);
                }
              }}
            />
          )}
          {activePage === "Bill history" && (
            <OrderHistory
              orders={orders}
              restaurantName={restaurantName}
              paperWidth={paperWidth}
              printer={printer}
              onDirectPrint={handleDirectPrint}
              onOpenPrinter={() => setPrinterModalOpen(true)}
            />
          )}
          {activePage === "Overview" && (
            <Dashboard
              orders={orders}
              menu={menu}
              onNavigate={setActivePage}
              printer={printer}
              onDirectPrint={handleDirectPrint}
            />
          )}
          {activePage === "Settings" && (
            <Settings
              businessSettings={businessSettings}
              paperWidth={paperWidth}
              printer={printer}
              autoPrint={autoPrint}
              restaurantName={restaurantName}
              onSave={saveBusinessSettings}
              onPaperWidthChange={updatePaperWidth}
              onAutoPrintChange={updateAutoPrint}
            />
          )}
        </main>
        <footer className="app-footer">
          Made for your counter <span>·</span> Keep serving something good.
        </footer>
      </div>

      <nav className="mobile-bottom-nav" aria-label="Mobile quick navigation">
        {pages.map(([page, icon, shortLabel]) => (
          <button
            key={page}
            className={`mobile-nav-item ${activePage === page ? "active" : ""}`}
            onClick={() => setActivePage(page)}
          >
            <span className="mobile-nav-icon">{icon}</span>
            <span>{shortLabel}</span>
          </button>
        ))}
      </nav>

      {printerModalOpen && (
        <PrinterModal
          printer={printer}
          autoPrint={autoPrint}
          paperWidth={paperWidth}
          restaurantName={restaurantName}
          onAutoPrintChange={updateAutoPrint}
          onClose={() => setPrinterModalOpen(false)}
        />
      )}
    </div>
  );
}

function pageDescription(page) {
  return {
    "New bill": "Tap food items, record payment, and print directly to MPT-II.",
    Menu: "Manage what you serve, plate sizes, prices, discounts and availability.",
    "Bill history": "Find a recent bill and reprint on MPT-II or system printer.",
    Settings: "Printer connection, admin password, restaurant details and GST.",
  }[page];
}

function LoginScreen({ onLogin, error }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    await onLogin(username, password);
    setSubmitting(false);
  };

  return (
    <main className="login-page">
      <section className="login-panel">
        <div className="login-brand">
          <img src={logoUrl} alt="Khushi Food Center logo" />
        </div>
        <p className="eyebrow">WELCOME BACK</p>
        <h1>
          Your counter,
          <br />
          ready for today.
        </h1>
        <p className="login-copy">
          Sign in to manage your menu, create customer bills and print receipts.
        </p>
        <form className="login-form" onSubmit={submit}>
          <label>
            Admin username
            <input
              autoComplete="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              placeholder="Enter your username"
              required
            />
          </label>
          <label>
            Password
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Enter your password"
              required
            />
          </label>
          {error && <div className="alert alert-error">{error}</div>}
          <button className="button button-primary button-wide" type="submit" disabled={submitting}>
            {submitting ? "Signing in…" : "Sign in to POS"} <span>→</span>
          </button>
        </form>
        <p className="login-footnote">
          <span className="lock-icon">●</span> Private admin access · stays signed in for 30 days
        </p>
      </section>
      <aside className="login-art">
        <div className="art-shape shape-one" />
        <div className="art-shape shape-two" />
        <div className="art-card">
          <div className="art-card-top">
            <span>DAILY SPECIAL</span>
            <span className="art-spark">✳</span>
          </div>
          <div className="plate">
            <div className="plate-inner">
              <span className="food-leaf">✦</span>
              <span className="food-dot dot-one" />
              <span className="food-dot dot-two" />
              <span className="food-dot dot-three" />
            </div>
          </div>
          <h2>
            Good food.
            <br />
            <em>Good business.</em>
          </h2>
          <p>Every order, neatly taken care of.</p>
          <div className="art-line" />
          <div className="art-card-bottom">
            <span>MADE FRESH, SERVED RIGHT</span>
            <span>✦ ✦ ✦</span>
          </div>
        </div>
        <div className="art-note">
          <span className="note-icon">✓</span>
          <span>
            <strong>One less thing to worry about</strong>
            <small>Simple billing, from first order to print.</small>
          </span>
        </div>
        <div className="login-decoration">FRESH · FAST · FRIENDLY</div>
      </aside>
    </main>
  );
}

function Dashboard({ orders, menu, onNavigate, onDirectPrint }) {
  const availableItems = menu.filter((item) => item.available).length;
  const sampleItemCount = menu.filter((item) => item.isSample).length;
  const unavailableItemCount = menu.filter((item) => !item.available && !item.isSample).length;
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });
  const [monthlySummary, setMonthlySummary] = useState({ sales: 0, bills: 0 });
  const [todaySummary, setTodaySummary] = useState({ sales: 0, bills: 0 });
  const [monthlyLoading, setMonthlyLoading] = useState(true);
  const [monthlyError, setMonthlyError] = useState("");

  useEffect(() => {
    const [year, monthNumber] = month.split("-").map(Number);
    const start = new Date(year, monthNumber - 1, 1);
    const end = new Date(year, monthNumber, 1);
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const tomorrow = new Date(todayStart);
    tomorrow.setDate(tomorrow.getDate() + 1);
    let active = true;
    setMonthlyLoading(true);
    setMonthlyError("");
    Promise.all([api.getSalesSummary(start, end), api.getSalesSummary(todayStart, tomorrow)])
      .then(([monthData, todayData]) => {
        if (active) {
          setMonthlySummary(monthData.summary);
          setTodaySummary(todayData.summary);
        }
      })
      .catch((error) => {
        if (active) setMonthlyError(error.message);
      })
      .finally(() => {
        if (active) setMonthlyLoading(false);
      });
    return () => {
      active = false;
    };
  }, [month]);

  const changeMonth = (amount) => {
    const [year, monthNumber] = month.split("-").map(Number);
    const date = new Date(year, monthNumber - 1 + amount, 1);
    setMonth(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`);
  };
  const monthLabel = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric" }).format(
    new Date(`${month}-01T12:00:00`),
  );

  return (
    <section className="dashboard-content">
      <div className="welcome-strip">
        <div className="welcome-icon">✳</div>
        <div>
          <strong>Ready when you are.</strong>
          <p>Keep your menu fresh and every bill in one place.</p>
        </div>
        <button className="button button-outline" onClick={() => onNavigate("Menu")}>
          Manage menu <span>→</span>
        </button>
      </div>
      <div className="stats-grid">
        <StatCard
          label="Sales today"
          value={money(todaySummary.sales)}
          note="After discounts"
          icon="₹"
          tone="orange"
        />
        <article className="stat-card monthly-stat">
          <div className="monthly-stat-heading">
            <div className="stat-icon green">↗</div>
            <div className="month-switch">
              <button onClick={() => changeMonth(-1)} aria-label="Previous month">
                ‹
              </button>
              <button onClick={() => changeMonth(1)} aria-label="Next month">
                ›
              </button>
            </div>
          </div>
          <p>Income · {monthLabel}</p>
          <strong>{monthlyLoading ? "Loading…" : money(monthlySummary.sales)}</strong>
          <small>{monthlyError || `${monthlySummary.bills} bills this month`}</small>
        </article>
        <StatCard
          label="Bills today"
          value={todaySummary.bills}
          note="Completed orders"
          icon="▤"
          tone="yellow"
        />
        <StatCard
          label="Available menu"
          value={availableItems}
          note={`${sampleItemCount} sample prices to review · ${unavailableItemCount} unavailable`}
          icon="✳"
          tone="blue"
        />
      </div>
      <div className="section-title-row">
        <div>
          <p className="eyebrow">THE LATEST</p>
          <h2>Recent bills</h2>
        </div>
        <button className="text-button" onClick={() => onNavigate("Bill history")}>
          See all bills <span>→</span>
        </button>
      </div>
      <OrderTable orders={orders.slice(0, 5)} onDirectPrint={onDirectPrint} />
      {!orders.length && (
        <EmptyState
          title="Your first bill is one click away"
          text="Create a bill to see today's sales and orders here."
          action="Create a bill"
          onClick={() => onNavigate("New bill")}
        />
      )}
    </section>
  );
}

function StatCard({ label, value, note, icon, tone }) {
  return (
    <article className="stat-card">
      <div className={`stat-icon ${tone}`}>{icon}</div>
      <p>{label}</p>
      <strong>{value}</strong>
      <small>{note}</small>
    </article>
  );
}

function Billing({
  menu,
  onCreated,
  onNavigate,
  onOpenPrinter,
  onDirectPrint,
  printer,
  autoPrint,
  restaurantName,
  businessSettings,
  paperWidth,
}) {
  const [cart, setCart] = useState([]);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("Cash");
  const [invoiceDiscount, setInvoiceDiscount] = useState("0");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All items");
  const [mobileView, setMobileView] = useState("menu"); // "menu" | "bill"
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState(null);
  const [autoPrintMessage, setAutoPrintMessage] = useState("");

  const categories = useMemo(
    () => ["All items", ...new Set(menu.map((item) => item.category || "Other"))],
    [menu],
  );
  const visibleMenu = menu.filter(
    (item) =>
      item.available &&
      (category === "All items" || item.category === category) &&
      item.name.toLowerCase().includes(search.toLowerCase()),
  );
  const hasAvailableMenu = menu.some((item) => item.available);
  const unreviewedSamples = menu.filter((item) => item.isSample).length;
  const totalCartQty = cart.reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = cart.reduce((sum, item) => sum + item.lineTotal, 0);
  const discountPercent = Math.min(100, Math.max(0, Number(invoiceDiscount) || 0));
  const discountAmount = Math.round(subtotal * discountPercent) / 100;
  const amountAfterDiscount = Math.max(0, subtotal - discountAmount);
  const cgstRate = businessSettings.gstEnabled ? Number(businessSettings.cgstRate) : 0;
  const sgstRate = businessSettings.gstEnabled ? Number(businessSettings.sgstRate) : 0;
  const combinedGstRate = cgstRate + sgstRate;
  let taxableAmount = amountAfterDiscount;
  let cgstAmount = 0;
  let sgstAmount = 0;
  if (businessSettings.gstEnabled && businessSettings.gstMode === "inclusive") {
    cgstAmount = Math.round(((amountAfterDiscount * cgstRate) / (100 + combinedGstRate)) * 100) / 100;
    sgstAmount = Math.round(((amountAfterDiscount * sgstRate) / (100 + combinedGstRate)) * 100) / 100;
    taxableAmount = Math.round((amountAfterDiscount - cgstAmount - sgstAmount) * 100) / 100;
  } else if (businessSettings.gstEnabled) {
    cgstAmount = Math.round(((amountAfterDiscount * cgstRate) / 100) * 100) / 100;
    sgstAmount = Math.round(((amountAfterDiscount * sgstRate) / 100) * 100) / 100;
  }
  const taxTotal = Math.round((cgstAmount + sgstAmount) * 100) / 100;
  const total =
    businessSettings.gstEnabled && businessSettings.gstMode === "inclusive"
      ? amountAfterDiscount
      : Math.round((taxableAmount + taxTotal) * 100) / 100;

  const emptyMenuTitle = !menu.length
    ? "Your menu is waiting"
    : !hasAvailableMenu
      ? unreviewedSamples
        ? "Review sample prices before billing"
        : "No food is currently available"
      : "No matching food found";
  const emptyMenuText = !menu.length
    ? "Add food in Menu to start taking orders."
    : !hasAvailableMenu
      ? unreviewedSamples
        ? `${unreviewedSamples} suggested items are inactive until you confirm their prices in Menu.`
        : "Mark an item available in Menu before adding it to a bill."
      : "Try another search or category.";

  const getItemQty = (menuItemId, serving) => {
    const found = cart.find((entry) => entry.key === `${menuItemId}:${serving}`);
    return found ? found.quantity : 0;
  };

  const addItem = (food, serving) => {
    const key = `${food._id}:${serving}`;
    setCart((current) => {
      const existing = current.find((item) => item.key === key);
      if (existing) {
        return current.map((item) =>
          item.key === key
            ? {
                ...item,
                quantity: item.quantity + 1,
                lineTotal:
                  Math.round(
                    item.unitPrice * (1 - item.discountPercent / 100) * (item.quantity + 1) * 100,
                  ) / 100,
              }
            : item,
        );
      }
      const unitPrice = serving === "half" ? food.halfPrice : food.fullPrice;
      return [
        ...current,
        {
          key,
          menuItemId: food._id,
          name: food.name,
          serving,
          quantity: 1,
          unitPrice,
          servingLabel:
            serving === "half" ? food.halfLabel || "Half plate" : food.fullLabel || "Full plate",
          discountPercent: Number(food.discountPercent || 0),
          lineTotal:
            Math.round(unitPrice * (1 - Number(food.discountPercent || 0) / 100) * 100) / 100,
        },
      ];
    });
    setError("");
  };

  const changeQuantity = (key, delta) =>
    setCart((current) =>
      current
        .map((item) => {
          if (item.key !== key) return item;
          const quantity = item.quantity + delta;
          return {
            ...item,
            quantity,
            lineTotal:
              Math.round(item.unitPrice * (1 - item.discountPercent / 100) * quantity * 100) / 100,
          };
        })
        .filter((item) => item.quantity > 0),
    );

  const submitBill = async (event) => {
    event.preventDefault();
    if (!cart.length) return setError("Add at least one food item to the bill.");
    setSaving(true);
    setError("");
    setAutoPrintMessage("");
    try {
      const { order } = await api.createOrder({
        customerName,
        customerPhone,
        items: cart.map(({ menuItemId, serving, quantity }) => ({ menuItemId, serving, quantity })),
        invoiceDiscountPercent: discountPercent,
        paymentMethod,
      });

      setCart([]);
      setCustomerName("");
      setCustomerPhone("");
      setInvoiceDiscount("0");
      setMobileView("menu");

      if (autoPrint && isPrinterConnected()) {
        try {
          await printOrderToBluetooth(order, { restaurantName, paperWidth });
          setAutoPrintMessage(`Printed directly to ${printer.deviceName || "MPT-II"}.`);
        } catch (printError) {
          setAutoPrintMessage(`Bill saved, but Bluetooth print failed: ${printError.message}`);
        }
      }

      setReceipt(order);
      await onCreated(order);
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={`billing-layout mobile-view-${mobileView}`}>
      <div className="mobile-billing-tabs" role="tablist" aria-label="Billing sections">
        <button
          type="button"
          role="tab"
          aria-selected={mobileView === "menu"}
          className={mobileView === "menu" ? "active" : ""}
          onClick={() => setMobileView("menu")}
        >
          Menu ({visibleMenu.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileView === "bill"}
          className={mobileView === "bill" ? "active" : ""}
          onClick={() => setMobileView("bill")}
        >
          Bill ({totalCartQty}) · {money(total)}
        </button>
      </div>

      <div className="menu-picker panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">PICK WHAT THEY'RE HAVING</p>
            <h2>Food menu</h2>
          </div>
          <span className="count-pill">{visibleMenu.length} items</span>
        </div>
        <div className="menu-toolbar">
          <div className="search-field">
            <span>⌕</span>
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search food…"
            />
          </div>
          <div className="category-pills">
            {categories.map((item) => (
              <button
                key={item}
                type="button"
                className={category === item ? "selected" : ""}
                onClick={() => setCategory(item)}
              >
                {item}
              </button>
            ))}
          </div>
        </div>
        <div className="food-grid">
          {visibleMenu.map((food) => {
            const halfQty = getItemQty(food._id, "half");
            const fullQty = getItemQty(food._id, "full");
            return (
              <article className="food-card" key={food._id}>
                <div className="food-card-top">
                  <span className="food-emoji">{getFoodEmoji(food.category)}</span>
                  {food.discountPercent > 0 && (
                    <span className="discount-tag">{food.discountPercent}% OFF</span>
                  )}
                </div>
                <p className="food-category">{food.category}</p>
                <h3>{food.name}</h3>
                <div className="food-options">
                  {food.halfPrice != null && (
                    <button type="button" onClick={() => addItem(food, "half")}>
                      <span>{food.halfLabel || "Half plate"}</span>
                      <strong>
                        {money(food.halfPrice * (1 - food.discountPercent / 100))}
                        {halfQty > 0 && <em className="qty-badge">{halfQty}</em>}
                      </strong>
                    </button>
                  )}
                  {food.fullPrice != null && (
                    <button type="button" onClick={() => addItem(food, "full")}>
                      <span>{food.fullLabel || "Full plate"}</span>
                      <strong>
                        {money(food.fullPrice * (1 - food.discountPercent / 100))}
                        {fullQty > 0 && <em className="qty-badge">{fullQty}</em>}
                      </strong>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
          {!visibleMenu.length && (
            <div className="menu-empty">
              <span>☷</span>
              <strong>{emptyMenuTitle}</strong>
              <p>{emptyMenuText}</p>
              {!hasAvailableMenu && (
                <button
                  type="button"
                  className="button button-outline"
                  onClick={() => onNavigate("Menu")}
                >
                  Open Menu to review items →
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <form className="bill-panel panel" onSubmit={submitBill}>
        <div className="panel-heading bill-heading">
          <div>
            <p className="eyebrow">NEW ORDER</p>
            <h2>Customer bill</h2>
          </div>
          <button
            type="button"
            className={`printer-inline-chip ${printer.status}`}
            onClick={onOpenPrinter}
          >
            <span className="printer-dot" />
            {printer.status === "connected"
              ? `${printer.deviceName || "MPT-II"} ready`
              : "Connect MPT-II"}
          </button>
        </div>
        <div className="customer-fields">
          <label>
            Customer name <span className="optional">(optional)</span>
            <input
              value={customerName}
              onChange={(event) => setCustomerName(event.target.value)}
              placeholder="Walk-in customer"
              maxLength={80}
            />
          </label>
          <label>
            Phone <span className="optional">(optional)</span>
            <input
              type="tel"
              value={customerPhone}
              onChange={(event) => setCustomerPhone(event.target.value)}
              placeholder="10-digit number"
              maxLength={20}
            />
          </label>
        </div>
        <div className="cart-heading">
          <strong>Order items</strong>
          <span>{totalCartQty} items</span>
        </div>
        <div className="cart-list">
          {cart.map((item) => (
            <div className="cart-row" key={item.key}>
              <div className="cart-item-name">
                <strong>{item.name}</strong>
                <small>
                  {item.servingLabel} · {money(item.unitPrice)}
                  {item.discountPercent ? ` · ${item.discountPercent}% off` : ""}
                </small>
              </div>
              <div className="quantity-controls">
                <button
                  type="button"
                  aria-label={`Remove one ${item.name}`}
                  onClick={() => changeQuantity(item.key, -1)}
                >
                  −
                </button>
                <span>{item.quantity}</span>
                <button
                  type="button"
                  aria-label={`Add one ${item.name}`}
                  onClick={() => changeQuantity(item.key, 1)}
                >
                  +
                </button>
              </div>
              <strong className="line-total">{money(item.lineTotal)}</strong>
            </div>
          ))}
          {!cart.length && (
            <div className="cart-empty">
              <span>＋</span>
              <p>
                Choose food from the menu
                <br />
                to add it to this bill.
              </p>
            </div>
          )}
        </div>
        <div className="bill-calculations">
          <div>
            <span>Subtotal</span>
            <strong>{money(subtotal)}</strong>
          </div>
          <div className="discount-input-row">
            <label htmlFor="invoice-discount">Bill discount</label>
            <span className="percent-input">
              <input
                id="invoice-discount"
                type="number"
                min="0"
                max="100"
                step="0.5"
                value={invoiceDiscount}
                onChange={(event) => setInvoiceDiscount(event.target.value)}
              />
              <span>%</span>
            </span>
            <strong className="discount-value">− {money(discountAmount)}</strong>
          </div>
          {businessSettings.gstEnabled && (
            <>
              <div>
                <span>Taxable value</span>
                <strong>{money(taxableAmount)}</strong>
              </div>
              <div>
                <span>CGST ({cgstRate}%)</span>
                <strong>{money(cgstAmount)}</strong>
              </div>
              <div>
                <span>SGST ({sgstRate}%)</span>
                <strong>{money(sgstAmount)}</strong>
              </div>
              {businessSettings.gstMode === "inclusive" && (
                <p className="tax-included-note">GST included in menu prices</p>
              )}
            </>
          )}
          <div className="grand-total">
            <span>Total to collect</span>
            <strong>{money(total)}</strong>
          </div>
        </div>
        <label className="payment-select">
          Payment method
          <select
            value={paymentMethod}
            onChange={(event) => setPaymentMethod(event.target.value)}
          >
            <option>Cash</option>
            <option>UPI</option>
            <option>Card</option>
            <option>Other</option>
          </select>
        </label>
        {error && <div className="alert alert-error">{error}</div>}
        <button
          className="button button-primary button-wide create-bill-button"
          type="submit"
          disabled={saving || !cart.length}
        >
          {saving
            ? "Saving bill…"
            : autoPrint && printer.status === "connected"
              ? "Save & Print on MPT-II"
              : "Save bill & open receipt"}{" "}
          <span>→</span>
        </button>
        <p className="secure-note">
          {printer.status === "connected"
            ? `✓ Bluetooth printer ${printer.deviceName || "MPT-II"} connected (${paperWidth} mm).`
            : "✓ Prices and discounts are confirmed by your saved menu."}
        </p>
      </form>

      {mobileView === "menu" && totalCartQty > 0 && (
        <div className="mobile-cart-bar">
          <div>
            <strong>
              {totalCartQty} {totalCartQty === 1 ? "item" : "items"} · {money(total)}
            </strong>
            <small>
              {printer.status === "connected" ? "MPT-II ready" : "Tap to review & print"}
            </small>
          </div>
          <button
            type="button"
            className="button button-primary"
            onClick={() => setMobileView("bill")}
          >
            View bill →
          </button>
        </div>
      )}

      {receipt && (
        <ReceiptModal
          order={receipt}
          onClose={() => {
            setReceipt(null);
            setAutoPrintMessage("");
          }}
          restaurantName={restaurantName}
          paperWidth={paperWidth}
          printer={printer}
          onDirectPrint={onDirectPrint}
          initialStatusMessage={autoPrintMessage}
        />
      )}
    </section>
  );
}

function MenuManager({ menu, onChanged }) {
  const [editing, setEditing] = useState(undefined);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const sampleItemCount = menu.filter((item) => item.isSample).length;

  const saveItem = async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const item = {
      ...(editing?._id ? { _id: editing._id } : {}),
      name: form.get("name"),
      category: form.get("category") || "Other",
      halfPrice: form.get("halfPrice"),
      fullPrice: form.get("fullPrice"),
      halfLabel: form.get("halfLabel"),
      fullLabel: form.get("fullLabel"),
      discountPercent: Number(form.get("discountPercent") || 0),
      available: form.get("available") === "on",
      reviewedSamplePrices: form.get("reviewedSamplePrices") === "on",
    };
    setSaving(true);
    setError("");
    try {
      await api.saveMenuItem(item);
      setEditing(undefined);
      await onChanged();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleAvailability = async (item) => {
    if (item.isSample) {
      setEditing(item);
      return;
    }
    try {
      await api.saveMenuItem({ ...item, available: !item.available });
      await onChanged();
    } catch (toggleError) {
      setError(toggleError.message);
    }
  };

  const removeItem = async (item) => {
    if (!window.confirm(`Delete "${item.name}" from the menu? Existing bills will not be changed.`))
      return;
    try {
      await api.deleteMenuItem(item._id);
      await onChanged();
    } catch (deleteError) {
      setError(deleteError.message);
    }
  };

  const filteredMenu = menu.filter(
    (item) =>
      item.name.toLowerCase().includes(query.toLowerCase()) ||
      item.category.toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <section className="panel management-panel">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">YOUR FOOD, YOUR PRICES</p>
          <h2>
            Menu items <span className="heading-count">{menu.length}</span>
          </h2>
        </div>
        <button
          className="button button-primary"
          onClick={() => {
            setError("");
            setEditing({ halfPrice: "", fullPrice: "", discountPercent: 0, available: true });
          }}
        >
          ＋ Add food item
        </button>
      </div>
      <div className="management-toolbar">
        <div className="search-field">
          <span>⌕</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find food or category…"
          />
        </div>
        <p>
          {sampleItemCount
            ? `${sampleItemCount} suggested prices need your review before selling.`
            : "Changes here appear on your billing menu."}
        </p>
      </div>
      {error && (
        <div className="alert alert-error">
          {error}
          <button onClick={() => setError("")}>Dismiss</button>
        </div>
      )}
      {filteredMenu.length ? (
        <>
          <div className="table-scroll desktop-only-table">
            <table className="data-table menu-table">
              <thead>
                <tr>
                  <th>FOOD ITEM</th>
                  <th>PRICE / SIZE 1</th>
                  <th>PRICE / SIZE 2</th>
                  <th>DISCOUNT</th>
                  <th>AVAILABILITY</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filteredMenu.map((item) => (
                  <tr key={item._id}>
                    <td>
                      <strong>{item.name}</strong>
                      <small>
                        {item.category}
                        {item.isSample ? " · suggested price" : ""}
                      </small>
                    </td>
                    <td>
                      {item.halfPrice == null ? (
                        "—"
                      ) : (
                        <>
                          <strong>{item.halfLabel || "Half plate"}</strong>
                          <small>{money(item.halfPrice)}</small>
                        </>
                      )}
                    </td>
                    <td>
                      {item.fullPrice == null ? (
                        "—"
                      ) : (
                        <>
                          <strong>{item.fullLabel || "Full plate"}</strong>
                          <small>{money(item.fullPrice)}</small>
                        </>
                      )}
                    </td>
                    <td>
                      {item.discountPercent ? (
                        <span className="discount-pill">{item.discountPercent}% off</span>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td>
                      <button
                        className={`availability ${
                          item.isSample
                            ? "is-sample"
                            : item.available
                              ? "is-available"
                              : "is-unavailable"
                        }`}
                        onClick={() => toggleAvailability(item)}
                      >
                        <span />
                        {item.isSample
                          ? "Review price"
                          : item.available
                            ? "Available"
                            : "Unavailable"}
                      </button>
                    </td>
                    <td>
                      <div className="row-actions">
                        <button
                          onClick={() => {
                            setError("");
                            setEditing(item);
                          }}
                        >
                          Edit
                        </button>
                        <button className="danger-text" onClick={() => removeItem(item)}>
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mobile-card-list">
            {filteredMenu.map((item) => (
              <article className="mobile-item-card" key={item._id}>
                <div className="mobile-card-top">
                  <div className="mobile-card-title">
                    <strong>{item.name}</strong>
                    <small>
                      {item.category}
                      {item.isSample ? " · suggested price" : ""}
                    </small>
                  </div>
                  <button
                    className={`availability ${
                      item.isSample
                        ? "is-sample"
                        : item.available
                          ? "is-available"
                          : "is-unavailable"
                    }`}
                    onClick={() => toggleAvailability(item)}
                  >
                    <span />
                    {item.isSample ? "Review price" : item.available ? "Available" : "Unavailable"}
                  </button>
                </div>

                <div className="mobile-card-prices">
                  {item.halfPrice != null && (
                    <span className="price-chip">
                      <small>{item.halfLabel || "Half plate"}</small>
                      <strong>{money(item.halfPrice)}</strong>
                    </span>
                  )}
                  {item.fullPrice != null && (
                    <span className="price-chip">
                      <small>{item.fullLabel || "Full plate"}</small>
                      <strong>{money(item.fullPrice)}</strong>
                    </span>
                  )}
                  {item.discountPercent > 0 && (
                    <span className="discount-pill">{item.discountPercent}% off</span>
                  )}
                </div>

                <div className="mobile-card-actions">
                  <button
                    type="button"
                    className="button button-outline"
                    onClick={() => {
                      setError("");
                      setEditing(item);
                    }}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="button button-quiet danger-text"
                    onClick={() => removeItem(item)}
                  >
                    Delete
                  </button>
                </div>
              </article>
            ))}
          </div>
        </>
      ) : (
        <EmptyState
          title={menu.length ? "No food matches that search" : "Start with your first menu item"}
          text={
            menu.length
              ? "Try a different name or category."
              : "Add one or two serving sizes and prices, then set a discount if needed."
          }
          action={menu.length ? undefined : "＋ Add food item"}
          onClick={
            menu.length
              ? undefined
              : () =>
                  setEditing({
                    halfPrice: "",
                    fullPrice: "",
                    discountPercent: 0,
                    available: true,
                  })
          }
        />
      )}

      {editing !== undefined && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setEditing(undefined);
          }}
        >
          <form className="edit-modal" onSubmit={saveItem}>
            <div className="modal-heading">
              <div>
                <p className="eyebrow">{editing._id ? "UPDATE YOUR MENU" : "GROW YOUR MENU"}</p>
                <h2>{editing._id ? "Edit food item" : "Add food item"}</h2>
              </div>
              <button
                className="close-button"
                type="button"
                onClick={() => setEditing(undefined)}
              >
                ×
              </button>
            </div>
            <label>
              Food / drink name
              <input
                name="name"
                defaultValue={editing.name || ""}
                placeholder="e.g. Paneer Butter Masala, 1 L Water Bottle"
                maxLength={80}
                required
                autoFocus
              />
            </label>
            <label>
              Category / type
              <input
                name="category"
                list="food-category-suggestions"
                defaultValue={editing.category || ""}
                placeholder="e.g. Water bottle, Cold drinks"
                maxLength={40}
              />
              <datalist id="food-category-suggestions">
                {categorySuggestions.map((cat) => (
                  <option key={cat} value={cat} />
                ))}
              </datalist>
            </label>
            <div className="price-fields">
              <label>
                Size / serving 1 <span className="optional">(optional)</span>
                <input
                  name="halfLabel"
                  maxLength={30}
                  defaultValue={editing.halfLabel || "Half plate"}
                  placeholder="e.g. 250 ml bottle"
                />
                <div className="rupee-input">
                  <span>₹</span>
                  <input
                    name="halfPrice"
                    type="number"
                    min="0"
                    step="0.01"
                    defaultValue={editing.halfPrice ?? ""}
                    placeholder="0.00"
                  />
                </div>
              </label>
              <label>
                Size / serving 2 <span className="optional">(optional)</span>
                <input
                  name="fullLabel"
                  maxLength={30}
                  defaultValue={editing.fullLabel || "Full plate"}
                  placeholder="e.g. 1 L bottle"
                />
                <div className="rupee-input">
                  <span>₹</span>
                  <input
                    name="fullPrice"
                    type="number"
                    min="0"
                    step="0.01"
                    defaultValue={editing.fullPrice ?? ""}
                    placeholder="0.00"
                  />
                </div>
              </label>
            </div>
            <label>
              Item discount <span className="optional">(applied to both sizes)</span>
              <div className="discount-form-input">
                <input
                  name="discountPercent"
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  defaultValue={editing.discountPercent || 0}
                />
                <span>% off</span>
              </div>
            </label>
            {editing.isSample && (
              <>
                <div className="alert alert-warning">
                  These are suggested starter prices, not your confirmed rates. Check and update them
                  before enabling this item.
                </div>
                <label className="checkbox-field">
                  <input name="reviewedSamplePrices" type="checkbox" required />
                  <span>
                    <strong>I reviewed these prices</strong>
                    <small>Confirm before saving this sample menu item.</small>
                  </span>
                </label>
              </>
            )}
            <label className="checkbox-field">
              <input
                name="available"
                type="checkbox"
                defaultChecked={editing.available !== false}
              />
              <span>
                <strong>Available to order</strong>
                <small>Turn this off when the food is sold out.</small>
              </span>
            </label>
            {error && <div className="alert alert-error">{error}</div>}
            <div className="modal-actions">
              <button
                className="button button-outline"
                type="button"
                onClick={() => setEditing(undefined)}
              >
                Cancel
              </button>
              <button className="button button-primary" type="submit" disabled={saving}>
                {saving ? "Saving…" : "Save menu item"}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

function OrderHistory({ orders, restaurantName, paperWidth, printer, onDirectPrint }) {
  const [query, setQuery] = useState("");
  const filtered = orders.filter((order) =>
    `${order.customerName} ${order.customerPhone} ${order.invoiceNo}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  const [receipt, setReceipt] = useState(null);

  return (
    <section className="panel management-panel">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">EVERY ORDER, ACCOUNTED FOR</p>
          <h2>
            Bill history <span className="heading-count">{orders.length}</span>
          </h2>
        </div>
      </div>
      <div className="management-toolbar">
        <div className="search-field">
          <span>⌕</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search customer or invoice…"
          />
        </div>
        <p>Most recent bills appear first.</p>
      </div>
      {filtered.length ? (
        <OrderTable orders={filtered} onPrint={setReceipt} onDirectPrint={onDirectPrint} />
      ) : (
        <EmptyState
          title={orders.length ? "No bills found" : "No bills yet"}
          text={
            orders.length
              ? "Try another customer name or invoice number."
              : "Your completed customer bills will show up here."
          }
        />
      )}
      {receipt && (
        <ReceiptModal
          order={receipt}
          onClose={() => setReceipt(null)}
          restaurantName={restaurantName}
          paperWidth={paperWidth}
          printer={printer}
          onDirectPrint={onDirectPrint}
        />
      )}
    </section>
  );
}

function OrderTable({ orders, onPrint, onDirectPrint }) {
  const [printingId, setPrintingId] = useState("");
  const [printError, setPrintError] = useState("");

  const quickBtPrint = async (order) => {
    if (!onDirectPrint) return;
    setPrintingId(order._id);
    setPrintError("");
    try {
      await onDirectPrint(order);
    } catch (error) {
      setPrintError(error.message);
    } finally {
      setPrintingId("");
    }
  };

  return (
    <>
      {printError && (
        <div className="alert alert-error" style={{ marginBottom: 12 }}>
          <span>{printError}</span>
          <button onClick={() => setPrintError("")}>Dismiss</button>
        </div>
      )}
      <div className="table-scroll desktop-only-table">
        <table className="data-table">
          <thead>
            <tr>
              <th>INVOICE</th>
              <th>CUSTOMER</th>
              <th>DATE & TIME</th>
              <th>PAYMENT</th>
              <th>AMOUNT</th>
              {(onPrint || onDirectPrint) && <th />}
            </tr>
          </thead>
          <tbody>
            {orders.map((order) => (
              <tr key={order._id}>
                <td>
                  <span className="invoice-code">{order.invoiceNo}</span>
                </td>
                <td>
                  <strong>{order.customerName || "Walk-in customer"}</strong>
                  {order.customerPhone && <small>{order.customerPhone}</small>}
                </td>
                <td>{dateTime(order.createdAt)}</td>
                <td>
                  <span className="payment-pill">{order.paymentMethod}</span>
                </td>
                <td>
                  <strong>{money(order.total)}</strong>
                </td>
                {(onPrint || onDirectPrint) && (
                  <td>
                    <div className="row-actions">
                      {onDirectPrint && (
                        <button
                          type="button"
                          disabled={printingId === order._id}
                          onClick={() => quickBtPrint(order)}
                        >
                          {printingId === order._id ? "Printing…" : "BT Print"}
                        </button>
                      )}
                      {onPrint && (
                        <button
                          type="button"
                          className="text-button print-link"
                          onClick={() => onPrint(order)}
                        >
                          Receipt ↗
                        </button>
                      )}
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mobile-card-list">
        {orders.map((order) => (
          <article className="mobile-item-card" key={order._id}>
            <div className="mobile-card-top">
              <div className="mobile-card-title">
                <span className="invoice-code">{order.invoiceNo}</span>
                <strong>{order.customerName || "Walk-in customer"}</strong>
                {order.customerPhone && <small>{order.customerPhone}</small>}
              </div>
              <div className="mobile-order-amount">
                <strong>{money(order.total)}</strong>
                <span className="payment-pill">{order.paymentMethod}</span>
              </div>
            </div>
            <div className="mobile-order-meta">
              <small>{dateTime(order.createdAt)}</small>
              <small>{(order.items || []).length} items</small>
            </div>
            {(onPrint || onDirectPrint) && (
              <div className="mobile-card-actions">
                {onDirectPrint && (
                  <button
                    type="button"
                    className="button button-primary"
                    disabled={printingId === order._id}
                    onClick={() => quickBtPrint(order)}
                  >
                    {printingId === order._id ? "Printing…" : "Direct Print (MPT-II)"}
                  </button>
                )}
                {onPrint && (
                  <button
                    type="button"
                    className="button button-outline"
                    onClick={() => onPrint(order)}
                  >
                    Receipt
                  </button>
                )}
              </div>
            )}
          </article>
        ))}
      </div>
    </>
  );
}

function BluetoothPrinterPanel({ printer, autoPrint, paperWidth, restaurantName, onAutoPrintChange }) {
  const [busy, setBusy] = useState(false);
  const [statusNote, setStatusNote] = useState("");
  const [error, setError] = useState("");

  const handleConnectBt = async () => {
    setBusy(true);
    setError("");
    setStatusNote("");
    try {
      const next = await connectBluetoothPrinter();
      setStatusNote(`Connected to ${next.deviceName || "MPT-II"}.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleConnectSerial = async () => {
    setBusy(true);
    setError("");
    setStatusNote("");
    try {
      const next = await connectSerialPrinter();
      setStatusNote(`Connected to ${next.deviceName}.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleTestPrint = async () => {
    setBusy(true);
    setError("");
    setStatusNote("");
    try {
      await printTestReceipt({ restaurantName, paperWidth });
      setStatusNote("Test receipt printed on MPT-II!");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    setError("");
    setStatusNote("");
    await disconnectPrinter();
    setBusy(false);
  };

  return (
    <div className="printer-control-box">
      <div className={`printer-status-banner ${printer.status}`}>
        <span className="printer-dot" />
        <div>
          <strong>
            {printer.status === "connected"
              ? `Connected: ${printer.deviceName || "MPT-II"}`
              : printer.status === "connecting"
                ? "Connecting to printer…"
                : "Bluetooth printer not connected"}
          </strong>
          <small>
            {printer.status === "connected"
              ? `Ready via ${printer.transport === "serial" ? "Serial COM" : "Bluetooth BLE"} (${paperWidth} mm)`
              : "Turn on your MPT-II printer & phone Bluetooth, then tap Connect."}
          </small>
        </div>
      </div>

      <div className="printer-buttons">
        <button
          type="button"
          className="button button-primary"
          disabled={busy || !printer.bluetoothSupported}
          onClick={handleConnectBt}
        >
          {printer.status === "connected" ? "Reconnect Bluetooth" : "Connect MPT-II (Bluetooth)"}
        </button>
        {printer.status === "connected" && (
          <>
            <button
              type="button"
              className="button button-outline"
              disabled={busy}
              onClick={handleTestPrint}
            >
              Test Print
            </button>
            <button
              type="button"
              className="button button-quiet danger-text"
              disabled={busy}
              onClick={handleDisconnect}
            >
              Disconnect
            </button>
          </>
        )}
        {printer.serialSupported && (
          <button
            type="button"
            className="button button-outline"
            disabled={busy}
            onClick={handleConnectSerial}
          >
            Serial / USB COM
          </button>
        )}
      </div>

      <label className="checkbox-field" style={{ marginTop: 12 }}>
        <input
          type="checkbox"
          checked={autoPrint}
          onChange={(event) => onAutoPrintChange(event.target.checked)}
        />
        <span>
          <strong>Auto-print bill when saved</strong>
          <small>Automatically prints receipt on connected MPT-II right after saving a bill.</small>
        </span>
      </label>

      {!printer.bluetoothSupported && (
        <div className="alert alert-warning" style={{ marginTop: 10 }}>
          Web Bluetooth requires Chrome on Android/Desktop over HTTPS (or localhost). System Print
          still works on all browsers.
        </div>
      )}
      {(error || printer.error) && (
        <div className="alert alert-error" style={{ marginTop: 10 }}>
          {error || printer.error}
        </div>
      )}
      {statusNote && (
        <p className="saved-note" style={{ marginTop: 10 }}>
          ✓ {statusNote}
        </p>
      )}
    </div>
  );
}

function PrinterModal({
  printer,
  autoPrint,
  paperWidth,
  restaurantName,
  onAutoPrintChange,
  onClose,
}) {
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="edit-modal">
        <div className="modal-heading">
          <div>
            <p className="eyebrow">DRIVERLESS THERMAL PRINT</p>
            <h2>MPT-II Bluetooth Printer</h2>
          </div>
          <button className="close-button" type="button" onClick={onClose}>
            ×
          </button>
        </div>
        <BluetoothPrinterPanel
          printer={printer}
          autoPrint={autoPrint}
          paperWidth={paperWidth}
          restaurantName={restaurantName}
          onAutoPrintChange={onAutoPrintChange}
        />
        <div className="printer-tip" style={{ marginTop: 0 }}>
          <span>i</span>
          <p>
            <strong>No driver needed:</strong> Uses Chrome Web Bluetooth directly with MPT-II ESC/POS
            printers. If your MPT-II only supports Classic Bluetooth SPP on Windows, pair it in OS
            Bluetooth settings and choose <strong>Serial / USB COM</strong>.
          </p>
        </div>
      </div>
    </div>
  );
}

function Settings({
  businessSettings,
  paperWidth,
  printer,
  autoPrint,
  restaurantName,
  onSave,
  onPaperWidthChange,
  onAutoPrintChange,
}) {
  const [form, setForm] = useState(businessSettings);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState("");
  const [pwSaved, setPwSaved] = useState("");

  useEffect(() => {
    setForm(businessSettings);
  }, [businessSettings]);

  const updateField = (name, value) => {
    setForm((current) => ({ ...current, [name]: value }));
    setSaved(false);
  };

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setSaved(false);
    setError("");
    try {
      await onSave(form);
      setSaved(true);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  };

  const submitPassword = async (event) => {
    event.preventDefault();
    setPwError("");
    setPwSaved("");
    if (newPassword.length < 8) {
      setPwError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError("New password and confirm password do not match.");
      return;
    }
    setPwSaving(true);
    try {
      const res = await api.changePassword(currentPassword, newPassword);
      setPwSaved(res.message || "Password updated successfully.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      setPwError(err.message);
    } finally {
      setPwSaving(false);
    }
  };

  return (
    <div className="settings-stack">
      <form className="settings-grid" onSubmit={submit}>
        <article className="panel settings-card">
          <p className="eyebrow">MPT-II DIRECT BLUETOOTH</p>
          <h2>Thermal printer & paper</h2>
          <p className="muted">Connect MPT-II over Bluetooth without any driver and pick paper width.</p>
          <BluetoothPrinterPanel
            printer={printer}
            autoPrint={autoPrint}
            paperWidth={paperWidth}
            restaurantName={restaurantName}
            onAutoPrintChange={onAutoPrintChange}
          />
          <div className="width-options" style={{ marginTop: 14 }}>
            {[
              ["58", "58 mm", "MPT-II & portable Bluetooth printers"],
              ["80", "80 mm", "Wider desktop receipt printer"],
            ].map(([width, title, caption]) => (
              <button
                key={width}
                type="button"
                className={`width-option ${paperWidth === width ? "selected" : ""}`}
                onClick={() => onPaperWidthChange(width)}
              >
                <span className="radio-dot" />
                <span className={`paper-preview paper-${width}`}>
                  <i />
                  <i />
                  <i />
                  <i />
                </span>
                <span>
                  <strong>{title}</strong>
                  <small>{caption}</small>
                </span>
              </button>
            ))}
          </div>
        </article>

        <article className="panel settings-card">
          <p className="eyebrow">ON EVERY RECEIPT</p>
          <h2>Restaurant details</h2>
          <p className="muted">Saved to your account and printed on new customer bills.</p>
          <label>
            Business name
            <input
              maxLength={80}
              value={form.businessName}
              onChange={(event) => updateField("businessName", event.target.value)}
              placeholder="Khushi Food Center"
              required
            />
          </label>
          <label style={{ marginTop: 12 }}>
            Restaurant address
            <textarea
              maxLength={300}
              rows={3}
              value={form.businessAddress}
              onChange={(event) => updateField("businessAddress", event.target.value)}
              placeholder="Street, area, city, state and PIN code"
            />
          </label>
        </article>

        <article className="panel settings-card">
          <p className="eyebrow">TAX INVOICE</p>
          <h2>GST details</h2>
          <p className="muted">
            GST is optional. Configure your registered details before enabling it on bills.
          </p>
          <label className="checkbox-field settings-gst-toggle">
            <input
              type="checkbox"
              checked={form.gstEnabled}
              onChange={(event) => updateField("gstEnabled", event.target.checked)}
            />
            <span>
              <strong>Apply GST to new bills</strong>
              <small>Existing bills keep their saved tax details.</small>
            </span>
          </label>
          <label>
            GSTIN
            <input
              value={form.gstin}
              onChange={(event) => updateField("gstin", event.target.value.toUpperCase())}
              placeholder="15-character GSTIN"
              maxLength={15}
              autoCapitalize="characters"
            />
          </label>
          <div className="price-fields tax-rates">
            <label>
              CGST rate (%)
              <input
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={form.cgstRate}
                onChange={(event) => updateField("cgstRate", event.target.value)}
              />
            </label>
            <label>
              SGST rate (%)
              <input
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={form.sgstRate}
                onChange={(event) => updateField("sgstRate", event.target.value)}
              />
            </label>
          </div>
          <label>
            Menu price tax treatment
            <select
              className="settings-select"
              value={form.gstMode}
              onChange={(event) => updateField("gstMode", event.target.value)}
            >
              <option value="inclusive">Prices already include GST</option>
              <option value="exclusive">Add GST on top of menu prices</option>
            </select>
          </label>
          <p className="tax-mode-note">
            {form.gstMode === "inclusive"
              ? "The bill shows the GST split without adding it again to the menu price."
              : "CGST and SGST are added after the bill discount."}
          </p>
        </article>

        <div className="settings-save-row">
          {error && <div className="alert alert-error">{error}</div>}
          {saved && <p className="saved-note">✓ Restaurant and GST settings saved for all devices.</p>}
          <button className="button button-primary" type="submit" disabled={saving}>
            {saving ? "Saving settings…" : "Save business settings"}
          </button>
        </div>
      </form>

      <form className="panel settings-card password-card" onSubmit={submitPassword}>
        <p className="eyebrow">ADMIN SECURITY</p>
        <h2>Change admin password</h2>
        <p className="muted">Update your login password anytime. Minimum 8 characters.</p>
        <div className="password-fields-grid">
          <label>
            Current password
            <input
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              placeholder="Enter current password"
              required
            />
          </label>
          <label>
            New password
            <input
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              placeholder="Minimum 8 characters"
              minLength={8}
              required
            />
          </label>
          <label>
            Confirm new password
            <input
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              placeholder="Re-enter new password"
              minLength={8}
              required
            />
          </label>
        </div>
        {pwError && (
          <div className="alert alert-error" style={{ marginTop: 12 }}>
            {pwError}
          </div>
        )}
        {pwSaved && (
          <p className="saved-note" style={{ marginTop: 12 }}>
            ✓ {pwSaved}
          </p>
        )}
        <div className="settings-save-row" style={{ marginTop: 14 }}>
          <button className="button button-primary" type="submit" disabled={pwSaving}>
            {pwSaving ? "Updating password…" : "Update password"}
          </button>
        </div>
      </form>
    </div>
  );
}

function ReceiptModal({
  order,
  onClose,
  restaurantName,
  paperWidth,
  printer,
  onDirectPrint,
  initialStatusMessage = "",
}) {
  const items = order.items || [];
  const businessName = order.businessName || restaurantName || "Khushi Food Center";
  const customerName = order.customerName || "Walk-in customer";
  const [printing, setPrinting] = useState(false);
  const [btStatus, setBtStatus] = useState(initialStatusMessage);
  const [btError, setBtError] = useState("");

  const handleBluetoothPrint = async () => {
    setPrinting(true);
    setBtError("");
    setBtStatus("");
    try {
      await onDirectPrint(order);
      setBtStatus(`Printed to ${printer?.deviceName || "MPT-II"}!`);
    } catch (error) {
      setBtError(error.message);
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div
      className="modal-backdrop receipt-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="receipt-modal">
        <div className="receipt-screen-heading">
          <div>
            <p className="eyebrow">BILL SAVED</p>
            <h2>Receipt is ready</h2>
            <p className="muted">
              {order.invoiceNo} · {money(order.total)}
            </p>
          </div>
          <button className="close-button" onClick={onClose}>
            ×
          </button>
        </div>
        {btStatus && (
          <div className="alert alert-success" style={{ marginBottom: 12 }}>
            <span>✓ {btStatus}</span>
          </div>
        )}
        {btError && (
          <div className="alert alert-error" style={{ marginBottom: 12 }}>
            <span>{btError}</span>
          </div>
        )}
        <div className={`receipt-paper paper-${paperWidth}`}>
          <img className="receipt-logo" src={logoUrl} alt="Khushi Food Center" />
          <div className="receipt-shop">{businessName}</div>
          {order.businessAddress && <div className="receipt-address">{order.businessAddress}</div>}
          {order.gstin && <div className="receipt-gstin">GSTIN: {order.gstin}</div>}
          <div className="receipt-subtitle">
            {order.gstEnabled ? "TAX INVOICE" : "CUSTOMER RECEIPT"}
          </div>
          <div className="receipt-rule" />
          <div className="receipt-meta">
            <span>Bill</span>
            <strong>{order.invoiceNo}</strong>
            <span>Date</span>
            <strong>{dateTime(order.createdAt)}</strong>
            <span>Customer</span>
            <strong>{customerName}</strong>
            {order.customerPhone && (
              <>
                <span>Phone</span>
                <strong>{order.customerPhone}</strong>
              </>
            )}
          </div>
          <div className="receipt-rule" />
          <div className="receipt-items-heading">
            <span>ITEM</span>
            <span>AMOUNT</span>
          </div>
          {items.map((item, index) => (
            <div className="receipt-line" key={`${item.name}-${index}`}>
              <div>
                <strong>{item.name}</strong>
                <small>
                  {item.servingLabel || (item.serving === "half" ? "Half plate" : "Full plate")} ×{" "}
                  {item.quantity} @ {money(item.unitPrice)}
                  {item.discountPercent ? ` · ${item.discountPercent}% off` : ""}
                </small>
              </div>
              <strong>{money(item.lineTotal)}</strong>
            </div>
          ))}
          <div className="receipt-rule" />
          <div className="receipt-sum">
            <span>Subtotal</span>
            <strong>{money(order.subtotal)}</strong>
          </div>
          {order.invoiceDiscountAmount > 0 && (
            <div className="receipt-sum">
              <span>Bill discount ({order.invoiceDiscountPercent}%)</span>
              <strong>− {money(order.invoiceDiscountAmount)}</strong>
            </div>
          )}
          {order.gstEnabled && (
            <>
              <div className="receipt-sum">
                <span>Taxable value</span>
                <strong>{money(order.taxableAmount)}</strong>
              </div>
              <div className="receipt-sum">
                <span>CGST ({order.cgstRate}%)</span>
                <strong>{money(order.cgstAmount)}</strong>
              </div>
              <div className="receipt-sum">
                <span>SGST ({order.sgstRate}%)</span>
                <strong>{money(order.sgstAmount)}</strong>
              </div>
              {order.gstMode === "inclusive" && (
                <div className="receipt-tax-note">GST included in menu prices</div>
              )}
            </>
          )}
          <div className="receipt-total">
            <span>TOTAL</span>
            <strong>{money(order.total)}</strong>
          </div>
          <div className="receipt-payment">Paid by {order.paymentMethod}</div>
          <div className="receipt-thanks">Thank you! Visit again.</div>
          <div className="receipt-subtitle">— PLEASE KEEP THIS RECEIPT —</div>
        </div>
        <div className="receipt-actions">
          <button className="button button-outline" onClick={onClose}>
            Close
          </button>
          <button className="button button-outline" onClick={() => window.print()}>
            System print
          </button>
          <button
            className="button button-primary"
            disabled={printing}
            onClick={handleBluetoothPrint}
          >
            {printing
              ? "Printing…"
              : printer?.status === "connected"
                ? "Print on MPT-II ↗"
                : "Connect & Print MPT-II"}
          </button>
        </div>
        <p className="print-hint">
          {printer?.status === "connected"
            ? `Connected to ${printer.deviceName || "MPT-II"} (${paperWidth} mm) — prints directly without driver.`
            : "Tap Connect & Print MPT-II to print directly over Bluetooth, or use System print."}
        </p>
      </div>
    </div>
  );
}

function EmptyState({ title, text, action, onClick }) {
  return (
    <div className="empty-state">
      <div className="empty-illustration">✳</div>
      <h3>{title}</h3>
      <p>{text}</p>
      {action && (
        <button className="button button-outline" onClick={onClick}>
          {action}
        </button>
      )}
    </div>
  );
}

export default App;
