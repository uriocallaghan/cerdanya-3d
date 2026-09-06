"""Refresh public-source snapshots. Review diffs before running build-data.mjs."""
import json, pathlib, urllib.request, urllib.parse, concurrent.futures
bbox='42.25,1.55,42.65,2.20'
queries={
'osm-places':f'[out:json][timeout:100];nwr["place"~"^(town|village|hamlet|suburb|neighbourhood)$"]({bbox});out center tags;',
'osm-boundaries':f'[out:json][timeout:150];rel["boundary"="administrative"]["admin_level"="8"]({bbox});out geom;',
'extra-places':f'[out:json][timeout:40];nwr["name"="Ventajola"]["place"]({bbox});out center tags;'}
def fetch(name):
 if name=='fr-communes': url='https://geo.api.gouv.fr/departements/66/communes?fields=nom,code,centre,contour&format=geojson&geometry=contour';body=None
 else: url='https://overpass-api.de/api/interpreter';body=urllib.parse.urlencode({'data':queries[name]}).encode()
 request=urllib.request.Request(url,data=body,headers={'User-Agent':'Cerdanya3D/1.0 data-refresh'})
 with urllib.request.urlopen(request,timeout=180) as response:data=json.load(response)
 if not (data.get('elements') or data.get('features')):raise ValueError(f'Empty response: {name}')
 return name,data
pathlib.Path('data/sources').mkdir(parents=True,exist_ok=True)
# Fetch all successfully before replacing any previous source snapshot.
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool: results=list(pool.map(fetch,[*queries,'fr-communes']))
for name,data in results:
 p=pathlib.Path('data/sources')/(name+'.json');p.write_text(json.dumps(data,ensure_ascii=False));print(p)
