from pathlib import Path
import json, csv
from decimal import Decimal as D
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.pagesizes import A4
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak
from artifact_tool import Workbook, SpreadsheetFile
P=Path(__file__).resolve().parent
L=100000
fy25=dict(revenue=540,cogs=432,opex=65,ebitda=43,depreciation=5,ebit=38,interest=12,pbt=26,tax=7,pat=19,cash=10,receivables=80,inventory=70,other_current_assets=10,fixed_assets=60,current_assets=170,total_assets=230,trade_payables=55,cc_outstanding=40,other_current_liabilities=15,current_liabilities=110,long_term_debt=50,equity=70,total_liabilities_equity=230)
fy26=dict(revenue=620,cogs=496,opex=75,ebitda=49,depreciation=6,ebit=43,interest=14,pbt=29,tax=8,pat=21,cash=12,receivables=98,inventory=82,other_current_assets=8,fixed_assets=70,current_assets=200,total_assets=270,trade_payables=65,cc_outstanding=45,other_current_liabilities=19,current_liabilities=129,long_term_debt=50,equity=91,total_liabilities_equity=270)
months=['2025-04','2025-05','2025-06','2025-07','2025-08','2025-09','2025-10','2025-11','2025-12','2026-01','2026-02','2026-03']
credits=[48,48,48,48,48,50,45,43,41,58,60,62]
fy25['cash']=50; fy25['receivables']=40
net=[-10,-15,-16,17,15,13,-7,-7,-7,-7,-7,-7]
# opening 50 + 4 -42 = 12.
rows=[]; bal=50
for m,c,n in zip(months,credits,net):
    o=bal; debit=c-n; bal+=n; rows.append([m,o,c,debit,bal])
assert bal==12 and min(r[-1] for r in rows)>=0
styles=getSampleStyleSheet(); normal=styles['BodyText']; normal.fontSize=9; normal.leading=13

def table(headers,rows,widths):
    t=Table([headers]+rows,colWidths=widths,repeatRows=1);t.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),colors.HexColor('#17364b')),('TEXTCOLOR',(0,0),(-1,0),colors.white),('FONTNAME',(0,0),(-1,0),'Helvetica-Bold'),('FONTSIZE',(0,0),(-1,-1),9),('BOTTOMPADDING',(0,0),(-1,-1),6),('TOPPADDING',(0,0),(-1,-1),6),('ROWBACKGROUNDS',(0,1),(-1,-1),[colors.white,colors.HexColor('#edf3f5')]),('LINEBELOW',(0,-1),(-1,-1),.5,colors.HexColor('#17364b'))]));return t

def pdf(name, pages):
    story=[]
    for i,(title,items) in enumerate(pages):
        if i: story.append(PageBreak())
        story.extend([Paragraph('CREDITOS | SYNTHETIC DEMO FIXTURE',styles['Heading3']),Paragraph(title,styles['Title']),Paragraph('Shree Electricals (fictional) | Proprietorship | INR lakh unless noted | Not a real financial record',normal),Spacer(1,12)])
        story.extend(items)
    def footer(c,d):
        c.setFont('Helvetica',8);c.setFillColor(colors.HexColor('#506477'));c.drawString(42,25,'SYNTHETIC - NOT FOR CREDIT DECISION');c.drawRightString(A4[0]-42,25,f'Page {d.page}')
    SimpleDocTemplate(str(P/name),pagesize=A4,rightMargin=42,leftMargin=42,topMargin=38,bottomMargin=42).build(story,onFirstPage=footer,onLaterPages=footer)
