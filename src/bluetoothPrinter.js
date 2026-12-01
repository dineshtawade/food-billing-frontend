// Driverless ESC/POS Bluetooth (Web Bluetooth) + Serial fallback for MPT-II thermal printers.

const PRINTER_STORAGE_KEY = "foodCenterBluetoothPrinterName";
const AUTO_PRINT_KEY = "foodCenterAutoPrint";

// Common GATT service and write characteristic UUIDs used by MPT-II / PT-210 / ESC-POS BLE printers.
const PRINTER_SERVICE_UUIDS = [
  "000018f0-0000-1000-8000-00805f9b34fb",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
  "0000ffe0-0000-1000-8000-00805f9b34fb",
  "0000ff00-0000-1000-8000-00805f9b34fb",
  "0000ae30-0000-1000-8000-00805f9b34fb",
  "0000fee7-0000-1000-8000-00805f9b34fb",
  "00001101-0000-1000-8000-00805f9b34fb",
];

const PREFERRED_WRITE_CHAR_UUIDS = new Set([
  "00002af1-0000-1000-8000-00805f9b34fb",
  "bef8d6c9-9c21-4c9e-b632-bd58c1009f9f",
  "49535343-8841-43f4-a8d4-ecbe34729bb3",
  "0000ffe1-0000-1000-8000-00805f9b34fb",
  "0000ff02-0000-1000-8000-00805f9b34fb",
  "0000ae01-0000-1000-8000-00805f9b34fb",
]);

const listeners = new Set();

let state = {
  status: "disconnected", // "disconnected" | "connecting" | "connected"
  deviceName: "",
  transport: null, // "bluetooth" | "serial" | null
  error: "",
};

let bleDevice = null;
let bleCharacteristic = null;
let serialPort = null;
let serialWriter = null;

function notify() {
  const snapshot = getPrinterState();
  for (const listener of listeners) {
    listener(snapshot);
  }
}

function setState(patch) {
  state = { ...state, ...patch };
  notify();
}

export function getPrinterState() {
  return {
    ...state,
    bluetoothSupported: typeof navigator !== "undefined" && Boolean(navigator.bluetooth),
    serialSupported: typeof navigator !== "undefined" && Boolean(navigator.serial),
    savedDeviceName: getSavedPrinterName(),
  };
}

export function subscribePrinter(listener) {
  listeners.add(listener);
  listener(getPrinterState());
  return () => listeners.delete(listener);
}

