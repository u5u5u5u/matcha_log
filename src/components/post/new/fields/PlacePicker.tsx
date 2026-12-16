"use client";

import { ChevronRight, MapPin, Navigation, Search, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  formatDistance, rankPlaces, maxPlaceQueryLength, prefectures, regionLabel, type Coordinates, type PlaceSearchResult, type PostPlace,
} from "@/lib/places";
import styles from "./PlacePicker.module.scss";

export default function PlacePicker({ place, onChange }: {
  place: PostPlace | null;
  onChange: (place: PostPlace | null) => void;
}) {
  const [open, setOpen] = useState(false);
  // A same-URL entry lets browser Back dismiss the picker without leaving the draft.
  useEffect(() => {
    const sync = () => setOpen(history.state?.matchaPlacePicker === true);
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  function showPicker() {
    history.pushState({ matchaPlacePicker: true }, "", window.location.href);
    setOpen(true);
  }

  function closePicker() {
    if (history.state?.matchaPlacePicker) history.back();
    else setOpen(false);
  }

  const location = place && ((place.source !== "manual" && place.address) || regionLabel(place));
  return (
    <>
      <button type="button" className={styles.trigger} onClick={showPicker} aria-haspopup="dialog">
        <MapPin size={21} aria-hidden="true" />
        <span className={styles.triggerLabel}>
          <strong>{place?.name ?? "場所を追加"}</strong>
          {location && <span>{location}</span>}
        </span>
        {!place && <span className={styles.optional}>任意</span>}
        <ChevronRight size={18} aria-hidden="true" />
      </button>
      {open && <PlaceDialog
        current={place}
        onClose={closePicker}
        onSelect={selection => { onChange(selection); closePicker(); }}
      />}
    </>
  );
}

function PlaceDialog({ current, onClose, onSelect }: {
  current: PostPlace | null;
  onClose: () => void;
  onSelect: (place: PostPlace | null) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [query, setQuery] = useState("");
  const [near, setNear] = useState<Coordinates>();
  const [locating, setLocating] = useState(true);
  const [locationError, setLocationError] = useState(false);
  const [result, setResult] = useState<PlaceSearchResult | null>(null);
  const [lookupError, setLookupError] = useState(false);
  const [manual, setManual] = useState(false);
  const [name, setName] = useState(current?.name ?? "");
  const [prefecture, setPrefecture] = useState(current?.prefecture ?? "");
  const [municipality, setMunicipality] = useState(current?.municipality ?? "");

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    element.querySelector("input")?.focus();
    return () => { if (element.open) element.close(); };
  }, []);

  useEffect(() => {
    if (manual || (locating && !query.trim())) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ q: query.trim() });
    if (near) {
      params.set("lat", near.lat.toFixed(3));
      params.set("lng", near.lng.toFixed(3));
    }
    const timer = setTimeout(async () => {
      try {
        const response = await fetch("/api/places?" + params, { signal: controller.signal });
        if (!response.ok) throw new Error("Store lookup failed");
        const data: PlaceSearchResult = await response.json();
        if (!controller.signal.aborted) setResult(data);
      } catch {
        if (!controller.signal.aborted) setLookupError(true);
      }
    }, query.trim() ? 320 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [manual, near, query, locating]);

  function resetResults() {
    setResult(null);
    setLookupError(false);
  }

  const locate = useCallback(() => {
    if (!navigator.geolocation) {
      setLocating(false);
      setLocationError(true);
      return;
    }
    setLocationError(false);
    setLocating(true);
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      setLocating(false);
      resetResults();
      setNear({ lat: coords.latitude, lng: coords.longitude });
    }, () => {
      setLocating(false);
      setLocationError(true);
    }, { timeout: 6500, maximumAge: 120_000 });
  }, []);

  useEffect(() => {
    const timer = setTimeout(locate, 0);
    return () => clearTimeout(timer);
  }, [locate]);

  function choose(place: PostPlace | null) {
    onSelect(place);
  }

  function chooseManual() {
    if (name.trim()) choose({
      source: "manual", name: name.trim(),
      prefecture: prefecture || null, municipality: municipality.trim() || null,
    });
  }

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onKeyDown={event => {
        if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
          event.preventDefault();
          if (manual) chooseManual();
        }
      }}
    >
      <div className={styles.panel}>
        <header className={styles.heading}>
          <h2 id={titleId}>{manual ? "店名を入力" : "場所を追加"}</h2>
          <button type="button" aria-label="閉じる" className={styles.iconButton} onClick={onClose}>
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        {manual ? (
          <div className={styles.manual}>
            <label>
              店舗名
              <input type="text" value={name} onChange={event => setName(event.target.value)} autoFocus />
            </label>
            <label>
              都道府県（任意）
              <select value={prefecture} onChange={event => {
                setPrefecture(event.target.value);
                setMunicipality("");
              }}>
                <option value="">選択しない</option>
                {prefectures.map(value => <option key={value}>{value}</option>)}
              </select>
            </label>
            {prefecture && <label>
              市区町村（任意）
              <input value={municipality} maxLength={80} onChange={event => setMunicipality(event.target.value)} />
            </label>}
            <button type="button" className={styles.primary} disabled={!name.trim()} onClick={chooseManual}>この店名を使う</button>
            <button type="button" className={styles.action} onClick={() => setManual(false)}>場所の検索に戻る</button>
          </div>
        ) : (
          <>
            <label className={styles.search}>
              <Search size={18} aria-hidden="true" />
              <input
                type="search" value={query} aria-label="場所を検索" placeholder="店名や地域で検索"
                maxLength={maxPlaceQueryLength} autoFocus
                onChange={event => { resetResults(); setQuery(event.target.value); }}
              />
            </label>
            <div className={styles.actions}>
              <button type="button" className={styles.action} disabled={locating || Boolean(near)} onClick={locate}>
                <Navigation size={17} aria-hidden="true" />
                {locating ? "現在地を取得中…" : near ? "現在地から近い順" : "現在地周辺"}
              </button>
              {near && <button type="button" className={styles.action} onClick={() => {
                resetResults();
                setNear(undefined);
              }}>現在地を使わない</button>}
            </div>
            {locationError && <p role="status" className={styles.status}>現在地を取得できませんでした。店名や地域で検索できます。</p>}
            {lookupError ? (
              <p role="status" className={styles.status}>場所を検索できませんでした。店名を入力して続けられます。</p>
            ) : !result ? (
              <p role="status" className={styles.status}>{locating && !query.trim() ? "近くのお店を探しています…" : "場所を検索中…"}</p>
            ) : (
              <>
                {result.places.length === 0 && <p role="status" className={styles.status}>
                  {query || near ? "該当する場所が見つかりませんでした。" : "店名や地域を入力して探せます。"}
                </p>}
                {result.externalUnavailable && <p role="status" className={styles.status}>登録済みのお店から検索しています。</p>}
                <ul className={styles.results}>
                  {rankPlaces(result.places, near).map(({ place, meters }) => (
                    <li key={`${place.source}:${place.id}`}>
                      <button type="button" className={styles.result} onClick={() => choose(place)}>
                        <MapPin size={18} aria-hidden="true" />
                        <span>
                          <strong>{place.name}</strong>
                          <span>{place.address || regionLabel(place) || "所在地未登録"}</span>
                        </span>
                        {meters !== null && <small className={styles.distance}>{formatDistance(meters)}</small>}
                      </button>
                    </li>
                  ))}
                </ul>
                {result.places.some(place => place.geoapifyId) && <p className={styles.attribution}>
                  <a href="https://www.geoapify.com/">Geoapify</a>{" · "}
                  <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>
                </p>}
              </>
            )}
            <footer className={styles.actions}>
              <button type="button" className={styles.action} onClick={() => {
                if (query.trim()) setName(query.trim());
                setManual(true);
              }}>店名だけで記録</button>
              {current && <button type="button" className={styles.action} onClick={() => choose(null)}>場所を外す</button>}
            </footer>
          </>
        )}
      </div>
    </dialog>
  );
}