keys=list(fy25)[:10]; bs=list(fy25)[10:];
pdf('financials.pdf', [('Profit and loss | FY25 and FY26',[table(['Metric','FY25','FY26'],[[k.replace('_',' ').title(),fy25[k],fy26[k]] for k in keys],[280,110,110]),Spacer(1,12),Paragraph('FY25: Apr 2024-Mar 2025; FY26: Apr 2025-Mar 2026. Fictional annual statements. EBITDA = revenue less COGS and operating expenses.',normal)]),('Balance sheet | year end',[table(['Metric','31 Mar 2025','31 Mar 2026'],[[k.replace('_',' ').title(),fy25[k],fy26[k]] for k in bs],[280,110,110])]),('Business and existing facility schedule',[table(['Field','Value'],[['Business vintage (years)',8],['Business category','Electrical goods dealer'],['Existing CC sanctioned limit',50],['CC outstanding',45],['CC undrawn headroom (available)',5],['Long-term debt outstanding',50],['Requested inventory facility',30],['Entity constitution','Proprietorship']],[310,190]),Spacer(1,12),Paragraph('For demo, undrawn CC availability of INR 5 lakh is confirmed by fictional facility schedule. No new funding or internal transfers in bank cash record. Historical payments include existing debt obligations. This is a synthetic assumption, not external verification.',normal)])])
pdf('bank-statement.pdf',[('Bank cash movement summary | FY26',[table(['Month','Opening','Credits','Debits','Closing'],rows,[100,100,100,100,100]),Spacer(1,12),Paragraph('Synthetic monthly summary, not transaction-level statement. All movements treated as operating cash plus existing debt servicing; no internal transfers or new funding. Closing cash equals FY26 financial statements. Credit total need not equal audited revenue due to timing and tax basis.',normal)])])
gst=[50,52,53,55,55,60,58,57,58,56,57,59]; assert sum(gst)==670
pdf('gst-summary.pdf',[('GST supplies summary | FY26',[table(['Month','Reported supplies'],list(zip(months,gst))+[['Total',sum(gst)]],[250,250]),Spacer(1,12),Paragraph('Reported supplies are on GST reporting basis, excluding GST tax. Reconciliation with accounting revenue not supplied in this document.',normal)])])
pdf('reconciliation.pdf',[('Accountant clarification | FY26',[table(['Reconciliation item','INR lakh'],[['GST reported supplies',670],[Paragraph('Less: fictional GST/accounting timing difference (deferred revenue)',normal),50],['Adjusted accounting revenue',620],['Audited revenue',620],['Residual',0]],[390,110]),Spacer(1,12),Paragraph('Fictional accountant explanation: INR 50 lakh represents a timing/basis difference in this synthetic scenario. Supporting schedule is stipulated for the demo; analyst must explicitly review and accept. Not a tax-law assertion or real accountant certificate.',normal)])])
# wrapping table long cell
policy={'lender':'Fictional Bank A','product':'Inventory dealer finance','version':1,'currency':'INR','terms':{'annual_rate_pct':14,'tenor_days':180,'indicative_only':True},'rules':[{'id':'R1','field':'vintage_years','op':'gte','value':3},{'id':'R2','field':'revenue_fy26_inr','op':'gte','value':300*L},{'id':'R3','field':'requested_amount_inr','op':'between','value':[25*L,100*L]},{'id':'R4','field':'debt_equity','op':'lte','value':2},{'id':'R5','field':'category','op':'eq','value':'Electrical goods dealer'}]}
(P/'lender-policy.json').write_text(json.dumps(policy,indent=2))
# calendar-seasonal baseline uses Apr-Sep prior-year pattern for next 180 days.
forecast=[]; cash=12
for n in net[:6]:cash+=n;forecast.append(cash*L)
ratios={'revenue_growth':(620-540)/540,'ebitda_margin':49/620,'current_ratio':200/129,'debt_equity':95/91,'interest_coverage':43/14}
expected={'currency':'INR','as_of':'2026-04-01','financials':{'FY25':{k:v*L for k,v in fy25.items()},'FY26':{k:v*L for k,v in fy26.items()}},'ratios':ratios,'bank_monthly':[dict(month=r[0],opening=r[1]*L,credits=r[2]*L,debits=r[3]*L,closing=r[4]*L) for r in rows],'gst_monthly':dict(zip(months,[v*L for v in gst])),'gst_total_inr':670*L,'raw_variance_inr':50*L,'raw_variance_fraction':50/620,'residual_after_review_inr':0,'forecast_assumptions':{'method':'repeat prior matching calendar months Apr-Sep in six 30-day buckets','opening_cash_inr':12*L,'minimum_reserve_inr':6*L,'verified_undrawn_headroom_inr':5*L},'forecast_closing_inr':forecast,'peak_deficit_inr':max(0,-min(forecast)),'recommended_amount_inr':30*L,'requested_amount_inr':30*L,'policy_results':{f'R{i}':'PASS' for i in range(1,6)}}
(P/'expected-results.json').write_text(json.dumps(expected,indent=2))
wb=Workbook.create();s=wb.worksheets.add('Leads');data=[['lead_ref','business_name','contact_name','phone','email','city','category'],['DEMO-001','Shree Electricals','Demo Owner','','','Navi Mumbai','Electrical goods dealer'],['DEMO-002','Demo Cable Traders','','','','Thane','Electrical goods dealer'],['DEMO-003','Demo Hardware Mart','','','','Panvel','Hardware'],['DEMO-004','Demo Switchgear Supply','','','','Vasai','Electrical goods dealer'],['DEMO-005','Demo Industrial Stores','','','','Bhiwandi','Industrial goods']];s.get_range('A1:G6').values=data;s.get_range('A1:G1').format={'fill':'#17364b','font':{'bold':True,'color':'#FFFFFF'}};s.get_range('A:G').format.column_width=23;s.get_range('B:B').format.column_width=30;s.freeze_panes.freeze_rows(1);SpreadsheetFile.export_xlsx(wb).save(str(P/'leads.xlsx'))
print('forecast',forecast,'ratios',ratios,'bank closing',bal)
