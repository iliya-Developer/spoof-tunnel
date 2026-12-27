"use client";
import React, { createContext, useContext, useEffect, useState } from "react";

export type Lang = "en" | "fa";
export type Theme = "dark" | "light";

const DICT: Record<Lang, Record<string, string>> = {
  en: {
    brand: "Spoof Tunnel",
    nav_overview: "Overview",
    nav_tunnels: "Tunnels",
    nav_tester: "Tester",
    nav_logs: "Logs",
    nav_settings: "Settings",
    nav_more: "More",
    sign_out: "Sign out",
    sign_in: "Sign in",
    signing_in: "Signing in...",
    login_sub: "Sign in to manage your bidirectional IP-spoofing tunnels.",
    username: "Username",
    password: "Password",
    overview_title: "Overview",
    overview_sub: "Live tunnel status, throughput telemetry, and host diagnostics.",
    standby: "Standby",
    active_badge: "Active",
    host_label: "Host",
    xdp_label: "XDP / eBPF",
    xdp_ready: "Kernel BTF Ready",
    xdp_raw: "Raw Socket Mode",
    xdp_ready_sub: "Zero-copy ringbuf available",
    xdp_raw_sub: "Standard AF_INET raw",
    live_uplink: "Live Uplink",
    live_downlink: "Live Downlink",
    total_word: "total",
    errors_word: "errors",
    hostname_label: "Hostname",
    os_arch_label: "OS / Arch",
    cpu_cores_label: "CPU Cores",
    go_runtime_label: "Go Runtime",
    xdp_btf_label: "XDP Kernel BTF",
    available_word: "Available",
    unavailable_word: "Unavailable",
    waiting_telemetry: "Waiting for telemetry samples.",
    total_tunnels: "Total tunnels",
    running: "Running",
    stopped: "Stopped",
    total_uplink: "Total uplink",
    total_downlink: "Total downlink",
    panel_memory: "Panel memory",
    live_throughput: "Live tunnel throughput",
    rolling_window: "30-sample rolling window",
    tunnel_instances: "Tunnel instances",
    manage_all: "Manage all",
    no_tunnels: "No tunnel instances configured yet.",
    create_tunnel: "Create tunnel",
    system_info: "Host & runtime",
    tunnels_title: "Tunnels",
    tunnels_sub: "Create, configure, and control local and remote spoofed relay instances.",
    new_tunnel: "New tunnel",
    tester_title: "Spoof tester",
    tester_sub: "Discover which spoofed source IPs pass your network path before launching a tunnel.",
    logs_title: "Live logs",
    logs_sub: "Real-time stdout/stderr stream from running tunnel instances.",
    settings_title: "Settings",
    settings_sub: "Panel security, interface preferences, and runtime capabilities.",
    save: "Save",
    cancel: "Cancel",
    delete: "Delete",
    start: "Start",
    stop: "Stop",
    restart: "Restart",
    config: "Config",
    close: "Close",
    copy: "Copy",
    copied: "Copied",
  },
  fa: {
    brand: "Spoof Tunnel",
    nav_overview: "نمای کلی",
    nav_tunnels: "تانل‌ها",
    nav_tester: "تستر IP",
    nav_logs: "لاگ‌ها",
    nav_settings: "تنظیمات",
    nav_more: "بیشتر",
    sign_out: "خروج",
    sign_in: "ورود به پنل",
    signing_in: "در حال ورود...",
    login_sub: "برای مدیریت تانل‌های دوطرفه IP-Spoofing وارد شوید.",
    username: "نام کاربری",
    password: "رمز عبور",
    overview_title: "نمای کلی",
    overview_sub: "وضعیت زنده تانل‌ها، نمودار ترافیک و مشخصات سرور.",
    standby: "آماده‌باش",
    active_badge: "فعال",
    host_label: "میزبان",
    xdp_label: "شتاب‌دهنده XDP",
    xdp_ready: "هسته BTF آماده",
    xdp_raw: "حالت سوکت خام",
    xdp_ready_sub: "بافر حلقوی Zero-copy فعال",
    xdp_raw_sub: "سوکت استاندارد AF_INET",
    live_uplink: "آپلود لحظه‌ای",
    live_downlink: "دانلود لحظه‌ای",
    total_word: "مجموع",
    errors_word: "خطا",
    hostname_label: "نام میزبان",
    os_arch_label: "سیستم / معماری",
    cpu_cores_label: "هسته پردازنده",
    go_runtime_label: "نسخه Go",
    xdp_btf_label: "پشتیبانی XDP BTF",
    available_word: "در دسترس",
    unavailable_word: "غیرفعال",
    waiting_telemetry: "در انتظار دریافت داده‌های ترافیک...",
    total_tunnels: "کل تانل‌ها",
    running: "فعال",
    stopped: "متوقف",
    total_uplink: "آپلود کل",
    total_downlink: "دانلود کل",
    panel_memory: "حافظه پنل",
    live_throughput: "نمودار زنده ترافیک تانل‌ها",
    rolling_window: "بازه ۳۰ نمونه اخیر",
    tunnel_instances: "لیست تانل‌ها",
    manage_all: "مدیریت همه",
    no_tunnels: "هنوز هیچ تانلی ساخته نشده است.",
    create_tunnel: "ساخت تانل",
    system_info: "مشخصات سرور و هسته",
    tunnels_title: "مدیریت تانل‌ها",
    tunnels_sub: "ساخت، پیکربندی و کنترل تانل‌های Local و Remote.",
    new_tunnel: "تانل جدید",
    tester_title: "تستر Spoof IP",
    tester_sub: "پیدا کردن IPهای مجاز برای اسپوف بین دو سرور پیش از راه‌اندازی تانل.",
    logs_title: "لاگ‌های زنده",
    logs_sub: "مشاهده لحظه‌ای خروجی و خطاهای تانل‌های در حال اجرا.",
    settings_title: "تنظیمات",
    settings_sub: "امنیت پنل، زبان و تم رابط کاربری و وضعیت XDP.",
    save: "ذخیره",
    cancel: "انصراف",
    delete: "حذف",
    start: "شروع",
    stop: "توقف",
    restart: "ری‌استارت",
    config: "تنظیمات",
    close: "بستن",
    copy: "کپی",
    copied: "کپی شد",
  },
};

