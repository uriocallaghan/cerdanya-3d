# Cerdanya 3D

Un atles navegable de l’Alta i la Baixa Cerdanya. Ortofotografia real, relleu exagerat i topònims suspesos sobre cada poble.

**Web pública:** https://cerdanya.uriocallaghan.com  
**Codi privat:** https://github.com/uriocallaghan/cerdanya-3d

## Desenvolupament

Node.js 22.13 o superior i npm.

```sh
npm ci
npm run dev
```

Obre l’adreça indicada pel servidor. `npm run build` genera una exportació estàtica a `dist/client`. No s’executa cap servidor d’aplicació a producció, ni es necessiten comptes, claus cartogràfiques o variables d’entorn.

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

`lint` verifica `app` i `lib`; els components de la plantilla shadcn es conserven sense modificar però no s’utilitzen ni s’inclouen al visor. MapLibre es carrega en un fragment asíncron, demanat tan bon punt s’avalua la pàgina i no després de la hidratació. L’únic tipus de lletra, Inter variable, es serveix localment.

## Explorar

Tots els gestos mantenen el punt del terreny que toques sota el cursor o els dits, també amb relleu. Arrossega per moure’t; la roda, el pessic del trackpad o el doble clic fan zoom cap al cursor (Maj + doble clic allunya). Clic dret, Ctrl o Option (Alt) i arrossegament orbiten sobre el punt sota el cursor: de costat gira, amunt i avall inclina. Arrossegar començant damunt d’un nom també mou el mapa. En dispositius tàctils un dit desplaça, dos dits pessiguen, giren i desplacen alhora al voltant del seu punt mig, i dos dits que llisquen junts amunt o avall inclinen la càmera. En deixar anar, el moviment continua per inèrcia i s’atura amb un toc. El doble toc apropa, el toc amb dos dits allunya i el doble toc mantingut i arrossegat fa zoom amb un sol dit. El mapa admet les fletxes i les tecles de zoom; la inclinació també té un control explícit a les opcions.

Cerca noms de pobles, municipis o variants franceses, amb accents o sense; primer surten els noms que comencen pel que s’ha escrit. Les fitxes mostren l’altitud real només quan està documentada a la font, independentment de l’exageració visual (1–3×), i porten a Google Maps per arribar-hi o comparteixen un enllaç directe al poble. «Torna a la vall» restableix la càmera i els filtres. El botó 2D/3D alterna la vista plana des de dalt i la vista en relleu, i la brúixola només apareix quan el mapa no mira al nord.

## Interfície

Pensada primer per al telèfon. El mapa ocupa tota la pantalla; a sobre només hi ha el nom, una columna de controls a dalt a la dreta i un full inferior que s’arrossega amb el dit, com als mapes del sistema. El full té tres alçades —recollit (cercador), mig (fitxa d’un poble, estils) i sencer (resultats, informació)— i, en deixar-lo anar, s’atura a la més propera tenint en compte la velocitat del gest. Només s’anima amb `transform`, de manera que arrossegar-lo no recalcula cap disseny ni redimensiona el mapa. A partir de 900 px d’amplada el full es converteix en un panell flotant a l’esquerra i apareixen els botons de zoom.

Un sol tipus de lletra, un sol color de tinta i superfícies blanques opaques: cap `backdrop-filter`, perquè un desenfocament damunt d’un canvas WebGL s’ha de recalcular a cada fotograma. L’estat del mapa (estil i poble seleccionat) viu a l’URL (`#mapa=nevada&lloc=node/…`), així que qualsevol vista es pot compartir. Els noms i les tiges eviten les zones que tapa la interfície: la pàgina informa el mapa de l’alçada del full i dels rectangles dels controls, i un vol cap a un poble el centra en l’espai que queda lliure.

## Quaranta maneres de somiar la vall

`lib/looks.ts` defineix quaranta estils il·lustrats —la Cerdanya com un llibre de contes, verda, pastoral i una mica irreal— i un de fotogràfic, Nevada. Tots es barregen amb els mateixos ingredients, de manera que canviar d’estil només canvia propietats de pintura i visibilitat, sense reconstruir l’estil:

