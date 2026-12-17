"use client";

import { useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { LocateFixed, MapPin, Search } from "lucide-react";

import {
  saveConcertSettingsAction,
  searchPlacesAction,
  type PlaceChoice,
} from "@/app/(app)/admin/concerts-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RADIUS_CHOICES, roundCoord, type ConcertSettings } from "@/lib/concerts";

import { SELECT } from "./form-classes";

/**
 * The owner's approximate place for the "Concerts near you" block:
 * a town search or the browser's position, both rounded to ~10 km.
 * Optional: without a place the block doesn't show.
 */
export function ConcertsForm({
  initial,
  hasTicketmasterKey,
}: {
  initial: ConcertSettings | null;
  hasTicketmasterKey: boolean;
}) {
  const t = useTranslations("Admin.concerts");
  const locale = useLocale();
  const [place, setPlace] = useState<PlaceChoice | null>(
    initial ? { label: initial.label, lat: initial.lat, lon: initial.lon } : null,
  );
  const [radius, setRadius] = useState(initial?.radiusKm ?? 100);
  const [isPublic, setPublic] = useState(initial?.public ?? false);
  const [query, setQuery] = useState("");
  const [choices, setChoices] = useState<PlaceChoice[] | null>(null);
  const [pending, startTransition] = useTransition();

  function search() {
    startTransition(async () => {
      const res = await searchPlacesAction(query, locale.slice(0, 2));
      if (!res.ok) {
        toast.error(t(`errors.${res.error}`));
        return;
      }
      setChoices(res.value);
    });
  }

  function locate() {
    if (!navigator.geolocation) {
      toast.error(t("errors.noGeolocation"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPlace({
          label: t("approximatePosition"),
          lat: roundCoord(pos.coords.latitude),
          lon: roundCoord(pos.coords.longitude),
        });
        setChoices(null);
      },
      () => toast.error(t("errors.noGeolocation")),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 3_600_000 },
    );
  }

  function save(remove = false) {
    startTransition(async () => {
      const res = await saveConcertSettingsAction(
        remove || !place
          ? null
          : { lat: place.lat, lon: place.lon, label: place.label, radiusKm: radius, public: isPublic },
      );
      if (!res.ok) {
        toast.error(t(`errors.${res.error}`));
        return;
      }
      if (remove) setPlace(null);
      toast.success(remove ? t("removed") : t("saved"));
    });
  }

  return (
    <div className="border-border/60 flex flex-col gap-4 rounded-xl border p-4 sm:p-5">
      <div>
        <h3 className="font-medium">{t("title")}</h3>
        <p className="text-muted-foreground mt-1 text-sm leading-6">{t("intro")}</p>
        {!hasTicketmasterKey && (
          <p className="text-muted-foreground mt-2 text-xs leading-5">{t("noKey")}</p>
        )}
      </div>

      <p className="flex items-center gap-2 text-sm">
        <MapPin className="text-muted-foreground size-4 shrink-0" aria-hidden />
        {place ? place.label || t("approximatePosition") : <span className="text-muted-foreground">{t("noPlace")}</span>}
      </p>

      <div className="flex flex-col gap-2">
        <Label htmlFor="concerts-town">{t("townLabel")}</Label>
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            search();
          }}
        >
          <Input
            id="concerts-town"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("townPlaceholder")}
            autoComplete="address-level2"
            className="min-w-0 sm:flex-1"
          />
          <Button type="submit" variant="outline" disabled={pending || query.trim().length < 2}>
            <Search className="size-4" aria-hidden />
            {t("search")}
          </Button>
          <Button type="button" variant="outline" onClick={locate} disabled={pending}>
            <LocateFixed className="size-4" aria-hidden />
            {t("locate")}
          </Button>
        </form>
        {choices && (
          choices.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t("noResults")}</p>
          ) : (
            <ul className="border-border/60 divide-border/60 divide-y rounded-md border">
              {choices.map((c) => (
                <li key={c.label}>
                  <button
                    type="button"
                    className="hover:bg-muted w-full px-3 py-2 text-left text-sm pointer-coarse:py-3"
                    onClick={() => {
                      setPlace(c);
                      setChoices(null);
                      setQuery("");
                    }}
                  >
                    {c.label}
                  </button>
                </li>
              ))}
            </ul>
          )
        )}
        <p className="text-muted-foreground text-xs leading-5">{t("privacy")}</p>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
        <Label htmlFor="concerts-radius">{t("radiusLabel")}</Label>
        <select
          id="concerts-radius"
          className={SELECT}
          value={radius}
          onChange={(e) => setRadius(Number(e.target.value))}
        >
          {RADIUS_CHOICES.map((r) => (
            <option key={r} value={r}>
              {t("radiusOption", { km: r })}
            </option>
          ))}
        </select>
      </div>

      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={isPublic}
          onChange={(e) => setPublic(e.target.checked)}
        />
        <span>
          {t("publicLabel")}
          <span className="text-muted-foreground block text-xs leading-5">{t("publicHelp")}</span>
        </span>
      </label>

      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => save()} disabled={pending || !place}>
          {t("save")}
        </Button>
        {initial && (
          <Button type="button" variant="ghost" onClick={() => save(true)} disabled={pending}>
            {t("remove")}
          </Button>
        )}
      </div>
    </div>
  );
}
