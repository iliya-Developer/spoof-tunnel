"use client";
import { useEffect } from "react";
import { getBasePath, getLoginUrl } from "@/lib/basepath";

export default function Home() {
  useEffect(() => {
    const base = getBasePath();
    const token = localStorage.getItem("token");
    if (token) {
      window.location.href = base + "/dashboard/";
    } else {
      window.location.href = getLoginUrl();
    }
  }, []);

  return (
    <div className="login-shell">
      <div className="panel-meta">Loading...</div>
    </div>
  );
}
