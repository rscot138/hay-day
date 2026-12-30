"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

export function SubscriptionActions({
  hasPro,
  subscriptionStatus
}: {
  hasPro: boolean;
  subscriptionStatus: string | null;
}) {
  const [pending, setPending] = useState<"checkout" | "portal" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function openCheckout(interval: "monthly" | "annual") {
    setPending("checkout");
    setError(null);
    try {
      const response = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ interval })
      });
      const data = (await response.json()) as { url?: string; error?: string };
      if (!response.ok || !data.url) {
        throw new Error(data.error || "Unable to start Stripe Checkout.");
      }
      window.location.assign(data.url);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to start checkout.");
      setPending(null);
    }
  }

  async function openPortal() {
    setPending("portal");
    setError(null);
    try {
      const response = await fetch("/api/billing/portal", { method: "POST" });
      const data = (await response.json()) as { url?: string; error?: string };
      if (!response.ok || !data.url) {
        throw new Error(data.error || "Unable to open the billing portal.");
      }
      window.location.assign(data.url);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to open billing.");
      setPending(null);
    }
  }

  const shouldManage =
    hasPro ||
    subscriptionStatus === "past_due" ||
    (subscriptionStatus === "canceled" && hasPro);

  return (
    <div className="space-y-3">
      {error ? (
        <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      {shouldManage ? (
        <Button type="button" onClick={openPortal} disabled={pending !== null}>
          {pending === "portal" ? "Opening portal..." : "Manage Subscription"}
        </Button>
      ) : (
        <div className="flex flex-wrap gap-3">
          <Button type="button" onClick={() => openCheckout("monthly")} disabled={pending !== null}>
            {pending === "checkout" ? "Opening checkout..." : "Upgrade Monthly"}
          </Button>
          <Button type="button" variant="outline" onClick={() => openCheckout("annual")} disabled={pending !== null}>
            {pending === "checkout" ? "Opening checkout..." : "Upgrade Annual"}
          </Button>
        </div>
      )}
    </div>
  );
}
