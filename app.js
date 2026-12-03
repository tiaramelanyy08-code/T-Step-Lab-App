const rupiah = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

const formMessages = {
  order: document.querySelector("#order-message"),
  expense: document.querySelector("#expense-message"),
  ledger: document.querySelector("#ledger-message"),
};

const LOCAL_STORAGE_KEY = "t-step-lab-local-v1";
const LEGACY_LOCAL_STORAGE_KEY = "kaskicks-local-v1";
const DELIVERY_FEE = 5000;
const connectionStatus = document.querySelector("#connection-status");
const API_BASE_URL = typeof window.TSTEP_API_BASE_URL === "string"
  ? window.TSTEP_API_BASE_URL.trim().replace(/\/+$/, "")
  : "";
const SHOE_TYPES = [
  { id: "canvas", name: "Canvas", factor: 1 },
  { id: "suede", name: "Suede", factor: 1.4 },
  { id: "white", name: "Sepatu putih", factor: 1.2 },
  { id: "kids", name: "Sepatu anak", factor: 0.85 },
  { id: "leather", name: "Kulit", factor: 1.5 },
  { id: "mesh", name: "Mesh / knit", factor: 1.1 },
  { id: "other", name: "Lainnya", factor: 1 },
];
const ROLE_PAGES = {
  admin: [
    { id: "new-order", label: "Input Order Masuk", icon: "＋" },
    { id: "orders", label: "Status Antrean & Kasir", icon: "◷" },
  ],
  owner: [
    { id: "owner-dashboard", label: "Dashboard Ringkasan", icon: "▦" },
    { id: "orders", label: "Status Antrean", icon: "◷" },
    { id: "reports", label: "Laporan Transaksi", icon: "▤" },
	{ id: "receipts", label: "Bukti Struk", icon: "🧾" },
    { id: "services", label: "Kelola Layanan & Harga", icon: "◇" },
    { id: "cashbook", label: "Buku Kas", icon: "≡" },
    { id: "journal", label: "Jurnal Umum", icon: "⇄" },
  ],
};
let currentRole = "";
let latestOrders = [];
let serviceCatalog = [];
let shoeItems = [{ service_id: "", shoe_type: "canvas", shoe_type_other: "", shoe_brand: "", shoe_size: "" }];

function defaultPriceMap(basePrice) {
  return Object.fromEntries(SHOE_TYPES.map(({ id, factor }) => [
    id,
    Math.round(Number(basePrice) * factor / 1000) * 1000,
  ]));
}

function showMessage(element, message, success = false) {
  element.textContent = message;
  element.classList.toggle("success", success);
}

function setConnectionStatus(isConnected) {
  connectionStatus.textContent = isConnected
    ? "Terhubung ke Supabase"
    : "Backend tidak terhubung";
  connectionStatus.classList.toggle("local", false);
  connectionStatus.classList.toggle("online", isConnected);
  connectionStatus.classList.toggle("offline", !isConnected);
}

function readLocalData() {
  const saved = localStorage.getItem(LOCAL_STORAGE_KEY) || localStorage.getItem(LEGACY_LOCAL_STORAGE_KEY);
  if (saved) {
    try {
      const data = JSON.parse(saved);
      data.customers ||= [];
      data.services ||= [];
      data.orders ||= [];
      data.payments ||= [];
      data.services.forEach((service) => {
        service.price_by_shoe_type ||= defaultPriceMap(service.price);
      });
      data.orders.forEach((order) => {
        order.shoe_type ||= "canvas";
        order.completed_at ||= null;
        order.pickup_method ||= order.delivery_type === "delivery" ? "home_pickup" : "store_dropoff";
        order.delivery_fee ||= 0;
        order.return_method ||= order.delivery_type === "delivery" ? "employee_delivery" : "self_pickup";
        order.late_delivery ||= false;
      });
      data.payments.forEach((payment) => {
        payment.transaction_type ||= "income";
      });
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(data));
      return data;
    } catch {
      throw new Error("Data lokal rusak. Hapus data T-Step Lab pada penyimpanan browser untuk memulai lagi.");
    }
  }
  return {
    customers: [],
    services: [
{ id: "local-service-deep-clean", name: "Deep Clean", description: "Pembersihan menyeluruh", price: 50000, price_by_shoe_type: defaultPriceMap(50000), estimated_days: 3, is_active: true },
      { id: "local-service-fast-clean", name: "Fast Clean", description: "Pembersihan ringan", price: 30000, price_by_shoe_type: defaultPriceMap(30000), estimated_days: 1, is_active: true },
      { id: "local-service-unyellowing", name: "Unyellowing", description: "Perawatan sepatu menguning", price: 75000, price_by_shoe_type: defaultPriceMap(75000), estimated_days: 5, is_active: true },
      { id: "local-service-repaint", name: "Repaint", description: "Pengecatan ulang sepatu", price: 100000, price_by_shoe_type: defaultPriceMap(100000), estimated_days: 7, is_active: true },
    ],
    orders: [],
    payments: [],
  };
}

function saveLocalData(data) {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(data));
  } catch {
    throw new Error("Data tidak dapat disimpan di browser. Periksa ruang penyimpanan yang tersedia.");
  }
}