export function getSavedPrinterName() {
  try {
    return localStorage.getItem(PRINTER_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

function savePrinterName(name) {
  try {
    if (name) localStorage.setItem(PRINTER_STORAGE_KEY, name);
    else localStorage.removeItem(PRINTER_STORAGE_KEY);
  } catch {
    // Ignore storage failures.
  }
}

export function getAutoPrintEnabled() {
  try {
    const saved = localStorage.getItem(AUTO_PRINT_KEY);
    return saved === null ? true : saved === "true";
  } catch {
    return true;
  }
}

export function setAutoPrintEnabled(enabled) {
  try {
    localStorage.setItem(AUTO_PRINT_KEY, enabled ? "true" : "false");
  } catch {
    // Ignore storage failures.
  }
}

function handleBleDisconnected() {
  bleCharacteristic = null;
  if (state.transport === "bluetooth") {
    setState({
      status: "disconnected",
      transport: null,
      error: "Bluetooth printer disconnected.",
    });
  }
}

async function resolveWritableCharacteristic(server) {
  const services = await server.getPrimaryServices();
  let fallback = null;

  for (const service of services) {
    let characteristics = [];
    try {
      characteristics = await service.getCharacteristics();
    } catch {
      continue;
    }

    for (const ch of characteristics) {
      const canWrite = ch.properties.writeWithoutResponse || ch.properties.write;
      if (!canWrite) continue;
      if (PREFERRED_WRITE_CHAR_UUIDS.has(ch.uuid.toLowerCase())) {
        return ch;
      }
      if (!fallback) fallback = ch;
    }
  }

  return fallback;
}

async function openBleGatt(device) {
  if (!device.gatt) {
    throw new Error("Selected Bluetooth device does not support GATT printing.");
  }
  const server = device.gatt.connected ? device.gatt : await device.gatt.connect();
  const characteristic = await resolveWritableCharacteristic(server);
  if (!characteristic) {
    throw new Error(
      "Could not find a printable Bluetooth GATT service on this device. Make sure it is a BLE MPT-II printer or try Serial COM mode.",
    );
  }

  bleDevice = device;
  bleCharacteristic = characteristic;
  device.removeEventListener("gattserverdisconnected", handleBleDisconnected);
  device.addEventListener("gattserverdisconnected", handleBleDisconnected);

  const name = device.name || "MPT-II Printer";
  savePrinterName(name);
  setState({
    status: "connected",
    deviceName: name,
    transport: "bluetooth",
    error: "",
  });
}

export async function connectBluetoothPrinter() {
  if (typeof navigator === "undefined" || !navigator.bluetooth) {
    const message =
      "Web Bluetooth is not supported in this browser. Use Chrome on Android/Desktop over HTTPS (or localhost), or use System Print.";
    setState({ error: message });
    throw new Error(message);
  }

  setState({ status: "connecting", error: "" });
  try {
    const device = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: PRINTER_SERVICE_UUIDS,
    });
    await openBleGatt(device);
    return getPrinterState();
  } catch (error) {
    const message =
      error?.name === "NotFoundError"
        ? "No Bluetooth printer selected."
        : error?.message || "Could not connect to Bluetooth printer.";
    setState({
      status: bleCharacteristic ? "connected" : "disconnected",
      error: message,
    });
    throw new Error(message);
  }
}

export async function connectSerialPrinter() {
  if (typeof navigator === "undefined" || !navigator.serial) {
    const message = "Web Serial is not supported in this browser. Use Chrome/Edge on desktop.";
    setState({ error: message });
    throw new Error(message);
  }

  setState({ status: "connecting", error: "" });
  try {
    const port = await navigator.serial.requestPort();
    await port.open({ baudRate: 9600 });
    serialPort = port;
    serialWriter = port.writable?.getWriter() || null;
    if (!serialWriter) {
      throw new Error("Selected printer port is not writable.");
    }
    const name = "MPT-II (Serial/COM)";
    savePrinterName(name);
    setState({
      status: "connected",
      deviceName: name,
      transport: "serial",
      error: "",
    });
    return getPrinterState();
  } catch (error) {
    const message =
      error?.name === "NotFoundError"
        ? "No serial printer port selected."
        : error?.message || "Could not open serial printer port.";
    setState({ status: "disconnected", transport: null, error: message });
    throw new Error(message);
  }
}

export async function tryAutoReconnectPrinter() {
  if (typeof navigator === "undefined" || !navigator.bluetooth?.getDevices) return false;
  if (state.status === "connected" && bleDevice?.gatt?.connected) return true;

  try {
    const devices = await navigator.bluetooth.getDevices();
    if (!devices.length) return false;
    const savedName = getSavedPrinterName();
    const target =
      devices.find((d) => savedName && d.name === savedName) ||
      devices.find((d) => /mpt|pt-?210|printer|pos/i.test(d.name || "")) ||
      devices[0];
    if (!target) return false;

    setState({ status: "connecting", error: "" });
    await openBleGatt(target);
    return true;
  } catch {
    setState({ status: "disconnected", transport: null, error: "" });
    return false;
  }
}

export async function disconnectPrinter() {
  try {
    if (bleDevice?.gatt?.connected) {
      bleDevice.gatt.disconnect();
    }
  } catch {
    // Ignore disconnect errors.
  }
  try {
    if (serialWriter) {
      serialWriter.releaseLock();
    }
    if (serialPort) {
      await serialPort.close();
    }
  } catch {
    // Ignore close errors.
  }

  bleCharacteristic = null;
  bleDevice = null;
  serialWriter = null;
  serialPort = null;
  setState({ status: "disconnected", deviceName: "", transport: null, error: "" });
}

export function isPrinterConnected() {
  if (state.transport === "bluetooth") {
    const connected = Boolean(bleDevice?.gatt?.connected && bleCharacteristic);
    if (!connected && state.status === "connected") {
      handleBleDisconnected();
    }
    return connected;
  }
  if (state.transport === "serial") {
    return Boolean(serialPort?.writable && serialWriter);
  }
  return false;
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function writeRawBytes(bytes) {
  if (state.transport === "bluetooth") {
    if (!bleDevice) throw new Error("Bluetooth printer is not connected.");
    if (!bleDevice.gatt?.connected || !bleCharacteristic) {
      await openBleGatt(bleDevice);
    }

    const chunkSize = 20; // Safe BLE ATT payload size for MPT-II modules
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      const chunk = bytes.slice(offset, offset + chunkSize);
      if (bleCharacteristic.properties.writeWithoutResponse) {
        await bleCharacteristic.writeValueWithoutResponse(chunk);
      } else {
        await bleCharacteristic.writeValueWithResponse(chunk);
      }
      await delay(18);
    }
    return;
  }

  if (state.transport === "serial" && serialWriter) {
    await serialWriter.write(bytes);
    return;
  }

  throw new Error("Connect your MPT-II printer first.");
}

// ESC/POS byte helpers (ASCII-safe for MPT-II CP437/GBK firmware)
function toAscii(text) {
  return String(text ?? "")
    .replace(/₹/g, "Rs.")
    .replace(/–|—/g, "-")
    .replace(/·/g, "|")
    .replace(/[^\x20-\x7E\n]/g, " ");
}

function encodeAscii(text) {
  const clean = toAscii(text);
  const out = new Uint8Array(clean.length);
  for (let i = 0; i < clean.length; i += 1) {
    out[i] = clean.charCodeAt(i) & 0x7f;
  }
  return out;
}

function concatBytes(parts) {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    merged.set(part, offset);
    offset += part.length;
  }
  return merged;
}

