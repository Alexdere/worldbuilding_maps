import re,json,sys
D='/mnt/project-files/timeline-research/'
W={'E':"Elara",'E?':"Elara, as a maybe",'C':"Claude, not confirmed",'E/C':"the event is Elara's, the year or details are Claude's",'E/C.':'','mixed':"mixed sources",'E, sites C':"Elara, sites by Claude"}
def clean(s): return re.sub(r'\*\*|⚑','',s).strip()
# forks
t=open(D+'03-contradictions.md').read()
forks=[];cur=None
for ln in t.split('\n'):
    m=re.match(r'\*\*(\d+)\. (.+?)\*\*',ln)
    if m: cur=[int(m[1]),m[2],[]];forks.append(cur);continue
    if ln.startswith('## '): cur=None;continue
    if ln.startswith('|') and cur and not re.match(r'\|\s*(---|Year)',ln):
        c=[x.strip() for x in ln.strip('|').split('|')];ln=f"- {c[0]}: {c[1]} [{c[2]}]"
    if ln.startswith('- ') and cur:
        s=ln[2:]
        def tag(m):
            k=m[1].split(' for')[0].strip()
            return ' ['+m[1]+']'
        # cut the source reference that follows the tag
        s=re.sub(r'\s*\[((?:E\??|C|E/C|mixed|V|rule E|E for|E, E|placement|C,|E\?)[^\]]*)\].*$',lambda m:' ['+m[1]+']',s)
        s=re.sub(r'\s+(?:K|O|M|B|A)\s+(?:latest|claude|Latest|A World)[^.;]*$','',s)
        if '[V]' in s: continue
        cur[2].append(clean(s))
json.dump(forks,open('/tmp/build/forks.json','w'),ensure_ascii=False,indent=1)
# events
ev=[]
for ln in open(D+'01-dated-events.md'):
    if not ln.startswith('|') or ln.startswith('|---') or ln.startswith('| Year'): continue
    c=[x.strip() for x in ln.strip().strip('|').split('|')]
    if len(c)<4: continue
    y=clean(c[0]);m=re.search(r'\d+',y)
    if '+' in y or not m: 
        ev.append([None,y,clean(c[1]),c[2]]);continue
    ev.append([int(m[0]),y,clean(c[1]),c[2],'⚑' in ln])
for e in ev:
    if e[2]=='Oran to Nador taken': e[2]='Oran taken, then the coast on toward Nador. On the 142 map only Oran is held and the rebels stand west of it.'
json.dump(ev,open('/tmp/build/events.json','w'),ensure_ascii=False,indent=1)
# chains
ch=open(D+'05-undated-events.md').read();ch=ch[ch.index('## Chain 1'):ch.index('## Already standing')]
out=[]
for ln in ch.split('\n'):
    if ln.startswith('## '): out.append('\n**'+clean(re.sub(r'^## (Chain \d+: )?','',ln))+'**\n');hdr=None;continue
    if ln.startswith('|---'):continue
    if ln.startswith('|'):
        c=[clean(x) for x in ln.strip('|').split('|')]
        if hdr is None: hdr=c;num=0;continue
        num+=1
        r=dict(zip(hdr,c));e=r.get('Event') or r.get('Step');x=''
        if r.get('Fits'): x=' ('+r['Fits']+')'
        elif r.get('After') and 'Before' in r: x=' (after: '+r['After']+')'
        out.append(f'{r.get(hdr[0]) if r.get(hdr[0],"").isdigit() else num}. '+e+x+(' [maybe]' if r.get('Tag')=='E?' else ''));continue
    if ln.strip(): out.append(clean(re.sub(r'\s*\[E, O[^\]]*\]','',ln)))
open('/tmp/build/chains.md','w').write('\n'.join(out))
print(len(forks),sum(len(f[2]) for f in forks),len(ev),len('\n'.join(out)))
for f in forks: print(f[0],f[1]); [print('   ',v) for v in f[2]]
print('\n'.join(out)[:6000])
for e in ev:print(e)
