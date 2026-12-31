"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2, RefreshCw, Sprout } from "lucide-react";
import { Button } from "@/components/ui/button";
import { rankFieldDecisions } from "@/app/lib/field-priority";
import type { SavedField } from "@/app/lib/field-management";
import type { HayDecision, WeatherSummary } from "@/app/types/hay";

type FieldForecast = {
  field: SavedField;
  status: "loading" | "ready" | "error";
  requestId?: number;
  decision?: HayDecision;
  weather?: WeatherSummary;
  error?: string;
};

export default function FieldOverview({ hasPro }: { hasPro: boolean }) {
  const [forecasts, setForecasts] = useState<FieldForecast[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestSequence = useRef(new Map<string, number>());

  const requestForecast = useCallback(async (field: SavedField): Promise<FieldForecast> => {
    const requestId = (requestSequence.current.get(field.id) ?? 0) + 1;
    requestSequence.current.set(field.id, requestId);
    try {
      const response = await fetch(`/api/fields/${field.id}/forecast`, {
        cache: "no-store"
      });
      const body = (await response.json()) as {
        decision?: HayDecision;
        weather?: WeatherSummary;
        error?: string;
      };
      if (!response.ok || !body.decision || !body.weather) {
        throw new Error(body.error || "Forecast is unavailable. Recheck this field.");
      }
      return {
        field,
        status: "ready",
        decision: body.decision,
        weather: body.weather,
        requestId
      };
    } catch (forecastError) {
      return {
        field,
        status: "error",
        requestId,
        error:
          forecastError instanceof Error
            ? forecastError.message
            : "Forecast is unavailable. Recheck this field."
      };
    }
  }, []);

  const loadFields = useCallback(async () => {
    try {
      const response = await fetch("/api/fields", { cache: "no-store" });
      const body = (await response.json()) as {
        fields?: SavedField[];
        error?: string;
      };
      if (!response.ok || !body.fields) {
        throw new Error(body.error || "Unable to load saved fields.");
      }
      const activeFields = body.fields.filter(
        (field) => !field.archivedAt && !field.isLocked
      );
      setForecasts(
        activeFields.map((field) => ({ field, status: "loading" }))
      );
      const results = await Promise.all(activeFields.map(requestForecast));
      setForecasts((current) => {
        const latestResults = new Map(
          results
            .filter(
              (result) =>
                requestSequence.current.get(result.field.id) === result.requestId
            )
            .map((result) => [result.field.id, result])
        );
        return activeFields.map(
          (field) =>
            latestResults.get(field.id) ??
            current.find((item) => item.field.id === field.id) ?? {
              field,
              status: "loading"
            }
        );
      });
    } catch (loadError) {
      setError(
        loadError instanceof Error ? loadError.message : "Unable to load saved fields."
      );
      setForecasts([]);
    } finally {
      setLoading(false);
    }
  }, [requestForecast]);

  useEffect(() => {
    if (!hasPro) return;
    const timer = window.setTimeout(() => void loadFields(), 0);
    return () => window.clearTimeout(timer);
  }, [hasPro, loadFields]);

  async function recheck(field: SavedField) {
    setForecasts((current) =>
      current.map((item) =>
        item.field.id === field.id
          ? { field, status: "loading" }
          : item
      )
    );
    const result = await requestForecast(field);
    setForecasts((current) =>
      current.map((item) =>
        item.field.id === field.id &&
        requestSequence.current.get(field.id) === result.requestId
          ? result
          : item
      )
    );
  }

  if (!hasPro) {
    return (
      <div className="rounded-2xl border bg-card p-6">
        <p className="font-semibold">Multi-field overview is a Pro feature.</p>
        <Link href="/account" className="mt-2 inline-block text-sm font-semibold text-primary underline">
          View plans
        </Link>
      </div>
    );
  }

  const ordered = rankFieldDecisions(
    forecasts
      .filter(
        (item): item is FieldForecast & { decision: HayDecision } =>
          item.status === "ready" && Boolean(item.decision)
      )
      .map((item) => ({
        ...item,
        id: item.field.id,
        name: item.field.name
      }))
  );
  const readyIds = new Set(ordered.map((item) => item.field.id));
  const remaining = forecasts
    .filter((item) => !readyIds.has(item.field.id))
    .sort((left, right) => left.field.name.localeCompare(right.field.name));
  const cards = [...ordered, ...remaining];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-bold uppercase tracking-widest text-primary">Pro</p>
          <h1 className="text-2xl font-black tracking-tight sm:text-3xl">Field overview</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Independent forecasts ranked by current recommendation, window confidence, and rain evidence.
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setLoading(true);
              setError("");
              void loadFields();
            }}
            disabled={loading}
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            Refresh all
          </Button>
          <Link href="/decision" className="inline-flex items-center rounded-md border px-3 py-2 text-sm font-semibold">
            Manage fields
          </Link>
        </div>
      </div>

      {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
      {!loading && !error && cards.length === 0 ? (
        <div className="rounded-2xl border bg-card p-6 text-sm text-muted-foreground">
          No active saved fields yet. Save a field from the forecast page to compare it here.
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        {cards.map((item) => (
          <article key={item.field.id} className="rounded-2xl border bg-card p-5 shadow-card">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <Sprout className="h-5 w-5 text-primary" />
                <div>
                  <h2 className="font-bold">{item.field.name || "Unnamed field"}</h2>
                  <p className="text-xs capitalize text-muted-foreground">
                    {item.field.cropType} · {item.field.harvestMethod.replace("_", " ")}
                  </p>
                </div>
              </div>
              {item.status === "loading" ? (
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Loading forecast" />
              ) : null}
            </div>

            {item.status === "loading" ? (
              <p className="mt-5 text-sm text-muted-foreground">Checking weather for this field...</p>
            ) : item.status === "error" ? (
              <div className="mt-4 rounded-xl bg-destructive/5 p-3">
                <p className="flex items-center gap-2 text-sm text-destructive">
                  <AlertTriangle className="h-4 w-4" /> {item.error}
                </p>
                <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => void recheck(item.field)}>
                  Recheck
                </Button>
              </div>
            ) : item.decision && item.weather ? (
              <>
                <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-lg font-black">{item.decision.recommendation}</p>
                  <p className="text-sm font-semibold">Score {item.decision.score}</p>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {item.decision.bestWindow.exists
                    ? `${item.decision.bestWindow.dayLabel}: ${item.decision.bestWindow.startLabel}–${item.decision.bestWindow.endLabel} · ${item.decision.bestWindow.confidence} confidence`
                    : "No suitable upcoming window identified"}
                </p>
                <p className="mt-3 text-xs text-muted-foreground">
                  Rain probability: {item.decision.breakdown.rain.maxProbability}% · Forecast time zone: {item.weather.timezone}
                </p>
              </>
            ) : null}
          </article>
        ))}
      </div>
    </div>
  );
}
