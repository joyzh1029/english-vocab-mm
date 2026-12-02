import asyncio, json, os, subprocess, numpy as np, sys, re
sys.path.insert(0,'/workspace')
import gen
gen.EN='en-US-JennyNeural'
EN=gen.EN; KO=gen.KO; SR=gen.SR; sil=gen.sil; tts=gen.tts
OUT='/workspace/mm-vocab/site'
D=json.load(open(f'{OUT}/data/raw.json'))
sem=asyncio.Semaphore(6)
def enc(a,path):
    os.makedirs(os.path.dirname(path),exist_ok=True)
    raw=path+'.raw'; a.tofile(raw)
    subprocess.run(['ffmpeg','-y','-loglevel','error','-f','s16le','-ar',str(SR),'-ac','1','-i',raw,'-b:a','32k',path],check=True); os.remove(raw)
def gsay(s): return re.sub(r'\s*/\s*',', ',s)
async def item(x):
    async with sem:
        w=x['word_say']; c=x['course']; base=f"audio/{c}/{c}{x['day']:02d}_{x['no']:02d}"
        wa=await tts(w,EN,'-10%')
        p=[wa, sil(1.8)]
        if c in('LF','NS'):
            p+=[await gen.spell(w.replace(',','')), sil(1.8), wa, sil(1.8)]
        p+=[await tts(x['korean_say'],KO)]
        if c=='NS':
            sa=await tts(x['sentence'],EN,'-10%')
            p+=[sil(1.2), sa, sil(1.5)]
            enc(np.concatenate([sa,sil(0.3)]),f'{OUT}/{base}_s.mp3'); x['as']=f'{base}_s.mp3'
        else: p+=[sil(1.0)]
        enc(np.concatenate(p),f'{OUT}/{base}.mp3'); x['audio']=f'{base}.mp3'
        enc(np.concatenate([wa,sil(0.3)]),f'{OUT}/{base}_w.mp3'); x['aw']=f'{base}_w.mp3'
async def row(g,r,i):
    async with sem:
        base=f"audio/GR/GR{g['day']:02d}_{i+1:02d}"
        ea=await tts(gsay(r['en']),EN,'-10%'); ka=await tts(gsay(r['ko']),KO)
        enc(np.concatenate([ea,sil(1.0),ka,sil(0.6)]),f'{OUT}/{base}.mp3'); r['audio']=f'{base}.mp3'
        enc(np.concatenate([ea,sil(0.3)]),f'{OUT}/{base}_e.mp3'); r['ae']=f'{base}_e.mp3'
async def main():
    await asyncio.gather(*[item(x) for x in D['items']])
    print('items done',flush=True)
    await asyncio.gather(*[row(g,r,i) for g in D['grammar'] for i,r in enumerate(g['rows'])])
    json.dump(D,open(f'{OUT}/data/data.json','w'),ensure_ascii=False,indent=0)
    print('all done')
asyncio.run(main())
