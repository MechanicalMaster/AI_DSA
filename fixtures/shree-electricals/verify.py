from pathlib import Path
from decimal import Decimal as D
import json, math, zipfile
p=Path(__file__).resolve().parent
x=json.loads((p/'expected-results.json').read_text()); policy=json.loads((p/'lender-policy.json').read_text()); L=100000
for y,f in x['financials'].items():
 assert f['revenue']-f['cogs']-f['opex']==f['ebitda']; assert f['ebitda']-f['depreciation']==f['ebit']; assert f['ebit']-f['interest']==f['pbt']; assert f['pbt']-f['tax']==f['pat']; assert sum(f[k] for k in ['cash','receivables','inventory','other_current_assets'])==f['current_assets']; assert f['current_assets']+f['fixed_assets']==f['total_assets']; assert sum(f[k] for k in ['trade_payables','cc_outstanding','other_current_liabilities'])==f['current_liabilities']; assert f['current_liabilities']+f['long_term_debt']+f['equity']==f['total_assets']==f['total_liabilities_equity']
a,b=x['financials']['FY25'],x['financials']['FY26']; r=x['bank_monthly']; assert r[0]['opening']==a['cash']; assert r[-1]['closing']==b['cash']; assert len(r)==12
for i,m in enumerate(r):
 assert m['opening']+m['credits']-m['debits']==m['closing']; assert m['closing']>=0
 if i: assert m['opening']==r[i-1]['closing']
assert sum(x['gst_monthly'].values())==x['gst_total_inr']; assert x['gst_total_inr']-b['revenue']==x['raw_variance_inr']==50*L
assert math.isclose(x['raw_variance_fraction'],50/620)
ratios=[(b['revenue']-a['revenue'])/a['revenue'],b['ebitda']/b['revenue'],b['current_assets']/b['current_liabilities'],(b['cc_outstanding']+b['long_term_debt'])/b['equity'],b['ebit']/b['interest']]
for k,v in zip(['revenue_growth','ebitda_margin','current_ratio','debt_equity','interest_coverage'],ratios): assert math.isclose(x['ratios'][k],v)
forecast=[]; cash=b['cash']
for m in r[:6]:cash+=m['credits']-m['debits'];forecast.append(cash)
assert forecast==x['forecast_closing_inr']==[2*L,-13*L,-29*L,-12*L,3*L,16*L]
assert max(0,-min(forecast))==x['peak_deficit_inr']; assert max(0,6*L-min(forecast)-5*L)==x['recommended_amount_inr']==30*L
values={'vintage_years':8,'revenue_fy26_inr':b['revenue'],'requested_amount_inr':30*L,'debt_equity':ratios[3],'category':'Electrical goods dealer'}
for rule in policy['rules']:
 a=values[rule['field']]; b=rule['value']; op=rule['op']; passed={'gte':lambda:a>=b,'lte':lambda:a<=b,'eq':lambda:a==b,'between':lambda:b[0]<=a<=b[1]}[op](); assert passed and x['policy_results'][rule['id']]=='PASS'
with zipfile.ZipFile(p/'leads.xlsx') as z: assert z.testzip() is None
for f in ['financials.pdf','bank-statement.pdf','gst-summary.pdf','reconciliation.pdf']: assert (p/f).read_bytes().startswith(b'%PDF')
print('PASS: two balanced statements, 12 monthly balances, GST, five ratios, six forecast points, facility gap, five policy rules, fixture file signatures.')
