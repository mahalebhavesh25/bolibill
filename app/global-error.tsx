"use client";

import React, { useEffect } from "react";

interface GlobalErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function GlobalError({ error, reset }: GlobalErrorProps) {
  useEffect(() => {
    console.error("[BoliBill] Critical global error:", error.digest || error.name);
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "1rem",
          backgroundColor: "#F8FAFC",
          color: "#0F172A",
          fontFamily: "system-ui, -apple-system, sans-serif",
        }}
      >
        <main
          role="alert"
          style={{
            width: "100%",
            maxWidth: "420px",
            backgroundColor: "#FFFFFF",
            border: "1px solid #E2E8F0",
            borderRadius: "24px",
            padding: "24px",
            textAlign: "center",
            boxShadow: "0 12px 24px -8px rgba(15, 23, 42, 0.12)",
          }}
        >
          <p
            style={{
              fontSize: "11px",
              fontWeight: 800,
              letterSpacing: "0.06em",
              textTransform: "uppercase",
              color: "#B91C1C",
              margin: "0 0 8px",
            }}
          >
            BoliBill Recovery
          </p>
          <h1
            style={{
              fontSize: "18px",
              fontWeight: 800,
              margin: "0 0 8px",
            }}
          >
            Application interrupted
          </h1>
          <p
            style={{
              fontSize: "13px",
              lineHeight: 1.5,
              color: "#475569",
              margin: "0 0 20px",
            }}
          >
            An unexpected error occurred while rendering BoliBill. Your saved
            bills remain intact.
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              minHeight: "48px",
              width: "100%",
              borderRadius: "12px",
              border: "none",
              backgroundColor: "#047857",
              color: "#FFFFFF",
              fontSize: "14px",
              fontWeight: 800,
              cursor: "pointer",
            }}
          >
            Reload BoliBill
          </button>
        </main>
      </body>
    </html>
  );
}
