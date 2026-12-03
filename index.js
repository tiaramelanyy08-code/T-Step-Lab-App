const SUPABASE_URL = Deno.env.get("SUPABASE_URL")?.replace(/\/+$/, "") || "";
const SUPABASE_KEY = Deno.env.get("SUPABASE_SECRET_KEY") ||
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const SESSION_SECRET = Deno.env.get("TSTEP_SESSION_SECRET") || SUPABASE_KEY;
const ALLOWED_ORIGINS = new Set([
  "https://tiaramelanyy08-code.github.io",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
]);
const DELIVERY_FEE = 5000;
const SHOE_TYPES = ["canvas", "suede", "white", "kids", "leather", "mesh", "other"];
const SHOE_NAMES = {
  canvas: "Canvas",
  suede: "Suede",
  white: "Sepatu putih",
  kids: "Sepatu anak",
  leather: "Kulit",
  mesh: "Mesh / knit",
  other: "Lainnya",
};
const PRICE_FACTORS = {
  canvas: 1,
  suede: 1.4,
  white: 1.2,
  kids: 0.85,
  leather: 1.5,
  mesh: 1.1,
  other: 1,
};
const ORDER_NOTE_PREFIX = "[[tstep-order-items:";
const encoder = new TextEncoder();

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(data, status = 200, headers = {}) {
  const responseHeaders = new Headers(headers);
  responseHeaders.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(data), {
    status,
    headers: responseHeaders,
  });
}

function corsHeaders(origin) {
  const headers = new Headers({
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  });
  if (origin && ALLOWED_ORIGINS.has(origin)) headers.set("Access-Control-Allow-Origin", origin);
  return headers;
}

function requireText(value, label, max) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    throw new HttpError(400, `${label} wajib diisi (maksimal ${max} karakter).`);
  }
  return value.trim();
}

function requireAmount(value, label, allowZero = false) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0 || (!allowZero && amount === 0)) {
    throw new HttpError(400, `${label} harus berupa angka ${allowZero ? "nol atau lebih" : "lebih dari nol"}.`);
  }
  return amount;
}

function requireUuid(value, label) {
  if (typeof value !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new HttpError(400, `${label} tidak valid.`);
  }
  return value;
}

