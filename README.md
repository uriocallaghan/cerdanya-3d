# Cerdanya 3D

Un atles navegable de l’Alta i la Baixa Cerdanya. Ortofotografia real, relleu exagerat i topònims suspesos sobre cada poble.

**Web pública:** https://cerdanya-3d.uri-ocallaghan.chatgpt.site  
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

`lint` verifica `app` i `lib`; els components de la plantilla shadcn es conserven sense modificar però no s’utilitzen ni s’inclouen al visor. MapLibre es carrega en un fragment asíncron. Els tipus de lletra es serveixen localment.

## Explorar

Arrossega per moure’t, roda o pessiga per al zoom, Option (Alt) i arrossegament per orbitar sobre el punt sota el cursor; clic dret i arrossegament també permet girar o inclinar. En dispositius tàctils també es pot girar amb dos dits. El mapa admet les fletxes i les tecles de zoom; la inclinació també té un control explícit a les opcions.

Cerca noms de pobles, municipis o variants franceses, amb accents o sense. Les fitxes mostren l’altitud real només quan està documentada a la font, independentment de l’exageració visual (1–4×). «Torna a la vall» restableix la càmera i els filtres; «Restableix la vista» també retorna les capes i l’exageració als valors inicials.

Les línies dels marcadors i les etiquetes comparteixen coordenades Mercator i elevació consultada al mateix model de terreny. Aquesta consulta ja inclou l’exageració. Les etiquetes es projecten a pantalla amb la matriu del mapa i es descarten si col·lideixen; la seleccionada té prioritat fins i tot quan es canvia el filtre. El control de relleu atura primer qualsevol vol per no mantenir una interpolació d’elevació obsoleta.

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

El codi de l’aplicació es manté privat, sense concessió de llicència pública. Això no restringeix les dades: el catàleg derivat d’OSM es distribueix públicament sota ODbL 1.0, els límits IGN sota Licence Ouverte 2.0, i les imatges ICGC sota CC BY 4.0. Les imatges es carreguen dels proveïdors; no es redistribueixen en aquesta repo. Consulta les atribucions dins del visor i `public/data/sources.json`.

## Contorn i categories

El visor retalla les fonts amb el mateix contorn municipal. La base regional es retalla en preparar el projecte; només les fotografies de detall es componen i retallen durant l’ús. Fora del contorn, el DEM queda a zero metres i el fons és uniforme. Un marge tècnic de sis píxels al DEM manté la caiguda fora de l’ortofoto per evitar textures estirades. La càmera queda limitada a l’entorn immediat del territori.