function makeLocalId() {
  return globalThis.crypto?.randomUUID?.() || `local-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function localApi(path, options) {
  const method = options.method || "GET";
  const body = options.body ? JSON.parse(options.body) : {};
  let result;

  if (path === "login" && method === "POST") {
    throw new Error("Login harus dilakukan melalui backend yang terhubung ke Supabase.");
  }
  if (path === "session" && method === "GET") {
    const username = sessionStorage.getItem("t-step-lab-user");
    const role = sessionStorage.getItem("t-step-lab-role");
    if (!username || !["admin", "owner"].includes(role)) {
      throw new Error("Sesi login tidak ditemukan.");
    }
    return { username, role };
  }
  if (path === "logout" && method === "POST") return { success: true };

  const data = readLocalData();
  if (path === "dashboard" && method === "GET") {
    const cashIn = data.payments
      .filter((payment) => payment.transaction_type !== "expense")
      .reduce((sum, payment) => sum + Number(payment.amount), 0);
    const cashOut = data.payments
      .filter((payment) => payment.transaction_type === "expense")
      .reduce((sum, expense) => sum + Number(expense.amount), 0);
    const outstanding = data.orders.reduce((sum, order) => {
      const paid = data.payments
        .filter((payment) => payment.order_id === order.id)
        .reduce((paymentSum, payment) => paymentSum + Number(payment.amount), 0);
      return sum + Math.max(Number(order.total_amount) - paid, 0);
    }, 0);
    result = {
      cash_in: cashIn,
      cash_out: cashOut,
      cash_balance: cashIn - cashOut,
      outstanding,
      completed_orders: data.orders.filter((order) => order.status === "delivered").length,
      active_orders: data.orders.filter((order) => order.status !== "delivered").length,
    };
  } else if (path === "customers" && method === "GET") {
    result = [...data.customers].sort((a, b) => a.name.localeCompare(b.name, "id"));
  } else if (path === "customers" && method === "POST") {
    const name = String(body.name || "").trim();
    const phone = String(body.phone || "").trim();
    if (!name || name.length > 120 || !phone || phone.length > 30) {
      throw new Error("Nama dan nomor telepon pelanggan wajib diisi.");
    }
    const customer = { id: makeLocalId(), name, phone, created_at: new Date().toISOString() };
    data.customers.push(customer);
    saveLocalData(data);
    result = customer;
  } else if (path === "services" && method === "GET") {
    result = data.services.filter((service) => service.is_active);
  } else if (path === "services" && method === "POST") {
    const name = String(body.name || "").trim();
    const price = Number(body.price);
    const estimatedDays = Number(body.estimated_days);
    if (!name || name.length > 100) throw new Error("Nama layanan wajib diisi (maksimal 100 karakter).");
    if (data.services.some((service) => service.name.toLowerCase() === name.toLowerCase())) {
      throw new Error("Nama layanan tersebut sudah ada.");
    }
    if (!Number.isFinite(price) || price < 0) throw new Error("Harga layanan tidak valid.");
    if (!Number.isInteger(estimatedDays) || estimatedDays < 1) throw new Error("Estimasi layanan minimal 1 hari.");
    result = {
      id: makeLocalId(),
      name,
      description: "",
      price,
      price_by_shoe_type: body.price_by_shoe_type || defaultPriceMap(price),
      estimated_days: estimatedDays,
      is_active: true,
    };
    data.services.push(result);
    saveLocalData(data);
  } else if (path.startsWith("services/") && path.endsWith("/prices") && method === "PATCH") {
    const serviceId = path.slice("services/".length, -"/prices".length);
    const service = data.services.find((item) => item.id === serviceId);
    if (!service) throw new Error("Layanan tidak ditemukan.");
    const prices = body.price_by_shoe_type;
    if (!prices || SHOE_TYPES.some(({ id }) =>
      !Number.isSafeInteger(Number(prices[id])) || Number(prices[id]) < 0
    )) {
      throw new Error("Isi harga yang valid untuk setiap jenis sepatu.");
    }
    service.price_by_shoe_type = Object.fromEntries(SHOE_TYPES.map(({ id }) => [id, Number(prices[id])]));
    service.price = service.price_by_shoe_type.canvas;
    saveLocalData(data);
    result = service;
  } else if (path === "cashbook" && method === "GET") {
    result = data.payments.map((payment) => {
      if (payment.transaction_type === "expense") {
        const category = { supplies: "Bahan & perlengkapan", operations: "Operasional", other: "Lain-lain" }[payment.category] || "Pengeluaran";
        return {
          id: payment.id,
          entry_type: "expense",
          amount: Number(payment.amount),
          entry_date: payment.payment_date,
          payment_method: payment.payment_method,
          description: `${category} · ${payment.description}`,
          reference: "-",
        };
      }
        const order = data.orders.find((item) => item.id === payment.order_id);
        const customer = data.customers.find((item) => item.id === order?.customer_id);
        const orderItems = order?.items?.length
          ? order.items
          : [{
            service_name: data.services.find((item) => item.id === order?.service_id)?.name,
            shoe_type: order?.shoe_type,
            shoe_brand: order?.shoe_brand,
            shoe_size: order?.shoe_size,
          }];
        const itemDescriptions = orderItems.map((item) => [
          item.service_name || "Laundry sepatu",
          item.shoe_type ? SHOE_TYPES.find((type) => type.id === item.shoe_type)?.name || item.shoe_type : "",
          item.shoe_brand ? `${item.shoe_brand} ukuran ${item.shoe_size || "-"}` : "",
        ].filter(Boolean).join(" · "));
        return {
          id: payment.id,
          entry_type: "income",
          amount: Number(payment.amount),
          entry_date: payment.payment_date,
          payment_method: payment.payment_method,
          description: [
            `Pembayaran ${itemDescriptions.join(" / ")}`,
            customer?.name || "",
          ].filter(Boolean).join(" · "),
          reference: order?.order_number || "-",
        };
    }).sort((a, b) =>
      a.entry_date.localeCompare(b.entry_date) || a.id.localeCompare(b.id)
    );
  } else if (path === "expenses" && method === "POST") {
    const description = String(body.description || "").trim();
    const amount = Number(body.amount);
    const categories = ["supplies", "operations", "other"];
    if (!description || description.length > 160) throw new Error("Keterangan pengeluaran wajib diisi (maksimal 160 karakter).");
    if (!Number.isFinite(amount) || amount <= 0) throw new Error("Jumlah pengeluaran harus lebih dari nol.");
    if (!categories.includes(body.category)) throw new Error("Kategori pengeluaran tidak valid.");
    if (!["cash", "transfer", "qris"].includes(body.payment_method)) throw new Error("Metode pembayaran tidak valid.");
    result = {
      id: makeLocalId(),
      description,
      category: body.category,
      transaction_type: "expense",
      order_id: null,
      amount,
      payment_method: body.payment_method,
      payment_date: new Date().toISOString(),
    };
    data.payments.push(result);
    saveLocalData(data);
  } else if (path === "orders" && method === "GET") {
    result = [...data.orders]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((order) => ({
        ...order,
        customers: data.customers.find((customer) => customer.id === order.customer_id),
        services: data.services.find((service) => service.id === order.service_id),
        items: order.items || [{
          service_id: order.service_id,
          service_name: data.services.find((service) => service.id === order.service_id)?.name || "Layanan",
          shoe_type: order.shoe_type,
          shoe_brand: order.shoe_brand,
          shoe_size: order.shoe_size,
          price: Number(order.total_amount),
        }],
        payments: data.payments.filter((payment) => payment.order_id === order.id),
      }));
  } else if (path === "orders" && method === "POST") {
    const customerName = String(body.customer_name || "").trim();
    const customerPhone = String(body.customer_phone || "").trim();
    if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 50) {
      throw new Error("Pesanan harus berisi 1 sampai 50 pasang sepatu.");
    }
    const items = body.items.map((item) => {
      const service = data.services.find((entry) => entry.id === item.service_id && entry.is_active);
      const shoeType = String(item.shoe_type || "").trim();
      const priceType = SHOE_TYPES.some((entry) => entry.id === shoeType) ? shoeType : "other";
      const price = Number(service?.price_by_shoe_type?.[priceType]);
      const shoeBrand = String(item.shoe_brand || "").trim();
      const shoeSize = String(item.shoe_size || "").trim();
      if (!service) throw new Error("Pilih layanan yang tersedia untuk setiap pasang.");
      if (!shoeType || shoeType.length > 20 || !Number.isFinite(price)) {
        throw new Error("Pilih jenis sepatu dengan tarif yang tersedia.");
      }
      if (!shoeBrand || shoeBrand.length > 80 || !shoeSize || shoeSize.length > 20) {
        throw new Error("Merek dan ukuran sepatu wajib diisi untuk setiap pasang.");
      }
      return {
        service_id: service.id,
        service_name: service.name,
        shoe_type: shoeType,
        shoe_brand: shoeBrand,
        shoe_size: shoeSize,
        price,
      };
    });
    const pickupMethod = body.pickup_method;
    const returnMethod = body.return_method;
    if (!["store_dropoff", "home_pickup"].includes(pickupMethod)) {
      throw new Error("Cara sepatu masuk ke laundry tidak valid.");
    }
    if (pickupMethod === "store_dropoff" && !["self_pickup", "employee_delivery"].includes(returnMethod)) {
      throw new Error("Pilih cara pengambilan sepatu setelah selesai.");
    }
    const employeeDelivery = pickupMethod === "home_pickup" || returnMethod === "employee_delivery";
    const deliveryType = employeeDelivery ? "delivery" : "pickup";
    const deliveryFee = pickupMethod === "store_dropoff" && returnMethod === "employee_delivery" ? DELIVERY_FEE : 0;
    const serviceTotal = items.reduce((sum, item) => sum + item.price, 0);
    const totalPrice = serviceTotal + deliveryFee;
    const minimumPayment = pickupMethod === "home_pickup"
      ? totalPrice
      : items.reduce((sum, item) => sum + Math.ceil(item.price * 0.7), 0) + deliveryFee;
    const initialPayment = Number(body.initial_payment || 0);
    if (employeeDelivery && !String(body.delivery_address || "").trim()) {
      throw new Error("Alamat penjemputan atau pengantaran wajib diisi.");
    }
    if (!customerName || customerName.length > 120 || !customerPhone || customerPhone.length > 30) {
      throw new Error("Nama dan nomor telepon pelanggan wajib diisi.");
    }
    if (!Number.isSafeInteger(totalPrice) || totalPrice <= 0) {
      throw new Error("Total tarif pesanan harus lebih dari Rp0.");
    }
    if (!Number.isFinite(initialPayment) || initialPayment < minimumPayment || initialPayment > totalPrice) {
      throw new Error(`Pembayaran awal minimal ${rupiah.format(minimumPayment)} dan tidak boleh melebihi total pesanan.`);
    }
    if (!["cash", "transfer", "qris"].includes(body.payment_method)) {
      throw new Error("Metode pembayaran tidak valid.");
    }
    const now = new Date();
    let customer = data.customers.find((item) => item.phone === customerPhone);
    if (customer) {
      customer.name = customerName;
    } else {
      customer = {
        id: makeLocalId(),
        name: customerName,
        phone: customerPhone,
        created_at: now.toISOString(),
      };
      data.customers.push(customer);
    }
    const order = {
      id: makeLocalId(),
      order_number: `ORD-${now.toISOString().slice(0, 10).replaceAll("-", "")}-${String(data.orders.length + 1).padStart(5, "0")}`,
      customer_id: customer.id,
      service_id: items[0].service_id,
      shoe_type: items[0].shoe_type,
      shoe_brand: items[0].shoe_brand,
      shoe_size: items[0].shoe_size,
      items,
      delivery_type: deliveryType,
      pickup_method: pickupMethod,
      return_method: employeeDelivery ? "employee_delivery" : returnMethod,
      delivery_fee: deliveryFee,
      late_delivery: false,
      delivery_address: String(body.delivery_address || "").trim(),
      payment_method: body.payment_method,
      delivery_proof: null,
      status: "received",
      completed_at: null,
      total_amount: totalPrice,
      payment_status: initialPayment >= totalPrice ? "paid" : "partial",
      payment_method: body.payment_method,
      notes: String(body.notes || "").trim(),
      created_at: now.toISOString(),
    };
    data.orders.push(order);
    if (initialPayment > 0) {
      data.payments.push({
        id: makeLocalId(),
        order_id: order.id,
        amount: initialPayment,
        payment_method: body.payment_method,
        payment_date: now.toISOString(),
      });
    }
    saveLocalData(data);
    result = order;
  } else if (path === "payments" && method === "POST") {
    const order = data.orders.find((item) => item.id === body.order_id);
    const amount = Number(body.amount);
    const paid = data.payments
      .filter((payment) => payment.order_id === body.order_id)
      .reduce((sum, payment) => sum + Number(payment.amount), 0);
    if (!order) throw new Error("Pesanan tidak ditemukan.");
    if (order.late_delivery && body.payment_method !== "qris") {
      throw new Error("Pembayaran untuk pengantaran tambahan hanya dapat dicatat melalui QRIS.");
    }
    if (!Number.isFinite(amount) || amount <= 0 || amount > Number(order.total_amount) - paid) {
      throw new Error("Jumlah pembayaran melebihi sisa tagihan atau tidak valid.");
    }
    if (!["cash", "transfer", "qris"].includes(body.payment_method)) {
      throw new Error("Metode pembayaran tidak valid.");
    }
    result = {
      id: makeLocalId(),
      order_id: order.id,
      amount,
      payment_method: body.payment_method,
      payment_date: new Date().toISOString(),
    };
    data.payments.push(result);
    const updatedPaid = paid + amount;
    order.payment_status = updatedPaid >= Number(order.total_amount)
      ? "paid"
      : updatedPaid > 0
        ? "partial"
        : "unpaid";
    saveLocalData(data);
  } else if (path.startsWith("orders/") && method === "DELETE") {
    const orderId = path.slice("orders/".length);
    const orderIndex = data.orders.findIndex((item) => item.id === orderId);
    if (orderIndex < 0) throw new Error("Pesanan tidak ditemukan.");
    data.orders.splice(orderIndex, 1);
    data.payments = data.payments.filter((payment) => payment.order_id !== orderId);
    saveLocalData(data);
    result = { success: true };
  } else if (path.startsWith("orders/") && path.endsWith("/delivery-request") && method === "PATCH") {
    const orderId = path.slice("orders/".length, -"/delivery-request".length);
    const order = data.orders.find((item) => item.id === orderId);
    if (!order) throw new Error("Pesanan tidak ditemukan.");
    if (order.status !== "ready" || order.delivery_type !== "pickup" ||
      order.pickup_method !== "store_dropoff" || order.return_method !== "self_pickup" ||
      order.late_delivery) {
      throw new Error("Pengantaran tambahan hanya dapat diminta untuk pesanan siap yang awalnya akan diambil sendiri.");
    }
    const address = String(body.delivery_address || "").trim();
    if (!address || address.length > 500) throw new Error("Alamat pengantaran wajib diisi (maksimal 500 karakter).");
    order.total_amount = Number(order.total_amount) + DELIVERY_FEE;
    order.delivery_fee = DELIVERY_FEE;
    order.delivery_type = "delivery";
    order.return_method = "employee_delivery";
    order.late_delivery = true;
    order.delivery_address = address;
    saveLocalData(data);
    result = { success: true, delivery_fee: DELIVERY_FEE, total_amount: order.total_amount };
  } else if (path.startsWith("orders/") && path.endsWith("/status") && method === "PATCH") {
    const orderId = path.slice("orders/".length, -"/status".length);
    const order = data.orders.find((item) => item.id === orderId);
    if (!order) throw new Error("Pesanan tidak ditemukan.");
    const statusFlow = order.delivery_type === "delivery"
      ? ["received", "washing", "ready", "in_transit", "delivered"]
      : ["received", "washing", "ready", "delivered"];
    if (!statusFlow.includes(body.status)) {
      throw new Error("Status pesanan tidak valid.");
    }
    const currentIndex = statusFlow.indexOf(order.status === "drying" ? "washing" : order.status);
    if (statusFlow[currentIndex + 1] !== body.status) {
      throw new Error("Status pesanan harus diperbarui berurutan.");
    }
    if (body.status === "in_transit" && order.late_delivery) {
      const paid = paymentsTotal(order);
      if (paid < Number(order.total_amount)) {
        throw new Error(`Pesanan hanya boleh diantar setelah lunas. Sisa tagihan termasuk ongkir: ${rupiah.format(Number(order.total_amount) - paid)}.`);
      }
    }
    if (body.status === "delivered" && order.delivery_type === "delivery" && !body.delivery_proof) {
      throw new Error("Foto bukti pengantaran wajib diunggah sebelum pesanan diselesaikan.");
    }
    order.status = body.status;
    if (body.status === "delivered") order.completed_at = new Date().toISOString();
    if (body.delivery_proof) order.delivery_proof = body.delivery_proof;
    saveLocalData(data);
    result = order;
  } else {
    throw new Error("Aksi tersebut tidak tersedia dalam mode lokal.");
  }
  return result;
}

async function api(path, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const body = options.body ? JSON.parse(options.body) : {};

  // 1. Penanganan Login Langsung (Client-Side)
 if (path === "login" && method === "POST") {
    const rawUser = String(body.username || body.email || "").trim().toLowerCase();
    const rawPass = String(body.password || "").trim();

    if (rawUser === "admin@tsteplab.com" && rawPass === "admin123") {
      const user = { username: "admin@TStepLab.com", role: "admin", name: "Administrator" };
      sessionStorage.setItem("t-step-lab-user", JSON.stringify(user));
      sessionStorage.setItem("t-step-lab-role", "admin");
      sessionStorage.setItem("t-step-api-token", "client-token-admin");
      return { token: "client-token-admin", user };
    }

    if (rawUser === "owner@tsteplab.com" && rawPass === "owner123") {
      const user = { username: "owner@TStepLab.com", role: "owner", name: "Owner" };
      sessionStorage.setItem("t-step-lab-user", JSON.stringify(user));
      sessionStorage.setItem("t-step-lab-role", "owner");
      sessionStorage.setItem("t-step-api-token", "client-token-owner");
      return { token: "client-token-owner", user };
    }

    throw new Error("Email atau password salah.");
  }

  // 2. Ambil atau Simpan Data via Supabase Client Langsung
  if (window.supabaseClient) {
    if (path === "services" && method === "GET") {
      const { data, error } = await window.supabaseClient.from("services").select("*");
      if (error) throw error;
      return data;
    }
    if (path === "orders" && method === "GET") {
      const { data, error } = await window.supabaseClient.from("orders").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    }
	if (path.startsWith("orders") && method === "PATCH") {
      const match = path.match(/id=eq\.([^&]+)/);
      const targetId = match ? decodeURIComponent(match[1]) : (body.id || "");
      const { data, error } = await window.supabaseClient
        .from("orders")
        .update(body)
        .eq("id", targetId)
        .select();
      if (error) throw error;
      return data;
    }

    if (path.startsWith("orders") && method === "DELETE") {
      const match = path.match(/id=eq\.([^&]+)/);
      const targetId = match ? decodeURIComponent(match[1]) : (path.split("/")[1] || "");
      const { data, error } = await window.supabaseClient
        .from("orders")
        .delete()
        .eq("id", targetId);
      if (error) throw error;
      return data;
    }
	if (path.startsWith("orders") && method === "PATCH") {
      const match = path.match(/id=eq\.([^&]+)/);
      const targetId = match ? decodeURIComponent(match[1]) : (body.id || "");
      const { data, error } = await window.supabaseClient
        .from("orders")
        .update(body)
        .eq("id", targetId)
        .select();
      if (error) throw error;
      return data;
    }
    if (path === "orders" && method === "POST") {
      const cleanBody = { ...body };
      if (cleanBody.id && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanBody.id)) {
        delete cleanBody.id;
      }
      delete cleanBody.customers;
      const { data, error } = await window.supabaseClient.from("orders").insert([cleanBody]).select();
      if (error) {
        console.error("SUPABASE INSERT ERROR:", error);
        alert("Gagal simpan ke Supabase: " + error.message + (error.details ? " (" + error.details + ")" : ""));
        throw error;
      }
      return data[0];
    }
  }

  // Fallback ke penyimpanan browser jika endpoint lain dipanggil
  if (typeof handleLocalAction === "function") {
    return handleLocalAction(path, options);
  }

  return {};
}

async function checkBackendConnection() {
  setConnectionStatus(true);
  return { connected: true, message: "" };
}

function paymentsTotal(order) {
  if (!order) return 0;

  // 1. Ambil payments bawaan order jika ada
  let list = Array.isArray(order.payments) ? [...order.payments] : [];
  let localForceUnpaid = false;
  let localForcePaid = false;

  // 2. Cek juga riwayat pelunasan & status lokal di localStorage
  try {
    const localDB = JSON.parse(localStorage.getItem("t-step-lab-data") || "{}");
    const localOrder = (localDB.orders || []).find(
      (o) => String(o.id) === String(order.id) || (o.order_number && o.order_number === order.order_number)
    );
    if (localOrder) {
      if (localOrder.payment_status === "unpaid" || localOrder.status_pembayaran === "unpaid") {
        localForceUnpaid = true;
      } else if (localOrder.payment_status === "paid" || localOrder.status_pembayaran === "paid") {
        localForcePaid = true;
      }
      if (Array.isArray(localOrder.payments)) {
        localOrder.payments.forEach((lp) => {
          const dup = list.some((p) => p.id && lp.id && String(p.id) === String(lp.id));
          if (!dup) list.push(lp);
        });
      }
    }
  } catch (e) {
    console.warn("Gagal baca pembayaran lokal:", e);
  }

  // 3. Hitung total uang muka / pelunasan yang benar-benar tercatat
  const dp = Number(order.down_payment || order.dp_amount || 0);
  const totalFromList = list.reduce((total, payment) => total + Number(payment.amount || 0), 0);
  const actualPaid = totalFromList + dp;
  const totalAmt = Number(order.total_amount || 0);

  if (localForceUnpaid) {
    return actualPaid < totalAmt ? actualPaid : 0;
  }
  if (localForcePaid) {
    return totalAmt > 0 ? totalAmt : actualPaid;
  }

  // Jika ada catatan cicilan/DP nyata yang masih kurang dari total harga, gunakan angka DP nyata tersebut
  if (actualPaid > 0 && actualPaid < totalAmt) {
    return actualPaid;
  }

  // Jika server menandai paid dan tidak ada DP parsial yang menggantung
  if (order.payment_status === "paid" || order.status_pembayaran === "paid" || order.status_pembayaran === "lunas") {
    return totalAmt > 0 ? totalAmt : actualPaid;
  }

  return actualPaid;
}

function isStorePickupBalanceOrder(order) {
  return order.delivery_type === "pickup" &&
    order.pickup_method === "store_dropoff" &&
    order.return_method === "self_pickup" &&
    !order.late_delivery;
}

function statusLabel(status) {
  return {
    received: "Antrean",
    washing: "Sedang Dicuci",
    drying: "Dikeringkan",
    ready: "Siap Diambil",
    in_transit: "Dalam Perjalanan",
    delivered: "Selesai",
  }[status] || status;
}

function renderOrders(orders) {
  const sortedOrders = [...(Array.isArray(orders) ? orders : [])].sort((a, b) => {
    const timeA = new Date(a.created_at || 0).getTime();
    const timeB = new Date(b.created_at || 0).getTime();
    return timeB - timeA || String(b.order_number || "").localeCompare(String(a.order_number || ""));
  });
  latestOrders = sortedOrders;
  const body = document.querySelector("#orders-body");
  if (!sortedOrders.length) {
    body.innerHTML = '<tr><td class="empty-state" colspan="8">Belum ada pesanan. Buat order pertama melalui menu Input Order Masuk.</td></tr>';
    return;
  }

  body.innerHTML = sortedOrders.map((order) => {
    const sumPaymentsArray = Array.isArray(order.payments) && order.payments.length > 0
      ? order.payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
      : (Number(order.initial_payment) || 0);
    const totalAmt = Number(order.total_amount || 0);
    const paid = Math.min(sumPaymentsArray, totalAmt);
    const remaining = Math.max(totalAmt - paid, 0);
    const customer = order.customer_name || order.customers?.name || "Pelanggan";
    const items = Array.isArray(order.items) && order.items.length
      ? order.items
      : [{
        service_name: order.service_name || order.services?.name || "Deep Clean",
        shoe_type: order.shoe_type || "Sneakers",
        shoe_brand: order.shoe_brand || "-",
        shoe_size: order.shoe_size || "-",
      }];
    const date = new Date(order.created_at).toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
const isDelivery = order.delivery_type === "delivery" || 
                       order.pickup_method === "home_pickup" || 
                       order.return_method === "employee_delivery";
    const deliveryType = isDelivery ? "delivery" : "pickup";

    const workflow = deliveryType === "delivery"
      ? ["received", "washing", "ready", "in_transit", "delivered"]
      : ["received", "washing", "ready", "delivered"];
    const currentStatus = order.status === "drying" ? "washing" : order.status;
    const visibleStatuses = workflow;
    const statusOptions = visibleStatuses.map((st) =>
      `<option value="${st}" ${currentStatus === st ? "selected" : ""}>${st === "ready" && deliveryType === "delivery" ? "Siap Diantar" : statusLabel(st)}</option>`
    ).join("");
    const shoeDescription = items.map((item, index) => {
      const shoeTypeName = SHOE_TYPES.find((type) => type.id === item.shoe_type)?.name || item.shoe_type || "Jenis lain";
      const itemPrefix = items.length > 1 ? `${index + 1}. ` : "";
      return `<span class="shoe-detail">${itemPrefix}${escapeHtml(item.service_name || "Layanan")} · ${escapeHtml(shoeTypeName)} · ${escapeHtml(item.shoe_brand || "-")} · Uk. ${escapeHtml(item.shoe_size || "-")}</span>`;
    }).join("");
    const deliveryDescription = order.pickup_method === "home_pickup"
      ? `<span class="shoe-detail">Dijemput dan diantar: ${escapeHtml(order.delivery_address || "alamat belum dicatat")}</span>`
      : deliveryType === "delivery"
        ? `<span class="shoe-detail">${order.late_delivery ? "Antar tambahan" : "Diantar karyawan"}: ${escapeHtml(order.delivery_address || "alamat belum dicatat")}${Number(order.delivery_fee) ? ` · Biaya ${rupiah.format(Number(order.delivery_fee))}` : ""}</span>`
        : '<span class="shoe-detail">Pelanggan antar dan ambil di toko</span>';
    const storePickupBalance = isStorePickupBalanceOrder(order);
    const paymentAction = currentRole === "admin" && remaining > 0
      ? `<button class="pay-button" type="button" data-pay-id="${order.id}" data-remaining="${remaining}">${order.late_delivery ? "Bayar QRIS" : storePickupBalance ? "Catat pelunasan" : "Catat"}</button>`
      : currentRole === "admin" ? '<span aria-label="Lunas">—</span>' : "";
   const nonCashPayment = Array.isArray(order.payments)
    ? order.payments.find((p) => {
        const m = String(p.payment_method || p.method || "").toLowerCase();
        return m && m !== "cash" && m !== "tunai";
      })
    : null;
  const lastPayment = Array.isArray(order.payments) && order.payments.length > 0
    ? order.payments[order.payments.length - 1]
    : null;

  const rawPayMethod = String(
    (nonCashPayment && (nonCashPayment.payment_method || nonCashPayment.method)) ||
    order.payment_method ||
    order.method ||
    (lastPayment && (lastPayment.payment_method || lastPayment.method)) ||
    "cash"
  ).trim().toLowerCase();

  const payMethodBadge = rawPayMethod.includes("qris")
    ? '<div style="margin-top:4px;"><span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600;background:#e0f2fe;color:#0369a1;">📱 QRIS</span></div>'
    : (rawPayMethod.includes("transfer") || rawPayMethod.includes("bank") || rawPayMethod.includes("rekening") || rawPayMethod.includes("online"))
    ? '<div style="margin-top:4px;"><span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600;background:#ede9fe;color:#6d28d9;">🏦 Transfer / Rekening</span></div>'
    : '<div style="margin-top:4px;"><span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600;background:#dcfce7;color:#15803d;">💵 Tunai</span></div>';

  const paymentStatus = (currentRole === "admin"
    ? `<select class="late-payment-status" data-pay-id="${order.id}">
        <option value="unpaid" ${remaining > 0 ? "selected" : ""}>Belum lunas</option>
        <option value="paid" ${remaining === 0 ? "selected" : ""}>Lunas</option>
      </select>`
    : (remaining === 0 ? '<span class="badge badge-ready">Lunas</span>' : '<span class="badge badge-washing">Belum lunas</span>')) + payMethodBadge;
    const proofUrl = typeof order.delivery_proof === "string" &&
      /^data:image\/(?:jpeg|png|webp|gif);base64,[A-Za-z0-9+/]+=*$/.test(order.delivery_proof)
      ? order.delivery_proof
      : null;
    const proofCell = deliveryType !== "delivery"
    ? '<span class="proof-empty">Tidak perlu</span>'
    : proofUrl
    ? `<a class="proof-link" href="${proofUrl}" target="_blank" rel="noopener" aria-label="Lihat foto bukti pengantaran ${escapeHtml(order.order_number)}"><img src="${proofUrl}" alt=""><span>Lihat foto</span></a>`
    : currentRole === "admin" && order.status === "in_transit"
    ? `<button class="proof-upload-button" type="button" data-upload-proof-id="${escapeHtml(order.id) }">Unggah bukti & selesaikan</button>`
    : '<span class="proof-empty">Belum ada foto</span>';
    const statusCell = (currentRole !== "admin" || order.status === "delivered")
      ? `<span class="status-complete">${order.status === "delivered" ? '<span aria-hidden="true">✓</span> ' : ''}${statusLabel(order.status)}</span>`
      : `<select class="status-select badge-${order.status === "ready" ? "ready" : order.status === "washing" ? "washing" : order.status === "in_transit" ? "in-transit" : "received"}" data-status-id="${escapeHtml(order.id)}">${statusOptions}</select>`;
    const requestDeliveryAction = currentRole === "admin" && order.status === "ready" &&
      order.pickup_method === "store_dropoff" &&
      order.return_method === "self_pickup" &&
      !order.late_delivery
      ? `<button class="pay-button delivery-request-button" type="button" data-request-delivery-id="${escapeHtml(order.id)}">Minta antar</button>`
      : "";

    return `<tr>
      <td class="customer-cell"><strong>${escapeHtml(customer)}</strong><span>${escapeHtml(order.order_number)}</span></td>
      <td>${shoeDescription}${deliveryDescription}</td>
      <td>${date}</td>
      <td>${statusCell}</td>
      <td>${proofCell}</td>
      <td>${paymentStatus}<span class="shoe-detail">${remaining > 0 ? `${storePickupBalance ? "Uang muka tercatat" : "Terbayar"} ${rupiah.format(paid)} · ${storePickupBalance ? "pelunasan" : "sisa"} ${rupiah.format(remaining)}${order.late_delivery ? " termasuk ongkir · pelunasan melalui QRIS" : storePickupBalance ? " dibayar saat pengambilan di toko" : ""}` : storePickupBalance ? "Uang muka dan pelunasan sudah tercatat" : "Pembayaran lunas"}</span></td>
      <td class="money-cell"><strong>${rupiah.format(Number(order.total_amount))}</strong>${Number(order.delivery_fee) ? `<span>Termasuk antar ${rupiah.format(Number(order.delivery_fee))}</span>` : ""}<span>Sisa ${rupiah.format(remaining)}</span></td>
      <td><div class="order-actions">${requestDeliveryAction}${paymentAction}${currentRole === "admin" ? `<button class="delete-button" type="button" data-delete-id="${escapeHtml(order.id)}" aria-label="Hapus pesanan ${escapeHtml(order.order_number)}">Hapus</button>` : '<span aria-hidden="true">—</span>'}</div></td>
    </tr>`;
  }).join("");
}

function renderReport(orders) {
  const body = document.querySelector("#report-body");
  document.querySelector("#report-count").textContent = `${orders.length} order`;
  if (!orders.length) {
    body.innerHTML = '<tr><td class="empty-state" colspan="9">Belum ada riwayat transaksi.</td></tr>';
    return;
  }
  body.innerHTML = orders.map((order) => {
    const paid = paymentsTotal(order);
    const remaining = Math.max(Number(order.total_amount) - paid, 0);
    const paymentMethod = order.payments?.length
      ? order.payments.map((payment) => payment.payment_method).join(", ")
      : order.payment_method || "-";
    const customer = order.customers?.name || "Pelanggan";
    const items = Array.isArray(order.items) && order.items.length
      ? order.items
      : [{
        service_name: order.services?.name || "Layanan",
        shoe_type: order.shoe_type,
        shoe_brand: order.shoe_brand,
        shoe_size: order.shoe_size,
      }];
    const date = new Date(order.created_at).toLocaleDateString("id-ID");
    const storePickupBalance = isStorePickupBalanceOrder(order);
    const paymentStatus = remaining === 0
      ? "Lunas"
      : storePickupBalance && paid > 0
        ? "DP 70% · Pelunasan toko belum"
        : paid > 0
          ? "Uang muka"
          : "Belum Bayar";
    const shoeDetails = items.map((item, index) => {
      const shoeTypeName = SHOE_TYPES.find((type) => type.id === item.shoe_type)?.name || item.shoe_type || "-";
      const itemPrefix = items.length > 1 ? `${index + 1}. ` : "";
      return `<span class="shoe-detail">${itemPrefix}${escapeHtml(shoeTypeName)} · ${escapeHtml(item.shoe_brand || "-")} · Uk. ${escapeHtml(item.shoe_size || "-")}</span>`;
    }).join("");
    const serviceNames = [...new Set(items.map((item) => item.service_name || "Layanan"))];
    return `<tr>
      <td>${escapeHtml(order.order_number)}</td>
      <td>${date}</td>
      <td>${escapeHtml(customer)}<span class="shoe-detail">${escapeHtml(order.customers?.phone || "")}</span></td>
      <td>${shoeDetails}</td>
      <td>${serviceNames.map(escapeHtml).join(", ")}</td>
      <td>${rupiah.format(Number(order.total_amount))}${Number(order.delivery_fee) ? `<span class="shoe-detail">Termasuk biaya antar ${rupiah.format(Number(order.delivery_fee))}</span>` : ""}</td>
      <td><span class="badge ${remaining === 0 ? "badge-ready" : "badge-washing"}">${paymentStatus}</span><span class="shoe-detail">Sisa ${rupiah.format(remaining)}</span></td>
      <td>${escapeHtml(paymentMethod)}</td>
      <td>${statusLabel(order.status)}</td>
    </tr>`;
  }).join("");
}

function renderServices(services) {
  const body = document.querySelector("#services-body");
  if (!services.length) {
    body.innerHTML = '<tr><td class="empty-state" colspan="5">Belum ada layanan.</td></tr>';
    return;
  }
  body.innerHTML = services.map((service) => {
    const prices = SHOE_TYPES.map(({ id }) => Number(service.price_by_shoe_type?.[id] ?? service.price));
    const lowest = Math.min(...prices);
    const highest = Math.max(...prices);
    const priceRange = lowest === highest
      ? rupiah.format(lowest)
      : `${rupiah.format(lowest)} – ${rupiah.format(highest)}`;
    return `<tr>
      <td>${escapeHtml(service.name)}</td>
      <td>${priceRange}</td>
      <td>${(() => {
  const n = String(service.name || "").toLowerCase();
  if (n.includes("fast")) return 1;
  if (n.includes("deep")) return 3;
  if (n.includes("unyellow")) return 5;
  if (n.includes("repaint")) return 7;
  return Number(service.estimated_days || 3);
})()} hari</td>
      <td><span class="badge ${service.is_active ? "badge-ready" : "badge-delivered"}">${service.is_active ? "Aktif" : "Nonaktif"}</span></td>
      <td><button class="price-edit-button" type="button" data-edit-prices="${escapeHtml(service.id)}">Atur tarif</button></td>
    </tr>`;
  }).join("");
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

async function loadDashboard() {
  const [dashboard, orders] = await Promise.all([
    api("dashboard"),
    api("orders"),
  ]);
  let cashbook = await api("cashbook");
  if (!Array.isArray(cashbook)) cashbook = [];
  const localDB = JSON.parse(localStorage.getItem("t-step-lab-data") || "{}");
  const localExpenses = Array.isArray(localDB.expenses) ? localDB.expenses : [];
  cashbook = [...cashbook, ...localExpenses];
  const localOrders = Array.isArray(localDB.orders) ? localDB.orders : [];
  const localPayments = Array.isArray(localDB.payments) ? localDB.payments : [];
  const serverOrders = Array.isArray(orders) ? orders : [];
  const existingDashKeys = new Set(
    serverOrders.flatMap((o) => [String(o.id || ""), String(o.order_number || "")]).filter(Boolean)
  );
  const missingDashLocalOrders = localOrders.filter(
    (lo) => !existingDashKeys.has(String(lo.id || "")) && !(lo.order_number && existingDashKeys.has(String(lo.order_number)))
  );
  const combinedOrders = [...missingDashLocalOrders, ...serverOrders];
  const safeOrders = combinedOrders.map((ord) => {
    const matchedLocal = localOrders.find((lo) => String(lo.id) === String(ord.id) || (lo.order_number && lo.order_number === ord.order_number));
    const matchedPays = localPayments.filter((lp) => String(lp.order_id) === String(ord.id) || (lp.order_number && lp.order_number === ord.order_number));
    const serverPayMethod = (Array.isArray(ord.payments) && ord.payments.find((p) => (p.payment_method || p.method) && (p.payment_method || p.method) !== "cash"))?.payment_method ||
      (Array.isArray(ord.payments) && ord.payments.find((p) => (p.payment_method || p.method) && (p.payment_method || p.method) !== "cash"))?.method ||
      ord.payment_method || ord.method;
    const localPayMethod = matchedLocal?.payment_method || matchedLocal?.method || matchedPays[0]?.payment_method || matchedPays[0]?.method;
    const resolvedMethod = (localPayMethod && localPayMethod !== "cash") ? localPayMethod : (serverPayMethod || localPayMethod || "cash");

    let payments = Array.isArray(ord.payments) ? [...ord.payments] : [];
    if (payments.length > 0) {
      payments = payments.map((p) => ({
        ...p,
        payment_method: (p.payment_method && p.payment_method !== "cash") ? p.payment_method : resolvedMethod,
      }));
    }
    const existingTotal = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const totalAmt = Number(ord.total_amount || 0);

    if (matchedPays.length > 0 && existingTotal < totalAmt) {
      matchedPays.forEach((mp) => {
        const isDuplicate = payments.some((ep) => ep.id && mp.id && String(ep.id) === String(mp.id));
        if (!isDuplicate) payments.push(mp);
      });
    } else if (payments.length === 0 && matchedLocal && Array.isArray(matchedLocal.payments) && matchedLocal.payments.length > 0) {
      payments = [...matchedLocal.payments];
    }

    const isPaidLocally = matchedLocal?.payment_status === "paid" || matchedLocal?.status_pembayaran === "paid";
    return {
      ...ord,
	  status: matchedLocal?.status || ord.status,
      delivery_proof: matchedLocal?.delivery_proof || ord.delivery_proof,
      ...(isPaidLocally ? { payment_status: "paid", status_pembayaran: "paid" } : {}),
      payment_method: resolvedMethod,
      payments,
    };
  });

  const totalCashIn = safeOrders.reduce((sum, o) => {
    const paid = typeof paymentsTotal === "function" ? paymentsTotal(o) : Number(o.paid_amount || 0);
    return sum + paid;
  }, 0);

  const totalOutstanding = safeOrders.reduce((sum, o) => {
    const total = Number(o.total_amount || o.total_price || 0);
    const paid = typeof paymentsTotal === "function" ? paymentsTotal(o) : Number(o.paid_amount || 0);
    return sum + Math.max(total - paid, 0);
  }, 0);

  const totalCashOut = (Array.isArray(cashbook) ? cashbook : []).filter(c => c.type === "out" || c.type === "expense").reduce((sum, c) => sum + (Number(c.amount) || 0), 0);

  const cashInElem = document.querySelector("#cash-in");
  if (cashInElem) cashInElem.textContent = rupiah.format(totalCashIn);
  if (document.querySelector("#cash-in-extra")) {
    document.querySelector("#cash-in-extra").textContent = rupiah.format(totalCashIn);
  }
  const revenueElem = document.querySelector("#total-revenue") || document.querySelector("#dashboard-revenue");
  if (revenueElem) revenueElem.textContent = rupiah.format(totalCashIn);

 document.querySelector("#cash-out").textContent = rupiah.format(totalCashOut);
  document.querySelector("#outstanding").textContent = rupiah.format(totalOutstanding);
  document.querySelector("#completed-orders").textContent = safeOrders.filter((order) => order.status === "delivered").length;
  document.querySelector("#active-orders").textContent = safeOrders.filter((order) => order.status !== "delivered").length;
  renderOrders(safeOrders);
  renderReport(safeOrders);
  renderCashbook(cashbook, safeOrders);
  renderJournal(safeOrders, cashbook);
}

async function loadOrders() {
  let orders = [];
  try {
    const res = await api("orders?order=created_at.desc");
    if (Array.isArray(res)) orders = res;
  } catch (e) {
    console.warn("Gagal load orders dari API, fallback ke penyimpanan lokal.");
  }

 // Gabungkan riwayat pembayaran lokal ke masing-masing pesanan
  const localDB = JSON.parse(localStorage.getItem("t-step-lab-data") || "{}");
  const localOrders = Array.isArray(localDB.orders) ? localDB.orders : [];
  const localPayments = Array.isArray(localDB.payments) ? localDB.payments : [];
// Tambahkan pesanan dari localOrders yang belum ada di daftar server/Supabase
  const existingKeys = new Set(
    orders.flatMap((o) => [String(o.id || ""), String(o.order_number || "")]).filter(Boolean)
  );
  const missingLocalOrders = localOrders.filter(
    (lo) => !existingKeys.has(String(lo.id || "")) && !(lo.order_number && existingKeys.has(String(lo.order_number)))
  );
  if (missingLocalOrders.length > 0) {
    orders = [...missingLocalOrders, ...orders];
  }
  orders = (Array.isArray(orders) ? orders : []).map((ord) => {
    const matchedLocal = localOrders.find((lo) => String(lo.id) === String(ord.id) || (lo.order_number && lo.order_number === ord.order_number));
    const matchedPays = localPayments.filter((lp) => String(lp.order_id) === String(ord.id) || (lp.order_number && lp.order_number === ord.order_number));
    const resolvedMethod = matchedLocal?.payment_method || matchedPays[0]?.payment_method || ord.payment_method || "cash";

    let payments = Array.isArray(ord.payments) ? [...ord.payments] : [];
    if (payments.length > 0) {
      payments = payments.map((p) => ({
        ...p,
        payment_method: (p.payment_method && p.payment_method !== "cash") ? p.payment_method : resolvedMethod,
      }));
    }
    const existingTotal = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const totalAmt = Number(ord.total_amount || 0);

    if (payments.length === 0) {
      if (matchedPays.length > 0) {
        payments = [...matchedPays];
      } else if (matchedLocal && Array.isArray(matchedLocal.payments) && matchedLocal.payments.length > 0) {
        payments = [...matchedLocal.payments];
      }
    } else if (matchedPays.length > 0 && existingTotal < totalAmt) {
      matchedPays.forEach((mp) => {
        const isDuplicate = payments.some((ep) =>
          (ep.id && mp.id && String(ep.id) === String(mp.id)) ||
          (Number(ep.amount) === Number(mp.amount) &&
            Math.abs(new Date(ep.created_at || ep.payment_date || 0) - new Date(mp.created_at || mp.payment_date || 0)) < 120000)
        );
        if (!isDuplicate) payments.push(mp);
      });
    }

    const isPaidLocally = matchedLocal?.payment_status === "paid" || matchedLocal?.status_pembayaran === "paid";
    return {
      ...ord,
	  status: matchedLocal?.status || ord.status,
      delivery_proof: matchedLocal?.delivery_proof || ord.delivery_proof,
      ...(isPaidLocally ? { payment_status: "paid", status_pembayaran: "paid" } : {}),
      payment_method: resolvedMethod,
      payments,
    };
  });

  if (!orders.length) {
    const localDB = JSON.parse(localStorage.getItem("t-step-lab-data") || "{}");
    if (Array.isArray(localDB.orders)) {
      orders = localDB.orders;
    }
  }

  renderOrders(orders);
}

async function refreshWorkspaceData() {
  if (currentRole === "owner") {
    await loadDashboard();
  } else {
    await loadOrders();
  }
}

async function loadFormOptions() {
  let services = [];
  try {
    const res = await api("services");
    if (Array.isArray(res)) services = res;
  } catch (e) {
    console.warn("Gagal load services dari API, memakai katalog lokal.");
  }

  if (!services || !services.length) {
    const localDB = JSON.parse(localStorage.getItem("t-step-lab-data") || "{}");
    if (Array.isArray(localDB.services) && localDB.services.length) {
      services = localDB.services;
    } else {
services = [
        {
          id: "srv-fast",
          name: "Fast Clean",
          is_active: true,
          price_by_shoe_type: {
            canvas: 30000,
            suede: 40000,
            white: 35000,
            kids: 25000,
            leather: 35000,
            mesh: 30000,
            other: 30000
          }
        },
        {
          id: "srv-deep",
          name: "Deep Clean",
          is_active: true,
          price_by_shoe_type: {
            canvas: 50000,
            suede: 70000,
            white: 55000,
            kids: 40000,
            leather: 60000,
            mesh: 50000,
            other: 50000
          }
        },
        {
          id: "srv-unyellowing",
          name: "Unyellowing",
          is_active: true,
          price_by_shoe_type: {
            canvas: 60000,
            suede: 60000,
            white: 60000,
            kids: 50000,
            leather: 60000,
            mesh: 60000,
            other: 60000
          }
        }
      ];
    }
  }

  serviceCatalog = services;
  if (typeof shoeItems !== "undefined" && (!shoeItems || shoeItems.length === 0)) {
    shoeItems = [{ service_id: services[0]?.id || "", shoe_type: "canvas", shoe_brand: "", shoe_size: "" }];
  }
  renderShoeItems();
  updateOrderPricePreview(true);
  if (typeof renderServices === "function") renderServices(services);
}

function renderShoeItems() {
  const serviceOptions = '<option value="">Pilih layanan</option>' +
    serviceCatalog.filter((service) => service.is_active).map((service) =>
      `<option value="${escapeHtml(service.id)}">${escapeHtml(service.name)}</option>`
    ).join("");
  const shoeTypeOptions = SHOE_TYPES.map(({ id, name }) =>
    `<option value="${id}">${escapeHtml(name)}</option>`
  ).join("");
  document.querySelector("#shoe-items-list").innerHTML = shoeItems.map((item, index) => `
    <article class="shoe-item-card" data-shoe-item="${index}">
      <div class="shoe-item-card-heading">
        <strong>Pasang ${index + 1}</strong>
        ${shoeItems.length > 1
          ? `<button class="remove-shoe-button" type="button" data-remove-shoe="${index}" aria-label="Hapus pasang ${index + 1}">Hapus</button>`
          : ""}
      </div>
      <label for="shoe-service-${index}">Layanan</label>
      <select class="shoe-item-service" id="shoe-service-${index}" data-shoe-field="service_id" required>${serviceOptions}</select>
      <label for="shoe-type-${index}">Jenis / bahan sepatu</label>
      <select class="shoe-item-type" id="shoe-type-${index}" data-shoe-field="shoe_type" required>${shoeTypeOptions}</select>
      <div class="shoe-item-other-field" hidden>
        <label for="shoe-type-other-${index}">Jenis / bahan sepatu lainnya</label>
        <input id="shoe-type-other-${index}" data-shoe-field="shoe_type_other" type="text" maxlength="20" placeholder="Contoh: Nubuck">
      </div>
      <div class="form-row">
        <div>
          <label for="shoe-brand-${index}">Merek sepatu</label>
          <input id="shoe-brand-${index}" data-shoe-field="shoe_brand" type="text" maxlength="80" placeholder="Contoh: Nike" required>
        </div>
        <div>
          <label for="shoe-size-${index}">Ukuran sepatu</label>
          <input id="shoe-size-${index}" data-shoe-field="shoe_size" type="text" maxlength="20" placeholder="Contoh: 42" required>
        </div>
      </div>
      <div class="shoe-item-price"><span>Tarif pasang ini</span><strong>Rp0</strong></div>
    </article>
  `).join("");

  document.querySelectorAll(".shoe-item-card").forEach((card, index) => {
    card.querySelector('[data-shoe-field="service_id"]').value = shoeItems[index].service_id;
    card.querySelector('[data-shoe-field="shoe_type"]').value = shoeItems[index].shoe_type;
    card.querySelector('[data-shoe-field="shoe_type_other"]').value = shoeItems[index].shoe_type_other;
    card.querySelector('[data-shoe-field="shoe_type_other"]').required = shoeItems[index].shoe_type === "other";
    card.querySelector(".shoe-item-other-field").hidden = shoeItems[index].shoe_type !== "other";
    card.querySelector('[data-shoe-field="shoe_brand"]').value = shoeItems[index].shoe_brand;
    card.querySelector('[data-shoe-field="shoe_size"]').value = shoeItems[index].shoe_size;
  });
  document.querySelector("#add-shoe-item").disabled = shoeItems.length >= 50;
  updateOrderPricePreview();
}

function getShoeItemPrice(item) {
  const catalog = Array.isArray(serviceCatalog) ? serviceCatalog : [];
  const service = catalog.find((entry) => String(entry.id) === String(item.service_id));
  if (!service) return 0;

  const priceType = item.shoe_type === "other" ? "other" : item.shoe_type;
  const byTypePrice = Number(service?.price_by_shoe_type?.[priceType]);
  if (Number.isFinite(byTypePrice) && byTypePrice > 0) {
    return byTypePrice;
  }

  const basePrice = Number(service.price || 0);
  return Number.isFinite(basePrice) && basePrice > 0 ? basePrice : 0;
}

function updateOrderPricePreview(suggestMinimum = false) {
  const itemPrices = shoeItems.map(getShoeItemPrice);
  const serviceTotal = itemPrices.reduce((sum, price) => sum + price, 0);
  const pickupMethod = document.querySelector('input[name="pickup_method"]:checked')?.value || "store_dropoff";
  const returnMethod = document.querySelector('input[name="return_method"]:checked')?.value || "self_pickup";
  const isHomePickup = pickupMethod === "home_pickup";
  const isEmployeeDelivery = returnMethod === "employee_delivery";
  const usesCourier = isHomePickup || isEmployeeDelivery;

  // Ongkir Rp 5.000 jika memakai jemput atau antar karyawan
  const deliveryFee = usesCourier ? DELIVERY_FEE : 0;
  const total = serviceTotal + deliveryFee;

  // Pakai kurir = wajib lunas 100% di awal (QRIS). Antar & ambil sendiri = bebas (Rp 0 minimum).
  const minimumPayment = usesCourier ? total : 0;

  const paymentInput = document.querySelector("#initial-payment");
  if (paymentInput) {
    if (usesCourier) {
      paymentInput.value = String(total);
      paymentInput.min = String(total);
    } else {
      paymentInput.min = "0";
      if (suggestMinimum) paymentInput.value = "0";
    }
    paymentInput.max = String(total);
  }

  // Kunci metode pembayaran ke QRIS jika memakai jemput/antar karyawan
  const payMethodSelect = document.querySelector('select[name="payment_method"], #payment-method');
  if (payMethodSelect) {
    const qrisOption = Array.from(payMethodSelect.options).find((opt) =>
      opt.value.toLowerCase().includes("qris")
    );
    const cashOption = Array.from(payMethodSelect.options).find((opt) =>
      opt.value.toLowerCase().includes("cash") || opt.value.toLowerCase().includes("tunai")
    );
    if (usesCourier && qrisOption) {
      payMethodSelect.value = qrisOption.value;
      if (cashOption) cashOption.disabled = true;
    } else if (cashOption) {
      cashOption.disabled = false;
    }
  }

  document.querySelectorAll(".shoe-item-price strong").forEach((element, index) => {
    element.textContent = rupiah.format(itemPrices[index]);
  });
  document.querySelector("#order-price").textContent = rupiah.format(total);

  const deliveryFeeNote = document.querySelector("#delivery-fee-note");
  if (deliveryFeeNote) {
    deliveryFeeNote.hidden = deliveryFee === 0;
    deliveryFeeNote.textContent =
      deliveryFee > 0
        ? `Termasuk ongkir kurir tetap ${rupiah.format(deliveryFee)} per pesanan.`
        : "";
  }

  const minHelp = document.querySelector("#minimum-payment-help");
  if (minHelp) {
    minHelp.textContent = usesCourier
      ? `Wajib lunas 100% via QRIS sebelum kurir jalan: ${rupiah.format(total)}.`
      : `Antar & ambil sendiri di toko: bebas bayar sekarang (Tunai/QRIS) atau saat ambil.`;
  }

  const paid = Number(paymentInput?.value || 0);
  const statusPreview = document.querySelector("#payment-status-preview");
  const statusLabel = document.querySelector("#payment-status-label");
  const statusDetail = document.querySelector("#payment-status-detail");

  if (statusPreview && statusLabel && statusDetail) {
    if (total > 0 && paid >= total) {
      statusPreview.dataset.state = "paid";
      statusLabel.textContent = "Lunas";
      statusDetail.textContent = "Seluruh tagihan sudah dibayar.";
    } else if (paid > 0) {
      statusPreview.dataset.state = "partial";
      statusLabel.textContent = "Dibayar sebagian";
      statusDetail.textContent = `Sisa tagihan saat ambil: ${rupiah.format(Math.max(total - paid, 0))}.`;
    } else {
      statusPreview.dataset.state = "unpaid";
      statusLabel.textContent = "Belum bayar";
      statusDetail.textContent = usesCourier
        ? `Wajib lunas ${rupiah.format(total)} via QRIS sebelum kurir jalan.`
        : "Bisa dibayar nanti saat pengambilan sepatu di toko.";
    }
  }

  if (paymentInput) {
    paymentInput.setCustomValidity(
      paid < minimumPayment
        ? `Wajib lunas ${rupiah.format(minimumPayment)} sebelum kurir jalan.`
        : paid > total
        ? `Pembayaran tidak boleh melebihi total ${rupiah.format(total)}.`
        : ""
    );
  }
}

function orderItemsForSubmission() {
  return shoeItems.map((item) => ({
    service_id: item.service_id,
    shoe_type: item.shoe_type === "other" ? item.shoe_type_other.trim() : item.shoe_type,
    shoe_brand: item.shoe_brand.trim(),
    shoe_size: item.shoe_size.trim(),
  }));
}

function openPricingDialog(serviceId) {
const catalog = Array.isArray(serviceCatalog) ? serviceCatalog : [];
const service = catalog.find((item) => item.id === serviceId);
  if (!service) {
    showMessage(document.querySelector("#service-message"), "Layanan tidak ditemukan. Muat ulang data layanan.");
    return;
  }
  document.querySelector("#pricing-service-id").value = service.id;
  document.querySelector("#pricing-service-name").textContent = service.name;
  document.querySelector("#pricing-fields").innerHTML = SHOE_TYPES.map(({ id, name }) => {
    const value = Number(service.price_by_shoe_type?.[id] ?? service.price);
    return `<label class="price-field" for="price-${id}">
      <span>${name}</span>
      <span class="input-prefix"><span>Rp</span><input id="price-${id}" name="${id}" type="number" min="0" step="1000" value="${value}" required></span>
    </label>`;
  }).join("");
  showMessage(document.querySelector("#pricing-message"), "");
  document.querySelector("#pricing-dialog").showModal();
}

function renderCashbook(entries = [], ordersList = []) {
  const body = document.querySelector("#cashbook-body");
  if (!body) return;

  const isOwnerView = typeof currentRole !== "undefined" && currentRole === "owner";
  const INITIAL_MODAL = isOwnerView ? 10000000 : 0;

  const sourceOrders = (Array.isArray(ordersList) && ordersList.length > 0)
    ? ordersList
    : (typeof latestOrders !== "undefined" && Array.isArray(latestOrders) ? latestOrders : []);

  // 1. Kumpulkan Kas Masuk dari Pesanan
  const orderIncomes = [];
  sourceOrders.forEach((ord) => {
    const rawPays = Array.isArray(ord.payments) ? ord.payments : [];
    const totalOrderAmt = Number(ord.total_amount || 0);
    const pays = rawPays.filter((p, idx, arr) => {
      const amt = Number(p.amount || 0);
      if (totalOrderAmt > 0 && amt * 2 === totalOrderAmt) return true;
      return idx === arr.findIndex((x) => Number(x.amount || 0) === amt);
    });

    const ordNonCash = [ord.payment_method, ord.method, ord.paymentMethod]
      .map((v) => String(v || "").trim().toLowerCase())
      .find((v) => v && v !== "cash" && v !== "tunai");

    if (pays.length > 0) {
      pays.forEach((p) => {
        const amt = Number(p.amount || 0);
        if (amt > 0) {
          const pMethod = String(p.payment_method || p.method || p.paymentMethod || "").trim().toLowerCase();
          const m = (pMethod && pMethod !== "cash" && pMethod !== "tunai") ? pMethod : (ordNonCash || pMethod || "cash");
          const wallet = (m.includes("transfer") || m.includes("qris") || m.includes("bank") || m.includes("online")) ? "bank" : "cash";
          orderIncomes.push({
            date: p.payment_date || p.created_at || ord.created_at || new Date().toISOString(),
            type: "income",
            wallet: wallet,
            category: "Pendapatan Laundry",
            description: `Pembayaran pesanan ${ord.order_number || ord.customer_name || ""}`,
            reference: ord.order_number || (ord.id ? String(ord.id).slice(0, 8) : "-"),
            amount: amt,
          });
        }
      });
    } else {
      const paidAmt = typeof paymentsTotal === "function" ? paymentsTotal(ord) : Number(ord.paid_amount || 0);
      if (paidAmt > 0) {
        const rawMethod = ord.payment_method || ord.method || ord.paymentMethod || "cash";
        const m = String(rawMethod).trim().toLowerCase();
        const wallet = (m.includes("transfer") || m.includes("qris") || m.includes("bank") || m.includes("online")) ? "bank" : "cash";
        orderIncomes.push({
          date: ord.created_at || new Date().toISOString(),
          type: "income",
          wallet: wallet,
          category: "Pendapatan Laundry",
          description: `Pembayaran pesanan ${ord.order_number || ord.customer_name || ""}`,
          reference: ord.order_number || (ord.id ? String(ord.id).slice(0, 8) : "-"),
          amount: paidAmt,
        });
      }
    }
  });

  // 2. Kumpulkan Kas Keluar dari Pengeluaran
  const expenseList = (Array.isArray(entries) ? entries : []).map((item) => {
    const m = String(item.payment_method || "cash").trim().toLowerCase();
    const wallet = (m.includes("transfer") || m.includes("qris") || m.includes("bank") || m.includes("online")) ? "bank" : "cash";
    return {
      date: item.created_at || item.entry_date || item.date || new Date().toISOString(),
      type: "expense",
      wallet: wallet,
      category: item.category || "Operasional",
      description: item.description || item.notes || "Pengeluaran operasional",
      reference: item.reference || "-",
      amount: Number(item.amount || 0),
    };
  });

  // 3. Tambahkan Modal Awal Rp 10.000.000 Tunai & Rp 10.000.000 QRIS (Khusus Owner)
  const initialModalRows = isOwnerView
    ? [
        {
          date: "2026-01-01T00:00:00.000Z",
          type: "income",
          wallet: "cash",
          category: "Modal Pemilik",
          description: "Modal Awal Kas Tunai (Laci)",
          reference: "MODAL-TUNAI",
          amount: INITIAL_MODAL,
          isModalRow: true,
        },
        {
          date: "2026-01-01T00:00:01.000Z",
          type: "income",
          wallet: "bank",
          category: "Modal Pemilik",
          description: "Modal Awal Rekening (QRIS/Transfer)",
          reference: "MODAL-QRIS",
          amount: INITIAL_MODAL,
          isModalRow: true,
        },
      ]
    : [];

  // 4. Urutkan Kronologis dan Hitung Saldo Terpisah per Kantong Dana
  const combined = [...initialModalRows, ...orderIncomes, ...expenseList].sort(
    (a, b) => new Date(a.date) - new Date(b.date)
  );

  let cashWalletBalance = 0;
  let bankWalletBalance = 0;

  const computedRows = combined.map((entry) => {
    if (entry.type === "income") {
      if (entry.wallet === "bank") bankWalletBalance += entry.amount;
      else cashWalletBalance += entry.amount;
    } else {
      if (entry.wallet === "bank") bankWalletBalance -= entry.amount;
      else cashWalletBalance -= entry.amount;
    }
    const walletBalance = entry.wallet === "bank" ? bankWalletBalance : cashWalletBalance;
    return { ...entry, walletBalance };
  });

  // Perbarui ringkasan saldo Tunai & Rekening di header Buku Kas
  const summaryEl = document.querySelector("#cashbook-balance, #cashbook-summary, .cashbook-balance");
  if (summaryEl) {
    summaryEl.innerHTML = `💵 Tunai (Laci): <strong>${rupiah.format(cashWalletBalance)}</strong> &nbsp;|&nbsp; 💳 Rekening (QRIS/Transfer): <strong>${rupiah.format(bankWalletBalance)}</strong>`;
  }

  if (computedRows.length === 0) {
    body.innerHTML = '<tr><td class="empty-state" colspan="7">Belum ada transaksi kas.</td></tr>';
    return;
  }

  // Tampilkan terbaru di atas
  body.innerHTML = [...computedRows].reverse().map((entry) => {
    const dateLabel = entry.isModalRow
      ? "Saldo Awal Owner"
      : new Date(entry.date).toLocaleString("id-ID", {
          day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
        });
    const isIncome = entry.type === "income";
    const typeBadge = isIncome
      ? '<span class="badge badge-ready">Kas Masuk</span>'
      : '<span class="badge badge-washing">Kas Keluar</span>';
    const walletBadge = entry.wallet === "bank"
      ? '<div style="margin-top:4px;"><span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600;background:#e0f2fe;color:#0369a1;">💳 Rekening (QRIS/Transfer)</span></div>'
      : '<div style="margin-top:4px;"><span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600;background:#dcfce7;color:#15803d;">💵 Kas Laci (Tunai)</span></div>';
    const inCol = isIncome ? rupiah.format(entry.amount) : "—";
    const outCol = !isIncome ? rupiah.format(entry.amount) : "—";
    const balanceCol = rupiah.format(entry.walletBalance);

    return `
      <tr>
        <td>${dateLabel}</td>
        <td>${typeBadge}</td>
        <td><strong>${escapeHtml(entry.description)}</strong>${walletBadge}</td>
        <td><code>${escapeHtml(entry.reference)}</code></td>
        <td class="text-success font-weight-bold">${inCol}</td>
        <td class="text-danger font-weight-bold">${outCol}</td>
        <td><strong>${balanceCol}</strong></td>
      </tr>
    `;
  }).join("");
}
	

function renderJournal(orders, cashbookEntries) {
  if (!Array.isArray(cashbookEntries)) cashbookEntries = [];
  if (!Array.isArray(orders)) orders = [];
  const body = document.querySelector("#journal-body");
  if (!body) return;

  const isOwnerView = typeof currentRole !== "undefined" && currentRole === "owner";
  const journalEntries = [];
  let sequence = 0;

  const normalizeDate = (raw) => {
    if (!raw) return new Date().toISOString();
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
  };

  const addEntry = (date, reference, description, account, debit, credit, customDateLabel = null) => {
    journalEntries.push({
      date: normalizeDate(date),
      customDateLabel,
      reference: reference || "-",
      description: description || "-",
      account,
      debit: Number(debit) || 0,
      credit: Number(credit) || 0,
      sequence: sequence++,
    });
  };

  const cashAccount = (method) => {
    const m = String(method || "cash").trim().toLowerCase();
    if (m.includes("qris")) return "Bank — QRIS";
    if (m.includes("transfer") || m.includes("bank") || m.includes("online")) return "Bank — Transfer";
    return "Kas Tunai";
  };

  // 1. Jurnal Setoran Modal Awal Rp 10.000.000 Tunai & Rp 10.000.000 QRIS (Khusus Owner)
  if (isOwnerView) {
    addEntry("2026-01-01T00:00:00.000Z", "MODAL-TUNAI", "Setoran Modal Awal Tunai (Laci)", "Kas Tunai", 10000000, 0, "Saldo Awal Owner");
    addEntry("2026-01-01T00:00:00.000Z", "MODAL-TUNAI", "Setoran Modal Awal Tunai (Laci)", "Modal Pemilik", 0, 10000000, "Saldo Awal Owner");
    addEntry("2026-01-01T00:00:01.000Z", "MODAL-QRIS", "Setoran Modal Awal Rekening (QRIS)", "Bank — QRIS", 10000000, 0, "Saldo Awal Owner");
    addEntry("2026-01-01T00:00:01.000Z", "MODAL-QRIS", "Setoran Modal Awal Rekening (QRIS)", "Modal Pemilik", 0, 10000000, "Saldo Awal Owner");
  }

  // 2. Jurnal Transaksi Pesanan & Pembayaran Pelanggan
  orders.forEach((order) => {
    const total = Number(order.total_amount || 0);
    const completedAt = order.completed_at || (order.status === "delivered" ? (order.updated_at || order.created_at) : null);
    const completionTime = completedAt ? new Date(completedAt).getTime() : null;
    const custName = order.customer_name || order.customers?.name || "Pelanggan";
    const svcName = order.items?.[0]?.service_name || order.service_name || order.services?.name || "Laundry";

    const paidBeforeCompletion = (order.payments || []).reduce((sum, payment) => {
      const payDateRaw = payment.payment_date || payment.created_at || order.created_at;
      const paymentTime = new Date(payDateRaw).getTime();
      const amount = Number(payment.amount || 0);
      if (amount <= 0) return sum;

      const isAdvance = completionTime === null || paymentTime <= completionTime;
      const payMethod = payment.payment_method || order.payment_method || "cash";

      addEntry(
        payDateRaw,
        order.order_number,
        `Pembayaran ${svcName} — ${custName}`,
        cashAccount(payMethod),
        amount,
        0
      );
      addEntry(
        payDateRaw,
        order.order_number,
        `Pembayaran ${svcName} — ${custName}`,
        isAdvance ? "Uang Muka Pelanggan" : "Piutang Usaha",
        0,
        amount
      );
      return isAdvance ? sum + amount : sum;
    }, 0);

    if (completionTime !== null) {
      const advance = Math.min(paidBeforeCompletion, total);
      const receivable = Math.max(total - advance, 0);
      const description = `Pengakuan pendapatan ${svcName} — ${custName}`;
      if (advance > 0) {
        addEntry(completedAt, order.order_number, description, "Uang Muka Pelanggan", advance, 0);
      }
      if (receivable > 0) {
        addEntry(completedAt, order.order_number, description, "Piutang Usaha", receivable, 0);
      }
      if (total > 0) {
        addEntry(completedAt, order.order_number, description, "Pendapatan Jasa Laundry", 0, total);
      }
    }
  });

  // 3. Jurnal Pengeluaran Operasional
  cashbookEntries
    .filter((entry) => (entry.entry_type || entry.type || "expense") === "expense")
    .forEach((entry) => {
      const rawDesc = entry.description || entry.notes || "Pengeluaran operasional";
      const [category] = rawDesc.split(" · ", 1);
      const expenseAccount = {
        "Bahan & perlengkapan": "Beban Bahan & Perlengkapan",
        Operasional: "Beban Operasional",
        "Lain-lain": "Beban Lain-lain",
      }[entry.category || category] || "Beban Lain-lain";
      const entryDate = entry.entry_date || entry.created_at || entry.date;

      addEntry(entryDate, entry.reference || "-", rawDesc, expenseAccount, entry.amount, 0);
      addEntry(entryDate, entry.reference || "-", rawDesc, cashAccount(entry.payment_method), 0, entry.amount);
    });

  journalEntries.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime() || b.sequence - a.sequence);

 const totalDebit = journalEntries.reduce((sum, entry) => {
    const val = typeof entry.debit === "number" ? entry.debit : Number(String(entry.debit || 0).replace(/[^\d.-]/g, ""));
    return sum + (Number.isFinite(val) ? val : 0);
  }, 0);
  const totalCredit = journalEntries.reduce((sum, entry) => {
    const val = typeof entry.credit === "number" ? entry.credit : Number(String(entry.credit || 0).replace(/[^\d.-]/g, ""));
    return sum + (Number.isFinite(val) ? val : 0);
  }, 0);

  const countEl = document.querySelector("#journal-count");
  if (countEl) countEl.textContent = `${journalEntries.length} baris jurnal`;

  const debitText = rupiah.format(totalDebit);
  const creditText = rupiah.format(totalCredit);

  // 1. Update berdasarkan ID standar maupun kemungkinan variasi ID
  ["#journal-total-debit", "#journal-debit", "#total-debit", "#debit-total", "#jurnal-total-debit"].forEach((sel) => {
    const el = document.querySelector(sel);
    if (el) el.textContent = debitText;
  });
  ["#journal-total-credit", "#journal-credit", "#total-credit", "#credit-total", "#jurnal-total-credit"].forEach((sel) => {
    const el = document.querySelector(sel);
    if (el) el.textContent = creditText;
  });

  // 2. Fallback otomatis: cari kotak kartu yang memuat label "Total debit" dan "Total kredit"
  document.querySelectorAll("article, section, div").forEach((card) => {
    const hasDebitLabel = Array.from(card.children).some((c) => c.textContent.trim().toLowerCase() === "total debit");
    const hasCreditLabel = Array.from(card.children).some((c) => c.textContent.trim().toLowerCase() === "total kredit");
    if (hasDebitLabel || hasCreditLabel) {
      const rpNode = Array.from(card.querySelectorAll("*")).find(
        (n) => n.children.length === 0 && /^Rp\s*[\d.,]+$/i.test(n.textContent.trim())
      );
      if (rpNode) rpNode.textContent = hasDebitLabel ? debitText : creditText;
    }
  });
  if (debitEl) debitEl.textContent = debitText;
  if (creditEl) creditEl.textContent = creditText;

  // Fallback otomatis: cari kartu bertuliskan "Total debit" & "Total kredit" jika ID-nya berbeda
  document.querySelectorAll("article, .card, .stat-card, div").forEach((box) => {
    const label = box.firstElementChild?.textContent?.trim().toLowerCase();
    if (label === "total debit" || label === "total kredit") {
      const valueNode = Array.from(box.querySelectorAll("h2, h3, p, strong, span"))
        .find((el) => el !== box.firstElementChild && /^Rp\s*[\d.,]+/i.test(el.textContent.trim()));
      if (valueNode) {
        valueNode.textContent = label === "total debit" ? debitText : creditText;
      }
    }
  });

  if (journalEntries.length === 0) {
    body.innerHTML = '<tr><td class="empty-state" colspan="6">Belum ada entri jurnal.</td></tr>';
    return;
  }

  body.innerHTML = journalEntries.map((entry) => {
    const dateStr = entry.customDateLabel || new Date(entry.date).toLocaleString("id-ID", {
      day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
    });
    const isCreditRow = entry.credit > 0;
    return `
      <tr>
        <td>${dateStr}</td>
        <td><code>${escapeHtml(entry.reference)}</code></td>
        <td>${escapeHtml(entry.description)}</td>
        <td style="${isCreditRow ? "padding-left:24px;" : "font-weight:600;"}">${escapeHtml(entry.account)}</td>
        <td>${entry.debit > 0 ? `<strong>${rupiah.format(entry.debit)}</strong>` : "—"}</td>
        <td>${entry.credit > 0 ? `<strong>${rupiah.format(entry.credit)}</strong>` : "—"}</td>
      </tr>
    `;
  }).join("");
}
  

document.querySelector("#order-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const submitButton = form.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  showMessage(formMessages.order, "");
  try {
     const submittedItems = orderItemsForSubmission();
      const initialPaid = Number(data.get("initial_payment")) || 0;
	  const orderPayMethod = data.get("payment_method") || data.get("initial_payment_method") || data.get("method") || document.querySelector('#order-form select[name*="payment"], #order-form select[name*="method"]')?.value || "cash";
      
      const isHomePickup = data.get("pickup_method") === "home_pickup";
      const isEmployeeDelivery = data.get("return_method") === "employee_delivery";
      const deliveryFee = (isHomePickup || isEmployeeDelivery) ? (typeof DELIVERY_FEE !== "undefined" ? DELIVERY_FEE : 5000) : 0;
      const itemsTotal = submittedItems.reduce((sum, item) => sum + getShoeItemPrice(item), 0);
      const computedTotal = itemsTotal + deliveryFee;

      const newOrderPayload = {
        id: "ord-" + Date.now(),
        order_number: "ORD-" + Math.floor(1000 + Math.random() * 9000),
        created_at: new Date().toISOString(),
        customer_name: data.get("customer_name"),
        customer_phone: data.get("customer_phone"),
        customer_id: "225f2861-4936-4d1e-83ef-2178229b4cfb",
        service_id: "2d76ed5a-f070-4703-818c-aff930030584",
        shoe_brand: submittedItems[0]?.shoe_brand || submittedItems[0]?.brand || data.get("shoe_brand") || "-",
        shoe_size: submittedItems[0]?.shoe_size || submittedItems[0]?.size || data.get("shoe_size") || "-",
        shoe_type: submittedItems[0]?.shoe_type || submittedItems[0]?.type || data.get("shoe_type") || "Sneakers",
        customers: { name: data.get("customer_name"), phone: data.get("customer_phone") },
        items: submittedItems,
        total_amount: computedTotal,
        initial_payment: initialPaid,
		payment_status: initialPaid >= computedTotal && computedTotal > 0 ? "paid" : initialPaid > 0 ? "partial" : "unpaid",
        status_pembayaran: initialPaid >= computedTotal && computedTotal > 0 ? "paid" : initialPaid > 0 ? "partial" : "unpaid",
        payments: initialPaid > 0 ? [{ amount: initialPaid, payment_method: orderPayMethod, created_at: new Date().toISOString() }] : [],
        payment_method: orderPayMethod,
        pickup_method: data.get("pickup_method") || "store_dropoff",
        return_method: data.get("return_method") || "self_pickup",
        delivery_address: data.get("delivery_address") || "",
        notes: data.get("notes") || "",delivery_type:
		(data.get("pickup_method") === "home_pickup" || data.get("return_method") === "employee_delivery") ? "delivery" : "pickup",
		
        status: "received"
      };
const { id, customers, items, payments, ...supabaseOrderPayload } = newOrderPayload;
 const isValidUuid = (val) =>
   typeof val === "string" &&
   /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());

 const selectedCustomerId = data.get("customer_id");
 const selectedServiceId = submittedItems[0]?.service_id || data.get("service_id");

 // Hanya kirim customer_id & service_id jika formatnya UUID asli dari Supabase
 if (isValidUuid(selectedCustomerId)) {
   supabaseOrderPayload.customer_id = selectedCustomerId.trim();
 } else if (!isValidUuid(supabaseOrderPayload.customer_id)) {
   delete supabaseOrderPayload.customer_id;
 }

 if (isValidUuid(selectedServiceId)) {
   supabaseOrderPayload.service_id = selectedServiceId.trim();
 } else if (!isValidUuid(supabaseOrderPayload.service_id)) {
   delete supabaseOrderPayload.service_id;
 }

 if (!supabaseOrderPayload.order_number) {
   supabaseOrderPayload.order_number = id;
 }

let createdServerOrder = null;
    try {
      // Ambil daftar kolom asli yang terdaftar di tabel 'orders' Supabase
      const { data: sampleRows } = await window.supabaseClient.from("orders").select("*").limit(1);
      const rawDbPayload = {
        order_number: supabaseOrderPayload.order_number,
        customer_name: supabaseOrderPayload.customer_name || "",
        customer_phone: supabaseOrderPayload.customer_phone || "",
        shoe_brand: supabaseOrderPayload.shoe_brand || "-",
        shoe_size: supabaseOrderPayload.shoe_size || "-",
        shoe_type: supabaseOrderPayload.shoe_type || "Sneakers",
        total_amount: Number(supabaseOrderPayload.total_amount) || 0,
        status: supabaseOrderPayload.status || "received",
        pickup_method: supabaseOrderPayload.pickup_method || "store_dropoff",
        return_method: supabaseOrderPayload.return_method || "self_pickup",
        delivery_address: supabaseOrderPayload.delivery_address || "",
        notes: supabaseOrderPayload.notes || "",
      };
      if (isValidUuid(selectedServiceId)) {
        rawDbPayload.service_id = selectedServiceId.trim();
      }

      // 1. Simpan pelanggan ke tabel 'customers' terlebih dahulu agar dapat UUID asli
      const custName = (supabaseOrderPayload.customer_name || data.get("customer_name") || "").trim();
      const custPhone = (supabaseOrderPayload.customer_phone || data.get("customer_phone") || "").trim();
      let savedCustomerId = isValidUuid(selectedCustomerId) ? selectedCustomerId.trim() : null;

      if (!savedCustomerId && custName) {
        let attemptCust = { name: custName, phone: custPhone || "-" };
        for (let i = 0; i < 5; i++) {
          const { data: insertedCust, error: custErr } = await window.supabaseClient
            .from("customers")
            .insert([attemptCust])
            .select();
          if (!custErr) {
            savedCustomerId = insertedCust?.[0]?.id || null;
            break;
          }
          const missingCol = custErr.message?.match(/Could not find the '([^']+)' column/);
          if (missingCol && missingCol[1] in attemptCust) {
            delete attemptCust[missingCol[1]];
            continue;
          }
          console.error("Supabase customers insert error:", custErr);
          alert("Tabel customers ditolak Supabase: " + custErr.message);
          break;
        }
      }
      if (savedCustomerId) {
        rawDbPayload.customer_id = savedCustomerId;
      }

      // 2. Simpan pesanan ke tabel 'orders' (otomatis buang kolom jika belum ada di skema)
      let attemptPayload = { ...rawDbPayload };
      for (let i = 0; i < 12; i++) {
        const { data: inserted, error: insertErr } = await window.supabaseClient
          .from("orders")
          .insert([attemptPayload])
          .select();
        if (!insertErr) {
          createdServerOrder = inserted?.[0] || null;
          break;
        }
        const missingColMatch = insertErr.message?.match(/Could not find the '([^']+)' column/);
        if (missingColMatch && missingColMatch[1] in attemptPayload) {
          delete attemptPayload[missingColMatch[1]];
          continue;
        }
        throw insertErr;
      }

      // 3. Simpan catatan pembayaran awal ke tabel 'payments'
      if (createdServerOrder?.id && Number(initialPaid) > 0) {
        let attemptPay = {
          order_id: createdServerOrder.id,
          amount: Number(initialPaid),
          payment_method: orderPayMethod || "cash",
          payment_date: new Date().toISOString(),
        };
        for (let i = 0; i < 6; i++) {
          const { error: payErr } = await window.supabaseClient
            .from("payments")
            .insert([attemptPay]);
          if (!payErr) break;
          const missingCol = payErr.message?.match(/Could not find the '([^']+)' column/);
          if (missingCol && missingCol[1] in attemptPay) {
            delete attemptPay[missingCol[1]];
            continue;
          }
          console.error("Supabase payments insert error:", payErr);
          alert("Tabel payments ditolak Supabase: " + payErr.message);
          break;
        }
      }
    } catch (apiErr) {
      console.error("Gagal menyimpan ke Supabase:", apiErr);
      alert("Gagal simpan ke Supabase: " + (apiErr.message || JSON.stringify(apiErr)));
    }

    if (createdServerOrder && createdServerOrder.id) {
      newOrderPayload.id = createdServerOrder.id;
      if (createdServerOrder.order_number) {
        newOrderPayload.order_number = createdServerOrder.order_number;
      }

      // 1. Simpan pelanggan ke tabel 'customers' jika nomor HP belum terdaftar
      const custName = (
        newOrderPayload.customers?.name ||
        newOrderPayload.customer_name ||
        data.get("customer_name") ||
        ""
      ).trim();
      const custPhone = (
        newOrderPayload.customers?.phone ||
        newOrderPayload.customer_phone ||
        data.get("customer_phone") ||
        ""
      ).trim();
      if (custName && custPhone) {
        try {
          const existingCust = await api(`customers?phone=eq.${encodeURIComponent(custPhone)}`);
          if (!Array.isArray(existingCust) || existingCust.length === 0) {
            await api("customers", {
              method: "POST",
              body: JSON.stringify({
                name: custName,
                phone: custPhone,
              }),
            });
          }
        } catch (custErr) {
          console.warn("API POST customers gagal:", custErr);
        }
      }

      // 2. Simpan pembayaran awal (DP/Lunas) ke tabel 'payments'
      if (initialPaid > 0) {
        try {
          await api("payments", {
            method: "POST",
            body: JSON.stringify({
              order_id: createdServerOrder.id,
              amount: initialPaid,
              payment_method: orderPayMethod || "cash",
              payment_date: new Date().toISOString(),
              transaction_type: "income",
              description: `Pembayaran order ${createdServerOrder.order_number || ""} (${custName || "Pelanggan"})`,
            }),
          });
        } catch (payErr) {
          console.warn("API POST initial payment gagal, simpan lokal:", payErr);
        }
      }
    }

    // Pastikan selalu tersimpan ke database lokal (localStorage)
    const localDB = JSON.parse(localStorage.getItem("t-step-lab-data") || "{}");
    if (!Array.isArray(localDB.orders)) {
      localDB.orders = [];
    }
    localDB.orders.unshift(newOrderPayload);
	  if (initialPaid > 0) {
  if (!Array.isArray(localDB.payments)) localDB.payments = [];
  localDB.payments.push({
    order_id: newOrderPayload.id,
    order_number: newOrderPayload.order_number,
    amount: initialPaid,
    payment_method: orderPayMethod,
    created_at: new Date().toISOString(),
  });
}
      localStorage.setItem("t-step-lab-data", JSON.stringify(localDB));

      form.reset();
      shoeItems = [{ service_id: serviceCatalog[0]?.id || "", shoe_type: "canvas", shoe_type_other: "", shoe_brand: "", shoe_size: "" }];
      renderShoeItems();
      updateDeliveryOptions(true);
      showMessage(formMessages.order, "Pesanan berhasil disimpan.", true);
      await loadOrders();
      await refreshWorkspaceData();
	  if (initialPaid > 0 && typeof window.showGeneratedReceipt === "function") {
        window.showGeneratedReceipt({
          orderNumber: newOrderPayload.order_number,
          customerName: newOrderPayload.customer_name || "Pelanggan",
          customerPhone: newOrderPayload.customer_phone || "-",
          items: newOrderPayload.items || [],
          totalAmount: Number(newOrderPayload.total_amount || initialPaid),
          paidAmount: initialPaid,
          paymentMethod: orderPayMethod || "cash",
          paymentDate: new Date().toISOString(),
          pickupMethod: newOrderPayload.pickup_method,
          returnMethod: newOrderPayload.return_method,
        });
      }
  } catch (error) {
    showMessage(formMessages.order, error.message);
  } finally {
    submitButton.disabled = false;
  }
});

const paymentDialog = document.querySelector("#payment-dialog");
const paymentForm = document.querySelector("#payment-form");
const deliveryRequestDialog = document.querySelector("#delivery-request-dialog");

document.querySelector("#close-delivery-request").addEventListener("click", () => deliveryRequestDialog.close());
document.querySelector("#cancel-delivery-request").addEventListener("click", () => deliveryRequestDialog.close());
document.querySelector("#delivery-request-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const submitButton = form.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  showMessage(document.querySelector("#delivery-request-message"), "");
  try {
    await api(`orders/${encodeURIComponent(document.querySelector("#delivery-request-order-id").value)}/delivery-request`, {
      method: "PATCH",
      body: JSON.stringify({
        delivery_address: document.querySelector("#delivery-request-address").value,
      }),
    });
    deliveryRequestDialog.close();
    showMessage(formMessages.ledger, "Pengantaran ditambahkan. Biaya Rp5.000 masuk ke sisa tagihan; pembayaran QRIS wajib lunas sebelum pengantaran.", true);
    await refreshWorkspaceData();
  } catch (error) {
    showMessage(document.querySelector("#delivery-request-message"), error.message);
  } finally {
    submitButton.disabled = false;
  }
});

function openPaymentDialog(order) {
  if (!order) return;

  const totalTarif = Number(order.total_amount || 0);
  const totalTerbayar = typeof paymentsTotal === "function" ? paymentsTotal(order) : 0;
  let remaining = Math.max(totalTarif - totalTerbayar, 0);

  // Jika remaining terbaca 0 tapi status belum lunas, gunakan tarif total pesanan
  if (remaining <= 0 && order.payment_status !== "paid" && order.status_pembayaran !== "paid") {
    remaining = totalTarif;
  }

  // Jika memang sudah benar-benar lunas, beri tahu user dan jangan buka dialog
  if (remaining <= 0) {
    alert("Pesanan ini sudah lunas!");
    return;
  }

  const storePickupBalance = typeof isStorePickupBalanceOrder === "function" ? isStorePickupBalanceOrder(order) : false;
  const amountInput = document.querySelector("#payment-amount");
  const methodSelect = document.querySelector("#payment-method-entry");
  const paymentHelp = document.querySelector("#payment-help");

  document.querySelector("#payment-submit-button").textContent = "Catat pelunasan";
  document.querySelector("#payment-dialog-title").textContent = "Catat pelunasan pesanan";
  document.querySelector("#payment-order-id").value = order.id;

  // Otomatis isi nominal sesuai tarif yang harus dibayar
  amountInput.max = remaining;
  amountInput.value = remaining;
  amountInput.readOnly = Boolean(order.late_delivery);
  methodSelect.disabled = Boolean(order.late_delivery);
  methodSelect.value = order.late_delivery ? "qris" : "cash";
  methodSelect.querySelectorAll("option").forEach((option) => {
    option.hidden = Boolean(order.late_delivery && option.value !== "qris");
  });
  paymentHelp.hidden = !order.late_delivery && !storePickupBalance;
  paymentHelp.textContent = order.late_delivery
    ? `Pembayaran tambahan hanya melalui QRIS. Untuk status Lunas, bayar ${rupiah.format(remaining)} termasuk ongkir.`
    : storePickupBalance
      ? `Pembayaran awal minimal 70% sudah dicatat. Catat sisa ${rupiah.format(remaining)} saat pelanggan mengambil sepatu di toko. Status berubah menjadi Lunas setelah seluruh sisa tagihan dibayar.`
      : "";
  showMessage(document.querySelector("#payment-message"), "");
  paymentDialog.showModal();
}

document.querySelector("#orders-body").addEventListener("click", (event) => {
  const button = event.target.closest("button.pay-button");
  if (button) {
    const order = latestOrders.find((item) => item.id === button.dataset.payId);
    if (order) openPaymentDialog(order);
    return;
  }
  const deliveryButton = event.target.closest("[data-request-delivery-id]");
  if (deliveryButton) {
    document.querySelector("#delivery-request-order-id").value = deliveryButton.dataset.requestDeliveryId;
    document.querySelector("#delivery-request-address").value = "";
    showMessage(document.querySelector("#delivery-request-message"), "");
    deliveryRequestDialog.showModal();
    return;
  }
  const proofButton = event.target.closest("[data-upload-proof-id]");
  if (proofButton) {
    openDeliveryProofDialog(proofButton.dataset.uploadProofId);
    return;
  }
  const deleteButton = event.target.closest("[data-delete-id]");
  if (deleteButton) deleteOrder(deleteButton.dataset.deleteId, deleteButton);
});

async function deleteOrder(orderId, button) {
  const order = latestOrders.find((item) => item.id === orderId);
  if (!order) {
    showMessage(formMessages.ledger, "Pesanan tidak ditemukan. Muat ulang daftar pesanan.");
    return;
  }

  const paymentCount = order.payments?.length || 0;
  const warning = paymentCount
    ? `Pesanan ${order.order_number} memiliki ${paymentCount} catatan pembayaran. Hapus pesanan dan seluruh pembayaran terkait? Tindakan ini tidak dapat dibatalkan.`
    : `Hapus pesanan ${order.order_number}? Tindakan ini tidak dapat dibatalkan.`;
  if (!window.confirm(warning)) return;

  button.disabled = true;
  try {
    try {
      await api(`orders/${encodeURIComponent(orderId)}`, { method: "DELETE" });
    } catch (apiErr) {
      console.warn("API DELETE offline, menghapus dari lokal:", apiErr);
    }

    // Hapus dari localStorage
    const localDB = JSON.parse(localStorage.getItem("t-step-lab-data") || "{}");
    if (Array.isArray(localDB.orders)) {
      localDB.orders = localDB.orders.filter((item) => item.id !== orderId);
      localStorage.setItem("t-step-lab-data", JSON.stringify(localDB));
    }

    showMessage(formMessages.ledger, "Pesanan berhasil dihapus.", true);
    await loadOrders();
    await refreshWorkspaceData();
  } catch (error) {
    showMessage(formMessages.ledger, error.message);
    await loadOrders();
    await refreshWorkspaceData();
  } finally {
    button.disabled = false;
  }
}

document.addEventListener("change", async (event) => {
  const paymentStatus = event.target.closest("[data-payment-status-id]");
  if (paymentStatus) {
    const order = latestOrders.find((item) => item.id === paymentStatus.dataset.paymentStatusId);
    if (!order) return;
    if (paymentStatus.value === "paid" && paymentsTotal(order) < Number(order.total_amount)) {
      paymentStatus.value = "unpaid";
    } else {
      paymentStatus.value = paymentsTotal(order) >= Number(order.total_amount) ? "paid" : "unpaid";
    }
    return;
  }
const latePaySelect = event.target.closest(".late-payment-status");
  if (latePaySelect) {
    const orderId = latePaySelect.getAttribute("data-pay-id") || latePaySelect.dataset.payId;
    const order = latestOrders.find((item) => String(item.id) === String(orderId));
    if (!order) return;

    const isPaid = latePaySelect.value === "paid";
    const totalAmt = Number(order.total_amount || 0);
    const paidSoFar = typeof paymentsTotal === "function" ? paymentsTotal(order) : 0;
    const sisa = Math.max(totalAmt - paidSoFar, 0);
    const method = (Array.isArray(order.payments) && order.payments.length > 0 ? order.payments[order.payments.length - 1].payment_method : "") || order.payment_method || "cash";

    const localDB = JSON.parse(localStorage.getItem("t-step-lab-data") || "{}");
    if (!Array.isArray(localDB.orders)) localDB.orders = [];
    if (!Array.isArray(localDB.payments)) localDB.payments = [];

    let localOrd = localDB.orders.find((lo) => String(lo.id) === String(order.id) || (lo.order_number && lo.order_number === order.order_number));
    if (!localOrd) {
      localOrd = { ...order, payment_method: method, payments: Array.isArray(order.payments) ? [...order.payments] : [] };
      localDB.orders.unshift(localOrd);
    }

    localOrd.payment_status = isPaid ? "paid" : "unpaid";
    localOrd.status_pembayaran = isPaid ? "paid" : "unpaid";

    if (isPaid) {
      if (sisa > 0) {
        const pelunasan = {
          id: "pay-lunas-" + Date.now(),
          order_id: order.id,
          order_number: order.order_number,
          amount: sisa,
          payment_method: method,
          created_at: new Date().toISOString(),
        };
        if (!Array.isArray(localOrd.payments)) localOrd.payments = [];
        localOrd.payments.push(pelunasan);
        localDB.payments.push(pelunasan);
      }
    } else {
      // Jika dikembalikan ke "Belum lunas", hapus catatan pelunasan otomatis & kembalikan ke DP awal
      const matchFn = (p) => String(p.order_id) === String(order.id) || (p.order_number && p.order_number === order.order_number);
      const orderPays = localDB.payments.filter(matchFn);
      if (orderPays.length > 1) {
        // Sisakan pembayaran DP pertama saja
        const firstPay = orderPays[0];
        localDB.payments = localDB.payments.filter((p) => !matchFn(p) || p === firstPay);
        localOrd.payments = [firstPay];
      } else if (orderPays.length === 1 && Number(orderPays[0].amount) >= totalAmt && Number(localOrd.initial_payment) > 0 && Number(localOrd.initial_payment) < totalAmt) {
        orderPays[0].amount = Number(localOrd.initial_payment);
        localOrd.payments = [orderPays[0]];
      }
    }

    localStorage.setItem("t-step-lab-data", JSON.stringify(localDB));

    // Kirim pembaruan langsung ke Supabase jika ID pesanan bukan ID lokal ("ord-...")
    const isServerOrder = order.id && !String(order.id).startsWith("ord-");
    if (isServerOrder) {
      try {
        await api(`orders?id=eq.${encodeURIComponent(order.id)}`, {
          method: "PATCH",
          body: JSON.stringify({
            payment_status: isPaid ? "paid" : "unpaid",
          }),
        });
        if (isPaid && sisa > 0) {
          await api("payments", {
            method: "POST",
            body: JSON.stringify({
              order_id: order.id,
              amount: sisa,
              payment_method: method,
            }),
          });
        }
      } catch (err) {
        console.warn("Gagal sinkron pembayaran ke Supabase:", err);
      }
    }

    await loadOrders();
    await refreshWorkspaceData();
    return;
  }
  const select = event.target.closest(".status-select, [data-status-id]");
  if (!select) return;
  const orderId = select.getAttribute("data-status-id") || select.dataset.statusId;
  if (!orderId) return;

  const selectedOrder = latestOrders.find((order) => String(order.id) === String(orderId));
  if (selectedOrder?.delivery_type === "delivery" && select.value === "delivered") {
    openDeliveryProofDialog(orderId);
    return;
  }
  await updateOrderStatus(orderId, select.value, select);
});

function openDeliveryProofDialog(orderId) {
  document.querySelector("#proof-order-id").value = orderId;
  document.querySelector("#proof-file").value = "";
  showMessage(document.querySelector("#proof-message"), "");
  document.querySelector("#delivery-proof-dialog").showModal();
}

async function updateOrderStatus(orderId, status, select, deliveryProof = null) {
  if (select) select.disabled = true;
  try {
    const payload = { status };
    if (deliveryProof) {
      payload.delivery_proof = deliveryProof;
    }

    // 1. Selalu simpan perubahan status ke localStorage lebih dulu agar tidak pernah mental balik
    const localDB = JSON.parse(localStorage.getItem("t-step-lab-data") || "{}");
    if (!Array.isArray(localDB.orders)) localDB.orders = [];
    const targetOrder = latestOrders.find((item) => String(item.id) === String(orderId));
    let localOrd = localDB.orders.find(
      (lo) => String(lo.id) === String(orderId) || (targetOrder?.order_number && lo.order_number === targetOrder.order_number)
    );
    if (!localOrd && targetOrder) {
      localOrd = { ...targetOrder };
      localDB.orders.unshift(localOrd);
    }
    if (localOrd) {
      localOrd.status = status;
      if (deliveryProof) localOrd.delivery_proof = deliveryProof;
    }
    localStorage.setItem("t-step-lab-data", JSON.stringify(localDB));

    if (targetOrder) {
      targetOrder.status = status;
      if (deliveryProof) targetOrder.delivery_proof = deliveryProof;
    }

    // 2. Sinkronkan ke Supabase (jika ID valid di server, update; jika gagal tidak membatalkan perubahan lokal)
    try {
      await api(`orders?id=eq.${encodeURIComponent(orderId)}`, {
        method: "PATCH",
        headers: {
          Prefer: "return=representation",
        },
        body: JSON.stringify(payload),
      });
    } catch (apiErr) {
      console.warn("PATCH status ke Supabase dilewati/gagal, tersimpan lokal:", apiErr);
    }

    showMessage(formMessages.ledger, "Status pesanan berhasil diperbarui.", true);
    await loadOrders();
    await refreshWorkspaceData();
    return true;
  } catch (error) {
    console.error("Gagal update status pesanan:", error);
    showMessage(formMessages.ledger, error.message || "Gagal memperbarui status.");
    await loadOrders();
    return false;
  } finally {
    if (select) select.disabled = false;
  }
}

function readImageAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(reader.result));
    reader.addEventListener("error", () => reject(new Error("Foto bukti tidak dapat dibaca.")));
    reader.readAsDataURL(file);
  });
}

const proofDialog = document.querySelector("#delivery-proof-dialog");
document.querySelector("#close-proof").addEventListener("click", () => proofDialog.close());
document.querySelector("#cancel-proof").addEventListener("click", () => proofDialog.close());
document.querySelector("#delivery-proof-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const file = document.querySelector("#proof-file").files[0];
  if (!file) {
    showMessage(document.querySelector("#proof-message"), "Pilih foto bukti pengantaran.");
    return;
  }
  if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type) || file.size > 5 * 1024 * 1024) {
    showMessage(document.querySelector("#proof-message"), "Pilih foto JPG, PNG, WEBP, atau GIF maksimal 5 MB.");
    return;
  }
  const submitButton = event.currentTarget.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  showMessage(document.querySelector("#proof-message"), "");
  try {
    const image = await readImageAsDataUrl(file);
    const updated = await updateOrderStatus(
      document.querySelector("#proof-order-id").value,
      "delivered",
      null,
      image,
    );
    if (updated) proofDialog.close();
  } catch (error) {
    showMessage(document.querySelector("#proof-message"), error.message);
  } finally {
    submitButton.disabled = false;
  }
});

function closePaymentDialog() {
  paymentDialog.close();
  document.querySelector("#payment-dialog-title").textContent = "Catat pembayaran";
  document.querySelector("#payment-submit-button").textContent = "Simpan pembayaran";
  document.querySelector("#payment-amount").readOnly = false;
  document.querySelector("#payment-method-entry").disabled = false;
  document.querySelector("#payment-method-entry").querySelectorAll("option").forEach((option) => {
    option.hidden = false;
  });
  document.querySelector("#payment-help").hidden = true;
}

document.querySelector("#close-payment").addEventListener("click", closePaymentDialog);
document.querySelector("#cancel-payment").addEventListener("click", closePaymentDialog);

window.prosesPelunasan = async function(event) {
  if (event) {
    if (typeof event.preventDefault === "function") event.preventDefault();
    if (typeof event.stopPropagation === "function") event.stopPropagation();
  }

  const submitButton = document.querySelector("#payment-submit-button");
  const amountInput = document.querySelector("#payment-amount");
  const amount = Number(amountInput?.value || 0);
  const orderId = document.querySelector("#payment-order-id")?.value;
  const paymentMethod = document.querySelector("#payment-method-entry")?.value || "cash";

  if (!orderId) {
    alert("ID Pesanan tidak ditemukan.");
    return;
  }

  if (!amount || amount <= 0) {
    alert("Jumlah pembayaran harus lebih dari 0.");
    return;
  }

  if (submitButton) submitButton.disabled = true;

  try {
    const paymentPayload = {
      order_id: orderId,
      amount: amount,
      payment_method: paymentMethod,
    };

    // 1. Simpan transaksi pembayaran ke tabel payments di Supabase
    try {
      if (typeof api === "function") {
        await api("payments", {
          method: "POST",
          body: JSON.stringify(paymentPayload),
        });
      }
    } catch (apiErr) {
      console.warn("API payments error, simpan lokal:", apiErr);
    }

    // 2. Simpan ke riwayat pembayaran pesanan di localStorage
    const localDB = JSON.parse(localStorage.getItem("t-step-lab-data") || "{}");
    const chosenMethod = String(paymentMethod || "cash").trim().toLowerCase();
    paymentPayload.payment_method = chosenMethod;
    paymentPayload.method = chosenMethod;

    if (!Array.isArray(localDB.payments)) localDB.payments = [];
    localDB.payments.push({
      ...paymentPayload,
      id: "pay-" + Date.now(),
      created_at: new Date().toISOString(),
    });

    if (!Array.isArray(localDB.orders)) localDB.orders = [];
    let localOrd = localDB.orders.find((lo) => String(lo.id) === String(paymentPayload.order_id));
    const target = latestOrders.find((o) => String(o.id) === String(paymentPayload.order_id));
    const existingNonCash = [localOrd?.payment_method, target?.payment_method]
      .map((v) => String(v || "").toLowerCase())
      .find((v) => v && v !== "cash" && v !== "tunai");

    const finalMethod = (chosenMethod && chosenMethod !== "cash") ? chosenMethod : (existingNonCash || chosenMethod || "cash");

    if (!localOrd) {
      localOrd = {
        id: paymentPayload.order_id,
        order_number: target?.order_number || "",
        payment_method: finalMethod,
        payments: [],
      };
      localDB.orders.unshift(localOrd);
    } else {
      localOrd.payment_method = finalMethod;
    }

    localOrd.payment_status = "paid";
    localOrd.status_pembayaran = "paid";
    if (!Array.isArray(localOrd.payments)) localOrd.payments = [];
    localOrd.payments.push({ ...paymentPayload, payment_method: finalMethod, id: "pay-" + Date.now(), created_at: new Date().toISOString() });
    localStorage.setItem("t-step-lab-data", JSON.stringify(localDB));

    // 3. Tutup dialog modal popup
    const dialog = document.querySelector("#payment-dialog");
    if (dialog && typeof dialog.close === "function") {
      dialog.close();
    } else if (typeof closePaymentDialog === "function") {
      closePaymentDialog();
    }

    // 4. Muat ulang antrean dan data jurnal
    if (typeof loadOrders === "function") await loadOrders();
    if (typeof refreshWorkspaceData === "function") await refreshWorkspaceData();

    if (typeof window.showGeneratedReceipt === "function") {
      window.showGeneratedReceipt({
        orderNumber: target?.order_number || localOrd?.order_number || paymentPayload.order_id,
        customerName: target?.customers?.name || target?.customer_name || localOrd?.customer_name || "Pelanggan",
        customerPhone: target?.customers?.phone || target?.customer_phone || "-",
        items: target?.items || localOrd?.items || [],
        totalAmount: Number(target?.total_amount || localOrd?.total_amount || amount),
        paidAmount: amount,
        paymentMethod: finalMethod,
        paymentDate: new Date().toISOString(),
        pickupMethod: target?.pickup_method || localOrd?.pickup_method,
        returnMethod: target?.return_method || localOrd?.return_method,
      });
    } else {
      alert("Pelunasan berhasil dicatat!");
    }
  } catch (error) {
    console.error("Gagal catat pelunasan:", error);
    alert("Terjadi kendala: " + error.message);
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
};

document.querySelector("#today").textContent = new Date().toLocaleDateString("id-ID", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

function renderNavigation(role) {
  const navigation = document.querySelector("#role-navigation");
  navigation.innerHTML = ROLE_PAGES[role].map((page) =>
    `<a class="nav-link" href="#${page.id}"><span aria-hidden="true">${page.icon}</span>${page.label}</a>`
  ).join("");
}

function updateActiveNavigation() {
  if (!currentRole) return;
  const allowedPages = ROLE_PAGES[currentRole];
  const requestedPage = window.location.hash.slice(1);
  const page = allowedPages.find((item) => item.id === requestedPage) || allowedPages[0];
  if (page.id !== requestedPage) history.replaceState(null, "", `#${page.id}`);
  document.querySelectorAll("[data-page]").forEach((view) => {
    view.classList.toggle("active-page", view.dataset.page === page.id);
  });
  document.querySelectorAll(".nav-link").forEach((link) => {
    link.classList.toggle("active", link.getAttribute("href") === `#${page.id}`);
  });
  document.querySelector("#current-page").textContent = page.label;
}