function rupiah(amount) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function toBase64Url(value) {
  const bytes = typeof value === "string" ? encoder.encode(value) : value;
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function fromBase64Url(value) {
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function hmacKey() {
  if (SESSION_SECRET.length < 32) {
    throw new HttpError(500, "Konfigurasi sesi backend belum lengkap.");
  }
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(SESSION_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

async function createToken(account) {
  const payload = toBase64Url(JSON.stringify({
    username: account.username,
    role: account.role,
    exp: Date.now() + 8 * 60 * 60 * 1000,
  }));
  const signature = new Uint8Array(await crypto.subtle.sign(
    "HMAC",
    await hmacKey(),
    encoder.encode(payload),
  ));
  return `${payload}.${toBase64Url(signature)}`;
}

async function getSession(request) {
  const token = request.headers.get("Authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return null;
  try {
    const valid = await crypto.subtle.verify(
      "HMAC",
      await hmacKey(),
      fromBase64Url(signature),
      encoder.encode(payload),
    );
    if (!valid) return null;
    const session = JSON.parse(new TextDecoder().decode(fromBase64Url(payload)));
    if (session.exp <= Date.now() || !["admin", "owner"].includes(session.role)) return null;
    return session;
  } catch {
    return null;
  }
}

function accounts() {
  return [
    {
      username: Deno.env.get("ADMIN_USERNAME")?.trim() || "",
      password: Deno.env.get("ADMIN_PASSWORD") || "",
      role: "admin",
    },
    {
      username: Deno.env.get("OWNER_USERNAME")?.trim() || "",
      password: Deno.env.get("OWNER_PASSWORD") || "",
      role: "owner",
    },
  ].filter((account) => account.username && account.password);
}

function safeEqual(left, right) {
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    diff |= (a[i] || 0) ^ (b[i] || 0);
  }
  return diff === 0;
}

async function supabase(endpoint, options = {}) {
  if (!SUPABASE_URL || !SUPABASE_KEY) throw new HttpError(503, "Konfigurasi Supabase belum lengkap.");
  const headers = new Headers(options.headers || {});
  headers.set("apikey", SUPABASE_KEY);
  if (!SUPABASE_KEY.startsWith("sb_secret_")) headers.set("Authorization", `Bearer ${SUPABASE_KEY}`);
  headers.set("Content-Type", "application/json");
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${endpoint}`, {
    ...options,
    headers,
  });
  const text = await response.text();
  let result;
  try {
    result = text ? JSON.parse(text) : null;
  } catch {
    throw new HttpError(502, "Supabase mengirim respons yang tidak dapat dibaca.");
  }
  if (!response.ok) {
    const error = new HttpError(response.status, result?.message || result?.hint || "Permintaan database gagal.");
    throw error;
  }
  return result;
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    throw new HttpError(400, "Format JSON tidak valid.");
  }
}

function orderItemsNote(items, notes, logistics) {
  const data = toBase64Url(JSON.stringify({
    items,
    pickup_method: logistics.pickupMethod,
    return_method: logistics.returnMethod,
    delivery_fee: logistics.deliveryFee,
    late_delivery: Boolean(logistics.lateDelivery),
  }));
  return `${ORDER_NOTE_PREFIX}${data}]]${notes ? `\n${notes}` : ""}`;
}

function orderDetails(order) {
  const notes = typeof order.notes === "string" ? order.notes : "";
  const itemsMatch = notes.match(/^\[\[tstep-order-items:([A-Za-z0-9_-]+)\]\](?:\r?\n|$)/);
  if (itemsMatch) {
    let payload;
    try {
      payload = JSON.parse(new TextDecoder().decode(fromBase64Url(itemsMatch[1])));
    } catch {
      throw new Error(`Rincian sepatu pada pesanan ${order.order_number} tidak dapat dibaca.`);
    }
    const items = Array.isArray(payload) ? payload : payload?.items;
    if (!Array.isArray(items) || items.length < 1 || items.length > 50) {
      throw new Error(`Rincian sepatu pada pesanan ${order.order_number} tidak valid.`);
    }
    return {
      items,
      pickup_method: payload?.pickup_method || (order.delivery_type === "delivery" ? "home_pickup" : "store_dropoff"),
      return_method: payload?.return_method || (order.delivery_type === "delivery" ? "employee_delivery" : "self_pickup"),
      delivery_fee: Number(payload.delivery_fee) || 0,
      late_delivery: Boolean(payload?.late_delivery),
      notes: notes.replace(/^\[\[tstep-order-items:[A-Za-z0-9_-]+\]\](?:\r?\n|$)/, ""),
    };
  }
  const legacy = notes.match(/^\[\[tstep-shoe-type:([A-Za-z0-9_-]+)\]\](?:\r?\n|$)/);
  return {
    items: [{
      service_id: order.service_id,
      service_name: order.services?.name || "Laundry sepatu",
      shoe_type: legacy ? new TextDecoder().decode(fromBase64Url(legacy[1])).trim() : order.shoe_type,
      shoe_brand: order.shoe_brand,
      shoe_size: order.shoe_size,
      price: Number(order.total_amount),
    }],
    pickup_method: order.delivery_type === "delivery" ? "home_pickup" : "store_dropoff",
    return_method: order.delivery_type === "delivery" ? "employee_delivery" : "self_pickup",
    delivery_fee: 0,
    late_delivery: false,
    notes: legacy ? notes.replace(/^\[\[tstep-shoe-type:[A-Za-z0-9_-]+\]\](?:\r?\n|$)/, "") : notes,
  };
}

function publicOrder(order) {
  const details = orderDetails(order);
  return {
    ...order,
    items: details.items,
    pickup_method: details.pickup_method,
    return_method: details.return_method,
    delivery_fee: details.delivery_fee,
    late_delivery: details.late_delivery,
    shoe_type: details.items[0].shoe_type,
    notes: details.notes,
  };
}

function ensureRole(session, method, pathname) {
  if (method === "GET") {
    if (session.role !== "owner" && ["/api/dashboard", "/api/cashbook"].includes(pathname)) {
      throw new HttpError(403, "Data ini hanya dapat diakses oleh Owner.");
    }
    return;
  }
  const owner = session.role === "owner" &&
    (["POST /api/expenses", "POST /api/services"].includes(`${method} ${pathname}`) ||
      (method === "PATCH" && /^\/api\/services\/[^/]+\/prices$/.test(pathname)) ||
      (method === "PATCH" && /^\/api\/orders\/[^/]+\/status$/.test(pathname)));
  const admin = session.role === "admin" &&
    (["POST /api/orders", "POST /api/payments"].includes(`${method} ${pathname}`) ||
      (method === "PATCH" && /^\/api\/orders\/[^/]+\/(status|delivery-request)$/.test(pathname)) ||
      (method === "DELETE" && /^\/api\/orders\/[^/]+$/.test(pathname)));
  if (!owner && !admin) throw new HttpError(403, "Akun ini tidak memiliki akses untuk tindakan tersebut.");
}

async function handleApi(request, url, pathname) {
  const method = request.method;
  if (method === "GET" && pathname === "/api/dashboard") {
    const [orders, expenses] = await Promise.all([
      supabase("orders?select=total_amount,status,payments(amount)"),
      supabase("payments?select=amount&transaction_type=eq.expense"),
    ]);
    const summary = orders.reduce((result, order) => {
      const paid = (order.payments || []).reduce((sum, p) => sum + Number(p.amount), 0);
      result.cash_in += paid;
      result.outstanding += Math.max(Number(order.total_amount) - paid, 0);
      if (order.status === "delivered") result.completed_orders++;
      else result.active_orders++;
      return result;
    }, { cash_in: 0, cash_out: 0, outstanding: 0, completed_orders: 0, active_orders: 0 });
    summary.cash_out = expenses.reduce((sum, row) => sum + Number(row.amount), 0);
    summary.cash_balance = summary.cash_in - summary.cash_out;
    return json(summary);
  }
  if (method === "GET" && pathname === "/api/customers") {
    return json(await supabase("customers?select=id,name,phone&order=name.asc"));
  }
  if (method === "POST" && pathname === "/api/customers") {
    const body = await readJson(request);
    const rows = await supabase("customers?select=id,name,phone", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        name: requireText(body.name, "Nama pelanggan", 120),
        phone: requireText(body.phone, "Nomor telepon", 30),
      }),
    });
    return json(rows[0], 201);
  }
  if (method === "GET" && pathname === "/api/services") {
    return json(await supabase("services?select=id,name,price,price_by_shoe_type,estimated_days,is_active&is_active=eq.true&order=name.asc"));
  }
  const priceRoute = pathname.match(/^\/api\/services\/([^/]+)\/prices$/);
  if (method === "PATCH" && priceRoute) {
    const id = requireUuid(priceRoute[1], "Layanan");
    const body = await readJson(request);
    const prices = {};
    for (const type of SHOE_TYPES) {
      const price = Number(body.price_by_shoe_type?.[type]);
      if (!Number.isSafeInteger(price) || price < 0) throw new HttpError(400, "Tarif untuk semua jenis sepatu wajib valid.");
      prices[type] = price;
    }
    const rows = await supabase(`services?id=eq.${id}&select=id,name,price,price_by_shoe_type,estimated_days,is_active`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ price: prices.canvas, price_by_shoe_type: prices }),
    });
    if (!rows.length) throw new HttpError(404, "Layanan tidak ditemukan.");
    return json(rows[0]);
  }
  if (method === "POST" && pathname === "/api/services") {
    const body = await readJson(request);
    const name = requireText(body.name, "Nama layanan", 100);
    const basePrice = requireAmount(body.price, "Harga layanan", true);
    const days = Number(body.estimated_days);
    if (!Number.isInteger(days) || days < 1 || days > 365) throw new HttpError(400, "Estimasi layanan harus antara 1 dan 365 hari.");
    const prices = {};
    for (const type of SHOE_TYPES) {
      const value = body.price_by_shoe_type?.[type] ?? Math.round(basePrice * PRICE_FACTORS[type] / 1000) * 1000;
      if (!Number.isSafeInteger(Number(value)) || Number(value) < 0) throw new HttpError(400, "Tarif untuk semua jenis sepatu wajib valid.");
      prices[type] = Number(value);
    }
    const rows = await supabase("services?select=id,name,price,price_by_shoe_type,estimated_days,is_active", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ name, price: prices.canvas, price_by_shoe_type: prices, estimated_days: days, is_active: true }),
    });
    return json(rows[0], 201);
  }
  if (method === "GET" && pathname === "/api/orders") {
    const rows = await supabase("orders?select=id,order_number,created_at,completed_at,status,total_amount,notes,service_id,shoe_type,shoe_brand,shoe_size,delivery_type,delivery_address,delivery_proof,customers(name,phone),services(name),payments(id,amount,payment_date,payment_method)&order=created_at.desc");
    return json(rows.map(publicOrder));
  }
  const deleteRoute = pathname.match(/^\/api\/orders\/([^/]+)$/);
  if (method === "DELETE" && deleteRoute) {
    const rows = await supabase(`orders?id=eq.${requireUuid(deleteRoute[1], "Pesanan")}&select=id`, {
      method: "DELETE",
      headers: { Prefer: "return=representation" },
    });
    if (!rows.length) throw new HttpError(404, "Pesanan tidak ditemukan.");
    return json({ success: true });
  }
  if (method === "GET" && pathname === "/api/cashbook") {
    const rows = await supabase("payments?select=id,transaction_type,amount,payment_method,payment_date,description,category,orders(order_number,service_id,shoe_type,shoe_brand,shoe_size,total_amount,notes,customers(name),services(name))&order=payment_date.asc,id.asc");
    const categories = { supplies: "Bahan & perlengkapan", operations: "Operasional", other: "Lain-lain" };
    return json(rows.map((row) => {
      if (row.transaction_type === "expense") return {
        id: row.id, entry_type: "expense", amount: Number(row.amount), entry_date: row.payment_date,
        payment_method: row.payment_method,
        description: `${categories[row.category] || "Pengeluaran"} · ${row.description}`, reference: "-",
      };
      const order = row.orders || {};
      const details = orderDetails(order);
      const itemNames = details.items.map((item) => [
        item.service_name || order.services?.name || "Laundry sepatu",
        item.shoe_type ? SHOE_NAMES[item.shoe_type] || item.shoe_type : "",
        item.shoe_brand ? `${item.shoe_brand} ukuran ${item.shoe_size || "-"}` : "",
      ].filter(Boolean).join(" · "));
      const description = [
        `Pembayaran ${itemNames.join(" / ")}`,
        details.delivery_fee ? `Biaya antar ${rupiah(details.delivery_fee)}` : "",
        order.customers?.name || "",
      ].filter(Boolean).join(" · ");
      return {
        id: row.id, entry_type: "income", amount: Number(row.amount), entry_date: row.payment_date,
        payment_method: row.payment_method, description, reference: order.order_number || "-",
      };
    }));
  }
  if (method === "POST" && pathname === "/api/expenses") {
    const body = await readJson(request);
    const description = requireText(body.description, "Keterangan pengeluaran", 160);
    const amount = requireAmount(body.amount, "Jumlah pengeluaran");
    if (!["supplies", "operations", "other"].includes(body.category)) throw new HttpError(400, "Kategori pengeluaran tidak valid.");
    const payment_method = body.payment_method || "cash";
    if (!["cash", "transfer", "qris"].includes(payment_method)) throw new HttpError(400, "Metode pembayaran tidak valid.");
    const rows = await supabase("payments?select=id,amount,payment_method,payment_date,description,category", {
      method: "POST", headers: { Prefer: "return=representation" },
      body: JSON.stringify({ transaction_type: "expense", order_id: null, description, category: body.category, amount, payment_method }),
    });
    return json(rows[0], 201);
  }
  const deliveryRoute = pathname.match(/^\/api\/orders\/([^/]+)\/delivery-request$/);
  if (method === "PATCH" && deliveryRoute) {
    const id = requireUuid(deliveryRoute[1], "Pesanan");
    const body = await readJson(request);
    const address = requireText(body.delivery_address, "Alamat pengantaran", 500);
    const rows = await supabase(`orders?id=eq.${id}&select=id,order_number,status,total_amount,notes,delivery_type,delivery_address`);
    const order = rows[0];
    if (!order) throw new HttpError(404, "Pesanan tidak ditemukan.");
    const details = orderDetails(order);
    if (order.status !== "ready" || order.delivery_type !== "pickup" ||
      details.pickup_method !== "store_dropoff" || details.return_method !== "self_pickup" || details.late_delivery) {
      throw new HttpError(400, "Pengantaran tambahan hanya dapat diminta untuk pesanan siap yang awalnya akan diambil sendiri.");
    }
    const updated = await supabase(`orders?id=eq.${id}&status=eq.ready&delivery_type=eq.pickup&total_amount=eq.${encodeURIComponent(order.total_amount)}&select=id`, {
      method: "PATCH", headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        total_amount: Number(order.total_amount) + DELIVERY_FEE,
        delivery_type: "delivery",
        delivery_address: address,
        notes: orderItemsNote(details.items, details.notes, {
          pickupMethod: details.pickup_method, returnMethod: "employee_delivery",
          deliveryFee: DELIVERY_FEE, lateDelivery: true,
        }),
      }),
    });
    if (!updated.length) throw new HttpError(409, "Permintaan antar gagal karena status pesanan berubah. Muat ulang antrean.");
    return json({ success: true, delivery_fee: DELIVERY_FEE, total_amount: Number(order.total_amount) + DELIVERY_FEE });
  }
  const statusRoute = pathname.match(/^\/api\/orders\/([^/]+)\/status$/);
  if (method === "PATCH" && statusRoute) {
    const id = requireUuid(statusRoute[1], "Pesanan");
    const body = await readJson(request);
    const rows = await supabase(`orders?id=eq.${id}&select=id,status,total_amount,notes,delivery_type`);
    const order = rows[0];
    if (!order) throw new HttpError(404, "Pesanan tidak ditemukan.");
    const details = orderDetails(order);
    const flow = order.delivery_type === "delivery"
      ? ["received", "washing", "ready", "in_transit", "delivered"]
      : ["received", "washing", "ready", "delivered"];
    if (!flow.includes(body.status)) throw new HttpError(400, "Status pesanan tidak valid.");
    const current = flow.indexOf(order.status === "drying" ? "washing" : order.status);
    if (flow[current + 1] !== body.status) throw new HttpError(400, "Status pesanan harus diperbarui berurutan.");
    if (body.status === "in_transit" && details.late_delivery) {
      const payments = await supabase(`payments?order_id=eq.${id}&transaction_type=eq.income&select=amount`);
      const paid = payments.reduce((sum, payment) => sum + Number(payment.amount), 0);
      if (paid < Number(order.total_amount)) throw new HttpError(400, `Pesanan hanya boleh diantar setelah lunas. Sisa tagihan termasuk ongkir: ${rupiah(Number(order.total_amount) - paid)}.`);
    }
    const update = { status: body.status };
    if (body.status === "delivered") update.completed_at = new Date().toISOString();
    if (body.status === "delivered" && order.delivery_type === "delivery") {
      if (typeof body.delivery_proof !== "string" ||
        !/^data:image\/(?:jpeg|png|webp|gif);base64,[A-Za-z0-9+/]+=*$/.test(body.delivery_proof) ||
        body.delivery_proof.length > 7_000_000) throw new HttpError(400, "Foto bukti pengantaran wajib berupa gambar (maksimal 5 MB).");
      update.delivery_proof = body.delivery_proof;
    }
    const updated = await supabase(`orders?id=eq.${id}&select=id,status,completed_at,delivery_proof`, {
      method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(update),
    });
    return json(updated[0]);
  }
  if (method === "POST" && pathname === "/api/orders") {
    const body = await readJson(request);
    const customer_name = requireText(body.customer_name, "Nama pelanggan", 120);
    const customer_phone = requireText(body.customer_phone, "Nomor telepon", 30);
    if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 50) throw new HttpError(400, "Pesanan harus berisi 1 sampai 50 pasang sepatu.");
    const pickup = body.pickup_method;
    const returns = body.return_method;
    if (!["store_dropoff", "home_pickup"].includes(pickup)) throw new HttpError(400, "Cara sepatu masuk ke laundry tidak valid.");
    if (pickup === "store_dropoff" && !["self_pickup", "employee_delivery"].includes(returns)) throw new HttpError(400, "Pilih cara pengambilan sepatu setelah selesai.");
    const deliveryType = pickup === "home_pickup" || returns === "employee_delivery" ? "delivery" : "pickup";
    const fee = pickup === "store_dropoff" && returns === "employee_delivery" ? DELIVERY_FEE : 0;
    const address = deliveryType === "delivery" ? requireText(body.delivery_address, "Alamat penjemputan atau pengantaran", 500) : "";
    const initial = requireAmount(body.initial_payment ?? 0, "Uang muka", true);
    const paymentMethod = body.payment_method || "cash";
    if (!["cash", "transfer", "qris"].includes(paymentMethod)) throw new HttpError(400, "Metode pembayaran tidak valid.");
    if (typeof (body.notes || "") !== "string" || (body.notes || "").length > 500) throw new HttpError(400, "Catatan harus berupa teks (maksimal 500 karakter).");
    const requested = body.items.map((item, index) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) throw new HttpError(400, `Rincian pasang ke-${index + 1} tidak valid.`);
      const shoeType = requireText(item.shoe_type, `Jenis sepatu pasang ke-${index + 1}`, 20);
      return {
        service_id: requireUuid(item.service_id, `Layanan pasang ke-${index + 1}`),
        shoe_type: shoeType,
        stored_type: SHOE_TYPES.includes(shoeType) ? shoeType : "other",
        shoe_brand: requireText(item.shoe_brand, `Merek sepatu pasang ke-${index + 1}`, 80),
        shoe_size: requireText(item.shoe_size, `Ukuran sepatu pasang ke-${index + 1}`, 20),
      };
    });
    const ids = [...new Set(requested.map((item) => item.service_id))];
    const services = await supabase(`services?id=in.(${ids.map(encodeURIComponent).join(",")})&select=id,name,price_by_shoe_type,is_active`);
    const byId = new Map(services.map((service) => [service.id, service]));
    const items = requested.map((item, index) => {
      const service = byId.get(item.service_id);
      if (!service || !service.is_active) throw new HttpError(400, `Layanan pasang ke-${index + 1} tidak ditemukan atau sedang tidak aktif.`);
      const price = Number(service.price_by_shoe_type?.[item.stored_type]);
      if (!Number.isSafeInteger(price) || price < 0) throw new HttpError(400, `Tarif layanan pasang ke-${index + 1} tidak valid.`);
      return { service_id: service.id, service_name: service.name, shoe_type: item.shoe_type, shoe_brand: item.shoe_brand, shoe_size: item.shoe_size, price };
    });
    const serviceTotal = items.reduce((sum, item) => sum + item.price, 0);
    const total = serviceTotal + fee;
    const minimum = pickup === "home_pickup"
      ? total
      : items.reduce((sum, item) => sum + Math.ceil(item.price * 0.7), 0) + fee;
    if (!Number.isSafeInteger(total) || total <= 0) throw new HttpError(400, "Total tarif pesanan harus lebih dari Rp0.");
    if (initial < minimum) throw new HttpError(400, `${pickup === "home_pickup" ? "Pembayaran untuk layanan jemput-antar wajib lunas 100%" : "Pembayaran awal minimal 70% dari tarif tiap pasang"}${fee ? " ditambah biaya antar" : ""}, yaitu ${rupiah(minimum)}.`);
    if (initial > total) throw new HttpError(400, "Pembayaran tidak boleh melebihi total pesanan.");
    const first = items[0];
    let orderId;
    try {
      const created = await supabase("rpc/create_order_with_payment", {
        method: "POST",
        body: JSON.stringify({
          p_customer_name: customer_name, p_customer_phone: customer_phone,
          p_service_id: first.service_id, p_shoe_brand: first.shoe_brand,
          p_shoe_size: first.shoe_size, p_delivery_type: deliveryType,
          p_delivery_address: address, p_initial_payment: 0,
          p_payment_method: paymentMethod, p_notes: "",
          p_shoe_type: SHOE_TYPES.includes(first.shoe_type) ? first.shoe_type : "other",
        }),
      });
      orderId = created?.id;
      if (typeof orderId !== "string") throw new Error("Supabase tidak mengembalikan nomor pesanan yang dapat disimpan.");
      const updated = await supabase(`orders?id=eq.${orderId}&select=id`, {
        method: "PATCH", headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          total_amount: total,
          notes: orderItemsNote(items, body.notes || "", {
            pickupMethod: pickup, returnMethod: deliveryType === "delivery" ? "employee_delivery" : returns,
            deliveryFee: fee, lateDelivery: false,
          }),
        }),
      });
      if (!updated.length) throw new Error("Rincian pesanan tidak berhasil disimpan.");
      let payment = null;
      if (initial > 0) payment = await supabase("rpc/record_order_payment", {
        method: "POST",
        body: JSON.stringify({ p_order_id: orderId, p_amount: initial, p_payment_method: paymentMethod }),
      });
      return json({ ...created, total_amount: total, items, initial_payment: payment?.amount || 0 }, 201);
    } catch (error) {
      if (orderId) await supabase(`orders?id=eq.${orderId}`, { method: "DELETE" });
      throw error;
    }
  }
  if (method === "POST" && pathname === "/api/payments") {
    const body = await readJson(request);
    const orderId = requireUuid(body.order_id, "Pesanan");
    const amount = requireAmount(body.amount, "Jumlah pembayaran");
    const paymentMethod = body.payment_method || "cash";
    if (!["cash", "transfer", "qris"].includes(paymentMethod)) throw new HttpError(400, "Metode pembayaran tidak valid.");
    const orders = await supabase(`orders?id=eq.${orderId}&select=id,delivery_type,notes`);
    if (!orders.length) throw new HttpError(404, "Pesanan tidak ditemukan.");
    if (orderDetails(orders[0]).late_delivery && paymentMethod !== "qris") throw new HttpError(400, "Pembayaran untuk pengantaran tambahan hanya dapat dicatat melalui QRIS.");
    return json(await supabase("rpc/record_order_payment", {
      method: "POST",
      body: JSON.stringify({ p_order_id: orderId, p_amount: amount, p_payment_method: paymentMethod }),
    }));
  }
  throw new HttpError(404, "Endpoint tidak ditemukan.");
}

Deno.serve(async (request) => {
  const origin = request.headers.get("Origin");
  const headers = corsHeaders(origin);
  if (origin && !ALLOWED_ORIGINS.has(origin)) return json({ error: "Origin aplikasi tidak diizinkan." }, 403, headers);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  try {
    const url = new URL(request.url);
    const marker = "/functions/v1/t-step-api";
    const markerIndex = url.pathname.indexOf(marker);
    const pathname = markerIndex >= 0 ? url.pathname.slice(markerIndex + marker.length) || "/" : url.pathname;
    if (request.method === "GET" && pathname === "/health") {
      try {
        await supabase("services?select=id&limit=1");
        return json({ status: "ok", database: "connected" }, 200, headers);
      } catch (error) {
        const reason = error.status === 401 ? "invalid_api_key" :
          error.status === 403 ? "database_access_denied" : "database_unavailable";
        return json({ status: "error", database: "unavailable", reason }, 503, headers);
      }
    }
    if (pathname === "/api/login" && request.method === "POST") {
      const body = await readJson(request);
      const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
      const account = accounts().find((item) => item.username.toLowerCase() === username);
      if (!account || !safeEqual(typeof body.password === "string" ? body.password : "", account.password)) {
        throw new HttpError(401, "Username atau password tidak sesuai.");
      }
      return json({ username: account.username, role: account.role, token: await createToken(account) }, 200, headers);
    }
    if (!pathname.startsWith("/api/")) throw new HttpError(404, "Endpoint tidak ditemukan.");
    if (pathname === "/api/logout" && request.method === "POST") return json({ success: true }, 200, headers);
    const session = await getSession(request);
    if (!session) throw new HttpError(401, "Silakan login untuk melanjutkan.");
    if (pathname === "/api/session" && request.method === "GET") {
      return json({ username: session.username, role: session.role }, 200, headers);
    }
    ensureRole(session, request.method, pathname);
    const response = await handleApi(request, url, pathname);
    for (const [key, value] of headers) response.headers.set(key, value);
    return response;
  } catch (error) {
    const status = Number.isInteger(error?.status) ? error.status : 500;
    if (status >= 500) console.error(error);
    return json({ error: status >= 500 ? "Terjadi kesalahan saat memproses permintaan." : error.message }, status, headers);
  }
});