- **Cel**: un degradat del zenit a l’horitzó, amb núvols suaus o estrelles, pintat per la pàgina darrere del mapa. El canvas és transparent on no hi ha terreny, així que la vall sura en el cel com una illa. La boira atmosfèrica de MapLibre esvaeix la banda llunyana com ho faria la distància en un quadre.
- **Rentats de color** per altitud (`color-relief`), per sota i per sobre de la fotografia, suaus (`wash`) o en tintes planes (`cel`, `bands`).
- **Fotografia**: la mateixa ortofoto, però en els estils pintats només fa de textura: dessaturada, translúcida damunt d’un rentat i, amb `soft`, aturada a z12 i ampliada, de manera que es llegeix com una pinzellada i no com un detall.
- **Ombrejat** (`hillshade`) amb llum càlida i ombra freda, cadascuna del seu color.
- **Paper i sol**: una textura de gra (`public/paper.webp`, de `scripts/make-paper.mjs`) i una resplendor de llum, en capes CSS damunt del canvas i per sota dels noms. Un estil que no les fa servir no les renderitza.
- **Terra**: els costats de l’illa (la paret on el relleu cau fins a 0 m) prenen un sol color terrós barrejat amb la boira de cada estil, i fan de traç de contorn vist des de dalt.

El color i l’ombra no llegeixen les tessel·les del terreny sinó `public/tiles/v2/inset`, el mateix DEM tallat tres píxels dins del contorn (`node scripts/bake-relief.mjs`, després de `bake-map.mjs`). L’ombrejat calcula cada pendent amb els píxels veïns: si el relleu caigués just al contorn, o sis píxels enfora com el del terreny, ombrejaria la paret i la deixaria plena d’estries. Un estil que deixa veure la fotografia translúcida necessita sempre un rentat opac a sota, o es veurien les vores internes de les tessel·les del terreny.

Les miniatures del selector (`public/looks/*.webp`) són captures reals de cada estil i només es descarreguen en obrir-lo. `?debug` a l’adreça exposa el mapa a la consola com a `map`, per provar capes i colors.

## Vint-i-cinc propostes il·lustrades

`public/propostes/` és una galeria de vint-i-cinc pàgines independents, cadascuna la mateixa vall dibuixada amb un motor diferent: maqueta en three.js, motor de cel·luloide en WebGL2, pintura precuinada, vòxels, pixel art, tauler hexagonal en SVG, simulació d’aquarel·la, pinzellades com a geometria, panorama de 360°, llibre desplegable, herba instanciada, feltre, còmic vectorial, puntillisme, viatge amb scroll, brodat, planeta, ceres, origami, mapa de joc de rol i d’altres. Són fitxers estàtics, sense compilació ni dependències compartides; només llegeixen `/tiles/v2` i `/data`. Les que couen dades fora de línia tenen el seu script a `scripts/propostes/<nom>/`.

`scripts/propostes/master.json` és la llista completa (nom, tècnica, una línia) i `scripts/propostes/publish.mjs` afegeix una proposta a la galeria amb la seva captura: `node scripts/propostes/publish.mjs nom=/camí/a/la/captura.png`. Es van construir en paral·lel i s’han comprovat només amb Chrome sense pantalla, no en telèfons reals. La galeria és per triar-ne una direcció; la triada s’ha d’integrar després a l’atles.

Les línies de les tiges i les etiquetes comparteixen coordenades Mercator i elevació consultada al mateix model de terreny. Aquesta consulta ja inclou l’exageració. Les etiquetes es projecten a pantalla amb la matriu del mapa i es descarten si col·lideixen; la seleccionada té prioritat fins i tot quan es canvia el filtre. El control de relleu atura primer qualsevol vol per no mantenir una interpolació d’elevació obsoleta.

## Dades i actualització

`public/data/places.geojson` conté 160 localitats. `municipalities.geojson` conté 44 termes municipals. La política territorial, les llicències i les fonts es documenten a `public/data/sources.json`, accessible públicament. Cada poble inclou l’enllaç a l’element original; les variants estadístiques es mantenen com a àlies de cerca.

