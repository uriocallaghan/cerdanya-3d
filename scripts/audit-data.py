import json,pathlib,re,html,unicodedata
rows=[]
def norm(s):return ''.join(c for c in unicodedata.normalize('NFD',s.lower()) if not unicodedata.combining(c)).replace('’',"'").strip()
for p in pathlib.Path('work/idescat').glob('*.html'):
 s=p.read_text();tables=re.findall(r'<table.*?</table>',s,re.S)
 t=next(t for t in tables if 'Nomenclàtor estadístic' in t)
 for row in re.findall(r'<tr[^>]*>(.*?)</tr>',t,re.S):
  cells=[html.unescape(re.sub('<[^>]+>','',c)).strip() for c in re.findall(r'<t[dh][^>]*>(.*?)</t[dh]>',row,re.S)]
  if len(cells)>10 and cells[0] in ['Nucli','Entitat singular']:
   name=cells[6]
   if ', ' in name:
    root,art=name.rsplit(', ',1)
    if art in ['el','la','els','les']:name=art+' '+root
   rows.append({'code':''.join(cells[1:6]),'municipalityCode':p.stem[:5],'name':name,'level':cells[0],'population':int(cells[10].replace('.','') or 0),'sourceUrl':'https://www.idescat.cat/codis/?id=50&n=9&c='+p.stem})
pathlib.Path('data').mkdir(exist_ok=True)
pathlib.Path('data/official-nuclei.json').write_text(json.dumps(rows,ensure_ascii=False))
features=json.load(open('public/data/places.geojson'))['features'];names={norm(n) for f in features for n in [f['properties']['name']]+f['properties']['aliases']}
print('Missing inhabited official nuclei:')
for r in rows:
 if r['level']=='Nucli' and r['population']>0 and norm(r['name']) not in names:print(r)
print('Missing inhabited entities:')
for r in rows:
 if r['level']=='Entitat singular' and r['population']>0 and norm(r['name']) not in names:print(r)
