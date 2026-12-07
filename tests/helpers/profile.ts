import {randomUUID} from 'node:crypto';
import {expect,type Page} from '@playwright/test';
import {readBorrowerProfile,profileLookup,saveProfile} from '../../src/domain/borrower-profile/service';
export async function profileFor(token:string,id:string,pan='ZZZPS0001D'){
 let data=await readBorrowerProfile(token,id);await profileLookup(token,id,{action:'PAN',pan,requestId:randomUUID(),expectedVersion:data.version});data=await readBorrowerProfile(token,id);const identity=data.saved!.profile.identity;
 const input={pan,gstin:identity.registrations[0].gstin,businessName:identity.registrations[0].tradeName,partnerPans:[],location:{address:'Plot 12, Demo Industrial Estate',city:'Navi Mumbai',pin:'400705',source:'manual',consent:false},affirmed:true,requestId:randomUUID(),expectedVersion:data.version};
 await saveProfile(token,id,input);return input;
}
export async function fillProfile(page:Page){
 await page.getByLabel('Business / proprietor PAN').fill('ZZZPS0001D');await page.getByRole('button',{name:'Look up demo PAN'}).click();await expect(page.getByText('Aarav Shah',{exact:true})).toBeVisible();
 await page.getByLabel('GST registration',{exact:true}).selectOption('27ZZZPS0001D1Z5');await page.getByLabel('Business address',{exact:true}).fill('Plot 12, Demo Industrial Estate');await page.getByLabel('City',{exact:true}).fill('Navi Mumbai');await page.getByLabel('PIN code',{exact:true}).fill('400705');
 await page.getByRole('button',{name:'Save business profile & continue'}).click();await expect(page.getByLabel('Funding purpose',{exact:true})).toBeVisible();
}
export async function fillFunding(page:Page,amount='3000000'){
 await page.getByLabel('Funding purpose',{exact:true}).selectOption('Inventory');await page.getByLabel('Requested amount (INR)',{exact:true}).fill(amount);await page.getByLabel('Existing cash-credit facility',{exact:true}).selectOption('EXISTING');await page.getByLabel('Sanctioned limit (INR)',{exact:true}).fill('5000000');await page.getByLabel('Current outstanding (INR)',{exact:true}).fill('4500000');await page.getByRole('button',{name:'Save funding details',exact:true}).click();await expect(page.getByText(`Inventory · INR ${Number(amount).toFixed(2)} · Review or edit`,{exact:true})).toBeVisible();
}
