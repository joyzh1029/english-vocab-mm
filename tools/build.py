import json,re,sys
sys.path.insert(0,'/workspace/mm-vocab/src')
from data_lf_ns import LF,NS
from data_fw import FW,FW_TITLES
from data_gr import GR
OUT='/workspace/mm-vocab/site'
NOTES={
("LF",3,"grandparents"):"원본 표에는 'grand / parents' 두 줄로 인쇄됨 → grandparents로 입력",
("LF",9,"basketball"):"원본 표에는 'basket / ball' 두 줄로 인쇄됨 → basketball로 입력",
("LF",17,"bathroom"):"사진에서 왼쪽이 잘려 '…throom'만 보임 → bathroom으로 추정",
("NS",2,"learn"):"사진이 흐림: 뜻 'v. ~을 알게 되다'로 판독 (확인 필요)",
("NS",11,"black"):"원본 예문은 'I'm wearing a read and black shirt.' (read는 red의 오타로 보여 red로 수정)",
("NS",11,"number"):"예문 끝이 사진에서 잘림: 'I'm wearing number seven'까지 보임",
}
def say_ko(k):
    k=re.sub(r'\b(n|v|adj|adv|det|prep|phr|pron|conj|aux)\s*\.\s*','',k)
    k=re.sub(r'[–…~\-]','',k)
    k=k.replace('/',', ')
    return re.sub(r'\s+',' ',k).strip(' ,')
def say_en(w):
    return re.sub(r'\s*\(([^)]*)\)',r', \1',w)
def primary(w): return re.sub(r'\s*\(.*\)','',w).strip()
items=[]
for course,data in (("LF",LF),("NS",NS),("FW",FW)):
    for day,s in data.items():
        es=[e for e in s.split(';')]
        for i,e in enumerate(es):
            p=e.split('|'); assert len(p)==(3 if course=="NS" else 2),(course,day,e)
            it={"id":f"{course}{day}-{i+1}","course":course,"day":day,"no":i+1,"word":p[0],"spell":primary(p[0]),"korean":p[1],"korean_say":say_ko(p[1]),"word_say":say_en(p[0])}
            if course=="NS": it["sentence"]=p[2]
            n=NOTES.get((course,day,p[0]))
            if n: it["note"]=n
            items.append(it)
gram=[]
for d in sorted(GR):
    g=GR[d]; rows=[{"id":f"GR{d}-{i+1}","en":en,"ko":ko} for i,(en,ko) in enumerate(g['rows'])]
    gram.append({"day":d,"title":g['title'],"est":bool(g.get('est')),"rows":rows,"points":g['points']})
meta={"book":"Jr. Test Prep. M(M) I2-A",
 "courses":{"LF":{"all":list(range(1,19)),"title":"Vocabulary List for I2 LF (Day 1-18)"},
            "NS":{"all":list(range(1,19)),"title":"Vocabulary List for I2 NS Miracle (Day 1-16)"},
            "FW":{"all":[1,2,3],"title":"[FW] Miracle Island 2","pages":FW_TITLES},
            "GR":{"all":list(range(1,19)),"title":"Day 1-18 표현/문법"}}}
json.dump({"meta":meta,"items":items,"grammar":gram},open(f'{OUT}/data/raw.json','w'),ensure_ascii=False,indent=1)
# markdown transcription
L=["# Jr. Test Prep. M(M) I2-A 사진 전사 (자동 생성)\n","> ⚠ 표시는 사진 판독 불확실/수정 항목입니다.\n"]
for course,name in (("LF","I2 LF 단어 (스펠링 외우기)"),("NS","I2 NS Miracle 단어+예문 (스펠링 외우기)"),("FW","[FW] Miracle Island 2 (읽기만)")):
    L.append(f"\n## {course} — {name}\n")
    days=sorted({x['day'] for x in items if x['course']==course})
    allr=meta['courses'][course]['all']
    miss=[d for d in allr if d not in days]
    if miss: L.append(f"사진 없음: {', '.join(('Day ' if course!='FW' else 'Page ')+str(d) for d in miss)}\n")
    for d in days:
        L.append(f"\n### {'Page' if course=='FW' else 'Day'} {d}" + (f" — {FW_TITLES[d]}" if course=='FW' else '') + "\n")
        L.append("| # | word | 뜻 |"+(" 예문 |" if course=='NS' else '')); L.append("|---|---|---|"+("---|" if course=='NS' else ''))
        for x in items:
            if x['course']==course and x['day']==d:
                L.append(f"| {x['no']} | {x['word']}{' ⚠' if x.get('note') else ''} | {x['korean']} |"+(f" {x['sentence']} |" if course=='NS' else ''))
        for x in items:
            if x['course']==course and x['day']==d and x.get('note'): L.append(f"\n- ⚠ {x['word']}: {x['note']}")
L.append("\n## 문법/표현 (Day 1-18)\n")
L.append("사진 없음: "+", ".join(f"Day {d}" for d in range(1,19) if d not in GR)+"\n")
for g in gram:
    L.append(f"\n### Day {g['day']}{' (⚠ 머리글이 사진에 없음 – 내용으로 추정)' if g['est'] else ''}\n\n🔈 {g['title']}\n")
    L.append("| English | 한국어 |"); L.append("|---|---|")
    for r in g['rows']: L.append(f"| {r['en']} | {r['ko']} |")
    L.append("")
    for p in g['points']: L.append(f"- ✓ {p}")
open('/workspace/mm-vocab/transcription.md','w').write("\n".join(L)+"\n")
from collections import Counter
print(Counter(x['course'] for x in items), len(gram), sum(len(g['rows']) for g in gram))
print({c:sorted({x['day'] for x in items if x['course']==c}) for c in "LF NS FW".split()})
