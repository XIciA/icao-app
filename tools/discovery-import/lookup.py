"""List word-lookup gaps against the local client baseline. No updates or network."""
import argparse
from collections import Counter,defaultdict
from pathlib import Path
import re

from seed import ROOT, embedded_json, fingerprint, load, write_json

# Match Reader UI word tokens. The shared static dictionary contract accepts
# apostrophes and hyphens, but not aircraft, runway and callsign numbers.
WORD=re.compile(r"[A-Za-z][A-Za-z0-9]*(?:['’-][A-Za-z0-9]+)*|[0-9]+[A-Za-z][A-Za-z0-9]*")
VALID=re.compile(r"[a-z]+(?:['’-][a-z]+)*")
NEW_TECHNICAL=set('overspeed overspeeds autothrust flare flightcrew refuelling refueling defuelling defueling refueler refueller nacelle cowl cowls somatogravic overshoot overrun tankering groundspoiler speedbrake speedbrakes crossfeed uplift airworthiness thrust autoland touchdown touchdowns overfill overfilling transponder touchdown stick overflows wingtip wingspan autobrake autobrakes seaworthiness flightpath hydraulics pilots pushback nosewheel nosewheels parking turnoff airspeed stall fly-by-wire speedbrake walkaround'.split())


def variants(form):
    yield form
    if '’' in form or "'" in form:
        yield form.replace('’',"'") if '’' in form else form.replace("'",'’')
    if form.endswith(("'s",'’s')):
        yield form[:-2]


def potential_lemmas(word):
    if len(word)<5:
        return
    for suffix,replacements in [('ies',('y',)),('s',('',)),('es',('',)),('ing',('','e')),('ed',('','e')),('ied',('y',)),('ly',('',)),('er',('',)),('est',('',))]:
        if word.endswith(suffix):
            base=word[:-len(suffix)]
            for ending in replacements:
                yield base+ending
            if len(base)>2 and base[-1]==base[-2] and suffix in {'ing','ed'}:
                yield base[:-1]


def audit(catalog,dictionaries,old_site):
    known=set()
    baseline=[]
    for source in dictionaries:
        entries=load(source)['entries']
        words={e['word'] for e in entries if all(e.get(k) for k in ('word','ipa','aviationMeaning','generalMeaning'))}
        known.update(words)
        baseline.append(dict(file=source.name,sha256=fingerprint(source),entries=len(words)))
    references=embedded_json(old_site/'data.js','window.DATA=')['dict']
    references.update(embedded_json(old_site/'catalog.js','Object.assign(d.dict, '))
    found=Counter()
    tokens=defaultdict(Counter)
    items=defaultdict(set)
    contexts=defaultdict(list)
    by_item={}
    for section in catalog['sections']:
        if section['kind'] not in ('read','listen'):
            continue
        for item in section['items']:
            key=item['id']
            item_count=Counter()
            for n,row in enumerate(item['lines'],1):
                for match in WORD.finditer(row['en']):
                    original=match.group()
                    form=original.lower()
                    word=form.replace('’',"'")
                    status='found' if any(w in known for w in variants(form)) else (
                        'missing' if VALID.fullmatch(word) else 'code')
                    found[status]+=1
                    item_count[status]+=1
                    if status=='found':
                        continue
                    items[word].add(key)
                    tokens[word][original]+=1
                    if len(contexts[word])<3 and (not contexts[word] or
                        (key,n)!=(contexts[word][-1]['item'],contexts[word][-1]['line'])):
                        contexts[word].append(dict(item=key,line=n,example=row['en']))
            by_item[key]=dict(item_count)
    candidates=[]
    codes=[]
    for word,forms in tokens.items():
        record=dict(word=word,occurrences=sum(forms.values()),forms=list(forms),items=sorted(items[word]),contexts=contexts[word])
        if not VALID.fullmatch(word):
            codes.append(record)
            continue
        lemma=next((w for w in potential_lemmas(word) if w in known),None)
        if lemma:
            record['possibleBase']=lemma
        previous=next((references[f] for f in variants(word) if f in references),None)
        if previous:
            record['unverifiedLocalDraft']=previous
        record['priorityReview']=word in NEW_TECHNICAL or any(f.isupper() and len(f)>1 for f in forms)
        candidates.append(record)
    order=lambda row:(-row['occurrences'],-len(row['items']),row['word'])
    candidates.sort(key=order)
    codes.sort(key=order)
    return dict(scope='read/listen lines.en',localBaseline=baseline,distinctBaselineWords=len(known),
                occurrences=dict(found),itemCounts=by_item,missingCount=len(candidates),
                codeCount=len(codes),hasDraftCount=sum('unverifiedLocalDraft' in c for c in candidates),
                missing=candidates,unsupportedCodes=codes)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('catalog',type=Path)
    parser.add_argument('--demo',type=Path,required=True)
    parser.add_argument('--dictionary',type=Path,action='append',default=[])
    args=parser.parse_args()
    baseline=ROOT/'src/features/question-bank/static-word-lookup/data/dataset.json'
    output=audit(load(args.catalog),[baseline,*args.dictionary],args.demo/'site')
    write_json(args.catalog.with_suffix('.lookup.json'),output)
    print(output['occurrences'], output['missingCount'],'missing,',output['codeCount'],'unsupported codes')
