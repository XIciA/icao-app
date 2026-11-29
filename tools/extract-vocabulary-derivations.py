"""Extract only explicit WordNet '+' links between words already in our aviation catalog.
Usage: python3 tools/extract-vocabulary-derivations.py /path/to/WordNet-3.0/dict
The dictionary is not a runtime dependency. No suffix-based or semantic guesses.
"""
import hashlib, json, pathlib, sys
root = pathlib.Path(__file__).resolve().parent.parent
folder = pathlib.Path(sys.argv[1])
entries = json.loads((root / 'content/vocabulary/live/source.json').read_text())['entries']
terms = {term.strip().lower(): row['id'] for row in entries for term in row['word'].split(' / ')}
catalog_terms = set(terms)
lookup = json.loads((root / 'content/word-lookup/dataset.json').read_text())['entries']
for row in lookup:
    terms.setdefault(row['word'].lower(), 'lookup-' + hashlib.sha256(row['word'].lower().encode()).hexdigest()[:16])
synsets, hashes = {}, {}
for name in ['noun', 'verb', 'adj', 'adv']:
    data = (folder / ('data.' + name)).read_bytes()
    hashes['data.' + name] = hashlib.sha256(data).hexdigest()
    for line in data.decode().splitlines():
        if not line or not line[0].isdigit(): continue
        parts = line.split('|')[0].split()
        offset, pos, count = parts[0], parts[2], int(parts[3], 16)
        words = [parts[4 + n * 2].replace('_', ' ') for n in range(count)]
        i = 4 + count * 2
        pointers = [parts[i+1+n*4:i+5+n*4] for n in range(int(parts[i]))]
        synsets[(offset, 'a' if pos == 's' else pos)] = (words, pointers)
pairs = {}
for (offset,pos),(words,pointers) in synsets.items():
    for symbol,target_offset,target_pos,indices in pointers:
        if symbol != '+' or indices == '0000': continue
        source_index,target_index = int(indices[:2],16)-1,int(indices[2:],16)-1
        target = synsets.get((target_offset,target_pos))
        if not target: continue
        a,b = words[source_index],target[0][target_index]
        if a not in catalog_terms or b not in terms or terms[a] == terms[b]: continue
        key=(terms[a],terms[b])
        pairs.setdefault(key, {'fromId':terms[a],'toId':terms[b],'fromTerm':a,'toTerm':b,'evidence':[]})['evidence'].append({'fromSynset':offset+pos,'toSynset':target_offset+target_pos})
result={'schemaVersion':1,'source':'Princeton WordNet 3.0','url':'https://wordnet.princeton.edu/','license':'WordNet-3.0-LICENSE.txt','archiveUrl':'https://wordnetcode.princeton.edu/3.0/WNdb-3.0.tar.gz','inputChecksums':hashes,'relations':sorted(pairs.values(),key=lambda row:(row['fromId'],row['toId']))}
output=root/'content/vocabulary/live/enrichment'
output.mkdir(exist_ok=True)
(output/'derivations.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
license_lines=(folder/'data.noun').read_text().splitlines()[:29]
(output/'WordNet-3.0-LICENSE.txt').write_text('\n'.join(line.strip().split(' ',1)[1] if ' ' in line.strip() else '' for line in license_lines)+'\n')
print(json.dumps({'relations':len(pairs),'words':len(set(a for a,b in pairs))}))
