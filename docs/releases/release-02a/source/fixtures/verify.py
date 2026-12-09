import json
from pathlib import Path
from datetime import date
x=json.loads(Path(__file__).with_name('bureau.json').read_text()); c,b=x['reports']; e=x['expected']
assert c['score']>=700 and c['score']>=680 and b['rank']<=5
assert all((date.fromisoformat(x['asOf'])-date.fromisoformat(r['date'])).days<=90 for r in x['reports'])
assert sum(t['outstanding'] for t in b['tradelines'])==e['businessOutstanding']
assert sum(t['outstanding'] for t in c['tradelines'] if t['role']=='PERSONAL_BORROWER')==e['personalOutstanding']
a={}
for r in x['reports']:
 for t in r['tradelines']:
  if t['account'] in a: assert a[t['account']]['outstanding']==t['outstanding']
  a[t['account']]=t
assert len(a)==e['uniqueAccounts'] and sum(t['outstanding'] for t in a.values())==e['uniqueObservedOutstanding']
assert sum(t['overdue'] for t in a.values())==e['overdue']
print('Synthetic bureau oracle: exposure, overlap, overdue, freshness and bureau subrules verified.')
