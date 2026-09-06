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

`lint` verifica `app` i `lib`; els components de la plantilla shadcn es conserven sense modificar però no s’utilitzen ni s’inclouen al visor. MapLibre i Three.js es carreguen en un fragment asíncron. Els tipus de lletra es serveixen localment.

## Explorar

Arrossega per moure’t, roda o pessiga per al zoom, Option (Alt) i arrossegament per orbitar sobre el punt sota el cursor; clic dret i arrossegament també permet girar o inclinar. En dispositius tàctils també es pot girar amb dos dits. El mapa admet les fletxes i les tecles de zoom; la inclinació també té un control explícit a les opcions.

Cerca noms de pobles, municipis o variants franceses, amb accents o sense. Les fitxes mostren l’altitud real només quan està documentada a la font, independentment de l’exageració visual (1–4×). «Torna a la vall» restableix la càmera i els filtres; «Restableix la vista» també retorna les capes i l’exageració als valors inicials.

Les línies Three.js i les etiquetes comparteixen coordenades Mercator i elevació consultada al mateix terreny. Aquesta consulta ja inclou l’exageració. Les etiquetes es projecten a pantalla amb la matriu del mapa i es descarten si col·lideixen; la seleccionada té prioritat fins i tot quan es canvia el filtre. El control de relleu atura primer qualsevol vol per no mantenir una interpolació d’elevació obsoleta.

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

El visor retalla les tres fonts amb el mateix contorn municipal. Les tessel·les completament exteriors es resolen localment; les que travessen el límit es descarreguen i s’emmascaren. Fora del contorn, el DEM queda a zero metres i el fons és uniforme. Un marge tècnic de sis píxels al DEM manté la caiguda fora de l’ortofoto per evitar textures estirades. La càmera queda limitada a l’entorn immediat del territori.

Els límits municipals només es ressalten en passar-hi el cursor amb la capa activada; seleccionar una localitat no emplena el municipi. Les fitxes distingeixen localitats, termes municipals i categoria estadística. `statisticalKind` i `classificationSource` només incorporen la categoria d’Idescat quan existeix una correspondència documentada. «Localitat» és una denominació cartogràfica general, no una categoria estadística ni un sinònim de municipi. Vegeu les [definicions d’Idescat](https://www.idescat.cat/codis/?id=50&n=22&inf=m).