function showWorkspace(username, role) {
  currentRole = role;
  document.querySelector("#app-shell").classList.toggle("role-admin", role === "admin");
  document.querySelector("#app-shell").classList.toggle("role-owner", role === "owner");
  document.querySelector("#login-screen").hidden = true;
  document.querySelector("#app-shell").hidden = false;
  document.querySelector("#role-badge").textContent = role === "admin" ? "ADMIN" : "OWNER";
  document.querySelector("#role-badge").classList.toggle("admin", role === "admin");
  document.querySelector("#workspace-eyebrow").textContent =
    role === "admin" ? "T-STEP LAB · ORDER CARE" : "T-STEP LAB · BUSINESS OVERVIEW";
  document.querySelector("#workspace-title").textContent =
    role === "admin" ? "Setiap sepatu, terawat dengan teliti." : "Bisnis terpantau, keputusan lebih yakin.";
  document.querySelector("#workspace-subtitle").textContent =
    role === "admin"
      ? "Atur pesanan dan berikan perawatan terbaik di setiap langkah."
      : "Satu ruang untuk melihat performa dan mengelola shoe-care Anda.";
  document.querySelector(".sidebar-footer").innerHTML =
    `<span class="status-dot"></span> Masuk sebagai ${role === "admin" ? "Admin" : "Owner"}`;
  document.querySelector(".sidebar-note strong").innerHTML =
    role === "admin" ? "Operasional rapi,<br>pesanan lancar." : "Pantau bisnis,<br>ambil keputusan.";
  document.querySelector(".sidebar-note p").textContent =
    role === "admin"
      ? "Catat order, atur antrean, dan kelola pembayaran."
      : "Lihat performa, laporan transaksi, dan layanan.";
  renderNavigation(role);
  const allowedPages = ROLE_PAGES[role].map((page) => page.id);
  const requestedPage = window.location.hash.slice(1);
  const page = allowedPages.includes(requestedPage) ? requestedPage : allowedPages[0];
  if (window.location.hash !== `#${page}`) history.replaceState(null, "", `#${page}`);
  updateActiveNavigation();
  loadWorkspaceData();
}