interface UIContextValue {
  lang: Lang;
  setLang: (l: Lang) => void;
  theme: Theme;
  setTheme: (t: Theme) => void;
  t: (key: string) => string;
  toast: (msg: string) => void;
}

const UIContext = createContext<UIContextValue>({
  lang: "en",
  setLang: () => {},
  theme: "dark",
  setTheme: () => {},
  t: (k) => k,
  toast: () => {},
});

export function UIProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>("en");
  const [theme, setThemeState] = useState<Theme>("dark");
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  useEffect(() => {
    const savedLang = (localStorage.getItem("spoof_lang") as Lang) || "en";
    const savedTheme = (localStorage.getItem("spoof_theme") as Theme) || "dark";
    setLangState(savedLang === "fa" ? "fa" : "en");
    setThemeState(savedTheme === "light" ? "light" : "dark");
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "fa" ? "rtl" : "ltr";
    localStorage.setItem("spoof_lang", lang);
  }, [lang]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("spoof_theme", theme);
  }, [theme]);

  const setLang = (l: Lang) => setLangState(l);
  const setTheme = (th: Theme) => setThemeState(th);
  const t = (key: string) => DICT[lang][key] || DICT.en[key] || key;

  const toast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? null : cur));
    }, 3200);
  };

  return (
    <UIContext.Provider value={{ lang, setLang, theme, setTheme, t, toast }}>
      {children}
      {toastMsg && (
        <div className="toast" role="status" aria-live="polite">
          {toastMsg}
        </div>
      )}
    </UIContext.Provider>
  );
}

export function useUI() {
  return useContext(UIContext);
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let v = bytes;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 10 || i === 0 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`;
}

export function formatRate(bps: number): string {
  if (!bps || bps <= 0) return "0 B/s";
  return `${formatBytes(bps)}/s`;
}

export function formatUptime(seconds: number): string {
  if (!seconds || seconds <= 0) return "-";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}
