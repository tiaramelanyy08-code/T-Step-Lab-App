const CONFIG = {
  SUPABASE_URL: "https://lxxeaitztvaocxtfvtzf.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_cvgW9o54i2AQr5y9iqXfGg_UFrGXPSg",
};

// Inisialisasi Supabase client langsung di browser
if (typeof supabase !== "undefined") {
  window.supabaseClient = supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY);
}

window.TSTEP_API_BASE_URL = "";
window.TSTEP_SUPABASE_ANON_KEY = CONFIG.SUPABASE_ANON_KEY;