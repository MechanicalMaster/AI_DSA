"""Fictional GST report; source-only authoring, never runtime underwriting input."""
from pathlib import Path
import json
from decimal import Decimal
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak

P = Path(__file__).resolve().parent
ENTITY = 'Shree Electricals'
GSTIN = '27AAAAA0000A1Z5'  # Deliberately fictional, not a verified registration.
SUPPLIERS = ['Demo Copper Works', 'Demo Switchgear Supply', 'Demo Cable Industries', 'Demo Circuit Traders', 'Demo Lighting Depot', 'Demo Panel Components']
YEARS = {
    'FY25': {'sales': [40,42,43,44,45,46,45,46,47,46,47,49], 'purchases': [32,33,34,35,35,37,36,36,37,37,38,50], 'supplier_amounts': [120,100,80,60,40,40]},
    'FY26': {'sales': [50,52,53,55,55,60,58,57,58,56,57,59], 'purchases': [38,39,40,41,41,45,44,44,45,44,44,45], 'supplier_amounts': [130,160,90,60,40,30]},
}
# FY25 purchases 440L; FY26 purchases 510L. Taxable values exclude GST.
def supplier_rows(year):
    return sorted([{'name': name, 'gstin': f'27AAAAA{index+1:04d}A1Z5', 'purchase_lakh': amount}
                   for index, (name, amount) in enumerate(zip(SUPPLIERS, YEARS[year]['supplier_amounts']))],
                  key=lambda row: (-row['purchase_lakh'], row['gstin']))

def oracle():
    return {'entity': ENTITY, 'gstin': GSTIN, 'basis': 'taxable_excluding_gst', 'years': {
        year: {'sales_inr': sum(data['sales'])*100000, 'purchases_inr': sum(data['purchases'])*100000,
               'sales_monthly_inr': [v*100000 for v in data['sales']],
               'purchases_monthly_inr': [v*100000 for v in data['purchases']],
               'suppliers': [{'name': s['name'], 'gstin': s['gstin'], 'purchase_inr': s['purchase_lakh']*100000} for s in supplier_rows(year)]}
        for year, data in YEARS.items()}}

