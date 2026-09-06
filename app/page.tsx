'use client';
import { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  Compass,
  Info,
  Layers,
  LocateFixed,
  MapPin,
  Minus,
  Mountain,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  filterPlaces,
  sectorName,
  type Place,
  type Places,
  type Municipalities,
  type Sector,
} from '../lib/catalogue';
import Link from 'next/link';
import type { MapController } from '../lib/create-map';

export default function Home() {
  const container = useRef<HTMLElement>(null),
    controller = useRef<MapController | null>(null);
  const [places, setPlaces] = useState<Place[]>([]),
    [municipalities, setMunicipalities] = useState<Municipalities | null>(null);
  const [query, setQuery] = useState(''),
    [sector, setSector] = useState<Sector | 'all'>('all'),
    [selected, setSelected] = useState<Place | null>(null);
  const [exaggeration, setExaggeration] = useState(2),
    [boundaries, setBoundaries] = useState(false),
    [labels, setLabels] = useState(true);
  const [ready, setReady] = useState(false),
    [fallback, setFallback] = useState(false),
    [error, setError] = useState(''),
    [attempt, setAttempt] = useState(0);
  const [explorer, setExplorer] = useState(false),
    [settings, setSettings] = useState(false),
    [info, setInfo] = useState(false);
  const [position, setPosition] = useState({
    bearing: -22,
    pitch: 55,
    lat: 42.423,
    lng: 1.872,
  });
  const filtered = useMemo(
    () => filterPlaces(places, query, sector),
    [places, query, sector],
  );
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (info) dialogRef.current?.showModal();
  }, [info]);
  const choose = useCallback((p: Place) => {
    setSelected(p);
    if (window.innerWidth < 761) setExplorer(false);
  }, []);
  useEffect(() => {
    const abort = new AbortController();
    const load = async () => {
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
      if (results[0].status === 'fulfilled')
        setPlaces(results[0].value.features);
      else {
        setError(
          'No s’ha pogut carregar el catàleg de pobles. Torna-ho a provar.',
        );
        setReady(true);
        setFallback(true);
      }
      if (results[1].status === 'fulfilled')
        setMunicipalities(results[1].value);
      else {
        setMunicipalities({ type: 'FeatureCollection', features: [] });
        setError(
          'Els límits municipals no estan disponibles. Pots continuar explorant els pobles.',
        );
      }
    };
    void load();
    return () => abort.abort();
  }, [attempt]);
  useEffect(() => {
    if (!container.current || !places.length || !municipalities) return;
    let cancelled = false;
    import('../lib/create-map')
      .then(({ createMap }) => {
        if (cancelled || !container.current) return;
        setReady(false);
        setFallback(false);
        try {
          controller.current = createMap(
            container.current,
            places,
            municipalities,
            choose,
            () => setReady(true),
            setError,
            setPosition,
            () => {
              controller.current = null;
              setFallback(true);
              setReady(true);
              setExplorer(true);
            },
          );
        } catch (e) {
          console.warn(e);
          setFallback(true);
          setReady(true);
          setExplorer(true);
        }
      })
      .catch(() => {
        setFallback(true);
        setReady(true);
        setExplorer(true);
      });
    return () => {
      cancelled = true;
      controller.current?.destroy();
      controller.current = null;
    };
  }, [places, municipalities, attempt, choose]);
  useEffect(() => {
    controller.current?.filter(filtered);
  }, [filtered, ready]);
  useEffect(() => {
    if (ready) controller.current?.exaggerate(exaggeration);
  }, [exaggeration, ready]);
  useEffect(() => {
    if (ready && !fallback) controller.current?.select(selected);
  }, [selected, ready, fallback]);
  useEffect(() => {
    if (ready) controller.current?.boundaries(boundaries);
  }, [boundaries, ready]);
  useEffect(() => {
    if (ready) controller.current?.labels(labels);
  }, [labels, ready]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setInfo(false);
        setSettings(false);
        setSelected(null);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const reset = () => {
    setSelected(null);
    setQuery('');
    setSector('all');
    controller.current?.home();
  };
  const retry = () => {
    setError('');
    setAttempt((a) => a + 1);
  };
  const displayed = [...filtered].sort((a, b) =>
    query
      ? a.properties.name.localeCompare(b.properties.name, 'ca')
      : b.properties.priority - a.properties.priority ||
        a.properties.name.localeCompare(b.properties.name, 'ca'),
  );
  return (
    <main className="atlas">
      <section
        ref={container}
        className="map-surface"
        aria-label="Cartografia interactiva"
      />
      <div className="map-vignette" />
      <header className="masthead">
        <Link className="brand" href="/" aria-label="Cerdanya 3D, inici">
          <span className="brand-symbol">
            <Mountain size={30} strokeWidth={1.2} />
          </span>
          <span>
            CERDANYA<span className="brand-3d">3D</span>
            <small>ATLES OBERT DEL PIRINEU</small>
          </span>
        </Link>
        <div className="header-middle">
          <span className="live-dot" /> ALTA I BAIXA CERDANYA{' '}
          <span className="header-rule" /> 42° 25′ N · 1° 52′ E
        </div>
        <button
          className="icon-button info-button"
          aria-label="Sobre aquest atles"
          onClick={() => setInfo(true)}
        >
          <Info size={19} />
        </button>
      </header>
      <div className="explorer-anchor">
        <button
          className={`explorer-toggle ${explorer ? 'open' : ''}`}
          onClick={() => setExplorer(!explorer)}
          aria-expanded={explorer}
        >
          <Search size={17} />
          <span>Explora els pobles</span>
          <span className="count-chip">{places.length || '…'}</span>
          <ChevronDown size={16} />
        </button>
        {explorer && (
          <section className="explorer-panel" aria-label="Explorador de pobles">
            <div className="panel-heading">
              <span className="eyebrow">EL TERRITORI, POBLE A POBLE</span>
              <h2>Troba el teu lloc.</h2>
            </div>
            <div className="search-field">
              <Search size={17} />
              <input
                aria-label="Cerca un poble o municipi"
                placeholder="Poble o municipi…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <button
                  aria-label="Neteja la cerca"
                  onClick={() => setQuery('')}
                >
                  <X size={14} />
                </button>
              )}
            </div>
            <div className="sector-tabs" aria-label="Filtra per territori">
              {(['all', 'baixa', 'alta'] as const).map((s) => (
                <button
                  key={s}
                  className={sector === s ? 'active' : ''}
                  aria-pressed={sector === s}
                  onClick={() => setSector(s)}
                >
                  {s === 'all'
                    ? 'Tota la vall'
                    : s === 'baixa'
                      ? 'Baixa'
                      : 'Alta'}
                </button>
              ))}
            </div>
            <div className="results-heading">
              <span>{query ? 'RESULTATS' : 'LOCALITATS'}</span>
              <span>{filtered.length}</span>
            </div>
            <div className="place-list">
              {displayed.map((p) => (
                <button
                  key={p.properties.id}
                  className={`place-row ${selected?.properties.id === p.properties.id ? 'selected' : ''}`}
                  onClick={() => choose(p)}
                >
                  <span className={`place-dot ${p.properties.sector}`} />
                  <span className="place-row-copy">
                    <strong>{p.properties.name}</strong>
                    <small>
                      {p.properties.municipality === p.properties.name
                        ? sectorName(p.properties.sector)
                        : p.properties.municipality}
                    </small>
                  </span>
                  <ArrowUpRight size={15} />
                </button>
              ))}
              {!filtered.length && places.length > 0 && (
                <div className="empty-state">
                  <MapPin size={24} />
                  <p>No hem trobat aquest poble.</p>
                  <button
                    onClick={() => {
                      setQuery('');
                      setSector('all');
                    }}
                  >
                    Mostra tota la vall
                  </button>
                </div>
              )}
            </div>
            <div className="panel-footer">
              <span className="legend-dot baixa" /> Baixa Cerdanya{' '}
              <span className="legend-dot alta" /> Alta Cerdanya
            </div>
          </section>
        )}
      </div>
      {!selected && !fallback && (
        <div className="map-caption">
          <p className="eyebrow">UN TERRITORI. MIL MANERES DE MIRAR-LO.</p>
          <h1>
            La vall, des d’una
            <br />
            <span>altra perspectiva.</span>
          </h1>
          <p>Sobrevola la Cerdanya. Descobreix cada poble.</p>
        </div>
      )}
      {selected && (
        <section
          className="place-detail"
          aria-label={`Fitxa de ${selected.properties.name}`}
          aria-live="polite"
        >
          <button
            className="detail-close icon-button"
            aria-label="Tanca la fitxa"
            onClick={() => {
              setSelected(null);
            }}
          >
            <X size={17} />
          </button>
          <span className="eyebrow">
            <span className={`legend-dot ${selected.properties.sector}`} />
            {sectorName(selected.properties.sector)}
          </span>
          <h1>{selected.properties.name}</h1>
          <p className="municipality-label">
            Terme municipal: {selected.properties.municipality}
          </p>
          <p className="place-category">
            {selected.properties.statisticalKind ? (
              <a
                href={selected.properties.classificationSource!}
                target="_blank"
                rel="noreferrer"
              >
                {selected.properties.statisticalKind} · Idescat ↗
              </a>
            ) : (
              'Localitat · OpenStreetMap'
            )}
          </p>
          <div className="detail-data">
            <div>
              <span>ALTITUD REAL</span>
              <strong>
                {selected.properties.altitude !== null ? (
                  <>
                    {Math.round(selected.properties.altitude).toLocaleString(
                      'ca',
                    )}{' '}
                    <small>m</small>
                  </>
                ) : (
                  <small>No documentada</small>
                )}
              </strong>
            </div>
            <div>
              <span>COORDENADES</span>
              <strong className="coordinates">
                {selected.geometry.coordinates[1].toFixed(4)}° N<br />
                {selected.geometry.coordinates[0].toFixed(4)}° E
              </strong>
            </div>
          </div>
          <a
            href={selected.properties.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="source-link"
          >
            Consulta la font cartogràfica <ArrowUpRight size={14} />
          </a>
        </section>
      )}
      {fallback && (
        <section className="fallback-message">
          <Mountain size={36} />
          <h1>La vall també es pot llegir.</h1>
          <p>
            Aquest dispositiu no ha pogut iniciar el mapa 3D. Pots explorar tots
            els pobles amb el cercador i consultar-ne les fitxes.
          </p>
          <button onClick={retry}>Torna a provar el mapa</button>
        </section>
      )}
      <aside className="map-tools" aria-label="Controls del mapa">
        <button
          className="compass-button"
          onClick={() => controller.current?.north()}
          aria-label="Orienta el mapa al nord"
        >
          <span>N</span>
          <Compass
            size={29}
            strokeWidth={1.1}
            style={{ transform: `rotate(${-position.bearing}deg)` }}
          />
        </button>
        <div className="tool-group">
          <button
            aria-label="Apropa el mapa"
            onClick={() => controller.current?.zoom(1)}
          >
            <Plus size={20} />
          </button>
          <span />
          <button
            aria-label="Allunya el mapa"
            onClick={() => controller.current?.zoom(-1)}
          >
            <Minus size={20} />
          </button>
        </div>
        <button
          className="tool-single"
          aria-label="Torna a la vall"
          onClick={reset}
        >
          <LocateFixed size={21} />
        </button>
        <button
          className={`tool-single ${settings ? 'active' : ''}`}
          aria-label="Opcions del mapa"
          aria-expanded={settings}
          onClick={() => setSettings(!settings)}
        >
          <Layers size={20} />
        </button>
      </aside>
      {settings && (
        <section className="settings-panel">
          <div className="settings-title">
            <SlidersHorizontal size={16} />
            <h2>La teva mirada</h2>
            <button
              aria-label="Tanca les opcions"
              onClick={() => setSettings(false)}
            >
              <X size={16} />
            </button>
          </div>
          <label className="toggle-row">
            <span>Límits municipals</span>
            <input
              type="checkbox"
              checked={boundaries}
              onChange={(e) => setBoundaries(e.target.checked)}
            />
          </label>
          <label className="toggle-row">
            <span>Noms dels pobles</span>
            <input
              type="checkbox"
              checked={labels}
              onChange={(e) => setLabels(e.target.checked)}
            />
          </label>
          <label className="pitch-label">
            Inclinació <span>{Math.round(position.pitch)}°</span>
            <input
              aria-label="Inclinació del mapa"
              type="range"
              min="0"
              max="70"
              value={position.pitch}
              onChange={(e) =>
                controller.current?.pitch(Number(e.target.value))
              }
            />
          </label>
          <button
            className="settings-reset"
            onClick={() => {
              controller.current?.exaggerate(2);
              setExaggeration(2);
              setBoundaries(false);
              setLabels(true);
              reset();
            }}
          >
            <RotateCcw size={14} /> Restableix la vista
          </button>
        </section>
      )}
      <footer className="bottom-bar">
        <div className="view-status">
          <span className="live-dot" />
          {ready ? 'EXPLORACIÓ LLIURE' : 'CARREGANT EL TERRITORI'}
          <span className="position-data">
            {position.lat.toFixed(3)}° N &nbsp; {position.lng.toFixed(3)}° E
          </span>
        </div>
        <div className="terrain-control">
          <Mountain size={19} />
          <label htmlFor="exaggeration">
            Relleu <span>exagerat</span>
          </label>
          <input
            id="exaggeration"
            aria-label="Exageració del relleu"
            type="range"
            min="1"
            max="4"
            step="0.1"
            value={exaggeration}
            onChange={(e) => setExaggeration(Number(e.target.value))}
          />
          <output htmlFor="exaggeration">{exaggeration.toFixed(1)}×</output>
        </div>
        <button className="home-button" onClick={reset}>
          <ArrowDownLeft size={15} /> Torna a la vall
        </button>
      </footer>
      {!ready && !fallback && (
        <output className="loading-indicator">
          <span className="loading-ring" /> Preparant el relleu de la vall…
        </output>
      )}
      {error && (
        <div className="error-toast" role="alert">
          <p>{error}</p>
          <button onClick={retry}>Torna-ho a provar</button>
          <button aria-label="Tanca l’avís" onClick={() => setError('')}>
            <X size={15} />
          </button>
        </div>
      )}
      <div className="gesture-hint">
        Arrossega per explorar <span>·</span> ⌥ Option + arrossega per orbitar{' '}
        <span>·</span> Roda per apropar
      </div>
      {info && (
        <div className="modal-backdrop">
          <dialog
            ref={dialogRef}
            className="about-modal"
            aria-labelledby="about-title"
            onCancel={() => setInfo(false)}
            onClose={() => setInfo(false)}
          >
            <button
              className="detail-close icon-button"
              autoFocus
              aria-label="Tanca"
              onClick={() => setInfo(false)}
            >
              <X size={19} />
            </button>
            <Mountain size={36} strokeWidth={1} />
            <p className="eyebrow">CARTOGRAFIA PER DESCOBRIR</p>
            <h2 id="about-title">Una vall que ens uneix.</h2>
            <p>
              Cerdanya 3D és un atles per conèixer els pobles de l’Alta i la
              Baixa Cerdanya. Una mirada a banda i banda de la frontera, amb els
              noms en català.
            </p>
            <div className="about-stats">
              <span>
                <strong>{places.length}</strong> localitats
              </span>
              <span>
                <strong>{municipalities?.features.length}</strong> termes
                municipals
              </span>
            </div>
            <h3>Localitats i termes municipals</h3>
            <p>
              Els noms suspesos identifiquen localitats: pobles, viles i altres
              assentaments habitats. No són tots municipis. Els límits dibuixen
              termes municipals —municipis al sud i comunes al nord—, cadascun
              dels quals pot contenir diverses localitats.
            </p>
            <p>
              La fitxa indica «nucli de població» o «entitat singular de
              població» només quan hi ha correspondència documentada amb
              Idescat. Una entitat singular pot incloure nuclis i població
              disseminada. A la resta de punts s’utilitza «localitat», sense
              equiparar la classificació d’OpenStreetMap amb una categoria
              estadística oficial.
            </p>
            <h3>Una altra escala del paisatge</h3>
            <p>
              El relleu s’exagera entre 1× i 4× per llegir millor les muntanyes.
              Les altituds de les fitxes són reals i no s’exageren. Les
              fotografies poden tenir dates i tonalitats diferents.
            </p>
            <h3>Fonts i crèdits</h3>
            <p>
              Ortofotografia:{' '}
              <a href="https://www.icgc.cat" target="_blank" rel="noreferrer">
                ICGC, CC BY 4.0
              </a>{' '}
              i{' '}
              <a
                href="https://geoservices.ign.fr"
                target="_blank"
                rel="noreferrer"
              >
                IGN France, Licence Ouverte
              </a>
              . Relleu:{' '}
              <a
                href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md"
                target="_blank"
                rel="noreferrer"
              >
                Mapzen Terrain Tiles / SRTM
              </a>
              . Localitats:{' '}
              <a
                href="https://www.openstreetmap.org/copyright"
                target="_blank"
                rel="noreferrer"
              >
                OpenStreetMap, ODbL
              </a>
              ; contrast amb Idescat i el nomenclàtor de l’IEC. Límits
              francesos: API Découpage administratif, Licence Ouverte.
            </p>
            <p className="about-note">
              Àmbit històric ampli, incloent-hi els municipis del coll de la
              Perxa. Llívia es classifica a la Baixa Cerdanya per adscripció
              administrativa. Catàleg consultat el setembre de 2026.
            </p>
            <a className="download-data" href="/data/places.geojson" download>
              Descarrega el catàleg obert <ArrowUpRight size={16} />
            </a>
          </dialog>
        </div>
      )}
    </main>
  );
}
