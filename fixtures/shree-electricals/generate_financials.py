"""Independent fictional accountant-style statements; runtime never reads this source."""
from pathlib import Path
import json
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet,ParagraphStyle
from reportlab.platypus import SimpleDocTemplate,Paragraph,Spacer,Table,TableStyle,PageBreak
P=Path(__file__).resolve().parent

def generate():
    styles=getSampleStyleSheet();body=ParagraphStyle('FinancialBody',fontName='Helvetica',fontSize=8,leading=12)
    navy=colors.HexColor('#183951');light=colors.HexColor('#edf4f7');story=[]
    def text(v):return Paragraph(str(v),body)
    def table(headers,rows,widths):
        t=Table([[text(c) for c in headers]]+[[text(c) for c in row] for row in rows],colWidths=widths,repeatRows=1,hAlign='LEFT')
        t.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),light),('LINEBELOW',(0,0),(-1,-1),.3,colors.HexColor('#b9c7d1')),('TOPPADDING',(0,0),(-1,-1),8),('BOTTOMPADDING',(0,0),(-1,-1),8),('VALIGN',(0,0),(-1,-1),'TOP')]));return t
    def page(title,items):
        if story:story.append(PageBreak())
        story.extend([Paragraph(title,styles['Title']),text('Shree Electricals | Fictional proprietorship | FY25: Apr 2024-Mar 2025 | FY26: Apr 2025-Mar 2026'),text('All monetary amounts: INR lakh. Source statements, not a credit approval or genuine audit report.'),Spacer(1,16)]+items)
    page('Trading Account | FY25 and FY26',[
        table(['Debit particulars','FY25','FY26','Credit particulars','FY25','FY26'],[
         ['To Opening stock',62,70,'By Sales',540,620],['To Net purchases',430,494,'By Closing stock',70,82],['To Freight and cartage',3,4,'', '', ''],['To Direct labour',7,10,'','',''],['To Gross profit',108,124,'','',''],['Trading account total',610,702,'Trading account total',610,702]], [170,40,40,170,40,40]),Spacer(1,18),
        text('Trading activity: electrical goods dealing. There is no manufacturing activity in this borrower; no manufacturing division or fabricated production income is included.'),Spacer(1,12),text('Goods consumed comprise opening inventory plus net purchases plus direct charges less closing inventory. The application calculates cost of goods sold from these source rows and the direct-charge schedule. Ratio values and management EBITDA/EBIT are intentionally not printed here.'),Spacer(1,12),text('Gross profit is carried to the Profit and Loss Account on page 4. Closing inventory is carried to the Balance Sheet on page 2. Supporting schedules appear on page 5.')])
    page('Balance Sheet | 31 March 2025 / 2026',[
        table(['Capital and liabilities','FY25','FY26','Assets','FY25','FY26'],[
         ["Proprietor capital",70,91,'Net fixed assets',60,70],['Long-term borrowings',50,50,'Inventory',70,82],['Trade payables',55,65,'Trade receivables',40,98],['Cash credit outstanding',40,45,'Cash and bank balances',50,12],['Other current liabilities',15,19,'Other current assets',10,8],['Total liabilities and equity',230,270,'Total assets',230,270]], [170,40,40,170,40,40]),Spacer(1,18),
        text('Classification: cash credit, trade payables and other current liabilities are current liabilities. Long-term borrowings are non-current debt. Inventory, trade receivables, cash/bank and other current assets are current assets. Fixed assets are net book values after accumulated depreciation.'),Spacer(1,12),text('Long-term borrowing includes a term facility of 40 lakh and a non-current unsecured loan of 10 lakh in each year. Do not treat all secured debt as non-current: cash credit belongs to current liabilities.'),Spacer(1,12),text('Capital belongs to the proprietor; it maps to equity for the established underwriting ratio definition. No owner contributions or drawings occur in this fictional two-year schedule. There is no second entity or group consolidation.')])
    page('Business and Existing Facility Schedule',[
        table(['Field','Value'],[['Business vintage (years)',8],['Business category','Electrical goods dealer'],['Existing CC sanctioned limit',50],['CC outstanding',45],['CC undrawn headroom (available)',5],['Long-term debt outstanding',50],['Requested inventory facility',30],['Entity constitution','Proprietorship']],[330,170]),Spacer(1,14),
        text('CURRENT schedule as of 01 Apr 2026. Undrawn availability is explicitly stipulated in this synthetic case and requires analyst review. CC interest and existing debt service are already included in the bank record; do not count the same payment twice.'),Spacer(1,12),text('No statutory certification, signature, seal, auditor identity or UDIN is asserted. This fictional reference pack uses ledger-style presentation; it is not copied from a real borrower or accountant.')])
    page('Profit and Loss Account | FY25 and FY26',[
        table(['Debit particulars','FY25','FY26','Credit particulars','FY25','FY26'],[
         ['To Operating expenses',65,75,'By Gross profit',108,124],['To Finance cost - interest',12,14,'','',''],['To Depreciation',5,6,'','',''],['To Income tax provision',7,8,'','',''],['To Net profit after tax',19,21,'','',''],['Profit and loss total',108,124,'Profit and loss total',108,124]], [170,40,40,170,40,40]),Spacer(1,18),
        text('Operating expenses exclude direct trading charges, finance cost, depreciation and tax. There is no other income or exceptional item in this synthetic case. Net profit after tax transfers to proprietor capital.'),Spacer(1,12),text('Tax provision is a supplied fictional book expense, not a computed statutory tax liability or advice about proprietorship taxation. No tax-rate, return-filing or tax-computation feature is implemented.'),Spacer(1,12),text('The application computes missing EBITDA, EBIT and profit before tax from the reported operating inputs, then validates the reported net profit. It calculates the five existing ratios from reviewed normalized values, not from a ratio printed in this PDF.')])
    page('Supporting Schedules | FY25 and FY26',[
        table(['Direct-charge schedule','FY25','FY26'],[['Freight and cartage',3,4],['Direct labour',7,10],['Total direct charges',10,14]],[350,75,75]),Spacer(1,10),
        table(['Operating-expense schedule','FY25','FY26'],[['Salaries',30,35],['Rent',12,14],['Administrative expenses',13,15],['Selling expenses',10,11],['Total operating expenses',65,75]],[350,75,75]),Spacer(1,10),
        table(['Fixed-asset / capital schedule','FY25','FY26'],[['Opening gross fixed assets',70,80],['Capital additions',10,16],['Closing gross fixed assets',80,96],['Accumulated depreciation',20,26],['Net fixed asset book value',60,70],['Opening proprietor capital',51,70],['Net profit transferred',19,21],['Closing proprietor capital',70,91]],[350,75,75]),Spacer(1,12),
        text('GST purchases include taxable capital additions as well as goods: 430+10 in FY25 and 494+16 in FY26. Direct charges are separate book costs. Do not use the GST purchase total as cost of goods sold. GST-sales/accounting-sales reconciliation remains a separate reviewed workflow.')])
    def footer(c,d):
        c.setFont('Helvetica',7);c.setFillColor(navy);c.drawString(38,23,'CREDITOS | SYNTHETIC - NOT AN AUDIT REPORT OR CREDIT DECISION');c.drawRightString(A4[0]-38,23,f'Page {d.page}')
    SimpleDocTemplate(str(P/'financials.pdf'),pagesize=A4,leftMargin=38,rightMargin=38,topMargin=36,bottomMargin=40,invariant=1).build(story,onFirstPage=footer,onLaterPages=footer)
    (P/'financial-components-expected.json').write_text(json.dumps({'FY25':{'opening_inventory':6200000,'purchases':43000000,'direct_costs':1000000,'gross_profit':10800000},'FY26':{'opening_inventory':7000000,'purchases':49400000,'direct_costs':1400000,'gross_profit':12400000}},indent=2)+'\n')
    print('Generated fictional five-page trading, balance-sheet, P&L and supporting-schedule pack.')
if __name__=='__main__':generate()
