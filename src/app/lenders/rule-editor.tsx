"use client";

import { useState } from "react";
import { Button } from "../../components/ui/button";
import { fields } from "../../domain/lender-catalog/rules";

export function RuleEditor() {
  const [rows,setRows] = useState([0]);
  const [next,setNext] = useState(1);
  return <div>
    <h3>Rules</h3>
    {rows.map((row,index) => <fieldset key={row}>
      <legend>Rule {index+1}</legend>
      <input type="hidden" name="ruleRow" value={row} />
      <label>Rule ID<input name={`id-${row}`} required maxLength={24} pattern="[A-Z0-9_-]+" defaultValue={"R"+(row+1)} /></label>
      <label>Field<select name={`field-${row}`}>
        {Object.entries(fields).map(([key,value]) => <option key={key} value={key}>{value.label} ({value.unit})</option>)}
      </select></label>
      <label>Operator<select name={`op-${row}`}>
        <option value="gte">At least</option><option value="lte">At most</option>
        <option value="eq">Equals</option><option value="in">One of</option>
        <option value="exists">Evidence exists</option><option value="between">Between</option>
      </select></label>
      <label>Threshold values<input name={`values-${row}`} maxLength={1000} aria-describedby={`rule-hint-${row}`} /></label>
      <p id={`rule-hint-${row}`}>Use a semicolon between values. Leave empty for an existence rule.</p>
      <label>Rule type<select name={`type-${row}`}><option value="mandatory">Mandatory</option><option value="deviable">Deviable</option><option value="preference">Preference</option></select></label>
      <label>Evidence required<select name={`evidence-${row}`}><option value="reviewed">Reviewed</option><option value="reviewed_or_confirmed">Reviewed or confirmed</option></select></label>
      <label>Reason<input name={`reason-${row}`} required minLength={5} maxLength={500}/></label>
      <Button type="button" variant="outline" disabled={rows.length===1} onClick={()=>setRows(rows.filter(key=>key!==row))}>Remove rule {index+1}</Button>
    </fieldset>)}
    <Button type="button" variant="outline" disabled={rows.length>=20} onClick={()=>{setRows([...rows,next]);setNext(next+1);}}>Add rule</Button>
  </div>;
}
