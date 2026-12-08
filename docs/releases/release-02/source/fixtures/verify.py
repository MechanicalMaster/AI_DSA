"""Independent oracle for synthetic cases; never import into runtime."""
from pathlib import Path
from decimal import Decimal as D, ROUND_HALF_UP
import json
p=Path(__file__).parent
policies=json.loads((p/'policies.json').read_text()); scenario=json.loads((p/'scenarios.json').read_text()); facts=scenario['facts']
def evaluate(policy, score):
    f={**facts,'bureau_score':score}; docs=set(scenario['reviewed_documents']);
    if score is not None: docs.add('bureau_evidence')
    outcomes={}
    for r in policy['rules']:
        v=f.get(r['field']); w=r['value']; op=r['op']
        if v is None: result='UNKNOWN'
        else:
            ok=(v>=w if op=='gte' else v<=w if op=='lte' else v==w if op=='eq' else w[0]<=v<=w[1] if op=='between' else v in w)
            result='PASS' if ok else 'DEVIATION' if r['type']=='deviable' else 'FAIL'
        outcomes[r['id']]=result
    for doc in policy['documents']: outcomes['doc:'+doc]='PASS' if doc in docs else 'UNKNOWN'
    s=set(outcomes.values()); status='INELIGIBLE' if 'FAIL' in s else 'INCOMPLETE' if 'UNKNOWN' in s else 'EXCEPTION_REQUIRED' if 'DEVIATION' in s else 'ELIGIBLE_FOR_REVIEW'
    return {'status':status,'rules':outcomes}
def money(v):return str(v.quantize(D('.01'),rounding=ROUND_HALF_UP))
def cost(policy):
    t=policy['terms']; principal=D(facts['requested_amount_inr']);days=D(facts['duration_days']);return principal*D(str(t['annual_rate_pct']))/100*days/365+principal*D(str(t['processing_fee_pct']))/100+D(t['fixed_fee_inr'])
a,b,b2=policies
results={ 'A':evaluate(a,None),'B_partial':evaluate(b,None),'B_deviation':evaluate(b,720),'B_hard_fail':evaluate(b,650),'B_v2':evaluate(b2,720)}
assert [v['status'] for v in results.values()]==['ELIGIBLE_FOR_REVIEW','INCOMPLETE','EXCEPTION_REQUIRED','INELIGIBLE','ELIGIBLE_FOR_REVIEW']
cs=[cost(a),cost(b2)]; low=min(cs); fastest=D(3); scores=[]
for i,policy in enumerate([a,b2]):
    t=policy['terms']; col=D('.7') if t['collateral']=='inventory' else D(1)
    score=D(40)+D(35)*low/cs[i]+D(15)*col+D(10)*fastest/D(t['tat_days']);scores.append(score)
results['comparison']=[{'lender':policy['lender'],'cost_inr':money(cs[i]),'score':money(scores[i])} for i,policy in enumerate([a,b2])];results['rank_order']=[x['lender'] for _,x in sorted(zip(scores,results['comparison']),key=lambda pair:-pair[0])]
assert cs[0]<cs[1] and scores[1]>scores[0]
expected=p/'expected.json'
if expected.exists(): assert json.loads(expected.read_text())==results,'Fixture oracle mismatch'
else: expected.write_text(json.dumps(results,indent=2)+'\n')
print('PASS: 5 policy scenarios, cost comparison, deterministic ranking.');print(json.dumps(results['comparison'],indent=2));print(results['rank_order'])
