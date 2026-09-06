import urllib.request,re,html,pathlib,concurrent.futures,json
s=urllib.request.urlopen('https://www.idescat.cat/emex/?id=15',timeout=30).read().decode()
links=list(dict.fromkeys(re.findall(r'/emex/\?id=(\d{6})',s)))
pathlib.Path('work/idescat').mkdir(parents=True,exist_ok=True)
def get(c):
 try:
  d=urllib.request.urlopen('https://www.idescat.cat/codis/?id=50&n=9&c='+c,timeout=35).read();pathlib.Path('work/idescat/'+c+'.html').write_bytes(d);return c,len(d)
 except Exception as e:return c,str(e)
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
 for r in ex.map(get,links):print(r,flush=True)