function formatMoneyAscii(value) {
  return `Rs.${Number(value || 0).toFixed(2)}`;
}

function padColumns(left, right, width) {
  const l = toAscii(left);
  const r = toAscii(right);
  const gap = width - l.length - r.length;
  if (gap >= 1) return `${l}${" ".repeat(gap)}${r}`;
  const maxLeft = Math.max(1, width - r.length - 1);
  return `${l.slice(0, maxLeft)} ${r}`;
}

function wrapText(text, width) {
  const words = toAscii(text).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= width) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

const ESC = 0x1b;
const GS = 0x1d;
const CMD_INIT = new Uint8Array([ESC, 0x40]);
const CMD_ALIGN_LEFT = new Uint8Array([ESC, 0x61, 0x00]);
const CMD_ALIGN_CENTER = new Uint8Array([ESC, 0x61, 0x01]);
const CMD_BOLD_ON = new Uint8Array([ESC, 0x45, 0x01]);
const CMD_BOLD_OFF = new Uint8Array([ESC, 0x45, 0x00]);
const CMD_SIZE_NORMAL = new Uint8Array([GS, 0x21, 0x00]);
const CMD_SIZE_TALL = new Uint8Array([GS, 0x21, 0x01]);

export function buildEscPosReceipt(order, { restaurantName = "Khushi Food Center", paperWidth = "58" } = {}) {
  const cols = paperWidth === "80" ? 48 : 32;
  const rule = `${"-".repeat(cols)}\n`;
  const shopName = order.businessName || restaurantName || "Khushi Food Center";
  const customerName = order.customerName || "Walk-in customer";
  const dateText = new Intl.DateTimeFormat("en-IN", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(order.createdAt || Date.now()));

  const parts = [CMD_INIT, CMD_ALIGN_CENTER, CMD_BOLD_ON, CMD_SIZE_TALL];
  for (const line of wrapText(shopName, cols)) {
    parts.push(encodeAscii(`${line}\n`));
  }
  parts.push(CMD_SIZE_NORMAL, CMD_BOLD_OFF);

  if (order.businessAddress) {
    for (const line of wrapText(order.businessAddress, cols)) {
      parts.push(encodeAscii(`${line}\n`));
    }
  }
  if (order.gstin) {
    parts.push(encodeAscii(`GSTIN: ${order.gstin}\n`));
  }
  parts.push(encodeAscii(`${order.gstEnabled ? "TAX INVOICE" : "CUSTOMER RECEIPT"}\n`));
  parts.push(CMD_ALIGN_LEFT, encodeAscii(rule));

  parts.push(encodeAscii(`Bill: ${order.invoiceNo}\n`));
  parts.push(encodeAscii(`Date: ${dateText}\n`));
  parts.push(encodeAscii(`Cust: ${customerName}\n`));
  if (order.customerPhone) {
    parts.push(encodeAscii(`Ph  : ${order.customerPhone}\n`));
  }
  parts.push(encodeAscii(rule));
  parts.push(CMD_BOLD_ON, encodeAscii(`${padColumns("ITEM", "AMOUNT", cols)}\n`), CMD_BOLD_OFF);

  for (const item of order.items || []) {
    const label = item.servingLabel || (item.serving === "half" ? "Half" : "Full");
    const detail = `${label} x${item.quantity} @${Number(item.unitPrice || 0).toFixed(0)}${
      item.discountPercent ? ` -${item.discountPercent}%` : ""
    }`;
    const amount = formatMoneyAscii(item.lineTotal);
    const nameLines = wrapText(item.name, cols);
    for (const nLine of nameLines) {
      parts.push(encodeAscii(`${nLine}\n`));
    }
    parts.push(encodeAscii(`${padColumns(`  ${detail}`, amount, cols)}\n`));
  }

  parts.push(encodeAscii(rule));
  parts.push(encodeAscii(`${padColumns("Subtotal", formatMoneyAscii(order.subtotal), cols)}\n`));
  if (order.invoiceDiscountAmount > 0) {
    parts.push(
      encodeAscii(
        `${padColumns(
          `Discount (${order.invoiceDiscountPercent}%)`,
          `-${formatMoneyAscii(order.invoiceDiscountAmount)}`,
          cols,
        )}\n`,
      ),
    );
  }
  if (order.gstEnabled) {
    parts.push(encodeAscii(`${padColumns("Taxable", formatMoneyAscii(order.taxableAmount), cols)}\n`));
    parts.push(
      encodeAscii(
        `${padColumns(`CGST (${order.cgstRate}%)`, formatMoneyAscii(order.cgstAmount), cols)}\n`,
      ),
    );
    parts.push(
      encodeAscii(
        `${padColumns(`SGST (${order.sgstRate}%)`, formatMoneyAscii(order.sgstAmount), cols)}\n`,
      ),
    );
    if (order.gstMode === "inclusive") {
      parts.push(encodeAscii("GST included in menu prices\n"));
    }
  }

  parts.push(encodeAscii(rule));
  parts.push(CMD_BOLD_ON, CMD_SIZE_TALL);
  parts.push(encodeAscii(`${padColumns("TOTAL", formatMoneyAscii(order.total), cols)}\n`));
  parts.push(CMD_SIZE_NORMAL, CMD_BOLD_OFF);
  parts.push(encodeAscii(rule));

  parts.push(CMD_ALIGN_CENTER);
  parts.push(encodeAscii(`Paid by ${order.paymentMethod}\n`));
  parts.push(encodeAscii("Thank you! Visit again.\n\n\n\n"));
  parts.push(CMD_INIT);

  return concatBytes(parts);
}

export async function printOrderToBluetooth(order, options) {
  const bytes = buildEscPosReceipt(order, options);
  try {
    await writeRawBytes(bytes);
  } catch (error) {
    setState({ error: error?.message || "Failed to print to MPT-II." });
    throw error;
  }
}

export async function printTestReceipt({ restaurantName = "Khushi Food Center", paperWidth = "58" } = {}) {
  const cols = paperWidth === "80" ? 48 : 32;
  const rule = `${"-".repeat(cols)}\n`;
  const parts = [
    CMD_INIT,
    CMD_ALIGN_CENTER,
    CMD_BOLD_ON,
    CMD_SIZE_TALL,
    encodeAscii(`${restaurantName}\n`),
    CMD_SIZE_NORMAL,
    CMD_BOLD_OFF,
    encodeAscii("MPT-II BLUETOOTH TEST\n"),
    encodeAscii(rule),
    encodeAscii("Printer connected & ready!\n"),
    encodeAscii(`Paper width: ${paperWidth} mm\n`),
    encodeAscii(rule),
    encodeAscii("\n\n\n"),
    CMD_INIT,
  ];
  await writeRawBytes(concatBytes(parts));
}