def generate():
    styles = getSampleStyleSheet()
    styles['BodyText'].fontSize = 9
    styles['BodyText'].leading = 14
    styles['Title'].fontSize = 23
    navy, blue = colors.HexColor('#102b51'), colors.HexColor('#1079b8')
    story = []
    def text(value): return Paragraph(value, styles['BodyText'])
    def table(headers, rows, widths):
        data = [[text(str(c)) for c in headers]] + [[text(str(c)) for c in row] for row in rows]
        t = Table(data, colWidths=widths, repeatRows=1, hAlign='LEFT')
        t.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),colors.HexColor('#e8f2fa')),('VALIGN',(0,0),(-1,-1),'TOP'),('TOPPADDING',(0,0),(-1,-1),9),('BOTTOMPADDING',(0,0),(-1,-1),9),('LINEBELOW',(0,0),(-1,-1),.3,colors.HexColor('#d8e0e9')),('ROWBACKGROUNDS',(0,1),(-1,-1),[colors.white,colors.HexColor('#f7f9fc')])]))
        return t
    def page(title, items):
        if story: story.append(PageBreak())
        story.extend([Paragraph(title,styles['Title']),Spacer(1,12)] + items)
    page('GST Business Intelligence', [text('SYNTHETIC DEMO | Two complete financial years: FY25 and FY26'),Spacer(1,20),
        text('A multi-section business report with annual comparisons, monthly movements, customer and supplier analysis, return filing, taxes and input credits. All entities, registrations and values are fictional.'),Spacer(1,20),
        table(['Report scope','Coverage'],[['FY25','01 Apr 2024 - 31 Mar 2025 (12 months)'],['FY26','01 Apr 2025 - 31 Mar 2026 (12 months)'],['Prepared as of','01 Apr 2026'],['Value basis','INR lakh, taxable value excluding GST unless explicitly labelled gross'],['Underwriting scope','Annual sales and purchases; top three suppliers per year; Entity Profile trade-name match.'],['Additional sections','Source realism only; not additional underwriting inputs.']],[145,365]),Spacer(1,15),text('This is an independently authored demonstration report. It is not issued by Karza, Perfios or a tax authority. No live registration or filing verification has been performed.')])
    page('Annual Comparison | FY25 / FY26',[table(['Taxable measure (INR lakh)','FY25','FY26'],[
        ['Total sales',sum(YEARS['FY25']['sales']),sum(YEARS['FY26']['sales'])],['Total purchases',sum(YEARS['FY25']['purchases']),sum(YEARS['FY26']['purchases'])],['Supplier count',6,6],['Months covered',12,12]],[290,110,110]),Spacer(1,18),text('The annual sales measure is the reported taxable supplies on the GST basis. It is not audited accounting revenue. No reconciliation explanation is supplied in this report. Complete years only; no annualisation.')])
    page('Entity Profile',[table(['Profile field','Reported value'],[['Trade Name',ENTITY],['Legal Name','Demo Proprietor'],['GSTIN',GSTIN],['Constitution','Proprietorship'],['Registration status','Active (fictional)'],['Registration date','01 Jul 2017'],['Principal address','Demo Industrial Estate, Navi Mumbai, Maharashtra'],['State','Maharashtra (27)'],['Business activity','Wholesale electrical goods'],['Contact','Not supplied; no real contact details']],[180,330]),Spacer(1,15),text('Identity must be matched to the borrower application using the Trade Name on this page. The legal name of a proprietor may differ from the business trade name. GSTIN is source-reported, not independently confirmed.')])
    page('Return Filing Compliance',[table(['Period','GSTR-1','GSTR-3B','Coverage'],[[y,'12 / 12 filed','12 / 12 filed','Full year'] for y in YEARS],[90,130,130,160]),Spacer(1,18),text('Fictional filing observations for report realism. No tax portal integration or compliance decision is implied.')])
    for year, data in YEARS.items():
        sales, purchases = sum(data['sales']), sum(data['purchases'])
        page(f'Annual Sales and Purchases | {year}',[table(['Measure','INR lakh'],[['Total sales',sales],['Total purchases',purchases]],[350,160]),Spacer(1,20),text('Taxable value excluding GST. Sales include B2B and B2C; exports, credit/debit adjustments and intra-organisation transactions are zero in this fictional record. Purchase totals are not a substitute for audited cost of goods sold.')])
        start = 2000+int(year[-2:])-1
        months = [f'{start+(i+3)//12}-{(i+3)%12+1:02}' for i in range(12)]
        for label, key in [('Sales','sales'),('Purchases','purchases')]:
            page(f'Periodic {label} | {year}',[table(['Month','Taxable INR lakh','GST @18% (illustrative)'],[[m,v,str(Decimal(v)*Decimal('.18'))] for m,v in zip(months,data[key])]+[['Total',sum(data[key]),str(Decimal(sum(data[key]))*Decimal('.18'))]],[150,180,180]),Spacer(1,12),text('Monthly detail is provided for realism and annual cross-checks only. Taxes are illustrative; all amounts are fictional.')])
        rows = supplier_rows(year)
        page(f'Supplier-wise Purchases | {year}',[table(['Rank','Supplier / GSTIN','Taxable INR lakh'],[[i, f"{s['name']}<br/>{s['gstin']}",s['purchase_lakh']] for i,s in enumerate(rows,1)]+[['','Total purchases',purchases]],[45,330,135]),Spacer(1,16),text('Full supplier population shown, ordered by taxable purchase value descending. Use ranks 1-3 only for underwriting. Supplier identity and amount must come from the same row. No supplier is a real counterparty.')])
        page(f'Customer-wise Sales | {year}',[table(['Customer','Sales INR lakh','Share'],[['Demo Industrial Buyer',str(Decimal(sales)*Decimal('.50')),'50%'],['Demo Retail Network',str(Decimal(sales)*Decimal('.30')),'30%'],['Demo Small Buyers',str(Decimal(sales)*Decimal('.20')),'20%'],['Total',sales,'100%']],[280,130,100]),Spacer(1,15),text('All customers are fictional. Customer-level fields are outside the persisted underwriting dataset.')])
        page(f'State / Category / HSN Analysis | {year}',[table(['Dimension','Bucket','Sales lakh','Purchase lakh'],[['State','Maharashtra',str(Decimal(sales)*Decimal('.8')),str(Decimal(purchases)*Decimal('.8'))],['State','Other states',str(Decimal(sales)*Decimal('.2')),str(Decimal(purchases)*Decimal('.2'))],['Category','B2B',str(Decimal(sales)*Decimal('.9')),purchases],['Category','B2C',str(Decimal(sales)*Decimal('.1')),0],['HSN','8536 Electrical apparatus',str(Decimal(sales)*Decimal('.6')),str(Decimal(purchases)*Decimal('.6'))],['HSN','8544 Insulated conductors',str(Decimal(sales)*Decimal('.4')),str(Decimal(purchases)*Decimal('.4'))]],[80,220,105,105]),Spacer(1,15),text('Each dimension separately totals the annual taxable value. Do not add dimensions together. These breakdowns are for realism only.')])
    page('Taxes and Input Tax Credit',[table(['Illustrative INR lakh','FY25','FY26'],[['Output tax',str(Decimal(sum(YEARS['FY25']['sales']))*Decimal('.18')),str(Decimal(sum(YEARS['FY26']['sales']))*Decimal('.18'))],['Input credit',str(Decimal(sum(YEARS['FY25']['purchases']))*Decimal('.18')),str(Decimal(sum(YEARS['FY26']['purchases']))*Decimal('.18'))]],[290,110,110]),Spacer(1,15),text('Uniform 18% is a synthetic simplification, not tax advice. No opening carryforward or credit adjustments are assumed. Tax and ITC are not persisted as underwriting facts.')])
    page('Definitions and Limitations',[text('<b>Taxable sales / purchases:</b> Exclude GST. Gross invoice values, where shown in external reports, must not be substituted.'),Spacer(1,15),text('<b>Top suppliers:</b> Rank independently within each financial year by taxable purchases; never aggregate both years or use recurring-purchase share as the ranking amount.'),Spacer(1,15),text('<b>Identity:</b> Compare Entity Profile Trade Name to the application borrower. A matching source GSTIN alone does not verify ownership or an independent registration.'),Spacer(1,15),text('<b>Evidence:</b> Every underwriting value requires its source page and verbatim row. Missing years, ambiguous basis or mismatched names require manual review.'),Spacer(1,15),text('<b>Privacy:</b> All data in this report is fabricated for a synthetic demonstration. No real borrower information or source report content is included.')])
    def frame(canvas, doc):
        canvas.setFillColor(navy); canvas.setFont('Helvetica-Bold',12); canvas.drawString(42,805,ENTITY.upper())
        canvas.setFont('Helvetica',8);canvas.drawString(42,791,f'GSTIN {GSTIN} | SYNTHETIC | INR lakh excluding GST')
        canvas.setFillColor(blue);canvas.drawRightString(553,805,'CreditOS / GST REPORT')
        canvas.setStrokeColor(blue);canvas.line(42,779,553,779)
        canvas.setFillColor(navy);canvas.setFont('Helvetica',8);canvas.drawString(42,28,'FICTIONAL DATA - NOT FOR CREDIT DECISION');canvas.drawRightString(553,28,f'Page {doc.page}')
    SimpleDocTemplate(str(P/'gst-summary.pdf'),pagesize=A4,leftMargin=42,rightMargin=42,topMargin=82,bottomMargin=48,invariant=1).build(story,onFirstPage=frame,onLaterPages=frame)
    (P/'gst-report-expected.json').write_text(json.dumps(oracle(),indent=2)+'\n')
    print('Generated GST report with two complete financial years and fictional counterparties.')

if __name__ == '__main__': generate()
