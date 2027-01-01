"use client";

import Link from "next/link";
import type { Route } from "next";
import { useCallback, useEffect, useState } from "react";
import { Archive, Check, Info, Loader2, Save, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  FIELD_IMPORT_KEY,
  FIELD_SELECTION_KEY,
  FIELD_STORAGE_KEY,
  parseFieldSettings
} from "@/app/lib/field-management";
import type { SavedField } from "@/app/lib/field-management";
import type { FieldSettings } from "@/app/types/hay";

type Props = {
  currentField: FieldSettings;
  selectedFieldId: string | null;
  onSelect: (field: SavedField | null) => void;
  onSelectExistingForEdit: (field: SavedField) => void;
  onEditSelectedField: () => void;
};

type FieldsResponse = {
  fields: SavedField[];
  entitlement: {
    status: "pro" | "free" | "unavailable";
    tier: "pro" | "free";
    fieldLimit: number | null;
  };
};

export default function FieldWorkspace({
  currentField,
  selectedFieldId,
  onSelect,
  onSelectExistingForEdit,
  onEditSelectedField
}: Props) {
  const [fields, setFields] = useState<SavedField[]>([]);
  const [tier, setTier] = useState<"pro" | "free">("free");
  const [loading, setLoading] = useState(true);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [entitlementUnavailable, setEntitlementUnavailable] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const activeFields = fields.filter((field) => !field.archivedAt);
  const archivedFields = fields.filter((field) => field.archivedAt);

  const refreshFields = useCallback(async () => {
    const response = await fetch("/api/fields", { cache: "no-store" });
    if (response.status === 401) {
      setSignedIn(false);
      setFields([]);
      return null;
    }
    const body = (await response.json()) as FieldsResponse & { error?: string };
    if (!response.ok) throw new Error(body.error || "Unable to load saved fields.");
    setSignedIn(true);
    setFields(body.fields);
    setTier(body.entitlement.tier);
    setEntitlementUnavailable(body.entitlement.status === "unavailable");
    return body.fields;
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const response = await fetch("/api/fields", { cache: "no-store" });
        if (response.status === 401) {
          if (active) {
            setSignedIn(false);
            setFields([]);
          }
          return;
        }
        const body = (await response.json()) as FieldsResponse & { error?: string };
        if (!response.ok) throw new Error(body.error || "Unable to load saved fields.");
        if (!active) return;

        setSignedIn(true);
        setFields(body.fields);
        setTier(body.entitlement.tier);
        setEntitlementUnavailable(body.entitlement.status === "unavailable");

        const requestedId = new URLSearchParams(window.location.search).get("field");
        if (requestedId) {
          const requested = body.fields.find(
            (field) => field.id === requestedId && !field.isLocked && !field.archivedAt
          );
          if (requested) onSelect(requested);
          else setError("This field is unavailable or locked.");
          return;
        }

        const guestValue = window.localStorage.getItem(FIELD_STORAGE_KEY);
        if (!guestValue) {
          const selectedId = window.localStorage.getItem(FIELD_SELECTION_KEY);
          const selected = body.fields.find(
            (field) => field.id === selectedId && !field.isLocked && !field.archivedAt
          );
          if (selected) onSelect(selected);
          return;
        }
        let guestField: FieldSettings | null = null;
        try {
          guestField = parseFieldSettings(JSON.parse(guestValue));
        } catch {
          guestField = null;
        }
        if (!guestField) {
          setError("Your local field could not be imported. It remains saved on this device.");
          return;
        }

        let migrationKey = window.localStorage.getItem(FIELD_IMPORT_KEY);
        if (!migrationKey) {
          migrationKey = crypto.randomUUID();
          window.localStorage.setItem(FIELD_IMPORT_KEY, migrationKey);
        }
        const importResponse = await fetch("/api/fields/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ field: guestField, migrationKey })
        });
        const imported = (await importResponse.json()) as {
          field?: SavedField;
          guestSettingsPersisted?: boolean;
          error?: string;
        };
        if (!importResponse.ok || !imported.field) {
          setError(
            imported.error ||
              "Your local field could not be imported. It remains saved on this device."
          );
          return;
        }

        if (!active) return;
        if (imported.guestSettingsPersisted) {
          const guestValueUnchanged =
            window.localStorage.getItem(FIELD_STORAGE_KEY) === guestValue;
          if (guestValueUnchanged) {
            window.localStorage.removeItem(FIELD_STORAGE_KEY);
            window.localStorage.removeItem(FIELD_IMPORT_KEY);
            window.localStorage.setItem(FIELD_SELECTION_KEY, imported.field.id);
            onSelect(imported.field);
            setNotice("Your field is saved to your account.");
          } else {
            setNotice(
              "Your field changed during import. The newer local settings were not saved and remain on this device."
            );
          }
          await refreshFields();
        } else {
          if (window.localStorage.getItem(FIELD_STORAGE_KEY) === guestValue) {
            onSelectExistingForEdit(imported.field);
          }
          setNotice(
            "A field at this location already exists with different settings. Your local settings were kept; review them before saving over the account field."
          );
        }
      } catch (loadError) {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Unable to load saved fields."
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [onSelect, onSelectExistingForEdit, refreshFields]);

  async function saveCurrentField() {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/fields", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ field: currentField })
      });
      const body = (await response.json()) as { field?: SavedField; error?: string };
      if (!response.ok || !body.field) {
        throw new Error(body.error || "Unable to save this field.");
      }
      onSelect(body.field);
      setNotice("Field saved to your account.");
      await refreshFields();
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : "Unable to save this field."
      );
    } finally {
      setSaving(false);
    }
  }

  async function archiveField(field: SavedField) {
    if (!window.confirm(`Archive ${field.name || "this field"}?`)) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/fields/${field.id}`, { method: "DELETE" });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(body.error || "Unable to archive this field.");
      if (field.id === selectedFieldId) onSelect(null);
      setNotice("Field archived. Alert history is retained.");
      await refreshFields();
    } catch (archiveError) {
      setError(
        archiveError instanceof Error
          ? archiveError.message
          : "Unable to archive this field."
      );
    } finally {
      setSaving(false);
    }
  }

  function renderField(field: SavedField) {
    return (
      <div
        key={field.id}
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/60 p-3"
      >
        <div className="min-w-0">
          <p className="truncate font-semibold">{field.name || "Unnamed field"}</p>
          <p className="text-xs text-muted-foreground">
            {field.archivedAt
              ? "Archived"
              : field.isLocked
                ? "Locked on Free"
                : field.alertsEligible
                  ? "Available for forecasts and alerts"
                  : "Available for forecasts"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {!field.archivedAt ? (
            <Button
              type="button"
              size="sm"
              variant={field.id === selectedFieldId ? "default" : "outline"}
              disabled={field.isLocked || saving}
              onClick={() => onSelect(field)}
            >
              {field.id === selectedFieldId ? <Check className="h-4 w-4" /> : null}
              {field.isLocked ? "Pro" : "Use"}
            </Button>
          ) : null}
          {!field.archivedAt ? (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              disabled={saving}
              aria-label={`Archive ${field.name || "field"}`}
              onClick={() => void archiveField(field)}
            >
              <Archive className="h-4 w-4" />
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <section
      aria-labelledby="field-workspace-title"
      className="rounded-2xl border border-border/70 bg-card p-4 shadow-card sm:p-5"
    >
      <div>
        <div>
          <h2 id="field-workspace-title" className="text-lg font-bold">
            Saved fields
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {tier === "pro"
              ? "Manage fields and compare independent forecasts."
              : "Free includes one active field. Additional fields are kept read-only until Pro."}
          </p>
        </div>
      </div>

      {loading ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading account fields...
        </p>
      ) : signedIn === false ? (
        <div className="mt-4 rounded-xl bg-muted/50 p-4">
          <p className="text-sm">Sign in to save fields to your account.</p>
          <Link
            href={`/login?next=${encodeURIComponent(
              `/decision${window.location.search}`
            )}` as Route}
            className="mt-2 inline-block text-sm font-semibold text-primary underline-offset-4 hover:underline"
          >
            Sign in or create an account
          </Link>
        </div>
      ) : (
        <>
          {error === "Free includes one active field. Archive a field or upgrade to save another." ? (
            <div
              className="mt-4 inline-flex max-w-full items-start gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"
              role="alert"
            >
              <Info className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : error ? (
            <p className="mt-4 text-sm text-destructive" role="alert">{error}</p>
          ) : null}
          {entitlementUnavailable ? (
            <p className="mt-4 text-sm text-destructive" role="alert">
              Subscription status could not be verified. Pro fields are locked and new fields cannot be saved until it is available.
            </p>
          ) : null}
          {notice ? <p className="mt-4 text-sm text-primary" role="status">{notice}</p> : null}

          {fields.length === 0 ? (
            <div className="mt-4">
              <p className="rounded-xl bg-muted/50 p-3 text-sm text-muted-foreground">
                No saved account fields yet.
              </p>
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              {activeFields.length > 0 ? (
                <section aria-labelledby="active-fields-heading" className="space-y-2">
                  <h3 id="active-fields-heading" className="text-sm font-bold">Active fields</h3>
                  {activeFields.map(renderField)}
                </section>
              ) : null}
              {archivedFields.length > 0 ? (
                <section aria-labelledby="archived-fields-heading" className="space-y-2">
                  <h3 id="archived-fields-heading" className="text-sm font-bold">Archived fields</h3>
                  {archivedFields.map(renderField)}
                </section>
              ) : null}
            </div>
          )}

          {activeFields.some((field) => field.isLocked) ? (
            <Link
              href="/account"
              className="mt-3 inline-block text-sm font-semibold text-primary underline-offset-4 hover:underline"
            >
              Upgrade to Pro to unlock all fields
            </Link>
          ) : null}

          <div className="mt-4 flex flex-wrap items-center gap-3">
            {selectedFieldId ? (
              <Button type="button" variant="outline" onClick={onEditSelectedField}>
                <Settings className="h-4 w-4" />
                Update field settings
              </Button>
            ) : (
              <Button
                type="button"
                onClick={() => void saveCurrentField()}
                disabled={saving || entitlementUnavailable}
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Save current field
              </Button>
            )}
            {tier === "pro" ? (
              <Link
                href={"/account/fields/overview" as Route}
                className="text-sm font-semibold text-primary underline-offset-4 hover:underline"
              >
                Open Pro field overview
              </Link>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}