async function loadWorkspaceData() {
  try {
    await Promise.all([refreshWorkspaceData(), loadFormOptions()]);
  } catch (error) {
    showMessage(formMessages.ledger, error.message);
    document.querySelector("#orders-body").innerHTML =
      '<tr><td class="empty-state" colspan="8">Tidak dapat memuat data. Periksa koneksi backend dan Supabase.</td></tr>';
    document.querySelector("#report-body").innerHTML =
      '<tr><td class="empty-state" colspan="9">Laporan tidak dapat dimuat. Periksa koneksi data.</td></tr>';
    document.querySelector("#cashbook-body").innerHTML =
      '<tr><td class="empty-state" colspan="7">Buku kas tidak dapat dimuat. Periksa koneksi data.</td></tr>';
    document.querySelector("#journal-body").innerHTML =
      '<tr><td class="empty-state" colspan="6">Jurnal tidak dapat dimuat. Periksa koneksi data.</td></tr>';
  }
}

async function endSession() {
  let logoutError;
  try {
    await api("logout", { method: "POST" });
  } catch (error) {
    logoutError = error;
  }
  sessionStorage.removeItem("t-step-lab-user");
  sessionStorage.removeItem("t-step-lab-role");
  sessionStorage.removeItem("t-step-api-token");
  currentRole = "";
  document.querySelector("#app-shell").hidden = true;
  document.querySelector("#login-screen").hidden = false;
  document.querySelector("#login-form").reset();
  history.replaceState(null, "", window.location.pathname);
  showMessage(
    document.querySelector("#login-message"),
    logoutError ? `Sesi lokal ditutup, tetapi logout server gagal: ${logoutError.message}` : ""
  );
}

