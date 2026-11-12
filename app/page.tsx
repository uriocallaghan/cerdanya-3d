'use client';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  ArrowUpRight,
  Info,
  Layers,
  LocateFixed,
  Minus,
  Plus,
  Search,
  Share,
  X,
} from 'lucide-react';
import {
  filterPlaces,
  normalize,
  sectorName,
  type Municipalities,
  type Place,
  type Places,
  type Sector,
} from '../lib/catalogue';
import { createCameraStore, type CameraStore } from '../lib/camera';
import type { Insets, MapController } from '../lib/create-map';
import { DEFAULT_LOOK, LOOKS, lookById, type Look } from '../lib/looks';

// The map code is the largest download: ask for it the moment this module
// runs, before React has even hydrated, rather than from an effect after it.
const mapModule =
  typeof window === 'undefined'
    ? null
    : import('../lib/create-map').catch(() => null);

type Mode = 'peek' | 'search' | 'place' | 'map' | 'about';
/** How much of the sheet shows on a phone. */
type Snap = 'peek' | 'half' | 'full';
const SNAPS: Record<Mode, Snap[]> = {
  peek: ['peek'],
  search: ['full'],
  place: ['half', 'full'],
  map: ['half'],
  about: ['full'],
};
const RELIEF = [1, 1.5, 2, 3] as const;
/** Static pages outside the app: a plain link, not a client-side route. */
const PROPOSALS = '/propostes/';
const STORAGE = 'cerdanya:look';

/** `#mapa=nevada&lloc=node/123`, so a look or a village can be shared. */
const readHash = () => {
  if (typeof location === 'undefined') return new URLSearchParams();
  return new URLSearchParams(location.hash.slice(1));
};
const writeHash = (look: Look, place: Place | null) => {
  const params = new URLSearchParams();
  if (look.id !== DEFAULT_LOOK.id) params.set('mapa', look.id);
  if (place) params.set('lloc', place.properties.id);
  const hash = params.toString();
  const url = location.pathname + location.search + (hash ? `#${hash}` : '');
  if (url !== location.pathname + location.search + location.hash)
    history.replaceState(null, '', url);
};
let firstLook: Look | undefined;
/** The look a visitor arrives with: a shared link first, then the last one. */
const storedLook = () => {
  if (firstLook) return firstLook;
  const fromHash = readHash().get('mapa');
  if (fromHash) return (firstLook = lookById(fromHash));
  try {
    return (firstLook = lookById(localStorage.getItem(STORAGE)));
  } catch {
    return (firstLook = DEFAULT_LOOK);
  }
};
const noSubscription = () => () => {};
const onResize = (listener: () => void) => {
  window.addEventListener('resize', listener);
  return () => window.removeEventListener('resize', listener);
};
const isWide = () => window.matchMedia('(min-width: 900px)').matches;
const viewportHeight = () => window.innerHeight;

/** One value of the camera. A pan reports a new camera every frame; reading
 * a single number (or a flag) re-renders only when that value changes. */
const useCamera = <T,>(store: CameraStore, pick: (c: ReturnType<CameraStore['get']>) => T) =>
  useSyncExternalStore(
    store.subscribe,
    () => pick(store.get()),
    () => pick(store.get()),
  );

function Compass({ store, onClick }: { store: CameraStore; onClick: () => void }) {
  const bearing = useCamera(store, (c) => c.bearing);
  const turned = Math.abs(((bearing + 540) % 360) - 180) < 179.5;
  return (
    <button
      className="control compass"
      data-hidden={!turned}
      onClick={onClick}
      aria-label="Orienta el mapa al nord"
      tabIndex={turned ? 0 : -1}
    >
      <svg viewBox="0 0 24 24" style={{ transform: `rotate(${-bearing}deg)` }} aria-hidden>
        <path d="M12 3.5 15 12H9z" fill="var(--north)" />
        <path d="M12 20.5 9 12h6z" fill="currentColor" opacity=".28" />
      </svg>
    </button>
  );
}

