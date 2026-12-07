"""Source-only fictional transaction statements; no runtime fixture lookup."""
from pathlib import Path
from decimal import Decimal
import json,calendar
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet,ParagraphStyle
from reportlab.platypus import SimpleDocTemplate,Paragraph,Spacer,Table,TableStyle
P=Path(__file__).resolve().parent
L=10000000 # paise per lakh
CREDITS=[48,48,48,48,48,50,45,43,41,58,60,62]
NET=[-10,-15,-16,17,15,13,-7,-7,-7,-7,-7,-7]
def money(paise):return f'{Decimal(paise)/100:,.2f}'
def plain(paise):return f'{Decimal(paise)/100:.2f}'
def rows():
    tx=[];balance=50*L;monthly=[]
    for i,(credit,net) in enumerate(zip(CREDITS,NET)):
        year=2025+(i+3)//12;month=(i+3)%12+1;period=f'{year}-{month:02}'
        credits=[credit*L*40//100+37,credit*L*35//100+19];credits.append(credit*L-sum(credits))
        debits=[(credit-net)*L*40//100+23,(credit-net)*L*35//100+11];debits.append((credit-net)*L-sum(debits))
        opening=balance
        for j,(cr,dr) in enumerate(zip(credits,debits)):
            for day,desc,c,d in [(3+j*9,f'NEFT CR / Demo Buyer {j+1:02}',cr,0),(5+j*9,f'RTGS DR / Demo Supplier {j+1:02}',0,dr)]:
                balance+=c-d;sequence=len(tx)+1
                tx.append(dict(sequence=sequence,date=f'{period}-{day:02}',valueDate=f'{period}-{day:02}',description=desc,reference=f'DEMO{year}{month:02}{j*2+(1 if c else 2):02}',debit=plain(d),credit=plain(c),balance=plain(balance)))
        monthly.append(dict(month=period,opening=plain(opening),credits=plain(credit*L),debits=plain((credit-net)*L),closing=plain(balance),transactionCount=6))
    return tx,monthly

def generate_file(name,transactions,start,end):
    styles=getSampleStyleSheet();body=ParagraphStyle('BankBody',fontName='Helvetica',fontSize=8,leading=11);small=ParagraphStyle('BankCell',parent=body,fontSize=7.5,leading=10)
    navy=colors.HexColor('#123957');pale=colors.HexColor('#e8f5f8')
    def para(v):return Paragraph(str(v),small)
    # One account statement; continuation pages carry transactions, never duplicate them.
    from reportlab.platypus import PageBreak
    story=[];chunks=[transactions[i:i+18] for i in range(0,len(transactions),18)]
    for index,chunk in enumerate(chunks):
        if index:story.append(PageBreak())
        story.extend([Paragraph('DEMO BANK | Statement of account',styles['Heading2']),Paragraph('SYNTHETIC DEMO - NOT ISSUED BY HDFC OR ANY REAL BANK',body),Spacer(1,12)])
        details=Table([[para('Account holder: Shree Electricals'),para('Branch: Demo Industrial Estate')],[para('Address: Fictional Business Park, Navi Mumbai'),para('Account No.: DEMO-XXXX-0042')],[para('Account type: Current account'),para('Currency: INR (rupees; not lakh)')],[para(f'Statement From: {start} To: {end}'),para('Opening balance: 5,000,000.00')]],colWidths=[310,227]);details.setStyle(TableStyle([('VALIGN',(0,0),(-1,-1),'TOP'),('BOX',(0,0),(-1,-1),.5,navy),('TOPPADDING',(0,0),(-1,-1),5),('BOTTOMPADDING',(0,0),(-1,-1),5)]));story+=[details,Spacer(1,12),Paragraph(f'Transactions {chunk[0]["sequence"]} to {chunk[-1]["sequence"]} of {len(transactions)} | Page {index+1} of {len(chunks)}',body),Spacer(1,8)]
        data=[list(map(para,['Date','Narration','Chq./Ref. No.','Value Dt','Withdrawal Amt.','Deposit Amt.','Closing Balance']))]
        for t in chunk:
            date=lambda s:s[8:10]+'/'+s[5:7]+'/'+s[2:4]
            data.append(list(map(para,[date(t['date']),t['description'],t['reference'],date(t['valueDate']),money(int(Decimal(t['debit'])*100)) if Decimal(t['debit']) else '-',money(int(Decimal(t['credit'])*100)) if Decimal(t['credit']) else '-',money(int(Decimal(t['balance'])*100))])))
        table=Table(data,colWidths=[43,130,76,43,80,80,85],repeatRows=1,hAlign='LEFT')
        table.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),colors.HexColor('#d9eef1')),('ROWBACKGROUNDS',(0,1),(-1,-1),[pale,colors.white]),('GRID',(0,0),(-1,-1),.3,colors.HexColor('#8ca6af')),('VALIGN',(0,0),(-1,-1),'TOP'),('TOPPADDING',(0,0),(-1,-1),6),('BOTTOMPADDING',(0,0),(-1,-1),6)]));story.extend([table,Spacer(1,10),Paragraph('Page closing balance: '+money(int(Decimal(chunk[-1]['balance'])*100)),body)])
        story+=[Spacer(1,10),Paragraph('Fictional posted transactions only. No internal transfers or new borrowing. Existing debt service is included in withdrawals. Page balances are carry-forwards, not additional transactions. Monthly summaries are intentionally absent: the application must calculate them.',body)]
    def footer(c,d):
        c.setFont('Helvetica',7);c.setFillColor(navy);c.drawString(30,23,'ALL NAMES, REFERENCES AND ACCOUNT DETAILS ARE FICTIONAL');c.drawRightString(A4[0]-30,23,f'Page {d.page}')
    # Slightly wider than A4 to preserve realistic seven-column statement readability.
    SimpleDocTemplate(str(P/name),pagesize=(638,842),leftMargin=30,rightMargin=30,topMargin=32,bottomMargin=40,invariant=1).build(story,onFirstPage=footer,onLaterPages=footer)

def generate():
    tx,monthly=rows()
    assert monthly[-1]['closing']=='1200000.00'
    generate_file('bank-statement.pdf',tx,'01/04/2025','31/03/2026')
    generate_file('bank-demo-two-months.pdf',tx[:12],'01/04/2025','31/05/2025')
    (P/'bank-transactions-expected.json').write_text(json.dumps({'openingBalance':'5000000.00','transactions':tx,'months':monthly},indent=2)+'\n')
    print(f'Generated fictional bank statements: {len(tx)} transactions / 12 months, plus a two-month reference sample.')
if __name__=='__main__':generate()