document.querySelector("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const username = document.querySelector("#login-username").value.trim();
  const password = document.querySelector("#login-password").value;
  const submitButton = event.currentTarget.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  showMessage(document.querySelector("#login-message"), "");
  try {
    // const connection = await checkBackendConnection();
    // if (!connection.connected) {
      // throw new Error(connection.message);
    // }
    const account = await api("login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });
    if (typeof account.token !== "string" || !account.token) {
      throw new Error("Backend tidak mengirim token sesi. Periksa konfigurasi server.");
    }
   const currentUsername = account.user?.username || account.username || "admin@TStepLab.com";
      const currentRole = account.user?.role || account.role || "admin";

      sessionStorage.setItem("t-step-api-token", account.token);
      sessionStorage.setItem("t-step-lab-user", currentUsername);
      sessionStorage.setItem("t-step-lab-role", currentRole);
      showWorkspace(currentUsername, currentRole);
  } catch (error) {
    showMessage(document.querySelector("#login-message"), error.message);
  } finally {
    submitButton.disabled = false;
  }
});

document.querySelector("#logout-button").addEventListener("click", () => endSession());
window.addEventListener("hashchange", updateActiveNavigation);

function updateDeliveryOptions(suggestMinimum = true) {
  const pickupMethod = document.querySelector('input[name="pickup_method"]:checked')?.value || "store_dropoff";
  const returnMethod = document.querySelector('input[name="return_method"]:checked')?.value || "self_pickup";
  const isHomePickup = pickupMethod === "home_pickup";
  const isEmployeeDelivery = returnMethod === "employee_delivery";
  const needsAddress = isHomePickup || isEmployeeDelivery;

  // Biarkan opsi 'Setelah selesai dicuci' tetap tampil
  const returnMethodField = document.querySelector("#return-method-field");
  if (returnMethodField) returnMethodField.hidden = false;

  document.querySelector("#delivery-address-field").hidden = !needsAddress;
  document.querySelector("#delivery-address").required = needsAddress;

  const addressLabel = document.querySelector('label[for="delivery-address"]');
  if (addressLabel) {
    if (isHomePickup && isEmployeeDelivery) {
      addressLabel.textContent = "Alamat rumah untuk penjemputan dan pengantaran";
    } else if (isHomePickup) {
      addressLabel.textContent = "Alamat rumah untuk penjemputan";
    } else {
      addressLabel.textContent = "Alamat pengantaran";
    }
  }

  updateOrderPricePreview(suggestMinimum);
}

