import re,json
s=open('/tmp/build/doc.txt').read()
s=re.sub(r'<[^>]{0,300}>','|',s);s=re.sub(r'\|[\s|]*\|','|',s)
s=s[s.index('1. When Suez opens'):s.index('Undated and floating events|These happened')]
# population table separately
i=s.index('Core population (fork 10)');j=s.index('Turkey, Greece and the Red Sea|')
pop=s[i:j];s=s[:i]+s[j:]
s=re.sub(r'(Hungary, Romania and the surge|Turkey, Greece and the Red Sea|The west: Oran and Spain|The east: the Host|The dynasty, the wolves and the Rangers|Smaller disagreements|Forks from the wider chat search)\|Fork\|One version\|Another version\|','',s)
F={}
p=re.split(r'(?:^|\|)(\d{1,2})\. (?=[A-Z])',s)
for n,b in zip(p[1::2],p[2::2]):
    t,a,*r=b.strip('|').split('|')
    F[int(n)]=[t,a,re.sub(r'\s+([.),])',r'\1',''.join(r).replace('(Elara','(Elara'))]
c=pop.strip('|').split('|')[4:]
rows=[];
while len(c)>=3 and not c[0].startswith('Two more'): rows.append(c[:3]);c=c[3:]
F[10]=['Core population','; '.join(f'{a}: {b} ({d})' for a,b,d in rows),' '.join(c)]
F[24]=['What happens to the Moot and Senate','Dissolved in 156 (Elara; Map app; old board)','Perhaps not removed but merged into a new body, form still open (Elara)']
SRC=r'(?:[,;] )?(?:latest 30\.06|latest 02\.06|latesyt 25\.06|in 24\.7|24\.7|addon 3(?=;)|l\.d 1|chat reply of 15 Sep|first Year 134 chat|later in the Year 134 chat|Year 134 chat|Lake Nasser chat|artillery script|first Year 142 overview|French visitor chat|Latest world news chat|Rabat chat|another file|another chat|project memory)'
def tidy(x):
    x=re.sub(r'\((Elara|Claude) \((.*?)\)\)',r'(\1, \2)',x)
    x=re.sub(SRC,'',x);return re.sub(r'\(\s*[,;]?\s*','(',re.sub(r'[,;]\s*\)',')',x)).replace('later in the)','later)').replace('later in the ','')
F={n:[tidy(y) for y in f] for n,f in F.items()}
F[10][2]=F[10][2].replace('the table','the list')
assert sorted(F)==list(range(1,45)),sorted(F)
json.dump(F,open('forks2.json','w'),ensure_ascii=False,indent=0)
out=[]
for n in range(1,45):
    t,a,b=F[n];out+= [f'**{n}. {t}**',f'- A: {a}',f'- B: {b}','']
open('forks.md','w').write('\n'.join(out))
ev=[]
for e in json.load(open('events.json')):
    y,t,src=e[1],e[2],e[3]
    y=y.replace('undated (B: 114–115)','about 114')
    ev.append(f'- {y}: {t} [{src}]')
open('dates.md','w').write('\n'.join(ev))