Els límits municipals només es ressalten en passar-hi el cursor amb la capa activada; seleccionar una localitat no emplena el municipi. Les fitxes distingeixen localitats, termes municipals i categoria estadística. `statisticalKind` i `classificationSource` només incorporen la categoria d’Idescat quan existeix una correspondència documentada. «Localitat» és una denominació cartogràfica general, no una categoria estadística ni un sinònim de municipi. Vegeu les [definicions d’Idescat](https://www.idescat.cat/codis/?id=50&n=22&inf=m).

## Càrrega estable i moviment

`public/tiles/v1` inclou el relleu regional i una piràmide d’ortofotografia fins a z12. La vista general es carrega des del mateix origen del visor, sense consultar ICGC/IGN en directe. Per renovar aquesta fotografia regional: `node scripts/bake-map.mjs`. El generador conserva els originals descarregats a `work/upstream`, respecta el mateix contorn en tots els nivells i desa la procedència al manifest. La primera execució requereix connexió; les següents reutilitzen aquests originals. Per obtenir imatges noves, renova la memòria cau abans de reconstruir.

El relleu manté sempre el DEM al seu zoom màxim, z11. La graella de malles segueix la càmera entre z11 i z12 i la subdivisió de cada malla la compensa (240 cel·les a z11, 128 a z12), de manera que el terreny es mostreja cada 60 m aproximadament a qualsevol distància. Les bases dels marcadors consulten aquesta mateixa malla i conserven l’última elevació vàlida durant un canvi. No s’identifica l’elevació del model amb l’altitud documental de la fitxa.

Les fotografies de detall d’IGN i ICGC es componen abans d’entrar al mapa, amb una transició de 500 ms. La composició entra a MapLibre com a `ImageBitmap`, sense codificar-la a PNG i tornar-la a descodificar. Una cua compartida limita la concurrència a quatre tessel·les i la memòria cau a 32 MB per a les peticions externes; cancel·la el treball quan perd l’últim consumidor. Les tessel·les incloses al lloc no hi passen: són immutables i ja les guarda el navegador. Si falla el detall, es manté la fotografia regional en lloc d’un buit. «Torna-ho a provar» reconstrueix la font i permet recuperar el detall.

Les etiquetes mantenen el conjunt visible mentre es navega i es redistribueixen després d’una pausa, amb preferència pels noms que ja eren visibles i un marge extra per als entrants. Textos, línies i punts comparteixen el mateix fos. La UI flota als laterals sobre un mapa de pantalla completa, sense canviar-ne la mida; Motion anima l’entrada/sortida dels panells i els resultats, i CSS anima els controls. Es respecta la preferència de moviment reduït.

## Rendiment del visor

Cada malla de terreny costa una composició de textura més tres passades de dibuix (profunditat, coordenades i superfície), de manera que el nombre de malles és el que domina el cost per fotograma. La vista de la vall en fa servir 16 en lloc de 42: `configureTerrain` fixa la graella entre z11 i z12 i descarta les malles que no toquen cap terme municipal, perquè els `bounds` són un rectangle dibuixat al voltant d’una vall diagonal i els seus angles no contenen res. Amb 16 malles també s’entra dins del dipòsit de 30 textures de MapLibre, i això és el que permet que les textures sobrevisquin d’un fotograma al següent en comptes de refer-se cada vegada. Cal verificar aquests adaptadors en actualitzar MapLibre.

Les capes de límits municipals no es dibuixen mentre no s’activen. MapLibre no pot demostrar que una opacitat derivada de l’estat d’un element valgui zero, de manera que una capa de farciment transparent es dibuixaria dins de cada textura de terreny a cada fotograma; per això la visibilitat es controla explícitament.

El terreny i la fotografia general es descarreguen des de la seva pròpia URL, sense passar per cap protocol, i les tessel·les no caduquen mai. Els pals i els punts dels noms es dibuixen amb un programa WebGL propi d’un centenar de línies, amb un sol buffer intercalat: substitueix Three.js i estalvia unes 122 kB comprimides al fragment del mapa. Cada fotograma reutilitza els mateixos buffers i no reserva memòria; les posicions Mercator i l’escala d’altitud de cada localitat es calculen una sola vegada.

El bucle d’etiquetes només escriu a l’element del DOM el valor que canvia, i només promou a capa de composició els noms visibles. Les altituds es memoritzen per tessel·la del DEM: l’arribada d’una tessel·la només invalida les localitats que hi són a sobre, i un canvi d’exageració les invalida totes. Els indicadors de càmera s’alimenten d’una subscripció pròpia, de manera que desplaçar-se pel mapa —que no altera ni el gir ni la inclinació— no torna a dibuixar la interfície. El context WebGL prescindeix de multisampling i limita la densitat del canvas a 1,5. Els panells animen opacitat i posició, sense redimensionar el canvas ni desenfocar el mapa a cada fotograma.

Diagnòstic del 7 de setembre de 2026, arrossegament continu de quatre segons a 1440 × 900 amb un renderitzador per programari (SwiftShader), que amplifica el cost de dibuix i no representa cap GPU real; serveix per comparar les dues versions, no per anunciar FPS. Crides de dibuix per fotograma: de 291 a 40. Temps de fotograma mitjà: de 3.083 ms a 800 ms. En repòs, de repintats continus a cap crida de dibuix. Memòria de JavaScript en acabar: de 36,5 MB a 29,7 MB. JavaScript del client comprimit: de 572 kB a 440 kB. Són mesures locals, no una garantia per a cap dispositiu.