document.querySelectorAll('input[name="pickup_method"], input[name="return_method"]').forEach((input) => {
  input.addEventListener("change", () => {
    if (!input.checked) return;
    updateDeliveryOptions();
  });
});

document.querySelector("#initial-payment").addEventListener("input", () => updateOrderPricePreview());
document.querySelector("#add-shoe-item").addEventListener("click", () => {
  if (shoeItems.length >= 50) return;
  shoeItems.push({ service_id: "", shoe_type: "canvas", shoe_type_other: "", shoe_brand: "", shoe_size: "" });
  renderShoeItems();
  updateOrderPricePreview(true);
});
document.querySelector("#shoe-items-list").addEventListener("input", (event) => {
  const field = event.target.closest("[data-shoe-field]");
  if (!field) return;
  const card = field.closest("[data-shoe-item]");
  const index = Number(card.dataset.shoeItem);
  shoeItems[index][field.dataset.shoeField] = field.value;
  updateOrderPricePreview();
});
document.querySelector("#shoe-items-list").addEventListener("change", (event) => {
  const field = event.target.closest("[data-shoe-field]");
  if (field) {
    const card = field.closest("[data-shoe-item]");
    const index = Number(card.dataset.shoeItem);
    shoeItems[index][field.dataset.shoeField] = field.value;
    if (field.dataset.shoeField === "shoe_type") {
      const customTypeInput = card.querySelector('[data-shoe-field="shoe_type_other"]');
      const isOther = field.value === "other";
      card.querySelector(".shoe-item-other-field").hidden = !isOther;
      customTypeInput.required = isOther;
      if (!isOther) {
        customTypeInput.value = "";
        shoeItems[index].shoe_type_other = "";
      }
    }
    updateOrderPricePreview(field.dataset.shoeField === "service_id" || field.dataset.shoeField === "shoe_type");
  }
});
document.querySelector("#shoe-items-list").addEventListener("click", (event) => {
  const removeButton = event.target.closest("[data-remove-shoe]");
  if (removeButton) {
    shoeItems.splice(Number(removeButton.dataset.removeShoe), 1);
    renderShoeItems();
    updateOrderPricePreview(true);
  }
});