Es conserva una fotografia de les fonts a `data/sources` i el contrast amb Idescat a `data/official-nuclei.json`. Per reproduir el catàleg sense cap crida externa:

```sh
node scripts/build-data.mjs
npm test
```

Per actualitzar les fonts, executa `python3 scripts/fetch-sources.py`. Després revisa els canvis de `data/sources` abans de reconstruir. El nomenclàtor d’Idescat es consulta municipi a municipi; `python3 scripts/fetch-idescat.py` desa la resposta a `work/idescat`, i `python3 scripts/audit-data.py` actualitza la referència i enumera les discrepàncies. Cal revisar els casos de població disseminada i les masies, no eliminar un poble només perquè una etiqueta OSM tingui població zero. La llista de municipis de l’àmbit històric està fixada al generador i s’ha de revisar explícitament si canvia l’abast.

Les proves validen totes les coordenades contra els polígons municipals, els 17 municipis de la Baixa Cerdanya, els nuclis compactes habitats d’Idescat, el cas de Llívia, els àlies i els duplicats. La cobertura de nuclis petits francesos és la d’OSM en la data de consulta; no s’afirma una exhaustivitat estadística transfronterera.

## Publicació

`.openai/hosting.json` vincula aquest projecte amb Sites i declara `dist/client` com a sortida estàtica. Compila, crea un commit i puja el mateix codi a GitHub i al repositori de fonts de Sites; desa una versió amb l’arxiu estàtic i publica aquesta versió al lloc existent. No cal crear un altre Site. Les credencials temporals de Sites no s’han de desar a fitxers ni a la configuració de Git.

GitHub Actions verifica tipus, lint, proves i compilació a cada push i pull request. La publicació a Sites és separada de la CI.

## Llicències

El codi de l’aplicació es manté privat, sense concessió de llicència pública. Això no restringeix les dades: el catàleg derivat d’OSM es distribueix públicament sota ODbL 1.0, els límits IGN sota Licence Ouverte 2.0, i les imatges ICGC sota CC BY 4.0. La fotografia regional fins a z14 i el relleu es redistribueixen, amb atribució, dins de `public/tiles`; les fotografies més properes es carreguen dels proveïdors. Consulta les atribucions dins del visor i `public/data/sources.json`.

## Contorn i categories

El visor retalla les fonts amb el mateix contorn municipal. La base regional es retalla en preparar el projecte; només les fotografies de detall es componen i retallen durant l’ús. Fora del contorn, el DEM queda a zero metres i el fons és uniforme. Un marge tècnic de sis píxels al DEM manté la caiguda fora de l’ortofoto per evitar textures estirades. La càmera queda limitada a l’entorn immediat del territori.