function DimensionToggle({
  store,
  onToggle,
}: {
  store: CameraStore;
  onToggle: (threeD: boolean) => void;
}) {
  const flat = useCamera(store, (c) => c.pitch < 5);
  return (
    <button
      className="control text"
      onClick={() => onToggle(flat)}
      aria-label={flat ? 'Vista en relleu' : 'Vista plana des de dalt'}
    >
      {flat ? '3D' : '2D'}
    </button>
  );
}

const formatAltitude = (m: number) => `${Math.round(m).toLocaleString('ca')} m`;

export default function Home() {
  const container = useRef<HTMLElement>(null),
    controller = useRef<MapController | null>(null),
    sheet = useRef<HTMLElement>(null),
    controls = useRef<HTMLDivElement>(null),
    wordmark = useRef<HTMLDivElement>(null),
    searchInput = useRef<HTMLInputElement>(null);
  const [places, setPlaces] = useState<Place[]>([]),
    [municipalities, setMunicipalities] = useState<Municipalities | null>(null);
  const [query, setQuery] = useState(''),
    [sector, setSector] = useState<Sector | 'all'>('all'),
    [selected, setSelected] = useState<Place | null>(null);
  // The look lives in the URL and in storage, neither of which the server
  // sees: hydrate with the default, then switch before the map exists.
  const stored = useSyncExternalStore(noSubscription, storedLook, () => DEFAULT_LOOK);
  const [picked, setLook] = useState<Look | null>(null);
  const look = picked ?? stored;
  const [exaggeration, setExaggeration] = useState(2),
    [boundaries, setBoundaries] = useState(false),
    [labels, setLabels] = useState(true);
  const [ready, setReady] = useState(false),
    [fallback, setFallback] = useState(false),
    [error, setError] = useState(''),
    [attempt, setAttempt] = useState(0),
    [mapAttempt, setMapAttempt] = useState(0);
  const [mode, setMode] = useState<Mode>('peek'),
    [snap, setSnap] = useState<Snap>('peek');
  const wide = useSyncExternalStore(onResize, isWide, () => false),
    viewport = useSyncExternalStore(onResize, viewportHeight, () => 800);
  const [cameraStore] = useState<CameraStore>(createCameraStore);
  const lookRef = useRef(look),
    modeRef = useRef(mode),
    looksRow = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    lookRef.current = look;
    modeRef.current = mode;
  });

  const open = useCallback(
    (next: Mode, at?: Snap) => {
      setMode(next);
      setSnap(at ?? SNAPS[next][0]);
      if (next !== 'search') searchInput.current?.blur();
    },
    [],
  );
  const choose = useCallback(
    (p: Place) => {
      setSelected(p);
      open('place');
    },
    [open],
  );
  const close = useCallback(() => {
    setSelected(null);
    open('peek');
  }, [open]);

  useEffect(() => {
    const abort = new AbortController();
    void (async () => {
      const results = await Promise.allSettled([
        fetch('/data/places.geojson', { signal: abort.signal }).then((r) => {
          if (!r.ok) throw Error('Dades');
          return r.json() as Promise<Places>;
        }),
        fetch('/data/municipalities.geojson', { signal: abort.signal }).then(
          (r) => {
            if (!r.ok) throw Error('Dades');
            return r.json() as Promise<Municipalities>;
          },
        ),
      ]);
      if (abort.signal.aborted) return;
      if (results[0].status === 'fulfilled') {
        const features = results[0].value.features ?? [];
        setPlaces(features);
        if (!features.length) {
          setError('El catàleg de pobles ha arribat buit.');
          setFallback(true);
        }
        const id = readHash().get('lloc');
        const linked = id && features.find((f) => f.properties.id === id);
        if (linked) {
          setSelected(linked);
          setMode('place');
          setSnap('half');
        }
      } else {
        setError('No s’ha pogut carregar el catàleg de pobles.');
        setFallback(true);
      }
      if (results[1].status === 'fulfilled') setMunicipalities(results[1].value);
      else {
        setMunicipalities({ type: 'FeatureCollection', features: [] });
        setError('Els límits municipals no estan disponibles.');
      }
    })();
    return () => abort.abort();
  }, [attempt]);

  useEffect(() => {
    if (!container.current || !places.length || !municipalities) return;
    let cancelled = false;
    const failed = () => {
      if (cancelled) return;
      controller.current = null;
      setFallback(true);
      setMode('search');
      setSnap('full');
    };
    void (mapModule ?? import('../lib/create-map')).then((module) => {
      if (cancelled || !container.current) return;
      if (!module) return failed();
      setReady(false);
      setFallback(false);
      try {
        // In development the effect runs twice; a late event from the
        // discarded map must never touch the live one.
        const live = () => !cancelled && controller.current === instance;
        const instance: MapController = module.createMap({
          container: container.current,
          places,
          municipalities,
          look: lookRef.current,
          insets: { top: 0, right: 0, bottom: 0, left: 0 },
          onSelect: (p) => live() && choose(p),
          // Tapping open map puts away a list or the map settings; a
          // village's card stays, as it does in every maps app.
          onDismiss: () => {
            if (!live() || modeRef.current === 'place') return;
            open('peek');
          },
          onReady: () => live() && setReady(true),
          onError: (message) => live() && setError(message),
          onMove: (state) => live() && cameraStore.set(state),
          onFatal: () => live() && failed(),
        });
        controller.current = instance;
      } catch (e) {
        console.warn(e);
        failed();
      }
    });
    return () => {
      cancelled = true;
      controller.current?.destroy();
      controller.current = null;
    };
  }, [places, municipalities, mapAttempt, choose, open, cameraStore]);

  const filtered = useMemo(
    () => filterPlaces(places, query, sector),
    [places, query, sector],
  );
  // Names that start with what was typed come first, then names that
  // contain it, then places that only match by municipality or alias.
  const displayed = useMemo(() => {
    const q = normalize(query);
    const rank = (p: Place) => {
      if (!q) return 0;
      const name = normalize(p.properties.name);
      return name.startsWith(q) || name.includes(` ${q}`) ? 0 : name.includes(q) ? 1 : 2;
    };
    return [...filtered].sort(
      (a, b) =>
        rank(a) - rank(b) ||
        b.properties.priority - a.properties.priority ||
        a.properties.name.localeCompare(b.properties.name, 'ca'),
    );
  }, [filtered, query]);
  useEffect(() => {
    controller.current?.filter(filtered);
  }, [filtered, ready]);
  useEffect(() => {
    if (ready && !fallback) controller.current?.select(selected);
  }, [selected, ready, fallback]);
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => controller.current?.exaggerate(exaggeration), 60);
    return () => clearTimeout(timer);
  }, [exaggeration, ready]);
  useEffect(() => {
    if (ready) controller.current?.boundaries(boundaries);
  }, [boundaries, ready]);
  useEffect(() => {
    if (ready) controller.current?.labels(labels);
  }, [labels, ready]);
  useEffect(() => {
    controller.current?.look(look);
    try {
      localStorage.setItem(STORAGE, look.id);
    } catch {}
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', look.ground);
  }, [look, ready]);
  useEffect(() => {
    writeHash(look, selected);
  }, [look, selected]);

  // Tell the map which parts of the screen the interface covers, so names
  // stay out from under it and a flight centres the village in what is left.
  /** The height the sheet settles at for a snap, mirroring the stylesheet:
   * it is known before the sheet gets there, so a flight that starts with
   * the sheet still rising already frames the village above it. */
  const heightOf = useCallback(
    (s: Snap, m: Mode = mode) => {
      const el = sheet.current;
      if (!el || wide) return 0;
      const safe = parseFloat(getComputedStyle(el).paddingBottom) || 0;
      if (s === 'full') return el.offsetHeight;
      if (s === 'half')
        return m === 'map'
          ? Math.min(el.offsetHeight, 392 + safe)
          : Math.round(viewport * 0.46);
      return 80 + safe;
    },
    [mode, wide, viewport],
  );
  useEffect(() => {
    const sheetHeight = heightOf(snap);
    const report = () => {
      const map = container.current?.getBoundingClientRect();
      if (!map || !controller.current) return;
      const box = (el: Element | null) => {
        const r = el?.getBoundingClientRect();
        return r && r.width
          ? [r.left - map.left - 6, r.top - map.top - 6, r.right - map.left + 6, r.bottom - map.top + 6]
          : null;
      };
      const panel = wide ? sheet.current?.getBoundingClientRect() : null;
      const insets: Insets = wide
        ? { top: 0, right: 0, bottom: 0, left: panel ? panel.right + 8 : 0 }
        : { top: 0, right: 0, bottom: sheetHeight, left: 0 };
      const blocked = [box(controls.current), box(wordmark.current)].filter(
        (b): b is number[] => !!b,
      );
      controller.current.insets(insets, blocked);
      container.current?.style.setProperty('--sheet', `${sheetHeight}px`);
    };
    report();
    const observer = new ResizeObserver(report);
    if (sheet.current) observer.observe(sheet.current);
    if (controls.current) observer.observe(controls.current);
    return () => observer.disconnect();
  }, [heightOf, snap, wide, ready, mode, selected]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (mode === 'place') close();
      else if (mode !== 'peek') open('peek');
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [mode, close, open]);

  // Open the styles on the current one, centred in its row.
  useEffect(() => {
    if (mode !== 'map') return;
    const row = looksRow.current,
      current = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (row && current)
      row.scrollLeft = current.offsetLeft - (row.clientWidth - current.clientWidth) / 2;
  }, [mode]);
  useEffect(() => {
    if (!/copiat/.test(error)) return;
    const timer = setTimeout(() => setError(''), 1800);
    return () => clearTimeout(timer);
  }, [error]);

  const retry = useCallback(() => {
    setError('');
    if (!places.length || !municipalities?.features.length) setAttempt((a) => a + 1);
    else setMapAttempt((a) => a + 1);
  }, [places.length, municipalities]);
  const home = useCallback(() => {
    setSelected(null);
    setQuery('');
    setSector('all');
    open('peek');
    controller.current?.home();
  }, [open]);

  // Sheet dragging, on a phone only: the handle and header follow the
  // finger, then settle on the nearest height the current view allows.
  const drag = useRef<{ y: number; h: number; t: number; v: number; moved: boolean } | null>(null);
  // A swipe may start anywhere on the header, the search field included:
  // a finger stays bound to what it first touched, so the header keeps
  // hearing it, and a plain tap still reaches the field or the button.
  const onDragStart = (e: React.PointerEvent) => {
    const target = e.target as HTMLElement;
    if (wide || (target.closest('button') && mode !== 'peek')) return;
    drag.current = { y: e.clientY, h: heightOf(snap), t: e.timeStamp, v: 0, moved: false };
  };
  const onDragMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !sheet.current) return;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.abs(dy) < 6) return;
    if (!d.moved) {
      d.moved = true;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    const dt = Math.max(1, e.timeStamp - d.t);
    d.v = 0.7 * d.v + 0.3 * ((d.y - e.clientY) / dt);
    d.t = e.timeStamp;
    const h = Math.max(40, Math.min(heightOf('full'), d.h - dy));
    d.y = e.clientY;
    d.h = h;
    sheet.current.style.transition = 'none';
    sheet.current.style.setProperty('--h', `${h}px`);
  };
  const onDragEnd = () => {
    const d = drag.current;
    drag.current = null;
    if (!d || !sheet.current) return;
    sheet.current.style.transition = '';
    sheet.current.style.removeProperty('--h');
    if (!d.moved) return;
    const target = d.h + d.v * 180;
    const options: Snap[] =
      mode === 'peek' ? ['peek', 'full'] : ['peek', ...SNAPS[mode]];
    const best = options.reduce((a, b) =>
      Math.abs(heightOf(b) - target) < Math.abs(heightOf(a) - target) ? b : a,
    );
    if (best === snap) return;
    if (best === 'peek') {
      if (mode === 'place') close();
      else open('peek');
    } else if (mode === 'peek') {
      open('search');
      requestAnimationFrame(() => searchInput.current?.focus());
    } else setSnap(best);
  };

  const lookIndex = LOOKS.indexOf(look);
  const p = selected?.properties;
  const coords = selected?.geometry.coordinates;
  const share = async () => {
    if (!selected) return;
    const url = location.href;
    try {
      if (navigator.share) await navigator.share({ title: p!.name, url });
      else {
        await navigator.clipboard.writeText(url);
        setError('Enllaç copiat.');
      }
    } catch {}
  };

  return (
    <main
      className="atlas"
      data-ink={look.ink}
      data-mode={mode}
      data-snap={snap}
      style={{ ['--ground' as string]: look.ground }}
    >
      {/* The sky is painted behind the map: the canvas is transparent wherever
          there is no ground, so the valley floats in it. */}
      <div
        className="sky"
        aria-hidden
        data-clouds={!!look.sky.clouds}
        data-stars={!!look.sky.stars}
        style={{
          ['--sky-top' as string]: look.sky.top,
          ['--sky-horizon' as string]: look.sky.horizon,
          ['--haze' as string]: look.sky.haze,
          ['--cloud' as string]: look.sky.clouds ?? 'transparent',
        }}
      />
      <section
        ref={container}
        className="map"
        data-ready={ready || fallback}
        aria-label="Mapa 3D de la Cerdanya"
      />

      {/* Paper and sunlight over the painted looks, beneath the names. */}
      <div
        className="grain"
        aria-hidden
        data-on={!!look.grain}
        style={{ opacity: look.grain ?? 0 }}
      />
      <div
        className="glow"
        aria-hidden
        data-on={!!look.glow}
        style={{ ['--glow' as string]: look.glow ?? 'transparent' }}
      />

      <div className="wordmark" ref={wordmark} aria-hidden>
        Cerdanya
      </div>

      <div className="controls" ref={controls} aria-label="Controls del mapa">
        <div className="control-group">
          <button
            className="control"
            aria-label="Estils de mapa"
            aria-pressed={mode === 'map'}
            onClick={() => (mode === 'map' ? open('peek') : open('map'))}
          >
            <Layers size={19} strokeWidth={1.7} />
          </button>
          <DimensionToggle
            store={cameraStore}
            onToggle={(d) => controller.current?.dimension(d)}
          />
          <button className="control" aria-label="Torna a la vall" onClick={home}>
            <LocateFixed size={19} strokeWidth={1.7} />
          </button>
        </div>
        <div className="control-group zoom">
          <button
            className="control"
            aria-label="Apropa"
            onClick={() => controller.current?.zoom(1)}
          >
            <Plus size={19} strokeWidth={1.7} />
          </button>
          <button
            className="control"
            aria-label="Allunya"
            onClick={() => controller.current?.zoom(-1)}
          >
            <Minus size={19} strokeWidth={1.7} />
          </button>
        </div>
        <Compass store={cameraStore} onClick={() => controller.current?.north()} />
      </div>

      <section
        ref={sheet}
        className="sheet"
        aria-label="Exploració"
      >
        <header
          className="sheet-head"
          onPointerDown={onDragStart}
          onPointerMove={onDragMove}
          onPointerUp={onDragEnd}
          onPointerCancel={onDragEnd}
        >
          <span className="grabber" aria-hidden />
          {mode === 'peek' || mode === 'search' ? (
            <div className="search-row">
              <label className="search">
                <Search size={17} strokeWidth={2} aria-hidden />
                <input
                  ref={searchInput}
                  type="search"
                  enterKeyHint="search"
                  autoComplete="off"
                  aria-label="Cerca un poble o un municipi"
                  placeholder={`Cerca entre ${places.length || 160} pobles`}
                  value={query}
                  onFocus={() => mode !== 'search' && open('search')}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && displayed[0]) choose(displayed[0]);
                  }}
                />
                {query && (
                  <button
                    className="clear"
                    aria-label="Esborra la cerca"
                    onClick={() => {
                      setQuery('');
                      searchInput.current?.focus();
                    }}
                  >
                    <X size={14} strokeWidth={2.4} />
                  </button>
                )}
              </label>
              {mode === 'search' ? (
                <button className="text-button" onClick={() => open('peek')}>
                  Tanca
                </button>
              ) : (
                <button
                  className="round"
                  aria-label="Sobre l’atles"
                  onClick={() => open('about')}
                >
                  <Info size={18} strokeWidth={1.8} />
                </button>
              )}
            </div>
          ) : (
            <div className="title-row">
              <div>
                <h2>
                  {mode === 'place'
                    ? p?.name
                    : mode === 'map'
                      ? 'Mapa'
                      : 'Sobre l’atles'}
                </h2>
                {mode === 'place' && p && (
                  <p className="subtitle">
                    {p.municipality === p.name ? sectorName(p.sector) : p.municipality}
                    {p.altitude !== null && <> · {formatAltitude(p.altitude)}</>}
                  </p>
                )}
                {mode === 'map' && (
                  <p className="subtitle">
                    {look.name} · {lookIndex + 1} de {LOOKS.length}
                  </p>
                )}
              </div>
              <button
                className="round"
                aria-label="Tanca"
                onClick={mode === 'place' ? close : () => open('peek')}
              >
                <X size={18} strokeWidth={2} />
              </button>
            </div>
          )}
        </header>

        <div className="sheet-body">
          {mode === 'search' && (
            <>
              {fallback && (
                <p className="notice">
                  Aquest dispositiu no ha pogut obrir el mapa 3D. Pots consultar
                  tots els pobles igualment.{' '}
                  <button className="link" onClick={retry}>
                    Torna-ho a provar
                  </button>
                </p>
              )}
              <fieldset className="segmented" aria-label="Territori">
                {(['all', 'baixa', 'alta'] as const).map((s) => (
                  <button key={s} aria-pressed={sector === s} onClick={() => setSector(s)}>
                    {s === 'all' ? 'Tots' : s === 'baixa' ? 'Baixa' : 'Alta'}
                  </button>
                ))}
              </fieldset>
              <ul className="results">
                {displayed.map((place) => (
                  <li key={place.properties.id}>
                    <button onClick={() => choose(place)}>
                      <span className="name">{place.properties.name}</span>
                      <span className="where">
                        {place.properties.municipality === place.properties.name
                          ? sectorName(place.properties.sector)
                          : place.properties.municipality}
                      </span>
                      <span className="alt">
                        {place.properties.altitude !== null
                          ? formatAltitude(place.properties.altitude)
                          : ''}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {!filtered.length && places.length > 0 && (
                <p className="empty">Cap poble amb aquest nom.</p>
              )}
            </>
          )}

          {mode === 'place' && p && coords && (
            <div className="place">
              <div className="actions">
                <a
                  className="action primary"
                  href={`https://www.google.com/maps/dir/?api=1&destination=${coords[1]},${coords[0]}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Com arribar-hi
                </a>
                <button className="action" onClick={share}>
                  <Share size={16} strokeWidth={1.8} /> Comparteix
                </button>
              </div>
              {p.description && <p className="description">{p.description}</p>}
              <dl className="facts">
                <div>
                  <dt>Altitud</dt>
                  <dd>{p.altitude !== null ? formatAltitude(p.altitude) : '—'}</dd>
                </div>
                <div>
                  <dt>Terme</dt>
                  <dd>{p.municipality}</dd>
                </div>
                <div>
                  <dt>Territori</dt>
                  <dd>{sectorName(p.sector)}</dd>
                </div>
                <div>
                  <dt>Coordenades</dt>
                  <dd className="num">
                    {coords[1].toFixed(4)}, {coords[0].toFixed(4)}
                  </dd>
                </div>
                <div>
                  <dt>Categoria</dt>
                  <dd>
                    {p.statisticalKind ? (
                      p.classificationSource ? (
                        <a href={p.classificationSource} target="_blank" rel="noreferrer">
                          {p.statisticalKind}
                        </a>
                      ) : (
                        p.statisticalKind
                      )
                    ) : (
                      'Localitat'
                    )}
                  </dd>
                </div>
              </dl>
              {p.sourceUrl && (
                <a className="source" href={p.sourceUrl} target="_blank" rel="noreferrer">
                  Font cartogràfica <ArrowUpRight size={13} strokeWidth={2} />
                </a>
              )}
            </div>
          )}

          {mode === 'map' && (
            <div className="map-settings">
              <p className="note">{look.note}</p>
              <div className="looks" aria-label="Estils de mapa" ref={looksRow}>
                {LOOKS.map((l) => (
                  <button
                    key={l.id}
                    aria-pressed={l.id === look.id}
                    className="look"
                    onClick={() => setLook(l)}
                  >
                    <span
                      className="thumb"
                      style={{
                        backgroundColor: l.ground,
                        backgroundImage: `url(/looks/${l.id}.webp)`,
                      }}
                    />
                    <span className="look-name">{l.name}</span>
                  </button>
                ))}
              </div>
              <div className="rows">
                <div className="row">
                  <span>Relleu</span>
                  <fieldset className="segmented small" aria-label="Exageració del relleu">
                    {RELIEF.map((r) => (
                      <button
                        key={r}
                        aria-pressed={exaggeration === r}
                        onClick={() => setExaggeration(r)}
                      >
                        {r.toLocaleString('ca')}×
                      </button>
                    ))}
                  </fieldset>
                </div>
                <label className="row">
                  <span>Noms dels pobles</span>
                  <input
                    type="checkbox"
                    role="switch"
                    checked={labels}
                    aria-checked={labels}
                    onChange={(e) => setLabels(e.target.checked)}
                  />
                </label>
                <label className="row">
                  <span>Límits municipals</span>
                  <input
                    type="checkbox"
                    role="switch"
                    checked={boundaries}
                    aria-checked={boundaries}
                    onChange={(e) => setBoundaries(e.target.checked)}
                  />
                </label>
                <a className="row" href={PROPOSALS}>
                  <span>Propostes il·lustrades</span>
                  <ArrowUpRight size={17} strokeWidth={1.8} />
                </a>
              </div>
            </div>
          )}

          {mode === 'about' && (
            <div className="about">
              <p className="lede">
                Un atles per descobrir els {places.length || 160} pobles de l’Alta i
                la Baixa Cerdanya, a banda i banda de la frontera, amb els noms en
                català.
              </p>
              <h3>Com es mou</h3>
              <p>
                Un dit desplaça. Dos dits apropen, giren i, lliscant amunt o avall,
                inclinen la vista. Doble toc per apropar-se. A l’ordinador, clic
                dret o Opció i arrossegar per orbitar.
              </p>
              <h3>Què s’hi veu</h3>
              <p>
                El relleu s’exagera entre 1× i 3× per llegir millor les muntanyes;
                les altituds de les fitxes són les reals. Els noms són localitats,
                no tots municipis; la fitxa indica la categoria d’Idescat quan n’hi
                ha correspondència documentada.
              </p>
              <h3>Fonts</h3>
              <p>
                Ortofotografia{' '}
                <a href="https://www.icgc.cat" target="_blank" rel="noreferrer">ICGC</a>{' '}
                (CC BY 4.0) i{' '}
                <a href="https://geoservices.ign.fr" target="_blank" rel="noreferrer">IGN</a>{' '}
                (Licence Ouverte). Relleu{' '}
                <a
                  href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md"
                  target="_blank"
                  rel="noreferrer"
                >
                  Mapzen / SRTM
                </a>
                . Localitats{' '}
                <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
                  © OpenStreetMap
                </a>{' '}
                (ODbL), contrastades amb Idescat i l’IEC.
              </p>
              <a className="source" href="/data/places.geojson" download>
                Descarrega el catàleg obert <ArrowUpRight size={13} strokeWidth={2} />
              </a>
            </div>
          )}
        </div>
      </section>

      <div className="loading" data-done={ready || fallback} aria-hidden={ready || fallback}>
        <span>Cerdanya</span>
        <i />
      </div>

      {error && (
        <output className="toast">
          <span>{error}</span>
          {!/copiat/.test(error) && (
            <button className="link" onClick={retry}>
              Torna-ho a provar
            </button>
          )}
          <button className="toast-close" aria-label="Tanca l’avís" onClick={() => setError('')}>
            <X size={14} strokeWidth={2.2} />
          </button>
        </output>
      )}
    </main>
  );
}