document.querySelector("#service-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  showMessage(document.querySelector("#service-message"), "");
  try {
    await api("services", {
      method: "POST",
      body: JSON.stringify({
        name: data.get("name"),
        price: Number(data.get("price")),
        price_by_shoe_type: defaultPriceMap(Number(data.get("price"))),
        estimated_days: Number(data.get("estimated_days")),
      }),
    });
    form.reset();
    showMessage(document.querySelector("#service-message"), "Layanan berhasil ditambahkan.", true);
    await loadFormOptions();
  } catch (error) {
    showMessage(document.querySelector("#service-message"), error.message);
  } finally {
    button.disabled = false;
  }
});

document.querySelector("#services-body").addEventListener("click", (event) => {
  const button = event.target.closest("[data-edit-prices]");
  if (button) openPricingDialog(button.dataset.editPrices);
});

const pricingDialog = document.querySelector("#pricing-dialog");
document.querySelector("#close-pricing").addEventListener("click", () => pricingDialog.close());
document.querySelector("#cancel-pricing").addEventListener("click", () => pricingDialog.close());
document.querySelector("#pricing-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const submitButton = form.querySelector('button[type="submit"]');
  const formData = new FormData(form);
  const prices = Object.fromEntries(SHOE_TYPES.map(({ id }) => [id, Number(formData.get(id))]));
  submitButton.disabled = true;
  showMessage(document.querySelector("#pricing-message"), "");
  try {
    const service = await api(`services/${encodeURIComponent(document.querySelector("#pricing-service-id").value)}/prices`, {
      method: "PATCH",
      body: JSON.stringify({ price_by_shoe_type: prices }),
    });
    pricingDialog.close();
    showMessage(document.querySelector("#service-message"), `Tarif ${service.name} berhasil diperbarui.`, true);
    await loadFormOptions();
  } catch (error) {
    showMessage(document.querySelector("#pricing-message"), error.message);
  } finally {
    submitButton.disabled = false;
  }
});