Els límits municipals només es ressalten en passar-hi el cursor amb la capa activada; seleccionar una localitat no emplena el municipi. Les fitxes distingeixen localitats, termes municipals i categoria estadística. `statisticalKind` i `classificationSource` només incorporen la categoria d’Idescat quan existeix una correspondència documentada. «Localitat» és una denominació cartogràfica general, no una categoria estadística ni un sinònim de municipi. Vegeu les [definicions d’Idescat](https://www.idescat.cat/codis/?id=50&n=22&inf=m).

## Càrrega estable i moviment

`public/tiles/v2` inclou el relleu regional fins a z11 i una piràmide d’ortofotografia fins a z14, totes dues en WebP. La vista general i els primers apropaments es carreguen des del mateix origen del visor, sense consultar ICGC/IGN en directe. Per renovar aquesta fotografia regional: `node scripts/bake-map.mjs` (cal `cwebp`, de libwebp). El generador conserva els originals descarregats a `work/upstream`, respecta el mateix contorn en tots els nivells i desa la procedència al manifest. La primera execució requereix connexió; les següents reutilitzen aquests originals. Per obtenir imatges noves, renova la memòria cau abans de reconstruir, i publica-ho en una carpeta `v3`: les tessel·les es serveixen amb memòria cau permanent (`public/_headers`), de manera que un camí no pot canviar mai de contingut.

L’angle de visió segueix la inclinació: 58° (52° en pantalles petites o tàctils) quan la càmera es decanta sobre la vall, i 20° quan la mira de dalt. Un angle ample mirant a plom ensenya el flanc de cada muntanya allunyada del centre, de manera que la vall es llegeix com un bol vist des de dins en lloc d’un mapa vist des de fora; un teleobjectiu ho aplana, i a 20° la vista ja és pràcticament ortogràfica. El canvi es fa un cop per fotograma, dins de l’informe de càmera que ja hi havia.

El terra de zoom també té en compte el zoom al qual tot el territori cap a la finestra mirant a plom. Al telèfon, la vall és més ampla que la pantalla molt abans del terra anterior: sense això, des de dalt la Cerdanya quedava tallada pels costats i el botó d’allunyar ja no feia res.

La inclinació arriba a 85° a l’escriptori i a 80° en pantalles petites o tàctils, el màxim que la projecció de MapLibre encara sosté. El control d’inclinació llegeix aquest límit del mapa en comptes de portar-ne un de propi, que abans oferia 70° on el mapa en retallava a 62. Una vista rasant multiplica les tessel·les de relleu en vol: mesurat amb un arrossegament, la CPU per fotograma puja de 5,7 ms a 55° a 11,1 ms a 85° a 800×1064, i de 2,9 a 6,9 ms a 375×812. Els 60 fps es mantenen a totes dues. Passats els 80° la vall es veu gairebé de perfil i la retalla el límit de les dades.

El relleu fa servir una resolució fixa: DEM z11 i malla z12 (MapLibre busca el DEM al nivell de malla menys un). Les bases dels marcadors consulten aquesta mateixa malla i conserven l’última elevació vàlida durant un canvi. No s’identifica l’elevació del model amb l’altitud documental de la fitxa.

El mapa es mostra tan bon punt arriben el relleu i la fotografia regional, que viatgen amb el visor; no espera les fotografies de detall. Aquestes formen una capa a part, a partir de z15, damunt la regional, que només comença a demanar tessel·les quan el mapa ja és a la pantalla, perquè una tessel·la lenta no retingui la vista general. Les fotografies de detall d’ICGC venen del seu WMTS en memòria cau (JPEG ja tallat, ~25 KB) i les d’IGN del WMTS de la Géoplateforme; al costat de la frontera, la d’ICGC es retalla al seu costat perquè pinta França de blanc. Es componen abans d’entrar al mapa, amb una transició de 500 ms. Una cua compartida limita la concurrència a vuit tessel·les i la memòria cau a 32 MB; cancel·la el treball quan perd l’últim consumidor. Si falla el detall, es manté la fotografia regional en lloc d’un buit. «Torna-ho a provar» reconstrueix la font i permet recuperar el detall.

La càmera obre amb un camp de visió vertical de 58° (52° en pantalles petites o tàctils) en lloc dels 36,87° de MapLibre, per guanyar profunditat. El zoom conserva l’escala al centre de la vista, de manera que un angle més ample mostraria proporcionalment més terreny al voltant; el zoom inicial ho compensa amb `log2(tan(fov/2) / tan(36,87°/2))` i la vall segueix enquadrada igual, només amb més relleu. El nombre de noms simultanis surt de l’àrea de la finestra —un per cada 9.000 px², entre 18 i 110— en lloc d’un sostre fix de 34 i 16; qui mana de debò és la prova de col·lisió, que demana 4 px de marge a un nom entrant i en perdona 5 a un que ja hi era. A 800×1064 es dibuixen 44 noms i a 375×812, 21. Les etiquetes mantenen el conjunt visible mentre es navega i es redistribueixen després d’una pausa, amb preferència pels noms que ja eren visibles i un marge extra per als entrants. Textos, línies i punts comparteixen el mateix fos, i canvien de tinta (clara o fosca) amb l’estil. Totes les animacions de la interfície són CSS; es respecta la preferència de moviment reduït.

## Rendiment del visor

El DEM conserva z11 i la malla z12. Cada fotograma d’un moviment de càmera dibuixa la malla de terreny tres vegades —profunditat, coordenades de selecció i imatge—, de manera que les seves subdivisions decideixen la major part del cost de GPU. A l’escriptori se’n mantenen 128, que és la resolució del DEM; en pantalles petites o tàctils es redueixen a 64, perquè un quad de dos píxels no es pot veure i la mesura dona 3,99 M de triangles per fotograma contra 1,13 M. Cal fixar-ho abans del primer fotograma: la malla es construeix un sol cop i es memoritza. Les dues passades que alimenten la selecció —profunditat i coordenades— només es refresquen quan algú les llegeix. Tenen un únic lector cadascuna: `terrain.pointCoordinate`, darrere d’`unproject` i `queryRenderedFeatures`, que ja les refresca ell mateix abans de llegir-les, i l’opacitat dels `Marker`, que aquest atles no fa servir. Durant un moviment animat —un vol, els botons de zoom, la inèrcia d’un llançament— ningú no les mira, i refrescar-les és feina perduda: de 57,5 dibuixos de malla per fotograma a 19. Amb el ratolí movent-se damunt del mapa durant el vol, 49,1: els lectors paguen el refresc quan el necessiten. Un arrossegament conserva el refresc per fotograma, perquè allà cada esdeveniment de punter desprojecta i en pagaria un de propi.

Cada fotograma, per a cada tessel·la de font visible, MapLibre recorre totes les tessel·les de relleu dibuixables i construeix una matriu 4×4 nova per a cada parella: dos `Float32Array`/`Float64Array` i un clon d’identificador per parella. Amb una cinquantena de cada mena són uns quants milers d’objectes per fotograma, i el perfil ho situava en gairebé la meitat del temps de CPU del fotograma (`_getTerrainCoordsForRegularTile`). Les matrius només depenen dels dos identificadors, de manera que `getTerrainCoords` es memoritza mentre el conjunt de tessel·les dibuixables no canviï; quan canvia, es llença tota la memòria cau. La llista `_renderableTilesKeys` també es poda amb `hasTile`, perquè no és la mateixa llista que `getRenderableTiles` i és la que recorre aquest bucle. Mesurat amb un arrossegament de 120 fotogrames: **31 ms → 16 ms de CPU per fotograma a 800×1064** i **8,1 ms → 4,0 ms a 375×812**. Com l’adaptador de les passades de selecció, s’ha de reverificar en actualitzar MapLibre.

La fotografia es pinta en una textura per tessel·la de terreny i la malla es dibuixa amb aquestes textures. MapLibre en guarda 30, i la vista inicial ja en té 46: el pool desbordava a cada fotograma i les repintava totes de zero, unes cinquanta milions de píxels, en lloc de reutilitzar-les. `configureTerrain` el substitueix per un de 96, amb textures de 512 × densitat del canvas (768 px a l’escriptori, 640 al telèfon) en lloc de 1024, que ocupa menys memòria de vídeo que l’original; també allibera el pool que MapLibre deixa orfe a cada `setTerrain`, és a dir, cada cop que es mou el control de relleu. Mesurat amb un arrossegament a Chrome (Apple M3, 1440×900 a 2×): de 287 a 48 dibuixos i de 40 a 2 repintats de textura per fotograma, i de 50 fps amb fotogrames de 33 ms a 60 fps estables. A 390×844 amb la CPU quatre vegades més lenta, de 42 a 57 fps. El ressaltat dels municipis consulta les entitats sota el cursor un cop per fotograma i només amb la capa activada i el mapa quiet: cada consulta sobre relleu redibuixa i llegeix de la GPU els búfers de selecció.

Càrrega amb 4G simulat (12 Mb/s, 70 ms): totes les tessel·les de la vista inicial arriben en 2,2 s en lloc de 7,9 s a l’escriptori, i 1,9 s en lloc de 5,8 s al telèfon; de 7 MB a 0,85 MB. El relleu i la fotografia regional van directament a MapLibre des de la CDN, sense la cua de quatre peticions que comparteixen les fotografies de detall, i en WebP: el relleu sense pèrdua i arrodonit al metre (de 146 KB a 34 KB per tessel·la), la fotografia amb pèrdua (de 140 KB a 18 KB). Les dues fitxes del catàleg es demanen amb l’HTML (`preload`) en lloc d’esperar la hidratació.

MapLibre 5.21 limita les descàrregues amb `bounds`, però el gestor de terreny també genera malles buides fora d’aquest àmbit. `configureTerrain` filtra aquestes malles amb `source.hasTile` abans dels passos de dibuix i composició de textures. S’aplica a cada esdeveniment `terrain`, també quan canvia l’exageració, i és idempotent per gestor. Cal verificar aquest adaptador en actualitzar MapLibre.

El context WebGL prescindeix de multisampling i limita la densitat del canvas a 1,5, o a 1,25 en pantalles petites o tàctils; els textos i controls mantenen la resolució nativa del navegador. Els noms dels pobles i les seves tiges els dibuixa una capa WebGL pròpia (`lib/stems.ts`): un programa, un VAO i dues crides de dibuix per a tot el conjunt. Les altituds dels noms es memoritzen fins que canvia el DEM o l’exageració, i les lectures temporàriament buides es tornen a intentar. Els controls de càmera s’actualitzen un cop per fotograma i només quan un valor arrodonit canvia, fora de l’estat de React, de manera que desplaçar el mapa no en redibuixa la interfície. La brúixola i el botó 2D/3D llegeixen un sol valor de la càmera cadascun, de manera que un desplaçament no els torna a pintar si l’orientació o la inclinació no canvien.

MapLibre embolcalla cada esdeveniment tàctil o de ratolí que veu en un objecte amb el lloc geogràfic de cada dit (`map.unproject`). Amb relleu, trobar-lo vol dir tornar a dibuixar la malla del terreny dues vegades més —profunditat i coordenades— si la càmera s’ha mogut, i després aturar la canonada per llegir un píxel de la GPU. Els gestos mouen la càmera a cada `touchmove`, així que un pessic pagava tres lectures per esdeveniment; en una GPU de telèfon, que dibuixa per tessel·les, cada lectura buida tota la feina pendent del fotograma. Ningú no llegeix aquestes coordenades: els gestos fixen el terra directament al terreny un cop per gest i el doble toc consulta el terreny pel seu compte. Ara els esdeveniments reben la resposta barata, el pla que passa pel centre de la vista. Mesurat a 390×844 amb el mateix arrossegament i el mateix pessic: de 365 a 5 lectures de GPU, de ~580 a 9, i de ~70 a ~41 crides de dibuix per fotograma.

Cada passada que dibuixa una tessel·la del terreny també demana al terreny les seves dades d’elevació: una cerca de la tessel·la DEM que la cobreix i una matriu 4×4 nova. MapLibre 5.21 les vol memoritzar, però escriu la memòria cau amb una clau i la llegeix amb una altra, i no encerta mai; `configureTerrain` les conserva fins que canvia el conjunt de tessel·les o n’arriba una de nova. Les fotografies de detall que s’han de compondre (a la vora del territori i a la frontera) passen a MapLibre com a `ImageBitmap`, en lloc de codificar-les en PNG o JPEG només perquè les torni a descodificar: 10–20 ms menys de fil principal per tessel·la en un telèfon.

L’HTML comença a baixar el relleu z10–z11 de tota la vall i, al telèfon, les fotografies de la vista inicial, amb prioritat baixa, abans que arribi el codi del mapa; MapLibre les troba després a la memòria cau (mesurat: les 23 tessel·les de relleu que demana surten totes de la memòria cau). El codi del mapa es demana quan s’avalua la pàgina, no després d’hidratar-la. El fragment de la pàgina passa de 190 KB a 20 KB: sense Motion, sense una segona còpia de les descripcions (ja són al catàleg) i amb un sol tipus de lletra.

Diagnòstic del 7 de setembre de 2026, rotació constant de 90° durant quatre segons, al mateix navegador: 361 × 764, de 36 FPS i 158 malles a 60 FPS i 49 malles; 1440 × 900, de 33 FPS amb malles limitades però multisampling actiu a 60 FPS sense multisampling. La interfície completa va donar 52–60 FPS i 60 FPS després de passar el relleu a 4×. La consulta de terreny va baixar d’unes 162 lectures per fotograma a 2 (les consultes pròpies de la càmera). Són mesures locals, no una garantia per a qualsevol dispositiu.