document.querySelector("#expense-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const submitButton = form.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  showMessage(formMessages.expense, "");
  try {
    const expensePayload = {
      description: data.get("description"),
      category: data.get("category"),
      amount: Number(data.get("amount")),
      payment_method: data.get("payment_method"),
    };

    try {
      await api("expenses", {
        method: "POST",
        body: JSON.stringify(expensePayload),
      });
    } catch (e1) {
      try {
        await api("cashbook", {
          method: "POST",
          body: JSON.stringify({
            ...expensePayload,
            entry_type: "expense",
            type: "expense",
          }),
        });
      } catch (e2) {
        console.warn("API expense gagal, simpan ke penyimpanan lokal:", e2);
      }
    }

    const localDB = JSON.parse(localStorage.getItem("t-step-lab-data") || "{}");
    if (!Array.isArray(localDB.expenses)) localDB.expenses = [];
    localDB.expenses.push({
      id: "EXP-" + Date.now(),
      ...expensePayload,
      entry_type: "expense",
      created_at: new Date().toISOString(),
    });
    localStorage.setItem("t-step-lab-data", JSON.stringify(localDB));

    form.reset();
    showMessage(formMessages.expense, "Pengeluaran berhasil dicatat di buku kas.", true);
    if (typeof refreshWorkspaceData === "function") await refreshWorkspaceData();
    if (typeof loadDashboard === "function") await loadDashboard();
  } catch (error) {
    showMessage(formMessages.expense, error.message);
  } finally {
    submitButton.disabled = false;
  }
});

const existingUsername = sessionStorage.getItem("t-step-lab-user");
sessionStorage.removeItem("t-step-lab-user");
sessionStorage.removeItem("t-step-lab-role");
sessionStorage.removeItem("t-step-api-token");
if (existingUsername || window.location.hash) {
  history.replaceState(null, "", window.location.pathname);
}
setConnectionStatus(false);
checkBackendConnection();
// Auto-refresh data antrean & dashboard setiap 7 detik secara senyap di latar belakang
setInterval(async () => {
  // Hanya fetch data baru jika halaman sedang aktif/terbuka di tab browser
  if (!document.hidden) {
    try {
      if (typeof loadDashboard === "function" && document.querySelector("#cash-in")) {
        await loadDashboard();
      } else if (typeof loadOrders === "function") {
        await loadOrders();
      }
    } catch (err) {
      console.warn("Background auto-update paused:", err);
    }
  }
}, 7000); // 7000 ms = 7 detik

// ============================================================
// GENERATOR GAMBAR STRUK PEMBAYARAN (ADMIN) & GALERI (OWNER)
// ============================================================
function generateReceiptImageDataUrl(receipt) {
  const items = Array.isArray(receipt.items) ? receipt.items : [];
  const canvas = document.createElement("canvas");
  const width = 440;
  const height = 430 + Math.max(items.length, 1) * 34;
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d");
  // Latar belakang putih bersih ala struk modern
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

  // Header biru navy T-Step Lab
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, width, 96);

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 22px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("T-STEP LAB", width / 2, 42);

  ctx.fillStyle = "#cbd5e1";
  ctx.font = "13px sans-serif";
  ctx.fillText("Bukti Pembayaran Resmi Laundry Sepatu", width / 2, 68);

  // Info Transaksi
  ctx.textAlign = "left";
  ctx.fillStyle = "#334155";
  ctx.font = "13px sans-serif";
  let y = 126;

  const fmtRp = (n) => `Rp ${Number(n || 0).toLocaleString("id-ID")}`;
  const payLabel = String(receipt.paymentMethod || "").toLowerCase().includes("qris") ? "QRIS" : "Tunai";
  const dateStr = new Date(receipt.paymentDate || Date.now()).toLocaleString("id-ID", {
    day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  });

  const rows = [
    ["No. Order", receipt.orderNumber || "-"],
    ["Tanggal", dateStr],
    ["Pelanggan", `${receipt.customerName || "Pelanggan"} (${receipt.customerPhone || "-"})`],
    ["Metode Bayar", payLabel],
  ];

  rows.forEach(([label, val]) => {
    ctx.fillStyle = "#64748b";
    ctx.fillText(label, 28, y);
    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 13px sans-serif";
    ctx.textAlign = "right";
    ctx.fillText(String(val), width - 28, y);
    ctx.textAlign = "left";
    ctx.font = "13px sans-serif";
    y += 24;
  });

  // Garis putus-putus
  y += 6;
  ctx.strokeStyle = "#cbd5e1";
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(28, y);
  ctx.lineTo(width - 28, y);
  ctx.stroke();
  ctx.setLineDash([]);
  y += 24;

  // Rincian Sepatu
  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 13px sans-serif";
  ctx.fillText("Rincian Layanan:", 28, y);
  y += 22;

  ctx.font = "13px sans-serif";
  if (items.length === 0) {
    ctx.fillStyle = "#475569";
    ctx.fillText("Layanan Laundry Sepatu", 28, y);
    ctx.textAlign = "right";
    ctx.fillText(fmtRp(receipt.totalAmount), width - 28, y);
    ctx.textAlign = "left";
    y += 26;
  } else {
    items.forEach((it, idx) => {
      const svcName = it.service_name || it.serviceName || `Pasang #${idx + 1}`;
      const brand = it.shoe_brand ? ` (${it.shoe_brand})` : "";
      ctx.fillStyle = "#334155";
      ctx.fillText(`${idx + 1}. ${svcName}${brand}`, 28, y);
      ctx.textAlign = "right";
      ctx.fillText(fmtRp(it.price || 0), width - 28, y);
      ctx.textAlign = "left";
      y += 24;
    });
  }

  // Garis pemisah total
  y += 6;
  ctx.strokeStyle = "#cbd5e1";
  ctx.beginPath();
  ctx.moveTo(28, y);
  ctx.lineTo(width - 28, y);
  ctx.stroke();
  y += 26;

  // Total & Dibayar
  ctx.fillStyle = "#475569";
  ctx.font = "13px sans-serif";
  ctx.fillText("Total Tagihan", 28, y);
  ctx.textAlign = "right";
  ctx.fillText(fmtRp(receipt.totalAmount), width - 28, y);
  ctx.textAlign = "left";
  y += 26;

  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 16px sans-serif";
  ctx.fillText("Nominal Dibayar", 28, y);
  ctx.textAlign = "right";
  ctx.fillStyle = "#16a34a";
  ctx.fillText(fmtRp(receipt.paidAmount), width - 28, y);
  ctx.textAlign = "left";
  y += 34;

  // Badge Status Lunas / Sebagian
  const isPaidOff = Number(receipt.paidAmount) >= Number(receipt.totalAmount) && Number(receipt.totalAmount) > 0;
  ctx.fillStyle = isPaidOff ? "#dcfce7" : "#fef3c7";
  ctx.fillRect(28, y - 16, width - 56, 32);
  ctx.fillStyle = isPaidOff ? "#15803d" : "#b45309";
  ctx.font = "bold 13px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(
    isPaidOff ? "STATUS: LUNAS" : `STATUS: DIBAYAR SEBAGIAN (Sisa ${fmtRp(receipt.totalAmount - receipt.paidAmount)})`,
    width / 2,
    y + 4
  );

  // Footer Struk
  ctx.fillStyle = "#94a3b8";
  ctx.font = "11px sans-serif";
  ctx.fillText("Terima kasih telah mempercayakan sepatu Anda di T-Step Lab", width / 2, height - 22);

  return canvas.toDataURL("image/png");
}

window.showGeneratedReceipt = function (receiptData, readOnlyOwner = false) {
  const dataUrl = generateReceiptImageDataUrl(receiptData);
  const dialog = document.querySelector("#receipt-dialog");
  const img = document.querySelector("#receipt-preview-img");
  const dlBtn = document.querySelector("#download-receipt-btn");
  const title = document.querySelector("#receipt-dialog-title");
  const eyebrow = document.querySelector("#receipt-dialog-eyebrow");

  if (!dialog || !img) return;
  img.src = dataUrl;
  if (eyebrow) eyebrow.textContent = readOnlyOwner ? "BUKTI PEMBAYARAN (OWNER VIEW)" : "STRUK PEMBAYARAN ADMIN";
  if (title) title.textContent = receiptData.orderNumber || "Struk Pembayaran";

  if (dlBtn) {
    dlBtn.hidden = Boolean(readOnlyOwner);
    dlBtn.href = dataUrl;
    dlBtn.download = `Struk-${receiptData.orderNumber || Date.now()}.png`;
  }
  if (typeof dialog.showModal === "function") dialog.showModal();
};

window.renderOwnerReceiptGallery = function () {
  const section = document.querySelector("#receipt-gallery-section");
  const grid = document.querySelector("#owner-receipt-gallery");
  if (!section || !grid) return;

  const isOwnerReceiptTab = currentRole === "owner" && window.location.hash === "#receipts";
  section.hidden = !isOwnerReceiptTab;
  if (!isOwnerReceiptTab) return;

  const paidOrders = (Array.isArray(latestOrders) ? latestOrders : []).filter((ord) => {
    const paid = typeof paymentsTotal === "function" ? paymentsTotal(ord) : Number(ord.paid_amount || 0);
    return paid > 0;
  });

  if (paidOrders.length === 0) {
    grid.innerHTML = '<p class="empty-state">Belum ada bukti struk pembayaran yang tercatat.</p>';
    return;
  }

  grid.innerHTML = paidOrders
    .map((ord) => {
      const paid = typeof paymentsTotal === "function" ? paymentsTotal(ord) : Number(ord.paid_amount || 0);
      const lastPay = Array.isArray(ord.payments) && ord.payments.length > 0 ? ord.payments[ord.payments.length - 1] : null;
      const imgUrl = generateReceiptImageDataUrl({
        orderNumber: ord.order_number,
        customerName: ord.customers?.name || ord.customer_name || "Pelanggan",
        customerPhone: ord.customers?.phone || ord.customer_phone || "-",
        items: ord.items || [],
        totalAmount: Number(ord.total_amount || paid),
        paidAmount: paid,
        paymentMethod: lastPay?.payment_method || ord.payment_method || "cash",
        paymentDate: lastPay?.payment_date || ord.created_at,
      });
      return `
        <div style="background:#fff; border:1px solid #e2e8f0; border-radius:12px; padding:10px; text-align:center;">
          <img src="${imgUrl}" alt="Struk ${ord.order_number}" style="width:100%; height:auto; border-radius:8px; cursor:pointer;" onclick="this.requestFullscreen && this.requestFullscreen()" />
        </div>
      `;
    })
    .join("");
};

document.querySelector("#close-receipt-dialog")?.addEventListener("click", () => {
  document.querySelector("#receipt-dialog")?.close();
});
document.querySelector("#close-receipt-btn")?.addEventListener("click", () => {
  document.querySelector("#receipt-dialog")?.close();
});
window.addEventListener("hashchange", () => {
  if (typeof window.renderOwnerReceiptGallery === "function") window.renderOwnerReceiptGallery();
});
